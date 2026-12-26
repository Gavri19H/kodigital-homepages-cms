// The checkout of T48.1: the real worker, a real browser in a private window of its own, and stand-ins for the card company
// and the app account (T07's, which keeps the subscriptions and says what a renewal will take). Nothing leaves this machine.
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { makeKvStub } from "./leadgen-analytics-harness";
import { PriceSide } from "./t07-checkout";
import { addSite, call, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Letter = "T" | "F" | "E";
const SITE = "https://shop.t48.test", CARDS = "https://api.stripe.com";
export const THANKS = "Your plan is on its way.", LINE = "Renews at {renews_at} every {period}", TRIAL_DAYS = 7;
export const NAMES = { C: "Regular plan", T: "Morning plan", F: "Evening plan", E: "Starter plan" } as const;
const BUYER = { id: "000000000000000000000001", email: "buyer@example.com" };
// What the card company and the app's list hold. C stands first: the app's list lets a shorter plan go on as the first one.
const row = (n: number, key: keyof typeof NAMES, weeks: number, regular: number, first?: number) => ({ appId: "10000000000000000000000" + n, ref: "price_t48_" + key,
  introRef: "price_t48_first_" + key, name: NAMES[key], weeks, price: { regular, ...(first && { first }) } });
const PLANS = { C: row(1, "C", 4, 3499), T: row(2, "T", 4, 2999), F: row(3, "F", 4, 2999, 1299), E: row(4, "E", 1, 699) };
export const REF = PLANS.T.ref;
/** What the operator typed as Regular price. */
const TYPED = { C: 2499, T: 2499, F: 2499, E: 699 };

export interface Sent { line: string; form: Record<string, string>; status: number }
export class Cards extends PriceSide {
  readonly sent: Sent[] = [];
  private readonly trials = new Map<string, number>();
  constructor() { super(Object.values(PLANS)); }
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), post = request.method === "POST";
    const form = post ? Object.fromEntries(new URLSearchParams(await request.clone().text())) : {};
    const note: Sent = { line: `${request.method} ${url.origin === CARDS ? "" : "app"}${url.pathname}${decodeURIComponent(url.search)}`, form, status: 0 };
    this.sent.push(note);
    const reply = await super.answer(request);
    note.status = reply.status;
    if (url.origin !== CARDS || !reply.ok) return reply;
    const body = await reply.json() as Any, now = Math.floor(Date.now() / 1000);
    if (post && url.pathname === "/v1/subscriptions" && !this.trials.has(body.id)) {
      const end = Number(form.trial_period_days ?? 0) > 0 ? now + Number(form.trial_period_days) * 86_400 : Number(form.trial_end ?? 0);
      if (end > now) this.trials.set(body.id, end);
    }
    // A subscription in its free days says so, and its first invoice of nothing is paid.
    for (const sub of body.object === "list" ? body.data : [body]) {
      const end = sub?.object === "subscription" ? this.trials.get(sub.id) : undefined;
      if (!end || sub.status === "canceled") continue;
      Object.assign(sub, { status: "trialing", trial_start: sub.created, trial_end: end, current_period_end: end });
      if (sub.default_payment_method) sub.pending_setup_intent = null;
      if (sub.latest_invoice && !sub.latest_invoice.amount_due) Object.assign(sub.latest_invoice, { status: "paid", paid: true });
    }
    return Response.json(body, { status: reply.status });
  }
  /** The subscriptions asked for with these free days, in days. */
  trialDays() { return this.sent.filter(one => one.line === "POST /v1/subscriptions" && one.status === 200)
    .map(({ form }) => form.trial_period_days ? Number(form.trial_period_days) : form.trial_end ? Math.round((Number(form.trial_end) - Date.now() / 1000) / 86_400) : 0); }
  /** The reads of T's price at the card company, however it was asked for. */
  readsOfT() { return this.sent.filter(one => one.line.startsWith("GET /v1/") && (one.line.includes(REF) || /^GET \/v1\/(prices|plans)(\?|$)/.test(one.line))).map(one => one.line); }
}

const cardScript = `
window.Stripe = function () {
  const secrets = new WeakMap();
  const confirm = o => window.__t48Cards("pay", o.clientSecret ?? secrets.get(o.elements));
  const read = secret => window.__t48Cards("read", secret);
  return {
    elements(first) {
      const made = {};
      const elements = { getElement: kind => made[kind] ?? null, update() {}, fetchUpdates: async () => ({}), submit: async () => ({}),
        create(kind) {
          const heard = {}; let root;
          const fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
          const element = { on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); },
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
            } };
          return made[kind] = element;
        } };
      secrets.set(elements, first?.clientSecret);
      return elements;
    },
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: s => confirm({ clientSecret: s }), confirmCardSetup: s => confirm({ clientSecret: s }),
    handleNextAction: o => read(o.clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read,
  };
};`;

