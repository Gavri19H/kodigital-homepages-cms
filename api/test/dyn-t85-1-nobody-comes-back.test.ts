// T85.1: a buyer pays at the bank and closes the page; the registered minute job finishes the purchase, once. The expected
// values come from the batch's page. The four counts (charges, schedules, stored receipts, server Purchases) stand in every failure.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, type Club, done, hasBrowser, openClub, told } from "./helpers/dyn-t85-club";

let club: Club;
afterEach(async () => { const last = club as Club | undefined; club = undefined!; await last?.close(); }, 30_000);
afterAll(closeBrowser, 30_000);

/** Pays (or not) at the bank and closes the window there. */
async function payAndClose(options: { twice?: boolean; yes?: boolean } = {}) {
  club = await openClub();
  const buyer = await club.toBank(options);
  await club.quiet();
  const before = buyer.asked.length, address = club.decide(buyer.payment, options.yes ?? true);
  await buyer.context.close();
  const late = buyer.asked.slice(before).map(one => one.path);
  expect([...late, ...club.counts().purchases, ...club.counts().schedules], "SET-UP: the closed page finished something itself").toEqual([]);
  return address;
}
const MONTH = ["699 usd day 0", "2499 usd day 7", "2499 usd day 35"];

describe.skipIf(!hasBrowser)("T85.1 nobody comes back", () => {
  it("set-up: when the buyer does come back, the same purchase is finished and each count reads one, through day 35", async () => {
    const address = await payAndClose(), again = await club.open();
    await again.page.goto(address);
    await again.page.getByText("Thanks screen", { exact: true }).first().waitFor();
    await club.quiet(); await again.context.close();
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

  it("row 6: Pay is tapped twice before the bank opens: one charge, finished once", async () => {
    await payAndClose({ twice: true });
    await club.runTo(144);
    expect(done(club)).toEqual([]);
  }, 240_000);
});
