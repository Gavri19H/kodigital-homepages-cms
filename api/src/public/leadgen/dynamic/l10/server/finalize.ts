import { FINISH_LOCK_MS } from "../shared/bank-return";
import { stripeAttribution } from "../shared/stripe-attribution";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { postDynAlert } from "../../../../../admin/leadgen/dynamic/slack";
import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { firstAcquisitionFromSubscriptions, type StripeSubscriptionLike } from "./first-time";
import { PaymentInputError, purchaseLockKey, resolveBuyer } from "./identity";
import { testVisitSecret, mintTestToken } from "../../shared/test-visit-server";
import { finalizeCookieName, finalizeTokenKey, finalizeTtlSeconds, mintFinalizeToken, PAYMENT_SECRET, verifyFinalizeToken } from "./intent";
import { purchaseMetadata, paymentIntentMetadata } from "./labels";
import { buildStripeLtv13Stamp, DEFAULT_LTV_PUBLICATION_URL, ltvDiagnostic, ltvEligible, readLtvPublication } from "./ltv";
import { isLtv13Decimal, LTV13_INPUT_KEYS, LTV13_KEYS, sameLtv13Decimal } from "./ltv-value";
import { findProduct, loadPaymentOffer, OfferError, offerKey, resolveOfferPlan } from "./offer";
import {
  claimBrowserReport, claimFinalizeAlert, finishFinalizeAlert, getAttempt, PayLockBusyError, storeReceipt, stripeReceiptAmounts, withVisitorLock,
  type BuyerPage, type PayAttempt, type PurchaseReport,
} from "./store";
import { createStripeApi, StripeApiError, stripeApiBase, stripeAttemptTime, type StripeApi } from "./stripe-api";

type PaymentContext = Context<{ Bindings: Env }>;
/** What finishing needs of its caller: a request, or the minute job (finish-paid.ts). */
export type FinishContext = { env: Env; job?: true; waitUntil(work: Promise<unknown>): void };
// The buyer's own page knows more, so it has the way. The minute job tells the connections what no page has told by then.
const PAGE_REPORT_MS = 5 * 60_000;
type Metadata = Record<string, string>;
type Ref = string | { id: string } | null;
type Schedule = { id: string; subscription?: Ref; released_subscription?: Ref; phases?: { start_date?: number; trial_end?: number | null }[] };
type Invoice = {
  id: string; status?: string; amount_paid: number; currency: string; status_transitions?: { paid_at?: number | null };
  payments?: { data: { payment: { type: string; payment_intent?: Ref } }[] };
};
type Subscription = {
  id: string; status: string; customer: Ref; created: number; metadata: Metadata;
  items?: { data: { price: Ref }[] }; schedule?: string | Schedule | null;
  default_payment_method?: string | { id: string; card?: { funding?: string } } | null;
  pending_setup_intent: Ref;
  trial_end?: number | null;
  cancel_at_period_end?: boolean; cancel_at?: number | null; canceled_at?: number | null;
  discounts?: Ref[];
  latest_invoice: Invoice;
};
type Transition = {
  currentPrice: string; targetPlanId: string; weeks: 1 | 4 | 12;
  phase: "1_week_trial" | "12_week" | "4_week_intro"; renewalPhase: "4_week" | "4_week_renewal";
};
type ScheduleState = { kind: "none" | "already" } | { kind: "partial"; schedule: Schedule };

