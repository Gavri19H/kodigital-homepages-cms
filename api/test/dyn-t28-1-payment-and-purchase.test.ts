// T28.1: a payment and a purchase reach every connection once, with the amount as a price and the currency in capitals; a buyer
// nobody can judge isn't left out, a returning one is, and a reload tells nothing again.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeBrowser, hasBrowser, openShop, THANKS, type Setup, type Shop, type Told } from "./helpers/t28-shop";

const moments = { payment_info_added: ["amount", "currency", "plan_type"], purchase: ["amount", "currency", "plan_type", "transaction_id"] };
declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any
let shop: Shop | undefined;
afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
afterAll(closeBrowser, 30_000);

async function bought(more: Partial<Setup> = {}) {
  shop = await openShop({ moments, ...more });
  await shop.toCheckout();
  await shop.buy();
  await shop.sees(THANKS);
  await shop.quiet();
  return shop;
}
const clean = (told: Told[]) => told.map(one => ({ ...one, amount: String(one.amount), ...("transaction_id" in one && { transaction_id: one.transaction_id ? "there" : "missing" }) }));
const money = { amount: "24.99", currency: "USD", plan_type: "4_week" };
const PAYMENT = { moment: "payment_info_added", ...money }, PURCHASE = { moment: "purchase", ...money, transaction_id: "there" };

describe.skipIf(!hasBrowser)("T28.1 payment and purchase", () => {
  it("row 1: a card purchase: payment information once, then the purchase once, both 24.99 and USD", async () => {
    const { told, side } = await bought();
    expect(clean(told())).toEqual([PAYMENT, PURCHASE]);
    expect(side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
  }, 90_000);
  it("row 2: a PayPro purchase: the same", async () => {
    const { told, side } = await bought({ way: "PayPro", registers: true });
    expect(clean(told())).toEqual([PAYMENT, PURCHASE]);
    expect(side.payproOpened).toBeGreaterThan(0);
    expect(side.charges).toEqual([]);
  }, 90_000);
  it("row 3: returning buyers are left out, nobody can judge this one: the purchase arrives once", async () => {
    const { told } = await bought({ registers: true, leavesOutReturning: true });
    expect(clean(told())).toEqual([PAYMENT, PURCHASE]);
  }, 90_000);
  it("row 4: the card company lists an earlier plan, paid and ended: no purchase, and the thank-you screen is seen", async () => {
    const { told, sees } = await bought({ registers: true, leavesOutReturning: true, earlierPlan: true });
    expect(clean(told())).toEqual([PAYMENT]);
    await sees(THANKS);
  }, 90_000);
  it("row 5: the thank-you screen is reloaded, then Back: no second purchase", async () => {
    const { told, page, quiet } = await bought();
    expect(clean(told())).toEqual([PAYMENT, PURCHASE]);
    await page.reload();
    await quiet();
    expect(clean(told()).filter(one => one.moment === "purchase"), "after the reload").toEqual([PURCHASE]);
    await page.evaluate(() => globalThis.history.back());
    await quiet();
    expect(clean(told()).filter(one => one.moment === "purchase"), "after Back").toEqual([PURCHASE]);
  }, 90_000);
});
