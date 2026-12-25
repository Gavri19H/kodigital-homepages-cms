import { describe, expect, it, vi } from "vitest";
import {
  firstAcquisitionFromSubscriptions, isFirstTimeFromList, listCustomerSubscriptions, type StripeSubscriptionLike,
} from "../src/public/leadgen/dynamic/l10/server/first-time";
import {
  ATTEMPT_MARKER_KEY, BRANCH_B_COUPON_ID_TOKEN, buildOneTimeIntroCoupon, buildSubscriptionParams,
  type BuildInput, type SubscriptionBranch,
} from "../src/public/leadgen/dynamic/l10/server/flows";
import {
  CUSTOMER_CHECKOUT_KEYS, customerMetadata, PAYMENT_INTENT_KEYS, paymentIntentMetadata,
  pickCheckoutLabels, SUBSCRIPTION_CHECKOUT_KEYS,
} from "../src/public/leadgen/dynamic/l10/server/labels";
import type { ResolvedPlan } from "../src/public/leadgen/dynamic/l10/server/plans";
import type { StripeApi } from "../src/public/leadgen/dynamic/l10/server/stripe-api";

const regular: ResolvedPlan = {
  planId: "regular", name: "Membership", category: "membership", price: 2400, currency: "eur",
  stripePriceId: "price_regular", interval: "week", intervalCount: 4,
};
const trial = { ...regular, planId: "trial", name: "", intervalCount: 1, price: 300, stripePriceId: "price_trial" };
const twelveWeeks = { ...trial, planId: "season", intervalCount: 12, price: 6500, stripePriceId: "price_season" };
const lowerIntro = { ...regular, firstChargePrice: 900 };
const higherIntro = { ...regular, firstChargePrice: 3100, introStripePriceId: "price_intro" };
const settings = {
  brand: "Atlas", origin: "atlas-checkout", category: "membership", appPlatform: "web",
  funnel_source: "atlas-signup", termsVersion: "terms-2",
};
const checkout = {
  ...Object.fromEntries(SUBSCRIPTION_CHECKOUT_KEYS.map(key => [key, `value-${key}`])),
  site_host: "members.example.test", ab_variant: "control", funnel_source: "visitor-source",
  userId: "visitor-user", origin: "visitor-origin", planId: "visitor-plan", category: "visitor-category",
  termsVersion: "visitor-terms", pwAttemptId: "visitor-attempt", unexpected: "unlisted",
};
const base: BuildInput = {
  plan: regular, checkout, static: settings, isFirstTime: true, userId: "member_17", planType: "membership",
};

const branchCases: { branch: SubscriptionBranch; input: Partial<BuildInput> }[] = [
  { branch: "1wk", input: { plan: trial, renewalPlan: regular, planType: "trial", couponId: "season_sale" } },
  { branch: "12wk", input: { plan: twelveWeeks, renewalPlan: regular, planType: "seasonal" } },
  { branch: "A", input: { plan: higherIntro, couponId: "season_sale", isFirstTime: false } },
  { branch: "B", input: { plan: lowerIntro } },
  { branch: "C", input: { plan: higherIntro } },
  { branch: "D", input: {} },
];

describe("G5 PayPal on the subscription (walk-fit)", () => {
  it.each(branchCases)("keeps branch $branch byte-identical when PayPal is off", row => {
    const input = { ...base, ...row.input };
    expect(JSON.stringify(buildSubscriptionParams({ ...input, paypal: false }))).toBe(JSON.stringify(buildSubscriptionParams(input)));
  });

  it.each(branchCases)("adds PayPal to the accepted methods for branch $branch only when the offer ticks it", row => {
    const input = { ...base, ...row.input, paypal: true };
    const { payment_settings } = buildSubscriptionParams(input).createParams;
    const transitioning = row.branch === "1wk" || row.branch === "12wk";
    // A transition subscription names no methods, so the account's own list (with PayPal if enabled) applies.
    expect(payment_settings.payment_method_types).toEqual(transitioning ? undefined : ["card", "link", "paypal"]);
    expect(payment_settings.save_default_payment_method).toBe("on_subscription");
  });
});