function idOf(ref: Ref | undefined): string | undefined {
  const id = typeof ref === "string" ? ref : ref?.id;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function amountLabel(raw: string | undefined): number | undefined {
  if (!raw || raw.trim() !== raw) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function deriveTransition(sub: Subscription): Transition | undefined {
  const meta = sub.metadata;
  const type = meta.plan_type;
  const currentPrice = idOf(sub.items?.data[0]?.price);
  const invalid = () => new OfferError("FINALIZE_METADATA_INVALID", 422);
  if (type === "4_week") {
    if (meta.applied_coupon_id !== undefined || meta.is_first_time !== "true") return undefined;
    const first = amountLabel(meta.first_charge);
    const regular = amountLabel(meta.regular_price);
    if (first === undefined || regular === undefined) throw invalid();
    if (first <= regular) return undefined;
    if (!currentPrice || !meta.planId) throw invalid();
    return { currentPrice, targetPlanId: meta.planId, weeks: 4, phase: "4_week_intro", renewalPhase: "4_week_renewal" };
  }
  if ((type !== "1_week_trial" && type !== "12_week") || !currentPrice || !meta.transitions_to) throw invalid();
  return { currentPrice, targetPlanId: meta.transitions_to, weeks: type === "1_week_trial" ? 1 : 12, phase: type, renewalPhase: "4_week" };
}

async function listPage<T>(
  api: StripeApi, path: string, params: Record<string, unknown>,
): Promise<{ data: T[]; has_more: boolean }> {
  const page = await api.call<{ data: T[]; has_more: boolean }>({ method: "GET", path, params: { ...params, limit: 100 } });
  if (!Array.isArray(page?.data) || typeof page.has_more !== "boolean") throw new Error("INVALID_LIST");
  return page;
}

async function firstAcquisition(api: StripeApi, sub: Subscription): Promise<"returning" | "unknown"> {
  try {
    const customer = idOf(sub.customer);
    if (!customer) throw new Error("MISSING_CUSTOMER");
    let cursor: string | undefined;
    for (let index = 0; index < 2; index++) {
      const page = await listPage<StripeSubscriptionLike>(api, "/v1/subscriptions", {
        customer, starting_after: cursor, status: "all", expand: ["data.latest_invoice"],
      });
      const hint = firstAcquisitionFromSubscriptions(page.data, sub.id);
      if (hint === "returning" || !page.has_more) return hint;
      cursor = idOf(page.data.at(-1));
      if (!cursor || index === 1) throw new Error("INCOMPLETE_HISTORY");
    }
  } catch {
    console.warn("FIRST_ACQUISITION_LOOKUP_FAILED");
  }
  return "unknown";
}

async function scheduleAlreadyExists(api: StripeApi, sub: Subscription): Promise<ScheduleState> {
  const attached = sub.schedule;
  if (idOf(attached)) {
    return typeof attached === "object" && attached !== null && Array.isArray(attached.phases) && attached.phases.length === 1
      ? { kind: "partial", schedule: attached } : { kind: "already" };
  }
  try {
    const customer = idOf(sub.customer);
    if (!customer) throw new Error("MISSING_CUSTOMER");
    const seen = new Set<string>();
    let cursor: string | undefined;
    while (true) {
      const page = await listPage<Schedule>(api, "/v1/subscription_schedules", { customer, starting_after: cursor });
      const match = page.data.find(s => idOf(s.subscription) === sub.id || (idOf(s.released_subscription) === sub.id && (s.phases?.length ?? 0) >= 2));
      if (match) {
        return idOf(match.subscription) === sub.id && Array.isArray(match.phases) && match.phases.length === 1
          ? { kind: "partial", schedule: match } : { kind: "already" };
      }
      if (!page.has_more) return { kind: "none" };
      cursor = idOf(page.data.at(-1));
      if (!cursor || seen.has(cursor)) throw new Error("INVALID_CURSOR");
      seen.add(cursor);
    }
  } catch {
    throw new OfferError("FINALIZE_SCHEDULE_LOOKUP_FAILED", 502);
  }
}

async function resolveRenewalPrice(env: Env, offer: DynPaymentOffer, productId: string, transition: Transition) {
  try {
    const product = findProduct(offer, productId);
    // A four-week introductory price renews on its own plan unless the offer names a renewal product.
    const renewal = product.renews_into ? findProduct(offer, product.renews_into) : product;
    const plan = await resolveOfferPlan(env, offer, renewal);
    if (!plan.stripePriceId || plan.planId !== transition.targetPlanId ||
        (transition.phase === "4_week_intro" && plan.introStripePriceId !== transition.currentPrice)) {
      throw new Error("RENEWAL_PRICE_MISMATCH");
    }
    return plan.stripePriceId;
  } catch {
    throw new OfferError("FINALIZE_PLAN_FAILED", 502);
  }
}

async function scheduleRenewal(api: StripeApi, sub: Subscription, env: Env, offer: DynPaymentOffer, attempt: PayAttempt) {
  const state = await scheduleAlreadyExists(api, sub);
  if (state.kind === "already") return "already";
  const transition = deriveTransition(sub);
  if (!transition) return state.kind === "partial" ? "already" : "none-needed";
  const { plan } = JSON.parse(attempt.resultJson ?? "{}") as { plan?: import("./intent").PlanBinding };
  const pinned = plan && (plan.renewalId ?? plan.id) === transition.targetPlanId && plan.renewalPriceId;
  const price = pinned || await resolveRenewalPrice(env, offer, attempt.productId, transition);
  try {
    let schedule: Schedule;
    if (state.kind === "partial") {
      schedule = state.schedule;
    } else {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.id));
      const prefix = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
      const confirmation = JSON.parse(attempt.resultJson ?? "{}") as { scheduleCreateRetry?: number };
      const retry = confirmation.scheduleCreateRetry ?? 0;
      try {
        schedule = await api.call<Schedule>({
          method: "POST", path: "/v1/subscription_schedules", params: { from_subscription: sub.id },
          idempotencyKey: "pw-fin-" + prefix + (retry ? "-" + retry : ""),
        });
      } catch (error) {
        // Stripe can cache a 500 for this key. The next finalize checks for a schedule before using a fresh key.
        if (error instanceof StripeApiError && error.status === 500) {
          await env.DB.prepare(`UPDATE leadgen_dyn_pay_attempts
            SET result_json = ?, updated_at = datetime('now')
            WHERE attempt_id = ? AND provider_ref = ? AND status = 'requires_payment'`)
            .bind(JSON.stringify({ ...confirmation, scheduleCreateRetry: retry + 1 }), attempt.attemptId, sub.id).run();
        }
        throw error;
      }
    }
    const running = schedule.phases?.[0];
    const start = running?.start_date;
    if (!idOf(schedule) || typeof start !== "number") throw new Error("INVALID_SCHEDULE");
    // Stripe drops what an update leaves out: without trial_end a running trial ends and charges at once.
    const trialEnd = running?.trial_end ?? sub.trial_end;
    const length = typeof trialEnd === "number" && trialEnd > start && trialEnd * 1000 > Date.now()
      ? { trial_end: trialEnd, end_date: trialEnd + transition.weeks * 7 * 86_400 }
      : { duration: { interval: "week", interval_count: transition.weeks } };
    // The same holds for the discount of the first paid bill. Its own ID keeps it; the coupon's would redeem it again.
    const discount = length.trial_end && sub.metadata.applied_coupon_id ? idOf(sub.discounts?.[0]) : undefined;
    const method = idOf(sub.default_payment_method);
    await api.call({
      method: "POST", path: "/v1/subscription_schedules/" + encodeURIComponent(schedule.id),
      params: { phases: [
        { items: [{ price: transition.currentPrice }], start_date: start, ...length,
          discounts: discount ? [{ discount }] : undefined,
          default_payment_method: method, metadata: { phase_type: transition.phase } },
        { items: [{ price }], billing_cycle_anchor: "phase_start", proration_behavior: "none",
          default_payment_method: method, metadata: { phase_type: transition.renewalPhase } },
      ] },
    });
    return state.kind === "partial" ? "already" : "created";
  } catch {
    throw new OfferError("FINALIZE_SCHEDULE_FAILED", 502);
  }
}

