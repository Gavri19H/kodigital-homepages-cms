import type { Context } from "hono";
import type { Env } from "../../../../../env";
import { safeErrorName } from "../../../../../safety/safe-error";
import type { DynPaymentOffer } from "../../registry";
import { firstAcquisitionFromSubscriptions, listCustomerSubscriptions } from "./first-time";
import { buildOneTimeIntroCoupon, firstPaymentExtra } from "./flows";
import { PaymentInputError, purchaseLockKey, resolveBuyer } from "./identity";
import { resolveCardFallback } from "./intent";
import { purchaseMetadata, checkoutAbVariant, checkoutFunnelSource, PAYMENT_INTENT_KEYS, pickCheckoutLabels } from "./labels";
import { checkTicket, couponFor, findProduct, listItemFor, loadPaymentOffer, OfferError, offerKey, readTestFlag } from "./offer";
import { withChargedRegular } from "./one-tap-price";
import { configuredAppPlanId, requirePlanId } from "./plans";
import { createAttempt, getAttempt, PayLockBusyError, stripeReceiptAmounts, updateAttempt, withVisitorLock, type PayAttempt } from "./store";
import { createStripeApi, StripeApiError, stripeApiBase, stripeCauseAudit, stripeCreateWithLegacyMetadata, stripeReplayWindowOpen, type StripeApi } from "./stripe-api";

type PaymentContext = Context<{ Bindings: Env }>;
type StripeRef = string | { id: string } | null;
type Intent = {
  id: string;
  status: string;
  client_secret?: string;
  amount_received?: number;
  currency?: string;
  last_payment_error?: { code?: string; decline_code?: string };
};
type Subscription = {
  id: string;
  status: string;
  customer?: StripeRef;
  default_payment_method?: StripeRef;
  latest_invoice?: { amount_paid?: number; currency?: string };
};
type Outcome =
  | { status: "succeeded"; transactionId: string; amountCents: number; currency: string; amount: number }
  | { intentId: string; challenge: { status: "requires_action"; clientSecret: string } }
  | { error: { code: "declined"; message: string } };

const denied = () => new OfferError("ONE_TAP_NOT_ALLOWED", 403);
const upstream = (cause?: unknown) => new OfferError("ONE_TAP_UNAVAILABLE", 502, { cause });
const declined = (): Outcome => ({ error: { code: "declined", message: "Your card was declined. Please try another payment method." } });

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readOfferSource(body: Record<string, unknown>): { offer: string } | { follow_payment: true } {
  const source = body.source;
  if (isRecord(source) && Object.hasOwn(source, "follow_payment")) {
    if (source.follow_payment === true && Object.keys(source).length === 1) return { follow_payment: true };
  } else if (typeof body.offer_id === "string" && body.offer_id) {
    return { offer: body.offer_id };
  }
  throw new OfferError("INVALID_REQUEST", 400);
}

async function readInput(c: PaymentContext) {
  const body = await c.req.json<unknown>().catch(() => null);
  if (!isRecord(body)) throw new OfferError("INVALID_REQUEST", 400);
  const source = readOfferSource(body);
  const { quote_id, product_id, attempt_id, previous_attempt_id, price_list_id, labels = {} } = body;
  if (typeof quote_id !== "string" || !quote_id ||
      typeof product_id !== "string" || !product_id || typeof previous_attempt_id !== "string" || !previous_attempt_id ||
      typeof attempt_id !== "string" || !/^[!-~]{1,244}$/u.test(attempt_id) ||
      (price_list_id !== undefined && typeof price_list_id !== "string") ||
      !isRecord(labels) || !Object.values(labels).every(value => typeof value === "string")) {
    throw new OfferError("INVALID_REQUEST", 400);
  }
  const email = body.email ?? labels.email;
  return {
    quote_id, source, product_id, attempt_id, previous_attempt_id, price_list_id, ticket: body.ticket, labels,
    email: typeof email === "string" ? email : undefined, verifyOnly: body.verify_only === true,
    confirmedCents: typeof body.confirmed_cents === "number" ? body.confirmed_cents : undefined,
    useFallback: "offer" in source && body.use_fallback === true,
  };
}

