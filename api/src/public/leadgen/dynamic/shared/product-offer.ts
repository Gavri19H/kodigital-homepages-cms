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