/** What the page said at one moment; a note follows every change and every picture. */
export interface Moment { payable: boolean; retry: boolean; bought: boolean; picked: string; line: string; crossed: string[]; text: string[] }
function takeNotes({ names, thanks }: { names: string[][]; thanks: string }) {
  const g = globalThis as Any, doc = g.document;
  if (g.top !== g) return;
  const seen = (el: Any) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  let last = "";
  const look = () => {
    if (!doc.body) return;
    const text: string[] = String(doc.body.innerText).split("\n").map((s: string) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    const pays = [...doc.querySelectorAll(".lg-dyn-pay-submit")].filter(seen);
    const picked = [...doc.querySelectorAll("[data-l9-plan]")].filter(seen).find((el: Any) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true");
    const crossed = [...doc.querySelectorAll("body *")].filter((el: Any) => !el.childElementCount && el.textContent.trim() && seen(el));
    const note = {
      payable: pays.some((el: Any) => !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert]") && g.getComputedStyle(el).pointerEvents !== "none"),
      retry: [...doc.querySelectorAll("button")].some((el: Any) => seen(el) && !el.disabled && /^(try again|retry)$/i.test(el.innerText.trim())),
      bought: text.includes(thanks), picked: names.find(([, name]) => picked?.innerText.includes(name))?.[0] ?? "",
      line: text.find(line => line.startsWith("Renews at")) ?? "",
      crossed: crossed.filter((el: Any) => { for (let at = el; at; at = at.parentElement) if (g.getComputedStyle(at).textDecorationLine.includes("line-through")) return true; return false; }).map((el: Any) => el.textContent.trim()), text,
    };
    const now = JSON.stringify(note);
    if (now !== last) { last = now; void g.__t48Note(note); }
  };
  const channel = new g.MessageChannel();
  channel.port1.onmessage = look;
  new g.MutationObserver(() => channel.port2.postMessage(0)).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true });
  const everyPicture = () => { look(); g.requestAnimationFrame(everyPicture); };
  everyPicture();
}

export interface Order {
  plans: Letter[]; line?: false;
  /** Plans and line in one Checkout, Payment in another on the same screen. */ apart?: true;
  /** Two whole Checkouts on the same screen, each with plans, line and Payment. */ twice?: true;
  /** The funnel has a Back button. */ back?: true;
  /** The checkout is the last screen: there is no thank-you screen, the paid page itself says so. */ last?: true;
  /** The step after the payment is refused: the worker takes this visitor for a robot. */ refused?: true;
  /** T's Regular price in the editor's box, in cents. */ typedT?: number;
  /** Plan source App account; `identity`: Buyer identity App account too. */ app?: "plans" | "plans and identity";
  width?: number; before?(side: Cards): void;
}
let browser: Browser | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }

