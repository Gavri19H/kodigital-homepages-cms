// The set-up of batch T29: one invented funnel (email, checkout, thank-you; for T29.3 an extra offer behind the payment, for
// T29.4 a question before the email), the real editor and the real worker over ONE database in memory, a real browser, and
// stand-ins for the card company, the PayPro shop and the app account that write down every request with its fields.
// The money side is T07's stand-in (t07-checkout.ts). Nothing leaves this machine: every other address is refused.
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { expect, vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { ctxCapture } from "./leadgen-analytics-harness";
import { reads as readsScreen, readsFirst } from "./reads-first";
import { hasBrowser, PriceSide } from "./t07-checkout";
import { addSite, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export { hasBrowser };
export type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const PLAN = "Plan A", EXTRA = "Extra class", THANKS = "Your plan is on its way.", GO = "Continue", SKIP = "No thanks";
export const EDITOR = "https://editor.test", WHERE = "Where do you live?";
const HOST = "shop.t29.test", CARDS = "https://api.stripe.com", PAYPRO = "store.payproglobal.com", API = "/api/admin/leadgen";
const TOKEN = "fixture-buyer", BUYER = { id: "000000000000000000000001", email: "buyer@example.com" };
const PLAN_ID = "100000000000000000000001", EXTRA_ID = "100000000000000000000003";
export const PRICE_REF = "price_fixture4", EXTRA_REF = "price_fixtureextra";
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** One request a stand-in got: who got it, method and address, its fields flat (query and body together). */
export interface Asked { to: "card company" | "app account" | "PayPro"; line: string; fields: [string, string][]; status: number }

function flat(value: unknown, at = ""): [string, string][] {
  if (value === null || typeof value !== "object") return [[at, String(value ?? "")]];
  return Object.entries(value).flatMap(([key, one]) => flat(one, at ? `${at}.${key}` : key));
}

/** The money side: T07's stand-in, with every request written down, a slow card company, a card that is declined and an
 *  app account that answers the extra offer as told. */
export class Side extends PriceSide {
  readonly asked29: Asked[] = [];
  /** Milliseconds the card company takes to make a purchase and to take a card. */
  slowCards = 0;
  /** So many presses come back declined. */
  declines = 0;
  declined = 0;
  payproPaid = false;
  /** The app account's answers to the extra offer, in turn; the last one stays. */
  special: Array<[number, Fields]> = [];
  write(to: Asked["to"], method: string, url: URL, text: string): Asked {
    let body: [string, string][] = [];
    if (text) { try { body = flat(JSON.parse(text)); } catch { body = [...new URLSearchParams(text)]; } }
    const row: Asked = { to, line: `${method} ${url.origin}${url.pathname}`, fields: [...url.searchParams, ...body], status: 0 };
    this.asked29.push(row);
    return row;
  }
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), text = request.method === "GET" ? "" : await request.clone().text();
    const row = this.write(url.origin === CARDS ? "card company" : url.hostname === PAYPRO ? "PayPro" : "app account", request.method, url, text);
    const reply = await this.reply29(request, url);
    row.status = reply.status;
    return reply;
  }
  private async reply29(request: Request, url: URL): Promise<Response> {
    if (url.origin === CARDS && request.method === "POST" && /^\/v1\/(subscriptions|payment_intents)$/.test(url.pathname) && this.slowCards) await wait(this.slowCards);
    if (url.origin === this.home && request.method === "POST" && url.pathname === "/stripe/subscription/special" && this.special.length) {
      const [status, body] = this.special.length > 1 ? this.special.shift()! : this.special[0]!;
      return Response.json(body, { status });
    }
    if (url.origin === this.home && url.pathname === "/stripe/subscription/status" && this.payproPaid) {
      return Response.json({ success: true, data: { hasPrimarySubscription: true, isPremium: true, specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [],
        primarySubscription: { planId: this.opened.at(-1)?.searchParams.get("x-planId") ?? PLAN_ID, provider: "payproglobal", providerOrderId: "7700001", status: "active" } } });
    }
    return super.answer(request);
  }
  async card(operation: "read" | "pay", secret: string) {
    if (operation === "pay" && this.slowCards) await wait(this.slowCards);
    if (operation === "pay" && this.declines > 0) {
      this.declines--; this.declined++;
      return { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } };
    }
    return this.browser(operation, secret, false);
  }
  /** The purchases made at the card company: every subscription and every payment that was made, whatever its state. */
  get purchases() { return this.asked29.filter(one => one.to === "card company" && /^POST .*\/v1\/subscriptions$/.test(one.line)); }
  /** The PayPro checkouts a browser really opened. */
  readonly opened: URL[] = [];
}