// Clover's payments list is expandable. Read the same invoice if the subscription omitted it.
export async function withPayments(api: StripeApi, invoice: Invoice): Promise<Invoice> {
  if (invoice.payments !== undefined || Object.hasOwn(invoice, "payment_intent") || !idOf(invoice)) return invoice;
  const expanded = await api.call<Invoice>({
    method: "GET", path: "/v1/invoices/" + encodeURIComponent(invoice.id), params: { expand: ["payments"] },
  });
  if (expanded?.id !== invoice.id) throw new Error("ANALYTICS_INVOICE_INVALID");
  return expanded;
}

export function invoicePaymentId(invoice: Invoice): string | undefined {
  const payment = invoice.payments?.data[0]?.payment;
  return payment?.type === "payment_intent" ? idOf(payment.payment_intent) : undefined;
}

async function stampPaymentIntent(api: StripeApi, sub: Subscription, offer: DynPaymentOffer, attempt: PayAttempt) {
  const product = findProduct(offer, attempt.productId);
  const metadata = purchaseMetadata(offer, product, "payment", {
    ...sub.metadata, attempt_id: attempt.attemptId, account_user_id: sub.metadata.userId,
  }, paymentIntentMetadata(sub.metadata));
  for (const [key, value] of Object.entries(stripeAttribution(sub.metadata))) {
    if (Object.keys(metadata).length >= 50) break;
    if (offer.purchase_labels?.some(label => label.name === key) || product.labels?.some(label => label.name === key)) continue;
    metadata[key] ??= value;
  }
  const invoice = await withPayments(api, sub.latest_invoice);
  const id = invoicePaymentId(invoice);
  if (Object.hasOwn(invoice, "payment_intent") || !id?.startsWith("pi_")) throw new Error("ANALYTICS_PAYMENT_INTENT_MISSING");
  const updated = await api.call<{ id: string; metadata: Metadata }>({
    method: "POST", path: "/v1/payment_intents/" + encodeURIComponent(id), params: { metadata },
  });
  if (updated?.id !== id || !Object.entries(metadata).every(([key, value]) => updated.metadata?.[key] === value)) {
    throw new Error("ANALYTICS_PAYMENT_INTENT_UPDATE_INVALID");
  }
}

