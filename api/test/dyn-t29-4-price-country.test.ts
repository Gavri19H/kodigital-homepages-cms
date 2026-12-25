import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openShop, PLAN_A_SOLD, sold, type Shop, type Visitor } from "./helpers/dyn-t29-shop.js";

// T29.4 An answer sets the price country (F8, X123 (1)).
const LONG = 400_000;
const REFUSED = "Enter a two-letter country code, such as US or GB.";

describe("T29.4 an answer sets the price country", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await openShop({ priceCountry: true }); }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  async function pounds(visitor: Visitor): Promise<void> {
    for (const text of [await visitor.planText(), await visitor.totalText(), await visitor.payText()]) {
      expect(text).toContain("£19.99");
      expect(text).not.toContain("$");
    }
    const charge = await visitor.atButton("$24.99 USD");
    expect(charge.visible).toBe(true);
    expect(charge.distance).toBeLessThanOrEqual(32);
  }
  async function dollars(visitor: Visitor): Promise<void> {
    for (const text of [await visitor.planText(), await visitor.totalText(), await visitor.payText()]) {
      expect(text).toContain("$24.99");
      expect(text).not.toContain("£");
    }
  }
  async function toCheckout(answer: string): Promise<Visitor> {
    const visitor = await shop.visitor("stripe");
    await visitor.pick(answer);
    await visitor.email();
    await visitor.atCheckout();
    return visitor;
  }

  it("row 1: 'UK' shows pounds, says the dollars at the button and charges dollars", async () => {
    const visitor = await toCheckout("UK");
    await visitor.picture("t29-4-row1-pounds");
    await pounds(visitor);
    await visitor.card("good");
    await visitor.pay(await visitor.payText());
    await visitor.thankYou();
    expect(shop.charges()).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(sold(shop.told)).toEqual(PLAN_A_SOLD);
    expect(await shop.purchases()).toBe(1);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 2: still pounds after the checkout is reloaded", async () => {
    const visitor = await toCheckout("UK");
    await visitor.reload();
    await visitor.atCheckout();
    await pounds(visitor);
    await visitor.close();
  }, LONG);

  it("row 3: back to screen 1, 'US' picked, shows dollars", async () => {
    const visitor = await toCheckout("UK");
    await pounds(visitor);
    await visitor.backToFirst();
    await visitor.pick("US");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.picture("t29-4-row3-dollars");
    await dollars(visitor);
    await visitor.close();
  }, LONG);

  it("row 4: 'G1' as the Price country is refused and nothing is stored", async () => {
    const editor = await shop.funnelEditor();
    expect(await editor.priceCountry("UK")).toBe("GB");
    const before = await shop.storedFunnel();
    await editor.typePriceCountry("UK", "G1");
    const refused = await editor.save("UK");
    expect(refused.page).toContain(REFUSED);
    expect(refused.saved).toBe(false);
    expect(await shop.storedFunnel()).toBe(before);
    await editor.reload();
    expect(await editor.priceCountry("UK")).toBe("GB");
    expect(shop.unknown).toEqual([]);
    await editor.close();
  }, LONG);
});
