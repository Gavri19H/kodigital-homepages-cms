import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { offerKey } from "./offer";
import { createStripeApi, stripeApiBase } from "./stripe-api";

type Product = DynPaymentOffer["products"][number];

// Stripe charges a recurring add-on by its price ID. The page was drawn from the typed price, which can differ.
export async function withChargedRegular(env: Env, offer: DynPaymentOffer, product: Product): Promise<Product> {
  if (offer.provider !== "stripe" || product.addon_route || product.kind === "one_time" ||
      product.kind === "addon" && !product.renews_into && !product.period) return product;
  try {
    const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), { base: stripeApiBase(env, offer.mode) });
    const price = await api.call<{ unit_amount?: number; currency?: string }>({ method: "GET", path: "/v1/prices/" + encodeURIComponent(product.provider_ref) });
    if (Number.isSafeInteger(price?.unit_amount) && price.currency?.toLowerCase() === offer.currency_display.toLowerCase()) {
      return { ...product, regular_cents: price.unit_amount! };
    }
  } catch { /* An unreadable price can't be compared. */ }
  console.warn("ONE_TAP_PRICE_UNREAD", { offerId: offer.id, productId: product.id });
  return product;
}