async function previousSubscription(env: Env, offer: DynPaymentOffer, previous: PayAttempt | null, buyerKey: string) {
  if (!previous || previous.status !== "succeeded" || previous.provider !== "stripe" || previous.mode !== offer.mode ||
      previous.buyerKey !== buyerKey || !previous.providerRef?.startsWith("sub_")) throw denied();
  if (previous.offerId !== offer.id) {
    try {
      const other = await loadPaymentOffer(env, previous.offerId);
      if (other.id !== previous.offerId || other.provider !== "stripe" || other.mode !== previous.mode) throw denied();
      const [source, target] = await Promise.all([
        offerKey(env, other, "stripe_publishable_key"), offerKey(env, offer, "stripe_publishable_key"),
      ]);
      if (source !== target) throw denied();
    } catch {
      // An unavailable previous offer or key cannot establish a shared Stripe connection.
      throw denied();
    }
  }
  return previous.providerRef;
}

function stripeId(ref: StripeRef | undefined) {
  const id = typeof ref === "string" ? ref : ref?.id;
  return typeof id === "string" ? id : undefined;
}

function needsAuthentication(code?: string) {
  return code === "authentication_required" || code === "requires_action" || code === "subscription_payment_intent_requires_action";
}

function intentNeedsAction(intent?: Intent) {
  return needsAuthentication(intent?.status) || needsAuthentication(intent?.last_payment_error?.code) ||
    needsAuthentication(intent?.last_payment_error?.decline_code);
}

function nextAction(intent?: Intent): Outcome {
  if (!intent?.id?.startsWith("pi_") || typeof intent.client_secret !== "string" || !intent.client_secret) throw upstream();
  return { intentId: intent.id, challenge: { status: "requires_action", clientSecret: intent.client_secret } };
}

function receipt(id: string, amountCents: number | undefined, currency: string | undefined): Outcome {
  if (typeof id !== "string" || !id || typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) || amountCents < 0 ||
      typeof currency !== "string" || !/^[a-z]{3}$/iu.test(currency)) throw upstream();
  return { status: "succeeded", transactionId: id, ...stripeReceiptAmounts(amountCents, currency) };
}

async function verifyChallenge(env: Env, offer: DynPaymentOffer, attempt: PayAttempt): Promise<Outcome> {
  const cached: unknown = JSON.parse(attempt.resultJson ?? "null");
  if (!isRecord(cached) || cached.status !== "requires_action" || typeof cached.clientSecret !== "string") throw upstream();
  // Older challenged attempts stored only the Stripe-issued client secret.
  const intentId = attempt.providerRef ?? /^(pi_[A-Za-z0-9_]+?)_secret_.+$/u.exec(cached.clientSecret)?.[1];
  if (!intentId) throw upstream();
  const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), { base: stripeApiBase(env, offer.mode) });
  const intent = await api.call<Intent>({ method: "GET", path: "/v1/payment_intents/" + encodeURIComponent(intentId) });
  if (intent?.id !== intentId) throw upstream();
  if (intent.status === "succeeded") return receipt(intent.id, intent.amount_received, intent.currency);
  if (intent.status === "requires_action") return { intentId, challenge: { status: "requires_action", clientSecret: cached.clientSecret } };
  if (intent.status === "requires_payment_method" || intent.status === "canceled") return declined();
  throw upstream();
}

async function recordOutcome(db: D1Database, attemptId: string, result: Outcome): Promise<Response> {
  if ("challenge" in result) {
    await updateAttempt(db, attemptId, {
      status: "requires_payment", providerRef: result.intentId, resultJson: JSON.stringify(result.challenge),
    });
    return json(result.challenge);
  }
  if ("error" in result) {
    await updateAttempt(db, attemptId, { status: "failed", resultJson: JSON.stringify(result) });
    return json(result, 402);
  }
  await updateAttempt(db, attemptId, {
    status: "succeeded", providerRef: result.transactionId, amountCents: result.amountCents,
    currency: result.currency, resultJson: JSON.stringify(result),
  });
  return json(result);
}