async function sendPaidAlertOnce(db: D1Database, attemptId: string, send: () => Promise<boolean>): Promise<void> {
  let retryAt: number | null;
  try {
    retryAt = await claimFinalizeAlert(db, attemptId);
  } catch {
    // Report the paid purchase even if D1 cannot record the delivery attempt.
    await send();
    return;
  }
  if (retryAt === null) return;
  const delivered = await send().catch(() => false);
  await finishFinalizeAlert(db, attemptId, retryAt, delivered);
}

export function report(c: FinishContext, attempt: PayAttempt, reason: string, kind?: "ltv" | "paid-failure" | "unchecked") {
  console.warn(reason);
  const ids = { attemptId: attempt.attemptId, subscriptionId: attempt.providerRef };
  const notice = kind === "ltv" ? ltvDiagnostic(reason, ids) :
    { text: kind === "unchecked" ? "A Stripe purchase could not be checked" : "Stripe purchase finalization needs attention", context: { ...ids, reason } };
  const send = () => postDynAlert(c.env, notice.text, notice.context);
  const alert = kind === "paid-failure" || kind === "unchecked" ? sendPaidAlertOnce(c.env.DB, attempt.attemptId, send) : send();
  const delivery = alert.catch(() => { console.warn("FINALIZE_ALERT_FAILED"); });
  try {
    c.waitUntil(delivery);
  } catch {
    console.warn("FINALIZE_ALERT_FAILED");
  }
}

async function purchaseStamp(c: FinishContext, attempt: PayAttempt, offer: DynPaymentOffer, sub: Subscription) {
  const settings = offer.payment_settings;
  if (!settings?.ltv?.enabled) return undefined;
  try {
    const plan = await resolveOfferPlan(c.env, offer, findProduct(offer, attempt.productId));
    if (!ltvEligible(plan, settings.ltv, settings.plan_source ?? "offer")) return undefined;
    const publication = await readLtvPublication(settings.ltv.url ?? DEFAULT_LTV_PUBLICATION_URL, fetch, sub.metadata.ltv13_version, offer.forecast);
    if (!publication) {
      report(c, attempt, "PUBLICATION_UNAVAILABLE", "ltv");
      return undefined;
    }
    const stamp = buildStripeLtv13Stamp({
      json: publication, plan, purchasedAtMs: sub.created * 1000,
      chargedAmountCents: sub.latest_invoice.amount_paid, currency: sub.latest_invoice.currency,
    });
    if (!stamp) report(c, attempt, "LTV_INPUT_UNAVAILABLE", "ltv");
    return stamp;
  } catch {
    report(c, attempt, "LTV_PLAN_LOOKUP_FAILED", "ltv");
    return undefined;
  }
}

function ltvKeys(metadata: Metadata): string[] {
  return Object.keys(metadata).filter(key => key.startsWith("ltv13_"));
}

// A previous finalize can reach Stripe before D1 saves its receipt. Keep verified
// model inputs byte-for-byte and reconcile the value against the amount actually paid.
function replayStamp(metadata: Metadata, keys: string[], expected: Metadata): Metadata | undefined {
  if (keys.length !== LTV13_KEYS.length || !isLtv13Decimal(metadata.ltv13_value) ||
      metadata.ltv13_currency?.toUpperCase() !== expected.ltv13_currency?.toUpperCase()) return undefined;
  const verified = LTV13_INPUT_KEYS.every(key => {
    const value = metadata[key];
    const published = expected[key];
    if (value === undefined || published === undefined) return false;
    return key === "ltv13_version" || key === "ltv13_model" ? value === published : sameLtv13Decimal(value, published);
  });
  if (!verified) return undefined;
  return Object.fromEntries(LTV13_KEYS.map(key => [key, key === "ltv13_value" ? expected[key]! : metadata[key]!]));
}

