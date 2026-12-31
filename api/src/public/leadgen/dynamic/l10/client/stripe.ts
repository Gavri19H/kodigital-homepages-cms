import { chargeFacts } from "../../l9/client/price";
import { majorAmount, payAmounts } from "./money";
import type { PaymentHost } from "../../client/hooks";
import type { GuardEngine } from "../../l9/client/guards";
import type { Account, SignUpEngine } from "../../l11/client/account";
import type { PublicConnectorsPlan } from "../../l11/shared/project";
import type { PaymentLook } from "./ui";
import {
  PAYMENT_FAILED, PAYMENT_FORM_FAILED, PAYMENT_INFO_ADDED, PAYMENT_RETRIED, currentAccount, purchased, reportOnce, runtime, sharedAttempts, STRIPE_JS_URL,
  type Checkout, type Prepared, type PaymentSuccessExtra, type SavedAttempt, type StripeBankReturn, type StripeReceipt, type StripeServices,
} from "./common";
import { PAY_ATTEMPT, PAY_RETURN, PAY_SECTION } from "../shared/bank-return";
import { showWayOn } from "./way-on";
import { DYN_READY_GLOBAL } from "../../shared/actions";
import type { AdIds, LinkCodes } from "../../shared/attribution";
import { stripeAttribution, stripeTags, stripeTouches } from "../shared/stripe-attribution";

function attributionLabels() {
  const ready = (window as Window & { [DYN_READY_GLOBAL]?: Record<string, unknown> })[DYN_READY_GLOBAL];
  const ads = ready?.["ready:ad_ids"] as AdIds | undefined;
  const codes = ready?.["ready:link_codes"] as LinkCodes | undefined;
  const raw: Record<string, unknown> = { lg_link_discount_code: codes?.discount, lg_link_referral_code: codes?.referral };
  for (const name of stripeTouches) {
    const touch = ads?.[name];
    if (!touch) continue;
    raw["lg_" + name + "_source"] = touch.source;
    for (const tag of stripeTags) raw["lg_" + name + "_" + tag] = touch.utm?.[tag];
    const clicks: Record<string, string> = Object.create(null);
    for (const [key, value] of Object.entries(touch.click_ids ?? {})) {
      if (typeof value !== "string" || !value) continue;
      clicks[key] = value;
      if (JSON.stringify(clicks).length > 500) delete clicks[key];
    }
    if (Object.keys(clicks).length) raw["lg_" + name + "_click_ids"] = JSON.stringify(clicks);
  }
  return stripeAttribution(raw);
}

const provider = "stripe";
type Method = SavedAttempt["paymentMethod"];
type Acquisition = "first" | "returning" | "unknown";
type StripeError = { type?: string; code?: string; message?: string; reason?: string };
type WalletMethods<T> = Partial<Record<"applePay" | "googlePay" | "paypal", T>>;
type WalletEvent = {
  availablePaymentMethods?: WalletMethods<boolean> | null;
  paymentMethods?: WalletMethods<{ available: boolean }> | null;
  paymentFailed?(failure: { reason: "fail"; message: string }): void;
};
type Element = {
  mount(target: HTMLElement): void;
  destroy?(): void;
  on(event: string, listener: (detail: WalletEvent) => void): void;
};
type Options = Record<string, unknown>;
type Elements = {
  create(kind: string, options: Options): Element;
  submit(): Promise<{ error?: StripeError }>;
  update?(options: Options): void;
};
type Confirmation = {
  error?: StripeError;
  paymentIntent?: { status: string; id?: string; amount?: number; amount_received?: number; currency?: string };
  setupIntent?: { status: string; id?: string };
};
type PaymentMethod = { id: string; card?: { funding?: string } };
type Stripe = {
  elements(options: Options): Elements;
  createPaymentMethod(options: { elements: Elements }): Promise<{ error?: StripeError; paymentMethod?: PaymentMethod }>;
  confirmPayment(options: Options): Promise<Confirmation>;
  confirmSetup(options: Options): Promise<Confirmation>;
  handleNextAction(options: { clientSecret: string }): Promise<Confirmation>;
  retrievePaymentIntent(clientSecret: string): Promise<Confirmation>;
  retrieveSetupIntent(clientSecret: string): Promise<Confirmation>;
};
type Factory = (key: string) => Stripe;

const stripeFactory = () => (window as Window & { Stripe?: Factory }).Stripe;
class StripeScriptError extends Error {}

