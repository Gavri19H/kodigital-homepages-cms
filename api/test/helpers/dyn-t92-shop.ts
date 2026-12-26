// The shop of batch T92: one real worker behind HTTPS on this machine, one private window, one stand-in for the card
// company. T92.1 sells offer Club (A for a week, then B), T92.2 sells B twice on one page, by offers North and South.
// The subscriptions and their clock are t20-card-company.ts, the coupon is dyn-t64-club.ts; the gates and the cut are
// made as in dyn-t68-till.ts. Nothing leaves this machine.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { ClubSide, COUPON } from "./dyn-t64-club";
import { FINALIZE, Gate, INTENT, until, wait } from "./dyn-t68-till";
import { DAY, type Fields, type Sub } from "./t20-card-company";
import { cardScript, memoryKv, READER } from "./t07-checkout";
import { manyBuyers } from "./t26-member";
import { addSite, call, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export { Gate, until, wait };
export const EMAIL = "Where can we write to you?", PAY = "This is what it costs.", THANKS = "Your plan is on its way.";
const HOST = "shop.t92.test";
const A = { name: "A", weeks: 1, cents: 699 }, B = { name: "B", weeks: 4, cents: 2499 };

/** The card company, stricter where T92 needs it. */
export class CardSide extends ClubSide {
  /** The coupon's lookup gets no answer until the one who asks gives up. */
  silent = false;
  readonly aborted: string[] = [];
  readonly firstOf: Map<Sub, Fields>;
  constructor() {
    super(["prod_A"]);
    manyBuyers(this as never);
    this.firstOf = (this as unknown as { firsts: Map<Sub, Fields> }).firsts;
    // An unpaid first invoice that is voided ends its subscription: docs.stripe.com/billing/subscriptions/overview, incomplete_expired.
    const company = this.cardCompany as unknown as Fields, status = company.status.bind(company);
    company.status = (sub: Sub) => this.expired.has(sub) ? "incomplete_expired" : status(sub);
  }
  private readonly expired = new Set<Sub>();
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), [, , kind, id, act] = url.pathname.split("/"), line = request.method + " " + url.pathname;
    if (url.origin !== "https://api.stripe.com") return super.answer(request);
    if (this.silent && line === "GET /v1/coupons/" + COUPON) return new Promise((_, reject) => {
      const stop = () => { this.aborted.push(line); reject(request.signal.reason ?? new DOMException("Aborted", "AbortError")); };
      if (request.signal.aborted) stop(); else request.signal.addEventListener("abort", stop, { once: true });
    });
    // docs.stripe.com/search: what was made a moment ago isn't found yet.
    if (line === "GET /v1/subscriptions/search") return Response.json({ object: "search_result", url: "/v1/subscriptions/search", has_more: false, next_page: null, data: [] });
    const sub = this.cardCompany.subs.find(one => one.id === (kind === "invoices" ? id?.replace(/^in_/, "") : id)), first = sub && this.firstOf.get(sub);
    const voids = kind === "invoices" && act === "void" && request.method === "POST", ends = kind === "subscriptions" && request.method === "DELETE";
    if (voids && first && (first.object === "setup_intent" || first.status === "succeeded" || this.expired.has(sub))) {
      return Response.json({ error: { type: "invalid_request_error", message: "This invoice can't be voided." } }, { status: 400 });
    }
    const reply = await super.answer(request);
    // The payment of a subscription that has ended can't be made any more.
    if (sub && first && reply.ok && (voids || ends)) {
      if (first.status !== "succeeded") first.status = "canceled";
      if (voids) { this.expired.add(sub); sub.state = "canceled"; }
    }
    return reply;
  }
}