export async function openShop(order: Order) {
  for (const name of ["log", "info", "warn"] as const) if (name !== "log") vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb(), { kv, store } = makeKvStub(), side = new Cards(), moments: Moment[] = [], trouble: string[] = [];
  Object.assign(kv, { list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" }),
    getWithMetadata: async (key: string, options?: unknown) => ({ value: await (kv as Any).get(key, options), metadata: null, cacheStatus: null }) });
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t48-fixture", CACHE: kv } as unknown as Env;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
    const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
    return json;
  };
  addSite(sqlite, "t48", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t48', 'shop.t48.test', 'active')").run();
  const { id: offer } = await ok("POST", "/dyn/l8/offers", {
    name: "Card shop", provider: "stripe", mode: "test", status: "active",
    products: (["C", "T", "F", "E"] as const).map((key, i) => { const plan = PLANS[key]; return { key: "new_" + (i + 1), name: plan.name, kind: "subscription", addon: false,
      regular_cents: key === "T" ? order.typedT ?? TYPED.T : TYPED[key], ...(plan.price.first && { first_cents: plan.price.first, intro_provider_ref: plan.introRef }),
      interval: { unit: "week", count: plan.weeks }, period: { unit: "week", count: plan.weeks }, app_plan_id: plan.appId, provider_ref: plan.ref, labels: [],
      ...(key !== "C" && { trial_days: TRIAL_DAYS }), ...(key === "E" && { renews_into: "new_1" }) }; }),
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} },
    payment_settings: { identity: order.app === "plans and identity" ? "app_account" : "email", plan_source: order.app ? "app_account" : "offer", ltv: { enabled: false }, ...(order.app && { app_api_base: side.home }) },
  });
  for (const [slot, kind] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const) await vaultPut(env.DB, env, { kind: "product_offer", id: offer }, slot, [kind, "test", "fixture"].join("_"));
  const products = (await ok("GET", "/dyn/l8/offers/" + offer)).products as Any[];
  const keyOf = (letter: Letter) => products.find(one => one.name === NAMES[letter]);
  for (const letter of order.plans) if (keyOf(letter).trial_days !== TRIAL_DAYS) throw new Error("SET-UP: the free days weren't kept: " + JSON.stringify(keyOf(letter)));

  const screen = async (name: string, parts: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components: parts } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });
  const checkout = (id: string, plans: boolean, payment: boolean) => ({ type: "Checkout", question_id: id, props: { source: { offer }, mode: "buy",
    show: { plans, summary: false, payment, guarantee: false }, plans_look: "theme", price_shown: "total", products: order.plans.map(letter => keyOf(letter).key), picked_first: keyOf(order.plans[0]!).key,
    ...(plans && order.line !== false && { plan_cards_look: { line_under_button: LINE } }) } });
  const first = await screen("Welcome", [words("t48_welcome", "Tell us where to write."),
    { type: "EmailInputQuestion", question_id: "t48_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }, go("t48_go", "See the plans")]);
  const own = [await screen("Choose your plan", [words("t48_words", "Pick what suits you."), ...(order.apart ? [checkout("t48_plans", true, false), checkout("t48_pay", false, true)] : [checkout("t48_checkout", true, true), ...(order.twice ? [checkout("t48_second", true, true)] : [])]), go("t48_on", "Continue")]),
    ...(order.last ? [] : [await screen("Thank you", [words("t48_thanks", THANKS), go("t48_end", "Continue")])])];
  const quote = await ok("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: own.map((section_id, position) => ({ section_id, position })) });
  await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  if (order.back) await ok("PUT", `/funnels/${quote.funnels[0].public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t48', ?, 1, 'plans')").run(quoteId);

  order.before?.(side);
  browser ??= await chromium.launch();
  const context = await browser.newContext({ viewport: { width: order.width ?? 390, height: 900 }, locale: "en-US", serviceWorkers: "block",
    ...(!order.refused && { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" }) });
  const page: Page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === SITE) {
      const inner = new Request(url, { method: request.method(), headers: { ...await request.allHeaders(), "cf-connecting-ip": "192.0.2.48" }, body: request.method() === "GET" ? undefined : request.postDataBuffer() as Any });
      Object.defineProperty(inner, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      try {
        const reply = await worker.fetch(inner as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
        if (reply.status >= 400) trouble.push(`${request.method()} ${url.pathname} ${reply.status} ${body.toString().slice(0, 200)}`);
        const headers: Record<string, string> = {};
        for (const [name, value] of reply.headers) if (name !== "content-security-policy") headers[name] = name in headers ? headers[name] + "\n" + value : value;
        return await route.fulfill({ status: reply.status, headers, body }).catch(() => {});
      } catch (error) { trouble.push(`crashed ${url.pathname} ${String(error)}`); return route.abort().catch(() => {}); }
    }
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__t48Cards", (what: "read" | "pay", secret: string) => side.browser(what, secret, false));
  await page.exposeFunction("__t48Note", (moment: Moment) => { moments.push(moment); });
  page.on("pageerror", error => trouble.push("page error " + error.message));
  if (order.app === "plans and identity") await page.addInitScript(account => { (globalThis as Any).__LG_DYN_ACCOUNT__ = account; }, { accessToken: "fixture-buyer", userId: BUYER.id, email: BUYER.email });
  await page.addInitScript(takeNotes, { names: Object.entries(NAMES), thanks: order.last ? "Payment successful!" : THANKS });
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));

  /** Up to the checkout: the email and Continue on the first page, where that page stands. */
  async function enter() {
    const email = page.locator("input[type=email]:visible").first();
    await email.or(page.locator("[data-l9-plan]:visible").first()).first().waitFor();
    if (!await email.isVisible()) return;
    await email.fill(BUYER.email);
    await page.getByRole("button", { name: "See the plans" }).click();
  }
  await page.goto(`${SITE}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
  await enter();
  const until = async (test: (moment: Moment) => boolean, from: number, ms: number) => {
    for (const end = Date.now() + ms; ;) {
      const found = moments.slice(from).find(test);
      if (found || Date.now() > end) return found;
      await page.waitForTimeout(50);
    }
  };
  const story = () => `the page: ${moments.at(-1)?.text.join(" | ")}; trouble: ${trouble.join("; ")}; unknown to the stand-in: ${side.unknown.join(", ")}`;
  return {
    page, side, moments, trouble, until, story, enter,
    /** Waits for a Pay button that can be pressed, then until the page has been quiet for a second. */
    async payable(from = 0, picked?: Letter) {
      const found = await until(one => one.payable && (!picked || !one.picked || one.picked === picked), from, 25_000);
      if (!found) throw new Error(`Pay never became available${picked ? " for " + picked : ""}; ${story()}`);
      for (let count = -1; count !== moments.length;) { count = moments.length; await page.waitForTimeout(1000); }
      return moments.at(-1)!;
    },
    async pick(letter: Letter) { const from = moments.length; await page.locator("[data-l9-plan]:visible").filter({ hasText: NAMES[letter] }).click(); return from; },
    /** One press on Pay, to the thank-you screen. */
    async press() {
      const from = moments.length;
      await page.locator(".lg-dyn-pay-submit:visible").first().click();
      if (!await until(one => one.bought, from, 25_000)) throw new Error("The purchase didn't end; " + story());
      await page.waitForTimeout(1000);
      return moments.at(-1)!;
    },
    async close() { await context.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sqlite.close(); },
  };
}
export type Shop = Awaited<ReturnType<typeof openShop>>;
