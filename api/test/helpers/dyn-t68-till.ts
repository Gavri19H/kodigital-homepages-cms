// The set-up of batch T68: one real worker behind HTTPS on this machine, one browser window with two tabs, and one
// stand-in for the card company and the app behind both. Nothing leaves this machine. Every hold and every cut leaves a
// note, so that a test can say that it really happened. Built on the parts of helpers/t07-checkout.ts.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { cardScript, memoryKv, PriceSide, READER } from "./t07-checkout";
import { manyBuyers } from "./t26-member";
import { addSite, call, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Name = "tab one" | "tab two";
export const EMAIL = "Where can we write to you?", CHECKOUT = "Your membership", THANKS = "All set, see you inside.", DOWNLOAD = "Put it on your phone.";
export const INTENT = "/lg/dyn/pay/stripe/intent";
export const FINALIZE = "/lg/dyn/pay/stripe/finalize";
export const BUYER = { id: "000000000000000000000001", token: "fixture-buyer", email: "buyer@example.com" };
const HOST = "shop.t68.test", SITE = "t68";

export const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export async function until(ms: number, what: () => unknown) {
  const end = Date.now() + ms;
  do { if (await Promise.resolve().then(what).catch(() => false)) return true; await wait(40); } while (Date.now() < end);
  return false;
}

/** Stops the first thing that comes by, until it is released. */
export class Gate {
  came = false; open = false;
  private go!: () => void;
  private readonly gone = new Promise<void>(done => { this.go = done; });
  async pass() { this.came = true; await this.gone; }
  release() { this.open = true; this.go(); }
}
export interface Asked { tab: Name; path: string; status: number; at: number; answered: number; auth: boolean; sid: string; cookies: string[]; body: Fields; reply: Fields; cut?: boolean }
export interface Sale { tab: Name; detail: string }

let browser: Browser | undefined, papers: { key: Buffer; cert: Buffer } | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
/** A certificate for this run only; it's never kept. */
function certificate() {
  if (papers) return papers;
  const folder = mkdtempSync(join(tmpdir(), "t68-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=" + HOST,
      "-keyout", join(folder, "key"), "-out", join(folder, "cert")], { stdio: "ignore" });
    return papers = { key: readFileSync(join(folder, "key")), cert: readFileSync(join(folder, "cert")) };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
const json = (text: string): Fields => { try { return JSON.parse(text) as Fields; } catch { return { text: text.slice(0, 200) }; } };

export interface Setup { identity: "email" | "app_account"; payer: Name; blockLocal?: boolean; width?: number; /** The offer also sells twelve weeks for $29.99. */ twoPlans?: boolean }
export type Till = Awaited<ReturnType<typeof openTill>>;

export async function openTill(setup: Setup) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const email = setup.identity === "email";
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t68-fixture", CACHE: memoryKv(), CLOUDFLARE_CF_FETCH_ENABLED: "false" } as unknown as Env;
  const side = new PriceSide([{ appId: "100000000000000000000001", ref: "price_fixture4", introRef: "price_fixture4first", name: "Four weeks", weeks: 4, price: { regular: 1299 } },
    ...(setup.twoPlans ? [{ appId: "100000000000000000000002", ref: "price_fixture12", introRef: "price_fixture12first", name: "Twelve weeks", weeks: 12, price: { regular: 2999 } }] : [])]);
  manyBuyers(side);
  const inner = side as unknown as { intents: Map<string, Fields>; subs: Map<string, Fields>; cards(method: string, parts: string[], query: URLSearchParams, body: Fields): [number, Fields] };
  // As the card company does it: an unpaid invoice that is voided says so, and the subscription it was the first one of has ended.
  const voided = new Set<string>(), cards = inner.cards.bind(side);
  const ended = (row: Fields): Fields => voided.has(row.id) ? { ...row, status: "incomplete_expired", latest_invoice: { ...row.latest_invoice, status: "void" } } : row;
  const expire = (sub: Fields) => { voided.add(sub.id); sub.intent.status = "canceled"; };
  inner.cards = (method, parts, query, body) => {
    const [kind, id, act] = parts;
    if (kind === "invoices" && id && (act === "void" || method === "GET")) {
      const sub = inner.subs.get(id.replace(/^in_/, ""));
      if (sub && act === "void") {
        if (sub.intent.status === "succeeded" || voided.has(sub.id)) return [400, { error: { type: "invalid_request_error", message: "This invoice can't be voided." } }];
        expire(sub);
      }
      const [status, invoice] = cards("GET", [kind, id], query, body);
      return [status, voided.has(String(sub?.id)) ? { ...invoice, status: "void" } : invoice];
    }
    const [status, out] = cards(method, parts, query, body);
    if (kind !== "subscriptions" || status !== 200) return [status, out];
    return [status, Array.isArray(out.data) ? { ...out, data: out.data.map(ended) } : ended(out)];
  };

  /** Each is armed by a test before the press; the first one that comes by is held and the place is free again. */
  const hold: { created?: Gate; confirm?: Gate; charged?: Gate; request?: { tab: Name; gate: Gate }; intent?: { tab: Name; gate: Gate }; receipts: Partial<Record<Name, Gate>> } = { receipts: {} };
  /** The tabs whose payment is at the card company right now. */
  const paying = new Set<Name>();
  const cut = new Set<Name>(), cuts: string[] = [], asked: Asked[] = [], sales: Sale[] = [], confirms: { tab: Name; intent: string; said: string }[] = [], errors: string[] = [];
  /** What the card company's side does with a request before it is answered: nothing, an error, or silence. */
  const trouble: { with?: (method: string, path: string) => "fails" | "silent" | undefined; met: string[] } = { met: [] };
  let decline = 0, running = 0, last = Date.now();

  async function partner(request: Request): Promise<Response> {
    const created = request.method === "POST" && new URL(request.url).pathname === "/v1/subscriptions";
    const path = new URL(request.url).pathname, bad = trouble.with?.(request.method, path);
    if (bad) {
      trouble.met.push(`${bad} ${request.method} ${path}`);
      if (bad === "fails") return Response.json({ error: { type: "api_error", message: "Unavailable" } }, { status: 500 });
      return new Promise((_, reject) => {
        const stop = () => reject(request.signal.reason ?? new DOMException("Aborted", "AbortError"));
        if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop);
      });
    }
    const reply = await side.answer(request);
    if (created && reply.status === 200 && hold.created) { const gate = hold.created; hold.created = undefined; await gate.pass(); }
    return reply;
  }
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => partner(new Request(input, init)));

  /** The browser's half of the card company. */
  async function bank(tab: Name, operation: "read" | "pay", secret: string, wallet: boolean): Promise<unknown> {
    if (operation === "read") return structuredClone(side.browser(operation, secret, wallet));
    running++; paying.add(tab);
    try {
      const intent = [...inner.intents.values()].find(row => row.client_secret === secret);
      if (hold.confirm) { const gate = hold.confirm; hold.confirm = undefined; running--; last = Date.now(); await gate.pass(); running++; last = Date.now(); }
      let said: Fields;
      if (decline > 0 && intent?.status === "requires_confirmation") {
        decline--;
        intent.status = "requires_payment_method";
        const error = { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." };
        intent.last_payment_error = error;
        side.confirmations++;
        said = { error: { ...error, payment_intent: structuredClone(intent) } };
      } else {
        // After a refusal the same payment takes another card.
        if (intent?.status === "requires_payment_method") { intent.status = "requires_confirmation"; intent.last_payment_error = null; }
        said = structuredClone(side.browser("pay", secret, wallet)) as Fields;
      }
      confirms.push({ tab, intent: String(intent?.id), said: said.error?.code ?? said.paymentIntent?.status ?? "?" });
      if (!said.error && hold.charged) { const gate = hold.charged; hold.charged = undefined; await gate.pass(); }
      return said;
    } finally { running--; paying.delete(tab); last = Date.now(); }
  }

  /* ---------- the funnel, made through the editor's own addresses ---------- */
  const ok = async (method: string, path: string, body?: unknown) => {
    const { status, json: out } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${status} ${JSON.stringify(out).slice(0, 600)}`);
    return out as Fields;
  };
  addSite(sqlite, SITE, "Shop", "health");
  sqlite.prepare(`INSERT INTO domains (site_id, hostname, status) VALUES ('${SITE}', ?, 'active')`).run(HOST);
  const offer = await ok("POST", "/dyn/l8/offers", { name: "Shop", provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 1299, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
      provider_ref: "price_fixture4", labels: [], ...(!email && { app_plan_id: "100000000000000000000001" }) },
      ...(setup.twoPlans ? [{ key: "new_2", name: "Twelve weeks", kind: "subscription", addon: false, regular_cents: 2999, interval: { unit: "week", count: 12 }, period: { unit: "week", count: 12 },
        provider_ref: "price_fixture12", labels: [], renews_into: "new_1", ...(!email && { app_plan_id: "100000000000000000000002" }) }] : [])],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: email ? { identity: "email", plan_source: "offer" } : { identity: "app_account", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false } } });
  for (const [slot, value] of Object.entries({ stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" })) await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id as string }, slot, value);
  const saved = await ok("GET", "/dyn/l8/offers/" + offer.id);
  if (saved.payment_settings?.identity !== setup.identity || saved.payment_settings?.plan_source !== "offer") throw new Error("SET-UP: the offer didn't keep its settings");
  const text = (id: string, said: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: said } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const first = await section("Email", [text("t68_first", EMAIL), { type: "EmailInputQuestion", question_id: "t68_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t68_go")]);
  const pages = [await section("Checkout", [text("t68_line", CHECKOUT), { type: "Checkout", question_id: "t68_pay", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: saved.products[0].key } }, go("t68_on")]),
  await section("Thanks", [text("t68_thanks", THANKS), go("t68_more")]), await section("Download", [text("t68_download", DOWNLOAD), go("t68_end")])];
  const quote = await ok("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { pages: pages.map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('${SITE}', ?, 1, 'plans')`).run(row.id);

  /* ---------- the site ---------- */
  const server = createServer(certificate(), async (incoming, outgoing) => {
    const path = incoming.url!.split("?")[0]!, pays = incoming.method === "POST" && path.startsWith("/lg/dyn/pay/");
    if (pays) running++;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk as Buffer);
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined && name !== "x-t68-tab") headers.set(name, String(value));
      headers.set("CF-Connecting-IP", "192.0.2.7");
      const tab = incoming.headers["x-t68-tab"] as Name, sent = Buffer.concat(chunks), jar = String(incoming.headers.cookie ?? "").split(/;\s*/);
      const receipt = pays && path === FINALIZE && side.charges.length > 0;
      const request = new Request(`https://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(sent.length && { body: sent }) });
      Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const one: Asked = { tab, path, status: 0, at: Date.now(), answered: 0, auth: !!incoming.headers.authorization,
        sid: jar.find(part => part.startsWith("ko_sid="))?.slice(7) ?? "", cookies: jar.map(part => part.split("=")[0]!), body: json(sent.toString()), reply: {} };
      if (pays) asked.push(one);
      if (receipt && hold.request?.tab === tab) { const { gate } = hold.request; hold.request = undefined; await gate.pass(); }
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const bytes = Buffer.from(await reply.arrayBuffer());
      one.status = reply.status;
      if (pays) one.reply = json(bytes.toString());
      if (reply.status >= 500) errors.push(`${incoming.method} ${path} ${reply.status}`);
      if (pays && path === INTENT && reply.status === 200 && hold.intent?.tab === tab) { const { gate } = hold.intent; hold.intent = undefined; await gate.pass(); }
      const gate = receipt && reply.status === 200 ? hold.receipts[tab] : undefined;
      if (gate && !gate.came) await gate.pass();
      const out = new Headers(reply.headers);
      for (const name of ["strict-transport-security", "content-security-policy", "content-length", "transfer-encoding"]) out.delete(name);
      const heads: Record<string, string | string[]> = Object.fromEntries(out);
      const cookies = reply.headers.getSetCookie();
      if (cookies.length) heads["set-cookie"] = cookies;
      outgoing.writeHead(reply.status, { ...heads, "content-length": String(bytes.length) });
      one.answered = Date.now();
      if (receipt && reply.status === 200 && cut.delete(tab)) {
        // In the middle of the reply: before its first byte the browser would send the request again by itself.
        one.cut = true;
        cuts.push(`${tab} ${path} ${reply.status}, ${bytes.length >> 1} of ${bytes.length} bytes`);
        outgoing.write(bytes.subarray(0, bytes.length >> 1), () => setTimeout(() => incoming.socket.destroy(), 50));
        return;
      }
      outgoing.end(bytes);
    } catch (error) {
      errors.push("crashed " + path + " " + String(error));
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    } finally { if (pays) { running--; last = Date.now(); } }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const token = await mintTestToken((await testVisitSecret(env))!, row.id, { test: true }, Math.floor(Date.now() / 1000));
  const address = `https://${HOST}:${(server.address() as AddressInfo).port}/lg/plans?lg_test=${encodeURIComponent(token)}`;

  /* ---------- the window and its two tabs ---------- */
  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t68.test 127.0.0.1"] });
  const context = await browser.newContext({ viewport: { width: setup.width ?? 390, height: 900 }, locale: "en-US", timezoneId: "America/New_York", userAgent: READER, ignoreHTTPSErrors: true });
  async function newTab(name: Name): Promise<Page> {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.setExtraHTTPHeaders({ "x-t68-tab": name });
    await page.route(/^https?:\/\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.hostname === HOST) return route.continue();
      if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.origin !== side.home) return route.abort();
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const reply = await partner(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
      return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
    });
    await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string, wallet: boolean) => bank(name, operation, secret, wallet));
    await page.exposeFunction("__standInSheet", () => {});
    await page.exposeFunction("__t68Sale", (detail: string) => { sales.push({ tab: name, detail }); });
    page.on("pageerror", error => errors.push(`${name}: ${error.message}`));
    await page.addInitScript(({ account, block }) => {
      const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      if (account) win.__LG_DYN_ACCOUNT__ = account;
      if (block) Object.defineProperty(win, "localStorage", { configurable: true, get() { throw new win.DOMException("Access is denied for this document.", "SecurityError"); } });
      if (win.top !== win) return;
      win.addEventListener("purchase", (event: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        let detail = ""; try { detail = JSON.stringify(event.detail) ?? ""; } catch { /* the count is what matters */ }
        win.__t68Sale(detail);
      });
    }, { account: email ? null : { accessToken: BUYER.token, userId: BUYER.id, email: BUYER.email }, block: !!setup.blockLocal });
    return page;
  }
  const tabs: Record<Name, Page> = { "tab one": await newTab("tab one"), "tab two": await newTab("tab two") };
  const other: Name = setup.payer === "tab one" ? "tab two" : "tab one";

  return { sqlite, trouble, paying, side, inner, expire, hold, cut, cuts, asked, sales, confirms, errors, address, context, tabs, payer: setup.payer, other, setup,
    /** The tab is closed; the same tab name stands for a new one of the same window. */
    async reopen(name: Name) { await tabs[name].close(); tabs[name] = await newTab(name); },
    declineNext(times = 1) { decline = times; },
    /** Nobody asks the till or the card company anything any more. */
    quiet: async (ms = 1500, limit = 15_000) => { await wait(100); return until(limit, () => running === 0 && Date.now() - last > ms); },
    async close() {
      for (const gate of [hold.created, hold.confirm, hold.charged, hold.request?.gate, hold.intent?.gate, ...Object.values(hold.receipts)]) gate?.release();
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals(); vi.restoreAllMocks();
      sqlite.close();
    } };
}

