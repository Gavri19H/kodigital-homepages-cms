// A checkout whose buyer comes back from the bank in ANOTHER browser: the real worker on a local port, any number of real
// browsers of their own (nothing shared, only the first one signed in), and stand-ins for the app account, the card company
// and the bank. Built on t12-bank.ts, which has one browser, one buyer and one plan. Nothing leaves this machine.
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { PriceSide } from "./t07-checkout";
import { BankSide, type Way, type Who } from "./t12-bank";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type { Way, Who };

/** The plan that is bought costs PAID; the one that is picked beforehand costs OTHER_PRICE. In cents. */
export const PAID = 2499, BEFORE = 3499, OTHER_PRICE = 5999;
export const PLAN = "Four weeks", OTHER = "Twelve weeks", THANKS = "Your plan is on its way.", GO = "See the plans", CLAIM = "Claim my discount";
const HOST = "shop.t17.test", BANK = "https://bank.example.com", EXIT_COUPON = "FIXTURE_EXIT";
export const BUYERS = [
  { id: "000000000000000000000001", token: "fixture-buyer", email: "first.buyer@example.com" },
  { id: "000000000000000000000002", token: "fixture-second", email: "second.buyer@example.com" },
];

/** T12's card company with more than one customer, and without two kindnesses the real one doesn't have: a purchase's
 *  notes are not on its payment, and lists only hold the customer that was asked for. */
