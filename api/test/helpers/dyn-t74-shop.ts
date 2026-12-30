// Batch T74's set-up: the real worker and the real editor over ONE database in memory, a real Chromium (an ordinary US desktop
// browser with a mouse, at both widths), the card company's stand-in of T07 and one web address, partner.example, that writes
// down every request. It sets up and writes down; it judges nothing. Nothing leaves this machine.
import { mkdirSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { createServer as createSecureServer } from "node:https";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./leadgen-analytics-harness";
import { cardScript, hasBrowser, memoryKv, PriceSide } from "./t07-checkout";
import { addSite, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export { hasBrowser };
export type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const WIDTHS = [390, 1280] as const, EDITOR = "https://editor.test", HOST = "shop.t74.test", LOG = "https://partner.example/in";
const API = "/api/admin/leadgen", FOUR = 2499;
const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
export const go = (id: string, label = "Continue", action?: Obj): Obj => ({ type: "ContinueButton", question_id: id, props: { label, ...(action && { dyn: { button_action: action } }) } });
export const title = (id: string): Obj => ({ type: "QuestionHeadline", question_id: id, bind: "section_headline" });
export const emailQuestion: Obj = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } };
export const nickname: Obj = { type: "FreeTextQuestion", question_id: "q_nick", question_key: "nick", internal_field: "nick", answer_type: "string", required: false, props: { label: "Nickname" } };
export const plansOnly = { plans: true, summary: false, payment: false, guarantee: false };
export const FOUR_PLAN = { key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: FOUR, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] };
export const GUIDE = { key: "new_2", name: "Guide", kind: "one_time", addon: true, regular_cents: 999, interval: { unit: "once", count: 1 }, period: { unit: "once", count: 1 }, provider_ref: "price_guide", labels: [] };
export const list = (key: string, name: string, cents: number, coupon: string): Obj => ({ key, name, kind: "extra", items: [{ product: "new_1", price_cents: cents, provider_ref: coupon }] });
export const EARLY = list("new_8", "Early", 1999, "early"), EXIT = list("new_9", "Exit", 1249, "exit");
export const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
const launch = async () => browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t74.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t74.test",
  "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4"] });

