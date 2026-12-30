import { stripeAttribution } from "../shared/stripe-attribution";
import { LTV13_KEYS } from "./ltv-value";
import type { Context } from "hono";
import { serialize } from "hono/utils/cookie";
import { postDynAlert } from "../../../../../admin/leadgen/dynamic/slack";
import { readEnvSecret, type Env } from "../../../../../env";
import { safeErrorName } from "../../../../../safety/safe-error";
import { parseSectionComponents, sectionDynPartId } from "../../../config-dto";
import { flattenComponents, type DynamicComponentNode } from "../../../components/content-schema";
import { saleIsOver } from "../../l8/resolve";
import { readCookie } from "../../../../listicle/experiment-pick";
import { loadProductOffer } from "../../l8/store";
import { LG_DYN_PACKS } from "../../packs.generated";
import type { DynPaymentOffer } from "../../registry";
import { planTypeOf, type Product } from "../../shared/product-offer";
import { base64UrlDecode, base64UrlEncode } from "../../shared/test-visit";
import {
  firstAcquisitionFromSubscriptions, isFirstTimeFromList, listCustomerSubscriptions, matchesFailedCreate, selectFailedCreateMatch,
  type StripeSubscriptionLike,
} from "./first-time";
import { ATTEMPT_MARKER_KEY, buildOneTimeIntroCoupon, buildSubscriptionParams, type BuildInput, type SubscriptionBranch } from "./flows";
import { couponTotal, oneTapCharge, priceDeadline, stripePlan } from "./charged-price";
import { checkCardAccount, PaymentInputError, purchaseLockKey, resolveBuyer } from "./identity";
import { purchaseMetadata, checkoutFunnelSource, customerMetadata, METADATA_VALUE_MAX_CHARS, pickCheckoutLabels, PRIMARY_CATEGORY, SUBSCRIPTION_CHECKOUT_KEYS } from "./labels";
import {
  cardFallback, checkTicket, couponFor, findProduct, listItemFor, loadPaymentOffer, OfferError, offerKey, readTestFlag, resolveOfferPlan,
} from "./offer";
import { configuredAppPlanId, requirePlanId, resolvePlanFromAppAccount } from "./plans";
import { createAttempt, PayLockBusyError, updateAttempt, withVisitorLock, type BuyerPage, type PayAttempt, type PurchaseReport } from "./store";
import {
  createStripeApi, StripeApiError, stripeApiBase, stripeCauseAudit, stripeCreateRetryKind, stripeCreateWithLegacyMetadata, stripePaypalNotActive,
  stripeReplayWindowOpen,
  type LegacyStripeMetadata, type StripeApi, type StripeCall, type StripeCauseAudit,
} from "./stripe-api";

type PaymentContext = Context<{ Bindings: Env }>;
const UUID_V4 = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/iu;
const ISO_8601 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/u;
export const PAYMENT_SECRET = /^(pi_[A-Za-z0-9_]+)_secret_[A-Za-z0-9_]+$/u;
const SUBSCRIPTION_REQUEST_EVENT = "subscription_request";
const selectionMessage = "Checkout is unavailable for this selection. Please go back and choose your plan again.";
const shopperMessages: Record<string, string> = {
  ACCOUNT_MISSING: "Please sign in before checking out.",
  ACCOUNT_INVALID: "We couldn't verify your sign-in. Please sign in again before checking out.",
  ACCOUNT_UNAVAILABLE: "We couldn't verify your account. Please try again.",
  PLAN_NOT_FOUND: "This membership plan is no longer available. Please choose another plan.",
  PLAN_TYPE_UNSUPPORTED: "This membership plan is not available. Please choose another plan.",
  PLANS_UPSTREAM: "We couldn't load this plan's price, so nothing was charged. Please try again.",
  FLOW_INTRO_PRICE_REQUIRED: "This membership offer is not available. Please choose another plan.",
  OFFER_KEYS_MISSING: "We couldn't prepare secure payment. Please try again.",
  PAYMENT_FORM_UNAVAILABLE: "We couldn't load the secure payment form. Please try again.",
  FINALIZE_KEY_UNAVAILABLE: "We couldn't prepare secure payment. Please try again.",
  PURCHASE_ALREADY_ACTIVE: "You already have an active membership. Open Account to manage your plan instead of checking out again.",
  PAYPRO_PENDING: "Your PayPro checkout is awaiting confirmation. Please wait before trying another payment.",
  STATUS_UNAVAILABLE: "We couldn't confirm your purchase status. Please try again in a moment.",
  PURCHASE_IN_PROGRESS: "A membership checkout is already in progress. Please wait a moment and try again.",
  PURCHASE_LOCK_FAILED: "Could not start membership checkout. Please try again.",
  CUSTOMER_SEARCH_FAILED: "We couldn't check your membership account. Please try again.",
  CUSTOMER_CREATE_FAILED: "We couldn't prepare your membership account. Please try again.",
  SUBSCRIPTION_LIST_FAILED: "We couldn't check your membership status. Please try again.",
  RETRYABLE_CANCEL_FAILED: "We couldn't replace your previous checkout. Please try again.",
  COUPON_CREATE_FAILED: "We couldn't apply your introductory discount. Please try again.",
  COUPON_CREATE_INVALID: "We couldn't apply your introductory discount. Please try again.",
  SUBSCRIPTION_CREATE_FAILED: "We couldn't start your membership. Please try again.",
  SUBSCRIPTION_CREATE_INVALID: "We couldn't start your membership. Please try again.",
  SUBSCRIPTION_RETRIEVE_FAILED: "We couldn't resume secure payment. Please try again.",
  SUBSCRIPTION_AMOUNT_INVALID: "We couldn't confirm today's total for this plan. Please choose another plan.",
  SUBSCRIPTION_INVOICE_INVALID: "We couldn't confirm today's total. Please try again.",
  SUBSCRIPTION_SECRET_MISSING: "We couldn't prepare secure payment. Please try again.",
  ATTEMPT_SUPERSEDED: "This checkout attempt was replaced. Please try again.",
  SUBSCRIPTION_INTERNAL: "We couldn't start your membership. Please try again.",
};

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

type Operation = "prepare" | "intent";

interface RequestAudit {
  userId?: string;
  planId?: string;
  subscriptionId?: string;
  retryablesCanceled: number;
  retryablesCancelFailed: number;
  cleanupFailed: boolean;
  customerRefreshFailed: boolean;
  isFirstTime: boolean | null;
  branch: SubscriptionBranch | null;
  stripeCause?: StripeCauseAudit;
  stripeFirstCause?: StripeCauseAudit;
  stripeCreateRetried?: true;
  stripeCreateReconciled?: true;
  stripePaypalDropped?: true;
}

function reportCheckoutError(c: PaymentContext, operation: Operation, code: string, error: unknown) {
  const details = { operation, code, errorName: safeErrorName(error) };
  console.error("Stripe checkout failed", details);
  const notice = postDynAlert(c.env, "Stripe checkout needs attention", details);
  try {
    c.executionCtx.waitUntil(notice);
  } catch {
    // Direct handler callers have no Worker execution context.
    return notice;
  }
}

// Offers already reported to Slack by this worker isolate. The console line still logs every request.
const paypalNotices = new Set<string>();

export function clearPaypalNotices(): void {
  paypalNotices.clear();
}

// Same channel as a failed checkout (console + Slack), for a provider setting that checkout worked around.
function reportCheckoutWarning(c: PaymentContext, details: Record<string, unknown> & { offerId: string }) {
  console.warn("Stripe checkout warning", details);
  if (paypalNotices.has(details.offerId)) return;
  paypalNotices.add(details.offerId);
  const notice = postDynAlert(c.env, "Stripe checkout needs attention", details);
  try {
    c.executionCtx.waitUntil(notice);
  } catch {
    return notice;
  }
}

function checkoutError(error: unknown, lockFailure = false): OfferError {
  if (error instanceof OfferError) return error;
  if (error instanceof PaymentInputError) return new OfferError(error.code, error.status, "cause" in error ? { cause: error.cause } : undefined);
  if (error instanceof PayLockBusyError) return new OfferError(error.code, 409);
  if (error instanceof Error && "code" in error && error.code === "FLOW_INTRO_PRICE_REQUIRED") {
    return new OfferError(error.code, 502);
  }
  return lockFailure ? new OfferError("PURCHASE_LOCK_FAILED", 503, { cause: error }) :
    new OfferError("SUBSCRIPTION_INTERNAL", 500, { cause: error });
}

