import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openShop, type Shop } from "./helpers/dyn-t29-shop.js";

// T29.3 An extra offer without a saved card (P09:R7-067: the visitor sees the correct reason).
const LONG = 400_000;
const NO_CARD = /\bno (saved )?card\b|card (is|was) not saved|card isn.t saved|(don.t|do not) have a saved card/i;
// The page asks for the meaning, not for words. "No purchase was made" was added after the first run showed it.
const NOTHING_BOUGHT = /no purchase (was|has been) made|nothing (was|has been) (bought|purchased|charged)|(was|were|have) not (been )?(charged|bought)|weren.t charged/i;

describe("T29.3 the app account refuses the extra offer", () => {
  let shop: Shop;
  beforeAll(async () => { shop = await openShop({ appAccount: true }); }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  it("row 1: 402 'No saved card.' is said as it is, and the skip button goes on", async () => {
    const buyer = await shop.visitor("stripe", { signedIn: true });
    const paid = shop.charges().length;
    shop.extraAnswers(402, { success: false, message: "No saved card." });
    await buyer.press("Add the extra");
    const text = await buyer.message();
    await buyer.picture("t29-3-row1-no-card");
    expect(shop.extraAsked()).toHaveLength(1);
    expect(text).toMatch(NO_CARD);
    expect(text).toMatch(NOTHING_BOUGHT);
    expect(text).not.toMatch(/declined/i);
    expect(await buyer.visible("Try again")).toBe(false);
    expect(shop.charges()).toHaveLength(paid);
    await buyer.press("No thanks");
    await buyer.afterExtra();
    expect(shop.extraAsked()).toHaveLength(1);
    expect(shop.unknown).toEqual([]);
    await buyer.close();
  }, LONG);

  it("row 2: 402 card_error is a declined payment, 'Try again' asks once more", async () => {
    const buyer = await shop.visitor("stripe", { signedIn: true });
    shop.extraAnswers(402, { error: { type: "card_error" } });
    await buyer.press("Add the extra");
    const text = await buyer.message();
    await buyer.picture("t29-3-row2-declined");
    expect(text).toContain("Your payment was declined. Please try again.");
    expect(shop.extraAsked()).toHaveLength(1);
    await buyer.press("Try again");
    await expect.poll(() => shop.extraAsked().length, { timeout: 60_000 }).toBe(2);
    expect(await buyer.message()).toContain("Your payment was declined. Please try again.");
    expect(shop.extraAsked()).toHaveLength(2);
    expect(shop.unknown).toEqual([]);
    await buyer.close();
  }, LONG);
});