let browser: Browser | undefined, papers: { key: Buffer; cert: Buffer } | undefined, visits = 0;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
/** A certificate for this run only; it's never kept. */
function certificate() {
  if (papers) return papers;
  const folder = mkdtempSync(join(tmpdir(), "t92-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=" + HOST, "-keyout", join(folder, "key"), "-out", join(folder, "cert")], { stdio: "ignore" });
    return papers = { key: readFileSync(join(folder, "key")), cert: readFileSync(join(folder, "cert")) };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
const json = (text: string): Fields => { try { return JSON.parse(text) as Fields; } catch { return { text: text.slice(0, 200) }; } };

/** Club: A with so many free days and the sale Spring. Otherwise the offers' names in the order their Checkouts stand in. */
export type Selling = { club: { trialDays: number } } | { offers: string[] };
export interface Asked { path: string; status: number; body: Fields; reply: Fields; cut?: boolean }
export type Shop = Awaited<ReturnType<typeof openShop>>;

/** Email, Pay, Thanks in a new private window, open on Pay. */
export async function openShop(selling: Selling, width = 390, before?: (side: CardSide) => void) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t92-fixture", CACHE: memoryKv(), CLOUDFLARE_CF_FETCH_ENABLED: "false" } as unknown as Env;
  const side = new CardSide(), club = "club" in selling ? selling.club : undefined, names = "offers" in selling ? selling.offers : ["Club"];
  const intents = (side as unknown as { intents: Map<string, Fields> }).intents;
  /** Armed by a test before the press; the first one that comes by is held. */
  const hold: { confirm?: Gate; request?: Gate } = {};
  const asked: Asked[] = [], sales: Fields[] = [], confirms: string[] = [], cuts: string[] = [], errors: string[] = [], offers: Record<string, string> = {};
  let decline = 0, unasked = 0, cut = false, running = 0, last = Date.now();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));

  /** The browser's half of the card company. */
  async function bank(operation: "read" | "pay", secret: string): Promise<unknown> {
    if (operation === "read") return structuredClone(side.browser("read", secret, false));
    running++;
    try {
      const intent = [...intents.values()].find(row => row.client_secret === secret);
      if (hold.confirm) { const gate = hold.confirm; hold.confirm = undefined; await gate.pass(); }
      let said: Fields;
      if (decline > 0 && intent?.status === "requires_confirmation") {
        decline--;
        intent.status = "requires_payment_method";
        intent.last_payment_error = { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." };
        said = { error: { ...intent.last_payment_error, payment_intent: structuredClone(intent) } };
      } else if (unasked > 0 && intent?.status === "requires_confirmation") {
        // The bank's question fails inside the page: docs.stripe.com/error-codes, payment_intent_authentication_failure.
        unasked--;
        intent.status = "requires_payment_method";
        intent.last_payment_error = { type: "invalid_request_error", code: "payment_intent_authentication_failure", message: "The provided payment method has failed authentication." };
        said = { error: { ...intent.last_payment_error, payment_intent: structuredClone(intent) } };
      } else {
        // After a refusal the same payment takes another card.
        if (intent?.status === "requires_payment_method") { intent.status = "requires_confirmation"; intent.last_payment_error = null; }
        said = structuredClone(side.browser("pay", secret, false)) as Fields;
      }
      confirms.push(`${intent?.id} ${said.error?.code ?? (said.paymentIntent ?? said.setupIntent)?.status}`);
      return said;
    } finally { running--; last = Date.now(); }
  }

  /* ---------- the funnel, made through the editor's own addresses ---------- */
  const ok = async (method: string, path: string, body?: unknown) => {
    const { status, json: out } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${status} ${JSON.stringify(out).slice(0, 600)}`);
    return out as Fields;
  };
  addSite(sqlite, "t92", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t92', ?, 'active')").run(HOST);
  const checkouts: Fields[] = [];
  for (const name of names) {
    const plans = club ? [A, B] : [B];
    const offer = await ok("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active",
      products: plans.map((one, i) => ({ key: "new_" + (i + 1), name: one.name, kind: "subscription", addon: false, regular_cents: one.cents,
        interval: { unit: "week", count: one.weeks }, period: { unit: "week", count: one.weeks }, provider_ref: "price_" + one.name, labels: [],
        ...(one === A && { renews_into: "new_2", ...(club?.trialDays && { trial_days: club.trialDays }) }) })),
      price_lists: club ? [{ key: "new_9", name: "Spring", kind: "sale", items: [{ product: "new_1", price_cents: 499, provider_ref: COUPON }] }] : [],
      codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer" } });
    for (const [slot, value] of Object.entries({ stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" })) await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id as string }, slot, value);
    const kept = await ok("GET", "/dyn/l8/offers/" + offer.id), sold = kept.products.find((row: Fields) => row.name === plans[0]!.name);
    if (kept.payment_settings?.identity !== "email" || (sold.trial_days ?? 0) !== (club?.trialDays ?? 0) || (kept.price_lists?.length ?? 0) !== (club ? 1 : 0)) throw new Error("SET-UP: the offer wasn't kept as sent: " + JSON.stringify(kept));
    offers[name] = String(offer.id);
    checkouts.push({ type: "Checkout", question_id: "t92_" + name.toLowerCase(), props: { source: { offer: offer.id }, mode: "buy",
      show: { plans: true, summary: false, payment: true, guarantee: false }, plans_look: "cards", price_shown: "total", products: [sold.key] } });
  }
  const text = (id: string, said: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: said } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const first = await section("Email", [text("t92_first", EMAIL), { type: "EmailInputQuestion", question_id: "t92_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t92_go")]);
  const pages = [await section("Pay", [text("t92_line", PAY), ...checkouts, go("t92_on")]), await section("Thanks", [text("t92_thanks", THANKS), go("t92_end")])];
  const quote = await ok("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { pages: pages.map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t92', ?, 1, 'plans')").run(row.id);

  /* ---------- the site ---------- */
  const server = createServer(certificate(), async (incoming, outgoing) => {
    const path = incoming.url!.split("?")[0]!, pays = incoming.method === "POST" && path.startsWith("/lg/dyn/pay/");
    if (pays) running++;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk as Buffer);
      const headers = new Headers(), sent = Buffer.concat(chunks);
      for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
      headers.set("CF-Connecting-IP", "192.0.2.7");
      const request = new Request(`https://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(sent.length && { body: sent }) });
      Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const one: Asked = { path, status: 0, body: json(sent.toString()), reply: {} };
      if (pays) asked.push(one);
      const receipt = pays && path === FINALIZE && side.cardCompany.charges.length > 0;
      if (receipt && hold.request) { const gate = hold.request; hold.request = undefined; await gate.pass(); }
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const bytes = Buffer.from(await reply.arrayBuffer());
      one.status = reply.status;
      if (pays) one.reply = json(bytes.toString());
      if (reply.status >= 500) errors.push(`${incoming.method} ${path} ${reply.status}`);
      const out = new Headers(reply.headers), cookies = reply.headers.getSetCookie();
      for (const name of ["strict-transport-security", "content-security-policy", "content-length", "transfer-encoding"]) out.delete(name);
      const heads: Record<string, string | string[]> = Object.fromEntries(out);
      if (cookies.length) heads["set-cookie"] = cookies;
      outgoing.writeHead(reply.status, { ...heads, "content-length": String(bytes.length) });
      if (receipt && reply.status === 200 && cut) {
        // In the middle of the reply: before its first byte the browser would send the request again by itself.
        cut = false; one.cut = true; cuts.push(`${bytes.length >> 1} of ${bytes.length} bytes`);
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

  /* ---------- the private window ---------- */
  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t92.test 127.0.0.1"] });
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", timezoneId: "America/New_York", userAgent: READER, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const cards = () => page.route(/^https?:\/\//, route => {
    const { hostname } = new URL(route.request().url());
    if (hostname === HOST) return route.continue();
    return hostname === "js.stripe.com" ? route.fulfill({ contentType: "application/javascript",
      body: cardScript.replace("confirmCardPayment:", "confirmCardSetup: secret => confirm({ clientSecret: secret }), confirmCardPayment:") }) : route.abort();
  });
  await cards();
  await page.exposeFunction("__standInCards", bank);
  await page.exposeFunction("__t92Sale", (detail: Fields) => { sales.push(detail); });
  page.on("pageerror", error => errors.push("page: " + error.message));
  await page.addInitScript(() => {
    const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (win.top === win) win.addEventListener("purchase", (event: any) => win.__t92Sale(JSON.parse(JSON.stringify(event.detail ?? null)))); // eslint-disable-line @typescript-eslint/no-explicit-any
  });
  before?.(side);
  const visit = await mintTestToken((await testVisitSecret(env))!, row.id, { test: true }, Math.floor(Date.now() / 1000));
  const shop = { page, side, hold, asked, sales, confirms, cuts, errors, offers, names,
    /** Puts the way to this machine back after a test took every route off. */
    cards,
    cutReceipt() { cut = true; },
    declineNext() { decline = 1; },
    bankFailsNext() { unasked = 1; },
    /** Nobody asks our server for a payment, and the card company has nothing in hand. */
    quiet: async (ms = 1500, limit = 20_000) => { await wait(100); return until(limit, () => running === 0 && Date.now() - last > ms); },
    async close() {
      hold.confirm?.release(); hold.request?.release();
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals(); vi.restoreAllMocks();
      sqlite.close();
    } };
  try {
    await page.goto(`https://${HOST}:${(server.address() as AddressInfo).port}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
    await page.getByText(EMAIL, { exact: true }).waitFor();
    await page.locator("input:visible").first().fill(`buyer${++visits}-${Date.now()}@example.com`);
    await page.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).click();
    await page.getByText(PAY, { exact: true }).waitFor();
  } catch (error) { const said = await words(shop); await shop.close(); throw new Error(`SET-UP: not on Pay: ${String(error)}; ${said}`); }
  return shop;
}

/* ---------- what the buyer sees and does ---------- */
type Seen = Pick<Shop, "page">;
export const lines = async (shop: Seen) => (await shop.page.locator("body").innerText()).split("\n").map(one => one.trim()).filter(Boolean);
export async function words(shop: Seen) { return (await lines(shop).catch(() => ["?"])).join(" | ").slice(0, 900); }
export const pays = (at: Page | Locator) => at.locator(".lg-dyn-pay-submit").or(at.getByRole("button", { name: /^Pay\b/i })).filter({ visible: true });
export const again = (page: Page) => page.getByRole("button", { name: /^(try again|retry)$/i }).filter({ visible: true });
export const thanks = (shop: Seen) => shop.page.getByText(THANKS, { exact: true }).isVisible();
/** A Pay button that can be pressed, with its label. */
export async function ready(button: Locator) { return await button.count() > 0 && await button.first().isEnabled() ? (await button.first().innerText()).replace(/\s+/g, " ").trim() : ""; }

export interface Price { text: string; struck: boolean; x: number; y: number; right: number; bottom: number }
/** Every amount of money the page shows outside its Pay buttons, and whether a line goes through it. */
export const prices = (shop: Seen) => shop.page.evaluate(() => {
  const doc = (globalThis as any).document, view = globalThis as any, found: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const walk = doc.createTreeWalker(doc.body, 4);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const amounts = node.data.match(/\$\s?\d[\d,.]*\d|\$\d/g), parent = node.parentElement;
    if (!amounts || !parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || /^\s*Pay\b/i.test(parent.closest("button")?.innerText ?? "")) continue;
    const range = doc.createRange(); range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    if (box.width < 3 || box.height < 3) continue;
    let struck = false;
    for (let at = parent; at; at = at.parentElement) if (view.getComputedStyle(at).textDecorationLine.includes("line-through")) struck = true;
    for (const text of amounts) found.push({ text, struck, x: Math.round(box.left), y: Math.round(box.top), right: Math.round(box.right), bottom: Math.round(box.bottom) });
  }
  return found;
}) as Promise<Price[]>;
/** What stands crossed out, and what stands uncrossed beside it: on its line, or right under or over it, no more than 40 pixels away. */
export function crossed(all: Price[]) {
  const near = (a: Price, b: Price) => Math.max(a.x, b.x) - Math.min(a.right, b.right) <= 40 && Math.max(a.y, b.y) - Math.min(a.bottom, b.bottom) <= 40;
  const struck = all.filter(one => one.struck);
  return { crossed: [...new Set(struck.map(one => one.text))], beside: [...new Set(all.filter(one => !one.struck && struck.some(old => near(old, one))).map(one => one.text))] };
}

/* ---------- what the card company and the page's own counter hold ---------- */
export const running = (shop: Shop) => shop.side.cardCompany.subs.filter(one => one.state === "running" || one.state === "past_due");
/** The clock goes on to the end of this day after the purchase; every charge with its day. */
export function until14(shop: Shop) {
  const company = shop.side.cardCompany, start = company.subs.at(-1)?.start ?? 0;
  company.settle(start + 14 * DAY + 60);
  return company.charges.map(one => ({ day: Math.round((one.at - start) / DAY * 100) / 100, cents: one.cents }));
}
/** The offer that was submitted for this payment: the request for it names the offer, its reply the payment. */
export function submitted(shop: Shop, intent: string) {
  const one = shop.asked.find(ask => ask.path === INTENT && ask.status === 200 && JSON.stringify(ask.reply).includes(intent));
  const said = JSON.stringify(one?.body ?? {}), found = shop.names.filter(name => said.includes(`"${shop.offers[name]}"`) || said.includes(`"t92_${name.toLowerCase()}"`));
  return found.length === 1 ? found[0] : `? (${found.join("+")}) ${said.slice(0, 400)}`;
}
export async function all(shop: Shop) {
  const company = shop.side.cardCompany;
  return JSON.stringify({ subscriptions: company.subs.map(one => `${one.id} ${company.status(one)}${one.card ? "" : " no card"} ${shop.side.firstOf.get(one)?.id} ${shop.side.firstOf.get(one)?.status}`),
    charges: company.charges, purchaseEvents: shop.sales, confirms: shop.confirms, cuts: shop.cuts, couponAborts: shop.side.aborted.length,
    asked: shop.asked.map(one => `${one.path.slice(11)} ${one.status}${one.cut ? " CUT" : ""}${one.status === 200 ? "" : " " + JSON.stringify(one.reply).slice(0, 200)}`),
    offers: shop.offers, errors: shop.errors, refused: company.refused, beyond: company.beyond, page: await words(shop) }, null, 1);
}