async function errorResponse(c: PaymentContext, operation: Operation, error: unknown): Promise<Response> {
  const failure = checkoutError(error);
  const { code, status } = failure;
  if ("cause" in failure) await reportCheckoutError(c, operation, code, failure.cause);
  return json({ error: { code, message: shopperMessages[code] ?? selectionMessage } }, status);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The client reports zero. Verify the exact Checkout and its eligibility, never a client amount.
async function verifiedExpiry(db: D1Database, quote: number, offer: string, product: string, expired: Record<string, unknown>) {
  const { list, timer, section_public_id, dyn_id } = expired;
  if (typeof list !== "string" || typeof timer !== "string" || !timer ||
      typeof section_public_id !== "string" || !section_public_id || typeof dyn_id !== "string" || !dyn_id) return false;
  const doc = await loadProductOffer(db, offer);
  const plan = doc?.products.find(row => row.id === product && !row.addon);
  const extra = doc?.price_lists.find(row => row.id === list && row.kind === "extra");
  if (!plan || !extra?.items.some(item => item.product === plan.key)) return false;

  const section = await db.prepare(`
    SELECT s.content_json FROM leadgen_sections s WHERE s.public_id = ?2
    AND EXISTS (SELECT 1 FROM leadgen_dyn_quote_settings v, json_each(v.json, '$.timers') t
      WHERE v.quote_id = ?1 AND v.area = 'variables' AND json_extract(t.value, '$.id') = ?3)
    AND (EXISTS (
      SELECT 1 FROM leadgen_funnel_variant_sections p
      LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
      LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
      LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
      WHERE p.section_id = s.id AND COALESCE(p.quote_id, f.quote_id, page.quote_id) = ?1
    ) OR EXISTS (
      SELECT 1 FROM leadgen_dyn_quote_settings q, json_each(q.json, '$.rules') rule
      WHERE q.quote_id = ?1 AND q.area = 'popups' AND json_extract(rule.value, '$.popup') = s.public_id
    ))
  `).bind(quote, section_public_id, timer).first<{ content_json: string }>();
  if (!section) return false;
  const nodes = parseSectionComponents(section.content_json);
  const partId = sectionDynPartId(nodes);
  const parts: DynamicComponentNode[] = flattenComponents(nodes);
  const matches = parts.filter(node => node?.type === "Checkout" && partId(node) === dyn_id);
  const props = matches.length === 1 && matches[0]?.props;
  // The owner can display a subset of the plans sold by another Buy part.
  // The signed list's items above determine which plans the timer prices.
  if (!props || (props.mode ?? "buy") !== "buy") return false;
  const pair = props.timed_list, source = props.source;
  if (!isRecord(pair) || pair.list !== extra.key || pair.timer !== timer || !isRecord(source) || Object.keys(source).length !== 1) return false;
  if (source.offer === offer) return true;
  if (typeof source.auction !== "string") return false;
  return !!await db.prepare(`
    SELECT 1 FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id = m.auction_id
    JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
    WHERE a.public_id = ? AND o.public_id = ?
  `).bind(source.auction, offer).first();
}

async function readSelection(c: PaymentContext) {
  const body = await c.req.json<unknown>().catch(() => null);
  if (!isRecord(body)) throw new OfferError("VALIDATION_BODY", 400);
  // Standalone mounts may select a regular product. Only an L8 ticket can select a price list.
  const useFallback = body.use_fallback === true;
  // An extra list the ticket did not grant (the quote applies it nowhere) prices at the normal price below.
  const askedList = body.price_list_id;
  const claims = body.ticket === undefined && !useFallback ? undefined
    : await checkTicket(c.env, { ...body, price_list_id: typeof askedList === "string" ? undefined : askedList });
  if (typeof body.quote_id !== "string" || !body.quote_id || typeof body.offer_id !== "string" || !body.offer_id) {
    throw new OfferError("VALIDATION_BODY", 400);
  }
  if (typeof body.product_id !== "string" || !body.product_id) throw new OfferError("VALIDATION_PLAN_ID", 400);
  const quote = await c.env.DB.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
    .bind(body.quote_id).first<{ id: number }>();
  if (!quote) throw new OfferError("QUOTE_NOT_FOUND", 404);
  let priceListId = claims && typeof askedList === "string" ? askedList : undefined;
  if (claims && priceListId !== undefined && !claims.pl.includes(priceListId)) {
    if (!await ungrantedExtraList(c.env.DB, body.offer_id, priceListId)) throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
    priceListId = undefined;
  }
  const offer = await loadPaymentOffer(c.env, body.offer_id);
  const product = findProduct(offer, body.product_id);
  if (priceListId !== undefined && !couponFor(offer, priceListId, product.id)) {
    // A signed list can change after the ticket is issued. Never silently charge the undiscounted price.
    throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
  }
  // Keep both IDs for attempt replay. The dates only affect pricing a new purchase.
  const sourceEndsAt = offer.price_lists.find(list => list.id === priceListId)?.ends_at;
  if (!useFallback) {
    const regularPriceOnly = offer.provider === "stripe" && body.mode !== "one_tap" && (askedList === undefined || sourceEndsAt != null) &&
      isRecord(body.expired) && typeof body.expired.list === "string" && !!claims?.pl.includes(body.expired.list) &&
      await verifiedExpiry(c.env.DB, quote.id, body.offer_id, product.id, body.expired);
    return { body, quoteId: quote.id, offer, product, priceListId, regularPriceOnly, fallbackSource: undefined,
      sourceEndsAt, mappedEndsAt: undefined };
  }
  const mapped = await resolveCardFallback(c.env, offer, product, priceListId);
  // A PayPro bearer and its checkout lease belong to the originating app account.
  const accountBase = offer.payment_settings?.app_api_base?.replace(/\/+$/u, "");
  if ((accountBase || offer.payment_settings?.identity === "app_account") && (!accountBase || mapped.offer.payment_settings?.identity !== "app_account" ||
      mapped.offer.payment_settings.app_api_base?.replace(/\/+$/u, "") !== accountBase)) {
    throw new OfferError("FALLBACK_NOT_ALLOWED", 403);
  }
  const mappedEndsAt = mapped.offer.price_lists.find(list => list.id === mapped.priceListId)?.ends_at;
  return { body, quoteId: quote.id, ...mapped, sourceEndsAt, mappedEndsAt };
}

function saleEnded({ sourceEndsAt, mappedEndsAt }: Selection): boolean {
  const now = Date.now();
  return saleIsOver(sourceEndsAt, now) || saleIsOver(mappedEndsAt, now);
}

function regularOnly(selection: Selection, expired: boolean) {
  // Without a matching list a card fallback uses the regular price, even on a first purchase.
  return selection.regularPriceOnly || (expired && !!selection.fallbackSource);
}

// An extra list of this offer that the signed ticket left out: the quote never applies it.
async function ungrantedExtraList(db: D1Database, offerId: string, priceListId: string): Promise<boolean> {
  const doc = await loadProductOffer(db, offerId);
  return !!doc?.price_lists.some(list => list.id === priceListId && list.kind === "extra");
}

export async function resolveCardFallback(env: Env, offer: DynPaymentOffer, product: Product, priceListId?: string) {
  const fallback = await cardFallback(env, offer, product);
  if (!fallback) throw new OfferError("FALLBACK_NOT_ALLOWED", 403);
  const key = offer.price_lists.find(list => list.id === priceListId)?.key;
  const list = key?.trim() ? fallback.offer.price_lists.find(entry => entry.key === key) : undefined;
  if (list && !couponFor(fallback.offer, list.id, fallback.product.id)) {
    throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
  }
  return {
    ...fallback, priceListId: list?.id, regularPriceOnly: list === undefined,
    fallbackSource: { offerId: offer.id, productId: product.id, priceListId: priceListId ?? null },
  };
}

type Prices = { amountCents: number; currency: string; regularCents?: number; renewalCents?: number };

/** Only compare prices the page named. Older pages don't send any. */
export function shownTotal({ shown }: Record<string, unknown>): (Prices & { crossedOnly?: boolean }) | undefined {
  if (!isRecord(shown) || typeof shown.amountCents !== "number" || typeof shown.currency !== "string") return;
  const { amountCents, currency, regularCents, renewalCents } = shown;
  return { amountCents, currency: currency.toLowerCase(),
    ...(typeof regularCents === "number" && { regularCents }),
    ...(shown.crossedOnly === true && { crossedOnly: true }),
    ...(typeof renewalCents === "number" && { renewalCents }),
  };
}

function publicAppBase(base: string | undefined): string | undefined {
  if (!base || !URL.canParse(base)) return undefined;
  const url = new URL(base);
  if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && !url.search && !url.hash) {
    return base;
  }
  return undefined;
}

function regularPrice(
  { plan, renewalPlan }: CheckoutPlans, coupon: Awaited<ReturnType<typeof couponTotal>> | undefined,
) {
  return coupon?.coversRenewal && !renewalPlan && plan.interval === "week" && plan.intervalCount === 4
    ? coupon.amount : plan.price;
}

