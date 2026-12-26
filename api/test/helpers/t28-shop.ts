// The set-up of batch T28: a dynamic funnel with a checkout, 390 wide, and one made-up partner (a connection that sends to an
// address of its own) that writes down every request it gets. The real worker on a local port, a real browser, stand-ins for the
// app account, the card company (t07-checkout.ts) and the PayPro shop. Nothing leaves this machine.
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { expect, vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { hasBrowser as here, PriceSide } from "./t07-checkout";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const PLAN = "Plan A", GO = "Continue", THANKS = "Your plan is on its way.", CLAIM = "Claim my discount", NO = "No thanks";
export const BUYER = "buyer@example.com", PHOTO = "shop_photo", AFTER_ACCOUNT = "That is all.", MAKE = "Make my account";
const HOST = "shop.t28.test", PARTNER = "https://partner-one.example/moments", TOKEN = "fixture-buyer", COUPON = "FIXTURE_EXIT";
const FULL = 2499, LOWER = 1249, BUYER_ID = "000000000000000000000001";

/** The moments that are switched on for the partner, each with the values it is told ("amount" = This moment: amount; "price" =
 *  Checkout: Today's price, as the editor's own plan for 'Pop-up converted' has it: the pop-up's moments carry no price of their own). */
export type Moments = Record<string, string[]>;
export interface Told { moment: string; [field: string]: unknown }
export interface Setup {
  way?: "card" | "PayPro"; moments: Moments; width?: number;
  /** The email screen registers the buyer in the app account. */
  registers?: boolean;
  /** 'Purchase' leaves out returning buyers. */
  leavesOutReturning?: boolean;
  /** The card company lists a plan this buyer paid once and that has ended. */
  earlierPlan?: boolean;
  exit?: boolean; photo?: boolean; account?: boolean;
  /** T67 keeps a separate intervening page and optionally removes the confirmation after saving. */
  destination?: { repeat: boolean };
  /** Use the same worker and private browser with a non-payment quote. */
  buildQuote?(sqlite: SqliteDb, api: (method: string, path: string, body?: unknown) => Promise<Fields>): Promise<string>;
  beforeVisit?(page: Page): Promise<void>;
  /** What the visitor's address carries after the question mark. */
  link?: string;
}
export interface Shop {
  page: Page; side: Stands; errors: string[];
  /** Everything the partner got so far, in the order the page sent it, without the number each moment carries. */
  told(): Told[];
  /** Every request to the partner as it left: address, headers and body. */
  raw(): string[];
  /** Waits until nothing at all was sent for so long that a late one would have come. */
  quiet(ms?: number): Promise<void>;
  sees(text: string | RegExp): Promise<void>;
  press(name: string | RegExp): Promise<void>;
  /** From the email screen to the checkout, with the plan's price on it. */
  toCheckout(): Promise<void>;
  buy(): Promise<void>;
  picture(name: string): Promise<void>;
  close(): Promise<void>;
}
interface Call { method: string; path: string; body: string }

/** T07's card company and app account, and an app account that takes a new buyer and a password. */
export class Stands extends PriceSide {
  readonly app28: Call[] = [];
  readonly partner: Array<{ at: number; raw: string; body: Fields }> = [];
  /** How many times the app account refuses the password with an error 500. */
  refusals = 0;
  payproPaid = false;
  get subs28(): Map<string, Fields> { return (this as unknown as Fields).subs; }
  passwords(): Call[] { return this.app28.filter(one => /password/i.test(one.body) && !/register/.test(one.path)); }
  hears(url: string, headers: unknown, body: string) {
    let read: Fields; try { read = JSON.parse(body); } catch { read = { moment: "unread", body }; }
    this.partner.push({ at: Date.now(), raw: url + " " + JSON.stringify(headers) + " " + body, body: read });
  }
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "partner-one.example") { this.hears(url.href, [...request.headers], await request.text()); return Response.json({ ok: true }); }
    if (url.origin !== this.home || /^\/stripe\/plans/.test(url.pathname)) return super.answer(request);
    const body = request.method === "GET" ? "" : await request.text();
    this.app28.push({ method: request.method, path: url.pathname, body });
    const user = { id: BUYER_ID, _id: BUYER_ID, email: BUYER };
    if (url.pathname === "/auth/register") return Response.json({ success: true, data: { user, accessToken: TOKEN, token: TOKEN } });
    if (url.pathname === "/stripe/subscription/status") {
      const paid = [...this.subs28.values()].find(sub => sub.intent.status === "succeeded" && !sub.canceled);
      const primary = paid ? { planId: this.plans[0]!.appId, provider: "stripe", providerSubscriptionId: paid.id, status: "active" }
        : this.payproPaid ? { planId: this.plans[0]!.appId, provider: "payproglobal", providerOrderId: "7700001", status: "active" } : null;
      return Response.json({ success: true, data: { hasPrimarySubscription: !!primary, isPremium: !!primary, primarySubscription: primary, specialSubscription: null,
        pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] } });
    }
    if (request.method !== "GET" && /password/i.test(body) && this.refusals > 0) { this.refusals--; return Response.json({ success: false }, { status: 500 }); }
    return Response.json({ success: true, data: { user } });
  }
  /** A plan this buyer bought long ago, paid, and that has ended. */
  async oldPlan() {
    const ask = async (method: string, path: string, body?: Record<string, string>) => (await super.answer(new Request("https://api.stripe.com/v1/" + path, { method, body: body && new URLSearchParams(body) }))).json() as Promise<Fields>;
    const customer = await ask("POST", "customers", { email: BUYER, "metadata[userId]": BUYER_ID });
    const plan = await ask("POST", "subscriptions", { customer: customer.id, "items[0][price]": this.plans[0]!.ref, default_payment_method: "pm_fixture" });
    await ask("DELETE", "subscriptions/" + plan.id);
    const ended = Math.floor(Date.now() / 1000) - 100 * 86400;
    Object.assign(this.subs28.get(plan.id)!, { created: ended - 28 * 86400, start_date: ended - 28 * 86400, canceled_at: ended, ended_at: ended });
  }
}