async function stampSubscription(
  c: FinishContext, api: StripeApi, sub: Subscription, offer: DynPaymentOffer, attempt: PayAttempt, funding: string | null,
) {
  const path = "/v1/subscriptions/" + encodeURIComponent(sub.id);
  const card: Metadata = {};
  if (funding && !sub.metadata.card_funding) card.card_funding = funding;
  const expected = await purchaseStamp(c, attempt, offer, sub);
  let existing = ltvKeys(sub.metadata);
  const stamp = expected && existing.length ? replayStamp(sub.metadata, existing, expected) : expected;
  if (!expected || (stamp && existing.length && stamp.ltv13_value === sub.metadata.ltv13_value)) {
    if (card.card_funding) await api.call({ method: "POST", path, params: { metadata: card } });
    return;
  }
  let reason = "INVALID_EXISTING_STAMP";
  if (stamp) {
    try {
      await api.call({
        method: "POST", path, params: { metadata: { ...stamp, ...card } }, idempotencyKey: "pw-ltv13-" + sub.id,
      });
      return;
    } catch {
      // A lost response can hide a successful write. Only confirmed absence makes cleanup unnecessary.
      reason = "LTV_STAMP_WRITE_FAILED";
      try {
        const readback = await api.call<Subscription>({ method: "GET", path });
        if (readback?.id === sub.id && readback.metadata && typeof readback.metadata === "object" && !Array.isArray(readback.metadata)) {
          existing = ltvKeys(readback.metadata);
          if (!existing.length) {
            report(c, attempt, reason);
            return;
          }
        }
      } catch {
        // The outcome is still unknown.
      }
    }
  }
  const remove = Object.fromEntries([...LTV13_KEYS, ...existing].map(key => [key, null]));
  try {
    await api.call({
      method: "POST", path, params: { metadata: stamp ? remove : { ...remove, ...card } }, idempotencyKey: "pw-ltv13-cleanup-" + sub.id,
    });
  } catch {
    reason = "LTV_STAMP_CLEANUP_FAILED";
  }
  report(c, attempt, reason);
}

// Another tab closed this attempt before it was paid (intent.ts checkOtherAttempts): the buyer can pay again.
const UNPAID = "unpaid";
const gone = (unpaid: boolean) => new OfferError("FINALIZE_GONE", 410, unpaid ? { cause: UNPAID } : undefined);

export async function readActiveSubscription(env: Env, attempt: PayAttempt, offer: DynPaymentOffer, userId?: string) {
  const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), { base: stripeApiBase(env, attempt.mode) });
  const sub = await api.call<Subscription>({
    method: "GET", path: "/v1/subscriptions/" + encodeURIComponent(attempt.providerRef!),
    params: { expand: ["latest_invoice", "default_payment_method", "schedule"] },
  }).catch(() => { throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502); });
  if (sub?.id !== attempt.providerRef) throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502);
  if (userId !== undefined && sub.metadata?.userId !== userId) throw new OfferError("FINALIZE_NOT_OWNER", 403);
  if (sub.status === "canceled" || sub.status === "incomplete_expired") {
    const invoice = sub.latest_invoice;
    throw gone(sub.status === "incomplete_expired" && typeof invoice === "object" && invoice?.status === "void");
  }
  if (sub.status !== "active" && sub.status !== "trialing") throw new OfferError("FINALIZE_NOT_ACTIVE", 409);
  const saved = JSON.parse(attempt.resultJson ?? "{}") as {
    type?: string; invoiceId?: string; amountCents?: number; currency?: string;
  };
  if (sub.pending_setup_intent || ((saved.type === "setup" || sub.status === "trialing") && !idOf(sub.default_payment_method))) {
    throw new OfferError("FINALIZE_NOT_ACTIVE", 409);
  }
  // The opening invoice, unlike latest_invoice, cannot turn into a renewal.
  if (saved.type === "setup" && saved.amountCents === 0 && saved.currency) {
    sub.latest_invoice = { id: saved.invoiceId ?? "", amount_paid: 0, currency: saved.currency, status: "paid" };
  } else if (saved.invoiceId && sub.latest_invoice?.id !== saved.invoiceId) {
    const first = await api.call<Invoice>({
      method: "GET", path: "/v1/invoices/" + encodeURIComponent(saved.invoiceId), params: { expand: ["payments"] },
    });
    if (first?.id !== saved.invoiceId) throw new OfferError("FINALIZE_INVOICE_INVALID", 502);
    sub.latest_invoice = first;
  }
  const paymentId = attemptPayment(attempt).paymentId;
  if (paymentId) {
    const payment = await api.call<{ id: string; status: string; latest_charge?: null | string | {
      refunded?: boolean; amount_refunded?: number; paid?: boolean;
    } }>({
      method: "GET", path: "/v1/payment_intents/" + encodeURIComponent(paymentId), params: { expand: ["latest_charge"] },
    });
    const charge = payment?.latest_charge;
    if (payment?.id !== paymentId || payment.status !== "succeeded" || charge === null || typeof charge === "string" ||
        charge?.refunded || charge?.amount_refunded || charge?.paid === false) {
      throw new OfferError("FINALIZE_INVOICE_INVALID", 502);
    }
  }
  return { api, sub };
}

