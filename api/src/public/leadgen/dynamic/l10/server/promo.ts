import type { Env } from "../../../../../env";
import { productOfferKeyGet } from "../../../../../leadgen/dyn-vault";
import type { DynPaymentOffer } from "../../registry";
import { createStripeApi, stripeApiBase } from "./stripe-api";

// A Stripe promotion code from the link becomes one signed code price list.
// Its ID carries the percentage and coupon, so the offer ticket authorizes both.
// Saved list keys use only [a-z0-9_] and saved IDs start with "lgpr_".
export const LINK_PROMO_LIST_KEY = "link-promo";
const LINK_PROMO_ID_PREFIX = "link-promo:";

export type LinkPromo = { code: string; name: string; coupon: string; percent: number };

export function linkPromoListId(promo: Pick<LinkPromo, "coupon" | "percent">): string {
  return LINK_PROMO_ID_PREFIX + promo.percent + ":" + promo.coupon;
}

function validPercent(percent: number): boolean {
  return Number.isFinite(percent) && percent > 0 && percent <= 100;
}

export function parseLinkPromoListId(id: unknown): Pick<LinkPromo, "coupon" | "percent"> | undefined {
  if (typeof id !== "string" || !id.startsWith(LINK_PROMO_ID_PREFIX)) return;
  const rest = id.slice(LINK_PROMO_ID_PREFIX.length);
  const split = rest.indexOf(":");
  const percent = Number(rest.slice(0, split));
  const coupon = rest.slice(split + 1);
  if (split < 1 || !validPercent(percent) || !coupon) return;
  return { coupon, percent };
}

// What a percentage coupon leaves. Stripe rounds the discount half up to the smallest unit, so 50% off 24.99 leaves 12.49.
// Percentages have two decimals. Whole numbers up to the one division keep an exact half exact.
export function linkPromoCents(regularCents: number, percent: number): number {
  return regularCents - Math.round(regularCents * Math.round(percent * 100) / 10_000);
}

// The promotion applies to plans only, like the live funnel.
export function linkPromoItem(offer: DynPaymentOffer, priceListId: string | undefined, productId: string) {
  const promo = parseLinkPromoListId(priceListId);
  const product = promo && offer.provider === "stripe" ? offer.products.find(entry => entry.id === productId) : undefined;
  if (!promo || !product || product.kind !== "subscription") return;
  return { product_id: product.id, provider_ref: promo.coupon, price_cents: linkPromoCents(product.regular_cents, promo.percent) };
}

type StripeCoupon = { id?: unknown; percent_off?: unknown; name?: unknown };
type StripePromotionCode = {
  code?: unknown; active?: unknown; expires_at?: unknown; max_redemptions?: unknown; times_redeemed?: unknown;
  customer?: unknown; metadata?: Record<string, unknown> | null;
  promotion?: { type?: unknown; coupon?: unknown } | null; coupon?: unknown;
};

// Mirrors the live lookup (move-club-backend validatePromo.ts:35-75) and the live
// rule that a code applies only with a coupon and a percentage above zero (controller.ts:1834).
// Share brief lookup results within this worker only. Scope them to the offer and mode.
type Lookup = { until: number; result: Promise<LinkPromo | undefined> };
const recent = new WeakMap<Env["DB"], Map<string, Lookup>>();

export function lookupLinkPromo(
  env: Env, offer: { id: string; mode: "test" | "live" }, code: string, nowSec: number,
): Promise<LinkPromo | undefined> {
  if (!code.trim() || code.length > 200) return Promise.resolve(undefined);
  let cache = recent.get(env.DB);
  if (!cache) recent.set(env.DB, cache = new Map());
  const id = JSON.stringify([offer.id, offer.mode, code]);
  const hit = cache.get(id);
  if (hit && hit.until > nowSec) return hit.result;
  cache.delete(id);
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  const entry: Lookup = { until: nowSec + 30, result: fetchPromo(env, offer, code, nowSec, until => {
    entry.until = Math.min(entry.until, until);
  }) };
  cache.set(id, entry);
  return entry.result;
}

// A code limited to one customer is not applied: the buyer is unknown when prices load.
async function fetchPromo(
  env: Env, offer: { id: string; mode: "test" | "live" }, code: string, nowSec: number, expire: (until: number) => void,
): Promise<LinkPromo | undefined> {
  try {
    // RULING C-32: the offer's key for its current mode, else the shared key.
    const key = await productOfferKeyGet(env.DB, env, offer.id, "stripe_secret_key", offer.mode);
    if (!key) return;
    const api = createStripeApi(key, { base: stripeApiBase(env, offer.mode), timeoutMs: 5000 });
    const found = await api.call<{ data?: StripePromotionCode[] }>({
      method: "GET", path: "/v1/promotion_codes", params: { code, limit: 1 },
    });
    const promo = found?.data?.[0];
    if (!promo || promo.active !== true || promo.customer) return;
    if (typeof promo.expires_at === "number") {
      if (promo.expires_at < nowSec) return;
      expire(promo.expires_at);
    }
    // Redemption limits must be rechecked on the next visit.
    if (promo.max_redemptions) expire(nowSec);
    if (typeof promo.max_redemptions === "number" && promo.max_redemptions > 0 &&
        typeof promo.times_redeemed === "number" && promo.times_redeemed >= promo.max_redemptions) return;
    let coupon: StripeCoupon | undefined;
    const ref = promo.promotion?.type === "coupon" ? promo.promotion.coupon : promo.coupon;
    if (typeof ref === "string" && ref) {
      coupon = await api.call<StripeCoupon>({ method: "GET", path: "/v1/coupons/" + encodeURIComponent(ref) });
    } else if (ref && typeof ref === "object") coupon = ref as StripeCoupon;
    if (typeof coupon?.id !== "string" || !coupon.id) return;
    let percent = typeof coupon.percent_off === "number" ? coupon.percent_off : 0;
    if (!percent) percent = Number(promo.metadata?.discountPercent) || 0;
    if (!validPercent(percent)) return;
    const name = typeof coupon.name === "string" && coupon.name ? coupon.name : typeof promo.code === "string" ? promo.code : code;
    return { code, name, coupon: coupon.id, percent };
  } catch {
    // The visitor still receives the offer at its other prices.
    return;
  }
}
