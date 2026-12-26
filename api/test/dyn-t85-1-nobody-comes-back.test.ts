// T85.1: a buyer pays at the bank and closes the page; the registered minute job finishes the purchase, once. The expected
// values come from the batch's page. The four counts (charges, schedules, stored receipts, server Purchases) stand in every failure.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, type Club, done, hasBrowser, openClub, SECONDS_OWN, SHOPS, told, TRACES, type Window } from "./helpers/dyn-t85-club";

let club: Club;
afterEach(async () => { const last = club as Club | undefined; club = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

/** Pays (or not) at the bank and closes the window there. */
async function payAndClose(options: { twice?: boolean; yes?: boolean; second?: boolean } = {}) {
  club = await openClub({ second: options.second });
  const buyer = await club.toBank(options);
  await club.quiet();
  const before = buyer.asked.length, address = club.decide(buyer.payment, options.yes ?? true);
  await buyer.context.close();
  const late = buyer.asked.slice(before).map(one => one.path);
  expect([...late, ...club.counts().purchases, ...club.counts().schedules], "SET-UP: the closed page finished something itself").toEqual([]);
  return address;
}
/** The buyer comes back in a new window, stays until all is quiet, and leaves. */
async function comesBack(address: string, thanks = true) {
  const again = await club.open();
  await again.page.goto(address);
  if (thanks) await again.page.getByText("Thanks screen", { exact: true }).first().waitFor();
  else await again.page.waitForTimeout(3000);
  await club.quiet(); await again.context.close();
}
/** Refused at the bank, the buyer comes back in the same tab, takes Four instead and presses Pay again: the first attempt is over. */
async function otherPlan(buyer: Window & { payment: string }) {
  const { page } = buyer;
  await page.goto(club.decide(buyer.payment, false));
  await page.getByText("Four", { exact: true }).filter({ visible: true }).first().tap();
  await page.waitForTimeout(500);
  await page.locator(".lg-dyn-pay-submit:visible:enabled").tap();
  await page.waitForURL(/bank\.example\.com/).catch(() => { throw new Error(`SET-UP: no second way to the bank; it says "${buyer.seen.at(-1)?.text.slice(0, 300)}" | ${club.trace()}`); });
  await club.quiet();
  // Where this path doesn't cancel the first attempt itself, that is done by hand: at the card company and in the store.
  const [first] = club.side.cardCompany.subs;
  if (club.attempts()[0]!.state !== "canceled") club.side.cardCompany.request("DELETE", "/subscriptions/" + first!.id, {});
  club.db.prepare("UPDATE leadgen_dyn_pay_attempts SET status = 'canceled' WHERE rowid = (SELECT min(rowid) FROM leadgen_dyn_pay_attempts)").run();
  expect(club.attempts().map(one => one.state), "SET-UP: two attempts, the first one cancelled").toEqual(["canceled", "requires_payment"]);
}
const MONTH = ["699 usd day 0", "2499 usd day 7", "2499 usd day 35"];

describe.skipIf(!hasBrowser)("T85.1 nobody comes back", () => {
  it("set-up: when the buyer does come back, the same purchase is finished and each count reads one, through day 35", async () => {
    await comesBack(await payAndClose());
    expect(done(club)).toEqual([]);
    await club.runTo(35 * 24 + 1, { each: 5, step: 61 });
    expect(done(club, MONTH)).toEqual([]);
  }, 180_000);

  it("row 1: two jobs at the same moment finish one purchase once", async () => {
    await payAndClose();
    await club.runTo(144, { together: 2 });
    expect(done(club)).toEqual([]);
  }, 240_000);

  it.each([49, 70, 143])("row 2: the first job comes %i hours after the payment", async hours => {
    await payAndClose();
    club.forward(hours * 3_600_000);
    await club.job();
    await club.runTo(144);
    expect(done(club)).toEqual([]);
  }, 240_000);

  it.each([49, 70, 143])("row 3: first job after %i hours, then through day 35: 6.99, and 24.99 on days 7 and 35", async hours => {
    await payAndClose();
    club.forward(hours * 3_600_000);
    await club.job();
    await club.runTo(144);
    await club.runTo(35 * 24 + 1, { each: 0, step: 61 });
    expect(club.counts().charges, told(club).join("\n")).toEqual(MONTH);
  }, 300_000);

  it("row 4: the card company's reply to the schedule's creation breaks off; the retry goes on with the same schedule", async () => {
    await payAndClose();
    club.side.cutCreation = true;
    await club.runTo(144);
    expect([...(club.side.cuts === 1 ? [] : ["the reply was never cut: no schedule was asked for"]), ...done(club)]).toEqual([]);
  }, 240_000);

  it("row 5: the bank refuses: no charge, schedule, successful receipt or Purchase", async () => {
    await payAndClose({ yes: false });
    await club.runTo(144);
    expect(club.counts(), told(club).join("\n")).toEqual({ charges: [], schedules: [], receipts: [], purchases: [] });
  }, 240_000);

  // Row 7 (S0's): what the server keeps about the buyer from the press on Pay is gone once every connection has the purchase, and in any
  // case 7 days after the press. `kept` says what stood there right after the press: with nothing kept the case shows only the end.
  const DAYS_7 = 7 * 24;
  const pressed = () => {
    club.db.prepare("UPDATE leadgen_dyn_pay_attempts SET buyer_key = buyer_key || ?").run(encodeURIComponent(JSON.stringify(Object.values(TRACES))));
    expect(club.attempts()[0]!.traces, "SET-UP: the search finds planted values").toEqual(Object.keys(TRACES));
    club.db.prepare("UPDATE leadgen_dyn_pay_attempts SET buyer_key = substr(buyer_key, 1, length(buyer_key) - ?)").run(encodeURIComponent(JSON.stringify(Object.values(TRACES))).length);
    return "kept after the press: " + JSON.stringify(club.attempts());
  };
  const gone = (when: string, kept: string) => {
    expect(club.attempts().flatMap(one => one.traces), `${when} | ${kept} | ${told(club).join(" | ")}`).toEqual([]);
    expect(club.repeats(), "replies to the browser").toEqual([]);
  };

  it.each([["one connection", false], ["one connection and one that needs the browser: at the latest after 7 days", true]] as const)("row 7: nothing about the buyer is left once the purchase is reported, %s", async (_, second) => {
    await payAndClose({ second });
    const kept = pressed();
    for (let hour = 1; !second && hour <= 144 && done(club).length; hour++) await club.runTo(hour, { each: 60 });
    if (second) await club.runTo(DAYS_7);
    // Day 7 brings the first renewal.
    expect(done(club, second ? MONTH.slice(0, 2) : undefined), kept).toEqual([]);
    gone(second ? "7 days after the press" : "after the report", kept);
  }, 240_000);

  it.each(["the bank refused", "the buyer never answered the bank", "the attempt was cancelled for another plan"])("row 7: nothing about the buyer is left 7 days after the press: %s", async how => {
    if (how === "the bank refused") await payAndClose({ yes: false });
    else { club = await openClub(); const buyer = await club.toBank(); await club.quiet(); if (how !== "the buyer never answered the bank") await otherPlan(buyer); await buyer.context.close(); }
    const kept = pressed();
    await club.runTo(DAYS_7);
    gone("7 days after the press", kept);
    expect(club.counts().purchases).toEqual([]);
  }, 240_000);

  it("row 6: Pay is tapped twice before the bank opens: one charge, finished once", async () => {
    await payAndClose({ twice: true });
    await club.runTo(144);
    expect(done(club)).toEqual([]);
  }, 240_000);
});

// Asked for by the batch's manager, not in the page's table. "set-up" = the same scene with the buyer's own return in the job's
// place: it shows, also before there is a job, that the scene and its counters work.
describe.skipIf(!hasBrowser)("T85.1 outside the table", () => {
  it("second connection, set-up: a buyer who returns at once gives each connection one server Purchase", async () => {
    await comesBack(await payAndClose({ second: true }));
    await club.runTo(48, { each: 30, step: 61 });
    expect(done(club, undefined, [SHOPS, SECONDS_OWN])).toEqual([]);
  }, 180_000);

  it("second connection that needs the browser: nobody returns, Shop gets one; the buyer returns on day 1, the second gets its one, Shop no other", async () => {
    const address = await payAndClose({ second: true });
    // The 23rd hour: still day 1, and the proofs of the visit last 24 hours.
    await club.runTo(23);
    expect(done(club), "before the return").toEqual([]);
    await comesBack(address);
    await club.runTo(144, { each: 30, step: 61 });
    expect(done(club, undefined, [SHOPS, SECONDS_OWN]), "after the return").toEqual([]);
  }, 240_000);

  it("an ordinary buyer whose page stays open and reports at once: one server Purchase, also after the job's later runs", async () => {
    club = await openClub();
    const buyer = await club.toBank();
    await buyer.page.goto(club.decide(buyer.payment));
    await buyer.page.getByText("Thanks screen", { exact: true }).first().waitFor();
    await club.quiet();
    expect(done(club), "before the job's runs").toEqual([]);
    await club.runTo(144, { each: 30, step: 61 });
    expect(done(club), "after the job's runs").toEqual([]);
  }, 180_000);

  it("the event Facebook gets from the job carries the buyer's own _fbp and _fbc", async () => {
    await payAndClose();
    await club.runTo(2);
    const [sent] = club.side.facebook, who = sent?.event.user_data ?? {};
    expect({ fbp: String(who.fbp).endsWith("." + TRACES._fbp), fbc: String(who.fbc).endsWith("." + TRACES._fbc) }, told(club).join(" | ")).toEqual({ fbp: true, fbc: true });
  }, 120_000);

  it.each(["the job", "set-up: the buyer's own first return"])("return on day 3, the purchase was finished by %s: no second server Purchase", async first => {
    const address = await payAndClose();
    if (first !== "the job") await comesBack(address);
    await club.runTo(72.5);
    expect(done(club), "before the return on day 3").toEqual([]);
    await comesBack(address, false);
    await club.runTo(144, { each: 30, step: 61 });
    expect(done(club), "after the return on day 3").toEqual([]);
  }, 240_000);

  it.each(["once", "the run ends"] as const)("the store fails right after the receipt was stored (%s): the next runs still report the purchase, once", async how => {
    await payAndClose();
    club.failAfterReceipt(how);
    await club.runTo(144);
    expect([...(club.failures() ? [] : ["the store never failed: no receipt was stored"]), ...done(club)]).toEqual([]);
  }, 240_000);

  it.each(["once", "the run ends"] as const)("the store fails right after the receipt was stored (%s), set-up: it happens to the buyer's return, and the next return ends with one of each", async how => {
    const address = await payAndClose();
    club.failAfterReceipt(how);
    await comesBack(address, false);
    expect(club.failures(), "SET-UP: the failure happened").toBeGreaterThan(0);
    expect(club.counts().receipts, "SET-UP: after the receipt").toHaveLength(1);
    await comesBack(address);
    await club.runTo(144, { each: 30, step: 61 });
    expect(done(club)).toEqual([]);
  }, 240_000);
});
