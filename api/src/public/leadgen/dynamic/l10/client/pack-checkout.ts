import type { LgDynEngineApi } from "../../client/hooks";
import { paymentText, paymentErrorKey, type PaymentTexts } from "../shared/texts";
import type { View } from "./pack";
import { PAYMENT_FORM_FAILED, PAYMENT_RETRIED, clearAttempt, clearBankToken, saveAttempt, labels, newAttemptId, predictedValue, runtime, type PaymentRequest, type PaymentResult, type Prepared, type StripeHost } from "./common";
import { createPayUI, feedback } from "./ui";

const PURCHASE = "purchase";
const ADDON_ACCEPTED = "addon_accepted";
const emitted = new Set<string>();

function emailAnswer(engine: LgDynEngineApi): string | undefined {
  const answers = engine.answers();
  // The engine flattens grid children at boot. The operator picks the question
  // and its internal field, so never assume an answer is named "email".
  for (const section of engine.config.sections) {
    for (const part of section.components) {
      if (part.type !== "EmailInputQuestion") continue;
      const value = (part.internal_field && answers[part.internal_field]) ??
        (part.question_key && runtime.vars("answer:" + part.question_key));
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
}

function publish(req: PaymentRequest, result: PaymentResult, planId: string): void {
  const { transactionId } = result;
  const emitMoments = req.emit_moments !== false;
  const key = "lg-dyn-moment:" + req.quote + ":" + transactionId;
  if (!emitMoments || emitted.has(key)) return;
  try {
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
  } catch { /* A checkout with unavailable tab storage can still emit once in this document. */ }
  emitted.add(key);
  const props = {
    transaction_id: transactionId, amount: result.amount, currency: result.currency,
    provider: result.provider, content_name: result.contentName,
  };
  if (req.mode === "one_tap") {
    runtime.emit(ADDON_ACCEPTED, { ...props, addon_id: result.addonId, addon_name: result.addonName });
  } else {
    window.sessionStorage.setItem("t28-again", JSON.stringify({ ...props, kind: "plan", plan_type: result.planType }));
    runtime.emit(PURCHASE, {
      ...props, kind: "plan", plan_id: planId, plan_name: result.planName, plan_type: result.planType,
      first_purchase: result.firstPurchase, predicted_value: result.predictedValue, card_funding: result.cardFunding,
    });
  }
}

function setupFailure(view: View, code: string | undefined, texts: PaymentTexts | undefined, provider: Prepared["provider"] | undefined, fallback: boolean, retry: () => void, returning?: boolean) {
  const emit = provider && ((provider !== "paypro" && !fallback) || view.req.emit_moments !== false);
  if (emit && code === "PACK_LOAD") runtime.emit(PAYMENT_FORM_FAILED, { provider, reason: "load_failure" });
  const text = paymentText(texts);
  // The price sentence says nothing was charged. That is untrue once a plan was paid.
  const paid = view.req.mode === "one_tap" ? "addon_failed" : returning ? "finalize_failed" : undefined;
  feedback(view.el, text("retry")).showError(text(code === "PLANS_UPSTREAM" && paid || paymentErrorKey(code, "open_failed")), () => {
    if (!view.active()) return;
    if (emit) runtime.emit(PAYMENT_RETRIED, { provider });
    retry();
  });
  view.cb.fail(code === "EMAIL_REQUIRED" || code === "ACCOUNT_MISSING" || code === "ACCOUNT_INVALID" ? "account_missing" : "technical");
}

const checkoutTools = {
  setupFailure,
  emailAnswer, publish,
  paymentText, paymentErrorKey, createPayUI, feedback,
  clearAttempt, clearBankToken, saveAttempt, labels, newAttemptId, predictedValue,
};
export type CheckoutTools = typeof checkoutTools;
(runtime.payment as StripeHost).checkoutTools = checkoutTools;
