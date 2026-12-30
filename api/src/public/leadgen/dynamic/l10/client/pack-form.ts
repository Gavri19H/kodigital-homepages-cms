import type { LgDynEngineApi } from "../../client/hooks";
import {
  accountToken, checkoutSection, currentAccount, loadAttempt, runtime, saveConfirmation, type Checkout, type PaymentRequest, type PayProAttempt, type Prepared,
  type BankReturn, type ProviderMount, type Selection, type StripeBankReturn, type StripeHost, type checkoutServices,
} from "./common";
import { notifyCompleted, payProTokenCheck, refreshAccount } from "./account";
import { methodChoice } from "./choice";
import { chargeUnits, majorAmount } from "./money";
import type { View, Returning } from "./pack";
import type { CheckoutTools } from "./pack-checkout";
import type { PaymentLook } from "./ui";

const tabPayPro = new Map<string, PayProAttempt>();

function stripeBankReturn({ attempt, token, receipt, bankSearch }: BankReturn): StripeBankReturn {
  const result: StripeBankReturn = { attempt, token, receipt };
  if (!bankSearch) return result;
  const params = new URLSearchParams(bankSearch);
  const status = params.get("redirect_status");
  result.failed = status === "failed" || status === "canceled";
  const id = attempt.stripeIntentId;
  if (!result.failed || !id) return result;
  const key = id.startsWith("seti_") ? "setup_intent" : "payment_intent";
  const secret = params.get(key + "_client_secret");
  if (params.get(key) === id && secret?.startsWith(id + "_secret_")) {
    result.refusedSecret = secret;
  }
  return result;
}