class ManyBuyers extends BankSide {
  readonly customers: Fields[] = [];
  versions = new Set<string>();
  constructor(plans: ConstructorParameters<typeof PriceSide>[0]) {
    super(plans);
    const inner = this as unknown as Fields, run = inner.cards.bind(this), app = inner.app.bind(this);
    const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
    const matches = (query: URLSearchParams) => {
      const wanted = [...(query.get("query") ?? "").matchAll(/:\s*(["'])(.*?)\1/g)].map(one => one[2]!);
      return (row: Fields) => wanted.every(value => JSON.stringify({ email: row.email, metadata: row.metadata, customer: row.customer }).includes(JSON.stringify(value)))
        && ["email", "customer"].every(name => !query.get(name) || row[name] === query.get(name));
    };
    inner.cards = (method: string, parts: string[], query: URLSearchParams, body: Fields): [number, unknown] => {
      const [kind, id] = parts, post = method === "POST";
      if (kind === "customers") {
        if (!post && (!id || id === "search")) return [200, list(this.customers.filter(matches(query)))];
        if (id) inner.customer = this.customers.find(row => row.id === id);
        const out = run(method, parts, query, body);
        if (!id) this.customers.push(inner.customer);
        return out;
      }
      if (kind === "invoice_payments" && !post) {
        const sub = this.owner(query.get("payment[payment_intent]") ?? "");
        return [200, list(sub ? [{ id: "inpay_" + sub.id, object: "invoice_payment", invoice: "in_" + sub.id, status: sub.intent.status === "succeeded" ? "paid" : "open",
          amount_requested: sub.intent.amount, currency: "usd", payment: { type: "payment_intent", payment_intent: sub.intent.id } }] : [])];
      }
      if (kind === "subscriptions" && !post && (!id || id === "search")) {
        const [, all] = run("GET", ["subscriptions"], query, body);
        return [200, list(all.data.filter(matches(query)))];
      }
      if (post && !id && body.customer) inner.customer = this.customers.find(row => row.id === body.customer);
      const out = run(method, parts, query, body);
      if (kind === "subscriptions" && post && !id && out[0] === 200) {
        const sub = inner.subs.get(out[1].id);
        sub.intent.metadata = {};
        // The payment itself names its invoice only in the card company's older language.
        if ([...this.versions].some(version => version && version < "2025-03-31")) sub.intent.invoice = "in_" + sub.id;
        return [200, inner.subscription(sub)];
      }
      if (kind === "invoices" && out[0] === 200) {
        const sub = inner.subs.get(out[1].subscription);
        out[1].parent = { type: "subscription_details", subscription_details: { subscription: sub.id, metadata: sub.metadata } };
        out[1].customer = sub.customer;
      }
      return out;
    };
    inner.app = (request: Request, url: URL) => {
      const buyer = BUYERS.find(one => request.headers.get("Authorization") === "Bearer " + one.token);
      if (!buyer || buyer === BUYERS[0] && this.customers.length < 2 && url.pathname !== "/users/profile") return app(request, url);
      if (url.pathname === "/users/profile") return Response.json({ success: true, data: { user: { id: buyer.id, email: buyer.email } } });
      if (url.pathname !== "/stripe/subscription/status") return app(request, url);
      const paid = [...inner.subs.values()].find((sub: Fields) => sub.intent.status === "succeeded" && this.customers.find(row => row.id === sub.customer)?.email === buyer.email);
      const primary = paid ? { planId: this.plans.find(plan => plan.ref === paid.price)?.appId, provider: "stripe", providerSubscriptionId: paid.id, status: "active" } : null;
      return Response.json({ success: true, data: { hasPrimarySubscription: !!primary, isPremium: !!primary, primarySubscription: primary,
        specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] } });
    };
  }
  override async answer(request: Request) { this.versions.add(request.headers.get("Stripe-Version") ?? ""); return super.answer(request); }
  /** The purchase a payment belongs to. */
  owner(payment: string): Fields | undefined { return [...(this as unknown as Fields).subs.values()].find((sub: Fields) => sub.intent.id === payment); }
}

// The card company's script in the page. A confirmed payment leaves for the bank, and the page's call never comes back.
const cardScript = `
window.Stripe = function () {
  const own = new WeakMap(); let pressed;
  const make = first => {
    const made = {};
    const elements = {
      create(kind, options) {
        const heard = {}, fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
        const paypal = kind === "expressCheckout" && window.__standInPayPal && options?.paymentMethods?.paypal !== "never";
        let root;
        const element = {
          on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); },
          off() { return element; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {},
          unmount() { root?.remove(); }, destroy() { root?.remove(); },
          mount(target) {
            root = document.createElement("div");
            if (paypal) {
              const button = document.createElement("button");
              button.type = "button"; button.textContent = "PayPal"; button.dataset.standInPaypal = "";
              button.onclick = () => {
                let go = true;
                fire("click", { expressPaymentType: "paypal", resolve() {}, reject() { go = false; } });
                if (!go) return;
                pressed = "PayPal";
                fire("confirm", { expressPaymentType: "paypal", paymentFailed() {} });
              };
              root.append(button);
            } else if (kind === "payment") root.textContent = "Test card";
            (typeof target === "string" ? document.querySelector(target) : target).append(root);
            setTimeout(() => {
              const all = { applePay: false, googlePay: false, paypal };
              fire("ready", kind === "expressCheckout" ? { availablePaymentMethods: paypal ? all : undefined } : {});
              if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: Object.fromEntries(Object.entries(all).map(([name, available]) => [name, { available }])) });
              if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } });
            }, 0);
          },
        };
        return made[kind] = element;
      },
      getElement: kind => made[kind] ?? null, update(next) { Object.assign(own.get(elements), next); },
      fetchUpdates: async () => ({}), submit: async () => ({}),
    };
    own.set(elements, { ...first });
    return elements;
  };
  const read = secret => window.__standInCards("read", secret);
  const confirm = async options => {
    const way = pressed || "bank check"; pressed = undefined;
    const answer = await window.__standInLeave(options.clientSecret ?? own.get(options.elements)?.clientSecret, way, options.confirmParams?.return_url);
    if (answer.error) return { error: answer.error };
    location.href = answer.url;
    return new Promise(() => {});
  };
  return {
    elements: make, confirmPayment: confirm, confirmSetup: confirm,
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmCardPayment: (clientSecret, data) => confirm({ clientSecret, confirmParams: data }),
    handleNextAction: ({ clientSecret }) => read(clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read,
  };
};`;

function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown; until: number }>();
  const get = async (key: string, options?: unknown) => {
    const row = rows.get(key);
    if (!row || row.until <= Date.now()) return null;
    const type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return type === "json" ? JSON.parse(row.value) : type === "arrayBuffer" ? new TextEncoder().encode(row.value).buffer : row.value;
  };
  return {
    get, getWithMetadata: async (key: string, options?: unknown) => ({ value: await get(key, options), metadata: rows.get(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }) => {
      rows.set(key, { value: String(value), metadata: options?.metadata, until: options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : Infinity });
    },
    delete: async (key: string) => { rows.delete(key); },
    list: async (options?: { prefix?: string }) => ({ keys: [...rows.keys()].filter(key => key.startsWith(options?.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}

/** What the finishing request meets, once: an error 500 or silence, before the shop has done its work or after. */
export type Trouble = "500 before" | "500 after" | "silence before" | "silence after";
export interface Reply { path: string; page: boolean; status: number; sent: string; headers: string; body: string }
/** What stood on the screen in one painted picture: its words (and what is typed in its fields) and its buttons. */
export interface Seen { text: string; buttons: string[] }
/** One browser: a context of its own with its own cookies, storage and internet address. */
export interface Visit { page: Page; context: BrowserContext; seen: Seen[]; replies: Reply[]; errors: string[] }
export interface Setup { way: Way; who: Who; exit?: boolean; width?: number }
export interface Shop {
  side: ManyBuyers; address: string;
  trouble: { payment: string; kind: Trouble; met?: string } | undefined;
  /** What every visitor's page asks for on the first screen: never the finishing request, even when it carries the whole address. */
  usual: Set<string>;
  /** What the page asked for when the shop had to talk to the card company: a finishing request too, when the page comes back. */
  aboutMoney: Set<string>;
  browser(signedIn?: (typeof BUYERS)[number]): Promise<Visit>;
  close(): Promise<void>;
}

let browser: Browser | undefined;
export async function closeBrowsers() { await browser?.close(); browser = undefined; }

async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
  return json as Fields;
}

export async function openShop(setup: Setup): Promise<Shop> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t17-fixture", CACHE: memoryKv() } as unknown as Env;
  const row = (n: number, name: string, weeks: number, cents: number) => ({ appId: "10000000000000000000000" + n, ref: "price_fixture" + n, introRef: "price_fixturefirst" + n, name, weeks, price: { regular: cents } });
  const plan = row(1, PLAN, 4, setup.exit ? BEFORE : PAID), other = row(2, OTHER, 12, OTHER_PRICE);
  const side = new ManyBuyers([plan, other]);
  if (setup.exit) side.coupon(EXIT_COUPON, BEFORE - PAID);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));

  addSite(sqlite, "t17", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t17', ?, 'active')").run(HOST);
  const product = (one: typeof plan, key: string) => ({ key, name: one.name, kind: "subscription", addon: false, regular_cents: one.price.regular,
    interval: { unit: "week", count: one.weeks }, period: { unit: "week", count: one.weeks }, app_plan_id: one.appId, provider_ref: one.ref,
    plan_type_label: one.weeks + "_week", labels: [], ...(one === other && { renews_into: "new_1" }) });
  // A live offer, as for real visitors: a test offer needs a mark in the address that a real return doesn't have.
  const offer = await ok(sqlite, "POST", "/dyn/l8/offers", {
    name: "Card shop", provider: "stripe", mode: "live", status: "active", products: [product(plan, "new_1"), product(other, "new_2")],
    price_lists: setup.exit ? [{ key: "new_9", name: "Exit offer", kind: "extra", items: [{ product: "new_1", price_cents: PAID, provider_ref: EXIT_COUPON }] }] : [],
    codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: setup.way === "PayPal" }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: setup.who === "signed in" ? "app_account" : "email", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false } },
  });
  for (const [slot, value] of Object.entries({ stripe_secret_key: ["sk", "live", "fixture"].join("_"), stripe_publishable_key: ["pk", "live", "fixture"].join("_") })) {
    await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id }, slot, value);
  }
  const saved = await ok(sqlite, "GET", "/dyn/l8/offers/" + offer.id);
  const keys = Object.fromEntries(saved.products.map((one: Fields) => [one.name, one.key]));

  const screen = async (name: string, components: unknown[]) => (await ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const welcome = await screen("Welcome", [words("shop_welcome", "Two plans."),
    ...(setup.who === "email only" ? [{ type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }] : []),
    { type: "ContinueButton", question_id: "shop_go", props: { label: GO } }]);
  const paywall = await screen("Choose your plan", [{ type: "Checkout", question_id: "shop_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", products: [keys[PLAN], keys[OTHER]], picked_first: keys[OTHER] } }]);
  const thanks = await screen("Thank you", [words("shop_thanks", THANKS)]);
  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [paywall, thanks].map((section_id, position) => ({ section_id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: welcome, position: 0 }] });
  if (setup.exit) await exitDiscount(sqlite, quote, saved, [paywall, thanks]);
  // Put on the site directly: the checks before publishing aren't part of this batch.
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t17', ?, 1, 'plans')").run(quoteId);

  const visits: Visit[] = [], silent: ServerResponse[] = [];
  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const number = Number(incoming.headers["x-fixture-visit"] ?? 0), headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined && name !== "x-fixture-visit") headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2." + (10 + number));
    const path = incoming.url!.split("?")[0]!, sent = Buffer.concat(chunks).toString(), page = /text\/html/.test(incoming.headers.accept ?? "");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    // The finishing request, whatever its address: the first one that carries the payment
    // or is about money, other than the page itself and what every visitor's page asks for.
    const wait = shop.trouble;
    const met = wait && !wait.met && !page && !shop.usual.has(`${incoming.method} ${path}`) && (shop.aboutMoney.has(`${incoming.method} ${path}`) || new RegExp(wait.payment + "(?!\\d)").test(decodeURIComponent(incoming.url!) + sent)) ? wait : undefined;
    if (met) met.met = `${incoming.method} ${path}`;
    const fail = () => { if (met!.kind.startsWith("500")) outgoing.writeHead(500, { "content-type": "text/plain" }).end("Internal Server Error"); else silent.push(outgoing); };
    try {
      if (met?.kind.endsWith("before")) return fail();
      const before = side.calls.length;
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const body = Buffer.from(await reply.arrayBuffer());
      if (!page && side.calls.slice(before).some(one => one.includes(" api/"))) shop.aboutMoney.add(`${incoming.method} ${path}`);
      if (met) return fail();
      const type = reply.headers.get("content-type") ?? "";
      if (!/javascript|css|image|font/.test(type)) visits[number]?.replies.push({ path: `${incoming.method} ${path}`, page, status: reply.status, sent: incoming.url + " " + sent, headers: JSON.stringify([...reply.headers]), body: body.toString() });
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) {
      visits[number]?.errors.push("server crashed " + path + " " + String(error));
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const address = `http://${HOST}:${(server.address() as AddressInfo).port}/lg/plans`;

  const shop: Shop = { side, address, trouble: undefined, usual: new Set(), aboutMoney: new Set(),
    async browser(signedIn) {
      browser ??= await chromium.launch({ ...(process.env.T17_BROWSER && { executablePath: process.env.T17_BROWSER }), args: ["--host-resolver-rules=MAP *.t17.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t17.test"] });
      const number = visits.length;
      const context = await browser.newContext({ viewport: { width: setup.width ?? 390, height: 900 }, locale: "en-US", extraHTTPHeaders: { "x-fixture-visit": String(number) },
        userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/13${number}.0.0.0 Mobile Safari/537.36` });
      const page = await context.newPage();
      const visit: Visit = { page, context, seen: [], replies: [], errors: [] };
      visits.push(visit);
      page.setDefaultTimeout(10_000);
      await context.route(/^https?:\/\//, async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.hostname === HOST) return route.continue();
        if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
        if (url.origin === BANK) return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Bank</title><h1>Do you agree to this payment?</h1>" });
        if (url.origin !== side.home) return route.abort();
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
        if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
        return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
      });
      await page.exposeFunction("__standInCards", (_: "read", secret: string) => side.browser("read", secret, false));
      await page.exposeFunction("__standInLeave", (secret: string, way: Way, back?: string) => side.leave(secret, way, back));
      await page.exposeFunction("__standInSeen", (one: Seen) => { visit.seen.push(one); });
      page.on("pageerror", error => visit.errors.push("page error " + error.message));
      await page.addInitScript(({ account, paypal, host }) => {
        const win = globalThis as unknown as Fields;
        if (account) win.__LG_DYN_ACCOUNT__ = account;
        win.__standInPayPal = paypal;
        if (win.location.hostname !== host) return;
        // Once per painted picture, so that what stands there only for a moment is seen, and what is never painted isn't.
        let last = "";
        const look = () => {
          win.requestAnimationFrame(look);
          if (!win.document.body) return;
          const there = (el: Fields) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
          const typed = [...win.document.querySelectorAll("input,textarea")].filter((el: Fields) => el.type !== "hidden" && there(el) && !/radio|checkbox/.test(el.type)).map((el: Fields) => el.value).filter(Boolean);
          const buttons = [...win.document.querySelectorAll("button,[role=button],input[type=submit],a")].filter(there).map((el: Fields) => String(el.innerText || el.value || el.ariaLabel || "").replace(/\s+/g, " ").trim()).filter(Boolean);
          const one = { text: [win.document.body.innerText, ...typed].join("\n"), buttons }, key = JSON.stringify(one);
          if (key !== last) { last = key; win.__standInSeen(one); }
        };
        win.requestAnimationFrame(look);
      }, { account: signedIn ? { accessToken: signedIn.token, userId: signedIn.id, email: signedIn.email } : null, paypal: setup.way === "PayPal", host: HOST });
      return visit;
    },
    async close() {
      side.wake();
      for (const one of silent) one.destroy();
      for (const visit of visits) await visit.context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    } };
  return shop;
}

/** The pop-up that offers a lower price to a visitor who presses Back on the plans; its button applies the exit price list. */
async function exitDiscount(sqlite: SqliteDb, quote: Fields, offer: Fields, screens: number[]): Promise<void> {
  const button = (id: string, label: string, action: Fields) => ({ type: "ContinueButton", question_id: id, props: { label, dyn: { button_action: action } } });
  const popup = await ok(sqlite, "POST", "/sections", { section_name: "Exit offer", activity: "quote_funnel", vertical: "life", headline_text: "Wait!", status: "active", continue_mode: "button", display_mode: "popup",
    content_json: { components: [button("shop_claim", CLAIM, { do: "price_list", list: offer.price_lists[0].key }), button("shop_no", "No thanks", { do: "popup_close" })] } });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [...screens.map((section_id, position) => ({ section_id, position })),
    { section_id: popup.id, position: screens.length }] });
  const { public_id: where } = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE id = ?").get(screens[0]!) as { public_id: string };
  await ok(sqlite, "PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "exit", popup: popup.public_id, trigger: { kind: "back_press" }, where: [where], once: false }] });
}
