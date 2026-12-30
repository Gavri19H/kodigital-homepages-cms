import { formattedAmount, majorAmount } from "./money";
import { GLOBAL_ACCOUNT } from "../../shared/actions";
import {
  PAYMENT_FAILED, PAYMENT_RETRIED, firstTouchLabels, readAttemptRecord, runtime,
  type Checkout, type PaymentResult, type Prepared, type ProviderMount, type Selection,
} from "./common";
import { PAY_RETURN } from "../shared/bank-return";
import { loadStripe } from "./stripe";
import type { PaymentTexts, PaymentTextKey } from "../shared/texts";

type Money = Pick<PaymentResult, "transactionId" | "amount" | "currency">;
type DirectResult =
  | { status: "succeeded"; transactionId: string; amountCents: number; amount?: number; currency: string }
  | { status: "requires_action"; clientSecret: string }
  /** Another price than the pressed one is charged now. Nothing was charged. */
  | { status: "changed"; amountCents: number; currency: string };
type AppResult = {
  success?: boolean;
  message?: string;
  error?: { code?: string; type?: string; decline_code?: string; message?: string };
  data?: {
    subscriptionId?: string; paymentIntentId?: string; clientSecret?: string; status?: string;
    firstChargeAmount?: number; currency?: string;
  };
};
type Attempt = {
  id: string; key: string; terms: string; attribution: Record<string, string>;
  /** `shown` is the total this attempt was pressed under. */
  direct?: Selection & { previous_attempt_id: string; shown?: { amountCents: number; currency: string } };
  busy?: boolean; unconfirmed?: boolean; challenge?: AppResult["data"];
};
// L9 can mount a fresh control for the same purchase. Keep its request and bank challenge in this document only.
const pendingAttempts = new Map<string, { attempt?: Attempt; paidRevision?: number }>();

export interface StripeAddonAttempt {
  mode: "one_tap"; paymentMethod: "card"; attemptId: string; section: number; offerId: string; planId: string; priceListId?: string;
  addonRoute?: Prepared["addonRoute"]; appPlanId?: string; subscriptionId?: string; intentId: string;
  amount: number; currency: string; name: string; previousAttemptId?: string;
  texts?: PaymentTexts; userId?: string; useFallback?: true; fallback?: Prepared["fallback"]; startedAt: number;
}
export type StripeAddonReturn = { attempt: StripeAddonAttempt; clientSecret: string | null; intentId: string | null };
const addonReturnKey = (quote: string) => "lg-dyn-addon-return:" + quote;
const accountUserId = () => (window as Window & { [GLOBAL_ACCOUNT]?: { userId?: string } })[GLOBAL_ACCOUNT]?.userId;

function readMarker(quote: string): StripeAddonAttempt | undefined {
  const saved = readAttemptRecord(addonReturnKey(quote));
  if (saved?.mode === "one_tap" && saved.paymentMethod === "card") return saved as StripeAddonAttempt;
}

export function consumeStripeAddonReturn(quote: string, url: URL): StripeAddonReturn | undefined {
  const params = url.searchParams;
  const flag = params.get(PAY_RETURN);
  if (flag === "1" || flag !== "addon" && !params.has("payment_intent") && !params.has("payment_intent_client_secret")) return;
  const attempt = readMarker(quote);
  const clientSecret = params.get("payment_intent_client_secret");
  const intentId = params.get("payment_intent");
  if (attempt) return { attempt, clientSecret, intentId };
}

function clearMarker(quote: string, id: string) {
  if (readMarker(quote)?.attemptId === id) {
    try { window.sessionStorage.removeItem(addonReturnKey(quote)); } catch { /* Storage unavailable. */ }
  }
}

