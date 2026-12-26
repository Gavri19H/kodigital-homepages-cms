// Batch T55, table T55.1: one purchase, two tabs of the same browser open at the Checkout. The real worker, a real
// browser, and stand-ins for the card company and the app (helpers/t07-checkout.ts); nothing leaves this machine.
// Judged by what both tabs show and by four lists, each counted by itself: charges, paid subscriptions, succeeded
// payment attempts, and purchase events of all tabs together.
import type { Page } from "playwright";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, openShop, READER, type Shop } from "./helpers/t07-checkout";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Identity = "app_account" | "email";
type Order = "first tab pays" | "second tab pays";

const SUCCESS = "Payment successful!";
const MEMBER = "You already have an active membership. Open Account to manage your plan instead of checking out again.";
const EMAIL = "Where can we write to you?", CHECKOUT = "Your membership", THANKS = "All set, see you inside.";
const ONE = { charges: 1, subscriptions: 1, attempts: 1, purchases: 1 };
type Counts = typeof ONE;

const next = (tab: Page) => tab.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true });
const pay = (tab: Page) => tab.locator(".lg-dyn-pay-submit").or(tab.getByRole("button", { name: /^Pay\b/i })).filter({ visible: true });
const words = async (tab: Page) => (await tab.locator("body").innerText()).replace(/\s+/g, " ").trim();
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
async function until(ms: number, what: () => Promise<boolean>) {
  const end = Date.now() + ms;
  do { if (await what().catch(() => false)) return true; await wait(50); } while (Date.now() < end);
  return false;
}

interface Run { shop: Shop; payer: Page; other: Page; email: string; purchases: string[]; extra: Page[] }
let run: Run | undefined;
let runs = 0;
afterEach(async () => {
  const last = run; run = undefined;
  for (const page of last?.extra ?? []) await page.context().close();
  await last?.shop.close();
}, 30_000);
afterAll(closeBrowser, 30_000);

function counts({ shop, purchases }: Run): Counts {
  const side = shop.side as unknown as Fields;
  return { charges: shop.side.charges.length, subscriptions: shop.side.paidSubscriptions.length,
    attempts: [...side.intents.values()].filter((one: Fields) => one.status === "succeeded").length, purchases: purchases.length };
}
/** Everything the lists hold, also what was only begun, for the line in the log. */
function lists(now: Run) {
  const side = now.shop.side as unknown as Fields;
  return JSON.stringify({ charges: now.shop.side.charges.map(one => `${one.way} ${one.cents} ${one.currency}`),
    subscriptions: [...side.subs.values()].map((one: Fields) => `${one.id} ${one.canceled ? "canceled" : one.intent.status}`),
    attempts: [...side.intents.values()].map((one: Fields) => `${one.id} ${one.status}`), confirmed: now.shop.side.confirmations, purchases: now.purchases });
}
function wrongMoney(now: Run, wanted: Counts = ONE) {
  const have = counts(now);
  const wrong = (Object.keys(wanted) as (keyof Counts)[]).filter(key => have[key] !== wanted[key]).map(key => `${have[key]} ${key}, not ${wanted[key]}`);
  const amounts = now.shop.side.charges.filter(one => one.cents !== 1299 || one.currency !== "usd");
  if (amounts.length) wrong.push("a charge of another amount: " + JSON.stringify(amounts));
  return wrong;
}
const setUp = async (what: string, tab: Page) => new Error(`SET-UP: ${what}; it says "${(await words(tab).catch(() => "?")).slice(0, 400)}"; ${run && lists(run)}; ${
  run?.shop.side.unknown.join(", ")}; ${run?.shop.side.calls.filter(one => /error|crashed/.test(one)).join("; ")}`);

/** What a tab has to show to be DONE; empty when it does. */
async function notDone(tab: Page) {
  const said = await words(tab), wrong: string[] = [], times = said.split(SUCCESS).length - 1;
  if (!said.includes(CHECKOUT)) wrong.push("it isn't at the Checkout");
  if (times !== 1) wrong.push(`'${SUCCESS}' ${times} times`);
  const on = await next(tab).count();
  if (on !== 1) wrong.push(`${on} buttons 'Continue'`);
  if (await tab.locator("[data-l9-plan]").filter({ visible: true }).count() || said.includes("Four weeks")) wrong.push("the plan is there");
  if (/\$|12\.99/.test(said)) wrong.push("a price is there");
  if (/Total today/i.test(said)) wrong.push("'Total today' is there");
  if (await pay(tab).count()) wrong.push("a Pay button is there");
  return wrong;
}
async function done(tab: Page, name = "the other tab") {
  await until(8000, async () => !(await notDone(tab)).length);
  // It has to stay so, and a late charge gets its time.
  await wait(1000);
  const wrong = await notDone(tab);
  return wrong.length ? [`${name} isn't DONE: ${wrong.join(", ")}; it says "${(await words(tab)).slice(0, 260)}"`] : [];
}
async function thanks(tab: Page, name: string) {
  const there = async () => { const said = await words(tab); return said.includes(THANKS) && !said.includes(CHECKOUT); };
  await until(10_000, there);
  await wait(1000);
  return await there() ? [] : [`${name} isn't at Thanks; it says "${(await words(tab)).slice(0, 260)}"`];
}
function judge(name: string, wrong: string[]) {
  console.error(`T55 ${name} | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${lists(run!)}`);
  expect(wrong).toEqual([]);
}

