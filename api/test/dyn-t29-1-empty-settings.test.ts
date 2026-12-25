import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyIds, openShop, PLAN_A_SOLD, sold, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop.js";

// T29.1 Payment settings left empty (P09:R7-247, R7-304, R8-105).
const REFUSED = "With App account pricing, every plan needs its App plan ID.";
const LONG = 400_000;

describe("T29.1 payment settings left empty", () => {
  let shop: Shop;
  async function saves(editor: OfferEditor, plan: string) {
    const answer = await editor.save(plan);
    expect(answer.saved, answer.page).toBe(true);
  }

  beforeAll(async () => {
    shop = await openShop();
    // Typed, saved, emptied and saved again, in the real editor.
    for (const offer of ["stripe", "paypro"] as const) {
      const editor = await shop.offerEditor(offer);
      await editor.type("Plan A", "App plan ID", "app_plan_a");
      await editor.type("Plan A", "Intro price id (Stripe)", "price_t29intro");
      await saves(editor, "Plan A");
      await editor.reload();
      expect(await editor.read("Plan A", "App plan ID")).toBe("app_plan_a");
      expect(await editor.read("Plan A", "Intro price id (Stripe)")).toBe("price_t29intro");
      await editor.type("Plan A", "App plan ID", "");
      await editor.type("Plan A", "Intro price id (Stripe)", "");
      await saves(editor, "Plan A");
      await editor.reload();
      expect(await editor.read("Plan A", "App plan ID")).toBe("");
      expect(await editor.read("Plan A", "Intro price id (Stripe)")).toBe("");
      await editor.close();
    }
  }, LONG);
  beforeEach(() => shop.fresh());
  afterAll(async () => { await shop?.close(); }, LONG);

  it("row 1: through PayPro the address carries a plan ID and nothing empty is sent", async () => {
    const visitor = await shop.visitor("paypro");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.pay(await visitor.payText());
    const address = await visitor.atPayPro();
    await visitor.picture("t29-1-row1-paypro");
    const plans = [...address.searchParams].filter(([key]) => /plan/i.test(key));
    expect(plans.length, address.href).toBeGreaterThan(0);
    for (const [key, value] of plans) expect(value.trim(), key).not.toBe("");
    expect(shop.payproOrders()).toHaveLength(1);
    expect(emptyIds(shop.told)).toEqual([]);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("row 2: by card one purchase of $24.99 and nothing empty is sent", async () => {
    const visitor = await shop.visitor("stripe");
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("good");
    await visitor.picture("t29-1-row2-checkout");
    await visitor.pay(await visitor.payText());
    await visitor.thankYou();
    expect(shop.charges()).toEqual([{ cents: 2499, currency: "usd", outcome: "paid" }]);
    expect(sold(shop.told)).toEqual(PLAN_A_SOLD);
    expect(await shop.purchases()).toBe(1);
    expect(shop.told.some((request) => request.company === "card")).toBe(true);
    expect(emptyIds(shop.told)).toEqual([]);
    expect(shop.unknown).toEqual([]);
    await visitor.close();
  }, LONG);

  it("rows 3 and 4: an extra offer without its App plan ID is refused, with one it is saved", async () => {
    const editor = await shop.offerEditor("stripe");
    await editor.type("Plan A", "App plan ID", "app_plan_a");
    // Two saves and a reload between: without the reload the second one is refused although the App plan ID is typed
    // and saved (reported to the manager; not a row of the page).
    await saves(editor, "Plan A");
    await editor.reload();
    await editor.planSource("App account");
    await saves(editor, "Plan A");
    await editor.reload();
    const before = await shop.storedOffer("stripe");
    expect(await editor.plans()).toEqual(["Plan A"]);

    // Row 3
    await editor.addExtra("Extra B", 999, "");
    const refused = await editor.save("Extra B");
    expect(refused.saved).toBe(false);
    expect(refused.at).toContain(REFUSED);
    expect(await shop.storedOffer("stripe")).toBe(before);
    await editor.reload();
    expect(await editor.plans()).toEqual(["Plan A"]);

    // Row 4
    await editor.addExtra("Extra B", 999, "app_extra_b");
    const answer = await editor.save("Extra B");
    expect(answer.page).not.toContain(REFUSED);
    expect(answer.saved).toBe(true);
    const saved = await shop.storedOffer("stripe");
    expect(saved).not.toBe(before);
    await editor.reload();
    expect(await editor.plans()).toEqual(["Plan A", "Extra B"]);
    expect(await editor.read("Extra B", "App plan ID")).toBe("app_extra_b");
    expect(await editor.read("Plan A", "App plan ID")).toBe("app_plan_a");
    expect(await shop.storedOffer("stripe")).toBe(saved);
    expect(shop.unknown).toEqual([]);
    await editor.close();
  }, LONG);
});
