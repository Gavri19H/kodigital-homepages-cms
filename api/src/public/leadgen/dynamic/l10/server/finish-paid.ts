import type { Env } from "../../../../../env";
import { deliverStoredPurchase } from "../../l11/server/events";
import {
  attemptPayment, finalizePayment, invoicePaymentId, readActiveSubscription, report, withPayments, type FinishContext,
} from "./finalize";
import { purchaseLockKey } from "./identity";
import { checkStoredPlan, verifyRecoveredEmail, type PlanBinding } from "./intent";
import { loadPaymentOffer, OfferError } from "./offer";
import { getAttempt, PayLockBusyError, takeTurn, unfinishedPlans, withVisitorLock, type PayAttempt } from "./store";

// The bank can say yes up to a day after the attempt began, and the purchase is finished for six days after that.
const WINDOW_MS = 7 * 86_400_000;
const BATCH_SIZE = 20;
const AT_ONCE = 5;
const LOCK_MS = 120_000;
// The usual state of an attempt nobody paid, and of one its buyer is finishing right now.
const QUIET = ["FINALIZE_NOT_ACTIVE", "FINALIZE_GONE", "PURCHASE_IN_PROGRESS"];

/** Finishes what was paid at the bank by a buyer whose page closed. */
export async function finishPaidPlans(env: Env, now: Date): Promise<void> {
  const attempts = await unfinishedPlans(env.DB, new Date(now.getTime() - WINDOW_MS), BATCH_SIZE);
  const alerts: Promise<unknown>[] = [];
  const context: FinishContext = { env, waitUntil: work => { alerts.push(work); } };
  for (let i = 0; i < attempts.length; i += AT_ONCE) {
    await Promise.all(attempts.slice(i, i + AT_ONCE).map(attempt => finishPlan(context, attempt).catch((error: unknown) => {
      const code = error instanceof OfferError || error instanceof PayLockBusyError ? error.code : "FINALIZE_INTERNAL";
      if (!QUIET.includes(code)) console.warn("FINISH_PAID_FAILED reason=" + code);
    })));
  }
  await Promise.allSettled(alerts);
}

async function finishPlan(c: FinishContext, attempt: PayAttempt): Promise<void> {
  const { env } = c;
  if (!await takeTurn(env.DB, attempt) || !attemptPayment(attempt).paymentId) return;
  const offer = await loadPaymentOffer(env, attempt.offerId);
  if (offer.id !== attempt.offerId || offer.provider !== attempt.provider || offer.mode !== attempt.mode) return;
  const { attemptId, buyerKey } = attempt;
  const buyer = { userId: offer.payment_settings?.identity === "app_account" ? buyerKey : undefined, email: buyerKey };
  // Most were never paid. Ask before taking the lock, so the job never stands in the way of a buyer who is still paying.
  await readActiveSubscription(env, attempt, offer, buyer.userId);

  let finished: { stored: PayAttempt; paidAt: number } | undefined;
  try {
    await withVisitorLock(env.DB, purchaseLockKey(buyer, attemptId), async () => {
      const current = await getAttempt(env.DB, attemptId);
      if (current?.status !== "requires_payment" || current.buyerKey !== buyerKey || current.providerRef !== attempt.providerRef) return;
      const active = await readActiveSubscription(env, current, offer, buyer.userId);
      const { sub } = active;
      if (sub.pending_setup_intent || sub.cancel_at_period_end || sub.cancel_at || sub.canceled_at) return;
      await finalizePayment(c, current, offer, active, () => checkPaid(current, buyer, active));
      // A receipt that could not be written is still returned. Only a stored one is reported.
      const stored = await getAttempt(env.DB, attemptId);
      if (stored?.status === "succeeded" && stored.resultJson) {
        finished = { stored, paidAt: sub.latest_invoice.status_transitions?.paid_at ?? sub.created };
      }
    }, { ttlMs: LOCK_MS });
  } catch (error) {
    if (!finished) throw error;
    report(c, attempt, "FINALIZE_LOCK_RELEASE_FAILED", "paid-failure");
  }
  if (!finished) return;
  try {
    await deliverStoredPurchase(env, finished.stored, finished.paidAt);
  } catch {
    report(c, attempt, "PURCHASE_REPORT_FAILED");
  }
}

/** No browser vouches for this buyer: the first invoice of this attempt must be paid, by its own payment, as agreed. */
async function checkPaid(
  attempt: PayAttempt, buyer: { userId?: string; email: string }, { api, sub }: Awaited<ReturnType<typeof readActiveSubscription>>,
): Promise<void> {
  const { plan } = JSON.parse(attempt.resultJson!) as { plan?: PlanBinding };
  if (!plan) throw new OfferError("ATTEMPT_SUPERSEDED", 409);
  checkStoredPlan(sub.metadata, buyer, attempt.attemptId, {
    plan: { planId: plan.id }, planType: plan.type, renewalPlan: plan.renewalId ? { planId: plan.renewalId } : undefined,
  });
  if (!buyer.userId) await verifyRecoveredEmail(api, sub, buyer.email);
  const invoice = sub.latest_invoice = await withPayments(api, sub.latest_invoice);
  if (invoice.status !== "paid" || invoicePaymentId(invoice) !== attemptPayment(attempt).paymentId ||
      invoice.amount_paid !== attempt.amountCents || invoice.currency?.toLowerCase() !== attempt.currency?.toLowerCase()) {
    throw new OfferError("FINALIZE_INVOICE_INVALID", 502);
  }
}
