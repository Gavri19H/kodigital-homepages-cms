import { readEnvSecret, type Env } from "../../../../../env";
import { productOfferKeyGet, VaultError } from "../../../../../leadgen/dyn-vault";
import { dynProductOfferReader, type DynPaymentOffer } from "../../registry";
import type { Product } from "../../shared/product-offer";
import { base64UrlDecode } from "../../shared/test-visit";
import { testVisitSecret, verifyTestToken } from "../../shared/test-visit-server";
import { linkPromoItem } from "./promo";
import { configuredAppPlanId, requirePlanId, resolvePlanFromAppAccount, resolvePlanFromOffer, type PlanRead, type ResolvedPlan } from "./plans";

export class OfferError extends Error {
  constructor(readonly code: string, readonly status: number, options?: ErrorOptions) {
    super(code, options);
    this.name = "OfferError";
  }
}

export async function loadPaymentOffer(env: Env, offerId: string): Promise<DynPaymentOffer> {
  const offer = await dynProductOfferReader()?.read(env.DB, env, offerId);
  if (!offer) throw new OfferError("OFFER_NOT_FOUND", 404);
  return offer;
}

type KeySlot = "stripe_secret_key" | "stripe_publishable_key" | "paypro_secret_key" | "paypro_signing_key" | "app_internal_key";

// RULING C-32: the key for the offer's current mode ("<mode>_<slot>"), else the shared key (productOfferKeyGet).
export async function offerKey(env: Env, offer: DynPaymentOffer, slot: KeySlot): Promise<string> {
  try {
    const key = await productOfferKeyGet(env.DB, env, offer.id, slot, offer.mode);
    if (key) return key;
  } catch (error) {
    if (!(error instanceof VaultError && error.status === 503)) throw error;
  }
  throw new OfferError("OFFER_KEYS_MISSING", 503);
}

export interface OfferTicketClaims {
  o: string;
  q: string;
  v: string;
  pl: string[];
  t: boolean;
  f?: boolean;
  exp: number;
}

function validClaims(value: unknown, nowSec: number): value is OfferTicketClaims {
  if (!value || typeof value !== "object") return false;
  return "o" in value && typeof value.o === "string" && value.o.length > 0 &&
    "q" in value && typeof value.q === "string" && value.q.length > 0 &&
    "v" in value && typeof value.v === "string" && value.v.length > 0 &&
    "pl" in value && Array.isArray(value.pl) && value.pl.every(id => typeof id === "string" && id.length > 0) &&
    "t" in value && typeof value.t === "boolean" &&
    (!("f" in value) || typeof value.f === "boolean") &&
    "exp" in value && typeof value.exp === "number" && Number.isSafeInteger(value.exp) &&
    value.exp > nowSec && value.exp <= nowSec + 2 * 60 * 60;
}

export async function verifyOfferTicket(env: Env, ticket: string, nowSec: number): Promise<OfferTicketClaims | null> {
  const secret = readEnvSecret(env, "LEADGEN_CONFIG_SIGNING_KEY");
  if (!secret || typeof ticket !== "string") return null;
  const [payload, signature, extra] = ticket.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const utf8 = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", utf8.encode("dynfunnel-offer-ticket-v1:" + secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), utf8.encode(payload))) return null;
    // The shared decoder checks canonical unpadded base64url for both segments.
    const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(base64UrlDecode(payload));
    const claims: unknown = JSON.parse(json);
    return validClaims(claims, nowSec) ? claims : null;
  } catch {
    return null;
  }
}

export async function checkTicket(env: Env, body: {
  ticket?: unknown; quote_id?: unknown; offer_id?: unknown; price_list_id?: unknown;
}): Promise<OfferTicketClaims> {
  const claims = typeof body.ticket === "string"
    ? await verifyOfferTicket(env, body.ticket, Math.floor(Date.now() / 1000))
    : null;
  if (!claims || claims.o !== body.offer_id || claims.q !== body.quote_id) {
    throw new OfferError("OFFER_TICKET_INVALID", 403);
  }
  if (body.price_list_id !== undefined &&
      (typeof body.price_list_id !== "string" || !claims.pl.includes(body.price_list_id))) {
    throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
  }
  return claims;
}

export function findProduct(offer: DynPaymentOffer, productId: string): Product {
  const product = offer.products.find(entry => entry.id === productId);
  if (!product) throw new OfferError("PRODUCT_NOT_FOUND", 404);
  // PayPro mint and saved-card add-ons can charge without resolving a pricing plan.
  const recurring = product.kind === "subscription" || (product.kind === "addon" && (product.period || product.renews_into));
  const settings = offer.payment_settings;
  if (recurring && (settings?.identity === "app_account" || settings?.plan_source === "app_account")) {
    requirePlanId(product.app_plan_id);
  }
  return product;
}

export async function cardFallback(env: Env, offer: DynPaymentOffer, product: Product) {
  const id = offer.payment_settings?.fallback_offer_id;
  const planId = configuredAppPlanId(product.app_plan_id);
  if (offer.provider !== "paypro" || !id || planId === undefined) return;
  try {
    const fallback = await loadPaymentOffer(env, id);
    if (fallback.id !== id || fallback.provider !== "stripe") return;
    const match = fallback.products.find(entry => entry.app_plan_id === planId);
    if (match) return { offer: fallback, product: match };
  } catch (error) {
    if (!(error instanceof OfferError && error.code === "OFFER_NOT_FOUND")) throw error;
  }
}

// A signed link promotion list exists only in the offer ticket (see ./promo).
export function listItemFor(offer: DynPaymentOffer, priceListId: string | undefined, productId: string) {
  return offer.price_lists.find(list => list.id === priceListId)?.items.find(item => item.product_id === productId)
    ?? linkPromoItem(offer, priceListId, productId);
}

export function couponFor(offer: DynPaymentOffer, priceListId: string | undefined, productId: string): string | undefined {
  return listItemFor(offer, priceListId, productId)?.provider_ref;
}

export async function resolveOfferPlan(_env: Env, offer: DynPaymentOffer, product: Product, press?: PlanRead): Promise<ResolvedPlan> {
  const settings = offer.payment_settings;
  if (settings?.plan_source === "app_account") {
    return resolvePlanFromAppAccount(settings.app_api_base, product.app_plan_id, fetch, press);
  }
  if (settings?.identity === "app_account") requirePlanId(product.app_plan_id);
  return resolvePlanFromOffer({ ...product, name: product.name ?? product.id }, offer.currency_display.toLowerCase());
}

export async function readTestFlag(env: Env, request: Request, quoteId: number): Promise<boolean> {
  const token = request.headers.get("x-lg-test");
  if (!token) return false;
  const secret = await testVisitSecret(env);
  if (!secret) return false;
  const claims = await verifyTestToken(secret, token, Math.floor(Date.now() / 1000));
  return claims?.q === quoteId && claims.test === true;
}
