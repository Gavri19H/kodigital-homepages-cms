// The set-up of batch T65: email, Pay (a PayPro offer that opens in the same tab) and Thanks, over the real worker, with
// stand-ins for the shop and the app account from t07-checkout.ts. Nothing leaves this machine.
import type { BrowserContext, Page } from "playwright";
import { expect } from "vitest";
import { openShop, READER, type Kit, type Setup } from "./t07-checkout";

export const PAY = "Pay $24.99", LOWER = "Pay $12.49", COUPON = "EXIT12";
export const FAILED = "We couldn't open secure checkout. Please try again.", MEMBER = "You already have an active membership.";
const SHOP = "store.payproglobal.com", ORDER = "7700001", PARTNER = "https://partner-one.example/moments";
const soon = { timeout: 10_000, interval: 50 };
export const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).filter({ visible: true });
export const words = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const said = (page: Page) => page.evaluate(() => String((globalThis as any).document.body?.innerText ?? "").replace(/\s+/g, " ").slice(0, 400)).catch(() => "no page");

/** What the app account says of the buyer, to the page and to the worker alike. */
export type Standing = "unpaid" | "pending order" | "receipt alone" | "paid" | "old receipt" | "old named receipt";
/** An address our server issued, written down before it is delivered, with the state of every attempt at that moment. */
interface Issued { attempt: string; url: URL; states: Record<string, string> }
interface Asked { attempt_id: string; replaces_attempt_id?: string }
export interface Seat { page: Page; opened: string[] }

let serial = 0;

