import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { OfferError, offerKey } from "./offer";
import type { ResolvedPlan } from "./plans";
import { linkPromoCents } from "./promo";
import { createStripeApi, stripeApiBase } from "./stripe-api";

type Product = DynPaymentOffer["products"][number];

const PRICE_READ_TIMEOUT_MS = 5000;

/** One preparation or press reads all its prices before this moment. */
export function priceDeadline(): number {
  return Date.now() + PRICE_READ_TIMEOUT_MS;
}

async function priceReader(env: Env, offer: DynPaymentOffer, deadline: number) {
  const key = await offerKey(env, offer, "stripe_secret_key");
  return <T>(path: string, params?: { expand: string[] }) => createStripeApi(key, {
    base: stripeApiBase(env, offer.mode), timeoutMs: Math.max(0, deadline - Date.now()),
  }).call<T>({ method: "GET", path, params }).catch((cause): never => { throw unread(cause); });
}

// The shopper hears that the price could not be read. Nothing has been charged at this point.
function unread(cause?: unknown) {
  return new OfferError("PLANS_UPSTREAM", 502, { cause });
}

async function listedPrice(read: Awaited<ReturnType<typeof priceReader>>, id: string) {
  const price = await read<{ unit_amount?: number | null; currency?: string; product?: string | { id?: string } }>("/v1/prices/" + encodeURIComponent(id));
  if (typeof price?.unit_amount !== "number" || !Number.isSafeInteger(price.unit_amount) || !price.currency) throw unread();
  return { amount: price.unit_amount, currency: price.currency.toLowerCase(),
    product: typeof price.product === "string" ? price.product : price.product?.id };
}

/** Stripe charges a plan by its price ID. The prices typed on the offer can differ. */
export async function stripePlan(env: Env, offer: DynPaymentOffer, plan: ResolvedPlan, deadline: number): Promise<ResolvedPlan> {
  const read = await priceReader(env, offer, deadline);
  const { amount: price, currency, product: stripeProduct } = await listedPrice(read, plan.stripePriceId);
  let first = plan.firstChargePrice;
  if (first) {
    // A lower first price is taken off by a coupon of our own. A higher one is a price of its own at Stripe.
    const intro = first > price && plan.introStripePriceId ? await listedPrice(read, plan.introStripePriceId) : undefined;
    if ((intro?.currency ?? plan.currency) !== currency) throw unread();
    first = intro?.amount ?? first;
  }
  return { ...plan, price, currency, firstChargePrice: first, stripeProduct };
}

async function afterCoupon(read: Awaited<ReturnType<typeof priceReader>>, coupon: string, regular: number, currency: string, priceId: string, known?: string) {
  const off = await read<{ amount_off?: number | null; percent_off?: number | null; currency?: string | null; applies_to?: { products?: string[] } | null }>(
    "/v1/coupons/" + encodeURIComponent(coupon), { expand: ["applies_to"] });
  const only = off?.applies_to?.products;
  if (only?.length) {
    // Stripe accepts a coupon meant for other products and takes nothing off.
    const product = known ?? (await listedPrice(read, priceId)).product;
    if (!product) throw unread();
    if (!only.includes(product)) return regular;
  }
  if (typeof off?.percent_off === "number") return linkPromoCents(regular, off.percent_off);
  if (!Number.isSafeInteger(off?.amount_off) || off.currency?.toLowerCase() !== currency) throw unread();
  return Math.max(0, regular - off.amount_off!);
}

/** What a listed price really comes to: the coupon off the plan's own price. */
export async function couponTotal(
  env: Env, offer: DynPaymentOffer, coupon: string, plan: ResolvedPlan, deadline: number,
): Promise<number> {
  return afterCoupon(await priceReader(env, offer, deadline), coupon, plan.price, plan.currency, plan.stripePriceId, plan.stripeProduct);
}

/** Bought as a Stripe subscription. Anything else is one payment of the offer's own amount. */
export function isRecurring(product: Product): boolean {
  return product.kind === "subscription" || product.kind === "addon" && !!(product.renews_into || product.period);
}

/** Stripe charges a recurring add-on by its price ID, less its coupon. The typed prices the page was drawn from can differ. */
export async function oneTapCharge(
  env: Env, offer: DynPaymentOffer, product: Product, typed: number, coupon?: string, deadline = priceDeadline(),
): Promise<{ product: Product; amount: number }> {
  if (offer.provider !== "stripe" || product.addon_route || !isRecurring(product)) return { product, amount: typed };
  const read = await priceReader(env, offer, deadline);
  const currency = offer.currency_display.toLowerCase();
  const { amount: regular, currency: charged, product: owner } = await listedPrice(read, product.provider_ref);
  if (charged !== currency) throw unread();
  return { product: { ...product, regular_cents: regular }, amount: coupon ? await afterCoupon(read, coupon, regular, currency, product.provider_ref, owner) : regular };
}
