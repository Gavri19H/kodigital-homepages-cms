import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openShop, PLAN_A_SOLD, sold, type Shop } from "./helpers/dyn-t29-shop.js";

// T29.2 Two presses on a translated Pay button (P09:R5-46: the lock does not depend on the label text).
const LONG = 400_000;

describe("T29.2 two presses on 'Pagar'", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await openShop({ payText: "Pagar", slow: 3000 }); }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  it("row 1: twice within 300 ms by card is one purchase and one charge", async () => {
    const visitor = await shop.visitor("stripe");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("good");
    expect(await visitor.payText()).toBe("Pagar");
    expect(await visitor.payTwice("Pagar")).toBeLessThan(300);
    await shop.companyBusy("card");
    expect(await visitor.payable()).toBe(false);
    await visitor.picture("t29-2-row1-waiting");
    await visitor.thankYou();
    expect(shop.charges()).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(sold(shop.told)).toEqual(PLAN_A_SOLD);
    expect(await shop.purchases()).toBe(1);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 2: twice within 300 ms through PayPro is one order", async () => {
    const visitor = await shop.visitor("paypro");
    await visitor.email();
    await visitor.atCheckout();
    expect(await visitor.payText()).toBe("Pagar");
    expect(await visitor.payTwice("Pagar")).toBeLessThan(300);
    await visitor.atPayPro();
    expect(shop.payproOrders()).toHaveLength(1);
    expect(shop.payproAddresses()).toHaveLength(1);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 3: declined, 'Try again', 'Pagar' is back, a good card pays once", async () => {
    const visitor = await shop.visitor("stripe");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("declined");
    await visitor.pay("Pagar");
    await visitor.message();
    await visitor.picture("t29-2-row3-declined");
    await visitor.press("Try again");
    await visitor.card("good");
    expect(await visitor.payText()).toBe("Pagar");
    await visitor.pay("Pagar");
    await visitor.thankYou();
    expect(shop.charges().filter((charge) => charge.outcome === "paid")).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(shop.charges().filter((charge) => charge.outcome === "declined")).toHaveLength(1);
    expect(await shop.purchases()).toBe(1);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);
});