export async function visit(options: { exit?: boolean; width?: number; stays?: boolean } = {}) {
  const number = ++serial, email = `buyer65${number}@example.com`, id = "65" + String(number).padStart(22, "0"), token = "fixture-buyer-65-" + number;
  const buyer = { id, email, token };
  const asked: Asked[] = [], issued: Issued[] = [], openings: URL[] = [], charges: string[] = [], purchases: string[] = [], replies: string[] = [];
  /** How the next replacement's reply travels, and whether a reopened shop is paid at once. */
  const line = { delay: 0, cut: false, paysAtOnce: true };
  let standing: Standing = "unpaid", standsOn = "", sqlite!: Kit["sqlite"], cuts = 0;

  /** The state of each attempt the shop's addresses were issued for, straight from the worker's own store. */
  function states(): Record<string, string> {
    const found: Record<string, string> = {};
    const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%attempt%'").all() as { name: string }[];
    for (const { name } of tables) for (const row of sqlite.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[]) {
      const one = asked.find(ask => Object.values(row).includes(ask.attempt_id) && (row.id === ask.attempt_id || row.attempt_id === ask.attempt_id));
      const state = row.status ?? row.state;
      if (one && typeof state === "string") found[one.attempt_id] = state;
    }
    return found;
  }
  function charge(url: URL) {
    charges.push(`${url.searchParams.get("coupon-code-to-add") === COUPON ? "12.49" : "24.99"} ${url.searchParams.get("currency")}`);
    standing = "paid"; standsOn = url.searchParams.get("x-attemptId") ?? "";
  }
  function status() {
    const at = new Date().toISOString(), paid = standing === "paid", ids = { orderId: ORDER, attemptId: standsOn };
    return Response.json({ success: true, data: { hasPrimarySubscription: paid, isPremium: paid,
      primarySubscription: paid ? { provider: "payproglobal", status: "active", planId: "100000000000000000000001", providerOrderId: ORDER } : null,
      specialSubscription: null, pendingPayproOrder: standing === "pending order" ? ids : null, payproOrderOutcomes: [],
      payproMonetaryReceipts: standing === "old receipt" ? [{ orderId: "6600001", at: "2026-01-05T10:00:00.000Z", applied: true }]
        : standing === "old named receipt" ? [{ orderId: "6600001", attemptId: "00000000-0000-4000-8000-000000000001", at: "2026-01-05T10:00:00.000Z", applied: true }]
        : paid || standing === "receipt alone" ? [{ ...ids, at, applied: paid }] : [] } });
  }
  const mints = (path: string) => path.includes("paypro") && path.includes("mint");
  const text = (key: string, line: string) => ({ type: "TextBlock", question_id: key + "_line", props: { role: "body", text: line } });
  const next = (key: string) => ({ type: "ContinueButton", question_id: key + "_next", props: { label: "Continue" } });
  const sections: NonNullable<Setup["checkout"]>["sections"] = offer => ({
    welcome: [text("welcome", "Your address"), { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" } }, next("welcome")],
    checkout: [{ name: "Pay", components: [text("payment", "Payment details"), { type: "Checkout", question_id: "shop_checkout", props: {
      source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total", show: { plans: true, summary: true, payment: true, guarantee: false } } }, next("payment")] }],
    thanks: [text("thanks", "That is all."), next("thanks")],
  });

  /** Counts what a window does: its openings of the shop, its purchase events and how often the pop-up came up. */
  async function watch(context: BrowserContext, opened: string[]) {
    await context.route("https://partner-one.example/**", route => {
      purchases.push(route.request().postData() ?? "");
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: {} });
    });
    context.on("request", request => {
      const url = new URL(request.url());
      if (url.hostname === SHOP && request.isNavigationRequest()) opened.push(url.searchParams.get("x-attemptId") ?? "no attempt");
    });
    await context.addInitScript(() => {
      const w = globalThis as any;
      w.t65Stay = 0;
      let up = false;
      const look = () => {
        const now = [...w.document.querySelectorAll("button")].some((one: any) => one.innerText?.trim() === "Claim" && one.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        if (now && !up) w.t65Stay++;
        up = now;
        w.requestAnimationFrame(look);
      };
      w.requestAnimationFrame(look);
    });
  }

  const first: Seat = { page: undefined!, opened: [] };
  const price = { regular: 2499 };
  const shop = await openShop({
    typed: price, charged: price, width: options.width ?? 390, source: "offer", payproOpens: true,
    checkout: {
      single: true, paypro: true, sections,
      registration: { buyer, delivery: "redirect", register: async () => Response.json({ success: true, data: { accessToken: token, user: { id, email } } }) },
      async partner() {},
      async intercept(request) {
        const path = new URL(request.url).pathname;
        if (request.method === "POST" && mints(path)) asked.push(await request.clone().json() as Asked);
      },
      async reply(path, code, body) {
        if (path.includes("/pay/")) replies.push(`${path.split("/pay/")[1]} ${code} ${code === 200 ? "" : body.toString().slice(0, 120)}`);
        if (!mints(path) || code !== 200) return;
        const address = /https:\/\/store\.payproglobal\.com[^"\s]*/.exec(JSON.stringify(JSON.parse(body.toString() || "null")))?.[0];
        if (!address) return;
        const url = new URL(address);
        issued.push({ attempt: url.searchParams.get("x-attemptId") ?? "", url, states: states() });
        if (issued.length === 1) return;
        if (line.delay) await wait(line.delay);
        if (line.cut) { cuts++; return "drop"; }
      },
      async opened(href) {
        const url = new URL(href);
        openings.push(url);
        if (openings.length > 1 && line.paysAtOnce) charge(url);
        if (options.stays) return "stay";
      },
      confirm: () => ({ error: { message: "No card here." } }),
    },
    async before(page) { first.page = page; await watch(page.context(), first.opened); },
    async arrange(kit) {
      const { ok, quote, side, shown } = kit;
      sqlite = kit.sqlite;
      const answer = side.answer.bind(side);
      side.answer = async request => {
        const url = new URL(request.url);
        if (url.hostname === "partner-one.example") { purchases.push(await request.text()); return Response.json({ ok: true }); }
        if (url.origin === side.home && url.pathname === "/stripe/subscription/status" && request.headers.get("Authorization") === "Bearer " + token) return status();
        return answer(request);
      };
      // The app account as on the page, and a partner of the test's own that hears every purchase event.
      const path = `/dyn/l11/quotes/${quote.public_id}/connectors`, app = "22222222-2222-4222-8222-222222222222", ear = "11111111-1111-4111-8111-111111111111";
      await ok("PUT", path, { v: 1, revision: (await ok("GET", path)).revision,
        connectors: [{ id: app, name: "App", kind: "app_account", app_account: { base_url: side.home } },
          { id: ear, name: "Partner one", kind: "web", web: { method: "POST", url: PARTNER, headers: [], body: "json" } }],
        plan: [{ moment: "email_given", cells: [{ key: "make", event: "", connector_id: app, op: "register", rules: { on_existing: "reset_password" },
          fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }] }] },
        { moment: "purchase", cells: [{ key: "tell", event: "purchase", connector_id: ear, rules: {}, fields: [{ name: "moment", source: { const: "purchase" } }] }] }] });
      if (!options.exit) return;
      const offer = await ok("GET", "/dyn/l8/offers/" + shown);
      await ok("PUT", "/dyn/l8/offers/" + shown, { ...offer, price_lists: [{ key: "new_9", name: "Exit", kind: "extra",
        items: [{ product: offer.products[0].key, price_cents: 1249, provider_ref: COUPON }] }] });
      const list = (await ok("GET", "/dyn/l8/offers/" + shown)).price_lists[0].key;
      const tap = (key: string, label: string, button_action: unknown) => ({ type: "ContinueButton", question_id: key, props: { label, dyn: { button_action } } });
      const popup = await ok("POST", "/sections", { section_name: "Stay", activity: "quote_funnel", vertical: "life", headline_text: "One more thing", status: "active",
        continue_mode: "button", display_mode: "popup", content_json: { components: [text("stay", "Stay"),
          tap("stay_claim", "Claim", { do: "price_list", list, close_popup: true }), tap("stay_no", "No thanks", { do: "popup_close" })] } });
      const named = (name: string) => (sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = ?").get(name) as { public_id: string }).public_id;
      expect(popup.id).toBeTruthy();
      await ok("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "exit", popup: named("Stay"), trigger: { kind: "back_press" }, where: [named("Pay")], once: true }] });
    },
  });

  /** From wherever the page stands to Pay with its price: Email again, if the page asks for it. A page that is loaded again
   *  shows Email for a moment before it goes on to Pay by itself, so there Email counts only once it stays. */
  async function toPay(page: Page, again = false) {
    if (again && await words(page, "Payment details").waitFor({ timeout: 3000 }).then(() => true, () => false)) return;
    await words(page, "Your address").or(words(page, "Payment details")).first().waitFor();
    if (await words(page, "Your address").count()) {
      const box = page.locator("input:visible").first();
      await box.fill("");
      await box.pressSequentially(email, { delay: 10 });
      await box.press("Tab");
      await button(page, "Continue").first().tap();
      await words(page, "Payment details").waitFor();
    }
  }
  async function ready(page: Page, name = PAY) {
    await button(page, name).waitFor();
    await expect.poll(() => button(page, name).isEnabled(), soon).toBe(true);
  }
  /** A finger on the button once it stands still, once or twice quickly; it doesn't wait for what comes of it. */
  async function press(page: Page, name = PAY, twice = false) {
    await ready(page, name);
    await button(page, name).scrollIntoViewIfNeeded();
    const place = async () => JSON.stringify(await button(page, name).boundingBox());
    for (let last = await place(), since = Date.now(), end = since + 8000; Date.now() - since < 500 && Date.now() < end; await wait(50)) {
      const now = await place();
      if (now !== last) { last = now; since = Date.now(); }
    }
    await ready(page, name);
    const box = (await button(page, name).boundingBox())!, tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await tap();
    if (twice) { await wait(80); await tap(); }
  }
  const atShop = (page: Page) => words(page, "The PayPro shop").waitFor();
  /** The first press: one address, one opening, nothing paid. */
  async function leave(page = first.page) {
    await page.evaluate(() => { (globalThis as any).t65Old = true; });
    await press(page);
    await atShop(page);
    expect({ issued: issued.length, openings: openings.length, charges }, "SET-UP: the first opening").toEqual({ issued: 1, openings: 1, charges: [] });
  }
  /** RETURN: the browser's own Back, to a page that is loaded afresh. */
  async function back(page = first.page) {
    await page.goBack({ waitUntil: "commit" });
    await page.waitForURL(url => url.pathname === "/lg/plans", { waitUntil: "commit" });
    expect(await page.evaluate(() => !!(globalThis as any).t65Old), "SET-UP: a fresh page").toBe(false);
    await toPay(page, true);
  }
  /** The app account hears of the first order before the buyer comes back. */
  function stand(as: Standing) {
    if (as === "paid") charge(openings[0]!); else { standing = as; standsOn = issued[0]!.attempt; }
  }
  /** Until nothing more was asked, issued or opened for a while: a late second one would have come. */
  async function quiet(ms = 3000) {
    const count = () => asked.length + issued.length + openings.length + purchases.length;
    for (let last = count(), since = Date.now(), end = since + 25_000; Date.now() - since < ms && Date.now() < end; await wait(100)) if (count() !== last) { last = count(); since = Date.now(); }
  }
  /** A second private window of the same buyer. */
  async function another(): Promise<Seat> {
    const context = await first.page.context().browser()!.newContext({ viewport: { width: options.width ?? 390, height: 900 }, locale: "en-US", hasTouch: true, timezoneId: "America/New_York", userAgent: READER });
    const seat: Seat = { page: await context.newPage(), opened: [] };
    await shop.connect(seat.page, buyer);
    await watch(context, seat.opened);
    await seat.page.goto(shop.address, { waitUntil: "domcontentloaded" });
    return seat;
  }
  /** Everything that counts, each counted separately. */
  const facts = () => ({ issued: issued.length, openings: openings.length, charges: [...charges], purchases: purchases.length });
  /** What is wrong with the replacement: it names the first attempt, has an ID of its own that is the shop address's, and takes the first one's place. */
  function replacement(coupon: string | null = null) {
    const [one, two] = issued, ask = two && asked.find(row => row.attempt_id === two.attempt), wrong: string[] = [];
    if (!one || !two) return ["no replacement was issued"];
    if (!ask) wrong.push("the shop address holds an attempt nobody asked for");
    if (ask?.replaces_attempt_id !== one.attempt) wrong.push("the replacement doesn't name the first attempt");
    if (two.attempt === one.attempt) wrong.push("the replacement has the first one's ID");
    if (!/^cancell?ed$/.test(two.states[one.attempt] ?? "")) wrong.push("before payment the first attempt is " + two.states[one.attempt]);
    if (two.states[two.attempt] !== "pending") wrong.push("before payment the replacement is " + two.states[two.attempt]);
    for (const { url } of [one, two]) {
      const get = (key: string) => url.searchParams.get(key);
      if (get("products[1][id]") !== "9900001" || get("currency") !== "USD" || get("use-test-mode") !== "true" || get("secret-key") !== "fixture-secret") wrong.push("the shop address lacks the product, currency, test mode or key");
      const total = [...url.searchParams.keys()].filter(key => /price|total|amount/i.test(key));
      if (total.length) wrong.push("the shop is told an amount: " + total);
    }
    if (two.url.searchParams.get("coupon-code-to-add") !== coupon) wrong.push("coupon " + two.url.searchParams.get("coupon-code-to-add"));
    return wrong;
  }
  const story = async (page = first.page) => JSON.stringify({ says: await said(page), at: page.url().split("?")[0], ...facts(), states: states(), stay: await stays(page).catch(() => "?"), replies: replies.slice(-6), odd: shop.side.calls.filter(one => /page error|crashed/.test(one)) });
  const stays = (page: Page) => page.evaluate(() => Number((globalThis as any).t65Stay));
  /** Makes every open attempt so many seconds older. */
  const age = (seconds: number) => {
    const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'leadgen_dyn_pay_attempts'").all();
    if (tables.length) sqlite.prepare("UPDATE leadgen_dyn_pay_attempts SET created_at = datetime(created_at, 'subsec', ?) WHERE status = 'pending'").run(`-${seconds} seconds`);
  };
  return { ...shop, age, said, states, seat: first, page: first.page, line, email, asked, issued, openings, charges, purchases, get cuts() { return cuts; },
    toPay, ready, press, atShop, leave, back, stand, quiet, another, facts, replacement, story, stays, charge };
}
export type Visit = Awaited<ReturnType<typeof visit>>;

/** One case: what it saw goes with the red. */
export async function walk(options: Parameters<typeof visit>[0], go: (v: Visit) => Promise<void>) {
  const v = await visit(options);
  try { await go(v); } catch (error) {
    const story = await Promise.race([v.story(), wait(3000).then(() => "no story")]);
    if (error instanceof Error) error.message += "\nSAW " + story;
    throw error;
  } finally { await v.close(); }
}