function rememberChallenge(ctx: Checkout, prepared: Prepared, attempt: Attempt, secret: string, data?: AppResult["data"]) {
  const intentId = data?.paymentIntentId ?? /^(pi_[A-Za-z0-9_]+?)_secret_.+$/.exec(secret)?.[1];
  if (!intentId || !/^pi_[A-Za-z0-9_]+$/.test(intentId) || intentId.includes("_secret_")) throw new Error();
  const saved: StripeAddonAttempt = {
    mode: "one_tap", paymentMethod: "card", attemptId: attempt.id, section: ctx.section(),
    offerId: ctx.req.offerId, planId: ctx.req.planId, priceListId: ctx.req.priceListId,
    addonRoute: prepared.addonRoute, appPlanId: prepared.appPlanId, subscriptionId: data?.subscriptionId, intentId,
    texts: ctx.req.texts,
    amount: data?.firstChargeAmount ?? majorAmount(prepared.amountCents, prepared.currency), currency: data?.currency ?? prepared.currency, name: prepared.productName,
    previousAttemptId: attempt.direct?.previous_attempt_id, userId: prepared.addonRoute ? accountUserId() : undefined,
    useFallback: ctx.selection.use_fallback,
    fallback: ctx.fallback, startedAt: Date.now(),
  };
  // Either bank API may leave the page. Persist its public receipt reference before authorizing that handoff.
  window.sessionStorage.setItem(addonReturnKey(ctx.selection.quote_id), JSON.stringify(saved));
  if (readMarker(ctx.selection.quote_id)?.attemptId !== attempt.id) throw new Error();
  return intentId;
}

type Failure = "account_missing" | "declined" | "no_saved_card" | "technical";
function failureReason(error: unknown): Failure {
  const problem = error as { code?: string; status?: number; type?: string; reason?: string } | null;
  if (problem?.status === 401 || problem?.code === "ACCOUNT_MISSING" || problem?.code === "ACCOUNT_INVALID") return "account_missing";
  if (problem?.type === "card_error" ||
      /declin|insufficient[ _]funds|expired[ _]card/i.test(problem?.code ?? "")) return "declined";
  if (problem?.status !== 402) return "technical";
  return problem.reason === "no_saved_card" ? "no_saved_card" : "declined";
}

function failureText(ctx: Checkout, error: unknown, reason: Failure, fallback: PaymentTextKey) {
  if (reason === "declined") return ctx.text("addon_declined");
  if (reason === "no_saved_card") return ctx.text("addon_no_card");
  if (reason === "account_missing") return ctx.text("addon_sign_in");
  const code = error instanceof ctx.services.CheckoutError ? error.code : undefined;
  // The price sentence says nothing was charged. That is untrue after a paid plan.
  return ctx.text(code === "PLANS_UPSTREAM" ? "addon_failed" : ctx.services.paymentErrorKey(code, fallback));
}

async function stripeForAction(prepared: Prepared) {
  if (!prepared.publishableKey) throw new Error();
  return (await loadStripe())(prepared.publishableKey);
}

function money(transactionId: string | undefined, amount: number, currency: string): Money {
  if (typeof transactionId !== "string" || !transactionId.trim() || transactionId.includes("_secret_") ||
      !Number.isFinite(amount) || amount < 0 || typeof currency !== "string" || !/^[a-z]{3}$/i.test(currency)) throw new Error();
  return { transactionId, amount, currency };
}

