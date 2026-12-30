// A checkout whose buyer has to go to the bank: the real worker on a local port, a real browser, and stand-ins for the
// app account, the card company (from t07-checkout.ts) and the bank's or PayPal's own page. Nothing leaves this machine.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { readsFirst } from "./reads-first";
import { PriceSide } from "./t07-checkout";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Way = "bank check" | "PayPal";
export type Who = "signed in" | "email only";
export interface Setup {
  way: Way; who: Who;
  /** Prices from the card company (the offer names its price), or from the app's plan list. */
  prices: "card company" | "app";
  /** One week at 24.99 that goes on as four weeks at 39.99, instead of four weeks at 24.99. */
  renews?: boolean;
  /** A monthly extra, bought with one tap on the screen after the payment. In cents. */
  extra?: number;
  width?: number;
}

export const PAID = 2499, LATER = 2999, MONTHLY = 3999;
export const PLAN = "Your plan", NEXT = "Four weeks", EXTRA = "Coaching", THANKS = "Your plan is on its way.";
export const EMAIL = "buyer@example.com";
const HOST = "shop.t12.test", BANK = "https://bank.example.com", TOKEN = "fixture-buyer", BUYER = "000000000000000000000001";

const RealDate = Date;
let ahead = 0;
/** The worker's clock can be put forward, so that nobody waits a real minute. */
class MovedDate extends RealDate {
  constructor(...args: unknown[]) { super(...((args.length ? args : [RealDate.now() + ahead]) as [number])); }
  static override now() { return RealDate.now() + ahead; }
}

export class BankSide extends PriceSide {
  /** The next request that matches gets this treatment, once: never reaches the shop, or is done and its answer is lost. */
  trip: { path: RegExp; kind: "never arrives" | "answer lost" } | undefined;
  tripped = "";
  private frozen = new Map<string, unknown>();
  readonly made: Fields[] = [];
  constructor(plans: ConstructorParameters<typeof PriceSide>[0]) {
    super(plans);
    const inner = this as unknown as Fields;
    const draw = inner.subscription.bind(this);
    // A purchase keeps the price it was made with, whatever the plan costs later.
    inner.subscription = (sub: Fields, expanded?: boolean) => {
      const out = draw(sub, expanded);
      const line = out.items.data[0];
      if (!this.frozen.has(sub.id)) { this.frozen.set(sub.id, structuredClone(line.price)); this.made.push(sub); }
      line.price = this.frozen.get(sub.id);
      return out;
    };
  }
  /** Purchases that are paid and not taken back. */
  get purchases() { return this.made.filter(sub => sub.intent.status === "succeeded" && !sub.canceled); }
  private find(match: (row: Fields) => boolean): Fields | undefined { return [...(this as unknown as Fields).intents.values()].find(match); }