export async function picture(page: Page, name: string, fullPage = false) {
  const dir = process.env.HAND_PICTURES;
  if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()!.width}.png`, fullPage }).catch(() => {}); }
}

interface SecureShop {
  tls: { key: Buffer; cert: Buffer };
  // Observe both ends of a request, even when the client never sees the reply.
  received?(url: URL, method: string, body: string): ((status: number, bytes: Buffer) => Promise<"cut" | undefined>) | undefined;
}

/** With an app account, use its own catalogue, a US touch visitor and no coupons. */
export async function startShop(secure?: SecureShop, account?: PriceSide) {
  for (const name of ["info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const db = createDb(), errors: string[] = [], log: { at: number; from: string; url: string; method: string; body: string }[] = [];
  const env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "t74-fixture", LEADGEN_OFFER_TOKEN_KEY: "t74-fixture", CACHE: memoryKv(),
    ...(account && { CLOUDFLARE_CF_FETCH_ENABLED: "false" }) } as unknown as Env;
  const side = account ?? new PriceSide([{ appId: "100000000000000000000001", ref: "price_four", introRef: "price_none_four", name: "Four", weeks: 4, price: { regular: FOUR } }]);
  if (!account) { side.coupon("early", FOUR - 1999); side.coupon("exit", FOUR - 1249); }
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname !== "partner.example") return side.answer(request);
    log.push({ at: Date.now(), from: "server", url: request.url, method: request.method, body: await request.text() });
    return Response.json({ ok: true });
  });
  addSite(db, "t74", "Shop", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t74', ?, 'active')").run(HOST);

  async function ask(path: string, init: { method: string; headers?: Obj; body?: string | null }) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
    const res = await admin.request(path, { ...init, body: init.method === "GET" ? undefined : init.body ?? undefined } as RequestInit, env as never, ctx);
    await Promise.all(promises);
    return res;
  }
  async function send(method: string, path: string, body?: unknown): Promise<Obj> {
    const res = await ask(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? null : JSON.stringify(body) }), said = await res.text();
    if (!res.ok) throw new Error(`SET-UP ${method} ${path}: ${res.status} ${said.slice(0, 900)}`);
    return res.status === 204 ? {} : JSON.parse(said) as Obj;
  }

  /* ---------- what the operator has saved ---------- */
  async function offer(name: string, products: Obj[], price_lists: Obj[] = []) {
    const { id } = await send("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active", products, price_lists, codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: account ? "app_account" : "email",
        ...(account && { app_api_base: account.home }), plan_source: "offer", ltv: { enabled: false } } });
    if (account) await send("GET", "/dyn/l8/offers/" + id);
    for (const [slot, kind] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const) await vaultPut(env.DB, env, { kind: "product_offer", id }, slot, [kind, "test", "fixture"].join("_"));
    return send("GET", "/dyn/l8/offers/" + id);
  }
  const listKey = (one: Obj, name: string) => String(one.price_lists.find((row: Obj) => row.name === name).key);
  async function auction(name: string, quote: Obj, offerId: string) {
    const made = await send("POST", "/auctions", { auction_name: name, quote_id: quote.num, status: "active" });
    await send("PUT", `/dyn/l8/auctions/${made.public_id}/members`, { members: [{ offer: offerId, share: 100 }] });
    return String(made.public_id);
  }
  async function screen(name: string, components: Obj[], more: Obj = {}) {
    const made = await send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components }, ...more });
    const row = db.prepare("SELECT public_id FROM leadgen_sections WHERE id = ?").get(made.id) as { public_id: string };
    return { id: Number(made.id), ref: row.public_id, name };
  }
  type Screen = Awaited<ReturnType<typeof screen>>;
  async function quote(name: string) {
    const made = await send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" }), funnel = made.funnels[0];
    const row = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(made.public_id) as { id: number };
    return { ref: String(made.public_id), num: row.id, funnel: String(funnel.public_id), variant: String(funnel.variants[0].public_id), slug: name.toLowerCase() };
  }
  type Quote = Awaited<ReturnType<typeof quote>>;
  /** The first screen on the quote's shared first page, the rest on the funnel's own pages, on the newer engine. A pop-up stands on no page: its rule opens it. */
  async function lay(q: Quote, first: Screen, own: Screen[]) {
    await send("PUT", `/variants/${q.variant}`, { sections: own.map((one, position) => ({ section_id: one.id, position })) });
    await send("PUT", `/quotes/${q.ref}/shared-page`, { name: "First", sections: [{ section_id: first.id, position: 0 }] });
    await send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const { token } = await send("GET", `/dyn/looks-move/${q.funnel}/compare`);
    await send("POST", `/dyn/looks-move/${q.funnel}`, { token });
  }
  const timers = (q: Quote, all: Obj[]) => send("PUT", "/dyn/l1/variables?quote_id=" + q.ref, { v: 1, calcs: [], timers: all, samples: {} });
  const popupRules = (q: Quote, rules: Obj[]) => send("PUT", "/dyn/l7/settings?quote=" + q.ref, { rules });
  /** Put on the site directly: the checks before publishing aren't part of this batch. */
  const live = (q: Quote) => { db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t74', ?, 1, ?)").run(q.num, q.slug); };
  /** A screen's parts as the store holds them. */
  const stored = (one: Screen) => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(one.id) as { content_json: string }).content_json).components as Obj[];

  /* ---------- the visitor's site ---------- */
  const protocol = secure ? "https" : "http";
  const handle: RequestListener = async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers(), path = incoming.url!.split("?")[0]!;
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.74");
    const payload = Buffer.concat(chunks);
    const request = new Request(`${protocol}://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: payload }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const observe = secure?.received?.(new URL(request.url), request.method, payload.toString());
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
      if (reply.status >= 400) errors.push(`${incoming.method} ${path} ${reply.status} ${body.toString().slice(0, 300)}`);
      if (observe && await observe(reply.status, body) === "cut") {
        outgoing.writeHead(reply.status, { "content-type": "application/json", "content-length": body.length });
        outgoing.write(body.subarray(0, 1), () => setTimeout(() => incoming.socket.destroy(), 50));
        return;
      }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) { errors.push("server crashed " + incoming.url + " " + String(error)); outgoing.writeHead(500).end(); }
  };
  const server = secure ? createSecureServer(secure.tls, handle) : createServer(handle);
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const site = `${protocol}://${HOST}:${(server.address() as AddressInfo).port}`;

  let visits = 0;
  /** A fresh private window, marked as a test visit unless an address is supplied. `before` runs before the page loads. */
  async function visitor(q: Quote, width: number, before?: (page: Page) => Promise<unknown>, address?: string) {
    const context = await (await launch()).newContext({ viewport: { width, height: 900 }, locale: "en-US", timezoneId: "America/New_York", userAgent: AGENT, serviceWorkers: "block",
      hasTouch: !!(secure || account), ...(secure && { ignoreHTTPSErrors: true }) });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on("pageerror", error => errors.push("page error " + error.message));
    await context.route(/^https?:\/\//, route => {
      const request = route.request(), url = new URL(request.url());
      if (url.hostname === HOST) return route.fallback();
      if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.hostname === "partner.example") {
        log.push({ at: Date.now(), from: "browser", url: url.href, method: request.method(), body: request.postData() ?? "" });
        return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "{}" });
      }
      errors.push("asked elsewhere " + url.origin);
      return route.abort();
    });
    await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string) => side.browser(operation, secret, false));
    await page.addInitScript(() => {
      globalThis.__left = [];
      globalThis.document.addEventListener("mouseout", (e: Obj) => { if (!e.relatedTarget) globalThis.__left.push([e.clientX, e.clientY]); }, true);
    });
    await before?.(page);
    if (!address) {
      const token = await mintTestToken((await testVisitSecret(env))!, q.num, { test: true }, Math.floor(Date.now() / 1000));
      address = `${site}/lg/${q.slug}?lg_test=${encodeURIComponent(token)}`;
    }
    await page.goto(address);
    const reads = async () => ((await page.locator("body").innerText()) as string).replace(/\s+/g, " ").trim();
    const named = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
    /** Types into a question's box, found by its question. */
    const typeInto = async (question: string, value: string) => {
      const box = page.locator(`[data-question-id="${question}"] input, input[data-question-id="${question}"]`).filter({ visible: true }).first();
      await box.click({ timeout: 8000 }).catch(async (error: Error) => { await picture(page, "x-no-box-" + q.slug); throw new Error(`SET-UP: no box for ${question} at ${page.url().split("?")[0]}: ${(await reads()).slice(0, 300)} | ${errors.slice(-3).join(" | ")} | ${error.message.slice(0, 120)}`); });
      await box.pressSequentially(value, { delay: 10 });
    };
    return { page, reads, named, typeInto,
      email: `buyer${++visits}-${Date.now()}@example.com`,
      async press(name: string) { await named(name).click(); },
      async close() { await context.close(); } };
  }

  /* ---------- the operator's editor, over the same store ---------- */
  const writes: { method: string; path: string; status: number; answer: string }[] = [], slow: { path?: RegExp; ms: number; answered: number[] } = { ms: 0, answered: [] };
  async function editor(width: number, options: { height?: number; regular?: boolean; runtime?: boolean } = {}) {
    const settings = { viewport: { width, height: options.height ?? 1000 }, serviceWorkers: "block" as const, locale: "en-US" };
    // Empty userDataDir gives the ordinary editor and its new tabs their own disposable profile.
    const desk = options.regular ? await chromium.launchPersistentContext("", settings) : await (await launch()).newContext(settings);
    const page = desk.pages()[0] ?? await desk.newPage();
    desk.setDefaultTimeout(12_000);
    page.on("dialog", one => { one.accept().catch(() => {}); });
    await desk.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (options.runtime && url.origin === EDITOR && url.pathname.startsWith("/lg/runtime/") && method === "GET") {
        const { ctx, promises } = ctxCapture();
        const res = await leadgenPublicRouter.request(url.href, { headers: request.headers() }, { ...env, EDGE_INNER: "1" }, ctx);
        const body = Buffer.from(await res.arrayBuffer());
        await Promise.all(promises);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
      }
      if (url.origin !== EDITOR || !/^\/(api\/)?admin\//.test(url.pathname)) return route.abort();
      if (/double-count-check/.test(url.pathname)) return route.fulfill({ json: { warnings: [] } });
      const res = await ask(url.pathname + url.search, { method, headers: request.headers(), body: request.postData() }), body = Buffer.from(await res.arrayBuffer());
      if (method !== "GET" && !/preview|check/.test(url.pathname)) writes.push({ method, path: url.pathname, status: res.status, answer: body.toString().slice(0, 500) });
      if (slow.path?.test(url.pathname)) { await wait(slow.ms); slow.answered.push(Date.now()); }
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    return operator(page);
  }

  return { db, env, side, errors, log, writes, slow, send, offer, listKey, auction, screen, quote, lay, timers, popupRules, live, stored, visitor, editor, site,
    async close() {
      for (const one of browser?.contexts() ?? []) await one.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals(); vi.restoreAllMocks(); db.close();
    } };
}
export type Shop = Awaited<ReturnType<typeof startShop>>;
export type Visit = Awaited<ReturnType<Shop["visitor"]>>;