type ActiveSubscription = Awaited<ReturnType<typeof readActiveSubscription>>;
export async function finalizePayment(
  c: FinishContext, attempt: PayAttempt, offer: DynPaymentOffer, { api, sub }: ActiveSubscription, check?: () => Promise<void>,
) {
  try {
    await check?.();
    return await finalizeActiveSubscription(c, attempt, offer, api, sub);
  } catch (error) {
    report(c, attempt, error instanceof OfferError ? error.code : "FINALIZE_INTERNAL", "paid-failure");
    throw error;
  }
}

export function paidInvoice(sub: Subscription) {
  if (!sub.metadata) throw new OfferError("FINALIZE_METADATA_INVALID", 422);
  const invoice = sub.latest_invoice;
  if (!Number.isSafeInteger(invoice?.amount_paid) || invoice.amount_paid < 0 ||
      typeof invoice.currency !== "string" || !/^[a-z]{3}$/iu.test(invoice.currency)) {
    throw new OfferError("FINALIZE_INVOICE_INVALID", 502);
  }
  return stripeReceiptAmounts(invoice.amount_paid, invoice.currency);
}

async function finalizeActiveSubscription(c: FinishContext, attempt: PayAttempt, offer: DynPaymentOffer, api: StripeApi, sub: Subscription) {
  const amounts = paidInvoice(sub);
  const hint = await firstAcquisition(api, sub);
  const scheduled = await scheduleRenewal(api, sub, c.env, offer, attempt);
  const method = sub.default_payment_method;
  const cardFunding = typeof method === "object" ? method?.card?.funding ?? null : null;
  try {
    if (amounts.amountCents > 0) await stampPaymentIntent(api, sub, offer, attempt);
  } catch {
    report(c, attempt, "ANALYTICS_STAMP_FAILED");
  }
  try {
    await stampSubscription(c, api, sub, offer, attempt, cardFunding);
  } catch {
    report(c, attempt, "SUBSCRIPTION_METADATA_UPDATE_FAILED");
  }
  const methodId = idOf(method);
  if (methodId) {
    try {
      const customer = idOf(sub.customer);
      if (!customer) throw new Error("MISSING_CUSTOMER");
      await api.call({
        method: "POST", path: "/v1/customers/" + encodeURIComponent(customer),
        params: { invoice_settings: { default_payment_method: methodId } },
      });
    } catch {
      report(c, attempt, "DEFAULT_PAYMENT_METHOD_SYNC_FAILED");
    }
  }
  const result = {
    transactionId: sub.id, ...amounts, firstAcquisition: hint, cardFunding,
    planId: sub.metadata.planId ?? attempt.productId, planType: sub.metadata.plan_type ?? "subscription", scheduled,
  };
  try {
    // The receipt replaces the confirmation. The bank's address can be opened again, so what it is checked with stays.
    const { paymentId, fallbackSource, visitor } = attemptPayment(attempt);
    // Attempts from before the plan was kept in them can't be finished by the job either. They stay the page's alone.
    const { plan, page } = JSON.parse(attempt.resultJson ?? "{}") as { plan?: unknown; page?: BuyerPage };
    const due: PurchaseReport | undefined = plan ? { browserDue: c.job, due: Date.now() + PAGE_REPORT_MS, paidAt: sub.latest_invoice.status_transitions?.paid_at ?? sub.created } : undefined;
    await storeReceipt(c.env.DB, attempt.attemptId, result.amountCents, result.currency, JSON.stringify({ ...result, paymentId, fallbackSource, visitor, report: due, page: due && page }));
  } catch {
    report(c, attempt, "FINALIZE_RECEIPT_WRITE_FAILED", "paid-failure");
  }
  return result;
}

