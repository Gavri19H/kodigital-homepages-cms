// T48.1: the page names, for the renewal after a free trial, the price the card company will charge then. Written from
// tasks/T48-tester.md alone, before any product code was read. 390 wide, a private window per case, only stand-ins.
// Readings: "whenever available" = every moment, noted in the page after each change and before each picture, at which Pay can
// be pressed. Row 5, "retry": the page's own 'Try again' where it stands, else a reload; Pay
// with the line missing counts there as a wrong price, since the operator asked for the line. Row 7 names "App account" once, and
// both Plan source and Buyer identity have it: 7a sets it for Plan source, 7b for both. Row 8's texts were recorded on
// bd06efc68 by this file's own printed line, not typed.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { hasBrowser } from "./helpers/t07-checkout";
import { closeBrowser, openShop, REF, THANKS, TRIAL_DAYS, type Moment, type Order, type Shop } from "./helpers/dyn-t48-shop";

const REAL = { T: "$29.99", E: "$34.99" } as Record<string, string>;
const lineOf = (picked: string) => `Renews at ${REAL[picked]} every 4 weeks`;
/** Recorded on bd06efc68: the checkout with T typed 29.99 once Pay is available, and the screen after the press. */
const RECORDED: { checkout: string[]; after: string[] } = {
  checkout: ["Pick what suits you.", "Morning plan", "$0.00", "Renews at $29.99 every 4 weeks", "Test card", "Your total is now $0.00. Confirm this amount to pay.", "Pay $0.00"],
  after: ["Your plan is on its way.", "Continue"],
};

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);
const open = async (order: Order) => shop = await openShop(order);
const tell = (row: string, what: unknown) => console.log(`T48 | T48.1 ${row} | ${JSON.stringify(what)}`);
/** The moments at which a buyer could press Pay under another renewal price than the real one. */
const wrong = (moments: Moment[], alone?: string) => [...new Set(moments.filter(one => one.payable && one.line !== lineOf(alone ?? one.picked)).map(one => `${alone ?? one.picked}: ${one.line || "no line"}`))];