/** What the operator does in the section editor, by the words on the screen. */
function operator(page: Page) {
  const settle = async () => { await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {}); await page.waitForTimeout(400); };
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const control = (label: string) => page.locator("[data-insp-control]:visible").filter({ has: page.locator(".form-label, label, legend").filter({ hasText: new RegExp(`^\\s*${esc(label)}`) }) }).last();
  return {
    page, settle, control,
    path: (section: string, quote: string) => `${EDITOR}/admin/leadgen/sections/${section}/edit?quote_id=${quote}`,
    async open(section: string, quote: string) { await page.goto("about:blank"); await page.goto(this.path(section, quote)); await settle(); },
    /** Presses the outline's row with these words; at 390 Layers stands behind its own tab. */
    async layer(words: RegExp) {
      const row = page.locator("[data-outline-row]").filter({ hasText: words }).first();
      await row.waitFor({ state: "attached" });
      for (let i = 0; i < 20 && !await row.isVisible(); i++) { await page.locator('[data-rail-tab="layers"]').click().catch(() => {}); await page.waitForTimeout(200); }
      await row.click();
      await page.locator("[data-insp-entry]:visible").first().waitFor();
    },
    async tab(name: string) { await page.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click(); await page.waitForTimeout(200); },
    async unfold(words: RegExp) {
      const summary = page.locator("summary:visible").filter({ hasText: words }).first();
      await summary.waitFor();
      if (!await summary.evaluate(one => (one.parentElement as unknown as { open: boolean }).open)) await summary.click();
      await page.waitForTimeout(250);
    },
    /** Save in the top bar; answers what the server said to the section's PATCH. On a live funnel it asks for whom: Save for all. */
    async save() {
      const sent = page.waitForResponse(res => res.request().method() === "PATCH" && /\/sections\/lgs_\w+$/.test(new URL(res.url()).pathname), { timeout: 15_000 });
      sent.catch(() => {});
      await page.locator("#lg-section-save").click();
      const all = page.locator("[data-insp-save-all]:visible");
      await Promise.race([sent, all.waitFor({ timeout: 15_000 }).then(() => all.click())]).catch(() => {});
      const status = (await sent).status();
      await page.waitForTimeout(1200); await settle();
      return status;
    },
    /** Picks this choice of a control, a list or a row of buttons. */
    async choose(label: string, choice: string) {
      const one = control(label); await one.waitFor();
      const box = one.locator("select").first();
      if (await box.count()) await box.selectOption({ label: choice });
      else await one.locator("button, label, [role=radio]").filter({ hasText: new RegExp(`^\\s*${esc(choice)}\\s*$`) }).first().click();
      await page.waitForTimeout(300);
    },
    async type(label: string, value: string) { const box = control(label).locator("input, textarea").first(); await box.fill(value); await box.press("Tab"); await page.waitForTimeout(300); },
    async words() { return ((await page.locator("body").innerText()) as string).replace(/\s+/g, " "); },
  };
}
export type Operator = Awaited<ReturnType<Shop["editor"]>>;