async function loadAttempts(): Promise<Factory> {
  const delays = [400, 1200];
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise<void>((resolve, reject) => {
        document.querySelector('script[src="' + STRIPE_JS_URL + '"]')?.remove();
        const script = document.createElement("script");
        script.setAttribute("src", STRIPE_JS_URL);
        script.async = true;
        script.addEventListener("error", () => {
          script.remove();
          reject(new StripeScriptError("Payment system failed to load."));
        });
        script.addEventListener("load", () => resolve());
        document.head.appendChild(script);
      });
      const factory = stripeFactory();
      if (typeof factory === "function") return factory;
      throw new StripeScriptError("Stripe did not initialize.");
    } catch (error) {
      const failure = error instanceof StripeScriptError ? error : new StripeScriptError("Payment system failed to load.");
      try {
        const nav = window.navigator as Navigator & { connection?: { effectiveType?: string } };
        // Walk controller.ts:314 / analytics.ts:1715–1716. A configured failure row reports the first script error of this load.
        const plan: PublicConnectorsPlan | undefined = attempt === 0 ? undefined
          : JSON.parse(document.getElementById("lg-config")?.textContent || "null")?.dyn?.quote?.connectors;
        if (!plan?.m.payment_form_failed?.length) runtime.emit(PAYMENT_FORM_FAILED, {
          provider, reason: "load_failure", attempt_number: attempt + 1, total_attempts: 3,
          user_agent: nav?.userAgent, connection_type: nav?.connection?.effectiveType ?? "unknown", error_message: failure.message,
        });
      } catch { /* Reporting must not interrupt a retry. */ }
      if (attempt === delays.length) throw failure;
      await new Promise(resolve => setTimeout(resolve, delays[attempt]));
    }
  }
}

export function loadStripe(): Promise<Factory> {
  const factory = stripeFactory();
  if (typeof factory === "function") return Promise.resolve(factory);
  // The card and add-on packs share a document and a single script load.
  const host = runtime.payment as PaymentHost & { stripeLoading?: Promise<Factory> };
  return host.stripeLoading ??= loadAttempts().catch(error => {
    host.stripeLoading = undefined;
    throw error;
  });
}

type Intent = {
  attemptId: string;
  subscriptionId: string;
  clientSecret: string;
  type: "payment" | "setup";
  finalize_token: string;
  amountCents: number;
  currency: string;
  /** Another price than the pressed one is charged now. Nothing was created. */
  changed?: Pick<Prepared, "amountCents" | "currency" | "regularCents" | "renewalCents">;
};
type Proof = { attempt: SavedAttempt; token: string | null };
type Draft = {
  attemptId: string;
  method: Method;
  pm: PaymentMethod;
  intent?: Intent;
  revisedTotal?: boolean;
  replaceCard?: boolean;
};

function isDecline(problem: StripeError | null | undefined): boolean {
  return problem?.type === "card_error" || problem?.type === "validation_error" || problem?.type === "validation" ||
    problem?.code === "card_declined" || problem?.code === "declined";
}

type AccountStatus = { firstAcquisition?: string; pendingPayproOrder?: { orderId?: string } };
async function statusData(ctx: Checkout, token: string | undefined, timeout: number, orderId?: string): Promise<AccountStatus | undefined> {
  const base = ctx.prepared.appApiBase;
  if (!token || !base || ctx.prepared.identity === "email") return;
  const url = base.replace(/\/+$/, "") + "/stripe/subscription/status" + (orderId ? "?orderId=" + encodeURIComponent(orderId) : "");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(undefined); }, timeout);
  });
  try {
    const read = async () => {
      const res = await fetch(url, {
        method: "GET", headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) }, signal: controller.signal,
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      });
      if (!res.ok) return;
      const json = await ctx.services.readBoundedJson<{ success?: boolean; data?: AccountStatus }>(res);
      if (json?.success === true && !controller.signal.aborted) return json.data;
    };
    return await Promise.race([read(), deadline]);
  } catch { return undefined; }
  finally { clearTimeout(timer); }
}

// The attempts this page gave up before their confirmation. They never charge, so the next one needn't wait for them.
const dropped: string[] = [];
// A form that made room for another one lets go of its unconfirmed attempt.
let leaveForm: (() => void) | undefined;
const reportedConflicts = new Set<string>();
async function firstPurchase(ctx: Checkout, receipt: StripeReceipt, token?: string): Promise<Acquisition> {
  const hint = receipt.firstAcquisition;
  const answer = token && (await statusData(ctx, token, 6000, receipt.transactionId))?.firstAcquisition;
  if (answer === "first" || answer === "returning") {
    if ((hint === "first" || hint === "returning") && answer !== hint && !reportedConflicts.has(receipt.transactionId)) {
      reportedConflicts.add(receipt.transactionId);
      console.warn("GOOGLE_FIRST_ACQUISITION_CONFLICT", {
        backend: answer, worker: hint, transactionId: receipt.transactionId, planId: receipt.planId,
      });
    }
    return answer;
  }
  return hint === "returning" ? "returning" : "unknown";
}