async function chargeApp(
  ctx: Checkout, prepared: Prepared, attempt: Attempt,
): Promise<Money> {
  const special = prepared.addonRoute === "special";
  let data = attempt.challenge;
  if (!data) {
    const { accountToken, CheckoutError } = ctx.services;
    const token = accountToken();
    if (!token) throw new CheckoutError("ACCOUNT_MISSING", "");
    if (!prepared.appApiBase || !prepared.appPlanId) throw new Error();
    // Live uses a PayPro upsell after a PayPro primary (controller.ts:3397–3401).
    // Capture the submitting buyer's primary before the app request can yield.
    const primary = ctx.services.loadAttempt(ctx.selection.quote_id);
    const afterPayPro = primary?.paymentMethod === "paypro" && primary.succeeded === true && primary.mode !== "one_tap" &&
      (!primary.memberId || primary.memberId === accountUserId());
    const path = special ? "/stripe/subscription/special" : "/stripe/payment/feature-unlock";
    ctx.beginSubmission();
    const url = prepared.appApiBase.replace(/\/+$/, "") + path;
    const payload = JSON.stringify({
      planId: prepared.appPlanId, ...attempt.attribution,
      shown: { amountCents: prepared.amountCents, currency: prepared.currency.toLowerCase() },
    });
    const response = await ctx.services.accountRequest(bearer => fetch(url, {
      method: "POST", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + bearer, "X-Idempotency-Key": attempt.id },
      body: payload,
    }), true);
    if (response.status >= 500) throw new Error();
    const body = await ctx.services.readBoundedJson<AppResult | null>(response).catch(error => {
      if (response.status === 402 && afterPayPro) return null;
      throw error;
    });
    if (!response.ok || body?.success !== true) {
      // The legacy app can return a confirmed decline in a success-status envelope without a code.
      const declineWording = /^(?:your card was declined|insufficient funds|your card has expired)[.!]?$/i;
      const detail = body?.error;
      const legacyDecline = declineWording.test(body?.message ?? detail?.message ?? "");
      let reason: Failure | undefined;
      if (response.status === 402) {
        const cardError = detail?.type === "card_error" || detail?.code === "card_error" ||
          (typeof detail?.decline_code === "string" && !!detail.decline_code.trim());
        const missingMethod = detail?.code === "PAYMENT_METHOD_REQUIRED" || (body?.success === false && body.message === "No saved card.");
        const declineMessage = legacyDecline || declineWording.test(detail?.message ?? "");
        if ((afterPayPro || missingMethod) && !cardError && !declineMessage) reason = "no_saved_card";
      }
      throw new CheckoutError(detail?.code ?? (legacyDecline ? "declined" : ""), "", response.status, reason);
    }
    data = body.data;
  }
  if (!data || (special && !data.subscriptionId)) throw new Error();
  let id = special ? data.subscriptionId : data.status === "succeeded" ? data.paymentIntentId : undefined;
  if (typeof data.clientSecret === "string" && data.clientSecret && (special || !id)) {
    // A retry can continue this intent even if Stripe.js or the network failed during confirmation.
    attempt.challenge = data;
    ctx.beginSubmission();
    const stripe = await stripeForAction(prepared);
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set(PAY_RETURN, "addon");
    const intentId = rememberChallenge(ctx, prepared, attempt, data.clientSecret, data);
    const confirmation = await stripe.confirmPayment({
      clientSecret: data.clientSecret, redirect: "if_required", confirmParams: { return_url: returnUrl.href },
    }).finally(() => clearMarker(ctx.selection.quote_id, attempt.id));
    if (confirmation.error) throw confirmation.error;
    if (confirmation.paymentIntent?.status !== "succeeded" || confirmation.paymentIntent.id !== intentId) throw new Error();
    attempt.challenge = undefined;
    if (!special) id = confirmation.paymentIntent.id;
  }
  const amount = (special ? data.firstChargeAmount : undefined) ?? majorAmount(prepared.amountCents, prepared.currency);
  return money(id, amount, data.currency ?? prepared.currency);
}

export const mountOneTap: ProviderMount = async (el, req, ctx, prepared) => {
  const render = await ctx.loadAddons();
  if (ctx.active()) return render(el, req, ctx, prepared);
};

async function bankReceipt(ctx: Checkout, returned: StripeAddonReturn): Promise<Money> {
  const { attempt: saved, clientSecret, intentId } = returned;
  if (!intentId || intentId !== saved.intentId || saved.addonRoute !== ctx.prepared.addonRoute ||
      saved.appPlanId !== ctx.prepared.appPlanId || !Number.isFinite(saved.startedAt) ||
      Date.now() - saved.startedAt > 24 * 60 * 60 * 1000 || typeof saved.name !== "string") throw new Error();
  if (saved.userId && saved.userId !== accountUserId()) throw new ctx.services.CheckoutError("ACCOUNT_MISSING", "");
  if (!saved.addonRoute) {
    if (!saved.previousAttemptId) throw new Error();
    const result = await ctx.services.postJson<DirectResult>("stripe/one-tap", {
      ...ctx.selection, attempt_id: saved.attemptId, previous_attempt_id: saved.previousAttemptId, verify_only: true,
    }, { auth: ctx.prepared.identity === "app_account" });
    if (result.status !== "succeeded" || result.transactionId !== saved.intentId || !Number.isSafeInteger(result.amountCents)) throw new Error();
    return money(result.transactionId, result.amount ?? majorAmount(result.amountCents, result.currency), result.currency);
  }
  if (!clientSecret) throw new Error();
  const stripe = await stripeForAction(ctx.prepared);
  const verified = await stripe.retrievePaymentIntent(clientSecret);
  const intent = verified.paymentIntent;
  if (verified.error || intent?.id !== saved.intentId) throw new Error();
  if (intent.status === "canceled" || intent.status === "requires_payment_method") throw new ctx.services.CheckoutError("declined", "");
  if (intent.status !== "succeeded") throw new Error();
  const cents = intent.amount_received ?? intent.amount;
  const currency = intent.currency ?? saved.currency;
  return money(saved.addonRoute === "special" ? saved.subscriptionId : intent.id,
    cents === undefined ? saved.amount : majorAmount(cents, currency), currency);
}