/** Before any script of the page: who is signed in, the purchase events, and (row 3) no storage events. */
async function prepare(tab: Page, identity: Identity, purchases: string[], name: string, hold: boolean) {
  await tab.exposeFunction("__t55Purchase", () => { purchases.push(name); });
  await tab.addInitScript(({ signedIn, hold }) => {
    const win = globalThis as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    // An Email address buyer has no account.
    if (!signedIn) delete win.__LG_DYN_ACCOUNT__;
    if (win.top !== win) return;
    win.addEventListener("purchase", () => win.__t55Purchase());
    if (!hold) return;
    win.__t55Held = [];
    win.__t55Holding = true;
    win.addEventListener("storage", (event: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!win.__t55Holding) return;
      event.stopImmediatePropagation();
      win.__t55Held.push({ key: event.key, oldValue: event.oldValue, newValue: event.newValue, url: event.url });
    }, true);
  }, { signedIn: identity === "app_account", hold });
}

async function toCheckout(tab: Page, email: string) {
  await tab.getByText(EMAIL, { exact: true }).waitFor();
  await tab.locator("input:visible").first().fill(email);
  await next(tab).click();
  await tab.getByText(CHECKOUT, { exact: true }).waitFor();
  if (!await until(12_000, async () => /\$12\.99/.test(await pay(tab).innerText({ timeout: 200 })) && await pay(tab).isEnabled())) throw await setUp("no 'Pay $12.99' at the Checkout", tab);
  await tab.getByText("Test card", { exact: true }).waitFor();
}