// A successful prepare supplies this pack. The host can recover receipts before any form is opened.
async function renderForm({ view, returning, selection, prepared, fallback, prepare, engine, tools, core, state, host, loadProviderPack, oneTap }: {
  view: View; returning?: Returning; selection: Selection; prepared: Prepared; fallback?: Prepared["fallback"];
  prepare(input?: Selection): Promise<Prepared>; engine: LgDynEngineApi; tools: CheckoutTools; core: typeof checkoutServices;
  state: { pending?: Returning }; host: StripeHost; loadProviderPack: typeof import("./pack").loadProviderPack; oneTap: ProviderMount;
}) {
  const { req } = view;
  const quote = selection.quote_id;
  const bank = returning && "token" in returning ? returning : undefined;
  const stripeAddonReturn = returning && "clientSecret" in returning ? returning : undefined;
  const payProReturn = returning && "outcome" in returning ? returning : undefined;
  const cardReturn = bank ?? stripeAddonReturn;
  let useFallback = selection.use_fallback;
  const texts = req.texts ?? returning?.attempt.texts;
  const current = () => returning?.view ?? view;
  const preparing = () => view.active() && current() === view;
  function whenMounted(draw: () => void) {
    if (returning && state.pending === returning) returning.redrawRetry = draw;
    if (current().active()) draw();
  }
  if (!preparing()) return;
  if (cardReturn?.attempt.useFallback) {
    if (!fallback) {
      // Older card attempts recorded the fallback flag before recording its public IDs.
      fallback = prepared.fallback;
      if (!fallback) throw new Error();
      prepared = await prepare({ quote_id: quote, offer_id: fallback.offerId, product_id: fallback.productId });
      if (!preparing()) return;
    }
    cardReturn.attempt.fallback = fallback;
  }
  if (!returning && req.mode === "one_tap" && prepared.provider === "paypro") {
    const previous = loadAttempt(quote);
    if (previous?.succeeded === true && previous.paymentMethod !== "paypro" && previous.offerId === req.offerId) {
      fallback = prepared.fallback;
      if (previous.useFallback !== true || !fallback || fallback.offerId !== previous.fallback?.offerId) throw new Error();
      selection.use_fallback = useFallback = true;
      prepared = await prepare();
      if (!preparing()) return;
    }
  }
  if ((!returning || stripeAddonReturn && !stripeAddonReturn.attempt.addonRoute) && prepared.identity === "email") {
    const email = tools.emailAnswer(engine);
    if (!email) throw new core.CheckoutError("EMAIL_REQUIRED", "");
    // Only the server knows the offer identity. Attach the quote answer once
    // it confirms email checkout; app-account offers never receive this body.
    selection.email = email;
  }
  const { provider, addonPackUrl } = prepared;
  const planId = prepared.appPlanId ?? req.planId;
  // Keep the submitting caller when a matching bank-return checkout replaces its UI.
  let caller = view;
  let finished = false;
  // A Checkout part emits the receipt with its own offer facts, including after a bank return.
  function checkoutOwnsReceipt() {
    return caller.req.emit_moments === true && caller.req.checkoutSource !== undefined;
  }
  const services: Checkout["services"] = {
    ...core, ...tools, accountToken, loadAttempt,
    saveConfirmation(id, attempt, token) {
      if (checkoutOwnsReceipt()) attempt.emitMoments = false;
      saveConfirmation(id, attempt, token);
    },
    beforePayProMint: payProTokenCheck(engine.config, provider === "paypro" && !returning),
    notifyCompleted: (quote, attemptId) => notifyCompleted(core, quote, attemptId),
    saveAttempt(id, attempt, key) {
      if (!key && attempt.paymentMethod === "paypro") {
        attempt.memberId ??= currentAccount()?.userId;
        tabPayPro.set(id, attempt);
      }
      tools.saveAttempt(id, attempt, key);
    },
    clearAttempt(id, attemptId, key) {
      if (!key && tabPayPro.get(id)?.attemptId === attemptId) tabPayPro.delete(id);
      tools.clearAttempt(id, attemptId, key);
    },
    openPayPro() {
      const saved = tabPayPro.get(quote) ?? loadAttempt(quote);
      return saved?.paymentMethod === "paypro" && !saved.succeeded &&
        (!saved.memberId || saved.memberId === currentAccount()?.userId) ? saved : undefined;
    },
  };
  const look = (req as { look?: PaymentLook }).look;
  const choice = provider === "stripe" && prepared.wallets?.layout === "choice";
  if (look || choice) {
    services.createPayUI = (el, text) => {
      const ui = tools.createPayUI(el, text, look);
      return choice ? methodChoice(ui, text) : ui;
    };
  }
  // A page drawn from a PayPro offer counted in PayPro's units. The card form counts in Stripe's (ISK).
  const cardUnits = useFallback && req.amountCents !== undefined && req.currency ? {
    amountCents: chargeUnits(100 * majorAmount(req.amountCents, req.currency, "paypro"), req.currency, "stripe"),
  } : undefined;
  const ctx: Checkout = {
    addonPreparation: view.addonPreparation,
    get el() { return current().el; },
    req: { ...req, ...cardUnits, quote, texts }, text: services.paymentText(texts), engine, selection, prepared, payProReturn, stripeAddonReturn, fallback, services,
    section: () => checkoutSection(current().el, engine),
    active: () => current().active(), whenMounted,
    beginSubmission() { caller = current(); },
    loadAddons: () => loadProviderPack(provider === "paypro" ? "paypro-addons" : "addons", addonPackUrl, () => host.mountAddons),
    remount(switchToCard) {
      const target = current();
      if (!target.active()) return;
      if (returning) state.pending = undefined;
      const next: PaymentRequest = { ...caller.req, use_fallback: switchToCard || useFallback };
      const card = switchToCard ? prepared?.fallback : fallback;
      if (!returning && req.mode === "one_tap" && provider === "stripe" && prepared.addonRoute) {
        next.retryAddon = caller.cb.retryAddon;
        next.amountCents ??= prepared.amountCents;
        next.currency ??= prepared.currency;
      }
      host.mount(target.el, next, caller.cb, card);
    },
    fail(reason, redrawRetry) {
      if (returning && !redrawRetry) (engine as typeof engine & { bankReturning?: boolean }).bankReturning = false;
      if (returning && state.pending === returning) {
        if (redrawRetry) returning.redrawRetry = redrawRetry;
        else state.pending = undefined;
      }
      caller.cb.fail(reason);
    },
    success(receipt, finalizedPlanId = planId) {
      if (finished) return;
      finished = true;
      if (state.pending === returning) state.pending = undefined;
      const result = { ...receipt, currency: receipt.currency.toUpperCase() };
      if (!checkoutOwnsReceipt()) services.publish({ ...caller.req, quote }, result, finalizedPlanId);
      caller.cb.success(result);
    },
  };
  if ((cardReturn || useFallback) && provider !== "stripe" || payProReturn && provider !== "paypro") throw new Error();
  if (provider === "paypro") {
    const render = await loadProviderPack("paypro", prepared.payproPackUrl, () => host.mountPayPro);
    if (!preparing()) return;
    if (req.mode === "buy") {
      if (payProReturn) payProReturn.started = true;
      await render(ctx.el, ctx.req, ctx, prepared);
      return;
    }
  }
  if (req.mode === "one_tap") {
    if (returning) {
      await ctx.loadAddons();
      if (!preparing()) return;
      returning.started = true;
    }
    await oneTap(ctx.el, ctx.req, ctx, prepared);
  } else if (provider === "stripe") {
    const mountStripe = await loadProviderPack("stripe", prepared.stripePackUrl, () => host.mountStripe);
    if (!preparing()) return;
    if (returning) returning.started = true;
    await mountStripe(ctx, bank && stripeBankReturn(bank), services);
  } else {
    throw new Error();
  }
}

const form = { renderForm, refreshAccount };
export type CheckoutForm = typeof form;
(runtime.payment as StripeHost).checkoutForm = form;
