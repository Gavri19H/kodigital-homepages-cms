export interface ProductOffer {
  id: string;
  name: string;
  provider: "stripe" | "paypro";
  mode: "test" | "live";
  currency_display: string;
  label_settings: Record<string, unknown>;
}

export interface Product {
  id: string;
  name?: string;
  kind: "subscription" | "one_time" | "addon";
  regular_cents: number;
  labels?: { name: string; text: string }[];
  first_cents?: number;
  renews_into?: string;
  trial_days?: number;
  provider_ref: string;
  /** Provider ID for a separate introductory price (Stripe Price ID). */
  intro_provider_ref?: string;
  app_plan_id?: string;
  period?: { unit: "day" | "week" | "month"; count: number };
  addon_route?: "special" | "feature_unlock";
  paypro_variant?: string;
  plan_type_label?: string;
}

type PlanTypeProduct = Pick<Product, "kind" | "renews_into" | "plan_type_label" | "period"> & {
  id?: string;
  key?: string;
  addon?: boolean;
  interval?: { unit: "week" | "month" | "once"; count: number };
};

export function planTypeOf(product: PlanTypeProduct, interval = product.interval ?? product.period): string {
  if (product.plan_type_label !== undefined) return product.plan_type_label;
  const kind = product.addon ? "addon" : product.kind;
  const { unit, count } = interval ?? {};
  if (kind !== "subscription" || unit === "once" || unit === undefined || count === undefined) return kind;

  // Renewals use catalogue keys in storage. The payment reader translates both references to public IDs.
  const reference = product.key ?? product.id;
  if (unit === "week" && count === 1 && product.renews_into && product.renews_into !== reference) return "1_week_trial";
  return `${count}_${unit}`;
}

export interface PriceList {
  id: string;
  // Stable list key chosen by the operator (L8); payment matches a fallback offer's list by it.
  key?: string;
  name: string;
  sale_label_pattern?: string;
  ends_at?: string;
  items: PriceListItem[];
}

export interface PriceListItem {
  product_id: string;
  // Stripe price or coupon ID, or PayPro product or coupon ID.
  provider_ref: string;
  price_cents?: number;
}

export interface Code {
  code: string;
  kind: "discount" | "referral";
  price_list_id?: string;
}