describe("subscription create parameters", () => {
  it.each(branchCases)("builds the price, discounts and label set for branch $branch", row => {
    const input = { ...base, ...row.input };
    const { branch, createParams, expectedFirstCharge } = buildSubscriptionParams(input);
    expect(branch).toBe(row.branch);
    const { metadata, payment_settings } = createParams;
    const transitioning = row.branch === "1wk" || row.branch === "12wk";
    const intro = row.branch === "B" || row.branch === "C";
    const keys = new Set<string>([
      ...SUBSCRIPTION_CHECKOUT_KEYS, "userId", "planId", "category", "origin", "plan_type",
      transitioning ? "transitions_to" : "is_first_time",
    ]);
    if (input.couponId) keys.add("applied_coupon_id");
    if (intro) {
      keys.add("first_charge");
      keys.add("regular_price");
      expect(metadata.first_charge).toBe(String(input.plan.firstChargePrice));
      expect(metadata.regular_price).toBe(String(input.plan.price));
    }
    expect(new Set(Object.keys(metadata))).toEqual(keys);
    expect(metadata).toMatchObject({
      userId: input.userId, planId: input.plan.planId, plan_type: input.planType,
      category: "primary", origin: settings.origin, funnel_source: settings.funnel_source,
    });
    expect(payment_settings.save_default_payment_method).toBe("on_subscription");
    if (transitioning) {
      expect(metadata.transitions_to).toBe(input.renewalPlan!.planId);
      expect(payment_settings).not.toHaveProperty("payment_method_types");
    } else {
      expect(metadata.is_first_time).toBe(String(row.branch !== "D" && input.isFirstTime));
      expect(payment_settings.payment_method_types).toEqual(["card", "link"]);
    }
    const discount = input.couponId ?? (row.branch === "B" ? BRANCH_B_COUPON_ID_TOKEN : undefined);
    if (discount) expect(createParams.discounts).toEqual([{ coupon: discount }]);
    else expect(createParams).not.toHaveProperty("discounts");
    if (input.couponId) expect(metadata.applied_coupon_id).toBe(input.couponId);
    const priceId = row.branch === "C" ? input.plan.introStripePriceId : input.plan.stripePriceId;
    expect(createParams.items).toEqual([{ price: priceId }]);
    expect(createParams.payment_behavior).toBe("default_incomplete");
    expect(createParams.expand).toEqual(["latest_invoice.confirmation_secret", "pending_setup_intent"]);
    const amount = intro ? input.plan.firstChargePrice : input.plan.price;
    expect(expectedFirstCharge).toEqual({ amount: input.couponId ? null : amount, currency: input.plan.currency });
    const fallback = row.branch === "1wk" ? "1-week trial" : row.branch === "12wk" ? "12-week" : "4-week";
    expect(createParams.description).toBe(`Atlas - ${input.plan.name || fallback} subscription`);
  });

  it("applies the recurring rules when the renewal product has the same plan ID", () => {
    const built = buildSubscriptionParams({ ...base, plan: lowerIntro, renewalPlan: { ...regular } });
    expect(built.branch).toBe("B");
    expect(built.createParams.metadata).not.toHaveProperty("transitions_to");
  });

  // S0-0353 (1): the page shows 0, and what is shown is charged.
  it("charges 0 for a first price of 0", () => {
    const built = buildSubscriptionParams({ ...base, plan: { ...regular, firstChargePrice: 0 } });
    expect(built.branch).toBe("B");
    expect(built.expectedFirstCharge.amount).toBe(0);
  });

  it.each([regular.price, undefined])("uses the regular price for a first price of %s", firstChargePrice => {
    const built = buildSubscriptionParams({ ...base, plan: { ...regular, firstChargePrice } });
    expect(built.branch).toBe("D");
    expect(built.createParams.metadata.is_first_time).toBe("false");
    expect(built.expectedFirstCharge.amount).toBe(regular.price);
  });

  it("requires the higher intro price ID only when charging that price", () => {
    const input = { ...base, plan: { ...higherIntro, introStripePriceId: undefined } };
    expect(() => buildSubscriptionParams(input)).toThrowError(expect.objectContaining({ code: "FLOW_INTRO_PRICE_REQUIRED" }));
    expect(buildSubscriptionParams({ ...input, isFirstTime: false }).branch).toBe("D");
    expect(buildSubscriptionParams({ ...input, couponId: "sale" }).branch).toBe("A");
  });

  it("creates a one-time discount for the exact intro price difference", () => {
    expect(BRANCH_B_COUPON_ID_TOKEN).toBe("__BRANCH_B_COUPON_ID__");
    expect(buildOneTimeIntroCoupon(lowerIntro)).toEqual({
      amount_off: regular.price - lowerIntro.firstChargePrice, currency: regular.currency,
      duration: "once", name: "4-week first-time discount",
    });
    expect(ATTEMPT_MARKER_KEY).toBe("pwAttemptId");
  });

  it("defaults the purchase source and category while omitting an absent brand", () => {
    const plan = { ...regular, category: "join", name: "", price: 0 };
    const built = buildSubscriptionParams({ ...base, plan, checkout: {}, static: {} });
    expect(built.createParams.metadata).toEqual({
      ab_variant: "unset", funnel_source: "join", userId: base.userId, planId: plan.planId, category: "primary",
      plan_type: base.planType, is_first_time: "false",
    });
    expect(built.createParams.description).toBe("4-week subscription");
    expect(built.expectedFirstCharge.amount).toBe(0);
  });
});