/* ---------- what a tab shows, what a buyer does ---------- */
export const words = async (tab: Page) => (await tab.locator("body").innerText()).replace(/\s+/g, " ").trim();
export const next = (tab: Page) => tab.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true });
export const retry = (tab: Page) => tab.getByRole("button", { name: "Try again", exact: true }).filter({ visible: true });
export const pay = (tab: Page) => tab.locator(".lg-dyn-pay-submit").or(tab.getByRole("button", { name: /^Pay\b/i })).filter({ visible: true });

export interface Counts { charges: number; subscriptions: number; attempts: number; purchases: number }
export const ONE: Counts = { charges: 1, subscriptions: 1, attempts: 1, purchases: 1 };
export const count = (till: Till): Counts => ({
  charges: till.side.charges.length,
  subscriptions: [...till.inner.subs.values()].filter(one => !one.canceled && one.intent.status === "succeeded").length,
  attempts: [...till.inner.intents.values()].filter(one => one.status === "succeeded").length,
  purchases: till.sales.length,
});
export function wrongMoney(till: Till, wanted: Counts = ONE) {
  const have = count(till);
  const wrong = (Object.keys(wanted) as (keyof Counts)[]).filter(key => have[key] !== wanted[key]).map(key => `${have[key]} ${key}, not ${wanted[key]}`);
  const odd = till.side.charges.filter(one => one.cents !== 1299 || one.currency !== "usd");
  return odd.length ? [...wrong, "a charge of another amount: " + JSON.stringify(odd)] : wrong;
}
/** Everything the lists hold, also what was only begun. */
export const lists = (till: Till) => JSON.stringify({ charges: till.side.charges.map(one => one.cents), subs: [...till.inner.subs.values()].map(one => `${one.id} ${one.canceled ? "canceled" : one.intent.status}`),
  attempts: [...till.inner.intents.values()].map(one => `${one.id} ${one.status}`), confirms: till.confirms.map(one => `${one.tab} ${one.intent} ${one.said}`),
  asked: till.asked.map(one => `${one.tab} ${one.path.slice(12)} ${one.status}${one.cut ? " CUT" : ""}`), sales: till.sales, cuts: till.cuts, errors: till.errors, unknown: till.side.unknown });
