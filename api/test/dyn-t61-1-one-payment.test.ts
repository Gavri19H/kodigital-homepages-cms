// T61.1 One payment, one confirmation: two Checkouts on the funnel's own last page, a real browser over the real worker,
// and stand-ins for the card company and the app account (T07's, which keep the subscriptions). Nothing leaves this machine.
// A visit is walked once and written down; the rows of the page then judge what was seen and what stands in the lists.
import { exactWait } from "./helpers/page-ready";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import type { Env } from "../src/env";
import worker from "../src/index";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { hasBrowser, PriceSide } from "./helpers/t07-checkout";
import { addSite, call, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Shape = "with Order summary" | "without Order summary" | "SPLIT";
type Identity = "Email address" | "App account";
interface Order { width: number; trial: 0 | 7; shape: Shape; identity: Identity; refused?: true; declined?: true }

const SITE = "https://shop.t61.test", CARDS = "https://api.stripe.com", BEFORE = "https://from.t61.test/";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SUCCESS = "Payment successful!", TOKEN = "fixture-buyer", REF = "price_fixture4", CENTS = 2999;
const say = console.log.bind(console);
let buyers = 0;

/** The card company and the app: PriceSide, which also says "trialing" and keeps every request and every confirmation. */
class Cards extends PriceSide {
  readonly sent: string[] = [];
  readonly trials = new Map<string, number>();
  readonly attempts: { how: string; ok: boolean }[] = [];
  readonly wrong: string[] = [];
  /** The next confirmation is declined, as a bank does it: nothing is taken and the form may be used again. */
  decline = false;
  /** How long the bank thinks before it answers a confirmation, in milliseconds. */
  thinks = 0;
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), form = request.method === "POST" ? new URLSearchParams(await request.clone().text()) : undefined;
    this.sent.push(`${request.method} ${url.origin === CARDS ? "" : url.origin === this.home ? "app" : url.origin}${url.pathname}`);
    const reply = await super.answer(request);
    if (url.origin !== CARDS || !reply.ok) return reply;
    const body = await reply.json() as Any, now = Math.floor(Date.now() / 1000);
    if (form && url.pathname === "/v1/subscriptions") this.trials.set(body.id, Number(form.get("trial_period_days") ?? 0) || Math.max(0, Math.round((Number(form.get("trial_end") ?? 0) - now) / 86_400)));
    for (const sub of body.object === "list" ? body.data : [body]) {
      const days = sub?.object === "subscription" ? this.trials.get(sub.id) : 0;
      if (!days || sub.status === "canceled") continue;
      const end = sub.created + days * 86_400;
      Object.assign(sub, { status: "trialing", trial_start: sub.created, trial_end: end, current_period_end: end });
      if (sub.default_payment_method) sub.pending_setup_intent = null;
      if (sub.latest_invoice && !sub.latest_invoice.amount_due) Object.assign(sub.latest_invoice, { status: "paid", paid: true });
    }
    return Response.json(body, { status: reply.status });
  }
  /** A trial is confirmed with confirmSetup, a charge with confirmPayment; anything else is refused. */
  confirm(how: string, secret: string) {
    if (how === "read") return this.browser("read", secret, false);
    const fits = secret.startsWith("seti") === (how === "confirmSetup");
    if (!fits) { this.wrong.push(`${how} for ${secret.split("_")[0]}`); return { error: { type: "invalid_request_error", message: "Wrong way to confirm." } }; }
    if (this.decline) {
      this.decline = false;
      this.attempts.push({ how, ok: false });
      return { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } };
    }
    const reply = this.browser("pay", secret, false);
    this.attempts.push({ how, ok: !("error" in reply) });
    return reply;
  }
  bought() {
    return [...(this as Any).subs.values()].filter((sub: Any) => !sub.canceled && sub.intent.status === "succeeded").map((sub: Any) => ({ trial: this.trials.get(sub.id) ?? 0 }));
  }
}

