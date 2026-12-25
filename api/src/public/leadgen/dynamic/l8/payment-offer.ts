import type { Env } from "../../../../env";
import type { DynPaymentOffer } from "../registry";
import type { PriceList, Product } from "../shared/product-offer";
import { chargeUnits } from "../l10/client/money";
import { productPaymentFields } from "./model";
import { loadProductOffer } from "./store";

function catalogId(id: string | undefined): string {
  if (id === undefined) throw new Error("A payment catalog entry is missing its saved ID.");
  return id;
}

export async function readPaymentOffer(db: D1Database, _env: Env, offerId: string, bought = false): Promise<DynPaymentOffer | null> {
  const offer = await loadProductOffer(db, offerId);
  if (!offer || offer.status === "archived" && !bought) return null;

  const productIds = new Map(offer.products.map(product => [product.key, product.id]));
  const { currency, wallets, ltv } = offer.settings;
  const payment = offer.payment_settings;
  const charge = (cents: number) => chargeUnits(cents, currency.code, offer.provider);
  const abVariant = offer.label_settings?.ab_variant_var;
  return {
    id: offerId, name: offer.name, provider: offer.provider, mode: offer.mode,
    currency_display: currency.code, wallets,
    products: offer.products.map((product): Product => ({
      id: catalogId(product.id), name: product.name, kind: product.addon ? "addon" : product.kind,
      regular_cents: charge(product.regular_cents), provider_ref: product.provider_ref,
      ...(product.first_cents !== undefined && { first_cents: charge(product.first_cents) }),
      ...(product.trial_days !== undefined && { trial_days: product.trial_days }),
      ...(product.renews_into !== undefined && { renews_into: catalogId(productIds.get(product.renews_into)) }),
      ...(product.interval.unit !== "once" && { period: { unit: product.interval.unit, count: product.interval.count } }),
      ...productPaymentFields(product),
      ...(product.labels.length && { labels: product.labels }),
    })),
    price_lists: offer.price_lists.map((list): PriceList => ({
      id: catalogId(list.id), key: list.key, name: list.name,
      ...(list.label !== undefined && { sale_label_pattern: list.label }),
      ...(list.ends_at !== undefined && { ends_at: list.ends_at }),
      items: list.items.map(item => ({
        product_id: catalogId(productIds.get(item.product)), provider_ref: item.provider_ref, price_cents: charge(item.price_cents),
      })),
    })),
    payment_settings: {
      ...payment,
      plan_source: payment?.plan_source ?? "offer",
      identity: payment?.identity ?? "email",
      ltv: payment?.ltv ?? { enabled: ltv.enabled, ...(ltv.url !== undefined && { url: ltv.url }) },
    },
    label_settings: offer.label_settings?.static ?? {},
    ...(offer.settings.labels.length && { purchase_labels: offer.settings.labels }),
    forecast: { cache_seconds: ltv.cache_seconds, timeout_ms: ltv.timeout_ms },
    ...(abVariant !== undefined && { ab_variant_var: abVariant }),
  };
}
