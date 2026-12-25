import { checkoutAbVariant, checkoutFunnelSource, pickCheckoutLabels, PRIMARY_CATEGORY, SUBSCRIPTION_CHECKOUT_KEYS } from "./labels";
import type { ResolvedPlan } from "./plans";

export type SubscriptionBranch = "1wk" | "12wk" | "A" | "B" | "C" | "D";

export interface BuildInput {
  plan: ResolvedPlan;
  renewalPlan?: ResolvedPlan;
  couponId?: string;
  isFirstTime: boolean;
  checkout: Record<string, string>;
  userId: string;
  static: Record<string, string>;
  planType: string;
  trialDays?: number;
  /** Off unless the offer ticks PayPal: the subscription then also accepts a PayPal payment method. */
  paypal?: boolean;
}

export const BRANCH_B_COUPON_ID_TOKEN = "__BRANCH_B_COUPON_ID__";
export const ATTEMPT_MARKER_KEY = "pwAttemptId";

type BuiltSubscription = {
  createParams: {
    items: { price: string }[];
    description: string;
    discounts?: { coupon: string }[];
    trial_period_days?: number;
    payment_behavior: "default_incomplete";
    payment_settings: {
      payment_method_types?: ["card", "link"] | ["card", "link", "paypal"];
      save_default_payment_method: "on_subscription";
    };
    expand: ["latest_invoice.confirmation_secret", "pending_setup_intent"];
    metadata: Record<string, string>;
  };
  branch: SubscriptionBranch;
  expectedFirstCharge: { amount: number | null; currency: string };
};

export function buildOneTimeIntroCoupon(plan: Pick<ResolvedPlan, "price" | "firstChargePrice" | "currency" | "interval" | "intervalCount">) {
  return {
    amount_off: plan.price - (plan.firstChargePrice ?? Number.NaN),
    currency: plan.currency,
    duration: "once" as const,
    name: plan.interval === "week" && plan.intervalCount !== 4 ? "First payment discount" : "4-week first-time discount",
  };
}

export function buildSubscriptionParams(input: BuildInput): BuiltSubscription {
  const { plan, renewalPlan, couponId, isFirstTime, static: settings } = input;
  const metadata = pickCheckoutLabels(input.checkout, SUBSCRIPTION_CHECKOUT_KEYS);
  metadata.ab_variant = checkoutAbVariant(metadata.ab_variant);
  metadata.funnel_source = checkoutFunnelSource(settings, metadata, plan.category);
  metadata.userId = input.userId;
  metadata.planId = plan.planId;
  metadata.category = PRIMARY_CATEGORY;
  if (settings.origin !== undefined) metadata.origin = settings.origin;
  metadata.plan_type = input.planType;

  const transition = renewalPlan !== undefined && renewalPlan.planId !== plan.planId;
  const firstPrice = plan.firstChargePrice;
  let branch: SubscriptionBranch;
  let fallbackName = "4-week";
  let priceId = plan.stripePriceId;
  let discount = couponId;
  // An explicit coupon leaves the payable total to the invoice.
  let amount: number | null = couponId ? null : plan.price;

  if (transition) {
    branch = plan.interval === "week" && plan.intervalCount === 12 ? "12wk" : "1wk";
    fallbackName = branch === "12wk" ? "12-week" : "1-week trial";
    metadata.transitions_to = renewalPlan.planId;
    // The page shows the lower first payment for a plan that renews into another one too.
    if (!couponId && isFirstTime && firstPrice && firstPrice < plan.price) {
      amount = firstPrice;
      metadata.first_charge = String(firstPrice);
      metadata.regular_price = String(plan.price);
      discount = BRANCH_B_COUPON_ID_TOKEN;
    }
  } else if (couponId) {
    branch = "A";
    metadata.is_first_time = String(isFirstTime);
  } else if (isFirstTime && firstPrice && firstPrice !== plan.price) {
    // The live checkout treats a zero first price as plain pricing.
    amount = firstPrice;
    metadata.is_first_time = "true";
    metadata.first_charge = String(firstPrice);
    metadata.regular_price = String(plan.price);
    if (firstPrice < plan.price) {
      branch = "B";
      discount = BRANCH_B_COUPON_ID_TOKEN;
    } else {
      if (!plan.introStripePriceId) {
        const code = "FLOW_INTRO_PRICE_REQUIRED";
        throw Object.assign(new Error(code), { name: "FlowBuildError", code });
      }
      branch = "C";
      priceId = plan.introStripePriceId;
    }
  } else {
    branch = "D";
    metadata.is_first_time = "false";
  }
  if (couponId) metadata.applied_coupon_id = couponId;

  const brandPrefix = settings.brand ? `${settings.brand} - ` : "";
  const trialDays = input.trialDays ?? 0;
  return {
    createParams: {
      items: [{ price: priceId }],
      description: `${brandPrefix}${plan.name || fallbackName} subscription`,
      ...(discount ? { discounts: [{ coupon: discount }] } : {}),
      ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
      payment_behavior: "default_incomplete",
      payment_settings: {
        ...(transition ? {} : { payment_method_types: input.paypal ? ["card", "link", "paypal"] : ["card", "link"] }),
        save_default_payment_method: "on_subscription",
      },
      expand: ["latest_invoice.confirmation_secret", "pending_setup_intent"],
      metadata,
    },
    branch,
    expectedFirstCharge: { amount: trialDays > 0 ? 0 : amount, currency: plan.currency },
  };
}
