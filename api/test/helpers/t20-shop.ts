// The checkout of batch T20: the real worker on a local port and a real browser. The app account and the plain card
// payments are T07's stand-in; subscriptions and schedules are t20-card-company.ts. Every other address is refused.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { CardCompany, unfold, type Coupon, type Fields, type Reply, type Sub } from "./t20-card-company";
import { PriceSide } from "./t07-checkout";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

const HOST = "shop.t20.test", CARDS = "https://api.stripe.com", TOKEN = "fixture-buyer";
const BUYER = { id: "000000000000000000000001", email: "buyer@example.com" };
export const THANKS = "Your plan is on its way.";
export type Name = "A" | "B" | "four";
const plan = (n: number, title: string, weeks: number, cents: number) => ({ appId: "10000000000000000000000" + n, ref: "price_fixture" + weeks + "w", introRef: "price_fixtureno" + n, name: title, weeks, price: { regular: cents } });
type Plan = ReturnType<typeof plan>;
const PLANS = { four: plan(1, "Four weeks", 4, 2499), A: plan(2, "One week", 1, 699), B: plan(3, "Twelve weeks", 12, 4999) };

const RealDate = Date;
let ahead = 0;
class MovedDate extends RealDate {
  constructor(...args: unknown[]) { super(...((args.length ? args : [RealDate.now() + ahead]) as [number])); }
  static override now() { return RealDate.now() + ahead; }
}
const seconds = () => Math.floor((RealDate.now() + ahead) / 1000);

/** One request to the card company as it was sent, for row 5. */
export interface Sent { line: string; body: string; key: string; version: string; status: number }

export class Side extends PriceSide {
  readonly cardCompany: CardCompany;
  readonly sent: Sent[] = [];
  /** The first request that matches gets an error 500 before anything is done with it, once. */
  trip: { method: string; path: RegExp } | undefined;
  tripped = "";
  /** From the moment the buyer's card went through: who doesn't answer until it is put back. */
  failAfterPay: "card company" | "page's requests" | "the schedule's update" | undefined;
  failing: Side["failAfterPay"];
  failed: string[] = [];
  paidAt = 0;
  private readonly saved = new Map<string, { body: string; reply: Reply }>();
  private readonly firsts = new Map<Sub, Fields>();
  private readonly inner: Fields;

