import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { OfferError, offerKey } from "./offer";
import { createStripeApi, stripeApiBase } from "./stripe-api";

type Product = DynPaymentOffer["products"][number];

// Stripe charges a recurring add-on by its price ID, less its coupon. The page was drawn from typed prices, which can differ.
export async function oneTapCharge(env: Env, offer: DynPaymentOffer, product: Product, shown: number, coupon?: string): Promise<{ product: Product; amount: number }> {
  if (offer.provider !== "stripe" || product.addon_route || product.kind === "one_time" ||
      product.kind === "addon" && !product.renews_into && !product.period) return { product, amount: shown };
  const unread = (cause?: unknown) => new OfferError("ONE_TAP_PRICE_UNREAD", 503, { cause });
  const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), { base: stripeApiBase(env, offer.mode) });
  const read = <T>(path: string) => api.call<T>({ method: "GET", path }).catch((cause): never => { throw unread(cause); });
  const currency = offer.currency_display.toLowerCase();
  const price = await read<{ unit_amount?: number; currency?: string }>("/v1/prices/" + encodeURIComponent(product.provider_ref));
  if (!Number.isSafeInteger(price?.unit_amount) || price.currency?.toLowerCase() !== currency) throw unread();
  const regular = price.unit_amount!;
  const charged = { ...product, regular_cents: regular };
  if (!coupon) return { product: charged, amount: shown === product.regular_cents ? regular : shown };
  const off = await read<{ amount_off?: number | null; percent_off?: number | null; currency?: string | null }>("/v1/coupons/" + encodeURIComponent(coupon));
  if (typeof off?.percent_off === "number") return { product: charged, amount: regular - Math.round(regular * off.percent_off / 100) };
  if (!Number.isSafeInteger(off?.amount_off) || off.currency?.toLowerCase() !== currency) throw unread();
  return { product: charged, amount: Math.max(0, regular - off.amount_off!) };
}
