import { majorAmount, payAmounts } from "./money";
import { appendSpinner, stylePaymentButton } from "./ui";
import {
  cleanPayProReturnUrl, currentAccount, loadAttempt, PAYMENT_FAILED, PAYMENT_FORM_FAILED, PAYMENT_INFO_ADDED, PAYMENT_RETRIED, PAYPRO_RETURN, runtime, saveAttempt,
  type Checkout, type CheckoutError, type PayProAttempt, type PayProReturn, type ProviderMount,
} from "./common";
import { showWayOn } from "./way-on";

const provider = "paypro";
// A plan change mounts a fresh form. Only a recovered redirect can be replaced there.
let recoveredRedirect: { attemptId: string; quote: string; memberId?: string; offerId: string; section: number } | undefined;
// Back from PayPro can load the page anew. Until its first press, the attempt that left from here can be replaced.
let exitSignalled = false;
let freshBack = (window.performance?.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined)?.type === "back_forward";
const storeOrigin = "https://store.payproglobal.com";
// l7/client/triggers.ts listens: an unpaid buyer stands on the checkout again after Back.
export const UNPAID_BACK = "lg-dyn-unpaid-back";
const purchaseCompleted = "purchase_completed";
const cookieAttributes = "; path=/lg/dyn/pay/paypro; max-age=3600; SameSite=None; Secure";
const returnSlot = (quote: string) => "paypro-return:" + quote;
const upsellKey = (quote: string, offerProduct: string) => "paypro-upsell-attempt:" + quote + ":" + offerProduct;

function returnKey(quote: string) {
  let selection: string | null = null;
  try { selection = window.sessionStorage.getItem(returnSlot(quote)); } catch { /* Storage unavailable. */ }
  return selection ? upsellKey(quote, selection) : undefined;
}

export function consumePayProReturn(quote: string): PayProReturn | "frame" | undefined {
  const url = new URL(window.location.href);
  if (url.searchParams.get(PAYPRO_RETURN) !== "1") return;
  const value = url.searchParams.getAll("outcome").pop() ?? "";
  const outcome = ["completed", "declined", "waiting", "review"].includes(value) ? value : "unknown";
  const key = returnKey(quote);
  const attempt = loadAttempt(quote, key);
  const pending = attempt?.paymentMethod === "paypro" && !attempt.succeeded && !(attempt as AddonAttempt).retryable;
  const savedQuery = pending && attempt.returnQuery;
  if (savedQuery && savedQuery.pathname === url.pathname && typeof savedQuery.search === "string" && savedQuery.search.startsWith("?")) {
    url.search = savedQuery.search;
  }
  if (pending && attempt.redirected && outcome !== "declined") {
    // PayPro itself reported back. Money may be on its way, so Back no longer replaces this attempt,
    // even when no payment form opens on this page.
    delete attempt.redirected;
    saveAttempt(quote, attempt, key);
  }
  window.history.replaceState(window.history.state, "", cleanPayProReturnUrl(url).href);
  if (window.parent && window.parent !== window) {
    if (pending) window.parent.postMessage({ type: "returned", outcome }, window.location.origin);
    return "frame";
  }
  if (pending) return { attempt, outcome };
}

type Order = { attemptId?: string; orderId?: string };
type Subscription = { provider?: string; status?: string; planId?: string; providerOrderId?: string; currentPeriodEnd?: string | null };
type Status = {
  success?: boolean;
  data?: {
    hasPrimarySubscription?: boolean;
    isPremium?: boolean;
    firstAcquisition?: string;
    pendingPayproOrder?: Order;
    payproMonetaryReceipts?: (Order & { applied?: boolean })[];
    payproOrderOutcomes?: (Order & { outcome?: string })[];
    primarySubscription?: Subscription;
    specialSubscription?: Subscription;
    purchasedFeatureUnlocks?: string[];
  };
};

