import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { OfferError, offerKey } from "./offer";
import type { ResolvedPlan } from "./plans";
import { createStripeApi, stripeApiBase } from "./stripe-api";

type Product = DynPaymentOffer["products"][number];

const PRICE_READ_TIMEOUT_MS = 5000;

async function priceReader(env: Env, offer: DynPaymentOffer) {
  const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), {
    base: stripeApiBase(env, offer.mode), timeoutMs: PRICE_READ_TIMEOUT_MS,
  });
  return <T>(path: string) => api.call<T>({ method: "GET", path }).catch((cause): never => { throw unread(cause); });
}

// The shopper hears that the price could not be read. Nothing has been charged at this point.
function unread(cause?: unknown) {
  return new OfferError("PLANS_UPSTREAM", 502, { cause });
}

async function listedPrice(read: Awaited<ReturnType<typeof priceReader>>, id: string) {
  const price = await read<{ unit_amount?: number | null; currency?: string }>("/v1/prices/" + encodeURIComponent(id));
  if (typeof price?.unit_amount !== "number" || !Number.isSafeInteger(price.unit_amount) || !price.currency) throw unread();
  return { amount: price.unit_amount, currency: price.currency.toLowerCase() };
}

/** Stripe charges a plan by its price ID. The prices typed on the offer can differ. */
export async function stripePlan(env: Env, offer: DynPaymentOffer, plan: ResolvedPlan): Promise<ResolvedPlan> {
  const read = await priceReader(env, offer);
  const { amount: price, currency } = await listedPrice(read, plan.stripePriceId);
  let first = plan.firstChargePrice;
  if (first) {
    // A lower first price is taken off by a coupon of our own. A higher one is a price of its own at Stripe.
    const intro = first > price && plan.introStripePriceId ? await listedPrice(read, plan.introStripePriceId) : undefined;
    if ((intro?.currency ?? plan.currency) !== currency) throw unread();
    first = intro?.amount ?? first;
  }
  return { ...plan, price, currency, firstChargePrice: first };
}

async function afterCoupon(read: Awaited<ReturnType<typeof priceReader>>, coupon: string, regular: number, currency: string) {
  const off = await read<{ amount_off?: number | null; percent_off?: number | null; currency?: string | null }>(
    "/v1/coupons/" + encodeURIComponent(coupon));
  if (typeof off?.percent_off === "number") return regular - Math.round(regular * off.percent_off / 100);
  if (!Number.isSafeInteger(off?.amount_off) || off.currency?.toLowerCase() !== currency) throw unread();
  return Math.max(0, regular - off.amount_off!);
}

/** What a listed price really comes to: the coupon off the plan's own price. */
export async function couponTotal(env: Env, offer: DynPaymentOffer, coupon: string, regular: number, currency: string): Promise<number> {
  return afterCoupon(await priceReader(env, offer), coupon, regular, currency);
}

/** Stripe charges a recurring add-on by its price ID, less its coupon. The typed prices the page was drawn from can differ. */
export async function oneTapCharge(
  env: Env, offer: DynPaymentOffer, product: Product, typed: number, coupon?: string,
): Promise<{ product: Product; amount: number }> {
  if (offer.provider !== "stripe" || product.addon_route || product.kind === "one_time" ||
      product.kind === "addon" && !product.renews_into && !product.period) return { product, amount: typed };
  const read = await priceReader(env, offer);
  const currency = offer.currency_display.toLowerCase();
  const { amount: regular, currency: charged } = await listedPrice(read, product.provider_ref);
  if (charged !== currency) throw unread();
  return { product: { ...product, regular_cents: regular }, amount: coupon ? await afterCoupon(read, coupon, regular, currency) : regular };
}