describe("purchase labels", () => {
  it("picks nonempty strings and clips UTM values at a whole UTF-16 character", () => {
    const prefix = "a".repeat(499);
    const raw = {
      utm_campaign: `  ${prefix}🧭tail  `, utm_term: " \t ", utm_medium: 17,
      pricing_tier: " 0 ", fbc: null, fbp: " first touch ", origin: "unlisted",
    };
    expect(pickCheckoutLabels(raw, SUBSCRIPTION_CHECKOUT_KEYS)).toEqual({
      utm_campaign: prefix, pricing_tier: "0", fbp: "first touch",
    });
  });

  it("limits customer metadata to first-touch attribution, identity and terms in worker order", () => {
    const termsAcceptedAt = "2026-12-01T12:00:00Z";
    const clientIp = "192.0.2.10";
    const metadata = customerMetadata({ ...base, termsAcceptedAt, clientIp });
    expect(Object.keys(metadata)).toEqual([
      ...CUSTOMER_CHECKOUT_KEYS, "userId", "appPlatform", "origin", "termsAcceptedAt", "signupIp",
    ]);
    expect(metadata).toMatchObject({
      userId: base.userId, appPlatform: settings.appPlatform, origin: settings.origin,
      funnel_source: settings.funnel_source, termsAcceptedAt, signupIp: clientIp,
    });
    for (const key of CUSTOMER_CHECKOUT_KEYS) {
      if (key !== "funnel_source") expect(metadata[key]).toBe(base.checkout[key]);
    }
  });

  it("preserves explicitly present customer fields and omits unsupplied fields", () => {
    expect(customerMetadata({ checkout: {}, static: {} })).toEqual({ funnel_source: "join" });
    expect(customerMetadata({ checkout: { utm_term: "", origin: "visitor" }, static: {}, clientIp: "" }))
      .toEqual({ funnel_source: "join", utm_term: "", signupIp: "" });
    expect(customerMetadata({ checkout: { termsVersion: "v1" }, static: { termsVersion: "v2" } })).toEqual({ funnel_source: "join" });
  });

  it.each([
    { configured: "  ", sent: "  ", source: "join" },
    { configured: "  ", sent: " magic ", source: "magic" },
    { configured: " operator-source ", sent: "join", source: "operator-source" },
  ])("uses the live source default and preserves the operator override ($source)", ({ configured, sent, source }) => {
    const input = { ...base, checkout: { funnel_source: sent }, static: { funnel_source: configured } };
    const metadata = buildSubscriptionParams(input).createParams.metadata;
    expect([customerMetadata(input).funnel_source, metadata.funnel_source, paymentIntentMetadata(metadata).funnel_source])
      .toEqual([source, source, source]);
  });

  it("carries the request hostname through the customer, subscription and three PaymentIntent labels", () => {
    const request = new Request("https://ChEcKoUt.Example.TEST:8443/lg/dyn/pay/stripe/intent");
    const input = {
      ...base,
      checkout: { ...checkout, site_host: new URL(request.url).hostname },
      static: { ...settings, site_host: "configured.example.test" },
    };
    const subscription = buildSubscriptionParams(input).createParams.metadata;
    const payment = paymentIntentMetadata(subscription);
    expect(subscription.site_host).toBe("checkout.example.test");
    expect(customerMetadata(input).site_host).toBe(subscription.site_host);
    expect(PAYMENT_INTENT_KEYS).toEqual(["ab_variant", "funnel_source", "site_host"]);
    expect(Object.keys(payment)).toEqual(PAYMENT_INTENT_KEYS);
    for (const key of PAYMENT_INTENT_KEYS) expect(payment[key]).toBe(subscription[key]);
  });

  it("defaults missing historic PaymentIntent sources and rejects an invalid variant", () => {
    expect(paymentIntentMetadata({ ab_variant: "unset", site_host: "", userId: "member" })).toEqual({ ab_variant: "unset", funnel_source: "join" });
    expect(() => paymentIntentMetadata({ ab_variant: "experiment" })).toThrow("ANALYTICS_METADATA_INVALID");
  });
});