describe.skipIf(!hasBrowser)("T48.1 the regular price after a free trial", () => {
  it("row 1: T, then E, then T: Pay available each time, the line names $29.99, $34.99, $29.99 every 4 weeks", async () => {
    const s = await open({ plans: ["T", "E"] }), said: string[] = [];
    said.push((await s.payable(0, "T")).line);
    for (const letter of ["E", "T"] as const) said.push((await s.payable(await s.pick(letter), letter)).line);
    tell("row 1", { said, wrong: wrong(s.moments), text: s.moments.at(-1)!.text });
    expect.soft(said).toEqual([lineOf("T"), lineOf("E"), lineOf("T")]);
    expect(wrong(s.moments)).toEqual([]);
  }, 120_000);

  it("row 2: T, one press on Pay: the free trial starts and $29.99 is recorded for the renewal, as the line says", async () => {
    const s = await open({ plans: ["T"] }), { line } = await s.payable();
    const after = await s.press();
    tell("row 2", { line, later: s.side.later(), days: s.side.trialDays(), charges: s.side.charges, unknown: s.side.unknown });
    expect(after.text).toContain(THANKS);
    expect(s.side.trialDays()).toContain(TRIAL_DAYS);
    expect(s.side.charges).toEqual([]);
    expect(s.side.later()).toEqual({ cents: 2999, currency: "usd", weeks: 4 });
    expect(line).toBe(lineOf("T"));
  }, 120_000);

  it("row 3: F without the line: Pay available, $29.99 crossed out, nowhere $24.99", async () => {
    const s = await open({ plans: ["F"], line: false }), now = await s.payable();
    tell("row 3", { crossed: now.crossed, text: now.text, before: s.moments.some(one => !one.payable && /24\.99/.test(one.text.join(" "))) && "24.99 stood there while Pay was unavailable" });
    expect(now.payable).toBe(true);
    expect(now.crossed.join(" ")).toContain("$29.99");
    expect(s.moments.filter(one => one.payable && /24[.,]99/.test(one.text.join(" "))).map(one => one.text.join(" | "))).toEqual([]);
  }, 120_000);

  it("row 3 and the line: F with the crossed price and the line together: both say $29.99, nowhere $24.99", async () => {
    const s = await open({ plans: ["F"] }), now = await s.payable();
    tell("row 3 with the line", { crossed: now.crossed, line: now.line, text: now.text });
    expect.soft(now.crossed.join(" ")).toContain("$29.99");
    expect.soft(now.line).toBe(lineOf("T"));
    expect.soft(wrong(s.moments, "T")).toEqual([]);
    expect(s.moments.filter(one => one.payable && /24[.,]99/.test(one.text.join(" "))).map(one => one.text.join(" | "))).toEqual([]);
  }, 120_000);

  it("row 4: Plans and line in one Checkout, Payment in another: as row 1 for T", async () => {
    const s = await open({ plans: ["T"], apart: true }), now = await s.payable();
    tell("row 4", { line: now.line, text: now.text });
    expect(now.line).toBe(lineOf("T"));
    expect(wrong(s.moments, "T")).toEqual([]);
  }, 120_000);

  it.each([["500", "fails"], ["silence", "silent"]] as const)("row 5: the price read ends in %s: no Pay under a wrong price; read again after a retry: Pay with the $29.99 line", async (name, mood) => {
    const s = await open({ plans: ["T"], before: side => { side.prices = mood; } });
    await s.until(one => one.retry || one.payable, 0, 60_000);
    await s.page.waitForTimeout(3000);
    const during = [...s.moments], now = during.at(-1)!;
    tell(`row 5, ${name}`, { payable: now.payable, retry: now.retry, line: now.line, text: now.text });
    // Everything is judged before the first complaint, so the second half is seen on every version.
    expect.soft(wrong(during, "T"), "Pay available under a wrong price").toEqual([]);
    s.side.wake();
    const from = s.moments.length;
    if (now.retry) await s.page.getByRole("button", { name: /^(try again|retry)$/i }).filter({ visible: true }).first().click();
    else { await s.page.reload(); await s.enter(); }
    const again = await s.payable(from);
    tell(`row 5, ${name}, read again`, { by: now.retry ? "Try again" : "a reload", line: again.line });
    expect(again.line).toBe(lineOf("T"));
    expect(wrong(s.moments.slice(from), "T")).toEqual([]);
  }, 180_000);

  it.each([["500", "fails"], ["silence", "silent"]] as const)("row 6: T without the line, price unreadable (%s): Pay starts the trial and that price is never asked for", async (name, mood) => {
    const s = await open({ plans: ["T"], line: false, before: side => { side.prices = mood; } });
    await s.payable();
    await s.press();
    tell(`row 6, ${name}`, { reads: s.side.readsOfT(), days: s.side.trialDays(), later: s.side.later() });
    expect(s.side.trialDays()).toContain(TRIAL_DAYS);
    expect(s.side.later()).toMatchObject({ cents: 2999 });
    expect(s.side.charges).toEqual([]);
    expect(s.side.readsOfT(), "reads of " + REF).toEqual([]);
  }, 120_000);

  it.each([["a", "plans"], ["b", "plans and identity"]] as const)("row 7%s: App account for the %s, the app's list says 29.99: as row 1 for T", async (name, app) => {
    const s = await open({ plans: ["T"], app }), now = await s.payable();
    tell("row 7" + name, { line: now.line, text: now.text, app: [...new Set(s.side.sent.filter(one => /^\w+ app/.test(one.line)).map(one => one.line))] });
    expect(now.line).toBe(lineOf("T"));
    expect(wrong(s.moments, "T")).toEqual([]);
  }, 120_000);

  it("row 8: T typed 29.99: one press starts the trial, every visible text as recorded before the change", async () => {
    const s = await open({ plans: ["T"], typedT: 2999 }), checkout = (await s.payable()).text;
    const after = (await s.press()).text;
    tell("row 8", { checkout, after });
    expect(s.side.trialDays()).toContain(TRIAL_DAYS);
    expect(s.side.later()).toEqual({ cents: 2999, currency: "usd", weeks: 4 });
    expect({ checkout, after }).toEqual(RECORDED);
  }, 120_000);
});