async function resumeBank(ctx: Checkout, returned: StripeAddonReturn) {
  const saved = returned.attempt;
  let receipt: Money;
  ctx.beginSubmission();
  try {
    receipt = await bankReceipt(ctx, returned);
  } catch (error) {
    const reason = failureReason(error);
    const message = failureText(ctx, error, reason, "addon_bank_unverified");
    const redraw = () => {
      if (!ctx.active()) return;
      ctx.el.textContent = "";
      ctx.services.feedback(ctx.el, ctx.text("retry")).showError(message, reason === "declined" ? undefined : () => {
        if (!ctx.active()) return;
        runtime.emit(PAYMENT_RETRIED, { provider: "stripe" });
        void resumeBank(ctx, returned);
      });
    };
    if (reason === "declined") clearMarker(ctx.selection.quote_id, saved.attemptId);
    redraw();
    runtime.emit(PAYMENT_FAILED, { provider: "stripe", reason, error_message: message, payment_method: "card" });
    ctx.fail(reason, reason === "declined" ? undefined : redraw);
    return;
  }
  clearMarker(ctx.selection.quote_id, saved.attemptId);
  ctx.success({ ...receipt, provider: "stripe", paymentMethod: "card", addonId: saved.planId, addonName: saved.name,
    contentName: saved.addonRoute === "special" ? "coaching" : saved.name });
}