type Input = Awaited<ReturnType<typeof readInput>>;

async function selectProduct(env: Env, source: DynPaymentOffer, input: Input, fallback?: Awaited<ReturnType<typeof resolveCardFallback>>) {
  // Regular-price add-ons can use the previous purchase alone. A selected list must be authorized by L8.
  if (input.useFallback || input.price_list_id !== undefined || input.ticket !== undefined) {
    await checkTicket(env, { ...input, offer_id: source.id });
  }
  if (input.useFallback && input.price_list_id !== undefined && !couponFor(source, input.price_list_id, input.product_id)) {
    throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
  }
  const offer = fallback?.offer ?? source;
  const typed = fallback?.product ?? findProduct(source, input.product_id);
  const priceListId = fallback ? fallback.priceListId : input.price_list_id;
  if (typed.addon_route) throw denied();
  const product = await withChargedRegular(env, offer, typed);
  const signedFirstPrice = input.ticket !== undefined ? product.first_cents : undefined;
  const amount = listItemFor(offer, priceListId, product.id)?.price_cents ?? signedFirstPrice ?? product.regular_cents;
  const coupon = couponFor(offer, priceListId, product.id);
  if (priceListId !== undefined && !coupon) throw new OfferError("PRICE_LIST_NOT_ALLOWED", 403);
  const currency = offer.currency_display.toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 0 || !/^[a-z]{3}$/u.test(currency)) throw new OfferError("INVALID_OFFER_PRICE", 422);
  // The page named the typed price. Another one is charged only after a new press on that amount.
  const shown = amount === product.regular_cents ? typed.regular_cents : amount;
  if ((input.confirmedCents ?? shown) !== amount) throw new OfferError("PRICE_CHANGED", 409);
  return { product, amount, currency, coupon };
}

type Selection = Awaited<ReturnType<typeof selectProduct>>;
type Buyer = Awaited<ReturnType<typeof resolveBuyer>>;

function pendingLabels(attempt: PayAttempt, previousAttemptId: string) {
  const saved: unknown = JSON.parse(attempt.resultJson ?? "null");
  if (!isRecord(saved) || !isRecord(saved.analytics) ||
      (saved.subscriptionMetadata !== undefined && !isRecord(saved.subscriptionMetadata))) throw upstream();
  if (saved.previousAttemptId !== previousAttemptId) throw denied();
  return { previousAttemptId, analytics: saved.analytics, subscriptionMetadata: saved.subscriptionMetadata, legacy: saved.legacy === true };
}

async function addonSubscriptionMetadata(
  db: D1Database, api: StripeApi, customer: string, buyer: Buyer, selection: Selection,
  pending: ReturnType<typeof pendingLabels>, attemptId: string,
) {
  // Stripe may already have charged a request whose response was lost. Replay the metadata sent on that attempt.
  if (pending.subscriptionMetadata) {
    requirePlanId(pending.subscriptionMetadata.planId);
    return pending.subscriptionMetadata;
  }
  let used = buyer.hasUsedSpecialFirstTimeDiscount === true;
  if (!used) {
    const history = await listCustomerSubscriptions(api, customer).catch(error => { throw upstream(error.cause ?? error); });
    // A direct CMS purchase cannot update the app's flag. Its discounted special carries all three
    // additional analytics labels on this verified customer. Without a profile, consult its entire special history.
    const discounted = history.filter(({ metadata }) => metadata?.category === "special" && Number(metadata.discountPercent) > 0 &&
      (buyer.hasUsedSpecialFirstTimeDiscount === undefined ||
        (metadata.userId === buyer.userId && PAYMENT_INTENT_KEYS.every(key => metadata[key]))));
    used = firstAcquisitionFromSubscriptions(discounted) === "returning";
  }
  const { product, coupon, amount } = selection;
  const regular = product.regular_cents;
  const discountPercent = !used && coupon && (product.trial_days ?? 0) === 0 && amount < regular
    ? Math.round((regular - amount) / regular * 100) : 0;
  const metadata = {
    ...pending.analytics, ...(buyer.userId && { userId: buyer.userId }),
    planId: configuredAppPlanId(product.app_plan_id) ?? product.id, category: "special",
    discountPercent: String(discountPercent), isFirstTimePurchase: String(!used),
  };
  await updateAttempt(db, attemptId, { resultJson: JSON.stringify({ ...pending, subscriptionMetadata: metadata }) });
  return metadata;
}

