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
  return <T>(path: string) => createStripeApi(key, {
    base: stripeApiBase(env, offer.mode), timeoutMs: Math.max(0, deadline - Date.now()),
  }).call<T>({ method: "GET", path }).catch((cause): never => { throw unread(cause); });
}

// The shopper hears that the price could not be read. Nothing has been charged at this point.
function unread(cause?: unknown) {
  return new OfferError("PLANS_UPSTREAM", 502, { cause });
}

type StripePrice = { unit_amount?: number | null; currency?: string; product?: string | { id?: string } };

function productId(price: StripePrice) {
  const id = typeof price?.product === "string" ? price.product : price?.product?.id;
  return typeof id === "string" && id ? id : null;
}

async function listedPrice(read: Awaited<ReturnType<typeof priceReader>>, id: string) {
  const price = await read<StripePrice>("/v1/prices/" + encodeURIComponent(id));
  if (typeof price?.unit_amount !== "number" || !Number.isSafeInteger(price.unit_amount) || !price.currency) throw unread();
  return { amount: price.unit_amount, currency: price.currency.toLowerCase(), stripeProductId: productId(price) };
}

/** Stripe charges a plan by its price ID. The prices typed on the offer can differ. */
export async function stripePlan(env: Env, offer: DynPaymentOffer, plan: ResolvedPlan, deadline: number): Promise<ResolvedPlan> {
  const read = await priceReader(env, offer, deadline);
  const { amount: price, currency, stripeProductId } = await listedPrice(read, plan.stripePriceId);
  let first = plan.firstChargePrice;
  if (first) {
    // A lower first price is taken off by a coupon of our own. A higher one is a price of its own at Stripe.
    const intro = first > price && plan.introStripePriceId ? await listedPrice(read, plan.introStripePriceId) : undefined;
    if ((intro?.currency ?? plan.currency) !== currency) throw unread();
    first = intro?.amount ?? first;
  }
  return { ...plan, price, currency, stripeProductId, firstChargePrice: first };
}

type PriceReader = Awaited<ReturnType<typeof priceReader>>;

function readCoupon(read: PriceReader, coupon: string) {
  return read<{
    valid?: boolean; duration?: string; duration_in_months?: number | null;
    amount_off?: number | null; percent_off?: number | null; currency?: string | null;
    applies_to?: { products: string[] } | null;
  }>("/v1/coupons/" + encodeURIComponent(coupon) + "?expand[]=applies_to");
}

type Coupon = Awaited<ReturnType<typeof readCoupon>>;

function coversFourWeeks(off: Coupon) {
  if (off.duration === "forever") return true;
  const months = off.duration_in_months;
  if (off.duration !== "repeating" || !months || !Number.isSafeInteger(months) || months < 1) return false;
  const now = new Date();
  const end = new Date(now);
  // Clamp to the last day of the target month instead of rolling into the next one.
  end.setUTCMonth(now.getUTCMonth() + months + 1, 0);
  end.setUTCDate(Math.min(now.getUTCDate(), end.getUTCDate()));
  return now.getTime() + 28 * 86400000 < end.getTime();
}

async function afterCoupon(
  read: PriceReader, off: Coupon,
  { price: regular, currency, stripePriceId, stripeProductId }: Pick<ResolvedPlan, "price" | "currency" | "stripePriceId" | "stripeProductId">,
) {
  if (off?.applies_to) {
    const { products } = off.applies_to;
    if (!Array.isArray(products) || products.some(id => typeof id !== "string" || !id)) throw unread();
    if (products.length) {
      // App plans already carry the amount, but only Stripe knows the product.
      if (stripeProductId === undefined) {
        stripeProductId = productId(await read<StripePrice>("/v1/prices/" + encodeURIComponent(stripePriceId)));
      }
      if (!stripeProductId) throw unread();
      if (!products.includes(stripeProductId)) return undefined;
    }
  }
  if (typeof off?.percent_off === "number") return linkPromoCents(regular, off.percent_off);
  if (!Number.isSafeInteger(off?.amount_off) || off.currency?.toLowerCase() !== currency) throw unread();
  return Math.max(0, regular - off.amount_off!);
}

/** What a listed price really comes to: the coupon off the plan's own price. */
export async function couponTotal(
  env: Env, offer: DynPaymentOffer, coupon: string, plan: ResolvedPlan, deadline: number, checkout = true,
) {
  const read = await priceReader(env, offer, deadline);
  const off = await readCoupon(read, coupon);
  if (checkout && off?.valid === false) return { valid: false, amount: plan.price, coversRenewal: false, forever: false };
  const amount = await afterCoupon(read, off, plan);
  const applies = checkout && amount !== undefined;
  return { valid: true, amount: amount ?? plan.price, coversRenewal: applies && coversFourWeeks(off), forever: applies && off.duration === "forever" };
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
  const { amount: regular, currency: charged, stripeProductId } = await listedPrice(read, product.provider_ref);
  if (charged !== currency) throw unread();
  const amount = coupon ? await afterCoupon(read, await readCoupon(read, coupon), {
    price: regular, currency, stripePriceId: product.provider_ref, stripeProductId,
  }) ?? regular : regular;
  return { product: { ...product, regular_cents: regular }, amount };
}
