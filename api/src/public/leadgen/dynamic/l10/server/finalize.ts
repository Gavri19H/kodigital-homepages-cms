import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { postDynAlert } from "../../../../../admin/leadgen/dynamic/slack";
import type { Env } from "../../../../../env";
import type { DynPaymentOffer } from "../../registry";
import { firstAcquisitionFromSubscriptions, type StripeSubscriptionLike } from "./first-time";
import { PaymentInputError, purchaseLockKey, resolveBuyer } from "./identity";
import { finalizeCookieName, finalizeTokenKey, verifyFinalizeToken } from "./intent";
import { purchaseMetadata, paymentIntentMetadata } from "./labels";
import { buildStripeLtv13Stamp, DEFAULT_LTV_PUBLICATION_URL, ltvDiagnostic, ltvEligible, readLtvPublication } from "./ltv";
import { isLtv13Decimal, LTV13_INPUT_KEYS, LTV13_KEYS, sameLtv13Decimal } from "./ltv-value";
import { findProduct, loadPaymentOffer, OfferError, offerKey, resolveOfferPlan } from "./offer";
import {
  claimFinalizeAlert, finishFinalizeAlert, getAttempt, PayLockBusyError, stripeReceiptAmounts, updateAttempt, withVisitorLock, type PayAttempt,
} from "./store";
import { createStripeApi, stripeApiBase, type StripeApi } from "./stripe-api";