async function preparePrice(env: Env, selection: Selection, deadline: number) {
  const { offer, product, priceListId } = selection;
  const currency = offer.currency_display.toLowerCase();
  const oneTap = selection.body.mode === "one_tap";
  if (oneTap && offer.provider === "stripe" && product.addon_route && !selection.body.returning) {
    const plan = await resolvePlanFromAppAccount(offer.payment_settings?.app_api_base, product.app_plan_id, fetch, { deadline, fresh: true });
    if (!Number.isSafeInteger(plan.price) || plan.price < 0) throw new OfferError("PLANS_UPSTREAM", 502);
    return { amountCents: plan.price, currency: plan.currency.toLowerCase(), planType: planTypeOf(product) };
  }
  const stripeSubscription = offer.provider === "stripe" && product.kind === "subscription" && !product.addon_route;
  const stripeBuy = !oneTap && stripeSubscription;
  const ended = stripeBuy && saleEnded(selection);
  const listItem = ended ? undefined : listItemFor(offer, priceListId, product.id);
  const offerPlanType = planTypeOf(product);
  if (oneTap && selection.body.returning !== true && offer.provider === "stripe" && product.addon_route) {
    const plan = await resolvePlanFromAppAccount(
      publicAppBase(offer.payment_settings?.app_api_base), product.app_plan_id, fetch, { deadline, appAddon: true },
    );
    return { amountCents: plan.price, currency: plan.currency.toLowerCase(), planType: offerPlanType };
  }
  // A standalone CMS saved-card charge has no signed L8 price selection and uses the catalog's regular price.
  const standaloneSavedCard = oneTap && !selection.body.ticket && offer.provider === "stripe" && !product.addon_route;
  const productPrice = regularOnly(selection, ended) || standaloneSavedCard ? product.regular_cents : product.first_cents ?? product.regular_cents;
  // The word of a return only leaves out the reading. What is charged is decided in the intent.
  if (selection.body.returning === true || oneTap && listItem?.price_cents !== undefined || !stripeSubscription) {
    return { amountCents: listItem?.price_cents ?? productPrice, currency, planType: offerPlanType };
  }
  // Price the same branch as intent. Preview uses no buyer identity and sends no Stripe parameters.
  // The page says which prices it draws besides today's. A price it doesn't name is not read and stops no sale.
  const names = Array.isArray(selection.body.names) ? selection.body.names : [];
  const charged = !oneTap;
  const plans = await requestedPlans(env, selection, { deadline, charged: charged && (!product.trial_days || names.includes("regular") || !!product.first_cents), renewalNamed: names.includes("renewal") });
  const coupon = listItem?.provider_ref && (oneTap || (!plans.trialDays || names.includes("regular")) && !saleEnded(selection))
    ? await couponTotal(env, offer, listItem.provider_ref, plans.plan, deadline, charged) : undefined;
  const regularCents = charged && names.includes("regular") ? regularPrice(plans, coupon) : undefined;
  const expired = stripeBuy && saleEnded(selection);
  const invalid = !expired && coupon?.valid === false;
  const { expectedFirstCharge } = buildSubscriptionParams({
    ...plans, trialDays: oneTap ? undefined : plans.trialDays,
    couponId: expired || invalid ? undefined : listItem?.provider_ref,
    isFirstTime: !regularOnly(selection, expired) && !invalid, checkout: {},
    static: offer.label_settings, userId: "",
  });
  // App pricing can supply a missing period. Offer pricing applies a four-week billing default.
  const useAppPeriod = !product.period && offer.payment_settings?.plan_source === "app_account";
  return {
    // The typed sale price is what the operator expects the coupon to leave. The coupon itself decides.
    amountCents: expectedFirstCharge.amount ?? coupon!.amount,
    currency: expectedFirstCharge.currency.toLowerCase(), planType: useAppPeriod ? plans.planType : offerPlanType,
    ...(regularCents !== undefined && { regularCents: expired && coupon ? plans.plan.price : regularCents }),
    ...(names.includes("renewal") && plans.renewalPlan && { renewalCents: plans.renewalPlan.price }),
  };
}

export async function prepareHandler(c: PaymentContext): Promise<Response> {
  try {
    const selection = await readSelection(c);
    const { offer, product } = selection;
    const settings = offer.payment_settings;
    if (selection.body.mode !== "one_tap" && product.kind === "one_time") throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
    const appPlanId = selection.body.mode === "one_tap" && offer.provider === "stripe" && product.addon_route
      ? requirePlanId(product.app_plan_id) : configuredAppPlanId(product.app_plan_id);
    let publishableKey: string | undefined;
    let stripePackUrl: string | undefined;
    if (offer.provider === "stripe") {
      const pack = LG_DYN_PACKS["l10-stripe"];
      if (!pack) throw new OfferError("PAYMENT_FORM_UNAVAILABLE", 503);
      stripePackUrl = "/lg/runtime/dyn/" + pack.file;
      publishableKey = await offerKey(c.env, offer, "stripe_publishable_key");
    }
    const deadline = priceDeadline();
    const [fallback, price] = await Promise.all([
      cardFallback(c.env, offer, product),
      preparePrice(c.env, selection, deadline).then(price => selection.body.mode !== "one_tap" || selection.body.returning === true ? price :
        // The charge itself refuses when Stripe's price can't be read.
        oneTapCharge(c.env, offer, product, price.amountCents, couponFor(offer, selection.priceListId, product.id), deadline)
          .then(({ amount }) => ({ ...price, amountCents: amount }), () => price)),
    ]);
    const payproPack = offer.provider === "paypro" ? LG_DYN_PACKS["l10-paypro"] : undefined;
    const addonPack = selection.body.mode === "one_tap" ? LG_DYN_PACKS[offer.provider === "paypro" ? "l10-paypro-addons" : "l10-addons"] : undefined;
    return json({
      provider: offer.provider, mode: offer.mode, identity: settings?.identity ?? "email", ...price,
      wallets: offer.wallets ?? { apple_pay: false, google_pay: false },
      publishableKey, stripePackUrl, paypro: offer.provider === "paypro" ? { delivery: settings?.paypro?.delivery ?? "iframe" } : undefined,
      payproPackUrl: payproPack && "/lg/runtime/dyn/" + payproPack.file,
      addonPackUrl: addonPack && "/lg/runtime/dyn/" + addonPack.file,
      appApiBase: publicAppBase(settings?.app_api_base), fallback: fallback && { offerId: fallback.offer.id, productId: fallback.product.id },
      predictedValueVar: settings?.predicted_value_var, abVariantVar: offer.ab_variant_var,
      productKind: product.kind, addonRoute: product.addon_route, appPlanId,
      productName: product.name ?? product.id,
    });
  } catch (error) {
    return errorResponse(c, "prepare", error);
  }
}

function isIso8601(value: string): boolean {
  if (value.length > 64) return false;
  const match = ISO_8601.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth && Number.isFinite(Date.parse(value));
}

// UTM tags have their own normalization. The worker derives the LTV fields after create.
const boundedCheckoutKeys = SUBSCRIPTION_CHECKOUT_KEYS.filter(key => !key.startsWith("utm_") && !key.startsWith("ltv13_"));

function checkMetadataLengths(labels: Record<string, unknown>, keys: readonly string[]) {
  for (const key of keys) {
    const candidate = labels[key];
    if (typeof candidate === "string" && candidate.length > METADATA_VALUE_MAX_CHARS) throw new OfferError("VALIDATION_CHECKOUT_METADATA", 400);
  }
}

function intentInput({ body, offer }: Selection) {
  if (typeof body.attempt_id !== "string" || !UUID_V4.test(body.attempt_id)) {
    throw new OfferError("VALIDATION_CLIENT_ATTEMPT_ID", 400);
  }
  if (typeof body.variant_id !== "string" || !body.variant_id) throw new OfferError("VALIDATION_BODY", 400);
  if (!isRecord(body.labels) || !Object.values(body.labels).every(value => typeof value === "string")) {
    throw new OfferError("VALIDATION_CHECKOUT_METADATA", 400);
  }
  checkMetadataLengths(body.labels, boundedCheckoutKeys);
  const settings = offer.payment_settings?.identity === "app_account"
    ? { ...offer.label_settings, origin: "movetogether-payment" } : offer.label_settings;
  checkMetadataLengths(settings, [...boundedCheckoutKeys, "origin", "appPlatform"]);
  const accepted = body.terms_accepted_at;
  if (accepted !== undefined && (typeof accepted !== "string" || !isIso8601(accepted))) {
    throw new OfferError("VALIDATION_TERMS", 400);
  }
  const email = body.email ?? body.labels.email;
  const checkout = pickCheckoutLabels({
    ...body.labels, ...settings, funnel_source: checkoutFunnelSource(settings, body.labels),
  }, SUBSCRIPTION_CHECKOUT_KEYS);
  return { attemptId: body.attempt_id, attribution: stripeAttribution(body.labels), checkout, settings, termsAcceptedAt: accepted, email: typeof email === "string" ? email : undefined };
}

async function stripeCall<T>(api: StripeApi, request: StripeCall, failure: string, legacy?: LegacyStripeMetadata): Promise<T> {
  try {
    return await (legacy ? stripeCreateWithLegacyMetadata<T>(api, request, legacy) : api.call<T>(request));
  } catch (error) {
    if (!(error instanceof StripeApiError)) throw error;
    if (error.type === "idempotency_error" || error.code === "idempotency_error") {
      throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    }
    throw new OfferError(failure, 502, { cause: error });
  }
}

type Buyer = Awaited<ReturnType<typeof resolveBuyer>>;
// The bank return URL expires after one day. A signed browser proof allows later retries.
export const finalizeTtlSeconds = 24 * 60 * 60;
const finalizeProofTtlSeconds = 90 * 24 * 60 * 60;
export const finalizeCookieName = (attemptId: string): string => "lg_dyn_ft_" + attemptId;
const utf8 = new TextEncoder();

export async function finalizeTokenKey(env: Env): Promise<CryptoKey> {
  const secret = readEnvSecret(env, "LEADGEN_CONFIG_SIGNING_KEY");
  if (!secret) throw new OfferError("FINALIZE_KEY_UNAVAILABLE", 503);
  const material = await crypto.subtle.importKey("raw", utf8.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256", salt: utf8.encode("dynfunnel.l10.finalize.salt.v1"),
    info: utf8.encode("dynfunnel.l10.finalize.v1"),
  }, material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
}

