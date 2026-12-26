// T92.1: the first paid week's price is crossed out beside a free start, and it's the one that will be charged.
// The rows are the page's; every amount below comes from it.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { again, all, closeBrowser, crossed, lines, openShop, pays, prices, ready, running, thanks, until, until14, wait, type Shop } from "./helpers/dyn-t92-shop";

let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; });
afterAll(closeBrowser);

const open = async (trialDays: number) => shop = await openShop({ club: { trialDays } });
/** The Pay button can be pressed; its label, or "" when it can't be pressed for this long. */
async function label(at: Shop, ms = 15_000) { let said = ""; await until(ms, async () => said = await ready(pays(at.page))); return said; }
const shown = async (at: Shop) => ({ ...crossed(await prices(at)), pay: await label(at) });
const whole = async (at: Shop) => `prices ${JSON.stringify(await prices(at))} ${await all(at)}`;
async function press(at: Shop) { await pays(at.page).first().click(); }
async function done(at: Shop) { await until(20_000, () => thanks(at)); await at.quiet(); }
const bought = async (at: Shop) => ({ thanks: await thanks(at), subscriptions: running(at).length, charges: until14(at) });

/** Row 3: the coupon takes only $1 off from now on, then one press. */
async function dearer(at: Shop) {
  expect(await label(at), "SET-UP: no Pay button to press; " + await whole(at)).not.toBe("");
  const before = await lines(at);
  at.side.spring.cents = 100;
  await press(at);
  await until(12_000, async () => crossed(await prices(at)).crossed.includes("$5.99"));
  await at.quiet();
  await label(at);
  return (await lines(at)).filter(one => !before.includes(one));
}

describe("T92.1 First week on sale", { timeout: 120_000 }, () => {
  it("row 1: $4.99 crossed out beside $0.00, Pay $0.00", async () => {
    const at = await open(7);
    expect(await label(at), await whole(at)).toBe("Pay $0.00");
    expect(await shown(at), await whole(at)).toEqual({ crossed: ["$4.99"], beside: ["$0.00"], pay: "Pay $0.00" });
  });

  it("row 2: Thanks, one subscription, only $4.99 on day 7 and $24.99 on day 14", async () => {
    const at = await open(7);
    expect(await label(at), await whole(at)).not.toBe("");
    await press(at);
    await done(at);
    expect(at.side.cardCompany.charges, "charged before day 7; " + await whole(at)).toEqual([]);
    expect(await bought(at), await whole(at)).toEqual({ thanks: true, subscriptions: 1, charges: [{ day: 7, cents: 499 }, { day: 14, cents: 2499 }] });
  });

  it("row 3: a dearer price after opening charges nothing, shows itself and asks for a new press", async () => {
    const at = await open(7), fresh = await dearer(at);
    expect(await shown(at), await whole(at)).toEqual({ crossed: ["$5.99"], beside: ["$0.00"], pay: "Pay $0.00" });
    // With free days the product's sentence stands there from the opening on: it has to be readable after the press, not to be new.
    const asks = (await lines(at)).filter(one => !/^Pay\b/.test(one) && /\bconfirm\b|press .*again|pay again/i.test(one));
    expect(asks.length, `nothing asks for a new press; new lines ${JSON.stringify(fresh)}; ${await whole(at)}`).toBeGreaterThan(0);
    await wait(3000);
    const kept = running(at).filter(one => one.card).length;
    expect({ thanks: await thanks(at), kept, events: at.sales.length, charges: until14(at) }, "without another press; " + await whole(at)).toEqual({ thanks: false, kept: 0, events: 0, charges: [] });
  });

  it("row 4: the second press buys, with $5.99 on day 7 and $24.99 on day 14", async () => {
    const at = await open(7);
    await dearer(at);
    expect({ thanks: await thanks(at), charges: at.side.cardCompany.charges, pay: await label(at) }, "before the second press; " + await whole(at)).toEqual({ thanks: false, charges: [], pay: "Pay $0.00" });
    await press(at);
    await done(at);
    expect(await bought(at), await whole(at)).toEqual({ thanks: true, subscriptions: 1, charges: [{ day: 7, cents: 599 }, { day: 14, cents: 2499 }] });
  });

  it("row 5: no answer about the coupon: price error, a retry control, no Pay", async () => {
    // The lookup is silent before the page opens.
    const at = shop = await openShop({ club: { trialDays: 7 } }, 390, side => { side.silent = true; });
    await until(45_000, async () => at.side.aborted.length > 0 && await again(at.page).count() > 0);
    const said = (await lines(at)).filter(one => /price/i.test(one) && /couldn.t|could not|can.t|cannot|unable|fail|wrong|unavailable|not load|didn.t/i.test(one));
    expect({ aborted: at.side.aborted.length > 0, error: said.length > 0, retry: await again(at.page).count() > 0, pay: await ready(pays(at.page)) }, await whole(at))
      .toEqual({ aborted: true, error: true, retry: true, pay: "" });
    await wait(2000);
    expect(await ready(pays(at.page)), "a moment later; " + await whole(at)).toBe("");
    expect(at.side.cardCompany.subs.length, await whole(at)).toBe(0);
  });

  it("row 6: without a trial $6.99 crossed out beside $4.99, Pay $4.99", async () => {
    const at = await open(0);
    expect(await label(at), await whole(at)).toBe("Pay $4.99");
    expect(await shown(at), await whole(at)).toEqual({ crossed: ["$6.99"], beside: ["$4.99"], pay: "Pay $4.99" });
  });
});
