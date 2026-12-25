import { describe, expect, it } from "vitest";
import { BRANCH_B_COUPON_ID_TOKEN, buildOneTimeIntroCoupon, buildSubscriptionParams } from "../src/public/leadgen/dynamic/l10/server/flows";
import type { ResolvedPlan } from "../src/public/leadgen/dynamic/l10/server/plans";

const renewal: ResolvedPlan = {
  planId: "four", name: "Four weeks", category: "membership", price: 2999, currency: "usd",
  stripePriceId: "price_four", interval: "week", intervalCount: 4,
};
const plan: ResolvedPlan = { ...renewal, planId: "twelve", name: "Twelve weeks", price: 5999, firstChargePrice: 4999,
  stripePriceId: "price_twelve", intervalCount: 12 };
const input = { plan, renewalPlan: renewal, checkout: {}, static: {}, isFirstTime: true, userId: "", planType: "12_week" };

describe("a lower first payment on a plan that renews into another plan", () => {
  it.each([12, 1])("charges the shown 49.99 once for a %s-week plan and keeps the renewal", intervalCount => {
    const built = buildSubscriptionParams({ ...input, plan: { ...plan, intervalCount } });
    expect(built.expectedFirstCharge).toEqual({ amount: 4999, currency: "usd" });
    expect(built.createParams.items).toEqual([{ price: "price_twelve" }]);
    expect(built.createParams.discounts).toEqual([{ coupon: BRANCH_B_COUPON_ID_TOKEN }]);
    expect(built.createParams.metadata.transitions_to).toBe("four");
    expect(buildOneTimeIntroCoupon(plan)).toEqual({ amount_off: 1000, currency: "usd", duration: "once", name: "First payment discount" });
  });

  it("lets a list's own coupon replace the first payment", () => {
    const built = buildSubscriptionParams({ ...input, couponId: "coupon_sale" });
    expect(built.createParams.discounts).toEqual([{ coupon: "coupon_sale" }]);
    expect(built.expectedFirstCharge.amount).toBeNull();
  });

  it("leaves a plan without a lower first payment alone", () => {
    const built = buildSubscriptionParams({ ...input, plan: { ...plan, firstChargePrice: undefined } });
    expect(built.expectedFirstCharge.amount).toBe(5999);
    expect(built.createParams).not.toHaveProperty("discounts");
  });
});