export const renderStripeAddons: ProviderMount = async (el, req, ctx, prepared) => {
  if (!ctx.active()) return;
  if (ctx.stripeAddonReturn) return resumeBank(ctx, ctx.stripeAddonReturn);
  const { feedback, labels, loadAttempt, newAttemptId, postJson } = ctx.services;
  const termsNow = () => JSON.stringify([req.priceListId, prepared.amountCents, prepared.currency.toLowerCase(), ctx.selection.use_fallback]);
  let terms = termsNow();
  let ui: ReturnType<typeof feedback> | undefined;
  el.textContent = "";

  function reserve(): Attempt {
    const scope = [ctx.selection.quote_id, req.offerId, req.planId];
    let direct: Attempt["direct"];
    if (prepared.addonRoute) {
      const token = ctx.services.accountToken();
      if (!token) throw new ctx.services.CheckoutError("ACCOUNT_MISSING", "");
      if (!prepared.appApiBase || !prepared.appPlanId) throw new Error();
      scope.push(prepared.addonRoute, accountUserId() || token, prepared.appApiBase.replace(/\/+$/, ""), prepared.appPlanId);
    } else {
      const saved = loadAttempt(ctx.selection.quote_id);
      if (saved?.succeeded !== true || saved.paymentMethod === "paypro") throw new Error();
      direct = { ...ctx.selection, previous_attempt_id: saved.attemptId,
        ...(req.amountCents !== undefined && { shown: { amountCents: prepared.amountCents, currency: prepared.currency.toLowerCase() } }) };
      scope.push("cms", saved.attemptId, ctx.selection.email?.trim().toLowerCase() ?? "");
    }
    const key = JSON.stringify(scope);
    const slot = pendingAttempts.get(key) ?? {};
    // Only a fresh press after this buyer's success can start another charge for this item.
    if (slot.paidRevision && slot.paidRevision > (ctx.addonPreparation?.revision ?? 0)) {
      throw new ctx.services.CheckoutError("ADDON_UNCONFIRMED", "");
    }
    const prior = slot.attempt;
    const bank = readMarker(ctx.selection.quote_id);
    const unresolvedBank = bank && bank.attemptId !== prior?.id && bank.offerId === req.offerId && bank.planId === req.planId &&
      bank.addonRoute === prepared.addonRoute && bank.appPlanId === prepared.appPlanId &&
      bank.previousAttemptId === direct?.previous_attempt_id && (!bank.userId || bank.userId === accountUserId());
    if (prior?.busy || prior?.unconfirmed || unresolvedBank) throw new ctx.services.CheckoutError("ADDON_UNCONFIRMED", "");
    if (prior && prior.terms !== terms && prepared.addonRoute) throw new ctx.services.CheckoutError("ADDON_UNCONFIRMED", "");
    const attempt: Attempt = prior ?? { key, terms, id: newAttemptId(), direct, attribution: direct ? labels(prepared) : firstTouchLabels() };
    attempt.busy = true;
    slot.attempt = attempt;
    pendingAttempts.set(key, slot);
    return attempt;
  }

  function showRevisedTotal() {
    const total = formattedAmount(prepared.amountCents, prepared.currency);
    req.revisedAddon?.(Math.round(majorAmount(prepared.amountCents, prepared.currency) * 100), prepared.currency.toUpperCase());
    ui = feedback(el, ctx.text("pay_amount", { amount: total }));
    ui.showError(ctx.text("addon_revised_total", { total }), () => {
      if (!ui || !ctx.active()) return;
      ui = undefined;
      el.textContent = "";
      void submit();
    });
    ctx.fail("technical");
  }

  async function chargeSavedCard(attempt: Attempt): Promise<Money | undefined> {
    // After a price change, only an already-completed original charge can supply a receipt.
    const verifyOnly = attempt.terms !== terms;
    const body = { ...attempt.direct, attempt_id: attempt.id, labels: attempt.attribution, ...(verifyOnly && { verify_only: true }) };
    const send = () => postJson<DirectResult>("stripe/one-tap", body, { auth: prepared.identity === "app_account" });
    ctx.beginSubmission();
    let result = await send();
    if (result.status === "changed") {
      prepared = { ...prepared, amountCents: result.amountCents, currency: result.currency };
      terms = termsNow();
      return;
    }
    if (result.status === "requires_action") {
      if (verifyOnly) throw new ctx.services.CheckoutError("ADDON_UNCONFIRMED", "");
      if (!result.clientSecret) throw new Error();
      const stripe = await stripeForAction(prepared);
      rememberChallenge(ctx, prepared, attempt, result.clientSecret);
      try { await stripe.handleNextAction({ clientSecret: result.clientSecret }); }
      catch { /* A lost SDK response can hide a completed bank check. */ }
      finally { clearMarker(ctx.selection.quote_id, attempt.id); }
      // The original intent's server-side status decides both success and decline.
      result = await send();
    }
    if (result.status !== "succeeded" || !Number.isSafeInteger(result.amountCents)) throw new Error();
    return money(result.transactionId, result.amount ?? majorAmount(result.amountCents, result.currency), result.currency);
  }

  async function submit() {
    if (!ctx.active()) return;
    let receipt: Money | undefined;
    let attempt: Attempt | undefined;
    try {
      attempt = reserve();
      receipt = prepared.addonRoute ? await chargeApp(ctx, prepared, attempt) : await chargeSavedCard(attempt);
      if (prepared.addonRoute && ctx.addonPreparation) {
        pendingAttempts.set(attempt.key, { paidRevision: ctx.addonPreparation.markPaid() });
      } else pendingAttempts.delete(attempt.key);
      if (!receipt) {
        if (ctx.active()) showRevisedTotal();
        else ctx.fail("technical");
        return;
      }
    } catch (error) {
      const reason = failureReason(error);
      if (attempt) {
        attempt.busy = false;
        if (reason === "declined" || reason === "no_saved_card") {
          const slot = pendingAttempts.get(attempt.key)!;
          if (slot.paidRevision) delete slot.attempt;
          else pendingAttempts.delete(attempt.key);
        } else if (prepared.addonRoute === "feature_unlock" && reason === "technical" && !attempt.challenge) attempt.unconfirmed = true;
      }
      const checkPurchase = attempt && (attempt.unconfirmed || attempt.terms !== terms) ||
        (error instanceof ctx.services.CheckoutError && error.code === "ADDON_UNCONFIRMED");
      const message = checkPurchase ? ctx.text("addon_unconfirmed") : failureText(ctx, error, reason, "addon_failed");
      if (ctx.active()) {
        ui ??= feedback(el, ctx.text("retry"));
        ui.showError(message, checkPurchase || reason === "no_saved_card" ? undefined : () => {
          if (!ctx.active()) return;
          runtime.emit(PAYMENT_RETRIED, { provider: "stripe" });
          if (prepared.addonRoute) ctx.remount();
          else void submit();
        });
      }
      runtime.emit(PAYMENT_FAILED, { provider: "stripe", payment_method: "card", reason, error_message: message });
      ctx.fail(reason);
      return;
    }
    ctx.success({
      ...receipt, provider: "stripe", paymentMethod: "card", addonId: req.planId, addonName: prepared.productName,
      contentName: prepared.addonRoute === "special" ? "coaching" : prepared.productName,
    });
  }
  if (req.amountCents !== undefined && req.amountCents !== prepared.amountCents ||
      req.currency && req.currency.toLowerCase() !== prepared.currency.toLowerCase()) {
    showRevisedTotal();
  } else return submit();
};
