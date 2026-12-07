import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  firstAcquisitionFromSubscriptions, isFirstTimeFromList, type StripeSubscriptionLike,
} from "../src/public/leadgen/dynamic/l10/server/first-time";
import {
  BRANCH_B_COUPON_ID_TOKEN, buildOneTimeIntroCoupon, buildSubscriptionParams,
} from "../src/public/leadgen/dynamic/l10/server/flows";
import {
  CUSTOMER_CHECKOUT_KEYS, customerMetadata, paymentIntentMetadata, pickCheckoutLabels, SUBSCRIPTION_CHECKOUT_KEYS,
} from "../src/public/leadgen/dynamic/l10/server/labels";
import type { ResolvedPlan } from "../src/public/leadgen/dynamic/l10/server/plans";

const referenceSrc = resolve(
  process.env.DYN_L10_REF || "/Users/guyhaikov/a2z-workspaces/funnel-cms-plan/scout/funnel",
  "payment-worker/src",
);
if (!existsSync(referenceSrc + "/flows.ts")) {
  throw new Error(`Missing live payment worker at ${referenceSrc}. Set DYN_L10_REF to the directory containing payment-worker.`);
}

const settings = { origin: "movetogether-payment", category: "primary", brand: "Move Together" };
const fourWeekPlan: ResolvedPlan = {
  planId: "four_week", name: "Four weeks", category: "join", stripePriceId: "price_four",
  interval: "week", intervalCount: 4, price: 2800, currency: "usd",
};
const oneWeekPlan = { ...fourWeekPlan, planId: "one_week", name: "", price: 599, stripePriceId: "price_one", intervalCount: 1 };
const twelveWeekPlan = { ...fourWeekPlan, planId: "twelve_week", name: "", price: 7000, stripePriceId: "price_twelve", intervalCount: 12 };
const introBelow = { ...fourWeekPlan, firstChargePrice: 999 };
const introAbove = { ...fourWeekPlan, firstChargePrice: 3499, introStripePriceId: "price_intro" };
const planTypes = { "1wk": "1_week_trial", "12wk": "12_week", "4wk": "4_week" };

const scenarios: { scenario: string; flow: keyof typeof planTypes; plan: ResolvedPlan; couponId?: string }[] = [
  { scenario: "one week", flow: "1wk", plan: oneWeekPlan },
  { scenario: "one week with coupon", flow: "1wk", plan: oneWeekPlan, couponId: "offer_sale" },
  { scenario: "twelve weeks", flow: "12wk", plan: twelveWeekPlan },
  { scenario: "twelve weeks with coupon", flow: "12wk", plan: twelveWeekPlan, couponId: "offer_sale" },
  { scenario: "recurring with coupon", flow: "4wk", plan: introBelow, couponId: "offer_sale" },
  { scenario: "intro below regular", flow: "4wk", plan: introBelow },
  { scenario: "intro above regular", flow: "4wk", plan: introAbove },
  { scenario: "plain", flow: "4wk", plan: { ...fourWeekPlan, name: "" } },
];

const utm = {
  utm_source: " social ", utm_medium: " cpc ", utm_campaign: "x".repeat(499) + "🧭",
  utm_content: "video 1", utm_term: " winter ",
};
const ltv = {
  ltv13_value: "24.18", ltv13_version: "v3", ltv13_model: "join_b_flat", ltv13_future_cash_usd: "20.7",
  ltv13_deduction_rate: "0.18", ltv13_fx_rate_to_usd: "1", ltv13_currency: "usd",
};
const attribution = { ab_variant: " twelve_default ", site_host: "members.example.test", funnel_source: "joinv4" };
const labelSets: { labels: string; checkout: Record<string, string> }[] = [
  { labels: "without UTM or LTV", checkout: { funnel_source: "joinv4" } },
  { labels: "UTM", checkout: { ...attribution, ...utm, funnel_source: " Aaron-ES campaign ", ab_variant: "experiment" } },
  { labels: "LTV", checkout: { ...attribution, ...ltv, funnel_source: " winter-V4-funnel ", pricing_tier: " standard " } },
  { labels: "UTM and LTV", checkout: {
    ...attribution, ...utm, ...ltv, ab_variant: "control", pricing_mode: "fixed", pricing_band: "mid",
    cp_score: "0", vp_score: "7", card_funding: "credit", fbp: "fbp-id", fbc: "fbc-id",
    tiktok_event_id: "tiktok-id", ttclid: "ttclid-id", pinterest_event_id: "pinterest-id", unlisted: "drop",
  } },
];
const matrix = scenarios.flatMap(scenario =>
  [true, false].flatMap(isFirstTime => labelSets.map(set => ({ ...scenario, isFirstTime, ...set }))),
);