  /** The card company sends the browser to the bank. */
  leave(secret: string, way: Way, back: string | undefined) {
    const intent = this.find(row => row.client_secret === secret);
    if (!intent) return { error: { type: "invalid_request_error", code: "resource_missing", message: "No such payment_intent" } };
    if (!["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status)) {
      return { error: { type: "invalid_request_error", code: "payment_intent_unexpected_state", message: "This payment can't be confirmed in its state.", payment_intent: intent } };
    }
    if (!back) { this.unknown.push("no return_url"); return { error: { type: "invalid_request_error", message: "A return_url is needed." } }; }
    const url = `${BANK}/check?${new URLSearchParams({ id: intent.id })}`;
    Object.assign(intent, { status: "requires_action", way, back, payment_method: "pm_fixture", last_payment_error: null,
      next_action: { type: "redirect_to_url", redirect_to_url: { url, return_url: back } } });
    return { url };
  }
  /** The buyer's answer on the bank's page. Gives the address the card company sends the browser back to. */
  decide(id: string, yes: boolean): string {
    const intent = this.find(row => row.id === id)!;
    const setup = intent.object === "setup_intent", name = setup ? "setup_intent" : "payment_intent";
    if (intent.status === "requires_action") {
      intent.next_action = null;
      if (yes) {
        intent.status = "requires_confirmation";
        (this as unknown as Fields).pay(intent, intent.way === "PayPal" ? "wallet" : "card");
      } else {
        // As the real one: the payment is open again, has no way to pay any more, and names why.
        const error = intent.way === "PayPal"
          ? { code: "payment_method_provider_decline", decline_code: "generic_decline", type: "card_error", message: "The payment was declined by the provider." }
          : { code: name + "_authentication_failure", type: "invalid_request_error", message: "The provided PaymentMethod has failed authentication. You can provide payment_method_data or a new PaymentMethod to attempt to fulfill this PaymentIntent again." };
        Object.assign(intent, { status: "requires_payment_method", payment_method: null, [setup ? "last_setup_error" : "last_payment_error"]: error });
      }
    }
    const back = new URL(intent.back);
    back.searchParams.set(name, id);
    back.searchParams.set(name + "_client_secret", intent.client_secret);
    back.searchParams.set("redirect_status", intent.status === "succeeded" ? "succeeded" : "failed");
    return back.href;
  }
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

export interface Shop {
  page: Page; side: BankSide;
  /** Every text the buyer had in front of them on the shop's pages, in order. */
  shown: string[];
  /** What the shop answered the page: address, status and body. */
  replies: { path: string; status: number; sent: string; body: string }[];
  /** Puts the shop's and the browser's clock forward for every page opened from now on. */
  later(ms: number): Promise<void>;
  close(): Promise<void>;
}

let browser: Browser | undefined;
export async function closeBank() { await browser?.close(); browser = undefined; }

async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
  return json as Fields;
}

export async function openShop(setup: Setup): Promise<Shop> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  ahead = 0;
  vi.stubGlobal("Date", MovedDate);
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t12-fixture", CACHE: memoryKv() } as unknown as Env;
  const row = (n: number, name: string, weeks: number, cents: number) => ({ appId: "10000000000000000000000" + n, ref: "price_fixture" + n, introRef: "price_fixturefirst" + n, name, weeks, price: { regular: cents } });
  const plan = row(1, PLAN, setup.renews ? 1 : 4, PAID), next = row(2, NEXT, 4, MONTHLY), extra = row(3, EXTRA, 4, setup.extra ?? 0);
  // The app's list says of every plan that isn't four weeks long that it goes on as the first one in the list.
  const side = new BankSide([...(setup.renews ? [next] : []), plan, ...(setup.extra ? [extra] : [])]);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));

  addSite(sqlite, "t12", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t12', ?, 'active')").run(HOST);
  const product = (one: typeof plan, key: string) => ({ key, name: one.name, kind: "subscription", addon: one === extra, regular_cents: one.price.regular,
    interval: { unit: "week", count: one.weeks }, period: { unit: "week", count: one.weeks }, app_plan_id: one.appId, provider_ref: one.ref,
    ...(one !== extra && { plan_type_label: one.weeks === 1 ? "1_week_trial" : one.weeks + "_week" }), labels: [], ...(one === plan && setup.renews && { renews_into: "new_2" }) });
  const offer = await ok(sqlite, "POST", "/dyn/l8/offers", {
    name: "Card shop", provider: "stripe", mode: "test", status: "active",
    products: [product(plan, "new_1"), ...(setup.renews ? [product(next, "new_2")] : []), ...(setup.extra ? [product(extra, "new_3")] : [])],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: setup.way === "PayPal" }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: setup.who === "signed in" ? "app_account" : "email", plan_source: setup.prices === "app" ? "app_account" : "offer", app_api_base: side.home, ltv: { enabled: false } },
  });
  for (const [slot, value] of Object.entries({ stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" })) {
    await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id }, slot, value);
  }
  const keys = Object.fromEntries((await ok(sqlite, "GET", "/dyn/l8/offers/" + offer.id)).products.map((one: Fields) => [one.name, one.key]));

  const screen = async (name: string, components: unknown[]) => (await ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const checkout = (id: string, name: string, tap: boolean) => ({ type: "Checkout", question_id: id, props: { source: { offer: offer.id }, mode: tap ? "one_tap" : "buy",
    show: { plans: true, summary: !tap, payment: !tap, guarantee: false }, plans_look: "theme", price_shown: "total", products: [keys[name]], ...(!tap && { picked_first: keys[name] }) } });
  const welcome = await screen("Welcome", [words("shop_welcome", "One plan."),
    ...(setup.who === "email only" ? [{ type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }] : []),
    { type: "ContinueButton", question_id: "shop_go", props: { label: "See the plan" } }]);
  const screens = [await screen("Choose your plan", [checkout("shop_checkout", PLAN, false)]),
    ...(setup.extra ? [await screen("One more thing", [checkout("shop_extra", EXTRA, true)])] : []), await screen("Thank you", [words("shop_thanks", THANKS)])];
  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: screens.map((section_id, position) => ({ section_id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: welcome, position: 0 }] });
  // Put on the site directly: the checks before publishing aren't part of this batch.
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t12', ?, 1, 'plans')").run(quoteId);

  const shown: string[] = [], replies: Shop["replies"] = [];
  const server: Server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.7");
    const path = incoming.url!.split("?")[0]!, sent = Buffer.concat(chunks).toString();
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    const trip = incoming.method === "POST" && side.trip?.path.test(path) ? side.trip : undefined;
    if (trip) { side.trip = undefined; side.tripped = `${trip.kind}: ${path}`; }
    try {
      if (trip?.kind === "never arrives") { outgoing.writeHead(503, { "content-type": "application/json" }).end('{"error":"Unavailable"}'); return; }
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const body = Buffer.from(await reply.arrayBuffer());
      side.calls.push(`page ${incoming.method} ${path} ${reply.status}`);
      if (incoming.method === "POST") replies.push({ path, status: reply.status, sent, body: body.toString().slice(0, 4000) });
      if (trip) {
        // The line breaks in the middle of the answer. Without a first byte the browser would quietly ask again by itself.
        outgoing.writeHead(reply.status, { "content-type": "application/json", "content-length": String(body.length) });
        outgoing.write(body.subarray(0, 1), () => incoming.socket.destroy());
        return;
      }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) {
      side.calls.push("page crashed " + path + " " + String(error));
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;

  browser ??= await chromium.launch({ ...(process.env.T12_BROWSER && { executablePath: process.env.T12_BROWSER }), args: ["--host-resolver-rules=MAP *.t12.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t12.test"] });
  const context = await browser.newContext({ viewport: { width: setup.width ?? 390, height: 900 }, locale: "en-US" });
  const page = await context.newPage();
  await readsFirst(page);
  page.setDefaultTimeout(10_000);
  await page.route(/^https?:\/\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === HOST) return route.continue();
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.origin === BANK) {
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Bank</title><h1>Do you agree to this payment?</h1>
        <button data-yes>Yes, pay</button> <button data-no>No, refuse</button>
        <script>for (const button of document.querySelectorAll("button")) button.onclick = async () => {
          location.href = await window.__standInDecide(new URLSearchParams(location.search).get("id"), "yes" in button.dataset);
        }</script>` });
    }
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__standInCards", (_: "read", secret: string) => side.browser("read", secret, false));
  await page.exposeFunction("__standInLeave", (secret: string, way: Way, back?: string) => side.leave(secret, way, back));
  await page.exposeFunction("__standInDecide", (id: string, yes: boolean) => side.decide(id, yes));
  await page.exposeFunction("__standInShown", (text: string) => { if (shown.at(-1) !== text) shown.push(text); });
  page.on("pageerror", error => side.calls.push("page error " + error.message));
  await page.addInitScript(({ account, paypal, host }) => {
    const win = globalThis as unknown as Fields;
    if (account) win.__LG_DYN_ACCOUNT__ = account;
    win.__standInPayPal = paypal;
    if (win.location.hostname !== host) return;
    let last = "";
    const tell = () => { const text = win.document.body?.innerText ?? ""; if (text !== last) win.__standInShown(last = text); };
    new win.MutationObserver(tell).observe(win.document, { childList: true, subtree: true, characterData: true, attributes: true });
  }, { account: setup.who === "signed in" ? { accessToken: TOKEN, userId: BUYER, email: EMAIL } : null, paypal: setup.way === "PayPal", host: HOST });
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));
  await page.goto(`http://${HOST}:${port}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
  if (setup.who === "email only") await page.locator("input:visible").first().fill(EMAIL);
  await page.getByText("See the plan").click();
  return { page, side, shown, replies,
    async later(ms) {
      ahead += ms;
      await page.addInitScript(by => {
        const win = globalThis as unknown as Fields, Before = win.Date;
        win.Date = class extends Before { constructor(...args: unknown[]) { super(...(args.length ? args : [Before.now() + by])); } static now() { return Before.now() + by; } };
      }, ms);
    },
    async close() {
      side.wake();
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    } };
}