/** The plan IDs and price IDs a stand-in was handed empty: in a field, or as the missing end of an address. */
export function emptyIds(asked: Asked[]) {
  return asked.flatMap(one => [
    ...one.fields.filter(([name, value]) => !value.trim() && /plan|price/i.test(name) && !/price_?list|price_data|label/i.test(name)).map(([name]) => `${one.line}: ${name} is empty`),
    ...(/\/(prices|plans)\/$|\/(undefined|null)$/.test(one.line) ? [`${one.line}: ends without an ID`] : []),
  ]);
}

// The card company's script in the page: a card line, and what a checkout asks of it.
const cardScript = `window.Stripe = function () {
  const secrets = new WeakMap();
  const make = first => { const made = {}; const elements = {
    create(kind) { const heard = {}; let root; const fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
      const element = { on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); }, off() { return element; },
        update() {}, focus() {}, blur() {}, clear() {}, collapse() {}, unmount() { root?.remove(); }, destroy() { root?.remove(); },
        mount(target) { root = document.createElement("div"); if (kind === "payment") root.textContent = "Test card 4242";
          (typeof target === "string" ? document.querySelector(target) : target).append(root);
          setTimeout(() => { fire("ready", {}); if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: {} });
            if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } }); }, 0); } };
      return made[kind] = element; },
    getElement: kind => made[kind] ?? null, update() {}, fetchUpdates: async () => ({}), submit: async () => ({}) };
    secrets.set(elements, first?.clientSecret); return elements; };
  const pay = async options => window.__standInCards("pay", options.clientSecret ?? secrets.get(options.elements)), read = secret => window.__standInCards("read", secret);
  return { elements: make, confirmPayment: pay, confirmSetup: pay, confirmCardPayment: secret => pay({ clientSecret: secret }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }), createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    handleNextAction: ({ clientSecret }) => read(clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read };
};`;

function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown }>();
  const get = async (key: string, options?: unknown) => {
    const value = rows.get(key)?.value, type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return value === undefined ? null : type === "json" ? JSON.parse(value) : type === "arrayBuffer" ? new TextEncoder().encode(value).buffer : value;
  };
  return {
    get, getWithMetadata: async (key: string, options?: unknown) => ({ value: await get(key, options), metadata: rows.get(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown }) => { rows.set(key, { value: String(value), metadata: options?.metadata }); },
    delete: async (key: string) => { rows.delete(key); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...rows.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "", cacheStatus: null }),
  };
}

export interface Setup {
  provider?: "stripe" | "paypro";
  /** Buyer identity: "email" (Email address) or "app_account" (App account). */
  identity?: "email" | "app_account";
  /** Plan source: "offer" (This offer) or "app_account" (App account). */
  source?: "offer" | "app_account";
  /** The buyer is signed in at the app account before the checkout. */
  signedIn?: boolean;
  /** Plan A has its App plan ID. */
  planId?: boolean;
  /** The extra offer: its App plan ID and its Add-on route; and a screen for it after the payment. */
  extra?: { planId?: string; route?: string; screen?: boolean };
  /** Prices in the visitor's currency, with one row: GB, GBP, 0.80, 2 decimals. */
  pounds?: boolean;
  /** The first screen asks where the visitor lives. */
  asksCountry?: boolean;
  /** More settings of the Checkout part. */
  checkout?: Fields;
  width?: number;
}

let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
const button = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });

export async function openShop(setup: Setup = {}) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const provider = setup.provider ?? "stripe", width = setup.width ?? 390, phone = width < 768;
  const sqlite = createDb(), errors: string[] = [], serverPosts: string[] = [];
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t29-fixture", LEADGEN_OFFER_TOKEN_KEY: "t29-fixture", CACHE: memoryKv() } as unknown as Env;
  const side = new Side([
    { appId: PLAN_ID, ref: PRICE_REF, introRef: "price_fixture4first", name: PLAN, weeks: 4, price: { regular: 2499 } },
    { appId: EXTRA_ID, ref: EXTRA_REF, introRef: "price_fixtureextrafirst", name: EXTRA, weeks: 4, price: { regular: 999 } },
  ]);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(sqlite, "t29", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t29', ?, 'active')").run(HOST);

  async function ask(path: string, init: { method: string; headers?: Fields; body?: string | null }) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
    const res = await admin.request(path, { ...init, body: init.method === "GET" ? undefined : init.body ?? undefined } as RequestInit, env as never, ctx);
    await Promise.all(promises);
    return res;
  }
  async function send(method: string, path: string, body?: unknown): Promise<Fields> {
    const res = await ask(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? null : JSON.stringify(body) }), text = await res.text();
    if (!res.ok) throw new Error(`SET-UP ${method} ${path}: ${res.status} ${text.slice(0, 700)}`);
    return JSON.parse(text) as Fields;
  }

  /* ---------- the offer ---------- */
  const plan = (key: string, name: string, cents: number, ref: string, more: Fields) => ({ key, name, kind: "subscription", addon: false, regular_cents: cents,
    interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: ref, labels: [], ...more });
  const saved = await send("POST", "/dyn/l8/offers", {
    name: "Shop offer", provider, mode: "live", status: "active",
    products: [plan("new_1", PLAN, 2499, provider === "stripe" ? PRICE_REF : "99000004", { plan_type_label: "4_week", ...(setup.planId && { app_plan_id: PLAN_ID }) }),
      ...(setup.extra ? [plan("new_2", EXTRA, 999, EXTRA_REF, { addon: true, ...(setup.extra.route && { addon_route: setup.extra.route }), ...(setup.extra.planId && { app_plan_id: setup.extra.planId }) })] : [])],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
      currency: setup.pounds ? { code: "USD", show: "visitor", rates: [{ country: "GB", currency: "GBP", rate: 0.8, decimals: 2 }] } : { code: "USD", show: "offer", rates: [] } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: setup.identity ?? "email", plan_source: setup.source ?? "offer", app_api_base: side.home, ltv: { enabled: false }, ...(provider === "paypro" && { paypro: { delivery: "iframe" } }) },
  });
  const keys = provider === "stripe" ? { stripe_secret_key: ["sk", "live", "fixture"].join("_"), stripe_publishable_key: ["pk", "live", "fixture"].join("_") }
    : { app_internal_key: "fixture-internal", paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" };
  for (const [slot, value] of Object.entries(keys)) await vaultPut(env.DB, env, { kind: "product_offer", id: saved.id }, slot, value);
  const offer = () => send("GET", "/dyn/l8/offers/" + saved.id);
  const keyOf = async (name: string) => (await offer()).products.find((one: Fields) => one.name === name).key as string;

  /* ---------- the screens ---------- */
  const screen = (name: string, components: unknown[]) => send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } });
  const country = setup.asksCountry && await screen(WHERE, [{ type: "ButtonAnswerGroup", question_id: "shop_country", question_key: "lives_in", internal_field: "lives_in", answer_type: "enum", required: true,
    props: { label: "Your country", auto_advance: false }, choices: ["UK", "US"].map(one => ({ label: one, value: one.toLowerCase(), analytics_id: "lives_" + one.toLowerCase() })) }, button("shop_on", GO)]);
  const email = await screen("Your email", [{ type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, button("shop_go", GO)]);
  const checkout = await screen("Choose your plan", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: saved.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: await keyOf(PLAN), ...setup.checkout } }]);
  const extra = setup.extra?.screen ? await screen("One more thing", [{ type: "Checkout", question_id: "shop_extra", props: { source: { offer: saved.id }, mode: "one_tap",
    show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme", price_shown: "total", products: [await keyOf(EXTRA)] } }, button("shop_skip", SKIP)]) : undefined;
  const thanks = await screen("Thank you", [words("shop_thanks", THANKS)]);

  const quote = await send("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"], status: "active" }), funnel = String(quote.funnels[0].public_id);
  const [first, ...rest] = [country, email, checkout, extra, thanks].filter(Boolean) as Fields[];
  await send("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: rest.map((one, position) => ({ section_id: one.id, position })) });
  await send("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first!.id, position: 0 }] });
  await send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
  await send("POST", `/dyn/looks-move/${funnel}`, { token });
  // Put on the site directly: the checks before publishing aren't part of this batch.
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t29', ?, 1, 'plans')").run(row.id);
  const publicId = (one: Fields) => (sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE id = ?").get(one.id) as { public_id: string }).public_id;
  /** A screen's parts as the store holds them. */
  const stored = (one: Fields) => JSON.parse((sqlite.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(one.id) as { content_json: string }).content_json).components as Fields[];

  /* ---------- the visitor's site: every answer of our own server to a payment step can be held back ---------- */
  const slow = { ourServer: 0 };
  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers(), path = incoming.url!.split("?")[0]!;
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.29");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
      if (path.startsWith("/lg/dyn/pay/")) { serverPosts.push(`${path.slice(12)} ${reply.status} ${body.toString().slice(0, 700)}`); if (slow.ourServer) await wait(slow.ourServer); }
      if (reply.status >= 400) errors.push(`${incoming.method} ${path} ${reply.status} ${body.toString().slice(0, 300)}`);
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) { errors.push("server crashed " + incoming.url + " " + String(error)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const address = `http://${HOST}:${(server.address() as AddressInfo).port}/lg/plans`;

  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t29.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t29.test"] });
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, locale: "en-US", isMobile: phone, hasTouch: phone,
    ...(phone && { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" }) });
  await context.route(/^https?:\/\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === HOST) return route.continue();
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.hostname === PAYPRO) {
      if (url.pathname === "/paid") { side.payproPaid = true; return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "{}" }); }
      side.write("PayPro", request.method(), url, request.postData() ?? "").status = 200; side.opened.push(url);
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><button onclick="fetch('https://${PAYPRO}/paid')">Pay at PayPro</button>` });
    }
    if (url.origin !== side.home) { errors.push("asked elsewhere " + url.origin); return route.abort(); }
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await readsFirst(page);
  page.on("pageerror", error => errors.push("page error " + error.message));
  await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string) => side.card(operation, secret));
  if (setup.signedIn) await page.addInitScript(account => { (globalThis as unknown as Fields).__LG_DYN_ACCOUNT__ = account; }, { accessToken: TOKEN, userId: BUYER.id, email: BUYER.email });

  /* ---------- the operator's editor, over the same store ---------- */
  const writes: { method: string; path: string; body: string; status: number; answer: string }[] = [];
  async function editor(path: string, at = 1280): Promise<Page> {
    const desk = await browser!.newContext({ viewport: { width: at, height: 1000 }, serviceWorkers: "block" }), tab = await desk.newPage();
    tab.setDefaultTimeout(12_000);
    tab.on("dialog", one => { one.accept().catch(() => {}); });
    await desk.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method();
      if (url.origin !== EDITOR || !/^\/(api\/)?admin\//.test(url.pathname)) return route.abort();
      if (/double-count-check/.test(url.pathname)) return route.fulfill({ json: { warnings: [] } });
      const res = await ask(url.pathname + url.search, { method, headers: request.headers(), body: request.postData() }), body = Buffer.from(await res.arrayBuffer());
      if (method !== "GET" && !/preview|check/.test(url.pathname)) writes.push({ method, path: url.pathname, body: request.postData() ?? "", status: res.status, answer: body.toString().slice(0, 600) });
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    await tab.goto(EDITOR + path);
    await tab.waitForLoadState("networkidle").catch(() => {});
    await tab.waitForTimeout(500);
    return tab;
  }

  /* ---------- the visitor's hand and eye ---------- */
  const reads = async () => (await page.locator("body").innerText()).replace(/[ \t\u00a0]+/g, " ");
  const sees = (text: string | RegExp) => expect.poll(reads, { timeout: 15_000 }).toMatch(typeof text === "string" ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : text);
  const named = (name: string | RegExp) => page.getByRole("button", { name }).filter({ visible: true }).first();
  const press = async (name: string | RegExp) => { const one = named(name); if (phone) await one.tap(); else await one.click(); };
  /** The button that pays: it stands in the Checkout and is ready to be pressed. */
  const payReady = async (name: string | RegExp = /\b(pay|buy|subscribe|purchase|start|get)\b/i) => { await expect.poll(() => named(name).isEnabled().catch(() => false), { timeout: 15_000 }).toBe(true); return named(name); };
  return {
    page, side, errors, serverPosts, writes, slow, address, offer, send, stored, editor, reads, sees, press, named, payReady,
    offerPath: "/admin/leadgen/dyn/l8/offers/" + saved.id,
    sectionPath: (one: Fields) => `/admin/leadgen/sections/${publicId(one)}/edit?quote_id=${quote.public_id}`,
    screens: { country: country as Fields, email, checkout, extra, thanks },
    async open() { await page.goto(address); },
    /** From the email screen to the checkout, with its button that can be pressed. */
    async toCheckout(name?: string | RegExp) {
      const box = page.locator("input:visible").first();
      await box.waitFor();
      if (!await box.inputValue()) await box.pressSequentially(BUYER.email, { delay: 10 });
      await readsScreen(page);
      await press(GO);
      return payReady(name);
    },
    /** Pays in the PayPro window that stands in the page. */
    async payAtPayPro() { await page.frameLocator("iframe").getByRole("button", { name: "Pay at PayPro" }).click(); },
    async picture(name: string, of: Page = page) { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await of.screenshot({ path: `${dir}/${name}-${of.viewportSize()!.width}.png`, fullPage: true }); } },
    async close() {
      for (const one of browser?.contexts() ?? []) await one.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    },
  };
}
export type Shop = Awaited<ReturnType<typeof openShop>>;