async function charge(
  c: PaymentContext, offer: DynPaymentOffer, selection: Selection,
  input: Input, previousRef: string, buyer: Buyer, attempt: PayAttempt,
): Promise<Outcome> {
  const { product, amount, currency, coupon } = selection;
  const pending = pendingLabels(attempt, input.previous_attempt_id);
  let failedIntent: Intent | undefined;
  const api = createStripeApi(await offerKey(c.env, offer, "stripe_secret_key"), {
    base: stripeApiBase(c.env, offer.mode),
    async fetchImpl(resource, init) {
      const response = await fetch(resource, init);
      if (init?.method === "POST" && !response.ok) {
        // StripeApiError exposes the decline code. The structured intent in the error body carries its client secret.
        const failure = await response.clone().json<{ error?: { payment_intent?: Intent } }>().catch(() => null);
        failedIntent = failure?.error?.payment_intent;
      }
      return response;
    },
  });
  const previous = await api.call<Subscription>({
    method: "GET", path: "/v1/subscriptions/" + encodeURIComponent(previousRef), params: { expand: ["default_payment_method"] },
  });
  const customer = stripeId(previous?.customer);
  const method = stripeId(previous?.default_payment_method);
  if (previous?.id !== previousRef || !customer || !method) throw denied();

  const idempotencyKey = "cms-onetap-" + input.attempt_id;
  const settings = offer.label_settings;
  try {
    if (product.kind === "subscription" || (product.kind === "addon" && (product.renews_into || product.period))) {
      const metadata = await addonSubscriptionMetadata(c.env.DB, api, customer, buyer, selection, pending, input.attempt_id);
      let discount = coupon;
      if (!discount && amount < product.regular_cents) {
        // The recurring price is the regular one. Take the shown first payment off the first invoice, as the card form does.
        const intro = await api.call<{ id?: string }>({
          method: "POST", path: "/v1/coupons", idempotencyKey: idempotencyKey + "-coupon",
          params: buildOneTimeIntroCoupon({ price: product.regular_cents, firstChargePrice: amount, currency, interval: "week", intervalCount: 1 }),
        });
        if (typeof intro?.id !== "string" || !intro.id) throw upstream();
        discount = intro.id;
      }
      const sub = await stripeCreateWithLegacyMetadata<Subscription>(api, {
        method: "POST", path: "/v1/subscriptions", idempotencyKey,
        params: {
          customer, items: [{ price: product.provider_ref }], default_payment_method: method,
          off_session: true, payment_behavior: "error_if_incomplete", expand: ["latest_invoice"],
          add_invoice_items: !coupon && amount > product.regular_cents
            ? await firstPaymentExtra(api, product.provider_ref, currency, amount - product.regular_cents) : undefined,
          discounts: discount ? [{ coupon: discount }] : undefined,
          metadata,
        },
      }, pending.legacy ? { createdAt: attempt.createdAt, alternatives: [
        { userId: buyer.userId, planId: metadata.planId, category: settings.addon_category ?? "special", origin: settings.origin },
      ] } : undefined);
      if (sub?.status !== "active" && sub?.status !== "trialing") throw upstream();
      return receipt(sub.id, sub.latest_invoice?.amount_paid ?? amount, sub.latest_invoice?.currency ?? currency);
    }

    const alternatives: Record<string, string>[] = [];
    if (pending.legacy) {
      const original = pickCheckoutLabels({ ...input.labels, ...settings, site_host: new URL(c.req.url).hostname }, PAYMENT_INTENT_KEYS);
      if (offer.ab_variant_var) original.ab_variant ??= "unset";
      alternatives.push(original);
      if (settings.funnel_source === undefined && original.funnel_source === "join") {
        // An upgraded client now supplies join even when the original browser omitted it.
        const { funnel_source: _source, ...withoutSource } = original;
        alternatives.push(withoutSource);
      }
    }
    const name = product.name ?? product.id;
    const intent = await stripeCreateWithLegacyMetadata<Intent>(api, {
      method: "POST", path: "/v1/payment_intents", idempotencyKey,
      params: {
        amount, currency, customer, payment_method: method, off_session: true, confirm: true,
        description: settings.brand ? settings.brand + " - " + name : name, metadata: pending.analytics,
      },
    }, pending.legacy ? { createdAt: attempt.createdAt, alternatives } : undefined);
    if (intent?.status === "succeeded") return receipt(intent.id, intent.amount_received ?? amount, intent.currency ?? currency);
    if (intentNeedsAction(intent)) return nextAction(intent);
    if (intent?.status === "requires_payment_method") return declined();
    throw upstream();
  } catch (error) {
    if (!(error instanceof StripeApiError)) throw error;
    if (needsAuthentication(error.code) || needsAuthentication(error.declineCode) || intentNeedsAction(failedIntent)) {
      return nextAction(failedIntent);
    }
    if (error.code === "card_declined" || error.type === "card_error") return declined();
    if (error.type === "idempotency_error") throw new OfferError("ATTEMPT_SUPERSEDED", 409);
    throw error;
  }
}