function textId(value: unknown) {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function confirmedPrimary(status: Status, _attempt: PayProAttempt, planId: string, expectedOrderId?: string) {
  const row = status.data?.primarySubscription;
  if (status.data?.hasPrimarySubscription !== true || row?.provider !== "payproglobal" || row.planId !== planId ||
      !["active", "trialing", "past_due"].includes(row.status ?? "") ||
      (row.currentPeriodEnd != null && !(Date.parse(row.currentPeriodEnd) > Date.now()))) return;
  const orderId = textId(row.providerOrderId);
  if (!orderId || expectedOrderId !== undefined && expectedOrderId !== orderId) return;
  return { transactionId: "paypro_" + orderId, orderId };
}

type AddonEvidence = { priorOrders: string[]; entitlementOnlyMs: number };
type AddonAttempt = PayProAttempt & { priorOrders?: string[]; entitlementOnlyUntil?: number; retryable?: true };

function addonReceiptAllows(status: Status, attempt: AddonAttempt, expected?: string, specialOrder?: string) {
  const receipts = status.data?.payproMonetaryReceipts ?? [];
  const own = receipts.filter(row => row?.attemptId === attempt.attemptId);
  const foreign = receipts.filter(row => textId(row?.attemptId) && row.attemptId !== attempt.attemptId && textId(row.orderId));
  const order = specialOrder ?? expected;
  if (order && foreign.some(row => row.orderId === order)) return false;
  if (own.some(row => row.applied === true && textId(row.orderId) && (!order || row.orderId === order))) return true;
  if (own.some(row => row.applied === false) || attempt.entitlementOnlyUntil !== undefined && Date.now() >= attempt.entitlementOnlyUntil) return false;
  if (specialOrder) return true; // The special row identifies its own provider order.
  // Feature unlocks and some legacy coaching rows have no order id. An unrelated historical
  // purchase is harmless, but a fresh competing receipt cannot be credited to this attempt.
  return !foreign.some(row => row.applied !== false && !attempt.priorOrders?.includes(row.orderId!) &&
    row.orderId !== status.data?.primarySubscription?.providerOrderId && row.orderId !== status.data?.specialSubscription?.providerOrderId);
}

// Imported by the add-on pack. A primary-only checkout loads just the hosted PayPro controls.
export const payProAddon = {
  storage(ctx: Checkout) {
    const offerProduct = JSON.stringify([ctx.req.offerId, ctx.req.planId]);
    const quote = ctx.selection.quote_id;
    return { key: upsellKey(quote, offerProduct), markReturn() { window.sessionStorage.setItem(returnSlot(quote), offerProduct); } };
  },
  stored(ctx: Checkout, key?: string): AddonAttempt | undefined {
    const saved = ctx.services.loadAttempt(ctx.selection.quote_id, key);
    if (saved?.paymentMethod === provider && saved.mode === "one_tap" && !saved.succeeded) return saved;
  },
  replacement(ctx: Checkout, key?: string) {
    const saved = this.stored(ctx, key);
    return saved?.retryable ? saved.attemptId : undefined;
  },
  retry(ctx: Checkout, attempt: AddonAttempt, key?: string, replaces?: string) {
    const saved = this.stored(ctx, key);
    if (saved && saved.attemptId !== attempt.attemptId && saved.attemptId !== replaces) return;
    attempt.retryable = true;
    ctx.services.saveAttempt(ctx.selection.quote_id, attempt, key);
  },
  revised(ui: { showError(message: string): void }, total: string, ctx: Checkout) {
    ui.showError(ctx.text("paypro_addon_revised_total", { total }));
    ctx.fail("technical");
  },
  ui(el: HTMLElement, ctx: Checkout) {
    el.textContent = "";
    const payment = el.appendChild(document.createElement("div"));
    const total = el.appendChild(document.createElement("div"));
    total.setAttribute("role", "status");
    const pay = el.appendChild(document.createElement("button"));
    pay.type = "button";
    stylePaymentButton(pay);
    return { payment, pay, ...ctx.services.feedback(el, ctx.text("retry")), showTotal(message: string) { total.textContent = message; }, busy(on: boolean) { pay.disabled = on; } };
  },
  confirmed(status: Status, attempt: AddonAttempt, planId: string, expectedOrderId?: string) {
    if (attempt.addonRoute === "feature_unlock" || !attempt.addonRoute && attempt.variant) {
      const unlocks = status.data?.purchasedFeatureUnlocks;
      if (!Array.isArray(unlocks) || !addonReceiptAllows(status, attempt, expectedOrderId)) return;
      const variant = attempt.variant;
      const sleep = unlocks.includes("sleep_reset"), belly = unlocks.includes("belly_reset");
      if (variant === "sleep" && sleep || variant === "belly" && belly || variant === "bundle" && sleep && belly) {
        return { transactionId: attempt.attemptId, orderId: expectedOrderId };
      }
      return;
    }
    const row = status.data?.specialSubscription;
    if (row?.provider !== "payproglobal" || !["active", "trialing", "past_due"].includes(row.status ?? "") ||
        row.planId && row.planId !== planId) return;
    const orderId = textId(row.providerOrderId);
    if (expectedOrderId !== undefined && orderId !== undefined && expectedOrderId !== orderId ||
        !addonReceiptAllows(status, attempt, expectedOrderId, orderId)) return;
    return { transactionId: orderId ? "paypro_" + orderId : attempt.attemptId, orderId };
  },
  extras(attempt: PayProAttempt, name: string) {
    return { addonId: attempt.planId, addonName: name, contentName: attempt.addonRoute === "special" ? "coaching" : name };
  },
  readMint(attempt: AddonAttempt, url: URL, evidence: AddonEvidence | undefined, started: number) {
    const variant = url.searchParams.get("x-variant") ?? undefined;
    if (url.searchParams.get("x-kind") !== "upsell" || (attempt.addonRoute === "feature_unlock" || !attempt.addonRoute && variant) &&
        !["bundle", "sleep", "belly"].includes(variant ?? "")) throw new Error();
    attempt.variant = variant;
    if (evidence) {
      attempt.priorOrders = evidence.priorOrders;
      attempt.entitlementOnlyUntil = started + evidence.entitlementOnlyMs;
    }
  },
};

type Mint = { checkoutUrl: string; delivery: "redirect" | "iframe"; attemptId: string; addonEvidence?: AddonEvidence };

export type PayProMount = (...args: [...Parameters<ProviderMount>, addon?: typeof payProAddon]) => ReturnType<ProviderMount>;
export const mountPayPro: PayProMount = (el, req, ctx, prepared, addon) => {
  const { accountToken, CheckoutError, clearAttempt, labels, loadAttempt, newAttemptId, postJson, predictedValue, saveAttempt } = ctx.services;
  const { text } = ctx;
  const { createPayUI, paymentErrorKey } = ctx.services;
  const quote = ctx.selection.quote_id;
  const returned = ctx.payProReturn;
  if (req.mode === "one_tap" && !addon) { ctx.fail("technical"); return; }
  const storage = addon?.storage(ctx);
  const key = storage?.key;
  const emitMoments = !!addon || (req as { emit_moments?: boolean }).emit_moments !== false;
  const selection = { quote_id: quote, offer_id: req.offerId, product_id: req.planId, price_list_id: req.priceListId, ticket: req.ticket };
  const saved = addon?.stored(ctx, key);
  let attempt = returned?.attempt ?? (saved?.retryable ? undefined : saved);
  // The total Pay stands under. A return keeps the one it was opened with.
  let pressed: { amountCents?: number; currency?: string } = attempt ?? prepared;
  let ended = false;
  let frame: HTMLIFrameElement | undefined;
  let completionSignalled = false;
  let frameTimer: number;
  let polling: AbortController | undefined;
  let pollTimer: number;
  let deadline: number;
  let uiHost = el;
  function makeUI(host: HTMLElement): ReturnType<typeof payProAddon.ui> | ReturnType<typeof createPayUI> {
    if (addon) return addon.ui(host, ctx);
    const primary = createPayUI(host, text);
    primary.express.hidden = true;
    return primary;
  }
  let ui = makeUI(el);
  let action: (() => void) | undefined;
  let redraw: () => void;

  function bindButton() {
    const host = uiHost;
    ui.pay.addEventListener("click", () => {
      if (!ctx.active() || ctx.el !== host) return;
      const run = action;
      action = undefined;
      run?.();
    });
  }
  bindButton();

  function present(draw: () => void) {
    redraw = () => {
      if (!ctx.active()) return;
      if (ctx.el !== uiHost) {
        uiHost = ctx.el;
        ui = makeUI(uiHost);
        bindButton();
      }
      ui.clearError();
      draw();
    };
    ctx.whenMounted(redraw);
  }
  if (returned) returned.redrawRetry = () => redraw?.();

  function button(label?: string, onClick?: () => void, confirmsPayment = false) {
    action = onClick;
    ui.pay.hidden = !label;
    ui.pay.setAttribute("data-lg-pay-confirm", String(confirmsPayment));
    ui.busy(!onClick);
    if (label) ui.pay.textContent = label;
    if ("showCharge" in ui) ui.showCharge(confirmsPayment ? payAmounts(req.shownAmount, prepared.amountCents, prepared.currency, provider).beside : "");
  }

  function stopPolling() {
    polling?.abort();
    polling = undefined;
    window.clearTimeout(pollTimer);
    window.clearTimeout(deadline);
  }

  function closeFrame() {
    window.clearTimeout(frameTimer);
    window.removeEventListener("message", message);
    window.removeEventListener("securitypolicyviolation", frameBlocked);
    if (ctx.active()) frame?.remove();
    frame = undefined;
  }

  // L9 can start a new checkout while this submitted payment is settling.
  // Its return marker must stay with the newer attempt.
  function updateSavedAttempt() {
    if (attempt && loadAttempt(quote, key)?.attemptId === attempt.attemptId) saveAttempt(quote, attempt, key);
  }

  // The caller has awaited a registration still in flight.
  function freshRedirect() {
    const open = freshBack && !addon ? ctx.services.openPayPro() : undefined;
    if (open?.redirected && open.memberId?.trim() && open.memberId === currentAccount()?.userId &&
        open.offerId === req.offerId && open.section === ctx.section()) return open;
  }

  function recover(from: PayProAttempt) {
    recoveredRedirect = { attemptId: from.attemptId, quote, memberId: from.memberId, offerId: from.offerId, section: from.section };
  }

  function recoveredId() {
    const from = recoveredRedirect;
    const open = ctx.services.openPayPro()?.attemptId;
    // A refused replacement already stands in the place of the attempt it names.
    if (from && open && (open === from.attemptId || open === attempt?.attemptId) && from.quote === quote &&
        from.offerId === req.offerId && from.section === ctx.section() && from.memberId === currentAccount()?.userId) return from.attemptId;
  }

  function finish(transactionId: string, first?: string) {
    if (!attempt || ended) return;
    ended = true;
    stopPolling();
    closeFrame();
    attempt.succeeded = true;
    delete attempt.returnQuery;
    updateSavedAttempt();
    const currency = attempt.currency ?? prepared.currency;
    const amount = majorAmount(attempt.amountCents ?? prepared.amountCents, currency, provider);
    const planType = attempt.planType ?? prepared.planType ?? prepared.productKind;
    const planName = attempt.planName ?? prepared.productName;
    ctx.success({
      transactionId, amount, currency, provider, planName, planType, paymentMethod: provider,
      firstPurchase: first === "first" || first === "returning" ? first : "unknown",
      predictedValue: predictedValue(prepared, amount), ...(addon?.extras(attempt, planName) ?? { contentName: "plan_" + planType }),
    }, attempt.appPlanId ?? prepared.appPlanId ?? req.planId);
  }

  function readStatus(token: string, query: string, signal?: AbortSignal) {
    return fetch(prepared.appApiBase!.replace(/\/+$/, "") + "/stripe/subscription/status" + query, {
      method: "GET", headers: { Authorization: "Bearer " + token }, signal,
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    });
  }

  // Pay stands ready meanwhile. A press, another screen or another buyer makes this answer void.
  async function offerExit() {
    if (!freshBack || exitSignalled) return;
    try {
      await currentAccount();
      const back = freshRedirect();
      const token = accountToken();
      if (!back || !token || !prepared.appApiBase) return;
      const response = await readStatus(token, "");
      if (!response.ok) return;
      const { success, data } = await ctx.services.readBoundedJson<Status>(response);
      if (success !== true || data?.hasPrimarySubscription !== false || data.isPremium === true || data.pendingPayproOrder ||
          !Array.isArray(data.payproMonetaryReceipts) ||
          data.payproMonetaryReceipts.some(row => row?.applied !== true || !textId(row.attemptId) || row.attemptId === back.attemptId) ||
          data.payproOrderOutcomes?.some(row => row?.attemptId === back.attemptId && row.outcome !== "declined")) return;
      if (exitSignalled || ended || !ctx.active() || freshRedirect()?.attemptId !== back.attemptId ||
          ctx.engine.current() !== back.section || !ctx.el.getClientRects().length) return;
      exitSignalled = true;
      window.dispatchEvent(new CustomEvent(UNPAID_BACK));
    } catch { /* Without a clear answer no offer opens. */ }
  }

  function beginPolling(immediate: boolean) {
    stopPolling();
    if (!attempt || ended) return;
    const controller = new AbortController();
    polling = controller;
    let reading = false;
    async function read() {
      const token = accountToken();
      if (reading || !attempt || !prepared.appApiBase || !token) return;
      reading = true;
      try {
        const query = attempt.orderId ? "?orderId=" + encodeURIComponent(attempt.orderId) : "";
        const response = await readStatus(token, query, controller.signal);
        if (!response.ok) return;
        const status = await ctx.services.readBoundedJson<Status>(response);
        if (polling !== controller || status?.success !== true) return;
        const data = status.data;
        const pending = addon ? undefined : data?.pendingPayproOrder;
        const attemptId = attempt.attemptId;
        const outcomes = data?.payproOrderOutcomes ?? [];
        const orders: Order[] = [...(data?.payproMonetaryReceipts ?? []), ...outcomes];
        if (pending) orders.push(pending);
        const linked = orders.find(row => row?.attemptId === attemptId && textId(row.orderId));
        const expected = attempt.orderId ?? textId(linked?.orderId) ?? (!pending?.attemptId ? textId(pending?.orderId) : undefined);
        const confirm = addon?.confirmed ?? confirmedPrimary;
        const confirmed = confirm(status, attempt, attempt.appPlanId ?? prepared.appPlanId ?? req.planId, expected);
        if (!expected && confirmed?.orderId && orders.some(row => textId(row?.orderId) === confirmed.orderId && row.attemptId && row.attemptId !== attemptId)) return;
        const orderId = expected ?? confirmed?.orderId;
        const reversed = orderId && outcomes.some(row => textId(row?.orderId) === orderId &&
          (row.outcome === "refunded" || row.outcome === "charged_back"));
        if (orderId && (!attempt.orderId || reversed && !attempt.reversed)) {
          attempt.orderId = orderId;
          if (reversed) attempt.reversed = true;
          updateSavedAttempt();
        }
        if (confirmed && !attempt.reversed) finish(confirmed.transactionId, data?.firstAcquisition);
      } catch { /* A failed status read leaves the purchase unconfirmed. */ }
      finally { reading = false; }
    }
    function tick() {
      if (polling !== controller) return;
      void read();
      pollTimer = window.setTimeout(tick, 3000);
    }
    deadline = window.setTimeout(() => {
      if (polling !== controller) return;
      stopPolling();
      present(() => { ui.showError(text("paypro_unconfirmed")); button(text("check_again"), () => observe()); });
    }, 120000);
    if (immediate) tick();
    else pollTimer = window.setTimeout(tick, 3000);
  }

  function observe(message = text("paypro_hold"), allowCheck = false) {
    present(() => {
      ui.showTotal(message);
      if (allowCheck) button(text("check_again"), () => observe(message, true));
      else button();
    });
    beginPolling(true);
  }

  async function technical(reason: string, code?: string) {
    if (!attempt || ended) return;
    ended = true;
    closeFrame();
    stopPolling();
    clearAttempt(quote, attempt.attemptId, key);
    present(() => { button(); ui.showError(text(paymentErrorKey(code, "open_failed"))); });
    if (emitMoments) runtime.emit(PAYMENT_FORM_FAILED, { provider, reason });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);
    try {
      await postJson("paypro/technical-failure", { quote_id: quote, attempt_id: attempt.attemptId, reason },
        { auth: true, signal: controller.signal });
    } catch { /* The shopper can still use the configured fallback when reporting is unavailable. */ }
    finally { window.clearTimeout(timer); }
    if (!addon && ctx.active() && prepared.fallback && !req.use_fallback) ctx.remount(true);
    else ctx.fail("technical");
  }

  function outcome(value: unknown) {
    if (!attempt || ended) return;
    closeFrame();
    stopPolling();
    if (value !== "declined") {
      // consumePayProReturn removes the mark, but a stored page can still run an older l10.js with this script.
      if (attempt.redirected) { delete attempt.redirected; updateSavedAttempt(); }
      observe();
      return;
    }
    const declined = text("paypro_declined");
    const replaces = attempt.attemptId;
    addon?.retry(ctx, attempt, key);
    const canRetry = !(addon && returned && !req.ticket && req.emit_moments === false);
    const showDecline = () => {
      button();
      ui.showError(declined, canRetry ? () => {
        if (!ctx.active()) return;
        if (emitMoments) runtime.emit(PAYMENT_RETRIED, { provider });
        void mint(replaces, !!returned || !addon);
      } : undefined);
    };
    present(showDecline);
    if (emitMoments) runtime.emit(PAYMENT_FAILED, { provider, reason: "declined", error_message: declined, payment_method: provider });
    ctx.fail("declined", returned && canRetry ? () => redraw() : undefined);
  }

  function message(event: MessageEvent) {
    if (ended || !frame?.contentWindow || (event.origin !== storeOrigin && event.origin !== window.location.origin) ||
        event.source !== frame.contentWindow) return;
    const data = event.data;
    const kind = typeof data === "string" ? data : data && typeof data === "object" ? data.type ?? data.event ?? data.status : undefined;
    if (typeof kind !== "string") return;
    const name = kind.toLowerCase();
    if (event.origin === window.location.origin) {
      if (name === "returned" || name === "completed") outcome(data?.outcome);
    } else if (name === purchaseCompleted && attempt && !completionSignalled) {
      completionSignalled = true;
      window.clearTimeout(frameTimer);
      if (!addon) void notifyCompleted(attempt.attemptId);
      observe();
    }
  }

  async function notifyCompleted(attemptId: string) {
    try {
      await ctx.services.notifyCompleted(quote, attemptId);
    } catch {
      // A completion signal protects the lease. Only the account read can confirm payment.
      if (!ended && attempt?.attemptId === attemptId) present(() => { ui.showError(text("paypro_unconfirmed")); button(); });
    }
  }

  function frameBlocked(event: SecurityPolicyViolationEvent) {
    if (frame && !completionSignalled && event.disposition === "enforce" && (event.effectiveDirective === "frame-src" || event.effectiveDirective === "child-src") &&
        (event.blockedURI === storeOrigin || event.blockedURI.startsWith(storeOrigin + "/"))) void technical("load_failure");
  }

  function openFrame(url: URL) {
    url.searchParams.set("exfo", "742");
    const iframe = document.createElement("iframe");
    frame = iframe;
    completionSignalled = false;
    iframe.setAttribute("title", text("secure_checkout"));
    iframe.setAttribute("allow", "payment");
    iframe.setAttribute("src", url.href);
    iframe.style.cssText = "display:block;width:100%;min-height:var(--lg-dyn-checkout-frame-height,70vh);border:0";
    iframe.addEventListener("load", () => {
      if (frame !== iframe) return;
      try {
        if (iframe.contentWindow?.location.href === "about:blank") return;
      } catch { /* A loaded hosted checkout is cross-origin. */ }
      window.clearTimeout(frameTimer);
    });
    iframe.addEventListener("error", () => { if (frame === iframe && !completionSignalled) void technical("load_failure"); });
    window.addEventListener("message", message);
    window.addEventListener("securitypolicyviolation", frameBlocked);
    frameTimer = window.setTimeout(() => { if (frame === iframe) void technical("timeout"); }, 15000);
    ui.payment.appendChild(iframe);
    present(() => button(text("not_showing"), () => { void technical("load_failure"); }));
    beginPolling(false);
  }

  function refused(error: CheckoutError, replaces?: string) {
    if (error.status === 409 && (error.code === "PAYPRO_PENDING" || error.code === "PURCHASE_IN_PROGRESS")) {
      const order = textId(error.orderId);
      if (attempt && order) {
        attempt.orderId = order;
        updateSavedAttempt();
      }
      if (!addon && (error.reason === "hold_open" || error.reason === "completed")) {
        const key = error.reason === "completed" ? "paypro_unconfirmed" : order ? "paypro_hold_order" : "paypro_hold";
        observe(text(key, { order }), true);
      } else {
        const copy = text(error.reason === "monetary_evidence_unresolved" ? "paypro_unconfirmed" :
          error.reason === "lease" ? "checkout_open" : error.code === "PAYPRO_PENDING" ? "paypro_pending" :
          paymentErrorKey(error.code, "paypro_unconfirmed"));
        // Another checkout is open, so the recovered attempt is no longer the one to replace. The server's normal
        // rules decide the next try. A busy lock or an unreadable app status says nothing about that attempt.
        let again = replaces;
        if (again && again === recoveredRedirect?.attemptId && error.reason === "lease") recoveredRedirect = again = undefined;
        present(() => { ui.showError(copy); button(text("check_again"), () => { void mint(again); }); });
      }
      return;
    }
    const active = error.code === "PURCHASE_ALREADY_ACTIVE" || error.code === "UPSELL_ALREADY_OWNED";
    ended = true;
    if (attempt) clearAttempt(quote, attempt.attemptId, key);
    present(() => {
      button();
      if (active && !addon) showWayOn(uiHost, ui, ctx.engine, text("paypro_already_active"));
      else ui.showError(text(active ? "addon_owned" : paymentErrorKey(error.code, "open_failed")));
    });
    ctx.fail(active ? "already_purchased" : "technical");
  }

  function reportPaymentInfo(current: PayProAttempt, method: "paypro" | "hosted_checkout") {
    runtime.emit(PAYMENT_INFO_ADDED, {
      provider, payment_method: method, plan_id: current.appPlanId, plan_type: current.planType,
      amount: majorAmount(prepared.amountCents, prepared.currency, provider), currency: prepared.currency.toUpperCase(),
    });
  }

  function showPay(replaces?: string) {
    present(() => {
      if (replaces) ui.pay.setAttribute("data-lg-pay-reopened", "true");
      const { pay } = payAmounts(req.shownAmount, prepared.amountCents, prepared.currency, provider);
      button(text(req.texts?.pay === undefined ? "pay_amount" : "pay", { amount: pay }), () => { void mint(replaces, true); }, true);
    });
  }

  async function redirect(url: URL, attemptId: string) {
    function navigate(removeCover?: () => void) {
      function restore() {
        if (ended || !ctx.active() || attempt?.attemptId !== attemptId) return;
        recover(attempt);
        showPay(attemptId);
      }
      // The browser kept this page while PayPro reported back on another one, which took the stored mark away.
      // Money may be on its way, so this page asks for the status instead of offering Pay again.
      function reported() {
        const saved = loadAttempt(quote);
        if (ended || !ctx.active() || attempt?.attemptId !== attemptId || saved?.attemptId !== attemptId ||
            saved.succeeded || (saved as PayProAttempt).redirected) return false;
        delete attempt.redirected;
        observe();
        return true;
      }
      function hide() {
        window.clearTimeout(timer);
        window.addEventListener("pageshow", event => {
          if (event.persisted && !reported()) restore();
        }, { once: true });
      }
      if (attempt?.attemptId === attemptId) {
        attempt.redirected = true;
        updateSavedAttempt();
      }
      window.location.assign(url.href);
      const timer = window.setTimeout(() => {
        window.removeEventListener("pagehide", hide);
        removeCover?.();
        restore();
      }, 15000);
      window.addEventListener("pagehide", hide, { once: true });
    }
    if (typeof window.requestAnimationFrame !== "function") return navigate();

    const cover = document.createElement("div");
    cover.setAttribute("role", "status");
    cover.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:white;color:#222;" +
      "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;font:18px system-ui";
    appendSpinner(cover);
    cover.appendChild(document.createElement("strong")).textContent = "Taking you to secure checkout...";
    cover.appendChild(document.createElement("small")).textContent = "This takes a few seconds";
    document.body.appendChild(cover);
    function remove() {
      window.removeEventListener("pagehide", remove);
      cover.remove();
    }
    window.addEventListener("pagehide", remove);
    try {
      // Give the cover a paint before starting same-tab navigation.
      await new Promise<void>(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
      if (!cover.parentNode || !ctx.active() || ended) return remove();
      navigate(remove);
    } catch (error) {
      remove();
      throw error;
    }
  }

  async function mint(replaces?: string, refresh = false) {
    if (ended || !ctx.active()) return;
    replaces ??= addon?.replacement(ctx, key);
    exitSignalled = true;
    ui.pay.removeAttribute("data-lg-pay-reopened");
    present(() => button(text("processing")));
    // A press reads the price of the current signed selection again and lets the shopper confirm any change.
    if (refresh) {
      try {
        prepared = await postJson("prepare", selection);
        if (!ctx.active() || prepared.provider !== provider) throw new Error();
        if (prepared.amountCents !== pressed.amountCents || prepared.currency !== pressed.currency) {
          showRevisedTotal(replaces);
          return;
        }
      } catch (error) {
        if (ctx.active()) {
          const key = paymentErrorKey(error instanceof CheckoutError ? error.code : undefined, "open_failed");
          present(() => { button(); ui.showError(text(key), () => { void mint(replaces, true); }); });
          ctx.fail("technical");
        }
        return;
      }
    }
    if (!addon && (freshBack || recoveredRedirect)) {
      try { await currentAccount(); } catch { /* The request below reports a failed registration. */ }
      if (!ctx.active() || ended) return;
      const back = freshRedirect();
      if (back) recover(back);
      if (!replaces || replaces === recoveredRedirect?.attemptId) replaces = recoveredId();
      freshBack = false;
    }
    attempt = {
      attemptId: newAttemptId(), section: ctx.section(), offerId: req.offerId, planId: req.planId,
      priceListId: req.priceListId, texts: req.texts, paymentMethod: provider, amountCents: prepared.amountCents, currency: prepared.currency,
      appPlanId: prepared.appPlanId ?? req.planId, planName: prepared.productName, planType: prepared.planType ?? prepared.productKind,
      ...(addon && { mode: "one_tap", addonRoute: prepared.addonRoute }),
    };
    ctx.beginSubmission();
    if (emitMoments && req.emit_moments !== true) reportPaymentInfo(attempt, provider);
    if (!addon) saveAttempt(quote, attempt);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      await ctx.services.beforePayProMint(controller.signal);
      if (!ctx.active() || ended) return;
      if (controller.signal.aborted) throw new Error();
      if (replaces && replaces === recoveredRedirect?.attemptId) {
        await currentAccount();
        if (!ctx.active() || ended) return;
        const memberId = currentAccount()?.userId;
        if (memberId !== recoveredRedirect.memberId) {
          // Another buyer now. The first one's attempt is not theirs to replace.
          replaces = undefined;
          attempt.memberId = memberId;
          updateSavedAttempt();
        }
      }
      const started = Date.now();
      const result = await postJson<Mint>("paypro/mint", {
        ...selection, kind: addon ? "upsell" : "primary", attempt_id: attempt.attemptId, replaces_attempt_id: replaces, labels: labels(prepared),
      }, { auth: true, signal: controller.signal });
      if (!ctx.active() || ended) {
        if (!ended) addon?.retry(ctx, attempt, key, replaces);
        return;
      }
      const url = new URL(result.checkoutUrl);
      if (url.origin !== storeOrigin || url.username || url.password || result.attemptId !== attempt.attemptId ||
          (result.delivery !== "iframe" && result.delivery !== "redirect")) throw new Error();
      if (addon) {
        addon.readMint(attempt, url, result.addonEvidence, started);
        saveAttempt(quote, attempt, key);
      }
      try {
        if (storage) storage.markReturn();
        else window.sessionStorage.removeItem(returnSlot(quote));
      } catch { /* Redirect requires a readable marker; the iframe can settle in memory. */ }
      const route = ctx.services.cleanPayProReturnUrl(new URL(window.location.href));
      const path = route.pathname.replace(/;/g, "%3B");
      if (path.startsWith("//") || path.length > 512) { await technical("session_unavailable"); return; }
      const pathCookie = "lg_pp_ret=" + path;
      const query = route.search.replace(/;/g, "%3B").replace(/\\/g, "%5C");
      let cookie = pathCookie + query + cookieAttributes;
      // URLs are ASCII-serialized. Leave room for the cookie attributes in the browser's 4 KiB limit.
      if (cookie.length > 4096) {
        attempt.returnQuery = { pathname: path, search: route.search };
        updateSavedAttempt();
        cookie = pathCookie + cookieAttributes;
      }
      document.cookie = cookie;
      if (addon || result.delivery === "redirect") {
        const saved = loadAttempt(quote, returnKey(quote));
        if (saved?.paymentMethod !== provider || saved.attemptId !== attempt.attemptId ||
            (attempt.returnQuery && saved.returnQuery?.search !== route.search)) {
          await technical("session_unavailable");
          return;
        }
      }
      // Walk controller.ts:2165,2190–2195 reports the hosted checkout at handoff.
      if (req.emit_moments === true) reportPaymentInfo(attempt, "hosted_checkout");
      if (result.delivery === "iframe") openFrame(url);
      else if (addon) window.location.assign(url.href);
      else await redirect(url, attempt.attemptId);
    } catch (error) {
      if (ended) return;
      const problem = error instanceof CheckoutError ? error : undefined;
      const invalid = problem?.code === "WORKER_INVALID_RESPONSE";
      if (!invalid && problem?.status && problem.status >= 400 && problem.status < 500 && problem.status !== 401) {
        refused(problem, replaces);
      } else {
        const code = invalid ? "CHECKOUT_INVALID_RESPONSE" : problem?.code === "WORKER_NETWORK_ERROR" ? "CHECKOUT_UNAVAILABLE" : problem?.code;
        const reason = controller.signal.aborted || code === "CHECKOUT_TIMEOUT" ? "timeout" :
          problem?.status === 401 ? "auth_failure" :
          code === "CATALOG_UNCONFIGURED" ? "catalog_unconfigured" : code === "ELIGIBILITY_UNAVAILABLE" ? "eligibility_unavailable" :
          code === "SESSION_UNAVAILABLE" ? "session_unavailable" : "checkout_unavailable";
        await technical(reason, code);
      }
    } finally { window.clearTimeout(timer); }
  }

  function showRevisedTotal(replaces?: string) {
    pressed = prepared;
    present(() => {
      const { charged: total, pay } = payAmounts(req.shownAmount, prepared.amountCents, prepared.currency, provider);
      if (addon) {
        button();
        addon.revised(ui, total, ctx);
        return;
      }
      ui.showTotal(text("revised_total", { total }));
      ui.pay.setAttribute("data-lg-pay-charge", String(majorAmount(prepared.amountCents, prepared.currency, provider)));
      ui.pay.setAttribute("data-lg-pay-currency", prepared.currency.toUpperCase());
      button(text("pay_amount", { amount: pay }), () => { void mint(replaces, true); }, true);
    });
  }

  if (returned) outcome(returned.outcome);
  else if (attempt) observe();
  else if (req.amountCents !== undefined && req.amountCents !== prepared.amountCents ||
           req.currency && req.currency.toLowerCase() !== prepared.currency.toLowerCase()) showRevisedTotal();
  else if (addon) return mint();
  else showPay();
  if (!addon && !returned) void offerExit();
};
