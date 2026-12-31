// Batch T12: a buyer who paid at the bank (the bank's check of a card, or PayPal) and comes back gets the purchase.
// Judged only by what the buyer sees and by what the stand-in card company was asked for; see helpers/t12-bank.ts.
import { exactWait } from "./helpers/page-ready";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { closeBank, LATER, openShop, PAID, THANKS, type Setup, type Shop, type Way, type Who } from "./helpers/t12-bank";

const NOTHING = /nothing (was|has been|is|got) charged|(not|n.t)( been| yet)? charged|no (money|payment|charge) (was|has been) (taken|made)/i;
const UNSURE = /could ?n.t|could not|can.t|cannot|unable|not confirmed|still (checking|confirming)/i;
const REFUSED = /declin|refus|reject|(didn.t|did not) (approve|go through|confirm)|not (approved|authori[sz]ed|go through)|failed|couldn.t (verify|authenticate|approve)|unable to (verify|authenticate)|(verification|authentication|approval)/i;
const RETRY = /^(try again|retry|check again|try once more|confirm again)/i;
const PAY = /^(?!paypal).*\b(pay|buy|subscribe)\b/i;
const dollars = (cents: number) => "$" + (cents / 100).toFixed(2);

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBank, 30_000);

const text = () => shop!.page.locator("body").innerText();
const button = (name: RegExp) => shop!.page.getByRole("button", { name }).filter({ visible: true }).first();
const amounts = (from: string) => from.match(/\$\s?\d[\d,]*(\.\d+)?/g)?.map(one => one.replace(/\s/g, "")) ?? [];
const thanked = () => shop!.page.getByText(THANKS).isVisible().catch(() => false);

/** Opens the shop, waits until it can be paid, pays, and stands on the bank's page. */
async function toTheBank(setup: Setup) {
  shop = await openShop(setup);
  await expect(button(PAY)).toBeReady();
  await press();
  return shop;
}
async function press() {
  if (await button(/^paypal$/i).isVisible().catch(() => false)) await button(/^paypal$/i).click();
  else await button(PAY).click();
  await shop!.page.waitForURL(/bank\.example\.com/, { timeout: 15_000 });
}
expect.extend({
  async toBeReady(what: ReturnType<typeof button>) {
    const until = Date.now() + 15_000;
    while (Date.now() < until) {
      if (await what.isEnabled({ timeout: 200 }).catch(() => false)) return { pass: true, message: () => "ready" };
      await shop!.page.waitForTimeout(100);
    }
    return { pass: false, message: () => "no button to press; the page says: " + shop!.shown.at(-1)?.replace(/\s+/g, " ") + " | " + shop!.side.unknown.join(", ") };
  },
});
declare module "vitest" { interface Matchers<T = any> { toBeReady(): Promise<T> } } // eslint-disable-line @typescript-eslint/no-explicit-any

/** The bank's page: the buyer answers, and stands on the shop's page again. Gives the number of texts seen before. */
async function answer(yes: boolean) {
  const before = shop!.shown.length;
  await shop!.page.locator(yes ? "[data-yes]" : "[data-no]").click();
  await shop!.page.waitForURL(/shop\.t12\.test/, { timeout: 10_000, waitUntil: "commit" });
  return before;
}

/** Waits until one of these is there: the end of the purchase, a retry, or a button to pay. */
async function settle(ms: number, wanted: ("thanks" | "retry" | "pay")[]) {
  const from = Date.now();
  while (Date.now() - from < ms) {
    if (wanted.includes("thanks") && await thanked()) return { what: "thanks", ms: Date.now() - from };
    if (wanted.includes("retry") && await button(RETRY).isEnabled({ timeout: 50 }).catch(() => false)) return { what: "retry", ms: Date.now() - from };
    if (wanted.includes("pay") && await button(PAY).isEnabled({ timeout: 50 }).catch(() => false)) return { what: "pay", ms: Date.now() - from };
    await shop!.page.waitForTimeout(50);
  }
  return { what: "nothing", ms };
}

/** A buyer who believes the page: pays wherever Pay is offered and says yes whenever the bank asks, until they are through. */
async function payOn(ms: number) {
  const until = Date.now() + ms;
  while (Date.now() < until && !await thanked()) {
    if (shop!.page.url().startsWith("https://bank.example.com")) await answer(true);
    else if (await button(PAY).isEnabled({ timeout: 50 }).catch(() => false)) await press();
    else await shop!.page.waitForTimeout(50);
  }
}

