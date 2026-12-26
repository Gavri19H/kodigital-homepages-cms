// The set-up of batch T85: the real worker, its registered minute job and a real Chromium over ONE database in memory, with
// stand-ins for the card company (T20's subscriptions and schedules), the bank and Facebook. One clock for the worker, the
// database and the card company, which the test puts forward. It sets up and writes down; it judges nothing. Nothing leaves here.
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { createRequire } from "node:module";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { hasBrowser, memoryKv, READER } from "./t07-checkout";
import type { Sub } from "./t20-card-company";
import { Side } from "./t20-shop";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

export { hasBrowser };
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const SITE = "https://club.example", BANK = "https://bank.example.com", CARDS = "https://api.stripe.com", PIXEL = "1234567890";
export const MINUTE = 60_000, HOUR = 60 * MINUTE, THANKS = "Thanks screen", LINE = "Renews at $24.99 every 4 weeks";
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

const RealDate = Date;
let ahead = 0;
class MovedDate extends RealDate {
  constructor(...args: unknown[]) { super(...((args.length ? args : [RealDate.now() + ahead]) as [number])); }
  static override now() { return RealDate.now() + ahead; }
}
/** The database's own clock (datetime('now'), unixepoch(), CURRENT_TIMESTAMP, the defaults of its tables) goes with the worker's. */
function moveDatabaseClock(db: SqliteDb) {
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => SqliteDb };
  const own = new DatabaseSync(":memory:"), set = db as unknown as { function(name: string, options: object, run: (...args: unknown[]) => unknown): void };
  const now = () => new RealDate(RealDate.now() + ahead).toISOString().replace("T", " ").replace("Z", "");
  const ask = (name: string, args: unknown[]) => Object.values(own.prepare(`SELECT ${name}(${args.map(() => "?").join()})`).get(...args) as Row)[0];
  for (const name of ["datetime", "date", "time", "julianday", "unixepoch", "strftime"]) {
    const at = name === "strftime" ? 1 : 0;
    set.function(name, { varargs: true }, (...args) => ask(name, (args.length === at ? [...args, "now"] : args).map((one, i) => i === at && String(one).toLowerCase() === "now" ? now() : one)));
  }
  for (const [name, as] of [["current_timestamp", "datetime"], ["current_date", "date"], ["current_time", "time"]] as const) set.function(name, {}, () => ask(as, [now()]));
}

const plan = (n: number, name: string, weeks: number, cents: number) => ({ appId: "10000000000000000000000" + n, ref: "price_" + name.toLowerCase(), introRef: "price_none" + n, name, weeks, price: { regular: cents } });
const FOUR = plan(1, "Four", 4, 2499), ONE = plan(2, "One", 1, 699);

/** A stop at the card company: `met` once the request stands there, `release` lets it go on. */
export interface Hold { met: boolean; arrived: Promise<void>; release(): void }

/** T20's card company with the bank in front of it, and closer to the real one where this batch looks:
 *  a payment without the purchase's notes, that is found through its invoice; an unpaid subscription that ends after 23 hours;
 *  a second request under a key that is still being worked on is refused with 409. */