type PaymentContext = Context<{ Bindings: Env }>;
type Metadata = Record<string, string>;
type Ref = string | { id: string } | null;
type Phase = Record<string, unknown> & { start_date?: number; trial_end?: number | null };
type Schedule = { id: string; subscription?: Ref; released_subscription?: Ref; phases?: Phase[] };
type Invoice = {
  id: string; amount_paid: number; currency: string;
  payments?: { data: { payment: { type: string; payment_intent?: Ref } }[] };
};
type Subscription = {
  id: string; status: string; customer: Ref; created: number; metadata: Metadata;
  items?: { data: { price: Ref }[] }; schedule?: string | Schedule | null;
  default_payment_method?: string | { id: string; card?: { funding?: string } } | null;
  trial_end?: number | null;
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
      const match = page.data.find(s => idOf(s.subscription) === sub.id || idOf(s.released_subscription) === sub.id);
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

async function resolveRenewalPrice(env: Env, offer: DynPaymentOffer, productId: string, transition: Transition, agreed?: AgreedPlan) {
  if (agreed?.nextPrice) return agreed.nextPrice;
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

const WEEK = 7 * 86_400;
const PHASE_KEYS = ["trial_end", "description", "collection_method", "billing_cycle_anchor", "billing_thresholds", "application_fee_percent",
  "on_behalf_of", "transfer_data", "invoice_settings", "currency", "proration_behavior"];

/** An answer's value in the form a request takes: linked objects as their ids, empty ones left out. */
function sendable(value: unknown): unknown {
  if (Array.isArray(value)) return value.length ? value.map(sendable) : undefined;
  if (value === null || typeof value !== "object") return value ?? undefined;
  if ("id" in value) return value.id;
  const entries = Object.entries(value).map(([key, part]) => [key, sendable(part)] as const).filter(([, part]) => part !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

// A discount already given keeps its own id; naming its coupon would redeem that again.
const runningDiscounts = (rows: unknown) => sendable((rows as Record<string, unknown>[] | undefined)?.map(row =>
  row.discount ? { discount: row.discount } : row.promotion_code ? { promotion_code: row.promotion_code } : { coupon: row.coupon }));

// Stripe takes away whatever an update of the running phase leaves out: without trial_end a free trial ends and charges at once.
// add_invoice_items stay out, because they were on the first invoice already.
function runningPhase(phase: Phase, price: string): Record<string, unknown> {
  const item = (phase.items as Record<string, unknown>[] | undefined)?.[0];
  const tax = phase.automatic_tax as { enabled: boolean; liability?: unknown } | null | undefined;
  return {
    ...Object.fromEntries(PHASE_KEYS.map(key => [key, sendable(phase[key])])),
    default_tax_rates: sendable(phase.default_tax_rates), discounts: runningDiscounts(phase.discounts),
    automatic_tax: tax ? { enabled: tax.enabled, liability: sendable(tax.liability) } : undefined,
    items: [{ price, quantity: item?.quantity, tax_rates: sendable(item?.tax_rates), metadata: sendable(item?.metadata),
      billing_thresholds: sendable(item?.billing_thresholds), discounts: runningDiscounts(item?.discounts) }],
  };
}

async function scheduleRenewal(
  api: StripeApi, sub: Subscription, env: Env, offer: DynPaymentOffer, attempt: PayAttempt, confirm?: () => Promise<void>,
) {
  const state = await scheduleAlreadyExists(api, sub);
  if (state.kind === "already") return "already";
  const transition = deriveTransition(sub);
  if (!transition) return state.kind === "partial" ? "already" : "none-needed";
  const agreed = (JSON.parse(attempt.resultJson ?? "{}") as JobRecord).plan;
  if (agreed?.firstPrice && agreed.firstPrice !== transition.currentPrice) {
    // Somebody moved this subscription by hand.
    if (confirm) throw new OfferError("FINALIZE_NOT_CONFIRMED", 409, { cause: "PRICE_MOVED" });
    console.warn("FINALIZE_PRICE_MOVED", { attemptId: attempt.attemptId });
    return "none-needed";
  }
  const price = await resolveRenewalPrice(env, offer, attempt.productId, transition, agreed);
  await confirm?.();
  try {
    let schedule: Schedule;
    if (state.kind === "partial") {
      schedule = state.schedule;
    } else {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.id));
      const prefix = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
      schedule = await api.call<Schedule>({
        method: "POST", path: "/v1/subscription_schedules", params: { from_subscription: sub.id }, idempotencyKey: "pw-fin-" + prefix,
      });
    }
    const phase = schedule.phases?.[0];
    const start = phase?.start_date;
    if (!phase || !idOf(schedule) || typeof start !== "number") throw new Error("INVALID_SCHEDULE");
    const trialEnd = phase.trial_end ?? (sub.status === "trialing" ? sub.trial_end : undefined) ?? undefined;
    // The first plan's own period begins when the free trial ends.
    const length = trialEnd !== undefined && trialEnd > start ? { end_date: trialEnd + transition.weeks * WEEK }
      : { duration: { interval: "week", interval_count: transition.weeks } };
    const method = idOf(sub.default_payment_method);
    await api.call({
      method: "POST", path: "/v1/subscription_schedules/" + encodeURIComponent(schedule.id),
      params: { phases: [
        { ...runningPhase(phase, transition.currentPrice), start_date: start, trial_end: trialEnd, ...length,
          default_payment_method: method ?? sendable(phase.default_payment_method),
          metadata: { ...phase.metadata as Metadata | undefined, phase_type: transition.phase } },
        { items: [{ price }], billing_cycle_anchor: "phase_start", proration_behavior: "none",
          default_payment_method: method, metadata: { phase_type: transition.renewalPhase } },
      ] },
    });
    return state.kind === "partial" ? "already" : "created";
  } catch {
    throw new OfferError("FINALIZE_SCHEDULE_FAILED", 502);
  }
}

async function stampPaymentIntent(api: StripeApi, sub: Subscription, offer: DynPaymentOffer, attempt: PayAttempt) {
  const metadata = purchaseMetadata(offer, findProduct(offer, attempt.productId), "payment", {
    ...sub.metadata, attempt_id: attempt.attemptId, account_user_id: sub.metadata.userId,
  }, paymentIntentMetadata(sub.metadata));
  let invoice = sub.latest_invoice;
  // Clover's payments list is expandable. Read the same invoice if the subscription omitted it.
  if (invoice.payments === undefined && !Object.hasOwn(invoice, "payment_intent") && idOf(invoice)) {
    const expanded = await api.call<Invoice>({
      method: "GET", path: "/v1/invoices/" + encodeURIComponent(invoice.id), params: { expand: ["payments"] },
    });
    if (expanded?.id !== invoice.id) throw new Error("ANALYTICS_INVOICE_INVALID");
    invoice = expanded;
  }
  const payment = invoice.payments?.data[0]?.payment;
  const id = payment?.type === "payment_intent" ? idOf(payment.payment_intent) : undefined;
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

function report(c: PaymentContext, attempt: PayAttempt, reason: string, kind?: "ltv" | "paid-failure") {
  console.warn(reason);
  const ids = { attemptId: attempt.attemptId, subscriptionId: attempt.providerRef };
  const notice = kind === "ltv" ? ltvDiagnostic(reason, ids) :
    { text: "Stripe purchase finalization needs attention", context: { ...ids, reason } };
  const send = () => postDynAlert(c.env, notice.text, notice.context);
  const alert = kind === "paid-failure" ? sendPaidAlertOnce(c.env.DB, attempt.attemptId, send) : send();
  const delivery = alert.catch(() => { console.warn("FINALIZE_ALERT_FAILED"); });
  try {
    c.executionCtx.waitUntil(delivery);
  } catch {
    console.warn("FINALIZE_ALERT_FAILED");
  }
}

async function purchaseStamp(c: PaymentContext, attempt: PayAttempt, offer: DynPaymentOffer, sub: Subscription) {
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
  c: PaymentContext, api: StripeApi, sub: Subscription, offer: DynPaymentOffer, attempt: PayAttempt, funding: string | null,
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

type Confirmation = Omit<Subscription, "latest_invoice"> & {
  cancel_at?: number | null; cancel_at_period_end?: boolean; canceled_at?: number | null; pending_setup_intent?: Ref;
  latest_invoice?: Invoice & { status?: string; billing_reason?: string; post_payment_credit_notes_amount?: number };
};
type FirstPayment = {
  status: string; latest_charge?: { paid?: boolean; amount_refunded?: number; refunded?: boolean; disputed?: boolean } | string | null;
};

type AgreedPlan = { firstPrice?: string; nextPrice?: string };
type JobRecord = { type?: string; clientSecret?: string; plan?: AgreedPlan; jobRefusal?: string; };

// Without the page nobody vouches for the buyer. Stripe calls a trial or a first payment of 0 "trialing" or "active"
// before any card is given, and a refund changes neither the subscription nor its invoice. Anything unclear is a no.
// Returns the card the setup saved: Stripe promises it on the subscription only after a payment.
async function confirmPurchase(api: StripeApi, attempt: PayAttempt): Promise<string | undefined> {
  const id = attempt.providerRef!;
  const refuse = (reason: string) => new OfferError("FINALIZE_NOT_CONFIRMED", 409, { cause: reason });
  const read = <T>(path: string, params: Record<string, unknown>) => api.call<T>({ method: "GET", path, params })
    .catch((): never => { throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502); });
  const sub = await read<Confirmation>("/v1/subscriptions/" + encodeURIComponent(id), { expand: ["latest_invoice.payments"] });
  const invoice = sub?.latest_invoice;
  if (sub?.id !== id || sub.status !== "active" && sub.status !== "trialing") throw refuse("NOT_ACTIVE");
  if (sub.cancel_at || sub.cancel_at_period_end || sub.canceled_at) throw refuse("CANCELLED");
  if (invoice?.status !== "paid" || invoice.billing_reason !== "subscription_create") throw refuse("FIRST_INVOICE_NOT_PAID");
  if (invoice.post_payment_credit_notes_amount) throw refuse("REFUNDED");
  if (invoice.amount_paid === 0) {
    // The attempt keeps the setup's secret, which starts with the setup's id.
    const saved = JSON.parse(attempt.resultJson ?? "{}") as JobRecord;
    const setupId = idOf(sub.pending_setup_intent) ?? (saved.type === "setup" ? saved.clientSecret?.split("_secret_")[0] : undefined);
    const setup = setupId ? await read<{ status: string; payment_method?: Ref }>("/v1/setup_intents/" + encodeURIComponent(setupId), {}) : undefined;
    if (setup && setup.status !== "succeeded") throw refuse("SETUP_NOT_CONFIRMED");
    const method = idOf(sub.default_payment_method) ?? idOf(setup?.payment_method);
    if (!method) throw refuse("NO_CARD");
    return method;
  }
  if (sub.pending_setup_intent) throw refuse("SETUP_NOT_CONFIRMED");
  let paid = false;
  for (const { payment } of invoice.payments?.data ?? []) {
    const intentId = idOf(payment.payment_intent);
    if (!intentId) throw refuse("PAYMENT_UNKNOWN");
    const intent = await read<FirstPayment>("/v1/payment_intents/" + encodeURIComponent(intentId), { expand: ["latest_charge"] });
    const charge = intent?.latest_charge;
    // An attempt that didn't go through can stay beside the one that did.
    if (intent?.status !== "succeeded") continue;
    if (!charge || typeof charge === "string" || !charge.paid) throw refuse("PAYMENT_UNKNOWN");
    // A partial refund counts as a refund, and so does one that is still on its way.
    const refunds = await read<{ data: { status?: string | null }[]; has_more: boolean }>("/v1/refunds", { payment_intent: intentId, limit: 100 });
    if (!Array.isArray(refunds?.data)) throw refuse("PAYMENT_UNKNOWN");
    if (charge.amount_refunded !== 0 || charge.refunded || refunds.has_more ||
        refunds.data.some(({ status }) => status !== "failed" && status !== "canceled")) throw refuse("REFUNDED");
    if (charge.disputed) throw refuse("DISPUTED");
    paid = true;
  }
  if (!paid) throw refuse("NOT_PAID");
}

/** The attempt remembers why the job left it, so that the log says it once and not every minute. */
async function noteRefusal(db: D1Database, attempt: PayAttempt, reason: string): Promise<void> {
  const saved = JSON.parse(attempt.resultJson ?? "{}") as JobRecord;
  if (saved.jobRefusal === reason) return;
  await updateAttempt(db, attempt.attemptId, { resultJson: JSON.stringify({ ...saved, jobRefusal: reason }) });
  console.warn("FINALIZE_SWEEP_REFUSED", { attemptId: attempt.attemptId, reason });
}

async function finalizePayment(c: PaymentContext, attempt: PayAttempt, offer: DynPaymentOffer, userId?: string, unattended = false) {
  const api = createStripeApi(await offerKey(c.env, offer, "stripe_secret_key"), { base: stripeApiBase(c.env, attempt.mode) });
  let method: string | undefined;
  const confirm = unattended ? async () => { method = await confirmPurchase(api, attempt); } : undefined;
  await confirm?.();
  const sub = await api.call<Subscription>({
    method: "GET", path: "/v1/subscriptions/" + encodeURIComponent(attempt.providerRef!),
    params: { expand: ["latest_invoice", "default_payment_method", "schedule"] },
  }).catch(() => { throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502); });
  if (sub?.id !== attempt.providerRef) throw new OfferError("FINALIZE_RETRIEVE_FAILED", 502);
  if (userId !== undefined && sub.metadata?.userId !== userId) throw new OfferError("FINALIZE_NOT_OWNER", 403);
  if (sub.status === "canceled" || sub.status === "incomplete_expired") throw new OfferError("FINALIZE_GONE", 410);
  if (sub.status !== "active" && sub.status !== "trialing") throw new OfferError("FINALIZE_NOT_ACTIVE", 409);
  if (method) sub.default_payment_method ??= method;
  try {
    // The buyer can cancel while we work, so the job asks again right before the plan change.
    return await finalizeActiveSubscription(c, attempt, offer, api, sub, confirm);
  } catch (error) {
    if (error instanceof OfferError && error.code === "FINALIZE_NOT_CONFIRMED") throw error;
    report(c, attempt, error instanceof OfferError ? error.code : "FINALIZE_INTERNAL", "paid-failure");
    throw error;
  }
}

async function finalizeActiveSubscription(
  c: PaymentContext, attempt: PayAttempt, offer: DynPaymentOffer, api: StripeApi, sub: Subscription, confirm?: () => Promise<void>,
) {
  if (!sub.metadata) throw new OfferError("FINALIZE_METADATA_INVALID", 422);
  const invoice = sub.latest_invoice;
  if (!Number.isSafeInteger(invoice?.amount_paid) || invoice.amount_paid < 0 ||
      typeof invoice.currency !== "string" || !/^[a-z]{3}$/iu.test(invoice.currency)) {
    throw new OfferError("FINALIZE_INVOICE_INVALID", 502);
  }
  const hint = await firstAcquisition(api, sub);
  const scheduled = await scheduleRenewal(api, sub, c.env, offer, attempt, confirm);
  const method = sub.default_payment_method;
  const cardFunding = typeof method === "object" ? method?.card?.funding ?? null : null;
  try {
    await stampPaymentIntent(api, sub, offer, attempt);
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
    transactionId: sub.id, ...stripeReceiptAmounts(invoice.amount_paid, invoice.currency), firstAcquisition: hint, cardFunding,
    planId: sub.metadata.planId ?? attempt.productId, planType: sub.metadata.plan_type ?? "subscription", scheduled,
  };
  try {
    await updateAttempt(c.env.DB, attempt.attemptId, {
      status: "succeeded", amountCents: result.amountCents, currency: result.currency, resultJson: JSON.stringify(result),
    });
  } catch {
    report(c, attempt, "FINALIZE_RECEIPT_WRITE_FAILED", "paid-failure");
  }
  return result;
}

function storedReceipt(raw: string) {
  const receipt = JSON.parse(raw) as Awaited<ReturnType<typeof finalizePayment>>;
  return { ...receipt, ...stripeReceiptAmounts(receipt.amountCents, receipt.currency) };
}

export async function finalizeHandler(c: PaymentContext): Promise<Response> {
  c.header("Cache-Control", "no-store");
  try {
    const key = await finalizeTokenKey(c.env);
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body || typeof body.quote_id !== "string" || typeof body.attempt_id !== "string" || typeof body.subscription_id !== "string") {
      throw new OfferError("VALIDATION_BODY", 400);
    }
    const denied = () => new OfferError("FINALIZE_NOT_OWNER", 403);
    const db = c.env.DB;
    const attempt = await getAttempt(db, body.attempt_id);
    const token = body.finalize_token === undefined ? getCookie(c, finalizeCookieName(body.attempt_id)) : body.finalize_token;
    if (!attempt || attempt.provider !== "stripe" || attempt.kind !== "plan" || attempt.providerRef !== body.subscription_id ||
        !await verifyFinalizeToken(key, token, attempt.attemptId, attempt.buyerKey)) throw denied();
    const quote = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(attempt.quoteId).first<{ public_id: string }>();
    if (quote?.public_id !== body.quote_id) throw denied();
    const offer = await loadPaymentOffer(c.env, attempt.offerId, true);
    if (offer.id !== attempt.offerId || offer.provider !== attempt.provider || offer.mode !== attempt.mode) throw denied();
    const buyer = await resolveBuyer({
      identity: offer.payment_settings?.identity ?? "email", appApiBase: offer.payment_settings?.app_api_base,
      authorization: c.req.header("Authorization"), email: typeof body.email === "string" ? body.email : attempt.buyerKey,
    });
    if ((buyer.userId ?? buyer.email) !== attempt.buyerKey) throw denied();
    if (attempt.status === "succeeded" && attempt.resultJson) return c.json(storedReceipt(attempt.resultJson));

    let completed: Response | undefined;
    try {
      return await withVisitorLock(db, purchaseLockKey(buyer, attempt.attemptId), async () => {
        // Intent replacement or another finalize can win while we verify the app bearer.
        const current = await getAttempt(db, attempt.attemptId);
        if (!current || current.buyerKey !== attempt.buyerKey || current.providerRef !== attempt.providerRef) throw denied();
        if (current.status === "succeeded" && current.resultJson) {
          completed = c.json(storedReceipt(current.resultJson));
        } else {
          if (current.status === "canceled") throw new OfferError("FINALIZE_GONE", 410);
          if (current.status !== "requires_payment") throw new OfferError("FINALIZE_NOT_ACTIVE", 409);
          completed = c.json(await finalizePayment(c, current, offer, buyer.userId));
        }
        return completed;
      }, { ttlMs: 120_000 });
    } catch (error) {
      if (!completed) throw error;
      report(c, attempt, "FINALIZE_LOCK_RELEASE_FAILED", "paid-failure");
      return completed;
    }
  } catch (error) {
    const failure = error instanceof OfferError || error instanceof PaymentInputError ? error :
      error instanceof PayLockBusyError ? new OfferError(error.code, 409) : new OfferError("FINALIZE_INTERNAL", 500);
    const message = failure.code === "FINALIZE_NOT_ACTIVE" ? "The subscription is not active yet. Please try again." :
      failure.code === "FINALIZE_GONE" ? "This subscription can no longer be finalized." : "We couldn't confirm this membership checkout.";
    return Response.json({ error: { code: failure.code, message } }, { status: failure.status, headers: { "Cache-Control": "no-store" } });
  }
}

const SWEEP_LIMIT = 10;

/** The moment of the release; undefined when the setting is missing or no ISO time with its zone. */
export function finalizeSince(setting: unknown): Date | undefined {
  if (typeof setting !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(setting)) return undefined;
  const since = new Date(setting);
  return Number.isNaN(since.getTime()) ? undefined : since;
}

// The buyer can close the page right after paying. The minute job finishes those purchases through the page's own
// finalize step, under the page's own lock. Unpaid attempts stay untouched; the start moves on every minute so that
// they never hold up a paid one. Stripe drops an unpaid subscription after 23 hours. Only attempts made after
// DYN_FINALIZE_SINCE are taken; without a readable ISO time there, the job does nothing.
export async function finalizeOpenAttempts(env: Env, now: Date): Promise<void> {
  const since = finalizeSince(env.DYN_FINALIZE_SINCE);
  if (since === undefined) {
    console.error("DYN_FINALIZE_SINCE is missing or not an ISO time, so purchases with a closed page are not finished.");
    return;
  }
  const from = since.toISOString();
  const open = `FROM leadgen_dyn_pay_attempts WHERE provider = 'stripe' AND kind = 'plan' AND status = 'requires_payment'
    AND provider_ref IS NOT NULL AND created_at BETWEEN datetime(?1, '-48 hours') AND datetime(?1, '-2 minutes')
    AND created_at > datetime(?2)`;
  const at = now.toISOString();
  const total = (await env.DB.prepare("SELECT COUNT(*) AS n " + open).bind(at, from).first<{ n: number }>())?.n ?? 0;
  if (!total) return;
  const start = Math.floor(now.getTime() / 60_000) * SWEEP_LIMIT % total;
  const { results } = await env.DB.prepare("SELECT attempt_id AS id " + open + " ORDER BY created_at, attempt_id LIMIT ?3 OFFSET ?4")
    .bind(at, from, SWEEP_LIMIT, start).all<{ id: string }>();
  const pending: Promise<unknown>[] = [];
  const c = { env, executionCtx: { waitUntil: (work: Promise<unknown>) => { pending.push(work); } } } as unknown as PaymentContext;
  for (const { id } of results) {
    try {
      const attempt = await getAttempt(env.DB, id);
      const offer = attempt && await loadPaymentOffer(env, attempt.offerId, true);
      if (!offer || offer.provider !== attempt.provider || offer.mode !== attempt.mode) continue;
      const userId = offer.payment_settings?.identity === "app_account" ? attempt.buyerKey : undefined;
      await withVisitorLock(env.DB, purchaseLockKey({ userId }, id), async () => {
        const current = await getAttempt(env.DB, id);
        if (current?.status === "requires_payment" && current.providerRef) {
          await finalizePayment(c, current, offer, userId, true).catch(async error => {
            if (error instanceof OfferError && error.code === "FINALIZE_NOT_CONFIRMED") await noteRefusal(env.DB, current, String(error.cause));
            throw error;
          });
        }
      }, { ttlMs: 120_000 });
    } catch (error) {
      const code = error instanceof OfferError || error instanceof PayLockBusyError ? error.code : "FINALIZE_INTERNAL";
      // Not confirmed or paid, given up or back, or the page is finishing it right now.
      if (code !== "FINALIZE_NOT_CONFIRMED" && code !== "FINALIZE_NOT_ACTIVE" && code !== "FINALIZE_GONE" && !(error instanceof PayLockBusyError)) {
        console.warn("FINALIZE_SWEEP_FAILED", { attemptId: id, code });
      }
    }
  }
  await Promise.all(pending);
}