  /** T64 brings plans of its own, and the coupons of a sale. */
  constructor(plans: Plan[] = Object.values(PLANS), coupons?: Map<string, Coupon>) {
    super(plans);
    this.cardCompany = new CardCompany(id => { const one = plans.find(row => row.ref === id); return one && { id, cents: one.price.regular, weeks: one.weeks, ...(coupons && { product: "prod_" + one.appId }) }; }, seconds, coupons);
    const inner = this.inner = this as unknown as Fields;
    const pay = inner.pay.bind(this), app = inner.app.bind(this);
    inner.pay = (intent: Fields, way: string) => {
      if (!pay(intent, way)) return false;
      this.paidAt ||= seconds();
      const sub = [...this.firsts].find(([, first]) => first === intent)?.[0];
      if (sub) this.cardCompany.carded(sub, intent.amount);
      else if (intent.amount) this.cardCompany.charges.push({ at: seconds(), cents: intent.amount, price: "a payment of its own", currency: intent.currency });
      this.failing = this.failAfterPay; this.failAfterPay = undefined;
      return true;
    };
    // The app hears of a purchase once it is paid or its card is kept; it calls its state as the card company does.
    inner.app = (request: Request, url: URL) => {
      if (url.pathname !== "/stripe/subscription/status" || request.headers.get("Authorization") !== "Bearer " + TOKEN) return app(request, url);
      const sub = this.cardCompany.subs.find(row => row.card && row.state !== "canceled");
      const primary = sub ? { planId: plans.find(row => row.ref === sub.price)!.appId, provider: "stripe", providerSubscriptionId: sub.id, status: this.cardCompany.status(sub) } : null;
      return Response.json({ success: true, data: { hasPrimarySubscription: !!primary, isPremium: !!primary, primarySubscription: primary, specialSubscription: null,
        pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] } });
    };
  }

  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.origin !== CARDS) return super.answer(request);
    const text = await request.text(), key = request.headers.get("Idempotency-Key") ?? "", path = url.pathname.replace(/^\/v1/, "");
    const [status, reply] = this.cards20(request.method, path, text, url.searchParams, key);
    this.sent.push({ line: `${request.method} ${url.pathname}${url.search}`, body: text, key, version: request.headers.get("Stripe-Version") ?? "", status });
    return Response.json(structuredClone(reply), { status });
  }

  private cards20(method: string, path: string, text: string, search: URLSearchParams, key: string): Reply {
    const error500: Reply = [500, { error: { type: "api_error", message: "An unknown error occurred" } }];
    if (this.failing === "card company") { this.failed.push(method + " " + path); return error500; }
    if (this.failing === "the schedule's update" && method === "POST" && /^\/subscription_schedules\/./.test(path)) { this.failed.push(method + " " + path); return error500; }
    if (this.trip?.method === method && this.trip.path.test(path)) { this.trip = undefined; this.tripped = method + " " + path; return error500; }
    // [I] A request is known by its key: the same one again gets the first answer, another one under the same key is refused.
    const known = key ? this.saved.get(key) : undefined;
    if (known) return known.body === path + text ? known.reply : [400, { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters." } }];
    const reply = this.route20(method, path, text, search);
    if (key && method === "POST" && reply[0] === 200) this.saved.set(key, { body: path + text, reply: structuredClone(reply) as Reply });
    return reply;
  }

  private route20(method: string, path: string, text: string, search: URLSearchParams): Reply {
    const parts = path.split("/").filter(Boolean), [kind, id, act] = parts, form = new URLSearchParams(text), sent = unfold(form), query = unfold(search);
    if (kind === "subscriptions" || kind === "subscription_schedules") {
      const [status, reply] = this.cardCompany.request(method, path, sent, query);
      if (status !== 200 || kind !== "subscriptions") return [status, reply];
      if (method === "POST" && !id) {
        const sub = this.cardCompany.subs.at(-1)!;
        // [S/B] Nothing is due while a trial runs: then the card is only kept, by a setup intent.
        const first = this.inner.intent(sub.trialEnd === null ? sub.paid : 0, "usd", sub.metadata);
        this.firsts.set(sub, first);
        if (sent.default_payment_method && sent.payment_behavior !== "default_incomplete") this.inner.pay(first, "saved card");
        return [200, this.dress(this.cardCompany.request("GET", "/subscriptions/" + sub.id, {}, query)[1])];
      }
      return [200, reply.object === "list" ? { ...reply, data: reply.data.map((row: Fields) => this.dress(row)) } : this.dress(reply)];
    }
    if (kind === "invoices" && id !== "create_preview") {
      const sub = this.cardCompany.subs.find(row => "in_" + row.id === id);
      if (!sub) return [404, { error: { type: "invalid_request_error", code: "resource_missing" } }];
      const first = this.firsts.get(sub)!;
      if (act === "void" && first.status !== "succeeded") first.status = "canceled";
      if (act === "pay") this.inner.pay(first, "saved card");
      return [200, this.dress(this.cardCompany.showSub(sub, [])).latest_invoice];
    }
    const reply = this.inner.cards(method, parts, search, Object.fromEntries(form)) as Reply;
    if (reply[0] !== 200) this.cardCompany.beyond.push(`${reply[0]} ${method} ${path}`);
    return reply;
  }

  /** The subscription with its first invoice and what the browser needs to pay it. */
  private dress(row: Fields): Fields {
    const first = this.firsts.get(this.cardCompany.subs.find(sub => sub.id === row.id)!)!;
    const done = first.status === "succeeded", setup = first.object === "setup_intent";
    // After a renewal the latest invoice is the renewal's: docs.stripe.com/api/subscriptions/object, latest_invoice.
    const later = this.cardCompany.charges.filter(one => one.at > row.created + 3600).at(-1);
    const renewal = later && { id: "in_renewal" + later.at, object: "invoice", subscription: row.id, currency: "usd", created: later.at, status: "paid", paid: true, billing_reason: "subscription_cycle",
      total: later.cents, amount_due: later.cents, amount_paid: later.cents, payments: { object: "list", has_more: false, data: [{ payment: { type: "payment_intent", payment_intent: "pi_renewal" + later.at } }] } };
    return { ...row, default_payment_method: done ? { id: "pm_fixture", object: "payment_method", type: "card", card: { funding: "credit" } } : null,
      pending_setup_intent: setup && !done ? first : null,
      latest_invoice: renewal ?? { id: "in_" + row.id, object: "invoice", subscription: row.id, currency: "usd", created: row.created, status: setup || done ? "paid" : "open", paid: setup || done,
        billing_reason: "subscription_create", total: first.amount, amount_due: first.amount, amount_paid: first.amount_received, payment_intent: setup ? null : first,
        confirmation_secret: setup ? null : { type: "payment_intent", client_secret: first.client_secret },
        payments: { object: "list", has_more: false, data: setup ? [] : [{ payment: { type: "payment_intent", payment_intent: first.id } }] } } };
  }
}

// The card company's script in the page, as in T07's stand-in, without wallets.
const cardScript = `
window.Stripe = function () {
  const secrets = new WeakMap();
  const confirm = options => window.__standInCards("pay", options.clientSecret ?? secrets.get(options.elements));
  return {
    elements(first) {
      const made = {};
      const elements = {
        create(kind) {
          const heard = new Map(); let root;
          const fire = (name, detail) => (heard.get(name) || []).forEach(fn => fn(detail));
          const element = {
            on(name, fn) { heard.set(name, [...(heard.get(name) || []), fn]); return element; }, once(name, fn) { return element.on(name, fn); },
            off() { return element; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {}, unmount() { root?.remove(); }, destroy() { root?.remove(); },
            mount(target) {
              root = document.createElement("div");
              if (kind === "payment") root.textContent = "Test card";
              (typeof target === "string" ? document.querySelector(target) : target).append(root);
              setTimeout(() => {
                fire("ready", {});
                if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: { applePay: { available: false }, googlePay: { available: false }, paypal: { available: false } } });
                if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } });
              }, 0);
            },
          };
          return made[kind] = element;
        },
        getElement: kind => made[kind] ?? null, update() {}, fetchUpdates: async () => ({}), submit: async () => ({}),
      };
      secrets.set(elements, first?.clientSecret);
      return elements;
    },
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmPayment: confirm, confirmSetup: confirm,
    confirmCardPayment: clientSecret => confirm({ clientSecret }), confirmCardSetup: clientSecret => confirm({ clientSecret }),
    handleNextAction: ({ clientSecret }) => window.__standInCards("read", clientSecret),
    retrievePaymentIntent: secret => window.__standInCards("read", secret), retrieveSetupIntent: secret => window.__standInCards("read", secret),
  };
};`;

function memoryKv() {
  const kept = new Map<string, { value: string; metadata: unknown; until: number }>();
  const read = (key: string) => { const row = kept.get(key); return row && row.until > Date.now() ? row : undefined; };
  const shape = (value: string | undefined, options?: unknown) => {
    const type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return value === undefined ? null : type === "json" ? JSON.parse(value) : type === "arrayBuffer" ? new TextEncoder().encode(value).buffer : value;
  };
  return {
    get: async (key: string, options?: unknown) => shape(read(key)?.value, options),
    getWithMetadata: async (key: string, options?: unknown) => ({ value: shape(read(key)?.value, options), metadata: read(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }) => {
      kept.set(key, { value: String(value), metadata: options?.metadata, until: options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : Infinity });
    },
    delete: async (key: string) => { kept.delete(key); },
    list: async (options?: { prefix?: string }) => ({ keys: [...kept.keys()].filter(key => key.startsWith(options?.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}

export interface Shop { page: Page; side: Side; /** The page's own requests: address, status, answer. */ posts: string[]; later(ms: number): Promise<void>; close(): Promise<void> }

let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
  return json as Fields;
}

/** The name the offer gives a plan's free days. */
export const TRIAL_FIELD = "trial_days";

/** The page sells one plan, `sold`, with so many free days. A and B go on as the 4-week plan. */
export async function openShop(sold: Name, trialDays = 0): Promise<Shop> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  ahead = 0;
  vi.stubGlobal("Date", MovedDate);
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t20-fixture", CACHE: memoryKv() } as unknown as Env;
  const side = new Side(), posts: string[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(sqlite, "t20", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t20', ?, 'active')").run(HOST);
  const names = ["four", "A", "B"] as const;
  const offer = await ok(sqlite, "POST", "/dyn/l8/offers", {
    name: "Card shop", provider: "stripe", mode: "test", status: "active",
    products: names.map((name, i) => { const one = PLANS[name]; return { key: "new_" + (i + 1), name: one.name, kind: "subscription", addon: false, regular_cents: one.price.regular,
      interval: { unit: "week", count: one.weeks }, period: { unit: "week", count: one.weeks }, app_plan_id: one.appId, provider_ref: one.ref, plan_type_label: one.weeks === 1 ? "1_week_trial" : one.weeks + "_week", labels: [],
      ...(name !== "four" && { renews_into: "new_1" }), ...(name === sold && trialDays && { [TRIAL_FIELD]: trialDays }) }; }),
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "app_account", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false } },
  });
  for (const [slot, value] of Object.entries({ stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" })) {
    await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id }, slot, value);
  }
  const product = (await ok(sqlite, "GET", "/dyn/l8/offers/" + offer.id)).products.find((row: Fields) => row.name === PLANS[sold].name);
  if (trialDays && product[TRIAL_FIELD] !== trialDays) throw new Error("The offer didn't keep the free days; a product is " + JSON.stringify(product));

  const screen = async (name: string, components: unknown[]) => (await ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const welcome = await screen("Welcome", [words("shop_welcome", "One plan."), { type: "ContinueButton", question_id: "shop_go", props: { label: "See the plan" } }]);
  const screens = [await screen("Choose your plan", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", products: [product.key], picked_first: product.key } }]),
    await screen("Thank you", [words("shop_thanks", THANKS)])];
  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: screens.map((section_id, position) => ({ section_id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: welcome, position: 0 }] });
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t20', ?, 1, 'plans')").run(quoteId);

  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers(), path = incoming.url!.split("?")[0]!, post = incoming.method === "POST";
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.7");
    if (post && side.failing === "page's requests") { side.failed.push("page " + path); outgoing.writeHead(500, { "content-type": "application/json" }).end('{"error":"Unavailable"}'); return; }
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const body = Buffer.from(await reply.arrayBuffer());
      if (post) posts.push(`${path} ${reply.status} ${body.toString().slice(0, 300)}`);
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) { posts.push("crashed " + path + " " + String(error)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t20.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t20.test"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: "en-US" });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  // The page's clock runs as always, until `later` puts it forward: a laptop that was closed for a while.
  await page.clock.install();
  await page.route(/^https?:\/\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === HOST) return route.continue();
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__standInCards", (what: "read" | "pay", secret: string) => side.browser(what, secret, false));
  page.on("pageerror", error => posts.push("page error " + error.message));
  await page.addInitScript(account => { (globalThis as unknown as Fields).__LG_DYN_ACCOUNT__ = account; }, { accessToken: TOKEN, userId: BUYER.id, email: BUYER.email });
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, seconds());
  await page.goto(`http://${HOST}:${(server.address() as AddressInfo).port}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
  await page.getByText("See the plan").click();
  return { page, side, posts,
    async later(ms) { ahead += ms; await page.clock.fastForward(ms); },
    async close() {
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    } };
}