class BankSide extends Side {
  readonly requests: string[] = [];
  readonly elsewhere: string[] = [];
  /** Events Facebook refused: nothing in them says who the customer is. */
  readonly refusedEvents: string[] = [];
  /** The run has ended: nothing it still asks for goes out. */
  dead = false;
  readonly facebook: { at: number; pixel: string; event: Row }[] = [];
  /** The next creation of a schedule is done, and its reply breaks off in the middle. */
  cutCreation = false;
  cuts = 0;
  private stop: { met(): void; gate: Promise<void> } | undefined;
  private readonly expired = new Set<Sub>();
  private readonly working = new Set<string>();
  private get parts() { return this as unknown as Row; }
  constructor() {
    super([FOUR, ONE] as ConstructorParameters<typeof Side>[0]);
    const status = this.cardCompany.status.bind(this.cardCompany), inner = this as unknown as Row, dress = inner.dress.bind(this);
    // T20's stand-in reads a clock of its own; here it goes with the worker's.
    (this.cardCompany as unknown as Row).clock = () => Math.floor(MovedDate.now() / 1000);
    (this.cardCompany as unknown as Row).status = (sub: Sub) => this.expired.has(sub) ? "incomplete_expired" : status(sub);
    inner.dress = (row: Row) => {
      const out = dress(row), sub = this.cardCompany.subs.find(one => one.id === row.id)!, first = this.first(sub);
      const invoice = { ...out.latest_invoice, customer: sub.customer, parent: { type: "subscription_details", subscription_details: { subscription: sub.id, metadata: { ...sub.metadata } } } };
      if (this.expired.has(sub) && first.status !== "succeeded") invoice.status = "void";
      return { ...out, latest_invoice: invoice };
    };
  }
  private first(sub: Sub): Row { return this.parts.firsts.get(sub); }
  /** Until when things have happened at the card company: renewals, and purchases nobody paid. */
  settle() {
    this.cardCompany.settle();
    for (const sub of this.cardCompany.subs) if (sub.state === "incomplete" && MovedDate.now() / 1000 - sub.start >= 23 * 3600) {
      this.expired.add(sub); sub.state = "canceled"; this.first(sub).status = "canceled";
    }
  }
  /** Holds the next change of a schedule before anything is done with it. */
  holdFirstUpdate(): Hold {
    let met!: () => void, release!: () => void;
    const arrived = new Promise<void>(done => { met = done; }), gate = new Promise<void>(done => { release = done; });
    const hold: Hold = { met: false, arrived, release };
    this.stop = { met: () => { hold.met = true; met(); }, gate };
    return hold;
  }
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (this.dead) throw new TypeError("The run has ended");
    if (url.hostname === "graph.facebook.com") {
      const data = JSON.parse(await request.text()).data as Row[];
      // As the real one: an event without any customer information is refused, and with it the whole request.
      const known = ({ user_data: who = {} }: Row) => ["em", "ph", "external_id", "fbp", "fbc"].some(name => [who[name]].flat().some(Boolean)) || !!(who.client_ip_address && who.client_user_agent);
      const unknown = data.filter(event => !known(event));
      if (unknown.length) {
        this.refusedEvents.push(...unknown.map(event => event.event_name + " " + JSON.stringify(event.user_data ?? {})));
        return Response.json({ error: { message: "Invalid parameter", type: "OAuthException", code: 100, error_subcode: 2804050, is_transient: false, error_user_title: "You Haven't Added Sufficient Customer Information Parameter Data For This Event" } }, { status: 400 });
      }
      for (const event of data) this.facebook.push({ at: MovedDate.now(), pixel: url.pathname.split("/").at(-2)!, event });
      return Response.json({ events_received: data.length });
    }
    if (url.origin !== CARDS) { this.elsewhere.push(request.method + " " + url.origin + url.pathname); return Response.json({ error: "Not part of this set-up" }, { status: 404 }); }
    const path = url.pathname.replace(/^\/v1/, ""), key = request.headers.get("Idempotency-Key"), post = request.method === "POST";
    const line = `${request.method} ${path}`;
    this.requests.push(line);
    if (key && post) {
      if (this.working.has(path + key)) return Response.json({ error: { type: "idempotency_error", code: "idempotency_key_in_use", message: "Another request with this key is in progress." } }, { status: 409 });
      this.working.add(path + key);
    }
    try {
      if (post && this.stop && /^\/subscription_schedules\/[^/]+$/.test(path)) { const stop = this.stop; this.stop = undefined; stop.met(); await stop.gate; }
      await wait(3);
      this.settle();
      const found = !post && this.look(path, url.searchParams);
      const reply = found ? Response.json(structuredClone(found)) : await super.answer(request);
      // [T17] The notes stand on the subscription, not on its payment.
      if (line === "POST /subscriptions" && reply.ok) this.first(this.cardCompany.subs.at(-1)!).metadata = {};
      if (line === "POST /subscription_schedules" && this.cutCreation && reply.ok) {
        this.cutCreation = false; this.cuts++;
        const half = (await reply.text()).slice(0, 60);
        return new Response(new ReadableStream({ start(out) { out.enqueue(new TextEncoder().encode(half)); setTimeout(() => out.error(new TypeError("The connection was lost")), 5); } }),
          { status: 200, headers: { "content-type": "application/json" } });
      }
      return reply;
    } finally { if (key) this.working.delete(path + key); }
  }
  /** Readings T20's card company doesn't have. */
  private look(path: string, query: URLSearchParams): Row | undefined {
    const list = (data: unknown[]) => ({ object: "list", has_more: false, data });
    const { subs } = this.cardCompany, show = (sub: Sub) => this.parts.dress(this.cardCompany.showSub(sub, []));
    if (path === "/invoice_payments") {
      const wanted = query.get("payment[payment_intent]"), invoice = query.get("invoice");
      return list(subs.filter(sub => (!wanted || this.first(sub).id === wanted) && (!invoice || "in_" + sub.id === invoice)).map(sub => {
        const first = this.first(sub), paid = first.status === "succeeded";
        return { id: "inpay_" + sub.id, object: "invoice_payment", invoice: "in_" + sub.id, status: paid ? "paid" : "open", amount_requested: first.amount, amount_paid: paid ? first.amount : null,
          currency: "usd", is_default: true, livemode: false, payment: { type: "payment_intent", payment_intent: first.id } };
      }));
    }
    if (path === "/subscriptions/search") {
      const wanted = [...(query.get("query") ?? "").matchAll(/:\s*(["'])(.*?)\1/g)].map(one => JSON.stringify(one[2]!));
      return list(subs.map(show).filter(row => wanted.every(one => JSON.stringify([row.metadata, row.customer, row.status]).includes(one))));
    }
    if (path === "/invoices") return list(subs.filter(sub => (!query.get("subscription") || sub.id === query.get("subscription")) && (!query.get("customer") || sub.customer === query.get("customer"))).map(sub => show(sub).latest_invoice)
      .filter(row => !query.get("status") || row.status === query.get("status")));
    return undefined;
  }
  // ---- the bank, as in T12 ----
  leave(secret: string, back?: string) {
    const intent = [...this.parts.intents.values()].find((row: Row) => row.client_secret === secret) as Row | undefined;
    if (!intent) return { error: { type: "invalid_request_error", code: "resource_missing", message: "No such payment_intent" } };
    if (!["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status)) {
      return { error: { type: "invalid_request_error", code: "payment_intent_unexpected_state", message: "This payment can't be confirmed in its state.", payment_intent: intent } };
    }
    if (!back) return { error: { type: "invalid_request_error", message: "A return_url is needed." } };
    const url = `${BANK}/check?${new URLSearchParams({ id: intent.id })}`;
    Object.assign(intent, { status: "requires_action", back, payment_method: "pm_fixture", last_payment_error: null, next_action: { type: "redirect_to_url", redirect_to_url: { url, return_url: back } } });
    return { url };
  }
  /** The buyer's answer at the bank; gives the address the browser is sent back to. */
  decide(id: string, yes: boolean): string {
    const intent = this.parts.intents.get(id) as Row;
    if (intent.status !== "requires_action") throw new Error("SET-UP: the payment is " + intent.status);
    intent.next_action = null;
    if (yes) { intent.status = "requires_confirmation"; this.parts.pay(intent, "card"); } else {
      Object.assign(intent, { status: "requires_payment_method", payment_method: null, last_payment_error: { code: "payment_intent_authentication_failure", type: "invalid_request_error",
        message: "The provided PaymentMethod has failed authentication. You can provide payment_method_data or a new PaymentMethod to attempt to fulfill this PaymentIntent again." } });
    }
    const back = new URL(intent.back);
    for (const [name, value] of Object.entries({ payment_intent: id, payment_intent_client_secret: intent.client_secret, redirect_status: yes ? "succeeded" : "failed" })) back.searchParams.set(name, value);
    return back.href;
  }
}

// The card company's script in the page: a confirmed payment leaves for the bank, and the page's call never comes back.
const cardScript = `
window.Stripe = function () {
  const own = new WeakMap();
  const make = first => {
    const made = {};
    const elements = {
      create(kind) {
        const heard = {}, fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail)); let root;
        const element = {
          on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); },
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
      getElement: kind => made[kind] ?? null, update(next) { Object.assign(own.get(elements), next); }, fetchUpdates: async () => ({}), submit: async () => ({}),
    };
    own.set(elements, { ...first });
    return elements;
  };
  const read = secret => window.__t85Read(secret);
  const confirm = async options => {
    const answer = await window.__t85Leave(options.clientSecret ?? own.get(options.elements)?.clientSecret, options.confirmParams?.return_url);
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
const facebookScript = `(() => { const f = window.fbq, take = args => window.__t85Pixel(Array.from(args));
  f.callMethod = function () { take(arguments); }; for (const args of (f.queue || []).splice(0)) take(args); })();`;
/** In the page: every picture that differs from the one before, as a person sees it. */
const watcher = `(() => { if (top !== window || location.origin !== ${JSON.stringify(SITE)}) return; let last = "";
  const there = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  const look = () => { requestAnimationFrame(look); if (!document.body) return;
    const one = { text: document.body.innerText.replace(/\\s+/g, " ").trim(), buttons: [...document.querySelectorAll("button,[role=button],input[type=submit],a")].filter(there)
      .map(el => String(el.innerText || el.value || el.ariaLabel || "").replace(/\\s+/g, " ").trim()).filter(Boolean) }, key = JSON.stringify(one);
    if (key !== last) { last = key; window.__t85Seen(one); } };
  requestAnimationFrame(look); })();`;

export interface Seen { at: number; text: string; buttons: string[] }
/** One browser window of its own: its tab, what it showed, what it asked the site for, its Facebook copies. */
export interface Window { context: BrowserContext; page: Page; seen: Seen[]; asked: { at: number; path: string; body: string; status?: number; reply?: string }[]; copies: Row[]; errors: string[]; clock: number }
export interface Counts { charges: string[]; schedules: string[]; receipts: string[]; purchases: string[] }
export type Club = Awaited<ReturnType<typeof openClub>>;

let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }

/** What the first window can be known by; made up, and each found nowhere else. */
export const TRACES = { "IP address": "198.51.100.77", "browser name": "147.0.7727.55", "page address": "t85-own-address", _fbp: "8585858585", _fbc: "t85OwnClick" };
/** Which of them a text holds, also when it is written as part of an address. */
export function tracesIn(text: string): string[] {
  const plain = text.replace(/%25/g, "%").replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Object.entries(TRACES).filter(([, value]) => plain.includes(value)).map(([name]) => name);
}
export interface Options { width?: number;
  /** A second connection, whose Purchase cell has the rule "Only when the browser pixel fired". The editor wants the same pixel in
   *  every Facebook connection that sends from the browser, so its Purchase names itself in a field of its own. */ second?: boolean }
export async function openClub({ width = 390, second = false }: Options = {}) {
  for (const name of ["log", "info", "warn", "error"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  ahead = 0;
  vi.stubGlobal("Date", MovedDate);
  const db = createDb(), side = new BankSide(), windows: Window[] = [], background = new Set<Promise<unknown>>(), crashed: string[] = [];
  moveDatabaseClock(db);
  const bindings = Object.assign(sqliteEnv(db), { LEADGEN_CONFIG_SIGNING_KEY: "t85-fixture", CLOUDFLARE_CF_FETCH_ENABLED: "false", CACHE: memoryKv() }) as unknown as Env;
  // The real database's batch gives the rows of a SELECT.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  // The store fails on demand: once, or (the run ends) for everything until the run is over, from the moment a receipt is stored.
  let armed: "once" | "the run ends" | undefined, failNext = false, failures = 0, inBatch = 0;
  const stored = () => (db.prepare("SELECT count(*) n FROM leadgen_dyn_pay_attempts WHERE status IN ('succeeded','completed')").get() as { n: number }).n;
  const guard = async (sql: string, run: () => Promise<unknown>) => {
    if (inBatch) return run();
    if (side.dead || failNext && /leadgen_dyn_/.test(sql)) { failNext = false; failures++; throw new Error("D1_ERROR: Network connection lost."); }
    const out = await run();
    if (armed && stored()) { if (armed === "once") failNext = true; else side.dead = true; armed = undefined; }
    return out;
  };
  const texts = new WeakMap<object, string>(), batch = bindings.DB.batch.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const one = prepare(sql) as unknown as Row;
    if (/^\s*(SELECT|WITH)/i.test(sql) || /\bRETURNING\b/i.test(sql)) one.run = one.all.bind(one);
    for (const name of ["first", "all", "run"]) { const real = one[name].bind(one); one[name] = (...args: unknown[]) => guard(sql, () => real(...args)); }
    texts.set(one, sql);
    return one as unknown as D1PreparedStatement;
  };
  bindings.DB.batch = (statements => guard(statements.map(one => texts.get(one)).join(";"), async () => { inBatch++; try { return await batch(statements); } finally { inBatch--; } })) as typeof bindings.DB.batch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  const execution = () => {
    const jobs: Promise<unknown>[] = [];
    return { ctx: { waitUntil(task: Promise<unknown>) { jobs.push(task); }, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } } as never,
      async drain() { while (jobs.length) for (const one of await Promise.allSettled(jobs.splice(0))) if (one.status === "rejected") crashed.push(String(one.reason)); } };
  };
  async function api(method: string, path: string, data?: Row): Promise<Row> {
    const { ctx, drain } = execution();
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) }, bindings, ctx);
    await drain();
    const text = await res.text();
    if (!res.ok) throw new Error(`SET-UP: ${method} ${path}: ${res.status} ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) : {};
  }

  addSite(db, "club", "Club", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('club','club.example','active')").run();
  const quote = await api("POST", "/quotes", { quote_name: "Club", activity: "quote_funnel", verticals: ["life"], status: "active" }), funnel = quote.funnels[0];
  await markNewerEngine(db, funnel.public_id);
  const product = (one: typeof ONE, key: string, into?: string) => ({ key, name: one.name, kind: "subscription", addon: false, regular_cents: one.price.regular, interval: { unit: "week", count: one.weeks },
    period: { unit: "week", count: one.weeks }, provider_ref: one.ref, labels: [], ...(into && { renews_into: into }) });
  const { id: offer } = await api("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active", products: [product(ONE, "new_1", "new_2"), product(FOUR, "new_2")],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  for (const [kind, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer }, "stripe_" + kind + "_key", [prefix, "test", "fixture"].join("_"));
  const products = (await api("GET", "/dyn/l8/offers/" + offer)).products as Row[], keyOf = (name: string) => products.find(one => one.name === name)!.key;
  const screen = async (name: string, part?: Row) => (await api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button",
    content_json: { components: [{ type: "TextBlock", question_id: name.toLowerCase() + "_line", props: { role: "body", text: name + " screen" } }, ...(part ? [part] : []),
      { type: "ContinueButton", question_id: name.toLowerCase() + "_next", props: { label: "Continue" } }] } })).id as number;
  const first = await screen("Email", { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } });
  const own = [await screen("Checkout", { type: "Checkout", question_id: "buy", props: { source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total", show: { plans: true, summary: false, payment: true, guarantee: false },
    products: [keyOf("One"), keyOf("Four")], picked_first: keyOf("One"), plan_cards_look: { line_under_button: "Renews at {renews_at} every {period}" } } }), await screen("Thanks")];
  await api("PUT", "/variants/" + funnel.variants[0].public_id, { pages: own.map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await api("PUT", "/quotes/" + quote.public_id + "/shared-page", { name: "First", sections: [{ section_id: first, position: 0 }] });
  await api("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const connections: [id: string, name: string, pixel: string, rules: Row][] = [["11111111-1111-4111-8111-111111111111", "Shop", PIXEL, { plans_only: true }],
    ...(second ? [["22222222-2222-4222-8222-222222222222", "Second", PIXEL, { plans_only: true, only_if_browser_fired: true }] as [string, string, string, Row]] : [])];
  const at = `/dyn/l11/quotes/${quote.public_id}/connectors`, now = await api("GET", at);
  const ready = (name: string, ref: string) => ({ name, group: "custom", source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
  await api("PUT", at, { v: 1, connectors: connections.map(([id, name, pixel]) => ({ id, name, kind: "facebook", preset: "facebook_server", facebook: { pixel_ids: [pixel], browser: true, server: true, api_version: "v21.0" } })),
    plan: [{ moment: "purchase", cells: connections.map(([id, , , rules], i) => ({ key: "purchase-" + i, connector_id: id, event: "Purchase", rules, fields: [ready("value", "m_predicted_value"), ready("actual_amount", "m_amount"),
      ready("currency", "m_currency"), { name: "transaction_id", group: "custom", source: { event: "event_id" } }, ...(i ? [{ name: "connection", group: "custom", source: { const: "Second" } }] : [])] })) }], ...("revision" in now && { revision: now.revision }) });
  for (const [id] of connections) await vaultPut(bindings.DB, bindings, { kind: "connector", id }, "capi_token", "fixture");
  // Put on the site directly, as in T56: the checks before publishing aren't part of this batch.
  db.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled,slug) VALUES ('club',?,1,'join')").run(quote.id);

  let slowIntent = 0;
  /** The buyer's own clock is right, too: for every page this window opens from now on. */
  async function setClock(one: Window) {
    const more = ahead - one.clock; one.clock = ahead;
    if (more) await one.context.addInitScript(`(() => { const Own = Date, more = ${more}; Date = class extends Own { constructor(...a) { super(...(a.length ? a : [Own.now() + more])); } static now() { return Own.now() + more; } }; })();`);
  }
  async function open(size = width): Promise<Window> {
    browser ??= await chromium.launch();
    const context = await browser.newContext({ viewport: { width: size, height: 900 }, locale: "en-US", timezoneId: "America/New_York", hasTouch: true, serviceWorkers: "block", userAgent: windows.length ? READER : READER.replace("147.0.0.0", TRACES["browser name"]) });
    if (!windows.length) await context.addCookies([["_fbp", "fb.1.1798000000000." + TRACES._fbp], ["_fbc", "fb.1.1798000000000." + TRACES._fbc]].map(([name, value]) => ({ name: name!, value: value!, url: SITE })));
    const page = await context.newPage(), one: Window = { context, page, seen: [], asked: [], copies: [], errors: [], clock: 0 };
    windows.push(one);
    page.setDefaultTimeout(15_000);
    page.on("pageerror", error => one.errors.push(String(error)));
    await context.exposeFunction("__t85Seen", (seen: Omit<Seen, "at">) => { one.seen.push({ at: RealDate.now(), ...seen }); });
    await context.exposeFunction("__t85Pixel", (args: any[]) => { if (/^track/.test(args[0])) { const single = args[0].includes("Single"); one.copies.push({ name: single ? args[2] : args[1], data: args[single ? 3 : 2], id: args[single ? 4 : 3]?.eventID }); } }); // eslint-disable-line @typescript-eslint/no-explicit-any
    await context.exposeFunction("__t85Read", (secret: string) => side.browser("read", secret, false));
    await context.exposeFunction("__t85Leave", (secret: string, back?: string) => side.leave(secret, back));
    await setClock(one);
    await context.addInitScript(watcher);
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url());
      try {
        if (url.hostname === "js.stripe.com") return await route.fulfill({ contentType: "application/javascript", body: cardScript });
        if (url.hostname === "connect.facebook.net") return await route.fulfill({ contentType: "application/javascript", body: facebookScript });
        if (/(^|\.)facebook\.com$/.test(url.hostname)) {
          const data = new URLSearchParams(url.search || (r.postData() ?? ""));
          one.copies.push({ name: data.get("ev"), id: data.get("eid"), data: Object.fromEntries(data) });
          return await route.fulfill({ status: 204 });
        }
        if (url.origin === BANK) return await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Bank</title><h1>Do you agree to this payment?</h1>" });
        if (url.origin !== SITE) return await route.abort();
        const headers = new Headers(await r.allHeaders());
        headers.set("CF-Connecting-IP", windows.indexOf(one) ? "192.0.2." + (20 + windows.indexOf(one)) : TRACES["IP address"]); headers.set("CF-IPCountry", "US");
        const request = new Request(url, { method: r.method(), headers, body: r.postData() });
        Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const note: Window["asked"][number] = { at: RealDate.now(), path: r.method() + " " + url.pathname, body: r.postData() ?? "" };
        one.asked.push(note);
        const { ctx, drain } = execution();
        // The work goes on when the window is closed, and the reply doesn't wait for what the worker does after it.
        const res = await worker.fetch(request as never, bindings as never, ctx), body = Buffer.from(await res.arrayBuffer()), after = drain();
        background.add(after); void after.finally(() => { background.delete(after); side.dead = false; });
        note.status = res.status;
        if (/json/.test(res.headers.get("content-type") ?? "")) note.reply = body.toString();
        if (slowIntent && url.pathname.endsWith("/pay/stripe/intent")) await wait(slowIntent);
        const out = Object.fromEntries(res.headers), cookies = res.headers.getSetCookie();
        delete out["content-security-policy"];
        if (cookies.length) out["set-cookie"] = cookies.join("\n");
        await route.fulfill({ status: res.status, headers: out, body });
      } catch (error) {
        if (!/closed|disposed|handled/i.test(String(error))) crashed.push(url.pathname + " " + String(error));
        await route.abort().catch(() => {});
      }
    });
    return one;
  }

  let paidAt = 0;
  const club = {
    side, windows, db, open, crashed, setClock,
    /** From the moment a receipt is stored: the store's next answer about payments fails, or nothing of that run gets through any more. */
    failAfterReceipt(how: "once" | "the run ends") { armed = how; },
    failures: () => failures,
    /** From the first screen to the bank's page, as a buyer goes. */
    async toBank(options: { twice?: boolean } = {}) {
      const one = await open(), { page } = one, pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
      try {
        await page.goto(SITE + "/lg/join?utm_campaign=" + TRACES["page address"]);
        await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
        await page.locator("input[type=email]:visible").first().fill("buyer-" + crypto.randomUUID().slice(0, 12) + "@example.com");
        await page.getByRole("button", { name: "Continue", exact: true }).first().tap();
        await pay.waitFor();
        await page.getByText(LINE).filter({ visible: true }).first().waitFor();
        const picked = page.locator('[data-l9-plan][aria-checked="true"]:visible, [data-l9-plan][aria-selected="true"]:visible').first();
        const card = (await picked.innerText()).replace(/\s+/g, " "), button = await pay.innerText();
        if (!/\bOne\b/.test(card) || !card.includes("$6.99") || !button.includes("$6.99")) throw new Error(`One shows "${card}", Pay shows "${button}"`);
        await wait(400);
        if (options.twice) {
          slowIntent = 700;
          await pay.scrollIntoViewIfNeeded();
          const box = (await pay.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
          await page.touchscreen.tap(x, y); await wait(80); await page.touchscreen.tap(x, y);
        } else await pay.tap();
        await page.waitForURL(/bank\.example\.com/);
      } catch (error) { throw new Error(`SET-UP: no way to the bank: ${String(error).slice(0, 300)} | shows: ${one.seen.at(-1)?.text.slice(0, 400)} | ${club.trace()}`); }
      finally { slowIntent = 0; }
      paidAt = MovedDate.now();
      return { ...one, payment: new URL(page.url()).searchParams.get("id")! };
    },
    decide(payment: string, yes = true) { paidAt = MovedDate.now(); return side.decide(payment, yes); },
    /** One run of the registered minute job (or two at the same moment), with all it leaves behind. */
    async job(together = 1) {
      const scheduledTime = Math.floor(MovedDate.now() / MINUTE) * MINUTE;
      await Promise.all(Array.from({ length: together }, async () => {
        const { ctx, drain } = execution();
        await worker.scheduled!({ scheduledTime, cron: "* * * * *", noRetry() {} } as never, bindings as never, ctx);
        await drain();
      }));
      side.dead = false;
    },
    forward(ms: number) { ahead += ms; },
    /** Minutes since the bank's answer. */
    since: () => (MovedDate.now() - paidAt) / MINUTE,
    /** The job up to this hour after the payment: every minute for `each` minutes, then every `step` minutes. No step hides a minute
     *  of the hour from it for long: 7 and 61 share nothing with 60. */
    async runTo(hour: number, { each = 120, step = 7, together = 1 } = {}) {
      for (let i = 0; club.since() + (i < each ? 1 : step) <= hour * 60; i++) { club.forward((i < each ? 1 : step) * MINUTE); await club.job(together); }
      const left = hour * 60 - club.since();
      if (left > 0) { club.forward(left * MINUTE); await club.job(together); }
      await club.quiet(); side.settle();
    },
    /** Until the windows' and the worker's own work has come to rest. */
    async quiet() {
      for (let calm = 0, was = ""; calm < 4;) {
        const is = JSON.stringify([side.requests.length, side.facebook.length, windows.map(one => [one.asked.length, one.copies.length]), background.size]);
        calm = is === was && !background.size ? calm + 1 : 0; was = is; await wait(windows.some(one => !one.page.isClosed()) ? 300 : 20);
      }
    },
    counts(): Counts {
      side.settle();
      const start = side.cardCompany.subs.find(sub => sub.state !== "incomplete" && sub.card)?.start ?? 0, day = (at: number) => +((at - start) / 86_400).toFixed(2);
      return {
        charges: side.cardCompany.charges.map(one => `${one.cents} ${one.currency} day ${Math.round(day(one.at))}`),
        schedules: side.cardCompany.schedules.map(one => `${one.sub.id} ${one.phases.map(phase => `${phase.price} from day ${Math.round(day(phase.start_date))}`).join(", ")}`),
        receipts: (db.prepare("SELECT * FROM leadgen_dyn_pay_attempts WHERE status IN ('succeeded','completed')").all() as Row[]).map(row => `${row.status} ${row.amount_cents} ${row.currency}`),
        purchases: side.facebook.filter(one => one.event.event_name === "Purchase").map(({ pixel, event }) => `${pixel} value ${event.custom_data?.value} actual_amount ${event.custom_data?.actual_amount} ${event.custom_data?.currency}${event.custom_data?.connection ? " " + event.custom_data.connection : ""}`),
      };
    },
    /** Every payment attempt as it stands in the store: its state and which of the buyer's traces its whole row holds. */
    attempts: () => (db.prepare("SELECT * FROM leadgen_dyn_pay_attempts").all() as Row[]).map(row => ({ state: String(row.status), traces: tracesIn(JSON.stringify(row)) })),
    /** The replies to the first window's own requests (not the pages themselves) that hold a trace. */
    repeats: () => windows.flatMap(one => one.asked).filter(row => row.reply && tracesIn(row.reply).length).map(row => `${row.path}: ${tracesIn(row.reply!).join(", ")}`),
    /** For a failure's message: the ways the money went, never a judgement. */
    trace() {
      return [`ids: server ${side.facebook.map(one => one.event.event_id + " / " + one.event.custom_data?.transaction_id).join(", ")}; browser ${windows.flatMap(one => one.copies).map(one => one.name + " " + one.id).join(", ")}`, `states: ${(db.prepare("SELECT status, provider_ref FROM leadgen_dyn_pay_attempts").all() as Row[]).map(row => row.status).join(",")}`, `subscriptions: ${side.cardCompany.subs.map(sub => side.cardCompany.status(sub)).join(",")}`,
        `cuts ${side.cuts}`, `store failures ${failures}`, `refused by Facebook: ${side.refusedEvents.slice(0, 3).join("; ")}`, `card company: ${side.requests.slice(-14).join(", ")}`, `refused: ${side.cardCompany.refused.join("; ")}`, `beyond the stand-in: ${[...side.cardCompany.beyond, ...side.unknown].join("; ")}`, `elsewhere: ${[...new Set(side.elsewhere)].slice(0, 5).join(", ")}`,
        `windows: ${windows.map(one => one.asked.filter(row => /\/pay\/|\/events/.test(row.path)).slice(-5).map(row => `${row.path} ${row.status}`).join(", ") + " " + one.errors.join(";")).join(" || ")}`, `crashed: ${[...new Set(crashed)].slice(0, 4).join("; ")}`].join(" | ");
    },
    async close() {
      for (const one of windows) await one.context.close().catch(() => {});
      await Promise.race([Promise.all(background), wait(3000)]);
      vi.unstubAllGlobals(); vi.restoreAllMocks(); db.close();
    },
  };
  return club;
}

export const SHOPS = `${PIXEL} value 6.99 actual_amount 6.99 USD`, SECONDS_OWN = SHOPS + " Second";
const PAID = { charges: ["699 usd day 0"], purchases: [SHOPS] };
/** The page's DONE: one stored successful receipt of $6.99, one One-to-Four schedule, one server Purchase, one charge. `charges` for later days. */
export function done(club: Club, charges = PAID.charges, purchases = PAID.purchases): string[] {
  const now = club.counts(), wrong: string[] = [];
  if (JSON.stringify(now.charges) !== JSON.stringify(charges)) wrong.push("charges");
  if (now.schedules.length !== 1 || !/^\S+ price_one from day 0, price_four from day 7$/.test(now.schedules[0]!)) wrong.push("schedules");
  if (now.receipts.length !== 1 || !/ 699 USD$/i.test(now.receipts[0]!)) wrong.push("receipts");
  if (JSON.stringify([...now.purchases].sort()) !== JSON.stringify([...purchases].sort())) wrong.push("server Purchases");
  return wrong.length ? [`WRONG: ${wrong.join(", ")}`, ...told(club)] : [];
}
/** All four counts, for every failure. */
export function told(club: Club): string[] {
  const now = club.counts();
  return [`charges ${now.charges.length} [${now.charges.join("; ")}]`, `schedules ${now.schedules.length} [${now.schedules.join("; ")}]`, `receipts ${now.receipts.length} [${now.receipts.join("; ")}]`,
    `server Purchases ${now.purchases.length} [${now.purchases.join("; ")}]`, club.trace()];
}