/** What came: read once, printed on one line, then judged. */
async function came(row: number, setup: Setup, from: number, more: Record<string, unknown> = {}) {
  const { side, shown } = shop!;
  const since = shown.slice(from);
  const seen = {
    purchases: side.purchases.length,
    charges: side.charges.map(one => `${one.cents} ${one.currency}`),
    end: await thanked() ? "thanks" : "no thanks",
    receipt: receipt(from),
    nothingCharged: since.some(one => NOTHING.test(one)),
    ...more,
  };
  console.error(`T12 row ${row} | ${setup.way}, ${setup.who} | ${JSON.stringify(seen)} | last seen: ${(await text()).replace(/\s+/g, " ").slice(0, 220)}`);
  if (process.env.T12_LOG) console.error(JSON.stringify({ calls: side.calls.slice(-60), unknown: side.unknown, replies: shop!.replies.slice(-8), since }, null, 1));
  return seen;
}
/** The receipt: the amount the shop's own answer to the finished purchase names, and every amount on the last screen. */
function receipt(from: number): string[] {
  const told = shop!.replies.flatMap(({ path, status, sent, body }) => /finali[sz]e/.test(path) && status === 200
    && JSON.parse(sent).verify_return !== true ? [/"amountCents":(\d+)/.exec(body)?.[1]] : []);
  const read = shop!.shown.slice(from).filter(one => one.includes(THANKS)).flatMap(amounts);
  return [...new Set([...told.map(cents => cents ? dollars(Number(cents)) : "no amount"), ...read])];
}

const ways: Way[] = ["bank check", "PayPal"], whos: Who[] = ["signed in", "email only"];
const each = ways.flatMap(way => whos.map(who => ({ way, who })));
const both: { way: Way; who: Who }[] = [{ way: "bank check", who: "signed in" }, { way: "PayPal", who: "email only" }];
const plain = (one: { way: Way; who: Who }): Setup => ({ ...one, prices: "card company" });
const bought = (seen: Awaited<ReturnType<typeof came>>) => {
  expect(seen.charges).toEqual([`${PAID} usd`]);
  expect(seen.purchases).toBe(1);
  expect(seen.nothingCharged).toBe(false);
  expect(seen.end).toBe("thanks");
  expect(seen.receipt).toEqual([dollars(PAID)]);
};

