// Batch T55, table T55.1: one purchase, two tabs of the same browser open at the Checkout. The real worker, a real
// browser, and stand-ins for the card company and the app (helpers/t07-checkout.ts); nothing leaves this machine.
// Judged by what both tabs show and by four lists, each counted by itself: charges, paid subscriptions, succeeded
// payment attempts, and purchase events of all tabs together.
import type { Page } from "playwright";
import { afterAll, describe, it } from "vitest";
import { closeBrowser, openShop, type Shop } from "./helpers/t07-checkout";

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Identity = "app_account" | "email";
type Order = "first tab pays" | "second tab pays";

const SUCCESS = "Payment successful!";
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
async function closeRun() {
  const last = run; run = undefined;
  for (const page of last?.extra ?? []) await page.context().close();
  await last?.shop.close();
}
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

async function thanks(tab: Page, name: string) {
  const there = async () => { const said = await words(tab); return said.includes(THANKS) && !said.includes(CHECKOUT); };
  await until(10_000, there);
  await wait(1000);
  return await there() ? [] : [`${name} isn't at Thanks; it says "${(await words(tab)).slice(0, 260)}"`];
}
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
async function twoTabs(width: number, identity: Identity, order: Order, hold = false) {
  const purchases: string[] = [], secondPays = order === "second tab pays";
  let email = `buyer${++runs}@example.com`;
  const shop = await openShop({
    // Each paying order has a width of its own: a phone and a desk.
    width, typed: { regular: 1299 }, charged: { regular: 1299 }, source: "offer", terminalCheckout: "single",
    before: page => prepare(page, identity, purchases, "first tab", hold && secondPays),
    async arrange({ ok, shown, quote, buyer, env, side }) {
      manyBuyers(side);
      fresh = await mintTestToken((await testVisitSecret(env))!, Number(quote.id), { test: true, fresh: true }, Math.floor(Date.now() / 1000));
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

import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { manyBuyers } from "./helpers/t26-member";
import { check, look, once } from "./helpers/dyn-t438-see";
let fresh: string;

async function visit(width: number, kind: "declined" | "fresh" | "another") {
  try {
    const now = await twoTabs(width, "email", "first tab pays");
    const { other, payer, shop } = now;
    if (kind === "declined") await declined(now);
    const title = await other.locator("[data-lg-no-match] > :first-child").first().evaluate(el => {
      const style = (globalThis as any).getComputedStyle(el);
      return [parseFloat(style.fontSize), Number(style.fontWeight)];
    });
    await paid(now);
    await other.bringToFront();
    if (kind === "declined") {
      await other.getByText(SUCCESS, { exact: true }).waitFor();
      const line = await look(other.getByText(SUCCESS, { exact: true }));
      const error = await other.evaluate(() => (globalThis as any).__LG_DYN_READY__["ready:payment_error"]);
      return { line, error, title, said: await words(other), wrong: wrongMoney(now) };
    }
    if (kind === "fresh") {
      const link = new URL(shop.address);
      link.searchParams.set("lg_test", fresh);
      await other.goto(link.href);
      await toCheckout(other, now.email);
      await payer.reload();
      await payer.waitForLoadState("load");
      await other.bringToFront();
      await wait(1000);
      const said = await words(other);
      check("Start fresh then reload old receipt", said, "fresh Pay and no old receipt",
        !said.includes(SUCCESS) && await pay(other).isVisible() && await pay(other).isEnabled());
    } else {
      await payer.reload();
      await wait(500);
      const reload = await words(payer);
      await payer.goBack({ waitUntil: "domcontentloaded" });
      await wait(500);
      const back = await words(payer);
      const outcomes = [];
      for (const tab of [payer, await payer.context().newPage()]) {
        if (tab !== payer) {
          await shop.connect(tab, BUYER);
          await prepare(tab, "email", now.purchases, "new buyer", false);
        }
        if (tab === payer) await tab.evaluate(() => {
          const store = (globalThis as any).sessionStorage;
          for (const key of Object.keys(store)) if (key.startsWith("lg:")) store.removeItem(key);
        });
        await tab.goto(shop.address);
        await until(3000, async () => (await words(tab)).includes(EMAIL));
        if (await tab.locator("input:visible").count()) {
          await tab.locator("input:visible").first().fill("second@example.com");
          await next(tab).click();
        }
        const ready = await until(5000, async () => await pay(tab).isVisible() && await pay(tab).isEnabled());
        outcomes.push({ ready, text: await words(tab) });
      }
      const last = payer.context().pages().at(-1)!;
      if (outcomes[1]?.ready) {
        await pay(last).click();
        await until(5000, async () => shop.side.charges.length === 2);
      }
      check("Reload, Back, visit with another email in same and new tabs",
        { reload, back, outcomes, charges: shop.side.charges.length }, "paid history and a second buyer able to pay once",
        [reload, back].every(s => s.includes(THANKS) || s.includes(SUCCESS)) &&
        outcomes.every(o => o.ready) && shop.side.charges.length === 2);
    }
  } finally { await closeRun(); }
}

describe("piece 2", () => {
  for (const width of [390, 1280]) {
    const takeover = once(() => visit(width, "declined"));
    it("T438.3-18 S0:OLD-ERROR-BESIDE-PAID " + width, async () => {
      const seen = (await takeover())!;
      check("Decline here, pay next door", seen, "one success with Last payment error cleared",
        !seen.error && !REFUSED.test(seen.said) && seen.said.split(SUCCESS).length === 2 && !seen.wrong.length);
    }, 60000);
    it("T438.3-24 S0:PAID-WORDS-SMALL " + width, async () => {
      const { line, title } = (await takeover())!;
      check("Pay next door", line, "visible paid title " + title.join("/"),
        line.readable && line.size >= title[0]! && line.weight >= title[1]!);
    }, 60000);
    for (const [name, kind] of [["T438.3-21 S0:PAID-TAB-RELOAD-FRESH", "fresh"],
      ["T438.3-22 S0:SECOND-BUYER-SAME-BROWSER", "another"]] as const) {
      it(name + " " + width, async () => { await visit(width, kind); }, 60000);
    }
  }
});