export async function mountStripe(ctx: Checkout, returned: StripeBankReturn | undefined, services: StripeServices): Promise<void> {
  const {
    accountToken, CheckoutError, clearAttempt, clearBankToken, labels, loadAttempt,
    newAttemptId, postJson, predictedValue, saveAttempt, saveConfirmation, createPayUI,
  } = services;
  const { prepared, req, selection, text } = ctx;
  const quote = selection.quote_id;
  const authenticated = prepared.identity !== "email";
  const { dyn } = ctx.engine.config as { dyn?: { quote?: { connectors?: PublicConnectorsPlan } } };
  const carrier = currentAccount();
  const waitingForSignUp = !!(carrier && "then" in carrier);
  const moments = dyn?.quote?.connectors?.m;
  const requiresSignUp = !returned && (waitingForSignUp ||
    Object.values(moments ?? {}).some(cells => cells.some(cell => cell.c === "app" && cell.op === "register")));
  const signupSection = requiresSignUp ? ctx.engine.current() : undefined;
  let signupAccount: Partial<Account> | undefined;
  const emitMoments = !selection.use_fallback || (req as { emit_moments?: boolean }).emit_moments !== false;
  let uiHost = ctx.el;
  function showHold(order?: string, message?: string) {
    uiHost.textContent = "";
    ctx.services.feedback(uiHost, text("retry")).showError(message ?? (order ? text("paypro_hold_order", { order }) : text("paypro_hold")));
  }
  let stripe: Stripe;
  let cardGroup: Elements;
  let walletGroup: Elements;
  let card: Element | undefined;
  let wallet: Element | undefined;
  let draft: Draft | undefined;
  let proof: Proof | undefined;
  let busy = false;
  // A mount can disappear while the provider still owns the purchase.
  const page = ctx.engine as typeof ctx.engine & { primaryPayment?: object };
  const owner = {};
  const primary = req.mode === "buy";
  const siblingBusy = () => primary && !!page.primaryPayment && page.primaryPayment !== owner;
  const ownership = "lg-dyn-primary-payment";
  function syncOwner() {
    if (!ctx.active()) {
      window.removeEventListener?.(ownership, syncOwner);
      return;
    }
    if (!primary || page.primaryPayment === owner) return;
    if (siblingBusy() || (ctx.engine as GuardEngine).l9PurchaseMemory?.completed) {
      ui.pay.disabled = true;
      ui.status(text("processing"));
    } else if (!busy && !complete && !awaitingRetry && !held) {
      ui.pay.disabled = false;
      ui.status(walletHint);
    }
  }
  function claim(on: boolean) {
    if (!primary || (!on && page.primaryPayment !== owner)) return;
    page.primaryPayment = on ? owner : undefined;
    window.dispatchEvent?.(new CustomEvent(ownership));
  }
  let refreshingWalletTotal = false;
  let awaitingRetry = false;
  let complete = false;
  let held = false;
  function blocked() {
    if (!held && !returned && !proof) {
      if (requiresSignUp && (!accountToken() || currentAccount() !== signupAccount)) return true;
      const open = services.openPayPro();
      if (open) {
        held = true;
        showHold(open.orderId);
      }
    }
    return held;
  }
  let { amountCents, regularCents, renewalCents } = prepared;
  let currency = prepared.currency.toLowerCase();

  let bootReceipt = returned?.receipt;
  let walletHint = "";
  function readReceipt({ attempt, token }: Proof) {
    const receipt = bootReceipt;
    bootReceipt = undefined;
    return receipt ?? services.finalizeReceipt(quote, attempt, token, authenticated);
  }

  async function bankRefused(): Promise<boolean> {
    const secret = returned?.refusedSecret;
    if (!secret || !prepared.publishableKey) return false;
    try {
      const sdk = (await loadStripe())(prepared.publishableKey);
      const intent = secret.startsWith("seti_") ? (await sdk.retrieveSetupIntent(secret)).setupIntent :
        (await sdk.retrievePaymentIntent(secret)).paymentIntent;
      return !!intent && intent.id === returned.attempt.stripeIntentId &&
        (intent.status === "requires_payment_method" || intent.status === "canceled");
    } catch { return false; }
  }

  async function settle(confirmed: Proof) {
    // Activation can lag behind a successful card or wallet confirmation.
    for (const delay of [0, 500, 1500]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      try { return await finish(confirmed, await readReceipt(confirmed)); }
      catch (error) {
        if (!(error instanceof CheckoutError) || error.code !== "FINALIZE_NOT_ACTIVE") throw error;
        if (!delay && await bankRefused()) throw new CheckoutError("BANK_DECLINED", "");
        if (delay === 1500) throw error;
      }
    }
  }

  // The plan cards and the line about the renewal read these beside Pay.
  function stateCharge() {
    for (const [name, cents] of [["charge", amountCents], ["regular", regularCents], ["renewal", renewalCents]] as const) {
      if (cents !== undefined) ui.pay.setAttribute("data-lg-pay-" + name, String(majorAmount(cents, currency)));
      else ui.pay.removeAttribute("data-lg-pay-" + name);
    }
    ui.pay.setAttribute("data-lg-pay-currency", currency.toUpperCase());
  }

  function showRevisedTotal(): string {
    const total = payAmounts(req.shownAmount, amountCents, currency);
    const message = text("revised_total", { total: total.charged });
    ui.showTotal(message);
    stateCharge();
    ui.pay.textContent = text(amountCents === 0 ? "start_trial" : "pay_amount", { amount: total.pay });
    ui.showCharge(total.beside);
    return message;
  }

  function report(message: string, reason: string, method: Method, retry?: () => void, submitted = false) {
    if (!returned && !submitted && !ctx.active()) return;
    awaitingRetry = true;
    const redraw = () => {
      if (!awaitingRetry || !ctx.active()) return;
      // A matching Checkout can replace the return host during or after a failed finalize.
      if (uiHost !== ctx.el) {
        uiHost = ctx.el;
        ui = createPayUI(uiHost, text);
      }
      const host = uiHost;
      ui.pay.hidden = true;
      ui.express.hidden = true;
      if (reason === "already_purchased") return showWayOn(host, ui, ctx.engine, message, text("continue"));
      ui.showError(message, retry && (() => {
        if (!awaitingRetry || busy || !ctx.active() || host !== ctx.el) return;
        awaitingRetry = false;
        ui.clearError();
        if (emitMoments) runtime.emit(PAYMENT_RETRIED, { provider });
        retry();
      }));
    };
    redraw();
    if (emitMoments) runtime.emit(PAYMENT_FAILED, { reason, error_message: message, payment_method: method, provider });
    ctx.fail(reason, returned && proof && retry ? redraw : undefined);
  }

  function loadFailed(alreadyReported = false) {
    if (!ctx.active() || blocked() || awaitingRetry || complete || busy) return;
    awaitingRetry = true;
    ui.pay.hidden = true;
    ui.express.hidden = true;
    ui.showError(text("load_failed"), () => {
      if (!awaitingRetry || !ctx.active()) return;
      awaitingRetry = false;
      ui.clearError();
      if (emitMoments) runtime.emit(PAYMENT_RETRIED, { provider });
      void install();
    });
    if (emitMoments && !alreadyReported) runtime.emit(PAYMENT_FORM_FAILED, { provider, reason: "load_failure" });
    ctx.fail("technical");
  }

  async function finish(confirmed: Proof, receipt: StripeReceipt) {
    // History can take several seconds. Keep the proof recoverable until the synchronous receipt handoff.
    const acquisition = await firstPurchase(ctx, receipt, accountToken());
    const amount = receipt.amount ?? majorAmount(receipt.amountCents, receipt.currency);
    const planType = receipt.planType;
    const r: Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0] & PaymentSuccessExtra = {
      transactionId: receipt.transactionId, amount, currency: receipt.currency, provider,
      planName: prepared.productName, planType, firstPurchase: acquisition,
      paymentMethod: confirmed.attempt.paymentMethod, cardFunding: receipt.cardFunding ?? confirmed.attempt.cardFunding,
      predictedValue: predictedValue(prepared, amount), contentName: "plan_" + planType,
    };
    await reportOnce(quote, confirmed.attempt, replay => {
      complete = true;
      proof = undefined;
      draft = undefined;
      const saved = loadAttempt(quote);
      if (saved?.attemptId === confirmed.attempt.attemptId && saved.succeeded) {
        clearBankToken(quote, saved.attemptId);
        return;
      }
      if (!saved || saved.attemptId === confirmed.attempt.attemptId) saveAttempt(quote, { ...confirmed.attempt, succeeded: true });
      clearBankToken(quote, confirmed.attempt.attemptId);
      ctx.success(replay || receipt.replay ? { ...r, replay: true } : r, receipt.planId);
    });
  }

  function dropDraft() {
    if (draft?.intent) {
      dropped.push(draft.attemptId);
      clearBankToken(quote, draft.attemptId, true);
    }
    draft = undefined;
  }
  leaveForm?.();
  // While its reply still travels there is no intent: confirm drops that attempt itself.
  leaveForm = () => { if (draft?.intent && !ctx.active()) dropDraft(); };

  async function confirm(method: Method, event?: WalletEvent) {
    const names = req.names?.(true);
    const crossedOnly = names?.includes("crossed") && !names.includes("regular");
    const shown = req.amountCents === undefined ? undefined : {
      amountCents, currency,
      regularCents: names && !names.includes("regular") && !crossedOnly ? undefined : regularCents,
      ...(crossedOnly && { crossedOnly }),
      renewalCents: names && !names.includes("renewal") ? undefined : renewalCents,
    };
    const group = method === "card" ? cardGroup : walletGroup;
    if (draft && draft.method !== method) dropDraft();
    if (emitMoments && (!draft || draft.revisedTotal)) {
      const cents = Math.round(majorAmount(amountCents, currency) * 100);
      runtime.emit(PAYMENT_INFO_ADDED, {
        ...chargeFacts(cents, Math.round(majorAmount(regularCents ?? amountCents, currency) * 100)),
        plan_id: prepared.appPlanId ?? req.planId, plan_type: prepared.planType ?? prepared.productKind,
        amount: majorAmount(amountCents, currency), currency: currency.toUpperCase(), payment_method: method, provider,
      });
    }
    if (!draft || draft.replaceCard || draft.revisedTotal && method === "digital_wallet") {
      // A wallet sheet authorizes a particular total. Only its new confirm event can supply a replacement PM.
      if (method === "digital_wallet" && !event) { showMethods(); return; }
      const submitted = await group.submit();
      if (submitted.error) throw submitted.error;
      if (!ctx.active() || blocked()) return;
      const result = await stripe.createPaymentMethod({ elements: group });
      if (result.error || !result.paymentMethod?.id) throw result.error;
      if (!ctx.active() || blocked()) return;
      if (draft && draft.pm.card?.funding === result.paymentMethod.card?.funding) draft.pm = result.paymentMethod;
      else {
        dropDraft();
        draft = { attemptId: newAttemptId(), pm: result.paymentMethod, method };
      }
    }
    draft.replaceCard = false;
    draft.revisedTotal = false;
    const attemptId = draft.attemptId;
    const funding = draft.pm.card?.funding;
    const intent = draft.intent ??= await postJson<Intent>("stripe/intent", {
      ...selection, variant_id: ctx.engine.config.funnel_variant_id, attempt_id: attemptId, ...sharedAttempts(quote, dropped), shown,
      labels: { ...labels(prepared), ...attributionLabels(), ...(funding ? { card_funding: funding } : {}) },
    }, { auth: authenticated });
    // This form was replaced while the reply travelled. The new form begins an attempt of its own.
    if (!ctx.active() || blocked()) return dropDraft();
    const revise = () => {
      // A comparison replaces every price. An existing invoice only sets today's amount due.
      const total = intent.changed ?? intent;
      if (intent.changed) {
        draft!.intent = undefined;
        ({ regularCents, renewalCents } = intent.changed);
      }
      amountCents = total.amountCents;
      currency = total.currency.toLowerCase();
      draft!.revisedTotal = true;
      const message = showRevisedTotal();
      event?.paymentFailed?.({ reason: "fail", message });
      cardGroup.update?.({ amount: amountCents, currency });
      refreshingWalletTotal = true;
      mountWallet();
      // The renewal can change while the total prompt stays identical.
      ui.pay.setAttribute("data-lg-pay-reopened", "true");
      showMethods();
    };
    if (intent.changed) return revise();
    if (intent.attemptId !== attemptId || !intent.subscriptionId || !intent.clientSecret || !intent.finalize_token ||
        !Number.isSafeInteger(intent.amountCents) || intent.amountCents < 0 || !intent.currency ||
        (intent.type !== "payment" && intent.type !== "setup")) throw new Error();
    if (intent.amountCents !== amountCents || intent.currency.toLowerCase() !== currency) return revise();
    const attempt: SavedAttempt = {
      attemptId, section: ctx.section(), offerId: req.offerId, planId: req.planId, priceListId: req.priceListId,
      subscriptionId: intent.subscriptionId, paymentMethod: method, cardFunding: funding, checkoutSource: req.checkoutSource,
      stripeIntentId: /^(pi_[A-Za-z0-9_]+?|seti_[A-Za-z0-9_]+?)_secret_/.exec(intent.clientSecret)?.[1],
      identity: prepared.identity, texts: req.texts, emitMoments: req.emit_moments,
      ...(selection.use_fallback && { useFallback: true, fallback: ctx.fallback }),
    };
    const candidate = { attempt, token: intent.finalize_token };
    const url = new URL(window.location.href);
    url.searchParams.set(PAY_RETURN, "1");
    // Enough for a browser that remembers nothing. The card company adds its own proof to this address.
    url.searchParams.set(PAY_ATTEMPT, attemptId);
    url.searchParams.set(PAY_SECTION, String(attempt.section));
    const options = {
      clientSecret: intent.clientSecret, redirect: "if_required",
      confirmParams: { return_url: url.href, payment_method: draft.pm.id },
    };
    try { saveConfirmation(quote, attempt, candidate.token); }
    catch { throw new CheckoutError("SESSION_UNAVAILABLE", ""); }
    proof = candidate;
    draft = undefined;
    const setup = intent.type === "setup";
    let result: Confirmation;
    try {
      result = setup ? await stripe.confirmSetup(options) : await stripe.confirmPayment(options);
    } catch {
      // The response can be lost after authorization. Finalize the original attempt to find out.
      return;
    }
    if (isDecline(result.error)) throw result.error;
    const status = (setup ? result.setupIntent : result.paymentIntent)?.status;
    if (status === "requires_payment_method" || status === "canceled") throw new CheckoutError("declined", "");
  }

  async function pay(method: Method, event?: WalletEvent) {
    if (busy || complete || awaitingRetry || !ctx.active() || blocked()) return;
    if (siblingBusy()) {
      event?.paymentFailed?.({ reason: "fail", message: text("processing") });
      return;
    }
    if (req.mode === "buy" && !proof && !returned) {
      const memory = (ctx.engine as GuardEngine).l9PurchaseMemory;
      memory?.check?.();
      if (memory?.completed || !ctx.active()) return;
    }
    claim(true);
    ctx.beginSubmission?.();
    busy = true;
    let owned = false;
    ui.pay.removeAttribute("data-lg-pay-reopened");
    ui.busy(true);
    ui.status(text("processing"));
    try {
      if (!proof) await confirm(method, event);
      if (proof) {
        // Finish an already confirmed charge even if its old form was detached in the meantime.
        await settle(proof);
      }
    } catch (error) {
      if (complete) return;
      const submitted = !!proof;
      const problem = error as StripeError | null;
      const code = problem?.code;
      const expired = code === "FINALIZE_GONE";
      // Another tab replaced this attempt before it was paid.
      const replaced = expired && problem?.reason === "unpaid";
      const bankDeclined = code === "BANK_DECLINED" || expired && returned?.failed;
      const declined = bankDeclined || isDecline(problem);
      const reason = code === "PURCHASE_ALREADY_ACTIVE" ? "already_purchased" :
        code === "ACCOUNT_MISSING" || code === "ACCOUNT_INVALID" ? "account_missing" : declined ? "declined" : "technical";
      owned = reason === "already_purchased";
      const terminal = owned || code === "FINALIZE_NOT_OWNER" || expired && !replaced;
      const message = text(bankDeclined ? "bank_declined" : declined ? "declined" :
        // After the confirmation the price sentence would be untrue: it says nothing was charged.
        proof && code === "PLANS_UPSTREAM" ? "finalize_failed" : services.paymentErrorKey(replaced ? "ATTEMPT_SUPERSEDED" : code, proof ? "finalize_failed" : "technical"));
      if (returned && purchased()) {
        // Paid in another tab meanwhile: no message, and no way to a second payment.
        if (proof && (declined || terminal || replaced)) {
          clearAttempt(quote, proof.attempt.attemptId);
          clearBankToken(quote, proof.attempt.attemptId, declined);
        }
        proof = undefined;
        uiHost.textContent = "";
        ctx.fail(reason);
        return;
      }
      if (proof && !declined && !expired) {
        // A missing receipt is not evidence of a failed charge. Only recheck this attempt.
        awaitingRetry = true;
        ctx.whenMounted(() => {
          if (!awaitingRetry) return;
          if (uiHost !== ctx.el) { uiHost = ctx.el; ui = createPayUI(uiHost, text); }
          ui.pay.hidden = ui.express.hidden = true;
          ui.showError(message, () => {
            if (!ctx.active() || busy || !awaitingRetry) return;
            awaitingRetry = false;
            if (emitMoments) runtime.emit(PAYMENT_RETRIED, { provider });
            void pay(method);
          });
        });
        return;
      }
      if (declined || terminal || replaced || code === "ATTEMPT_SUPERSEDED") {
        const id = draft?.attemptId ?? proof?.attempt.attemptId;
        if (id) { clearAttempt(quote, id); clearBankToken(quote, id, declined); if (declined) dropped.push(id); }
        draft = undefined;
        proof = undefined;
      }
      if (ctx.active()) event?.paymentFailed?.({ reason: "fail", message });
      report(message, reason, method, bankDeclined || replaced && returned ? ctx.remount : terminal ? undefined : () => {
        if (proof || draft) void pay(method);
        else showMethods();
      }, submitted);
    } finally {
      busy = false;
      if (complete || !proof && !awaitingRetry) claim(false);
      refreshingWalletTotal = false;
      if (ctx.active() && uiHost === ctx.el) {
        ui.busy(complete || awaitingRetry && !owned);
        ui.status(complete || awaitingRetry ? "" : walletHint);
      }
    }
  }

  let walletsAvailable = false;
  function showMethods() {
    ui.pay.hidden = false;
    ui.express.hidden = !walletsAvailable;
    // During repricing, pay's finally enables the form after the plan cards redraw.
    if (busy) return;
    ui.busy(false);
    if (siblingBusy()) syncOwner();
    else ui.status(walletHint);
  }

  function elements(types: string[], fields?: PaymentLook["card_fields"]) {
    const options: Options = {
      mode: "subscription", amount: amountCents, currency, paymentMethodCreation: "manual", paymentMethodTypes: types,
    };
    const theme = fields === "boxed" ? "stripe" : fields === "filled" ? "flat" : undefined;
    if (theme) {
      // Stripe's iframe needs concrete colours from this checkout's theme.
      const style = typeof getComputedStyle === "function" ? getComputedStyle(ui.payment) : undefined;
      const role = (name: string) => style?.getPropertyValue("--lg-role-" + name).trim() ||
        style?.getPropertyValue("--lg-dyn-role-" + name).trim();
      const colorBackground = role("card_background");
      const colorText = role("text_primary");
      options.appearance = colorBackground && colorText ? { theme, variables: { colorBackground, colorText } } : { theme };
    }
    return stripe.elements(options);
  }

  function destroyWallet() {
    const previous = wallet;
    wallet = undefined;
    previous?.destroy?.();
  }

  let noPaypal = false;
  function mountWallet(): void {
    destroyWallet();
    ui.express.textContent = "";
    walletsAvailable = false;
    walletHint = "";
    ui.express.hidden = true;
    if (!busy) ui.status("");
    // PayPal is off unless the offer ticks it. Its approval returns through the same intent as a bank check.
    const { apple_pay, google_pay } = prepared.wallets;
    const paypal = !noPaypal && prepared.wallets.paypal;
    if (!apple_pay && !google_pay && !paypal) return;
    // An account with PayPal off can refuse it. Rebuild once without PayPal; the card form stays.
    function refused() {
      if (!ctx.active() || uiHost !== ctx.el || (busy && !refreshingWalletTotal) || complete || awaitingRetry || blocked()) return;
      if (!paypal) return loadFailed();
      noPaypal = true;
      mountWallet();
    }
    let element: Element;
    try {
      walletGroup = elements(paypal ? ["card", "link", "paypal"] : ["card", "link"]);
      element = walletGroup.create("expressCheckout", {
        buttonType: { applePay: "buy", googlePay: "buy", ...(paypal && { paypal: "buynow" }) },
        paymentMethods: {
          applePay: apple_pay ? "auto" : "never", googlePay: google_pay ? "auto" : "never",
          amazonPay: "never", klarna: "never", paypal: paypal ? "auto" : "never", link: "never",
        },
      });
    } catch (error) {
      if (paypal) return refused();
      throw error;
    }
    wallet = element;
    element.on("confirm", event => { if (wallet === element) void pay("digital_wallet", event); });
    function updateWallets(found: WalletMethods<boolean> | null | undefined) {
      if (wallet !== element || found === undefined) return;
      walletsAvailable = !!(apple_pay && found?.applePay || google_pay && found?.googlePay || paypal && found?.paypal);
      walletHint = walletsAvailable ? "" : text("wallet_unavailable");
      if (ctx.active() && !awaitingRetry && !complete) {
        ui.express.hidden = !walletsAvailable;
        if (!busy && !siblingBusy()) ui.status(walletHint);
      }
    }
    element.on("ready", event => updateWallets(event?.availablePaymentMethods));
    // Walk controller.ts:3005 reads each method's availability from the change event.
    element.on("availablepaymentmethodschange", event => {
      const methods = event?.paymentMethods;
      updateWallets(methods && {
        applePay: methods.applePay?.available,
        googlePay: methods.googlePay?.available,
        paypal: methods.paypal?.available,
      });
    });
    element.on("loaderror", () => { if (wallet === element) refused(); });
    element.mount(ui.express);
  }

  let checkedHold = false;
  async function checkHold() {
    if (!authenticated || checkedHold || selection.use_fallback) return;
    checkedHold = true;
    const section = ctx.engine.current();
    const token = accountToken();
    const data = await statusData(ctx, token, 3000);
    const hold = data?.pendingPayproOrder;
    if (!hold || typeof hold !== "object" || !ctx.active() || ctx.engine.current() !== section ||
        token !== accountToken() || complete || proof || blocked()) return;
    held = true;
    card?.destroy?.();
    destroyWallet();
    showHold(typeof hold.orderId === "string" ? hold.orderId : undefined, signupAccount?.paypro_pending);
  }

  async function install() {
    try {
      if (!prepared.publishableKey) throw new Error();
      const factory = await loadStripe();
      if (!ctx.active() || blocked()) return;
      if (requiresSignUp) {
        if (ctx.engine.current() !== signupSection) return;
        await checkHold();
        if (!ctx.active() || ctx.engine.current() !== signupSection || blocked()) return;
      }
      stripe = factory(prepared.publishableKey);
      card?.destroy?.();
      ui.payment.textContent = "";
      cardGroup = elements(["card"], (req as { look?: PaymentLook }).look?.card_fields);
      mountWallet();
      const siteName = document.title?.trim();
      card = cardGroup.create("payment", {
        ...(siteName && { business: { name: siteName } }),
        wallets: { applePay: "never", googlePay: "never" },
        // Stripe collects billing details inside its iframe. The quote profile is never copied into a PM.
        fields: { billingDetails: { name: "auto", email: "auto", phone: "auto", address: "if_required" } },
      });
      card.on("change", () => {
        // Before confirmation a changed card requires its own payment method and attempt.
        if (!busy && draft?.method === "card") {
          if (draft.revisedTotal) draft.replaceCard = true;
          else dropDraft();
        }
      });
      card.on("loaderror", () => loadFailed());
      card.mount(ui.createCardMount?.() ?? ui.payment);
      if (!awaitingRetry) showMethods();
      if (!requiresSignUp) void checkHold();
    } catch (error) { loadFailed(error instanceof StripeScriptError); }
  }

  if (requiresSignUp) {
    // Walk 6620ff0 controller.ts:1566-1595,1619-1633 waits for registration before offering payment.
    signupAccount = await carrier;
    if (!ctx.active() || signupAccount !== currentAccount()) return;
    if (!signupAccount?.accessToken) {
      // An existing address never reaches payment: the visitor goes back to the email screen
      // (its answer may already have taken them there) and the Checkout reports account_missing.
      const signUp = ctx.engine as SignUpEngine;
      if (ctx.engine.current() === signupSection) {
        if (signUp.retryFailedSignUp?.(waitingForSignUp) === "existing_account") ctx.fail("account_missing");
      } else if (signUp.existingAccount?.()) ctx.fail("account_missing");
      return;
    }
    if (ctx.engine.current() !== signupSection) return;
  }
  if (blocked()) return;
  let ui = createPayUI(uiHost, text);
  ui.pay.addEventListener("click", () => { void pay("card"); });
  ui.pay.hidden = true;
  if (requiresSignUp) ui.pay.disabled = true;
  ui.express.hidden = true;
  if (primary) {
    window.addEventListener?.(ownership, syncOwner);
    if (!returned && siblingBusy()) syncOwner();
  }
  if (!returned) {
    // Without the operator's own words the button names the amount.
    const total = payAmounts(req.shownAmount, amountCents, currency);
    const label = amountCents === 0 ? "start_trial" : req.texts?.pay === undefined ? "pay_amount" : "pay";
    const revised = req.amountCents !== undefined && (req.amountCents !== amountCents || req.currency?.toLowerCase() !== currency);
    ui.pay.textContent = text(label, { amount: total.pay }) +
      (revised && label === "pay_amount" && req.texts?.pay_amount && !req.texts.pay_amount.includes("{amount}") ? " " + total.pay : "");
    ui.showCharge(total.beside);
    if (selection.use_fallback && revised) showRevisedTotal();
    else stateCharge();
    return install();
  }
  const { attempt, token } = returned;
  if (token === undefined) {
    clearAttempt(quote, attempt.attemptId);
    report(text("bank_unverified"), "technical", attempt.paymentMethod);
  } else {
    proof = { attempt, token };
    await pay(attempt.paymentMethod);
  }
}