describe("live payment worker parity", () => {
  it.each(matrix)("$scenario, first time $isFirstTime, $labels checkout labels", async row => {
    const flows = await import(/* @vite-ignore */ referenceSrc + "/flows.ts");
    const shared = { plan: row.plan, couponId: row.couponId, isFirstTime: row.isFirstTime, userId: "parity_member" };
    const renewalPlan = row.flow === "4wk" ? undefined : fourWeekPlan;
    const cms = buildSubscriptionParams({
      ...shared, checkout: row.checkout, planType: planTypes[row.flow], static: settings, renewalPlan,
    });
    const reference = flows.buildSubscriptionParams({
      ...shared, flow: row.flow, checkoutMetadata: row.checkout, fourWeekPlan: renewalPlan,
    });
    expect(cms).toEqual(reference);
  });

  it("matches the Stripe checkout key lists and UTM normalization", async () => {
    const schema = await import(/* @vite-ignore */ referenceSrc + "/schema.ts");
    expect(SUBSCRIPTION_CHECKOUT_KEYS).toEqual(schema.STRIPE_SUBSCRIPTION_CHECKOUT_KEYS);
    expect(CUSTOMER_CHECKOUT_KEYS).toEqual(schema.STRIPE_CUSTOMER_CHECKOUT_KEYS);
    for (const value of [undefined, 0, "", "  ", " headline  ", "a".repeat(498) + "🧭z", "  " + "a".repeat(499) + "🧭"]) {
      const picked = pickCheckoutLabels({ utm_source: value }, SUBSCRIPTION_CHECKOUT_KEYS);
      expect(picked.utm_source ?? "").toEqual(schema.normalizeSubscriptionUtm(value));
    }
  });

  it("matches checkout source aliases, category fallback and the live client's default", async () => {
    const flows = await import(/* @vite-ignore */ referenceSrc + "/flows.ts");
    const client = await import(/* @vite-ignore */ resolve(referenceSrc, "../../src/client/api.ts"));
    const defaultSource = (await client.buildPayproAttribution()).funnel_source;
    const cases: { category: string; source?: string }[] = [
      { category: "primary" },
      { category: "primary", source: "move-club-signup" },
      { category: "primary", source: " magic-funnel " },
      { category: "primary", source: "other-membership" },
      { category: "walkmore", source: "unrecognized" },
      { category: "join", source: "unrecognized" },
    ];
    for (const { category, source } of cases) {
      const checkout: Record<string, string> = source === undefined ? {} : { funnel_source: source };
      const shared = { plan: { ...fourWeekPlan, category }, isFirstTime: false, userId: "parity_member" };
      const cms = buildSubscriptionParams({ ...shared, checkout, planType: planTypes["4wk"], static: settings });
      expect(cms).toEqual(flows.buildSubscriptionParams({ ...shared, flow: "4wk", checkoutMetadata: { funnel_source: defaultSource, ...checkout } }));
    }
  });

  it("matches the one-time intro coupon token and parameters", async () => {
    const flows = await import(/* @vite-ignore */ referenceSrc + "/flows.ts");
    expect(BRANCH_B_COUPON_ID_TOKEN).toEqual(flows.BRANCH_B_COUPON_ID_TOKEN);
    for (const plan of [introBelow, fourWeekPlan, { ...fourWeekPlan, firstChargePrice: 0, currency: "eur" }]) {
      expect(buildOneTimeIntroCoupon(plan)).toEqual(flows.buildBranchBOneTimeCouponParams(plan));
    }
  });

  it("matches the metadata passed to customer creation and PaymentIntent stamping", async () => {
    const customers = await import(/* @vite-ignore */ referenceSrc + "/customer.ts");
    const analytics = await import(/* @vite-ignore */ referenceSrc + "/analytics.ts");
    const userId = "parity_member";
    const customerSettings = { ...settings, appPlatform: "web_funnel", termsVersion: "terms-v2" };
    for (const { checkout } of labelSets) {
      const customerInput = { userId, termsAcceptedAt: "2026-12-01T12:00:00Z", clientIp: "192.0.2.4" };
      // The live client trims its source before passing customerMetadata to the worker.
      const customerCheckout = { ...checkout, funnel_source: checkout.funnel_source!.trim(), termsVersion: customerSettings.termsVersion };
      const resolved = await customers.resolveCustomer({
        customers: {
          search: async () => ({ data: [] }),
          create: async (params: { metadata: Record<string, string> }) => ({ id: "cus_local", ...params }),
        },
      }, { ...customerInput, email: "member@example.test", customerMetadata: customerCheckout });
      const cms = customerMetadata({ ...customerInput, checkout: customerCheckout, static: customerSettings });
      expect(cms).toEqual(resolved.customer.metadata);
      expect(Object.keys(cms)).toEqual(Object.keys(resolved.customer.metadata));

      const { metadata } = buildSubscriptionParams({
        checkout, plan: fourWeekPlan, isFirstTime: false, planType: planTypes["4wk"], static: settings, userId,
      }).createParams;
      let stamped: Record<string, string> | undefined;
      await analytics.stampInitialPaymentIntentAnalyticsFromSubscription({
        paymentIntents: {
          update: async (id: string, params: { metadata: Record<string, string> }) => {
            stamped = params.metadata;
            return { id, metadata: stamped };
          },
        },
      }, {
        metadata, latest_invoice: { payments: { data: [{ payment: { type: "payment_intent", payment_intent: "pi_local" } }] } },
      });
      expect(paymentIntentMetadata(metadata)).toEqual(stamped);
    }
  });

  const statuses = ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "unpaid", "paused", "canceled"];
  const invoices: StripeSubscriptionLike["latest_invoice"][] = [
    undefined, null, "in_unexpanded", {}, { status: "open", amount_paid: 0, billing_reason: "subscription_create" },
    { status: "paid", amount_paid: 0 }, { status: "open", amount_paid: 10 }, { billing_reason: "subscription_cycle" },
  ];

  it.each(statuses)("matches intro eligibility and acquisition for generated %s histories", async status => {
    const reference = await import(/* @vite-ignore */ referenceSrc + "/firstTime.ts");
    const planIds = [oneWeekPlan.planId, fourWeekPlan.planId];
    const samples = invoices.flatMap((latest_invoice, index) =>
      [...planIds, undefined].map(planId => ({
        id: `sub_${index}_${planId ?? "unstamped"}`, status, latest_invoice, metadata: planId ? { planId } : undefined,
      })),
    );
    const lists = [[], ...samples.map(sub => [sub]), samples];
    for (const subs of lists) {
      for (const planId of planIds) {
        expect(isFirstTimeFromList(subs, planId)).toEqual(reference.isFirstTimeFromList(subs, planId));
      }
      for (const currentId of [undefined, subs[0]?.id]) {
        expect(firstAcquisitionFromSubscriptions(subs, currentId)).toEqual(reference.firstAcquisitionFromSubscriptions(subs, currentId));
      }
    }
  });
});
