import { PaymentInputError } from "./identity";

export interface ResolvedPlan {
  planId: string;
  name: string;
  category: string;
  price: number;
  firstChargePrice?: number;
  currency: string;
  stripePriceId: string;
  stripeProductId?: string | null; // Undefined until the Stripe price is read.
  introStripePriceId?: string;
  interval: "day" | "week" | "month";
  intervalCount: number;
}

interface RuntimePlan extends Omit<ResolvedPlan, "planId" | "firstChargePrice" | "introStripePriceId"> {
  _id: string;
  type: string;
  firstChargePrice?: number | null;
  metadata?: { intro_stripe_price_id?: string };
  transitionsTo?: string;
  trialDays?: number;
}

const CACHE_TTL_MS = 60_000;
const PLANS_TIMEOUT_MS = 4000;
/** Only a preparation or press has a deadline. After the payment a slow app may take its time. */
export type PlanRead = { deadline?: number; fresh?: boolean; appAddon?: boolean; plans?: Promise<RuntimePlan[]> };
const planCache = new Map<string, { expiresAt: number; plans: RuntimePlan[] }>();

export function clearPlanCache(): void {
  planCache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRuntimePlan(value: unknown): value is RuntimePlan {
  if (!isRecord(value)) return false;
  const { interval, intervalCount, firstChargePrice, metadata } = value;
  return typeof value._id === "string" && typeof value.name === "string" &&
    typeof value.type === "string" && typeof value.category === "string" &&
    (interval === "day" || interval === "week" || interval === "month") &&
    isFiniteNumber(intervalCount) && Number.isInteger(intervalCount) && intervalCount >= 1 &&
    typeof value.currency === "string" && isFiniteNumber(value.price) &&
    (firstChargePrice == null || isFiniteNumber(firstChargePrice)) &&
    typeof value.stripePriceId === "string" &&
    (value.transitionsTo === undefined || typeof value.transitionsTo === "string") &&
    (value.trialDays === undefined || isFiniteNumber(value.trialDays)) &&
    (metadata === undefined || (isRecord(metadata) &&
      (metadata.intro_stripe_price_id === undefined || typeof metadata.intro_stripe_price_id === "string")));
}

async function fetchPlans(base: string, fetchImpl: typeof fetch, { deadline, fresh, appAddon }: PlanRead): Promise<RuntimePlan[]> {
  const cached = !appAddon && planCache.get(base);
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.plans;

  let payload: unknown;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // An app that never answers, or stops halfway through its answer, must not hold the press.
    payload = await Promise.race([
      (async () => {
        const response = await fetchImpl(`${base}/stripe/plans`, { method: "GET", redirect: "manual", signal: controller.signal });
        return response.ok ? await response.json() : undefined;
      })(),
      new Promise<never>((_, reject) => {
        if (deadline === undefined) return;
        timer = setTimeout(() => {
          reject(new Error("The app account did not answer in time"));
          controller.abort();
        }, Math.min(PLANS_TIMEOUT_MS, Math.max(0, deadline - Date.now())));
      }),
    ]);
  } catch (cause) {
    throw new PaymentInputError("PLANS_UPSTREAM", { cause });
  } finally {
    clearTimeout(timer);
  }
  if (!isRecord(payload) || payload.success !== true || !Array.isArray(payload.data)) {
    throw new PaymentInputError("PLANS_UPSTREAM");
  }
  const plans = payload.data.filter(isRuntimePlan);
  if (!appAddon) planCache.set(base, { expiresAt: Date.now() + CACHE_TTL_MS, plans });
  return plans;
}

// A cleared editor field has no App ID. Preserve the exact catalog key when one is set.
export function configuredAppPlanId(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function requirePlanId(value: unknown): string {
  const id = configuredAppPlanId(value);
  if (id === undefined) throw new PaymentInputError("PLAN_NOT_FOUND");
  return id;
}

export async function resolvePlanFromAppAccount(
  appApiBase: string | undefined, appPlanId: string | undefined, fetchImpl: typeof fetch = fetch, press: PlanRead = {},
): Promise<ResolvedPlan> {
  const planId = requirePlanId(appPlanId);
  if (!appApiBase) throw new PaymentInputError("PLANS_UPSTREAM");
  // The first plan and its renewal must come from the same response, even during another press.
  const plans = await (press.plans ??= fetchPlans(appApiBase.replace(/\/+$/u, ""), fetchImpl, press));
  const plan = plans.find(entry => entry._id === planId);
  if (!plan) throw new PaymentInputError("PLAN_NOT_FOUND");
  if (press.appAddon && (
    !Number.isSafeInteger(plan.price) || plan.price < 0 || !/^[A-Za-z]{3}$/u.test(plan.currency) ||
    (plan.trialDays ?? 0) > 0 || (plan.firstChargePrice != null && plan.firstChargePrice !== plan.price)
  )) throw new PaymentInputError("PLANS_UPSTREAM");
  return {
    planId: plan._id,
    name: plan.name,
    category: plan.category,
    price: plan.price,
    firstChargePrice: plan.firstChargePrice ?? undefined,
    currency: plan.currency,
    stripePriceId: plan.stripePriceId,
    introStripePriceId: plan.metadata?.intro_stripe_price_id,
    interval: plan.interval,
    intervalCount: plan.intervalCount,
  };
}

export function resolvePlanFromOffer(product: {
  id: string;
  app_plan_id?: string;
  name: string;
  regular_cents: number;
  first_cents?: number;
  provider_ref: string;
  intro_provider_ref?: string;
  period?: { unit: ResolvedPlan["interval"]; count: number };
}, currency: string): ResolvedPlan {
  return {
    planId: configuredAppPlanId(product.app_plan_id) ?? product.id,
    name: product.name,
    category: "",
    price: product.regular_cents,
    firstChargePrice: product.first_cents,
    currency,
    stripePriceId: product.provider_ref,
    ...(product.intro_provider_ref === undefined ? {} : { introStripePriceId: product.intro_provider_ref }),
    interval: product.period?.unit ?? "week",
    intervalCount: product.period?.count ?? 4,
  };
}
