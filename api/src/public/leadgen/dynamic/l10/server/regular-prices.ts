import type { Context } from "hono";
import type { Env } from "../../../../../env";
import { couponTotal, priceDeadline, stripePlan } from "./charged-price";
import { checkTicket, couponFor, findProduct, loadPaymentOffer, OfferError, resolveOfferPlan } from "./offer";

export async function regularPrices(c: Context<{ Bindings: Env }>): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    const body = await c.req.json().catch(() => null);
    const ids: unknown = body?.product_ids;
    if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) {
      throw new OfferError("INVALID_PRODUCTS", 400);
    }
    const claims = await checkTicket(c.env, body);
    const offer = await loadPaymentOffer(c.env, claims.o);
    if (offer.provider !== "stripe") throw new OfferError("PROVIDER_UNSUPPORTED", 400);
    const products = ids.map(id => {
      const product = findProduct(offer, id);
      if (product.kind !== "subscription" || product.addon_route) throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
      return product;
    });

    const deadline = priceDeadline();
    const prices = await Promise.allSettled(products.map(async product => {
      let plan = await resolveOfferPlan(c.env, offer, product, { deadline });
      if (offer.payment_settings?.plan_source !== "app_account") {
        plan = await stripePlan(c.env, offer, { ...plan, firstChargePrice: undefined }, deadline);
      }
      const coupon = couponFor(offer, body.price_list_id, product.id);
      const amount = coupon ? (await couponTotal(c.env, offer, coupon, plan, deadline)).amount : plan.price;
      return [product.id, { amount, currency: plan.currency, ...(coupon && { regular: plan.price }) }] as const;
    }));
    return Response.json(Object.fromEntries(prices.flatMap(price => price.status === "fulfilled" ? [price.value] : [])), { headers });
  } catch (error) {
    return Response.json({}, { headers, status: error instanceof OfferError ? error.status : 502 });
  }
}