function finalizeTokenMessage(attemptId: string, buyerKey: string, exp: number) {
  return utf8.encode(`${attemptId}.${buyerKey}.${exp}`);
}

export async function mintFinalizeToken(
  key: CryptoKey, attemptId: string, buyerKey: string, exp = Math.floor(Date.now() / 1000) + finalizeProofTtlSeconds,
): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", key, finalizeTokenMessage(attemptId, buyerKey, exp));
  return `${exp}.${base64UrlEncode(new Uint8Array(mac))}`;
}

export async function verifyFinalizeToken(
  key: CryptoKey, token: unknown, attemptId: string, buyerKey: string,
): Promise<boolean> {
  const match = typeof token === "string" && /^([1-9]\d{0,15})\.([A-Za-z0-9_-]{43})$/u.exec(token);
  if (!match) return false;
  const exp = Number(match[1]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(exp) || exp <= now || exp > now + finalizeProofTtlSeconds) return false;
  try {
    // WebCrypto compares the MAC in constant time. Only the expiry travels with it.
    return await crypto.subtle.verify("HMAC", key, base64UrlDecode(match[2]!), finalizeTokenMessage(attemptId, buyerKey, exp));
  } catch {
    return false;
  }
}

type Customer = { id: string; created: number };
type CustomerParams = { email: string; metadata: Record<string, string> };

async function createCustomer(api: StripeApi, params: CustomerParams, idempotencyId: string, legacy?: LegacyStripeMetadata) {
  const customer = await stripeCall<Customer>(api, {
    method: "POST", path: "/v1/customers", params, idempotencyKey: `pw-cust-${idempotencyId}`,
  }, "CUSTOMER_CREATE_FAILED", legacy);
  if (typeof customer?.id !== "string" || !customer.id) throw new OfferError("CUSTOMER_CREATE_FAILED", 502);
  return customer.id;
}

async function accountCustomer(
  c: PaymentContext, api: StripeApi, userId: string, params: CustomerParams, audit: RequestAudit, legacy?: LegacyStripeMetadata,
) {
  const query = `metadata['userId']:'${userId}'`;
  const page = await stripeCall<{ data: Customer[] }>(api, {
    method: "GET", path: "/v1/customers/search", params: { query, limit: 2 },
  }, "CUSTOMER_SEARCH_FAILED");
  if (!Array.isArray(page?.data) || page.data.some(customer => typeof customer?.id !== "string" || !customer.id)) {
    throw new OfferError("CUSTOMER_SEARCH_FAILED", 502);
  }
  if (page.data.length) {
    const chosen = page.data.reduce((oldest, next) =>
      next.created < oldest.created || (next.created === oldest.created && next.id < oldest.id) ? next : oldest);
    // Refresh is best effort in the payment worker. The indexed customer already exists.
    try {
      await api.call({ method: "POST", path: `/v1/customers/${encodeURIComponent(chosen.id)}`, params });
    } catch (error) {
      if (!(error instanceof StripeApiError)) throw error;
      audit.customerRefreshFailed = true;
      await reportCheckoutError(c, "intent", "CUSTOMER_REFRESH_FAILED", error);
    }
    return chosen.id;
  }
  return createCustomer(api, params, userId, legacy);
}

async function requestedPlans(
  env: Env, { offer, product, regularPriceOnly }: Selection, options: PlanPrices & { fresh?: boolean },
) {
  const press = { deadline: options.deadline, fresh: options.fresh };
  const resolved = await resolveOfferPlan(env, offer, product, press);
  // After verified timer expiry, neither preview nor Pay needs the introductory Stripe price.
  const plan = regularPriceOnly ? { ...resolved, firstChargePrice: undefined } : resolved;
  const renewal = product.renews_into && product.renews_into !== product.id ? findProduct(offer, product.renews_into) : undefined;
  if (renewal && renewal.kind !== "subscription") throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
  const renewalPlan = renewal && await resolveOfferPlan(env, offer, renewal, press);
  const planType = planTypeOf(product, { unit: plan.interval, count: plan.intervalCount });
  return pricedPlans(env, offer, { plan, renewalPlan, planType, trialDays: product.trial_days }, options);
}

type PlanPrices = { deadline: number; charged: boolean; renewalNamed?: boolean };
type CheckoutPlans = Pick<BuildInput, "plan" | "renewalPlan" | "planType" | "trialDays">;

/** Reuse the app's plan list and any Stripe price already read for an introductory charge. */
async function pricedPlans(
  env: Env, offer: DynPaymentOffer, plans: CheckoutPlans, { deadline, charged, renewalNamed }: PlanPrices,
) {
  let { plan, renewalPlan } = plans;
  if (offer.payment_settings?.plan_source !== "app_account") [plan, renewalPlan] = await Promise.all([
    charged && plan.stripeProductId === undefined ? stripePlan(env, offer, plan, deadline) : plan,
    // A renewal is charged at the plan's normal price, never at its first one.
    renewalPlan && renewalNamed ? stripePlan(env, offer, { ...renewalPlan, firstChargePrice: undefined }, deadline) : renewalPlan,
  ]);
  if (renewalPlan && renewalNamed && renewalPlan.currency.toLowerCase() !== plan.currency.toLowerCase()) throw new OfferError("PLANS_UPSTREAM", 502);
  return { ...plans, plan, renewalPlan };
}

export type PlanBinding = { id: string; type: string; renewalId?: string; renewalPriceId?: string; trialDays: number };

function requireConfirmablePlan({ plan, renewalPlan, planType, trialDays }: CheckoutPlans) {
  // Finalize schedules one- and twelve-week purchases into a distinct four-week price.
  // The four-week flow can change its own introductory price, but cannot switch products.
  if (trialDays !== undefined && (!Number.isSafeInteger(trialDays) || trialDays < 0)) throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
  if (plan.interval === "week" && plan.stripePriceId) {
    if (plan.intervalCount === 4 && planType === "4_week" && !renewalPlan) return;
    if (renewalPlan?.interval === "week" && renewalPlan.intervalCount === 4 && renewalPlan.stripePriceId &&
        renewalPlan.planId !== plan.planId &&
        ((plan.intervalCount === 1 && planType === "1_week_trial") || (plan.intervalCount === 12 && planType === "12_week"))) return;
  }
  throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
}

interface Subscription extends StripeSubscriptionLike {
  latest_invoice?: { id?: string; status?: string; total?: number; amount_due?: number; currency?: string; confirmation_secret?: { client_secret?: string } | null } | null;
  pending_setup_intent?: { client_secret?: string; status?: string } | null;
}

function confirmationResult(sub: Subscription, attemptId: string, firstPurchase: "returning" | "unknown", freeTrial: boolean) {
  if (typeof sub?.id !== "string" || !sub.id) throw new OfferError("SUBSCRIPTION_CREATE_INVALID", 502);
  const invoice = sub.latest_invoice;
  if (["canceled", "incomplete_expired", "unpaid"].includes(sub.status) || invoice?.status === "void") {
    throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
  // Stripe applies the customer's starting balance to amount_due.
  const paymentSecret = invoice?.confirmation_secret?.client_secret;
  const amountCents = freeTrial ? invoice?.total : invoice?.amount_due ?? invoice?.total;
  const currency = invoice?.currency;
  if (typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) || amountCents < 0 || typeof currency !== "string" || !currency) {
    throw new OfferError(paymentSecret ? "SUBSCRIPTION_INVOICE_INVALID" : "SUBSCRIPTION_SECRET_MISSING", 502);
  }
  const setup = sub.pending_setup_intent;
  const result = { attemptId, subscriptionId: sub.id, invoiceId: invoice?.id, amountCents, currency, firstPurchase };
  if (freeTrial && (invoice?.total !== 0 || invoice.amount_due != null && invoice.amount_due !== 0)) throw new OfferError("SUBSCRIPTION_INVOICE_INVALID", 502);
  if (!freeTrial && typeof paymentSecret === "string" && PAYMENT_SECRET.test(paymentSecret)) {
    return { ...result, clientSecret: paymentSecret, type: "payment" };
  }
  if (!paymentSecret && amountCents === 0) {
    if ((sub.status !== "active" && sub.status !== "trialing") || setup?.status === "canceled") throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    if (typeof setup?.client_secret === "string" && setup.client_secret && typeof setup.status === "string") {
      return { ...result, clientSecret: setup.client_secret, type: "setup" };
    }
  }
  throw new OfferError("SUBSCRIPTION_SECRET_MISSING", 502);
}

// Stripe keys are bounded ASCII headers. This ID is only used for idempotency on email-only offers.
async function emailIdempotencyId(email: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  return "email-" + base64UrlEncode(new Uint8Array(digest));
}

type Selection = Awaited<ReturnType<typeof readSelection>>;
type IntentInput = ReturnType<typeof intentInput>;