// The card company's script in the page: a card line, and a payment that goes through.
const cardScript = `window.Stripe = function () {
  const secrets = new WeakMap();
  const make = first => { const made = {}; const elements = {
    create(kind) { const heard = {}; let root; const fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
      const element = { on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); }, off() { return element; },
        update() {}, focus() {}, blur() {}, clear() {}, collapse() {}, unmount() { root?.remove(); }, destroy() { root?.remove(); },
        mount(target) { root = document.createElement("div"); if (kind === "payment") root.textContent = "Test card";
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
    list: async () => ({ keys: [...rows.keys()].map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}

export const hasBrowser = here || !!process.env.T28_BROWSER;
let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }

async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`SET-UP ${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 700)}`);
  return json as Fields;
}
const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
const value = (name: string, from: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: from } } } });
const button = (id: string, label: string, action?: Fields) => ({ type: "ContinueButton", question_id: id, props: { label, ...(action && { dyn: { button_action: action } }) } });

async function buildShop(setup: Setup, sqlite: SqliteDb, env: Env, side: Stands): Promise<string> {
  const paypro = setup.way === "PayPro", known = !!setup.registers;
  const makeOffer = async (provider: "stripe" | "paypro", fallback?: string) => {
    const saved = await ok(sqlite, "POST", "/dyn/l8/offers", {
      name: provider + " shop", provider, mode: "live", status: "active",
      products: [{ key: "new_1", name: PLAN, kind: "subscription", addon: false, regular_cents: FULL, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
        app_plan_id: side.plans[0]!.appId, provider_ref: provider === "stripe" ? side.plans[0]!.ref : "99000004", plan_type_label: "4_week", labels: [] }],
      price_lists: setup.exit ? [{ key: "new_9", name: "Exit offer", kind: "extra", items: [{ product: "new_1", price_cents: LOWER, provider_ref: COUPON }] }] : [],
      codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } },
      payment_settings: { identity: known || paypro ? "app_account" : "email", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false },
        ...(provider === "paypro" && { paypro: { delivery: "iframe" } }), ...(fallback && { fallback_offer_id: fallback }) },
    });
    const keys = provider === "stripe" ? { stripe_secret_key: ["sk", "live", "fixture"].join("_"), stripe_publishable_key: ["pk", "live", "fixture"].join("_") }
      : { app_internal_key: "fixture-internal", paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" };
    for (const [slot, value] of Object.entries(keys)) await vaultPut(env.DB, env, { kind: "product_offer", id: saved.id }, slot, value);
    return ok(sqlite, "GET", "/dyn/l8/offers/" + saved.id);
  };
  const card = await makeOffer("stripe"), offer = paypro ? await makeOffer("paypro", card.id) : card;

  const screen = async (name: string, components: unknown[], more: Fields = {}) => ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components }, ...more });
  const email = await screen(setup.destination ? "Email" : "Your email", [{ type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, button("shop_go", GO)]);
  const checkout = await screen(setup.destination ? "Checkout" : "Choose your plan", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: offer.products[0].key } },
  ...(setup.photo ? [words("shop_long", "What the plan holds. ".repeat(80)),
    { type: "ImageBlock", question_id: PHOTO, props: { logoMediaId: "made-up/walk.png", alt: "A walk" }, design_overrides: { size: { height: { custom_px: 400, exact: true } } } },
    words("shop_under", "More about the plan. ".repeat(160))] : [])]);
  const question = (id: string, label: string, more: Fields = {}) => ({ type: "FreeTextQuestion", question_id: id, question_key: id, internal_field: id, answer_type: "string", required: more.dyn === undefined, props: { label, ...more } });
  const form = [
    words("shop_account", "Account page"),
    question("password", "Password", { dyn: { secret: true, hidden_typing: { min_length: 8 } } }),
    question("repeat", "Repeat", { dyn: { secret: true, hidden_typing: { min_length: 8, must_match: "password" } } }),
    button("shop_make", GO),
  ];
  const after = setup.destination ? await screen("Account", form) : await screen("Thank you", setup.account
    ? [question("first_name", "First name"), question("password", "Password", { dyn: { secret: true, hidden_typing: { min_length: 8 } } }),
      // "After success" belongs to the editor's Create account form, which always has the password's second box.
      question("password_again", "Repeat the password", { dyn: { secret: true, hidden_typing: { must_match: "password" } } }), button("shop_make", MAKE)] : [words("shop_thanks", THANKS)]);
  const next = setup.destination ? await screen("Next", [words("shop_next", "Next page"), button("shop_on", GO)]) : undefined;
  const last = setup.destination ? await screen("Done", [words("shop_done", "Done page")]) : setup.account ? await screen("The end", [words("shop_end", AFTER_ACCOUNT)]) : undefined;
  const popup = setup.exit ? await screen("Exit offer", [button("shop_claim", CLAIM, { do: "price_list", list: offer.price_lists[0].key }), button("shop_no", NO, { do: "popup_close" })], { headline_text: "Wait!", display_mode: "popup" }) : undefined;

  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] }), funnel = quote.funnels[0];
  await ok(sqlite, "PUT", "/variants/" + funnel.variants[0].public_id, { sections: [checkout, after, next, last, popup].filter(Boolean).map((one, position) => ({ section_id: one!.id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: email.id, position: 0 }] });
  const ref = (one: Fields) => (sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE id = ?").get(one.id) as { public_id: string }).public_id;
  if (popup) await ok(sqlite, "PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "exit", popup: ref(popup), trigger: { kind: "back_press" }, where: [ref(checkout)], once: false }] });

  const saveDestination = (target: Fields) => ok(sqlite, "PATCH", "/sections/" + after.id, {
    dyn: { create_account: { after_success: { [funnel.public_id]: ref(target) } } },
  });
  if (last && !setup.destination) await saveDestination(last);

  // The email question is filled from the link's "email" (Flow, answers from the link).
  if (setup.link) { const at = "/dyn/l12/flow?quote_id=" + quote.public_id, now = await ok(sqlite, "GET", at); await ok(sqlite, "PUT", at, { ...(now.settings ?? now), v: 1, prefill: [{ param: "email", question: "answer:email" }] }); }

  const partner = "11111111-1111-4111-8111-111111111111", app = "22222222-2222-4222-8222-222222222222", at = `/dyn/l11/quotes/${quote.public_id}/connectors`, now = await ok(sqlite, "GET", at);
  const plan = new Map<string, Fields[]>(), cell = (moment: string, one: Fields) => plan.set(moment, [...plan.get(moment) ?? [], { event: "", rules: {}, fields: [], ...one }]);
  for (const [moment, told] of Object.entries(setup.moments)) cell(moment, { key: "tell-" + moment.replace(/_/g, "-"), connector_id: partner, event: moment,
    rules: { ...(moment === "part_seen" && { parts: [PHOTO] }), ...(moment === "purchase" && setup.leavesOutReturning && { on_existing: "skip_returning_purchase" }) },
    fields: [{ name: "moment", source: { const: moment } }, { name: "number", source: { event: "event_id" } }, ...told.map(name => value(name, name === "price" ? "ready:price" : "ready:m_" + name))] });
  if (known || setup.account) cell("email_given", { key: "make", connector_id: app, op: "register", rules: { on_existing: "reset_password" }, fields: [value("email", "ready:m_email")] });
  if (setup.account) cell("button_tapped", { key: "set", connector_id: app, op: "set_password", rules: { screens: [ref(after)], ...(setup.destination && { how_often: "always" }) },
    fields: [...(setup.destination ? [] : [value("firstName", "answer:first_name")]), value("password", "answer:password")] });
  await ok(sqlite, "PUT", at, { v: 1, connectors: [{ id: partner, name: "Partner one", kind: "web", web: { method: "POST", url: PARTNER, headers: [], body: "json" } },
    ...(known || setup.account ? [{ id: app, name: "App", kind: "app_account", app_account: { base_url: side.home } }] : [])], plan: [...plan].map(([moment, cells]) => ({ moment, cells })), ...("revision" in now && { revision: now.revision }) });

  if (setup.destination && last) {
    await saveDestination(last);
    const path = "/sections/" + after.id;
    if (!setup.destination.repeat) {
      await ok(sqlite, "PATCH", path, { content_json: { components: form.filter(part => part.question_id !== "repeat") } });
    }
    const saved = await ok(sqlite, "GET", path);
    expect(saved.dyn?.create_account?.after_success?.[funnel.public_id], "saved destination").toBe(ref(last));
    expect(saved.content_json.components.some((part: Fields) => part.question_id === "repeat")).toBe(setup.destination.repeat);
  }

  return quote.public_id;
}

export async function openShop(setup: Setup): Promise<Shop> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb(), paypro = setup.way === "PayPro";
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t28-fixture", CACHE: memoryKv() } as unknown as Env;
  const side = new Stands([{ appId: "100000000000000000000001", ref: "price_fixture1", introRef: "price_fixturefirst1", name: PLAN, weeks: 4, price: { regular: FULL } }]);
  if (setup.exit) side.coupon(COUPON, FULL - LOWER);
  if (setup.earlierPlan) await side.oldPlan();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(sqlite, "t28", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t28', ?, 'active')").run(HOST);

  const quoteId = setup.buildQuote
    ? await setup.buildQuote(sqlite, (method, path, body) => ok(sqlite, method, path, body))
    : await buildShop(setup, sqlite, env, side);
  // Put on the site directly: the checks before publishing aren't part of this batch.
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quoteId) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t28', ?, 1, 'plans')").run(row.id);

  const errors: string[] = [];
  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.28");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      if (reply.status >= 400) errors.push(`${incoming.method} ${incoming.url!.split("?")[0]} ${reply.status} ${(await reply.clone().text()).slice(0, 300)}`);
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(Buffer.from(await reply.arrayBuffer()));
    } catch (error) { errors.push("server crashed " + incoming.url + " " + String(error)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const address = `http://${HOST}:${(server.address() as AddressInfo).port}/lg/plans${setup.link ? "?" + setup.link : ""}`;

  browser ??= await chromium.launch({ ...(process.env.T28_BROWSER && { executablePath: process.env.T28_BROWSER }), args: ["--host-resolver-rules=MAP *.t28.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t28.test"] });
  const width = setup.width ?? 390, phone = width < 768;
  const context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, locale: "en-US", isMobile: phone, hasTouch: phone,
    ...(phone && { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" }) });
  const page = await context.newPage(), sent = new Map<string, number>();
  let lastSent = Date.now();
  page.setDefaultTimeout(12_000);
  page.on("pageerror", error => errors.push("page error " + error.message));
  // Every moment is a request of its own that waits for no other: the order is the one in which the page sent them.
  page.on("request", request => {
    if (request.method() === "GET") return;
    lastSent = Date.now();
    const body = request.postData() ?? "";
    for (const [, id] of body.matchAll(/"event_id":"([^"]+)"/g)) if (!sent.has(id!)) sent.set(id!, sent.size);
  });
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#7aa88f"/><circle cx="400" cy="400" r="220" fill="#f4e3b2"/></svg>';
  await context.route(/^https?:\/\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (/made-up(\/|%2F)walk/.test(url.pathname)) return route.fulfill({ contentType: "image/svg+xml", body: picture });
    if (url.hostname === HOST) return route.continue();
    if (url.hostname === "partner-one.example") {
      side.hears(url.href, request.headers(), request.postData() ?? "");
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: "{}" });
    }
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.hostname === "store.payproglobal.com") { side.payproOpened++; side.calls.push("PAYPRO " + url.href); return route.fulfill({ contentType: "text/html", body: "<!doctype html><button onclick=\"fetch('https://store.payproglobal.com/paid')\">Pay at PayPro</button>" }); }
    if (url.origin !== side.home) { errors.push("asked elsewhere " + url.origin); return route.abort(); }
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string) => side.browser(operation, secret, false));
  await setup.beforeVisit?.(page);
  await page.goto(address, { waitUntil: setup.buildQuote ? "commit" : "load" });

  const press = async (name: string | RegExp) => {
    const one = page.getByRole("button", { name }).filter({ visible: true }).first();
    if (phone) await one.tap(); else await one.click();
  };
  const sees = async (text: string | RegExp) => { await expect.poll(() => page.locator("body").innerText(), { timeout: 15_000 }).toMatch(typeof text === "string" ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : text); };
  return {
    page, side, errors, sees, press,
    told: () => side.partner.map((one, i) => ({ ...one, place: sent.get(String(one.body.number)) ?? 1000 + i }))
      .sort((a, b) => a.place - b.place).map(({ body: { number: _number, event: _event, ...rest } }) => rest as Told),
    raw: () => side.partner.map(one => one.raw),
    async quiet(ms = 4000) {
      const from = Date.now(), latest = () => Math.max(from, lastSent, ...side.partner.map(one => one.at));
      while (Date.now() - latest() < ms && Date.now() - from < 30_000) await page.waitForTimeout(100);
    },
    async toCheckout() {
      const box = page.locator("input[type=email]:visible, input:visible").first();
      await box.waitFor();
      if (!await box.inputValue()) await box.pressSequentially(BUYER, { delay: 10 });
      await press(GO);
      await sees("$24.99");
    },
    async buy() {
      const pay = page.getByRole("button", { name: /\b(pay|buy|subscribe|purchase|start)\b/i }).filter({ visible: true }).first();
      await expect.poll(() => pay.isEnabled().catch(() => false), { timeout: 15_000 }).toBe(true);
      if (phone) await pay.tap(); else await pay.click();
      if (paypro) {
        await page.frameLocator("iframe").getByRole("button", { name: "Pay at PayPro" }).click();
        side.payproPaid = true;
      }
    },
    async picture(name) { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: `${dir}/${name}-${width}.png` }); } },
    async close() {
      if (process.env.T28_LOG) appendFileSync(process.env.T28_LOG, [page.url(), await page.locator("body").innerText().catch(String), JSON.stringify(side.partner.map(one => one.body)), JSON.stringify(side.app28), side.calls.join("\n"), side.unknown.join("\n"), errors.join("\n"), "======", ""].join("\n"));
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    },
  };
}
