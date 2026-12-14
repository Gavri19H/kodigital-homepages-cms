export const CUSTOMER_CHECKOUT_KEYS = [
  "funnel_source",
  "site_host",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

export const SUBSCRIPTION_CHECKOUT_KEYS = [
  ...CUSTOMER_CHECKOUT_KEYS,
  "ab_variant",
  "pricing_mode",
  "pricing_tier",
  "pricing_band",
  "cp_score",
  "vp_score",
  "ltv13_value",
  "ltv13_version",
  "ltv13_model",
  "ltv13_future_cash_usd",
  "ltv13_deduction_rate",
  "ltv13_fx_rate_to_usd",
  "ltv13_currency",
  "card_funding",
  "fbp",
  "fbc",
  "tiktok_event_id",
  "ttclid",
  "pinterest_event_id",
] as const;

export const PAYMENT_INTENT_KEYS = ["ab_variant", "funnel_source", "site_host"] as const;
export const PRIMARY_CATEGORY = "primary";
export const METADATA_VALUE_MAX_CHARS = 500;

export function checkoutFunnelSource(settings: Record<string, string>, checkout: Record<string, unknown>, planCategory?: string): string {
  const configured = settings.funnel_source?.trim();
  if (configured) return configured;
  const raw = checkout.funnel_source;
  const source = (typeof raw === "string" && raw.trim()) || "join";
  if (planCategory === undefined) return source;
  const name = source.toLowerCase();
  if (/join4|joinv4|v4-funnel/u.test(name)) return "joinv4";
  if (name === "join" || name === "aaron" || /join-funnel|aaron-es/u.test(name)) return "join";
  if (name.includes("magic")) return "magic";
  if (/walkmore|walk-es|move-club/u.test(name)) return "walkmore";
  return planCategory === "walkmore" || planCategory === "join" ? planCategory : source;
}

export function checkoutAbVariant(raw: unknown): string {
  const variant = typeof raw === "string" && raw.trim();
  return variant === "control" || variant === "twelve_default" ? variant : "unset";
}

export function pickCheckoutLabels(raw: Record<string, unknown>, keys: readonly string[]): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "string") continue;
    // The 500-code-unit cutoff can split a UTF-16 surrogate pair.
    const trimmed = key.startsWith("utm_")
      ? value.trimStart().slice(0, METADATA_VALUE_MAX_CHARS).replace(/[\uD800-\uDBFF]$/u, "").trimEnd()
      : value.trim();
    if (trimmed) labels[key] = trimmed;
  }
  return labels;
}

export function customerMetadata(input: {
  userId?: string;
  static: Record<string, string>;
  checkout: Record<string, string>;
  termsAcceptedAt?: string;
  clientIp?: string;
}): Record<string, string> {
  const { checkout, static: settings, userId, termsAcceptedAt, clientIp } = input;
  const labels: Record<string, string> = {};
  for (const key of CUSTOMER_CHECKOUT_KEYS) {
    const value = key === "funnel_source" ? checkoutFunnelSource(settings, checkout) : checkout[key];
    if (value !== undefined) labels[key] = value;
  }
  if (userId !== undefined) labels.userId = userId;
  if (settings.appPlatform !== undefined) labels.appPlatform = settings.appPlatform;
  if (settings.origin !== undefined) labels.origin = settings.origin;
  if (termsAcceptedAt !== undefined) labels.termsAcceptedAt = termsAcceptedAt;
  if (clientIp !== undefined) labels.signupIp = clientIp;
  return labels;
}

export function paymentIntentMetadata(subscriptionMetadata: Record<string, string>): Record<string, string> {
  const { ab_variant } = subscriptionMetadata;
  if (ab_variant !== "control" && ab_variant !== "twelve_default" && ab_variant !== "unset") {
    const code = "ANALYTICS_METADATA_INVALID";
    throw Object.assign(new Error(code), { name: "AnalyticsStampError", code });
  }
  // The offer chooses its funnel source. Copy the value recorded on the subscription.
  const labels: Record<string, string> = {};
  for (const key of PAYMENT_INTENT_KEYS) {
    const value = key === "funnel_source" ? checkoutFunnelSource({}, subscriptionMetadata) : subscriptionMetadata[key];
    if (value) labels[key] = value;
  }
  return labels;
}

// Metadata is additive. Configuration must never replace a purchase identity,
// a server-calculated value or a retry marker (including on guest purchases).
export function purchaseMetadata(
  offer: import("../../registry").DynPaymentOffer, product: import("../../shared/product-offer").Product,
  target: "customer" | "subscription" | "payment", facts: Record<string, string | undefined>, system: Record<string, string>,
): Record<string, string> {
  const result = { ...system };
  function add(name: string, value: string | undefined) {
    if (!value || !/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(name) || name in result ||
        /^(?:ltv13_|userId$|planId$|attempt|category$|origin$|appPlatform$|discountPercent$|signupIp$|termsAcceptedAt$)/i.test(name) ||
        Object.keys(result).length >= 50) return;
    result[name] = value.slice(0, METADATA_VALUE_MAX_CHARS).replace(/[\uD800-\uDBFF]$/u, "");
  }
  if (target !== "customer") for (const { name, text } of product.labels ?? []) add(name, text);
  for (const label of offer.purchase_labels ?? []) {
    if (label.on.includes(target)) add(label.name, "text" in label.source ? label.source.text : facts[label.source.fact]);
  }
  return result;
}