async function emailAttemptSubscriptions(api: StripeApi, attemptId: string, planId: string) {
  // A lost create response can predate per-purchase email customers. Only the reserved
  // attempt may be recovered, including when it lives on a legacy shared customer.
  const page = await stripeCall<{ data: StripeSubscriptionLike[]; has_more: boolean }>(api, {
    method: "GET", path: "/v1/subscriptions/search", params: { query: `metadata['${ATTEMPT_MARKER_KEY}']:'${attemptId}'`, limit: 2 },
  }, "SUBSCRIPTION_RETRIEVE_FAILED");
  if (!Array.isArray(page?.data) || page.has_more !== false || page.data.length > 1 ||
      page.data.some(sub => !sub?.id || sub.metadata?.[ATTEMPT_MARKER_KEY] !== attemptId ||
        sub.metadata.planId !== planId || sub.metadata.userId !== undefined)) throw new OfferError("SUBSCRIPTION_RETRIEVE_FAILED", 502);
  return page.data;
}

export async function verifyRecoveredEmail(api: StripeApi, sub: { customer?: unknown }, email: string) {
  if (typeof sub.customer !== "string" || !sub.customer) throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  const customer = await stripeCall<{ id: string; email?: string; metadata?: Record<string, string> }>(api, {
    method: "GET", path: "/v1/customers/" + encodeURIComponent(sub.customer),
  }, "SUBSCRIPTION_RETRIEVE_FAILED");
  if (customer?.id !== sub.customer || customer.metadata?.userId !== undefined ||
      typeof customer.email !== "string" || customer.email.trim().toLowerCase() !== email) {
    throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
}

function retryable(status: string) {
  return status === "incomplete" || status === "past_due";
}

function healthy(status: string) {
  return status === "active" || status === "trialing";
}

async function cancelRetryable(api: StripeApi, subscriptionId: string) {
  const path = "/v1/subscriptions/" + encodeURIComponent(subscriptionId);
  const current = await stripeCall<Subscription>(api, { method: "GET", path }, "RETRYABLE_CANCEL_FAILED");
  if (current?.id !== subscriptionId) throw new OfferError("RETRYABLE_CANCEL_FAILED", 502);
  if (healthy(current.status)) return "active";
  if (["canceled", "incomplete_expired", "unpaid", "paused"].includes(current.status)) return "ended";
  if (!retryable(current.status)) throw new OfferError("RETRYABLE_CANCEL_FAILED", 502);
  const removed = await stripeCall<Subscription>(api, { method: "DELETE", path }, "RETRYABLE_CANCEL_FAILED");
  if (removed?.id !== subscriptionId || removed.status !== "canceled") throw new OfferError("RETRYABLE_CANCEL_FAILED", 502);
  return "canceled";
}

function scanSubscriptions(api: StripeApi, customer: string) {
  return listCustomerSubscriptions(api, customer).catch(error => {
    throw new OfferError("SUBSCRIPTION_LIST_FAILED", 502, { cause: error instanceof Error ? error.cause ?? error : error });
  });
}

async function retrieveReplaySubscription(api: StripeApi, id: string) {
  const sub = await api.call<Subscription>({
    method: "GET", path: "/v1/subscriptions/" + encodeURIComponent(id),
    params: { expand: ["latest_invoice.confirmation_secret", "pending_setup_intent"] },
  }).catch(cause => { throw new OfferError("SUBSCRIPTION_RETRIEVE_FAILED", 502, { cause }); });
  if (sub?.id !== id) throw new OfferError("SUBSCRIPTION_RETRIEVE_FAILED", 502);
  return sub;
}

async function verifyReplayPayment(api: StripeApi, confirmation: IntentConfirmation) {
  if (confirmation.type === "setup") return;
  const secret = confirmation.clientSecret;
  const id = typeof secret === "string" ? PAYMENT_SECRET.exec(secret)?.[1] : undefined;
  if (!id) throw new OfferError("SUBSCRIPTION_SECRET_MISSING", 502);
  const pi = await api.call<{ id: string; client_secret: string; status: string }>({
    method: "GET", path: "/v1/payment_intents/" + encodeURIComponent(id),
  }).catch(cause => { throw new OfferError("SUBSCRIPTION_SECRET_MISSING", 502, { cause }); });
  if (pi?.id !== id || pi.client_secret !== secret) throw new OfferError("SUBSCRIPTION_SECRET_MISSING", 502);
  if (pi.status === "canceled") throw new OfferError("ATTEMPT_SUPERSEDED", 409);
}

function subscriptionCreateError(cause: unknown, audited: StripeCauseAudit) {
  return audited.type === "StripeIdempotencyError" || audited.code === "idempotency_error"
    ? new OfferError("ATTEMPT_SUPERSEDED", 409) : new OfferError("SUBSCRIPTION_CREATE_FAILED", 502, { cause });
}

type SubscriptionParams = ReturnType<typeof buildSubscriptionParams>["createParams"] & { customer: string };

async function createWithRecovery(
  api: StripeApi, params: SubscriptionParams,
  idempotencyKey: string, previousIds: readonly string[], audit: RequestAudit, paypalNotActive?: () => unknown,
  sale?: { ended: () => boolean; withoutSale: () => Promise<SubscriptionParams | PriceChanged> },
  resumeRetry = false,
) {
  let headerReplay = false;
  const create = async (key: string) => {
    // Cleanup, the PayPal warning and retry reconciliation can all cross the end of a sale.
    if (sale?.ended()) {
      const revised = await sale.withoutSale();
      if ("changed" in revised) return revised;
      params = revised;
      sale = undefined;
    }
    if (audit.stripePaypalDropped) params.payment_settings.payment_method_types = ["card", "link"];
    const subscription = await api.call<Subscription>({
      method: "POST", path: "/v1/subscriptions", params, idempotencyKey: key,
      onIdempotentReplay: () => { headerReplay = true; },
    });
    return { subscription };
  };
  let result: { subscription: Subscription } | PriceChanged;
  if (resumeRetry) idempotencyKey += "-r1";
  try {
    result = await create(idempotencyKey).catch(async (cause: unknown) => {
      const types: readonly string[] | undefined = params.payment_settings.payment_method_types;
      if (!types?.includes("paypal") || !stripePaypalNotActive(cause)) throw cause;
      // The ticked PayPal is off in the Stripe account. Card and wallets still work, under their own key.
      idempotencyKey += "-np";
      audit.stripePaypalDropped = true;
      await paypalNotActive?.();
      return create(idempotencyKey);
    });
  } catch (cause) {
    if (cause instanceof OfferError) throw cause;
    audit.stripeCause = stripeCauseAudit(cause);
    const retryKind = stripeCreateRetryKind(cause, audit.stripeCause);
    if (retryKind === undefined) throw subscriptionCreateError(cause, audit.stripeCause);

    let recovered: Subscription | undefined;
    // A connection failure at expiry may hide an invoice we must recover before dropping the coupon.
    if (retryKind === "server" || sale?.ended()) {
      // A failed scan or an ambiguous result must never authorize a fresh create.
      const reconciled = await scanSubscriptions(api, params.customer);
      const now = Math.floor(Date.now() / 1000);
      const match = selectFailedCreateMatch(reconciled, params, previousIds, now);
      if (match.kind === "ambiguous") throw subscriptionCreateError(cause, audit.stripeCause);
      if (match.kind === "adopt") {
        recovered = await retrieveReplaySubscription(api, match.subscription.id);
        if (!matchesFailedCreate(recovered, params, previousIds, now)) throw subscriptionCreateError(cause, audit.stripeCause);
        audit.stripeCreateReconciled = true;
      } else if (reconciled.some(sub => sub.metadata?.category === PRIMARY_CATEGORY && healthy(sub.status))) {
        throw new OfferError("PURCHASE_ALREADY_ACTIVE", 409, { cause });
      }
    }
    if (recovered !== undefined) {
      result = { subscription: recovered };
    } else {
      // A lost response may hide a successful create. Only a reconciled server error permits -r1.
      if (resumeRetry && retryKind === "server") throw subscriptionCreateError(cause, audit.stripeCause);
      const retryKey = retryKind === "connection" ? idempotencyKey : idempotencyKey + "-r1";
      audit.stripeCreateRetried = true;
      try {
        result = await create(retryKey);
        if ("changed" in result && retryKind === "server") return { ...result, deferredRetry: true };
      } catch (retryCause) {
        if (retryCause instanceof OfferError) throw retryCause;
        audit.stripeFirstCause = audit.stripeCause;
        audit.stripeCause = stripeCauseAudit(retryCause);
        throw subscriptionCreateError(retryCause, audit.stripeCause);
      }
    }
  }
  if ("changed" in result) return result;
  const { subscription } = result;
  if (typeof subscription?.id !== "string" || !subscription.id) throw new OfferError("SUBSCRIPTION_CREATE_INVALID", 502);
  audit.subscriptionId = subscription.id;
  const isReplay = headerReplay || previousIds.includes(subscription.id);
  return { subscription: isReplay ? await retrieveReplaySubscription(api, subscription.id) : subscription, isReplay };
}

async function createSubscription(
  c: PaymentContext, api: StripeApi, selection: Selection, input: IntentInput, buyer: Buyer, plans: CheckoutPlans,
  previous: PayAttempt | undefined, audit: RequestAudit, resumeRetry: boolean,
): Promise<IntentConfirmation | PriceChanged> {
  const { env } = c;
  const request = c.req.raw;
  const { offer, product, priceListId } = selection;
  const { attemptId, checkout, settings } = input;
  const { plan } = plans;
  const freeTrial = (plans.trialDays ?? 0) > 0;
  const idempotencyId = buyer.userId ?? await emailIdempotencyId(buyer.email);
  checkout.site_host = new URL(request.url).hostname.toLowerCase();
  if (offer.ab_variant_var) checkout.ab_variant ??= "unset";
  const facts = { ...checkout, account_user_id: buyer.userId, attempt_id: attemptId,
    terms_accepted_at: input.termsAcceptedAt, signup_ip: request.headers.get("cf-connecting-ip") ?? undefined };
  const metadata = purchaseMetadata(offer, product, "customer", facts, customerMetadata({
    userId: buyer.userId, static: settings, checkout, termsAcceptedAt: input.termsAcceptedAt,
    clientIp: request.headers.get("cf-connecting-ip") ?? undefined,
  }));
  const customerParams = { email: buyer.email, metadata };
  let legacyCustomer: LegacyStripeMetadata | undefined;
  if (previous && settings.funnel_source === undefined && metadata.funnel_source === "join") {
    // The old browser could omit the source. Only an already-created customer can reject the new labels.
    const { funnel_source: _source, ...original } = metadata;
    legacyCustomer = { createdAt: previous.createdAt, alternatives: [original] };
  } else if (previous && settings.funnel_source !== undefined && settings.funnel_source !== metadata.funnel_source) {
    // The pre-upgrade customer retained the operator's raw string, including whitespace.
    legacyCustomer = { createdAt: previous.createdAt, alternatives: [{ ...metadata, funnel_source: settings.funnel_source }] };
  }
  let customer: string | undefined;
  let subscriptions: StripeSubscriptionLike[] = [];
  if (buyer.userId) {
    customer = await accountCustomer(c, api, buyer.userId, customerParams, audit, legacyCustomer);
    subscriptions = await scanSubscriptions(api, customer);
  } else if (previous) {
    subscriptions = await emailAttemptSubscriptions(api, attemptId, plan.planId);
    // A missing search result cannot authorize a second create after Stripe may have pruned its idempotency key.
    if (!subscriptions.length && !stripeReplayWindowOpen(previous.createdAt)) throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
  // A Stripe create can finish before the D1 result is saved. Resume that subscription under the same lock.
  const own = previous ? subscriptions.find(sub => sub.metadata?.[ATTEMPT_MARKER_KEY] === attemptId &&
    sub.metadata.userId === buyer.userId && sub.metadata.planId === plan.planId) : undefined;
  const primaries = buyer.userId ? subscriptions.filter(sub => sub.metadata?.category === PRIMARY_CATEGORY && sub !== own) : [];
  audit.isFirstTime = isFirstTimeFromList(subscriptions, plan.planId).isFirstTime;
  if (primaries.some(sub => healthy(sub.status))) {
    throw new OfferError("PURCHASE_ALREADY_ACTIVE", 409);
  }
  const firstPurchase = buyer.userId ? firstAcquisitionFromSubscriptions(subscriptions, own?.id) : "unknown";
  if (own) {
    audit.subscriptionId = own.id;
    const recovered = await retrieveReplaySubscription(api, own.id);
    checkStoredPlan(recovered.metadata, buyer, attemptId, plans);
    if (!buyer.userId) await verifyRecoveredEmail(api, recovered, buyer.email);
    const result = confirmationResult(recovered, attemptId, firstPurchase, freeTrial);
    await verifyReplayPayment(api, result);
    return result;
  }
  const shown = shownTotal(selection.body);
  const dated = selection.sourceEndsAt != null || selection.mappedEndsAt != null;
  if (!shown && saleEnded(selection)) throw new OfferError("PLANS_UPSTREAM", 502);
  const couponId = couponFor(offer, priceListId, product.id);
  // A recovered subscription already has an invoice. Only a new press needs this comparison.
  const renewalNamed = shown?.renewalCents !== undefined;
  const readPrice = !!shown && (shown.regularCents !== undefined ||
    !freeTrial && (selection.regularPriceOnly || dated || !!couponId || renewalNamed));
  const deadline = priceDeadline();
  const priced = await pricedPlans(env, offer, plans, { deadline, charged: readPrice, renewalNamed });
  const coupon = shown && couponId && (!freeTrial || shown.regularCents !== undefined) && !saleEnded(selection)
    ? await couponTotal(env, offer, couponId, priced.plan, deadline) : undefined;
  // A lasting coupon lowers the renewal, but the crossed price alone names the undiscounted plan.
  const namedRegular = shown?.regularCents === undefined ? undefined
    : regularPrice(priced, shown.crossedOnly ? undefined : coupon);
  const firstTime = audit.isFirstTime;
  function quote(expired: boolean) {
    if (expired && !shown) throw new OfferError("PLANS_UPSTREAM", 502);
    const invalid = !expired && coupon?.valid === false;
    const built = buildSubscriptionParams({
      ...priced, couponId: expired || invalid ? undefined : couponId,
      isFirstTime: !regularOnly(selection, expired) && !invalid && firstTime, checkout, userId: buyer.userId ?? "", static: settings,
      // The registry's wallet type predates PayPal. The offer settings carry the tick through unchanged.
      paypal: (offer.wallets as { paypal?: boolean } | undefined)?.paypal === true,
    });
    const plainPrice = built.branch !== "B" && built.branch !== "C";
    // A plain offer price can still be only typed. In that case the page compares the invoice.
    const known = !plainPrice || readPrice || plans.trialDays || offer.payment_settings?.plan_source === "app_account";
    if (shown && known) {
      const amountCents = built.expectedFirstCharge.amount ?? coupon!.amount;
      const currency = built.expectedFirstCharge.currency.toLowerCase();
      const regularCents = expired && coupon && namedRegular !== undefined ? priced.plan.price : namedRegular;
      const renewalCents = renewalNamed ? priced.renewalPlan?.price : undefined;
      if (shown.amountCents !== amountCents || shown.currency !== currency ||
          shown.regularCents !== regularCents || shown.renewalCents !== renewalCents) {
        return { changed: { amountCents, currency, regularCents: regularCents ?? priced.plan.price, renewalCents } };
      }
    }
    return built;
  }
  const expired = saleEnded(selection);
  const built = quote(expired);
  if ("changed" in built) return built;
  for (const sub of primaries) {
    if (!retryable(sub.status)) continue;
    const state = await cancelRetryable(api, sub.id).catch(error => {
      audit.retryablesCancelFailed++;
      audit.cleanupFailed = true;
      throw error;
    });
    if (state === "active") throw new OfferError("PURCHASE_ALREADY_ACTIVE", 409);
    if (state !== "canceled") continue;
    audit.retryablesCanceled++;
    const oldId = sub.metadata?.[ATTEMPT_MARKER_KEY];
    if (oldId) await retireAttempt(env.DB, oldId, buyer.userId ?? buyer.email, sub.id);
  }
  const idempotencyKey = `pw-sub-${idempotencyId}-${plan.planId}-${attemptId}`;
  async function subscriptionParams(built: ReturnType<typeof buildSubscriptionParams>): Promise<SubscriptionParams> {
    audit.branch = built.branch;
    const params = built.createParams;
    if (built.branch === "B") {
      const coupon = await stripeCall<{ id: string }>(api, {
        method: "POST", path: "/v1/coupons", params: buildOneTimeIntroCoupon(priced.plan), idempotencyKey: idempotencyKey + "-coupon",
      }, "COUPON_CREATE_FAILED");
      if (typeof coupon?.id !== "string" || !coupon.id) throw new OfferError("COUPON_CREATE_INVALID", 502);
      params.discounts = [{ coupon: coupon.id }];
    }
    const createMetadata = Object.fromEntries(Object.entries(params.metadata).filter(([key]) => !key.startsWith("ltv13_")));
    if (buyer.userId === undefined) delete createMetadata.userId;
    // A typed email cannot authorize use of a previous customer's saved payment method.
    customer ??= await createCustomer(api, customerParams, idempotencyId + "-" + attemptId, legacyCustomer);
    const subscriptionMetadata = purchaseMetadata(offer, product, "subscription", { ...facts, ...createMetadata },
      { ...createMetadata, [ATTEMPT_MARKER_KEY]: attemptId });
    // Leave space for the funding and forecast stamps written at finalization.
    const reserved = (subscriptionMetadata.card_funding ? 0 : 1) + (offer.payment_settings?.ltv?.enabled ? LTV13_KEYS.length : 0);
    for (const [key, value] of Object.entries(input.attribution)) {
      if (Object.keys(subscriptionMetadata).length >= 50 - reserved) break;
      subscriptionMetadata[key] ??= value;
    }
    return { ...params, customer, metadata: subscriptionMetadata };
  }
  const sale = !dated || expired ? undefined : {
    ended: () => saleEnded(selection),
    async withoutSale() {
      const revised = quote(true);
      return "changed" in revised ? revised : subscriptionParams(revised);
    },
  };
  const created = await createWithRecovery(api, await subscriptionParams(built),
    idempotencyKey, subscriptions.map(sub => sub.id), audit, () => reportCheckoutWarning(c, {
      operation: "intent", code: "PAYPAL_NOT_ACTIVE", offerId: offer.id,
      note: "PayPal is ticked on this offer but the Stripe account has PayPal turned off. Checkout offered card and wallets without PayPal.",
    }), sale, resumeRetry);
  if ("changed" in created) return created;
  const { subscription, isReplay } = created;
  try {
    const result = confirmationResult(subscription, attemptId, firstPurchase, freeTrial);
    if (isReplay) await verifyReplayPayment(api, result);
    return result;
  } catch (error) {
    // Only a verified account reuses its customer on the next checkout.
    if (buyer.userId && !previous && !isReplay && retryable(subscription.status)) {
      try {
        await cancelRetryable(api, subscription.id);
      } catch (cleanupError) {
        audit.cleanupFailed = true;
        await reportCheckoutError(c, "intent", "RETRYABLE_CANCEL_FAILED",
          cleanupError instanceof Error ? cleanupError.cause ?? cleanupError : cleanupError);
      }
    }
    throw error;
  }
}

type IntentConfirmation = ReturnType<typeof confirmationResult>;
type PriceChanged = { changed: Prices; deferredRetry?: boolean };

type NamedPlans = { plan: { planId: string }; planType: string; renewalPlan?: { planId: string } };
export function checkStoredPlan(meta: Subscription["metadata"], buyer: Buyer, attemptId: string, plans: NamedPlans) {
  if (!meta || meta[ATTEMPT_MARKER_KEY] !== attemptId || meta.userId !== buyer.userId || meta.planId !== plans.plan.planId) {
    throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
  if (meta.plan_type !== plans.planType || meta.transitions_to !== plans.renewalPlan?.planId) throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
}

// Older confirmations have no pre-charge plan check. The oldest also lack the list ID:
// an applied coupon cannot prove which list authorized it after an operator edits the lists.
async function verifyLegacyConfirmation(
  api: StripeApi, buyer: Buyer, saved: IntentConfirmation, plans: CheckoutPlans, needsRegularPrice: boolean,
) {
  const sub = await stripeCall<Subscription>(api, {
    method: "GET", path: "/v1/subscriptions/" + encodeURIComponent(saved.subscriptionId),
  }, "SUBSCRIPTION_RETRIEVE_FAILED");
  if (sub?.id !== saved.subscriptionId || (needsRegularPrice && sub.metadata?.applied_coupon_id !== undefined)) {
    throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
  checkStoredPlan(sub.metadata, buyer, saved.attemptId, plans);
  if (!buyer.userId) await verifyRecoveredEmail(api, sub, buyer.email);
}

// One browser, one typed address, one offer: any plan of it is the same membership.
// The address alone never tells two buyers apart.
async function visitorDigest(c: PaymentContext, { quoteId, offer }: Selection, buyer: Buyer): Promise<string | undefined> {
  const session = readCookie(c.req.header("Cookie") ?? null, "ko_sid");
  if (buyer.userId || !session) return;
  const digest = await crypto.subtle.digest("SHA-256", utf8.encode(JSON.stringify([session, buyer.email, quoteId, offer.id, offer.mode])));
  return base64UrlEncode(new Uint8Array(digest));
}

// A confirmation follows its intent within seconds. An older one was left behind.
const confirmingSeconds = 120;
// A tab can name its attempt only once the intent's reply has reached it.
const replySeconds = 20;
type Settling = { status?: string; last_payment_error?: unknown; last_setup_error?: unknown };

/** The same purchase from another tab. Paid: refuse. Still being paid: wait. Left behind: cancel, so it can't charge later. */
async function checkOtherAttempts(db: D1Database, api: StripeApi, visitor: string, attemptId: string, buyerKey: string, { confirming, declined }: Selection["body"]) {
  const { results } = await db.prepare(`SELECT attempt_id AS id, status, provider_ref AS ref, result_json AS resultJson,
      unixepoch('now') - unixepoch(COALESCE(json_extract(result_json, '$.buyerAt'), updated_at)) AS age
    FROM leadgen_dyn_pay_attempts WHERE buyer_key = ? AND provider = 'stripe' AND kind = 'plan' AND attempt_id != ? AND provider_ref IS NOT NULL
      AND status IN ('requires_payment', 'succeeded') AND json_extract(result_json, '$.visitor') = ?`)
    .bind(buyerKey, attemptId, visitor).all<{ id: string; status: string; ref: string; resultJson: string; age: number }>();
  const unpaid = new Map<string, Subscription>();
  const states = await Promise.all(results.map(async other => {
    const sub = await retrieveReplaySubscription(api, other.ref).catch((error: unknown) => {
      if (error instanceof OfferError && error.cause instanceof StripeApiError && error.cause.status === 404) return undefined;
      throw error;
    });
    if (!sub) return "ended";
    if (other.status === "succeeded") return healthy(sub.status) ? "paid" : "ended";
    const { type, clientSecret } = JSON.parse(other.resultJson) as IntentConfirmation;
    // A free trial is active before its card is confirmed.
    let payment: Settling | null | undefined = type === "setup" ? sub.pending_setup_intent : undefined;
    if (healthy(sub.status)) {
      if (!payment || payment.status === "succeeded") return "paid";
    } else {
      if (!retryable(sub.status)) return "ended";
      const id = PAYMENT_SECRET.exec(clientSecret)?.[1];
      payment = id ? await stripeCall<Settling>(api, { method: "GET", path: "/v1/payment_intents/" + encodeURIComponent(id) }, "SUBSCRIPTION_RETRIEVE_FAILED") : undefined;
    }
    // Paid at the start, and a later renewal failed.
    if (payment?.status === "canceled" || payment?.status === "succeeded" && sub.status === "past_due") return "ended";
    if (payment?.status === "requires_payment_method" && (payment.last_payment_error || payment.last_setup_error)) return "ended";
    // The browser names the attempts its tabs are confirming and those the card company declined there.
    // An unnamed one was dropped, or its tab still waits for the reply.
    const limit = Array.isArray(declined) && declined.includes(other.id) ? 0 : Array.isArray(confirming) && !confirming.includes(other.id) ? replySeconds : confirmingSeconds;
    if (payment?.status === "processing" || payment?.status === "succeeded" || other.age < limit) return "paying";
    if (type !== "setup") unpaid.set(other.id, sub);
    return "left";
  }));
  if (states.includes("paid")) throw new OfferError("PURCHASE_ALREADY_ACTIVE", 409);
  if (states.includes("paying")) throw new OfferError("PURCHASE_IN_PROGRESS", 409);
  for (const [index, { id, ref }] of results.entries()) {
    if (states[index] !== "left") continue;
    const sub = unpaid.get(id);
    if (sub) await closeInvoice(api, sub.latest_invoice?.id);
    // Without its first invoice an incomplete subscription has ended (incomplete_expired).
    if (sub?.status !== "incomplete") {
      const removed = await stripeCall<Subscription>(api, { method: "DELETE", path: "/v1/subscriptions/" + encodeURIComponent(ref) }, "RETRYABLE_CANCEL_FAILED");
      if (removed?.id !== ref || removed.status !== "canceled") throw new OfferError("RETRYABLE_CANCEL_FAILED", 502);
    }
    await retireAttempt(db, id, buyerKey, ref);
  }
}

/** Voiding cancels the invoice's payment. A paid invoice can't be voided, so a payment that came first wins. */
async function closeInvoice(api: StripeApi, id: string | undefined) {
  if (!id) throw new OfferError("RETRYABLE_CANCEL_FAILED", 502);
  const path = "/v1/invoices/" + encodeURIComponent(id);
  const closed = await stripeCall<{ status?: string }>(api, { method: "POST", path: path + "/void" }, "RETRYABLE_CANCEL_FAILED")
    .then(invoice => invoice?.status !== "paid", async (error: unknown) => {
      // Refused: paid, being paid, or voided before with a lost answer. The invoice itself says which.
      if (!(error instanceof OfferError && error.cause instanceof StripeApiError && Math.floor(error.cause.status / 100) === 4)) throw error;
      return (await stripeCall<{ status?: string }>(api, { method: "GET", path }, "RETRYABLE_CANCEL_FAILED"))?.status === "void";
    });
  if (!closed) throw new OfferError("PURCHASE_IN_PROGRESS", 409);
}

// Only retire a still-payable result. Finalization can have written a receipt since the Stripe scan.
function retireAttempt(db: D1Database, attemptId: string, buyerKey: string, subscriptionId: string) {
  return db.prepare(`UPDATE leadgen_dyn_pay_attempts
    SET status = 'canceled', result_json = NULL, updated_at = datetime('now')
    WHERE attempt_id = ? AND buyer_key = ? AND provider_ref = ? AND provider = 'stripe' AND status = 'requires_payment'`)
    .bind(attemptId, buyerKey, subscriptionId).run();
}

// The address goes without its query and fragment: they can hold a payment's secret or the buyer's own words.
function buyerPage(c: PaymentContext): BuyerPage | undefined {
  const userAgent = c.req.header("User-Agent");
  if (!userAgent) return;
  const cookies = c.req.header("Cookie") ?? null;
  return {
    url: c.req.header("Referer")?.replace(/[?#].*$/su, ""), userAgent, clientIp: c.req.header("cf-connecting-ip"),
    fbp: readCookie(cookies, "_fbp") || undefined, fbc: readCookie(cookies, "_fbc") || undefined,
  };
}

async function lockedIntent(
  c: PaymentContext, selection: Selection, input: IntentInput, buyer: Buyer, audit: RequestAudit, visitor: string | undefined,
): Promise<IntentConfirmation | PriceChanged> {
  const { quoteId, offer, product } = selection;
  const stripe = async () => createStripeApi(await offerKey(c.env, offer, "stripe_secret_key"), { base: stripeApiBase(c.env, offer.mode) });
  if (visitor) await checkOtherAttempts(c.env.DB, await stripe(), visitor, input.attemptId, buyer.email, selection.body);
  const buyerKey = buyer.userId ?? buyer.email;
  const priceListId = selection.priceListId ?? null;
  const pricing = { priceListId, fallbackSource: selection.fallbackSource };
  const { created, attempt } = await createAttempt(c.env.DB, {
    attemptId: input.attemptId, quoteId, offerId: offer.id, productId: product.id,
    provider: offer.provider, mode: offer.mode, kind: "plan", buyerKey, resultJson: JSON.stringify(pricing),
    test: Number(await readTestFlag(c.env, c.req.raw, quoteId)),
  });
  let saved: IntentConfirmation | undefined;
  let storedPlan: PlanBinding | undefined;
  let scheduleCreateRetry: number | undefined;
  let resumeRetry = false;
  let savedVisitor: string | undefined;
  let report: PurchaseReport | undefined;
  let page = buyerPage(c);
  let needsRegularPrice = false;
  if (!created) {
    if (attempt.buyerKey !== buyerKey || attempt.quoteId !== quoteId || attempt.offerId !== offer.id ||
        attempt.productId !== product.id || attempt.mode !== offer.mode || attempt.provider !== "stripe" || attempt.kind !== "plan") {
      throw new OfferError("ATTEMPT_NOT_OWNER", 403);
    }
    if (attempt.status === "succeeded") throw new OfferError(buyer.userId ? "PURCHASE_ALREADY_ACTIVE" : "ATTEMPT_SUPERSEDED", 409);
    if (attempt.status !== "created" && attempt.status !== "requires_payment") throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    const { priceListId: previousList, fallbackSource, plan, scheduleCreateRetry: retry, deferredRetry, visitor: storedVisitor, buyerAt: _buyerAt, missed: _missed, report: storedReport, page: storedPage, ...confirmation } =
      JSON.parse(attempt.resultJson ?? "{}") as IntentConfirmation & {
        priceListId?: string | null; fallbackSource?: Selection["fallbackSource"]; plan?: PlanBinding; scheduleCreateRetry?: number;
        deferredRetry?: boolean; visitor?: string; buyerAt?: string; missed?: number; report?: PurchaseReport; page?: BuyerPage;
      };
    resumeRetry = deferredRetry === true;
    storedPlan = plan;
    scheduleCreateRetry = retry;
    savedVisitor = storedVisitor;
    report = storedReport;
    page ??= storedPage;
    if (fallbackSource?.offerId !== pricing.fallbackSource?.offerId || fallbackSource?.productId !== pricing.fallbackSource?.productId ||
        fallbackSource?.priceListId !== pricing.fallbackSource?.priceListId) {
      throw new OfferError("FALLBACK_NOT_ALLOWED", 403);
    }
    if (attempt.status === "requires_payment" && (!attempt.providerRef || confirmation.subscriptionId !== attempt.providerRef ||
        confirmation.attemptId !== input.attemptId)) throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    if (previousList === undefined) {
      if (attempt.status !== "requires_payment" || !attempt.providerRef || priceListId !== null) {
        throw new OfferError("ATTEMPT_SUPERSEDED", 409);
      }
      needsRegularPrice = true;
    } else if (previousList !== priceListId) {
      throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
    }
    if (attempt.status === "requires_payment") saved = buyer.userId ? confirmation : { ...confirmation, firstPurchase: "unknown" };
  }
  if (buyer.userId) {
    const base = offer.payment_settings?.app_api_base;
    const authorization = c.req.header("Authorization");
    if (!base || !authorization) throw new OfferError("ACCOUNT_MISSING", 401);
    const source = selection.fallbackSource;
    await checkCardAccount(c.env.DB, base, authorization, buyer.userId, source && { quoteId, ...source });
  }
  // Only an introductory charge needs the regular Stripe price before recovery.
  const plans = await requestedPlans(c.env, selection, {
    deadline: priceDeadline(), fresh: !saved, charged: !saved && !selection.regularPriceOnly && !!product.first_cents,
  });
  requireConfirmablePlan(plans);
  const plan: PlanBinding = { id: plans.plan.planId, type: plans.planType, renewalId: plans.renewalPlan?.planId,
    renewalPriceId: storedPlan?.renewalPriceId ?? (plans.renewalPlan ?? plans.plan).stripePriceId,
    trialDays: plans.trialDays ?? 0 };
  if (saved) {
    audit.subscriptionId = saved.subscriptionId;
    if (storedPlan && (storedPlan.id !== plan.id || storedPlan.type !== plan.type || storedPlan.renewalId !== plan.renewalId ||
        storedPlan.trialDays !== plan.trialDays)) {
      throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    }
    if (plan.trialDays > 0 && (saved.amountCents !== 0 || saved.type !== "setup")) throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  }
  // Never part of the reply.
  const remember = (confirmation: IntentConfirmation) =>
    JSON.stringify({ ...confirmation, ...pricing, plan, scheduleCreateRetry, visitor: visitor ?? savedVisitor, report, page });
  if (saved && storedPlan && !needsRegularPrice && saved.type === "setup") {
    if (visitor && visitor !== savedVisitor) await updateAttempt(c.env.DB, input.attemptId, { resultJson: remember(saved) });
    return saved;
  }
  const api = await stripe();
  if (saved) {
    const legacy = !storedPlan || needsRegularPrice;
    if (legacy) await verifyLegacyConfirmation(api, buyer, saved, plans, needsRegularPrice);
    await verifyReplayPayment(api, saved);
    if (legacy || visitor && visitor !== savedVisitor) {
      await updateAttempt(c.env.DB, input.attemptId, { resultJson: remember(saved) });
    }
    return saved;
  }
  const result = await createSubscription(c, api, selection, input, buyer, plans, created ? undefined : attempt, audit, resumeRetry);
  if ("changed" in result) {
    // Keep the unused -r1 key on the same attempt so the next press can still recover the original invoice.
    if (result.deferredRetry) await updateAttempt(c.env.DB, input.attemptId, {
      resultJson: JSON.stringify({ ...pricing, deferredRetry: true }),
    });
    return { changed: result.changed };
  }
  await updateAttempt(c.env.DB, input.attemptId, {
    status: "requires_payment", providerRef: result.subscriptionId, amountCents: result.amountCents,
    currency: result.currency, resultJson: remember(result),
  });
  return result;
}

export async function intentHandler(c: PaymentContext): Promise<Response> {
  const audit: RequestAudit = {
    retryablesCanceled: 0, retryablesCancelFailed: 0, cleanupFailed: false, customerRefreshFailed: false,
    isFirstTime: null, branch: null,
  };
  let code = "OK";
  let response: Response;
  try {
    const key = await finalizeTokenKey(c.env);
    const selection = await readSelection(c);
    const { offer, product } = selection;
    if (offer.provider !== "stripe" || product.kind !== "subscription" || product.addon_route) {
      throw new OfferError("PLAN_TYPE_UNSUPPORTED", 400);
    }
    const input = intentInput(selection);
    audit.planId = offer.payment_settings?.plan_source === "app_account" ? configuredAppPlanId(product.app_plan_id) : product.id;
    const buyer = await resolveBuyer({
      identity: offer.payment_settings?.identity ?? "email", appApiBase: offer.payment_settings?.app_api_base,
      authorization: c.req.header("Authorization"), email: input.email,
    });
    audit.userId = buyer.userId;
    const buyerKey = buyer.userId ?? buyer.email;
    const visitor = await visitorDigest(c, selection, buyer);
    const run = async () => {
      try {
        return await lockedIntent(c, selection, input, buyer, audit, visitor);
      } catch (error) {
        throw checkoutError(error);
      }
    };
    const result = await withVisitorLock(c.env.DB, purchaseLockKey(buyer, input.attemptId), () =>
      visitor ? withVisitorLock(c.env.DB, "visitor:" + visitor, run, { ttlMs: 120_000 }) : run(), { ttlMs: 120_000 }).catch(error => {
      throw checkoutError(error, true);
    });
    if ("changed" in result) {
      code = "PRICE_CHANGED";
      response = json(result);
    } else {
      // Both fresh and replayed confirmations mint a proof for this response only.
      const token = await mintFinalizeToken(key, input.attemptId, buyerKey);
      response = json({ ...result, finalize_token: token });
      response.headers.append("Set-Cookie", serialize(finalizeCookieName(input.attemptId), token, {
        path: "/lg/dyn/pay/stripe/finalize", maxAge: finalizeProofTtlSeconds, httpOnly: true, secure: true, sameSite: "Strict",
      }));
    }
  } catch (error) {
    const failure = checkoutError(error);
    code = failure.code;
    response = await errorResponse(c, "intent", failure);
  }
  const country = c.req.raw.cf?.country;
  const region = c.req.raw.cf?.regionCode;
  console.log(JSON.stringify({ event: SUBSCRIPTION_REQUEST_EVENT, code, status: response.status, ...audit,
    country: typeof country === "string" && country.trim() ? country.trim() : "unknown",
    region: typeof region === "string" && region.trim() ? region.trim() : "unknown",
  }));
  return response;
}