export async function oneTapHandler(c: PaymentContext): Promise<Response> {
  let completed: Response | undefined;
  try {
    const input = await readInput(c);
    const db = c.env.DB;
    const quote = await db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").bind(input.quote_id).first<{ id: number }>();
    if (!quote) throw new OfferError("QUOTE_NOT_FOUND", 404);
    let followed: PayAttempt | null = null;
    let offerId: string;
    if ("offer" in input.source) {
      offerId = input.source.offer;
    } else {
      // Walk origin/main:src/client/controller.ts:3397-3419 uses the provider of the paid checkout.
      followed = await getAttempt(db, input.previous_attempt_id);
      if (followed?.provider !== "stripe" || followed.status !== "succeeded" || followed.quoteId !== quote.id) throw denied();
      offerId = followed.offerId;
    }
    const source = await loadPaymentOffer(c.env, offerId);
    if (source.id !== offerId) throw denied();
    const fallback = input.useFallback ? await resolveCardFallback(c.env, source, findProduct(source, input.product_id),
      input.verifyOnly ? undefined : input.price_list_id) : undefined;
    if (fallback && !input.verifyOnly && !fallback.samePrice) throw new OfferError("FALLBACK_NOT_ALLOWED", 403);
    const offer = fallback?.offer ?? source;
    const productId = fallback?.product.id ?? input.product_id;
    if (offer.provider !== "stripe") throw denied();
    const buyer = await resolveBuyer({
      identity: offer.payment_settings?.identity ?? "email", appApiBase: offer.payment_settings?.app_api_base,
      authorization: c.req.header("Authorization"), email: input.email,
    });
    const buyerKey = buyer.userId ?? buyer.email;
    const previous = followed ?? await getAttempt(db, input.previous_attempt_id);
    const previousRef = await previousSubscription(c.env, offer, previous, buyerKey);
    return await withVisitorLock(db, purchaseLockKey(buyer, input.previous_attempt_id), async () => {
      let attempt = await getAttempt(db, input.attempt_id);
      if (attempt) {
        if (attempt.buyerKey !== buyerKey || attempt.quoteId !== quote.id || attempt.offerId !== offer.id ||
            attempt.productId !== productId || attempt.kind !== "addon" || attempt.provider !== "stripe" || attempt.mode !== offer.mode) throw denied();
        if (attempt.status === "requires_payment") {
          completed = await recordOutcome(db, input.attempt_id, await verifyChallenge(c.env, offer, attempt));
          return completed;
        }
        if (attempt.resultJson && (attempt.status === "succeeded" || attempt.status === "failed")) {
          const result: unknown = JSON.parse(attempt.resultJson);
          if (isRecord(result) && typeof result.currency === "string" && typeof result.amountCents === "number") {
            Object.assign(result, stripeReceiptAmounts(result.amountCents, result.currency));
          }
          completed = json(result, attempt.status === "failed" ? 402 : 200);
          return completed;
        }
        // Stripe can prune idempotency keys after 24 hours. An older unfinished charge needs reconciliation.
        if (attempt.status !== "created" || !stripeReplayWindowOpen(attempt.createdAt)) {
          throw new OfferError("ATTEMPT_SUPERSEDED", 409);
        }
      }
      // A browser returning from bank authentication can only inspect the original charge.
      if (input.verifyOnly) throw denied();
      const selection = await selectProduct(c.env, source, input, fallback);
      if (!attempt || attempt.resultJson === null) {
        const defaults = {
          ab_variant: checkoutAbVariant(offer.label_settings.ab_variant ?? input.labels.ab_variant),
          funnel_source: checkoutFunnelSource(offer.label_settings, input.labels),
          site_host: new URL(c.req.url).hostname,
        };
        const analytics = purchaseMetadata(offer, selection.product, "payment",
          { ...defaults, attempt_id: input.attempt_id, account_user_id: buyer.userId }, defaults);
        const resultJson = JSON.stringify({ previousAttemptId: input.previous_attempt_id, analytics, ...(attempt && { legacy: true }) });
        if (attempt) {
          // Before labels were stored with reservations, a null result could also be a lost charge response.
          await updateAttempt(db, input.attempt_id, { resultJson });
          attempt.resultJson = resultJson;
        } else {
          const reservation = await createAttempt(db, {
            attemptId: input.attempt_id, quoteId: quote.id, offerId: offer.id, productId: selection.product.id,
            provider: "stripe", mode: offer.mode, kind: "addon", buyerKey, test: Number(await readTestFlag(c.env, c.req.raw, quote.id)), resultJson,
          });
          if (!reservation.created) throw denied();
          attempt = reservation.attempt;
        }
      }
      const result = await charge(c, offer, selection, input, previousRef, buyer, attempt);
      completed = await recordOutcome(db, input.attempt_id, result);
      return completed;
    }, { ttlMs: 120_000 });
  } catch (error) {
    // A lock-release error after the D1 write must not invite the shopper to pay again.
    if (completed) return completed;
    const failure = error instanceof OfferError || error instanceof PaymentInputError ? error :
      error instanceof PayLockBusyError ? new OfferError(error.code, 409) :
      error instanceof StripeApiError ? upstream(error) : new OfferError("ONE_TAP_UNAVAILABLE", 500, { cause: error });
    if (failure.status >= 500) {
      const cause = failure.cause ?? failure;
      console.error("Stripe checkout failed", { operation: "one-tap", code: failure.code, errorName: safeErrorName(cause),
        ...(cause instanceof StripeApiError && { stripeCause: stripeCauseAudit(cause), stripeRequestId: cause.requestId }),
      });
    }
    const message = failure.code === "ONE_TAP_NOT_ALLOWED" ? "This saved payment method is unavailable for this purchase." :
      "We couldn't complete your purchase. Please try again.";
    return json({ error: { code: failure.code, message } }, failure.status);
  }
}