describe("subscription history", () => {
  const declined = { id: "sub_declined", status: "incomplete", metadata: { planId: regular.planId } };
  const canceled = { ...declined, id: "sub_canceled", status: "canceled" };

  function stubApi() {
    const api: StripeApi = { async call() { throw new Error("Unexpected subscription list request"); } };
    return { api, call: vi.spyOn(api, "call") };
  }

  it("preserves intro eligibility after a decline and counts paid cancellations for the matching plan", () => {
    const subs: StripeSubscriptionLike[] = [
      declined, { ...canceled, latest_invoice: "in_unexpanded" },
      { ...canceled, id: "sub_retry", latest_invoice: { status: "open", amount_paid: 0, billing_reason: "subscription_create" } },
      { ...declined, id: "sub_expired", status: "incomplete_expired", latest_invoice: { status: "paid" } },
    ];
    expect(isFirstTimeFromList(subs, regular.planId)).toEqual({ isFirstTime: true, matches: 0, scanned: subs.length });
    expect(firstAcquisitionFromSubscriptions(subs)).toBe("unknown");
    for (const latest_invoice of [{ status: "paid" }, { amount_paid: 1 }, { billing_reason: "subscription_cycle" }]) {
      const paid = { ...canceled, id: "sub_paid", latest_invoice };
      const history = [...subs, paid, { ...paid, id: "sub_other", metadata: { planId: "other" } }];
      expect(isFirstTimeFromList(history, regular.planId)).toEqual({ isFirstTime: false, matches: 1, scanned: history.length });
      expect(firstAcquisitionFromSubscriptions([paid], paid.id)).toBe("unknown");
      expect(firstAcquisitionFromSubscriptions(history, paid.id)).toBe("returning");
    }
  });

  it.each(["trialing", "paused"])("treats %s as plan history and requires payment evidence for acquisition", status => {
    const sub = { ...declined, status };
    expect(isFirstTimeFromList([sub], regular.planId).isFirstTime).toBe(false);
    expect(firstAcquisitionFromSubscriptions([sub])).toBe("unknown");
    expect(firstAcquisitionFromSubscriptions([{ ...sub, latest_invoice: { status: "paid" } }])).toBe("returning");
  });

  it("reads all statuses and expands the invoice on every page using the last subscription ID", async () => {
    const last = { ...declined, id: "sub_last" };
    const { api, call } = stubApi();
    call.mockResolvedValueOnce({ data: [declined, canceled], has_more: true })
      .mockResolvedValueOnce({ data: [last], has_more: false });
    await expect(listCustomerSubscriptions(api, "cus_member")).resolves.toEqual([declined, canceled, last]);
    const params = { customer: "cus_member", status: "all", limit: 100, expand: ["data.latest_invoice"] };
    const first = { method: "GET", path: "/v1/subscriptions", params };
    expect(call.mock.calls).toEqual([[first], [{ ...first, params: { ...params, starting_after: canceled.id } }]]);
  });

  it.each([
    { page: { data: null, has_more: false }, reason: "FIRSTTIME_PAGE_INVALID" },
    { page: { data: [], has_more: 1 }, reason: "FIRSTTIME_PAGE_INVALID" },
    { page: { data: [], has_more: true }, reason: "FIRSTTIME_CURSOR_INVALID" },
    { page: { data: [{ id: "" }], has_more: true }, reason: "FIRSTTIME_CURSOR_INVALID" },
  ])("rejects a malformed page or cursor ($reason)", async ({ page, reason }) => {
    const { api, call } = stubApi();
    call.mockResolvedValueOnce(page);
    await expect(listCustomerSubscriptions(api, "cus_member")).rejects.toMatchObject({
      code: "FIRSTTIME_LOOKUP_FAILED", cause: { message: reason },
    });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("stops on a cursor cycle and propagates a failed lookup after a partial page", async () => {
    const { api, call } = stubApi();
    for (const sub of [declined, canceled, declined]) call.mockResolvedValueOnce({ data: [sub], has_more: true });
    await expect(listCustomerSubscriptions(api, "cus_member")).rejects.toMatchObject({
      code: "FIRSTTIME_LOOKUP_FAILED", cause: { message: "FIRSTTIME_CURSOR_INVALID" },
    });
    expect(call).toHaveBeenCalledTimes(3);
    const failure = new Error("lookup interrupted");
    call.mockResolvedValueOnce({ data: [declined], has_more: true }).mockRejectedValueOnce(failure);
    await expect(listCustomerSubscriptions(api, "cus_member")).rejects.toMatchObject({
      code: "FIRSTTIME_LOOKUP_FAILED", cause: failure,
    });
  });
});