async function storedReceipt(db: D1Database, raw: string, returningAttempt?: string) {
  const { paymentId: _payment, fallbackSource: _source, visitor: _visitor, report, page: _page, ...receipt } =
    JSON.parse(raw) as Awaited<ReturnType<typeof finalizePayment>> & AttemptPayment & { report?: PurchaseReport; page?: BuyerPage };
  const firstBrowser = returningAttempt && report?.browserDue && await claimBrowserReport(db, returningAttempt);
  return { ...receipt, ...(!firstBrowser && { replay: true as const }), ...stripeReceiptAmounts(receipt.amountCents, receipt.currency) };
}

type AttemptPayment = { paymentId?: string; visitor?: string; fallbackSource?: { offerId: string; productId: string } };
export function attemptPayment({ resultJson }: PayAttempt): AttemptPayment {
  const { paymentId, clientSecret, fallbackSource, visitor } = JSON.parse(resultJson ?? "{}") as AttemptPayment & { clientSecret?: string };
  return { paymentId: paymentId ?? PAYMENT_SECRET.exec(clientSecret ?? "")?.[1], fallbackSource, visitor };
}

// The bank's address opened in a browser without the purchase's cookie: the card company's secret is the proof.
async function checkPaymentSecret(env: Env, offer: DynPaymentOffer, paymentId: string, secret: unknown, denied: () => OfferError) {
  const api = createStripeApi(await offerKey(env, offer, "stripe_secret_key"), { base: stripeApiBase(env, offer.mode) });
  const payment = await api.call<{ id: string; client_secret: string; status: string }>({
    method: "GET", path: "/v1/payment_intents/" + encodeURIComponent(paymentId),
  }).catch(() => { throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502); });
  if (payment?.id !== paymentId || !payment.client_secret || payment.client_secret !== secret) throw denied();
  if (payment.status === "requires_payment_method" || payment.status === "canceled") throw new OfferError("BANK_DECLINED", 409);
}

// What the paying browser would have remembered. Nothing here names the buyer.
async function returnedPurchase(env: Env, attempt: PayAttempt) {
  const source = attemptPayment(attempt).fallbackSource;
  const secret = attempt.test ? await testVisitSecret(env) : null;
  return {
    offerId: source?.offerId ?? attempt.offerId, planId: source?.productId ?? attempt.productId,
    fallback: source && { offerId: attempt.offerId, productId: attempt.productId },
    testToken: secret ? await mintTestToken(secret, attempt.quoteId, { test: true }, Math.floor(Date.now() / 1000)) : undefined,
  };
}

