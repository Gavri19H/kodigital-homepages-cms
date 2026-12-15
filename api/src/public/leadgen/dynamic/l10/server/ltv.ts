import {
  calculateLtv13Value, deriveModelKey, evaluateLtv13, isLtv13Decimal, isLtv13DeductionRate,
  LTV13_KEYS, regimeOf, validServingJson, type LtvServingJson,
} from "./ltv-value";
import type { ResolvedPlan } from "./plans";

export const DEFAULT_LTV_PUBLICATION_URL =
  "https://move-club-ltv-model.s3.us-east-2.amazonaws.com/segments/current.json";
const PUBLICATION_TTL_MS = 60_000;
const PUBLICATION_TIMEOUT_MS = 1_500;
const MAX_PUBLICATION_CHARS = 131_072;

interface CachedPublication {
  current: LtvServingJson;
  previous?: LtvServingJson;
  expiresAt: number;
}

const publications = new Map<string, CachedPublication>();

export async function readLtvPublication(
  url: string | undefined, fetchImpl: typeof fetch = fetch, version?: string,
  policy?: { cache_seconds: number; timeout_ms: number },
): Promise<LtvServingJson | undefined> {
  try {
    const endpoint = url == null || url === "" ? DEFAULT_LTV_PUBLICATION_URL : url;
    if (typeof endpoint !== "string" || !/^https?:\/\//iu.test(endpoint)) return undefined;
    const ttl = policy ? policy.cache_seconds * 1000 : PUBLICATION_TTL_MS;
    // Offers sharing an endpoint can have different freshness requirements.
    const key = JSON.stringify([endpoint, ttl]);
    let cached = publications.get(key);
    if (!cached || cached.expiresAt <= Date.now()) {
      const signal = AbortSignal.timeout(policy?.timeout_ms ?? PUBLICATION_TIMEOUT_MS);
      const response = await fetchImpl(endpoint, { redirect: "manual", signal });
      if (response.status !== 200) return undefined;
      const body = await response.text();
      signal.throwIfAborted();
      if (body.length > MAX_PUBLICATION_CHARS) return undefined;
      const json: unknown = JSON.parse(body);
      if (!validServingJson(json) || json.status !== "ok") return undefined;

      // An overlapping fetch may have installed the preceding version while this one was reading.
      const latest = publications.get(key);
      const previous = latest?.current.version === json.version ? latest.previous : latest?.current;
      cached = { current: json, previous, expiresAt: Date.now() + ttl };
      publications.set(key, cached);
    }
    if (cached.previous && cached.previous.version === version) return cached.previous;
    return cached.current;
  } catch {
    return undefined;
  }
}

export function ltvEligible(
  plan: ResolvedPlan, settings: { enabled: boolean } | undefined, planSource: "app_account" | "offer",
): boolean {
  return settings?.enabled === true && plan.interval === "week" &&
    (planSource === "offer" || plan.category === "join");
}

interface StampInput {
  json: LtvServingJson;
  plan: ResolvedPlan;
  purchasedAtMs: number;
  currency: string;
}

type Stamp = Record<(typeof LTV13_KEYS)[number], string>;

function checkoutStamp(
  { json, plan, purchasedAtMs, currency }: StampInput, provider: "stripe" | "paypro", firstPaymentAmount: number,
): Stamp | undefined {
  if (plan.interval !== "week" || !/^[a-z]{3}$/iu.test(plan.currency) ||
      typeof currency !== "string" || currency.toUpperCase() !== plan.currency.toUpperCase()) return undefined;
  const purchase = new Date(purchasedAtMs);
  if (!Number.isFinite(purchase.getTime())) return undefined;
  const purchaseDay = purchase.toISOString().slice(0, 10);
  const key = deriveModelKey(
    { planPeriodDays: plan.intervalCount * 7, store: provider }, { firstChargeDate: purchaseDay }, regimeOf(json),
  );
  if (!key) return undefined;
  const evaluated = evaluateLtv13({
    json, modelKey: `${key}|${provider}`, purchaseDay, firstPaymentAmount, currency: plan.currency, provider,
  });
  if (!evaluated) return undefined;
  const stamp = { ...evaluated, ltv13_currency: plan.currency };
  const maxChars = provider === "paypro" ? 200 : 500;
  if (!LTV13_KEYS.every(field => stamp[field].length <= maxChars) ||
      !isLtv13Decimal(stamp.ltv13_value) || !isLtv13Decimal(stamp.ltv13_future_cash_usd) ||
      !isLtv13DeductionRate(stamp.ltv13_deduction_rate) || !isLtv13Decimal(stamp.ltv13_fx_rate_to_usd)) {
    return undefined;
  }
  return stamp;
}

export function buildStripeLtv13Stamp(
  input: StampInput & { chargedAmountCents: number },
): Record<string, string> | undefined {
  const stamp = checkoutStamp(input, "stripe", 0);
  if (!stamp) return undefined;
  try {
    return { ...stamp, ltv13_value: calculateLtv13Value(stamp, input.chargedAmountCents, input.currency) };
  } catch {
    return undefined;
  }
}

export function buildPayProLtv13Attribution(
  input: StampInput & { chargeCents: number },
): Record<string, string> | undefined {
  if (!Number.isSafeInteger(input.chargeCents) || input.chargeCents < 0) return undefined;
  return checkoutStamp(input, "paypro", input.chargeCents / 100);
}

export function ltvDiagnostic(
  reason: string, context: Record<string, unknown>,
): { text: string; context: Record<string, unknown> } {
  return { text: "LTV lookup unavailable for a CMS purchase", context: { ...context, reason } };
}