describe.skipIf(!hasBrowser && !process.env.T12_BROWSER)("T12.1 back from the bank", () => {
  it.each(each)("row 1: the price can't be read any more ($way, $who)", async one => {
    const { side } = await toTheBank(plain(one));
    side.prices = "fails";
    await shop!.later(61_000);
    const from = await answer(true);
    const end = await settle(15_000, ["thanks", "retry"]);
    bought(await came(1, plain(one), from, end));
  }, 60_000);

  it.each(each)("row 2: the price request never answers ($way, $who)", async one => {
    const { side } = await toTheBank(plain(one));
    side.prices = "silent";
    await shop!.later(61_000);
    const from = await answer(true);
    const end = await settle(12_000, ["thanks"]);
    const seen = await came(2, plain(one), from, end);
    bought(seen);
    expect(end.ms).toBeLessThanOrEqual(10_000);
  }, 60_000);

  it.each(each)("row 3: one week that goes on as four, the app's list can't be read for a while ($way, $who)", async one => {
    const setup: Setup = { ...one, prices: "app", renews: true };
    const { side, page } = await toTheBank(setup);
    await shop!.later(75_000);
    side.prices = "fails";
    const from = await answer(true);
    const first = await settle(15_000, ["thanks", "retry"]);
    const said = await text();
    if (first.what === "retry") {
      // Still down: pressing now must do no harm. Then the list is back.
      await button(RETRY).click();
      await page.waitForTimeout(1500);
      side.prices = "ok";
      if (!await thanked()) { await expect(button(RETRY)).toBeReady(); await button(RETRY).click(); }
      await settle(15_000, ["thanks"]);
    }
    const seen = await came(3, setup, from, { first: first.what, sentence: UNSURE.test(said) });
    if (first.what !== "thanks") expect({ first: first.what, sentence: UNSURE.test(said) }).toEqual({ first: "retry", sentence: true });
    bought(seen);
  }, 90_000);

  it.each(each)("row 4: the price is 29.99 by now ($way, $who)", async one => {
    const { side } = await toTheBank(plain(one));
    side.plans[0]!.price.regular = LATER;
    await shop!.later(61_000);
    const from = await answer(true);
    const end = await settle(15_000, ["thanks", "retry"]);
    bought(await came(4, plain(one), from, end));
  }, 60_000);

  it.each(both.flatMap(one => (["never arrives", "answer lost"] as const).map(kind => ({ ...one, kind }))))(
    "row 5: the request that finishes it fails once, retry pressed twice ($way, $who, $kind)", async ({ kind, ...one }) => {
      const { side } = await toTheBank(plain(one));
      side.trip = { path: /finish|finali[sz]e|complete|confirm/i, kind };
      const from = await answer(true);
      const first = await settle(15_000, ["thanks", "retry"]);
      if (first.what === "retry") {
        // Two presses as a hurried finger makes them, the second on whatever stands there by then.
        const at = (await button(RETRY).boundingBox())!;
        const x = at.x + at.width / 2, y = at.y + at.height / 2;
        await shop!.page.mouse.click(x, y);
        await exactWait(shop!.page, 150);
        await shop!.page.mouse.click(x, y);
        await payOn(15_000);
      }
      await shop!.page.waitForTimeout(500);
      const seen = await came(5, plain(one), from, { first: first.what, failed: side.tripped, made: side.made.length });
      expect(side.tripped).not.toBe("");
      expect(first.what).toBe("retry"); // Otherwise nobody pressed it, and the case proves nothing.
      bought(seen);
      expect(side.made.length).toBe(1);
    }, 60_000);

  it.each(both)("row 6: as row 1, then the page is reloaded ($way, $who)", async one => {
    const { side, page } = await toTheBank(plain(one));
    side.prices = "fails";
    await shop!.later(61_000);
    const from = await answer(true);
    const first = await settle(15_000, ["thanks", "retry"]);
    await page.reload();
    const again = await settle(10_000, ["thanks", "retry", "pay"]);
    await page.waitForTimeout(500);
    const seen = await came(6, plain(one), from, { first: first.what, again: again.what, made: side.made.length });
    expect(first.what).toBe("thanks");
    expect(seen.receipt).toEqual([dollars(PAID)]);
    expect(seen.charges).toEqual([`${PAID} usd`]);
    expect(seen.purchases).toBe(1);
    expect(seen.nothingCharged).toBe(false);
  }, 60_000);

  it.each(both)("row 7: the bank says no, the price is 29.99 by now ($way, $who)", async one => {
    const { side, page } = await toTheBank(plain(one));
    side.plans[0]!.price.regular = LATER;
    await shop!.later(61_000);
    const from = await answer(false);
    const first = await settle(15_000, ["retry", "thanks"]);
    const said = await text();
    if (first.what === "retry") await button(RETRY).click();
    await page.waitForTimeout(300);
    const pay = await settle(15_000, ["pay"]);
    const label = pay.what === "pay" ? await button(PAY).innerText() : "";
    const before = side.charges.length;
    const seen = await came(7, plain(one), from, { first: first.what, said: said.replace(/\s+/g, " ").slice(0, 300), label });
    expect(before).toBe(0);
    expect(seen.end).toBe("no thanks");
    expect(first.what).toBe("retry");
    expect(said).toMatch(REFUSED);
    expect(amounts(label)).toEqual([dollars(LATER)]);
    // And the press charges what the button said.
    await press();
    await answer(true);
    await settle(15_000, ["thanks"]);
    await came(7, plain(one), from, { afterwards: "pressed Pay again, the bank says yes" });
    expect(side.charges.map(charge => charge.cents)).toEqual([LATER]);
  }, 90_000);

  it.each(both)("row 8: the browser's Back on the bank's page, then what the page offers ($way, $who)", async one => {
    const { side, page } = await toTheBank(plain(one));
    const from = shop!.shown.length;
    await page.goBack({ waitUntil: "commit" });
    const offered: string[] = [];
    let label = "", at = "nothing";
    // The buyer presses what is offered until they stand at the bank again or are through; three presses at most.
    for (let presses = 0; presses < 3; presses++) {
      const next = await settle(15_000, ["thanks", "pay", "retry"]);
      offered.push(next.what);
      if (next.what === "nothing" || next.what === "thanks") break;
      if (next.what === "retry") { await button(RETRY).click(); await page.waitForTimeout(500); continue; }
      label = await button(PAY).innerText();
      await press();
      at = "the bank again";
      await answer(true);
      await settle(15_000, ["thanks"]);
      break;
    }
    const seen = await came(8, plain(one), from, { offered, label, at });
    expect(offered[0]).not.toBe("nothing");
    expect(seen.charges.length).toBeLessThanOrEqual(1);
    expect(seen.purchases).toBe(seen.charges.length);
    if (at !== "nothing") {
      expect(seen.charges).toEqual([`${PAID} usd`]);
      expect(amounts(label)).toEqual([dollars(side.charges[0]!.cents)]);
      expect(seen.end).toBe("thanks");
      expect(seen.nothingCharged).toBe(false);
    }
  }, 90_000);

  it.each(both)("row 9: plan paid, Add on a monthly extra whose price can't be read ($way, $who)", async one => {
    const setup: Setup = { ...plain(one), extra: 999 };
    const { side, page } = await toTheBank(setup);
    const from = await answer(true);
    await expect(button(/^(add|yes)/i)).toBeReady();
    const planPaid = side.charges.length;
    side.prices = "fails";
    await shop!.later(61_000);
    await button(/^(add|yes)/i).click();
    await page.waitForTimeout(4000);
    const seen = await came(9, setup, from, { planPaid });
    expect(planPaid).toBe(1);
    expect(seen.charges).toEqual([`${PAID} usd`]);
    expect(seen.purchases).toBe(1);
    expect(seen.nothingCharged).toBe(false);
  }, 60_000);
});