export async function finalizeHandler(c: PaymentContext): Promise<Response> {
  c.header("Cache-Control", "no-store");
  const context: FinishContext = { env: c.env, waitUntil: work => c.executionCtx.waitUntil(work) };
  try {
    const key = await finalizeTokenKey(c.env);
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body || typeof body.quote_id !== "string" || typeof body.attempt_id !== "string" ||
        typeof body.subscription_id !== "string" && typeof body.client_secret !== "string" && typeof body.return_ref !== "string") {
      throw new OfferError("VALIDATION_BODY", 400);
    }
    const denied = () => new OfferError("FINALIZE_NOT_OWNER", 403);
    const db = c.env.DB;
    const attempt = await getAttempt(db, body.attempt_id);
    if (!attempt || attempt.provider !== "stripe" || attempt.kind !== "plan") throw denied();
    const quote = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(attempt.quoteId).first<{ public_id: string }>();
    if (quote?.public_id !== body.quote_id) throw denied();
    const returning = body.client_secret !== undefined || body.return_ref !== undefined;
    const paymentId = returning && attempt.providerRef ? attemptPayment(attempt).paymentId : undefined;
    // A separate purpose and the original bank deadline. Neither a replay nor a reload extends it.
    const scope = () => JSON.stringify(["bank", attempt.quoteId, attempt.attemptId, paymentId, attempt.providerRef]);
    const expires = returning ? Math.floor(stripeAttemptTime(attempt.createdAt) / 1000) + finalizeTtlSeconds : 0;
    if (returning) {
      if (!paymentId || !(expires * 1000 > Date.now())) throw denied();
      if (body.return_ref !== undefined) {
        if (body.client_secret !== undefined || !await verifyFinalizeToken(key, body.return_ref, scope(), attempt.buyerKey)) throw denied();
      } else if (body.payment_intent !== paymentId) throw denied();
    } else {
      const token = body.finalize_token === undefined ? getCookie(c, finalizeCookieName(body.attempt_id)) : body.finalize_token;
      if (attempt.providerRef !== body.subscription_id || !await verifyFinalizeToken(key, token, attempt.attemptId, attempt.buyerKey)) throw denied();
    }
    const offer = await loadPaymentOffer(c.env, attempt.offerId);
    if (offer.id !== attempt.offerId || offer.provider !== attempt.provider || offer.mode !== attempt.mode) throw denied();
    const identity = offer.payment_settings?.identity ?? "email";
    if (paymentId && body.return_ref === undefined) await checkPaymentSecret(c.env, offer, paymentId, body.client_secret, denied);
    const returned = paymentId ? await returnedPurchase(c.env, attempt) : undefined;
    if (returned && body.verify_return === true) {
      return c.json({ returned, return_ref: await mintFinalizeToken(key, scope(), attempt.buyerKey, expires) });
    }
    const reply = (receipt: Awaited<ReturnType<typeof finalizePayment>> & { replay?: true }) => c.json(returned ? { ...receipt, returned } : receipt);
    const buyer = paymentId ? { userId: identity === "app_account" ? attempt.buyerKey : undefined, email: attempt.buyerKey } : await resolveBuyer({
      identity, appApiBase: offer.payment_settings?.app_api_base,
      authorization: c.req.header("Authorization"), email: typeof body.email === "string" ? body.email : attempt.buyerKey,
    });
    if ((buyer.userId ?? buyer.email) !== attempt.buyerKey) throw denied();
    const replay = async (raw: string) => reply(await storedReceipt(db, raw, returned ? attempt.attemptId : undefined));
    if (attempt.status === "succeeded" && attempt.resultJson) return await replay(attempt.resultJson);

    let completed: Response | undefined;
    try {
      return await withVisitorLock(db, purchaseLockKey(buyer, attempt.attemptId), async () => {
        // Intent replacement or another finalize can win while we verify the app bearer.
        const current = await getAttempt(db, attempt.attemptId);
        if (!current || current.buyerKey !== attempt.buyerKey || current.providerRef !== attempt.providerRef) throw denied();
        if (current.status === "succeeded" && current.resultJson) {
          completed = await replay(current.resultJson);
        } else {
          if (current.status === "canceled") throw gone(!buyer.userId);
          if (current.status !== "requires_payment") throw new OfferError("FINALIZE_NOT_ACTIVE", 409);
          completed = reply(await finalizePayment(context, current, offer, await readActiveSubscription(c.env, current, offer, buyer.userId)));
        }
        return completed;
      }, { ttlMs: FINISH_LOCK_MS });
    } catch (error) {
      if (!completed) throw error;
      report(context, attempt, "FINALIZE_LOCK_RELEASE_FAILED", "paid-failure");
      return completed;
    }
  } catch (error) {
    const failure = error instanceof OfferError || error instanceof PaymentInputError ? error :
      error instanceof PayLockBusyError ? new OfferError(error.code, 409) : new OfferError("FINALIZE_INTERNAL", 500);
    const message = failure.code === "FINALIZE_NOT_ACTIVE" ? "The subscription is not active yet. Please try again." :
      failure.code === "FINALIZE_GONE" ? "This subscription can no longer be finalized." : "We couldn't confirm this membership checkout.";
    return Response.json({ error: { code: failure.code, message, ...(failure.cause === UNPAID && { reason: UNPAID }) } }, { status: failure.status, headers: { "Cache-Control": "no-store" } });
  }
}
