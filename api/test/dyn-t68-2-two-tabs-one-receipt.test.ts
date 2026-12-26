// Batch T68, table T68.2: two tabs get the same receipt. Written from the page alone (tasks/T68-tester.md); the set-up is
// helpers/dyn-t68-till.ts. One payment in one tab; while the card company's answer after charging is held, the same link is
// opened in the other tab, which asks for the receipt; both receipt replies are held outside the worker and let go as the
// row says. Judged by four lists, each counted by itself; the purchase events are those of both tabs together.
// Reading: a version in which only one tab ever asks for the receipt can't have two replies held; then the one that came is
// delivered, the line in the log says so, and the outcome is judged all the same.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { closeBrowser, count, EMAIL, FINALIZE, Gate, lists, next, openTill, pay, proven, setUp, toCheckout, until, wait, words, wrongMoney, type Name, type Till } from "./helpers/dyn-t68-till";

let till: Till | undefined, runs = 0;
afterEach(async () => { const last = till; till = undefined; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

interface Held { now: Till; paying: Gate; second: Gate; note: string }
const receipts = (now: Till, tab: Name) => now.asked.filter(one => one.tab === tab && one.path === FINALIZE && one.status === 200);
/** What a receipt says about the sale: every field that names the sale, the payment or the subscription. */
function names(reply: unknown, out: Record<string, string> = {}) {
  if (reply && typeof reply === "object") for (const [key, value] of Object.entries(reply)) {
    if (typeof value === "string" && /order|sale|subscription|transaction|event_?id|payment|receipt/i.test(key) && /\d/.test(value)) out[key] = value; else names(value, out);
  }
  return out;
}

/** Paid in one tab, the link opened in the other, both receipts made by the server and both replies held back. */
async function bothHeld(payer: Name): Promise<Held> {
  const now = till = await openTill({ identity: "email", payer }), email = `buyer${++runs}@example.com`;
  const charged = now.hold.charged = new Gate(), paying = new Gate(), second = new Gate(), tab = now.tabs[now.other];
  now.hold.receipts = { [payer]: paying, [now.other]: second };
  await toCheckout(now, payer, email);
  await pay(now.tabs[payer]).click();
  if (!await until(10_000, () => charged.came) || now.side.charges.length !== 1) throw await setUp(now, "the card company's answer isn't held after charging");
  await tab.bringToFront();
  await tab.goto(now.address);
  await proven(now);
  // It asks by itself, or once the buyer has come to the Checkout again.
  let how = "at once";
  if (!await until(4000, () => second.came)) {
    how = "at the Checkout";
    if ((await words(tab)).includes(EMAIL)) {
      await tab.locator("input:visible").first().fill(email);
      await next(tab).click();
    }
    if (!await until(6000, () => second.came)) how = "NOT while the payment is open";
  }
  charged.release();
  const two = await until(6000, () => paying.came && second.came);
  if (!paying.came && !second.came) throw await setUp(now, "no tab asked for a receipt");
  const [a, b] = [payer, now.other].map(name => names(receipts(now, name)[0]?.reply));
  if (two) {
    const same = Object.keys(a!).filter(key => key in b!);
    if (!same.length || same.some(key => a![key] !== b![key])) throw await setUp(now, `the two receipts don't name one sale: ${JSON.stringify([a, b])}`);
  }
  if (count(now).purchases) throw await setUp(now, "a purchase was told before a receipt was delivered");
  const cookies = receipts(now, now.other)[0]?.cookies.join(" ");
  return { now, paying, second, note: `${two ? "BOTH receipts held" : `ONLY ${paying.came ? "the paying tab's" : "the second tab's"} receipt held`}; tab two asked ${how}; its cookies: ${cookies}; the sale: ${JSON.stringify(a)}` };
}
async function finish(row: string, { now, note }: Held, more: string[] = []) {
  await now.quiet(2500);
  await wait(500);
  const wrong = [...more, ...wrongMoney(now)], said = [];
  for (const name of [now.payer, now.other]) said.push(`${name === now.payer ? "PAYING" : "OTHER"} ${name}: "${(await words(now.tabs[name]).catch(() => "?")).slice(0, 170)}"`);
  console.error(`T68.2 row ${row} | ${now.payer} pays | ${wrong.length ? "WRONG: " + wrong.join("; ") : "RIGHT"} | ${note} | ${said.join(" ")} | ${lists(now)}`);
  expect(wrong).toEqual([]);
}
const told = (now: Till) => until(8000, () => now.sales.length > 0);

describe.runIf(hasBrowser)("T68.2 two tabs get the same receipt", () => {
  describe.each(["tab one", "tab two"] as const)("%s pays", payer => {
    it.each(["the paying tab", "the other tab"] as const)("row 1: %s gets its receipt first, the other after the purchase: ONE", async first => {
      const held = await bothHeld(payer), { now, paying, second } = held;
      const order = first === "the paying tab" ? [paying, second] : [second, paying];
      // Where one never came, the one that did is let go; nothing is held any more after that.
      (order[0]!.came ? order[0]! : order[1]!).release();
      const appeared = await told(now);
      for (const gate of order) gate.release();
      await finish("1, " + first + " first", held, appeared ? [] : ["no purchase after the first receipt"]);
    }, 90_000);

    it("row 2: both receipt replies let go together: ONE", async () => {
      const held = await bothHeld(payer);
      held.paying.release(); held.second.release();
      await told(held.now);
      await finish("2", held);
    }, 90_000);

    it("row 3: the paying tab's reply is cut, the other tab tells the purchase, the paying tab is reloaded: ONE", async () => {
      const held = await bothHeld(payer), { now, paying, second } = held, tab = now.tabs[payer];
      now.cut.add(payer);
      paying.release();
      if (paying.came && !await until(5000, () => now.cuts.length === 1)) throw await setUp(now, "the paying tab's reply was never cut");
      await wait(500);
      const early = now.sales.length;
      second.release();
      const appeared = await told(now);
      if (!await until(5000, () => now.cuts.length === 1)) held.note += "; the paying tab's reply was NOT cut";
      const asked = now.asked.length;
      await tab.bringToFront();
      await tab.reload();
      await until(4000, () => now.asked.length > asked);
      await now.quiet(2500);
      held.note += `; told before the other's reply: ${early}; asked after the reload: ${now.asked.slice(asked).map(one => one.tab + one.path.slice(11)).join(", ") || "nothing"}`;
      await finish("3", held, appeared ? [] : ["no purchase after the other tab's receipt"]);
    }, 90_000);
  });
});