const cardScript = `
window.Stripe = function () {
  const secrets = new WeakMap();
  const confirm = how => o => window.__t61Cards(how, o.clientSecret ?? secrets.get(o.elements));
  const read = secret => window.__t61Cards("read", secret);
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
    confirmPayment: confirm("confirmPayment"), confirmSetup: confirm("confirmSetup"),
    confirmCardPayment: s => confirm("confirmPayment")({ clientSecret: s }), confirmCardSetup: s => confirm("confirmSetup")({ clientSecret: s }),
    handleNextAction: o => read(o.clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read,
  };
};`;

/** What a person sees on the page at one moment. */
interface Look { where: string; words: string; success: number; readable: boolean; notice: number; pays: number; plans: number; goOn: boolean; email: boolean; cards: number }
function seen(success: string): Look {
  const g = globalThis as Any, doc = g.document;
  const shown = (el: Any) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  const live = (el: Any) => shown(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert]");
  const words = String(doc.body?.innerText ?? "").replace(/\s+/g, " ").trim(), count = (what: string | RegExp) => words.split(what).length - 1;
  const line = [...doc.querySelectorAll("body *")].filter((el: Any) => shown(el) && el.innerText?.includes(success)).at(-1);
  let readable = false;
  if (line) {
    line.scrollIntoView({ block: "center" });
    const box = line.getBoundingClientRect(), style = g.getComputedStyle(line), top = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    readable = parseFloat(style.fontSize) >= 12 && style.color !== "rgba(0, 0, 0, 0)" && box.left >= 0 && box.right <= g.innerWidth && !!top && (line.contains(top) || top.contains(line));
  }
  const buttons = [...doc.querySelectorAll("button,[role=button]")];
  return { where: g.location.origin + g.location.pathname, words, success: count(success), readable, notice: count(/We[’']re having trouble loading the next step/),
    pays: buttons.filter((el: Any) => shown(el) && (el.matches(".lg-dyn-pay-submit") || /^(Pay|Buy|Subscribe|Start (my |your )?(free )?trial)\b/i.test(el.innerText.trim()))).length,
    plans: [...doc.querySelectorAll("[data-l9-plan]")].filter(shown).length, goOn: buttons.some((el: Any) => live(el) && el.innerText.trim() === "Continue"),
    email: [...doc.querySelectorAll("input[type=email]")].some(shown), cards: count("Test card") };
}

let browser: Browser | undefined;
afterAll(async () => { await browser?.close(); }, 30_000);

async function openShop(order: Order) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const buyer = { id: String(++buyers).padStart(24, "0"), email: `buyer-${buyers}@example.com`, token: TOKEN };
  const app = order.identity === "App account", split = order.shape === "SPLIT";
  const side = new Cards([{ appId: "100000000000000000000001", ref: REF, introRef: REF + "first", name: "Four", weeks: 4, price: { regular: CENTS } }], undefined, buyer);
  const sqlite = createDb(), { kv, store } = makeKvStub(), posts: string[] = [], trouble: string[] = [], purchases: string[] = [];
  const state = { finalized: 0, held: 0, answered: 0, open: 0, refuse: !!order.refused, finalizeFails: false };
  Object.assign(kv, { list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" }),
    getWithMetadata: async (key: string, options?: unknown) => ({ value: await (kv as Any).get(key, options), metadata: null, cacheStatus: null }) });
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t61-fixture", CACHE: kv } as unknown as Env;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  const ok = async (method: string, path: string, body?: unknown): Promise<Any> => {
    const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
    if (status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
    return json;
  };
  addSite(sqlite, "t61", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t61', 'shop.t61.test', 'active')").run();
  const { id: offer } = await ok("POST", "/dyn/l8/offers", {
    name: "Club", provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: CENTS, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
      ...(app && { app_plan_id: side.plans[0]!.appId }), provider_ref: REF, labels: [], trial_days: order.trial }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} },
    payment_settings: { identity: app ? "app_account" : "email", plan_source: "offer", ltv: { enabled: false }, ...(app && { app_api_base: side.home }) },
  });
  for (const [slot, kind] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const) await vaultPut(env.DB, env, { kind: "product_offer", id: offer }, slot, [kind, "test", "fixture"].join("_"));
  const four = (await ok("GET", "/dyn/l8/offers/" + offer)).products[0];
  if ((four.trial_days ?? 0) !== order.trial || four.regular_cents !== CENTS) throw new Error("SET-UP: the plan wasn't kept: " + JSON.stringify(four));

  const screen = async (name: string, parts: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components: parts } })).id as number;
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const checkout = (id: string, plans: boolean, payment: boolean) => ({ type: "Checkout", question_id: id, props: { source: { offer }, mode: "buy",
    show: { plans, summary: order.shape === "with Order summary", payment, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: four.key,
    ...(plans && { plan_cards_look: { line_under_button: "Renews at {renews_at} every {period}" } }) } });
  const first = await screen("Email", [words("t61_hello", "Tell us where to write."),
    { type: "EmailInputQuestion", question_id: "t61_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t61_go")]);
  const last = await screen("Membership", [words("t61_words", "Everything is ready for you."),
    ...(split ? [checkout("t61_plans", true, false), checkout("t61_pay", false, true)] : [checkout("t61_one", true, true), checkout("t61_two", true, true)]), go("t61_on")]);
  const quote = await ok("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"] });
  await ok("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [{ section_id: last, position: 0 }] });
  await ok("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  await ok("PUT", `/funnels/${quote.funnels[0].public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t61', ?, 1, 'plans')").run(quoteId);

  browser ??= await chromium.launch();
  const context = await browser.newContext({ viewport: { width: order.width, height: 900 }, locale: "en-US", serviceWorkers: "block", userAgent: CHROME });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), post = request.method() === "POST";
    if (url.origin === SITE) {
      if (post) posts.push(url.pathname);
      state.open++;
      try {
        // Rows 6 and 7: only the step after the payment is slow, and then refused.
        if (state.refuse && post && url.pathname === "/lg/auction" && state.finalized) {
          state.held++;
          await new Promise(done => setTimeout(done, 2000));
          await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ ok: false, error: "forbidden" }) }).catch(() => {});
          state.answered++;
          return;
        }
        if (state.finalizeFails && post && url.pathname === "/lg/dyn/pay/stripe/finalize") return await route.fulfill({ status: 500, contentType: "application/json", body: "{}" }).catch(() => {});
        const inner = new Request(url, { method: request.method(), headers: { ...await request.allHeaders(), "cf-connecting-ip": "192.0.2.61" }, body: request.method() === "GET" ? undefined : request.postDataBuffer() as Any });
        Object.defineProperty(inner, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const reply = await worker.fetch(inner as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
        if (reply.status >= 400) trouble.push(`${request.method()} ${url.pathname} ${reply.status} ${body.toString().slice(0, 160)}`);
        if (post && url.pathname === "/lg/dyn/pay/stripe/finalize" && reply.ok) state.finalized++;
        const headers: Record<string, string> = {};
        for (const [name, value] of reply.headers) if (name !== "content-security-policy") headers[name] = name in headers ? headers[name] + "\n" + value : value;
        await route.fulfill({ status: reply.status, headers, body }).catch(() => {});
      } catch (error) { trouble.push(`crashed ${url.pathname} ${String(error)}`); await route.abort().catch(() => {}); } finally { state.open--; }
      return;
    }
    if (url.href === BEFORE) return route.fulfill({ contentType: "text/html", body: "<!doctype html><p>The page before</p>" });
    if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
    if (url.origin !== side.home) return route.abort();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
    return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
  });
  await page.exposeFunction("__t61Cards", async (how: string, secret: string) => {
    if (how !== "read" && side.thinks) await new Promise(done => setTimeout(done, side.thinks));
    return side.confirm(how, secret);
  });
  await page.exposeFunction("__t61Purchase", () => { purchases.push("purchase"); });
  page.on("pageerror", error => trouble.push("page error " + error.message));
  await page.addInitScript(() => { const g = globalThis as Any; if (g.top === g) g.addEventListener("purchase", () => g.__t61Purchase()); });
  if (app) await page.addInitScript(account => { (globalThis as Any).__LG_DYN_ACCOUNT__ = account; }, { accessToken: TOKEN, userId: buyer.id, email: buyer.email });
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));

  const look = () => page.evaluate(seen, SUCCESS);
  const enter = async () => {
    const box = page.locator("input[type=email]:visible").first();
    await box.waitFor();
    await box.fill(buyer.email);
    await page.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click();
  };
  return {
    page, side, posts, trouble, state, enter, look,
    lists: () => ({ charges: side.charges.map(one => one.cents), subscriptions: side.bought(), attempts: side.attempts.filter(one => one.ok).map(one => one.how), purchases: purchases.length }),
    /** Until the words have stood still for 1.5 seconds with no request on its way; at least 2.5 and at most 15 seconds. */
    async quiet() {
      const start = Date.now();
      for (let words = "", since = start; Date.now() - start < 15_000; await page.waitForTimeout(100)) {
        const now = await look().then(one => one.words, () => "");
        if (now !== words || state.open) { words = now; since = Date.now(); }
        if (Date.now() - since > 1500 && Date.now() - start > 2500) break;
      }
      return look();
    },
    async open() {
      await page.goto(BEFORE);
      await page.goto(`${SITE}/lg/plans?lg_test=${encodeURIComponent(visit)}`);
      await enter();
      const forms = split ? 1 : 2;
      for (const end = Date.now() + 25_000; ; await page.waitForTimeout(100)) {
        const now = await look();
        if (now.cards === forms && now.pays === forms && await page.locator(".lg-dyn-pay-submit:visible:enabled").count() === forms) break;
        if (Date.now() > end) throw new Error(`SET-UP: the checkout never stood ready: ${JSON.stringify(now)}; trouble: ${trouble.join("; ")}; unknown: ${side.unknown.join(", ")}; ${side.sent.join(", ")}`);
      }
      return this.quiet();
    },
    /** A real press with the mouse on the last Pay that shows, whatever lies over it. */
    async tryPay() {
      const pays = page.locator(".lg-dyn-pay-submit:visible"), count = await pays.count();
      if (!count) return "no Pay on the page";
      const one = pays.nth(count - 1), off = await one.isDisabled({ timeout: 500 }).catch(() => true);
      await one.scrollIntoViewIfNeeded({ timeout: 500 }).catch(() => {});
      const box = await one.boundingBox({ timeout: 500 }).catch(() => null);
      if (!box) return "Pay went away";
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      return `pressed Pay ${count} of ${count}${off ? ", which was off" : ""}`;
    },
    /** The middle of each Pay that shows, from the top down. */
    async spots() {
      const all: { x: number; y: number }[] = [], pays = page.locator(".lg-dyn-pay-submit:visible");
      for (let i = 0; i < await pays.count(); i++) { const box = (await pays.nth(i).boundingBox())!; all.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 }); }
      return all;
    },
    /** Enter where the focus stands, then Tab by Tab through the page, Enter on every Pay that is reached. */
    async keys() {
      const at = () => page.evaluate(() => { const el = (globalThis as Any).document.activeElement; return `${el?.matches?.(".lg-dyn-pay-submit") ? "PAY" : el?.tagName} ${String(el?.innerText ?? "").slice(0, 20).trim()}`; });
      const way = [await at()];
      await page.keyboard.press("Enter");
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press("Tab");
        const now = await at();
        way.push(now.startsWith("BODY") ? "BODY" : now);
        if (now.startsWith("PAY")) await page.keyboard.press("Enter");
      }
      return way.join(" > ");
    },
    picture: async (name: string) => { await page.screenshot({ fullPage: true, path: `${process.env.HAND_PICTURES ?? "/tmp"}/t61-${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); },
    async close() { await context.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sqlite.close(); },
  };
}
type Shop = Awaited<ReturnType<typeof openShop>>;
type Lists = ReturnType<Shop["lists"]>;

/** PAID: one readable success line, and nothing of the thing that was sold. */
function expectPaid(now: Look) {
  const { words } = now;
  expect.soft({ success: now.success, readable: now.readable, thanks: /Thanks for your answers/i.test(words), noMatch: /couldn['’]t find a match/i.test(words), plan: now.plans > 0 || /\bFour\b/.test(words),
    renewal: /Renews at|every 4 weeks/i.test(words), price: /\$\s?\d/.test(words), summary: /order summary|\b(sub)?total\b|due today/i.test(words), purchase: now.pays > 0 || now.cards > 0 }, words)
    .toEqual({ success: 1, readable: true, thanks: false, noMatch: false, plan: false, renewal: false, price: false, summary: false, purchase: false });
}
/** One subscription, the charge that was stated, one confirmation, one purchase event: each list by itself. */
function expectOne(lists: Lists, trial: 0 | 7) {
  expect.soft(lists.charges, "charges").toEqual(trial ? [] : [CENTS]);
  expect.soft(lists.subscriptions, "subscriptions").toEqual([{ trial }]);
  expect.soft(lists.attempts, "successful attempts").toEqual([trial ? "confirmSetup" : "confirmPayment"]);
  expect.soft(lists.purchases, "purchase events").toBe(1);
}
const counted = (all: string[]) => JSON.stringify(all.reduce<Record<string, number>>((sum, one) => ({ ...sum, [one]: (sum[one] ?? 0) + 1 }), {}));

/** One visit, walked once: every step is written down, and an error is kept for the rows that needed more. */
interface Story { looks: Record<string, Look>; lists: Record<string, Lists>; notes: Record<string, string>; again: Record<string, string[]>; error?: unknown }
function visit(order: Order, name: string, walk: (shop: Shop, story: Story, step: (what: string, now: Look) => Promise<void>) => Promise<void>) {
  const story: Story = { looks: {}, lists: {}, notes: {}, again: {} };
  beforeAll(async () => {
    let shop: Shop | undefined;
    try {
      const s = shop = await openShop(order);
      const step = async (what: string, now: Look) => {
        story.looks[what] = now; story.lists[what] = s.lists();
        say(`T61 | ${name} | ${what} | ${now.where} | ${now.words} | ${JSON.stringify(s.lists())}`);
        await s.picture(`${name}-${what}`);
      };
      await step("before", await s.open());
      await walk(s, story, step);
    } catch (error) { story.error = error; say(`T61 | ${name} | ERROR ${String(error)}`); }
    if (shop) {
      say(`T61 | ${name} | requests: page ${counted(shop.posts)}; partners ${counted(shop.side.sent)}; unknown ${shop.side.unknown.join(", ")}; wrong ${shop.side.wrong.join(", ")}; trouble ${shop.trouble.join("; ")}; ${JSON.stringify(story.notes)}`);
      await shop.close();
    }
  }, 150_000);
  return {
    story,
    at(what: string) { const now = story.looks[what]; if (!now) throw story.error ?? new Error("Never came to: " + what); return { now, lists: story.lists[what]! }; },
  };
}
/** The first Pay, once, and then until the page says how it ended. */
async function payOnce({ page, look }: Shop) {
  await page.locator(".lg-dyn-pay-submit:visible").first().click();
  for (const end = Date.now() + 20_000; Date.now() < end; await page.waitForTimeout(100)) {
    const now = await look().catch(() => undefined);
    if (now && (now.success || now.notice || /Thanks for your answers|couldn['’]t find a match/i.test(now.words))) return;
  }
}
/** What went out again since then, of all that could buy or send a second time. */
const sentAgain = (shop: Shop, posts: number, sent: number, tries: number) => [...shop.posts.slice(posts).filter(path => path === "/lg/auction" || path.endsWith("/finalize")),
  ...shop.side.sent.slice(sent).filter(line => /^POST \/v1\/(subscriptions|payment_intents|setup_intents)$|\/(confirm|pay)$/.test(line)), ...shop.side.attempts.slice(tries).map(one => one.how)];

const SHAPES: Shape[] = ["with Order summary", "without Order summary", "SPLIT"];
for (const width of [390, 1280]) for (const trial of [7, 0] as const) for (const shape of SHAPES) {
  const what = trial ? "Trial days=7" : "Trial days=0", name = `${width} ${what} ${shape}`;
  const reload = async (s: Shop, story: Story, step: (what: string, now: Look) => Promise<void>, as: string) => {
    const from = [s.posts.length, s.side.sent.length, s.side.attempts.length] as const;
    await s.page.reload();
    await step(as, await s.quiet());
    story.again[as] = sentAgain(s, ...from);
  };

  describe.skipIf(!hasBrowser)(`T61.1 ${name}`, () => {
    const seen = visit({ width, trial, shape, identity: "Email address" }, name, async (s, story, step) => {
      await payOnce(s);
      await step("paid", await s.quiet());
      await s.page.goBack({ waitUntil: "commit", timeout: 5000 }).catch(() => {});
      const back = await s.quiet();
      await step("back", back);
      story.notes.destination = !back.where.startsWith(SITE) ? "the page before the funnel" : back.email ? "Email" : back.success ? "PAID" : back.pays ? "a checkout that sells" : "another screen";
      if (back.email) { await s.enter(); await step("same email", await s.quiet()); }
      if (!back.where.startsWith(SITE)) { await s.page.goForward({ waitUntil: "commit", timeout: 5000 }).catch(() => {}); await s.quiet(); }
      await reload(s, story, step, "reloaded after row 4");
      // Whatever still sells is tried: a second purchase must not be possible.
      story.notes.press = await s.tryPay();
      await step("tried once more", await s.quiet());
    });
    it(`row ${trial ? 1 : 2}: ${trial ? "Pay starts the trial without a charge" : "Pay takes one $29.99"}, PAID`, () => {
      const { now: before } = seen.at("before");
      expect(before.words, "the checkout before the payment").toMatch(/Four.*Renews at \$29\.99 every 4 weeks/);
      const { now, lists } = seen.at("paid");
      expectPaid(now); expectOne(lists, trial);
    });
    it("row 3: Browser Back, no second purchase possible", () => {
      const { now } = seen.at("back");
      expect.soft(now.pays, `Pay buttons after Back (${seen.story.notes.destination}): ${now.words}`).toBe(0);
      expect.soft(seen.at("tried once more") && seen.story.notes.press).toBe("no Pay on the page");
      expectOne(seen.at("tried once more").lists, trial);
    });
    // T71 (S0:BACK-AFTER-PURCHASE): Back stays on the paid end. An Email screen, where one comes, shows no old success line.
    it("row 3: Back stays on the paid end", () => {
      const { now, lists } = seen.at("back");
      expect(now.email && now.success > 0, now.words).toBe(false);
      expectPaid(now); expectOne(lists, trial);
    });
    it("row 4: Continue with the same email, PAID before any reload", () => {
      const { now: back } = seen.at("back");
      if (!back.email) return say(`T61 | ${name} | row 4: Email didn't appear after Back (${seen.story.notes.destination})`);
      const { now, lists } = seen.at("same email");
      expectPaid(now); expectOne(lists, trial);
    });
    it("row 5: reload after row 4, PAID, nothing resubmitted", () => {
      const { now, lists } = seen.at("reloaded after row 4");
      expectPaid(now); expectOne(lists, trial);
      expect.soft(seen.story.again["reloaded after row 4"]).toEqual([]);
    });
  });

  describe.skipIf(!hasBrowser)(`T61.1 ${name}, a separate run`, () => {
    const seen = visit({ width, trial, shape, identity: "Email address" }, name + " run 2", async (s, story, step) => {
      await payOnce(s);
      await step("paid", await s.quiet());
      await reload(s, story, step, "reloaded");
    });
    it("row 5: reload directly at the successful end, PAID, nothing resubmitted", () => {
      const { now, lists } = seen.at("reloaded");
      expectPaid(now); expectOne(lists, trial);
      expect.soft(now.words, "the same page after the reload").toBe(seen.at("paid").now.words);
      expect.soft(seen.story.again.reloaded).toEqual([]);
    });
  });

  for (const identity of ["Email address", "App account"] as const) describe.skipIf(!hasBrowser)(`T61.1 ${name}, ${identity}, the next step refused`, () => {
    const seen = visit({ width, trial, shape, identity, refused: true }, `${name} ${identity} refused`, async (s, story, step) => {
      const stood = (await s.spots()).at(-1)!;
      await s.page.locator(".lg-dyn-pay-submit:visible").first().click();
      for (const end = Date.now() + 20_000; !s.state.held; await exactWait(s.page, 20)) if (Date.now() > end) throw new Error("The next step was never asked for; " + s.trouble.join("; ") + JSON.stringify(await s.look()));
      await exactWait(s.page, 300);
      const meanwhile = await s.look();
      story.notes.meanwhile = await s.tryPay();
      // Also where the last Pay stood before, and by keyboard.
      await s.page.mouse.click(stood.x, stood.y);
      story.notes.keys = await s.keys();
      story.notes.meanwhile += (s.state.answered ? ", TOO LATE" : "");
      await step("meanwhile", meanwhile);
      for (const end = Date.now() + 8000; Date.now() < end && !(await s.look()).notice;) await s.page.waitForTimeout(50);
      await step("refused", await s.quiet());
      story.notes.after = await s.tryPay();
      await s.page.waitForTimeout(3000);
      await step("tried once more", await s.quiet());
      // A note, no judgement: the next step works again and the buyer presses Continue.
      s.state.refuse = false;
      await s.page.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click({ timeout: 3000 }).catch(() => {});
      await step("Continue once it works again", await s.quiet());
      story.notes.held = `${s.state.held} times refused, ${s.state.finalized} finalized`;
    });
    it(`row ${shape === "SPLIT" ? 7 : 6}: Pay again meanwhile and after buys nothing more`, () => {
      expect(seen.at("tried once more") && seen.story.notes.meanwhile).not.toContain("TOO LATE");
      expectOne(seen.at("tried once more").lists, trial);
    });
    it(`row ${shape === "SPLIT" ? 7 : 6}: PAID with the notice and Continue`, () => {
      for (const what of ["refused", "tried once more"]) {
        const { now } = seen.at(what);
        expectPaid(now);
        expect.soft({ what, notice: now.notice > 0, goOn: now.goOn }, now.words).toEqual({ what, notice: true, goOn: true });
      }
    });
  });

  if (shape === "with Order summary") describe.skipIf(!hasBrowser)(`T61.1 ${name}, the card is declined`, () => {
    const seen = visit({ width, trial, shape, identity: "Email address", declined: true }, `${name} declined`, async (s, _story, step) => {
      s.side.decline = true;
      await s.page.locator(".lg-dyn-pay-submit:visible").first().click();
      for (const end = Date.now() + 15_000; !s.side.attempts.length && Date.now() < end;) await s.page.waitForTimeout(50);
      await step("declined", await s.quiet());
      await s.page.locator(".lg-dyn-pay-submit:visible").last().click({ timeout: 5000 });
      for (const end = Date.now() + 15_000; !(await s.look().catch(() => undefined))?.success && Date.now() < end;) await s.page.waitForTimeout(100);
      await step("paid in the second", await s.quiet());
    });
    it("declined card: nothing is bought, the first says so and offers another try, the second still sells", () => {
      const { now, lists } = seen.at("declined");
      expect.soft({ pays: now.pays, cards: now.cards, success: now.success }, now.words).toEqual({ pays: 1, cards: 2, success: 0 });
      expect.soft(now.words).toMatch(/declined.*Try again.*Pay \$/);
      expect(lists).toEqual({ charges: [], subscriptions: [], attempts: [], purchases: 0 });
    });
    it("declined card: the second Checkout sells, once, PAID", () => {
      const { now, lists } = seen.at("paid in the second");
      expectPaid(now); expectOne(lists, trial);
    });
  });

  if (shape === "with Order summary" && !trial) describe.skipIf(!hasBrowser)(`T61.1 ${name}, NOTE both Pays at once`, () => {
    const seen = visit({ width, trial, shape, identity: "Email address" }, `${name} both at once`, async (s, story, step) => {
      s.side.thinks = 1500;
      const [one] = await s.spots();
      await s.page.mouse.click(one!.x, one!.y);
      // The first one's "Processing" moves the second one down: it is pressed as soon as it lies under the mouse.
      for (const end = Date.now() + 2000; Date.now() < end;) {
        const all = await s.spots().catch(() => undefined), two = all?.at(-1);
        story.notes.under = !two ? "nothing" : await s.page.evaluate(({ x, y }) => (globalThis as Any).document.elementFromPoint(x, y)?.closest("button")?.innerText.trim() ?? "no button", two);
        if (two && /^Pay/.test(story.notes.under ?? "")) { await s.page.mouse.click(two.x, two.y); break; }
      }
      story.notes.answered = `${s.state.finalized} finalized when the second was pressed`;
      const now = await s.look();
      say(`T61 | ${name} both at once | right after | ${now.words} | ${JSON.stringify(s.lists())}`);
      await s.page.waitForTimeout(4000);
      await step("at the end", await s.quiet());
    });
    // Not asked on the page: what stands in the lists is only written down.
    it("note: what the lists hold", () => { say(`T61 | NOTE ${name} | ${JSON.stringify(seen.at("at the end").lists)}`); });
  });

  // Kept apart from the page's rows, and measured, not judged: paid at the card company, but the worker never confirms it.
  if (shape === "with Order summary" && !trial) describe.skipIf(!hasBrowser)(`T61.1 ${name}, NOTE finalize fails for good`, () => {
    const seen = visit({ width, trial, shape, identity: "Email address" }, `${name} finalize fails`, async (s, story, step) => {
      const again = s.page.getByRole("button", { name: /^try again$/i }).filter({ visible: true });
      s.state.finalizeFails = true;
      await s.page.locator(".lg-dyn-pay-submit:visible").first().click();
      await again.first().waitFor({ timeout: 45_000 }).catch(() => { story.notes.first = "no Try again came"; });
      await step("the first is stuck", await s.quiet());
      story.notes.second = await s.tryPay();
      await s.page.waitForTimeout(5000);
      await step("Pay in the second", await s.quiet());
      s.state.finalizeFails = false;
      story.notes.agains = String(await again.count());
      await again.first().click({ timeout: 5000 }).catch(() => { story.notes.again = "no Try again to press"; });
      await s.page.waitForTimeout(3000);
      await step("Try again in the first", await s.quiet());
    });
    it("note: what the lists hold", () => {
      for (const what of ["the first is stuck", "Pay in the second", "Try again in the first"]) say(`T61 | NOTE ${name} finalize fails | ${what} | ${JSON.stringify(seen.at(what).lists)}`);
    });
  });
}
