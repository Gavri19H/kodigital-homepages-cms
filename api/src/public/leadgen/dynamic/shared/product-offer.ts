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
  kind: "subscription" | "one_time" | "addon";
  regular_cents: number;
  first_cents?: number;
  renews_into?: string;
  trial_days?: number;
  provider_ref: string;
}

export interface PriceList {
  id: string;
  name: string;
  sale_label_pattern?: string;
  ends_at?: string;
  items: PriceListItem[];
}

export interface PriceListItem {
  product_id: string;
  // Stripe price or coupon ID, or PayPro product or coupon ID.
  provider_ref: string;
}

export interface Code {
  code: string;
  kind: "discount" | "referral";
  price_list_id?: string;
}