export const setUp = async (till: Till, what: string) => new Error(`SET-UP: ${what}; ${(await Promise.all((["tab one", "tab two"] as const).map(async name =>
  `${name} says "${(await words(till.tabs[name]).catch(() => "?")).slice(0, 300)}"`))).join("; ")}; ${lists(till)}`);

/** Open the link, type the email, Continue: the tab stands at 'Pay $12.99'. */
export async function toCheckout(till: Till, name: Name, email: string) {
  const tab = till.tabs[name];
  await tab.bringToFront();
  await tab.goto(till.address);
  await tab.getByText(EMAIL, { exact: true }).waitFor();
  await tab.locator("input:visible").first().fill(email);
  await next(tab).click();
  await tab.getByText(CHECKOUT, { exact: true }).waitFor();
  if (!await until(12_000, async () => /\$12\.99/.test(await pay(tab).innerText({ timeout: 200 })) && await pay(tab).isEnabled())) throw await setUp(till, `no 'Pay $12.99' in ${name}`);
  await tab.getByText("Test card", { exact: true }).waitFor();
}
/** The browser is what the page asks for: a secure page with locks, storage shared or blocked, one visitor in both tabs. */
export async function proven(till: Till) {
  const look = (name: Name) => till.tabs[name].evaluate(() => {
    const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    let local = true; try { void win.localStorage.length; } catch { local = false; }
    return { secure: !!win.isSecureContext && !!win.navigator.locks, local };
  });
  for (const name of ["tab one", "tab two"] as const) {
    const { secure, local } = await look(name);
    if (!secure || local !== !till.setup.blockLocal) throw await setUp(till, `${name}: secure ${secure}, local storage ${local}`);
  }
  const sid = (await till.context.cookies(till.address)).filter(one => one.name === "ko_sid");
  if (sid.length !== 1) throw await setUp(till, `${sid.length} cookies ko_sid`);
}