/** Email, then the funnel's own Checkout and Thanks; both tabs stand at the Checkout, nothing is paid. */
async function twoTabs(identity: Identity, order: Order, hold = false) {
  const purchases: string[] = [], secondPays = order === "second tab pays";
  let email = `buyer${++runs}@example.com`;
  const shop = await openShop({
    // Each paying order has a width of its own: a phone and a desk.
    width: secondPays ? 1280 : 390, typed: { regular: 1299 }, charged: { regular: 1299 }, source: "offer", terminalCheckout: "single",
    before: page => prepare(page, identity, purchases, "first tab", hold && secondPays),
    async arrange({ ok, shown, quote, buyer }) {
      if (identity === "app_account") email = buyer.email;
      const at = "/dyn/l8/offers/" + shown, offer = await ok("GET", at);
      await ok("PUT", at, { ...offer, name: "Shop", payment_settings: { ...offer.payment_settings, identity } });
      const saved = await ok("GET", at);
      if (saved.payment_settings?.identity !== identity || saved.payment_settings?.plan_source !== "offer") throw new Error("SET-UP: the offer didn't keep its settings: " + JSON.stringify(saved.payment_settings));
      const text = (id: string, said: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: said } });
      const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
      const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", { section_name: name, activity: "quote_funnel",
        vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
      const first = await section("Email", [text("t55_first", EMAIL), { type: "EmailInputQuestion", question_id: "t55_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } }, go("t55_go")]);
      const checkout = await section("Checkout", [text("t55_line", CHECKOUT), { type: "Checkout", question_id: "t55_pay", props: { source: { offer: shown }, mode: "buy",
        show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total",
        picked_first: saved.products.find((row: Fields) => row.name === "Four weeks").key } }, go("t55_on")]);
      const last = await section("Thanks", [text("t55_thanks", THANKS), go("t55_end")]);
      const { public_id, funnels } = quote as Fields;
      await ok("PUT", "/variants/" + funnels[0].variants[0].public_id, { pages: [checkout, last].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
      await ok("PUT", `/quotes/${public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
    },
  });
  const second = await shop.page.context().newPage();
  const now: Run = run = { shop, payer: secondPays ? second : shop.page, other: secondPays ? shop.page : second, email, purchases, extra: [] };
  await shop.connect(second, BUYER);
  await prepare(second, identity, purchases, "second tab", hold && !secondPays);
  await toCheckout(shop.page, email);
  await second.goto(shop.address);
  await toCheckout(second, email);
  const none = counts(now);
  if (none.charges || none.subscriptions || none.attempts || none.purchases) throw await setUp("something is paid before anybody pressed Pay", second);
  return now;
}
const BUYER = { id: "000000000000000000000001", token: "fixture-buyer", email: "buyer@example.com" };

/** PAID: row 1 finished in the paying tab. */
async function paid(now: Run) {
  await now.payer.bringToFront();
  await pay(now.payer).click();
  const wrong = [...await thanks(now.payer, "the paying tab"), ...wrongMoney(now)];
  if (wrong.length) throw await setUp("not PAID: " + wrong.join("; "), now.payer);
}
async function goOn(now: Run) {
  await next(now.other).click();
  return [...await thanks(now.other, "after Continue the other tab"), ...wrongMoney(now)];
}

/** The other tab's card is refused: what it began stays unpaid, and the tab offers 'Try again'. */
const tryAgain = (tab: Page) => tab.getByRole("button", { name: "Try again", exact: true }).filter({ visible: true });
async function declined(now: Run) {
  const { side } = now.shop, { other } = now, bank = side.browser.bind(side);
  side.browser = (operation, secret, wallet) => operation === "pay"
    ? { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } } : bank(operation, secret, wallet);
  await other.bringToFront();
  await pay(other).click();
  const said = await until(10_000, async () => REFUSED.test(await words(other)) && await tryAgain(other).count() === 1);
  side.browser = bank;
  if (!said || side.charges.length || now.purchases.length) throw await setUp("the refused card isn't told with 'Try again', or something was paid", other);
}
const REFUSED = /declin|refus|try again|(payment|card).{0,40}(fail|wasn['’]t|didn['’]t|couldn['’]t|not go)/i;
async function noRefusal(now: Run) {
  const said = await words(now.other);
  return REFUSED.test(said) ? [`the page still speaks of the refused payment: "${said.slice(0, 260)}"`] : [];
}

/** Row 3's set-up proves itself; gives the events held back so far. */
async function holding({ payer, other }: Run) {
  const held = () => other.evaluate(() => (globalThis as unknown as Fields).__t55Held as Fields[]);
  // The set-up proves itself: a value written by the paying tab can be read here, and its event was held back.
  await payer.evaluate(() => { (globalThis as unknown as Fields).localStorage.setItem("t55-probe", "1"); });
  const works = await until(3000, async () => (await held()).some(one => one.key === "t55-probe"));
  if (!works || await other.evaluate(() => (globalThis as unknown as Fields).localStorage.getItem("t55-probe")) !== "1") throw await setUp("the storage event isn't held back, or the storage isn't shared", other);
  return held;
}

/** Rows 2, 3 and 4: PAID, and then what the buyer does in the other tab. */
const LATER = {
  "2": async (now: Run) => { await now.other.bringToFront(); return done(now.other); },
  "3": async (now: Run) => {
    const { other } = now;
    await other.bringToFront();
    const held = await holding(now);
    const offered = await pay(other).count() > 0, asked = now.shop.side.calls.length;
    if (offered) await pay(other).click();
    const wrong = [...await done(other, `${offered ? "Pay was offered and pressed;" : "no Pay offered;"} the other tab`), ...wrongMoney(now).map(one => "before the events: " + one)];
    const waiting = await held();
    if (!wrong.length) {
      await other.evaluate(events => {
        const win = globalThis as unknown as Fields;
        win.__t55Holding = false;
        for (const one of events) win.dispatchEvent(new win.StorageEvent("storage", { ...one, storageArea: win.localStorage }));
      }, waiting);
      wrong.push(...(await done(other)).map(one => "after the events: " + one));
    }
    console.error(`T55 row 3 | Pay offered: ${offered}; held back: ${waiting.map(one => String(one.key).split(":")[0]).join(", ")}; asked since: ${
      now.shop.side.calls.slice(asked).filter(one => !/ (GET|OPTIONS) /.test(" " + one) || one.includes("GET api")).join(", ")}`);
    return wrong;
  },
  "4": async (now: Run) => { await now.other.bringToFront(); await now.other.reload(); return done(now.other); },
};
const WHAT = { "2": "switch tabs without a reload", "3": "no storage events, Pay pressed where offered", "4": "reload the other tab" };

const BOTH = (["app_account", "email"] as const).flatMap(identity => (["first tab pays", "second tab pays"] as const).map(order => [identity, order] as const));

describe.runIf(hasBrowser)("T55.1 two open Checkouts", () => {
  describe.each(BOTH)("%s, %s", (identity, order) => {
    const name = (row: string) => `row ${row} | ${identity}, ${order}`;

    it.each(["once", "with a double click"] as const)("row 1: pay by card %s: Thanks, one charge, one purchase", async times => {
      const now = await twoTabs(identity, order);
      await now.payer.bringToFront();
      if (times === "once") await pay(now.payer).click(); else await pay(now.payer).dblclick();
      judge(`${name("1")}, ${times}`, [...await thanks(now.payer, "the paying tab"), ...wrongMoney(now)]);
    }, 90_000);

    describe.each(["2", "3", "4"] as const)("PAID, row %s", row => {
      it(`row ${row}: ${WHAT[row]}: DONE`, async () => {
        const now = await twoTabs(identity, order, row === "3");
        await paid(now);
        judge(`${name(row)}`, [...await LATER[row](now), ...wrongMoney(now)]);
      }, 90_000);

      it(`row 5: Continue from DONE of row ${row}: Thanks`, async () => {
        const now = await twoTabs(identity, order, row === "3");
        await paid(now);
        const before = await LATER[row](now);
        judge(`${name("5")}, from row ${row}`, before.length ? ["no DONE to go on from: " + before.join("; ")] : await goOn(now));
      }, 90_000);
    });

    it("row 6: the first finalize answer breaks off, Try again: Thanks, one charge, one purchase, the other tab DONE", async () => {
      const now = await twoTabs(identity, order), { side } = now.shop;
      await now.payer.bringToFront();
      side.loseFinalize = true;
      await pay(now.payer).click();
      const retry = now.payer.getByRole("button", { name: "Try again", exact: true }).filter({ visible: true });
      if (!await until(15_000, async () => await retry.count() === 1)) throw await setUp("no 'Try again' after the broken answer", now.payer);
      if (side.lostFinalizeStatuses.join() !== "200" || side.charges.length !== 1) throw await setUp(`the broken answer: ${side.lostFinalizeStatuses.join()}`, now.payer);
      await retry.click();
      const wrong = await thanks(now.payer, "the paying tab");
      await now.other.bringToFront();
      judge(name("6"), [...wrong, ...await done(now.other), ...wrongMoney(now)]);
    }, 90_000);
  });

  // Not rows of the page: asked for with step 2.
  describe.each(BOTH)("the other tab's card was refused first: %s, %s", (identity, order) => {
    it("case a: the paying tab pays: the other tab is DONE and speaks of no refusal", async () => {
      const now = await twoTabs(identity, order);
      await declined(now);
      await paid(now);
      await now.other.bringToFront();
      judge(`case a | ${identity}, ${order}`, [...await done(now.other), ...await noRefusal(now), ...wrongMoney(now)]);
    }, 90_000);
    it("case b: PAID, no storage events, 'Try again' in the other tab: DONE, nothing charged", async () => {
      const now = await twoTabs(identity, order, true);
      await declined(now);
      await paid(now);
      await now.other.bringToFront();
      await holding(now);
      const offered = await tryAgain(now.other).count() === 1;
      if (offered) await tryAgain(now.other).click();
      judge(`case b | ${identity}, ${order}`, [...await done(now.other, `'Try again' ${offered ? "pressed" : "not offered"}; the other tab`), ...await noRefusal(now), ...wrongMoney(now)]);
    }, 90_000);
  });

  describe.each(["first tab pays", "second tab pays"] as const)("a new browser of the same app account, %s", order => {
    /** PAID, then the same link in an empty browser: the email, and Pay. */
    async function again() {
      const now = await twoTabs("app_account", order);
      await paid(now);
      const size = now.payer.viewportSize()!;
      const context = await now.payer.context().browser()!.newContext({ viewport: size, locale: "en-US", userAgent: READER });
      const tab = await context.newPage();
      now.extra.push(tab);
      await now.shop.connect(tab, BUYER);
      await prepare(tab, "app_account", now.purchases, "new browser", false);
      await tab.goto(now.shop.address);
      await toCheckout(tab, now.email);
      await pay(tab).click();
      await until(10_000, async () => (await words(tab)).includes(MEMBER));
      await wait(1500);
      const said = await words(tab), wrong: string[] = [], on = await next(tab).count();
      if (said.split(MEMBER).length !== 2 || !said.includes(CHECKOUT)) wrong.push(`the membership sentence isn't there once; it says "${said.slice(0, 300)}"`);
      if (on !== 1) wrong.push(`${on} buttons 'Continue'`);
      return { now, tab, wrong: [...wrong, ...wrongMoney(now)] };
    }
    it("row 7: Pay again: the membership sentence and Continue, nothing charged or told", async () => {
      judge(`row 7 | app_account, ${order}`, (await again()).wrong);
    }, 90_000);
    it("row 8: Continue from row 7: Thanks", async () => {
      const { now, tab, wrong } = await again();
      if (!wrong.length) {
        await next(tab).click();
        wrong.push(...await thanks(tab, "the new browser"), ...wrongMoney(now));
      }
      judge(`row 8 | app_account, ${order}`, wrong);
    }, 90_000);
  });
});
