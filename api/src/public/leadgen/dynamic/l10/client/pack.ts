import type { LgDynEngineApi, PaymentHost } from "../../client/hooks";
import {
  checkoutSection, CheckoutError, checkoutServices, clearAttempt, clearBankToken, finalizeAway, finalizeReceipt, loadAttempt, mountOneTap as oneTapExtension, mountPayPro as payProExtension,
  otherConfirmations, PAYPRO_RETURN, postJson, purchased, readBankToken, runtime, setOneTapMount, setPayProMount, setRefreshRejected, STRIPE_JS_URL,
  type BankReturn, type PaymentRequest, type PayProReturn, type Prepared, type Selection,
  type ProviderMount, type StripeHost, type StripeMount,
} from "./common";
import { captureStripeReturn, forgetAwayReturn, keepAwayReturn, readAwayReturn, takeAwayReturn, type AwayReturn } from "./away";
import { PAY_RETURN } from "../shared/bank-return";
import { consumeStripeAddonReturn, mountOneTap, type StripeAddonReturn } from "./addons";
import { consumePayProReturn } from "./paypro";
import { feedback } from "./ui";
import { hostTextDefaults, returnTextDefaults, type PaymentTexts } from "../shared/texts";
import type { CheckoutForm } from "./pack-form";
import type { CheckoutTools } from "./pack-checkout";

const textDefaults = { ...hostTextDefaults, ...returnTextDefaults };
function hostText(texts: PaymentTexts | undefined, key: keyof typeof textDefaults): string {
  return typeof texts?.[key] === "string" ? texts[key]! : textDefaults[key];
}

const PAYMENT_EVENT = "lg-dyn:payment";
const PAYMENT_READY_EVENT = "lg-dyn-payment-ready";
const PURCHASE_RETURNED = "purchase_returned";
const PAYWALL_SEEN = "paywall_seen";
const arrival = captureStripeReturn();
const handedAway = takeAwayReturn();
setOneTapMount(mountOneTap);

// The shop came back inside the Checkout's own frame: tell the page around it, and leave the engine nothing to start,
// so the return counts no visit. frameElement is null in a full page and inside another site: those start as before.
if (window.frameElement && arrival.searchParams.get(PAYPRO_RETURN) === "1" && !document.querySelector('[data-lg-preview="1"]')) {
  const root = document.getElementById("lg-funnel-root");
  const quote = root?.getAttribute("data-quote-id");
  if (quote && !consumeStripeAddonReturn(quote, arrival) && consumePayProReturn(quote) === "frame") root!.remove();
}

export type View = {
  el: HTMLElement;
  req: PaymentRequest;
  cb: Parameters<PaymentHost["mount"]>[2];
  fallback?: Prepared["fallback"];
  active(): boolean;
};
export type Returning = (BankReturn | PayProReturn | StripeAddonReturn) & { view?: View; started?: boolean; redrawRetry?: () => void };
const recoveryState: { pending?: Returning } = {};
let start: (engine: LgDynEngineApi) => void;
const booted = new Promise<LgDynEngineApi>(resolve => { start = resolve; });
const views = new WeakMap<HTMLElement, View>();
type Extension = StripeMount | ProviderMount | CheckoutTools | CheckoutForm;
const providerPacks = new Map<string, Promise<Extension>>();

export async function loadProviderPack<T extends Extension>(
  name: string, url: string | undefined, getMount: () => T | undefined,
): Promise<T> {
  const unavailable = () => new CheckoutError("PACK_LOAD", "");
  if (!url || /^\/lg\/runtime\/dyn\/l10-([a-z-]+)\.[a-f0-9]{8}\.js$/.exec(url)?.[1] !== name) throw unavailable();
  // The validated filename pins both the provider and the version in this cache.
  const existing = providerPacks.get(url);
  if (existing) return existing as Promise<T>;
  const previous = getMount();
  const loading = runtime.loadPack(url).then(() => {
    const mount = getMount();
    if (!mount || mount === previous) throw new Error();
    return mount;
  }).catch(() => {
    providerPacks.delete(url);
    throw unavailable();
  });
  providerPacks.set(url, loading);
  return loading;
}

function loadForm(response: Response) {
  return loadProviderPack("form", response.headers.get("X-Lg-Form-Pack") ?? undefined, () => host.checkoutForm);
}

function restoreBankReturn(quote: string, attempt: ReturnType<typeof loadAttempt>, token: BankReturn["token"], fromBank = true): BankReturn | undefined {
  if (!attempt || attempt.succeeded || attempt.paymentMethod === "paypro") return;
  if (fromBank && arrival.searchParams.get(PAY_RETURN) === "1") {
    return { attempt, token, bankSearch: arrival.search };
  }
  if (token === undefined) return;
  // Resume once per document, even if the offer or its Checkout takes longer to mount.
  // Waiting one microtask lets all boot hooks restore the account bearer first.
  const receipt = Promise.resolve().then(() => finalizeReceipt(quote, attempt, token, attempt.identity !== "email"));
  void receipt.catch(() => {}); // The matching Checkout consumes the same outcome.
  return { attempt, token, receipt };
}

type CheckoutPart = { mode?: string; show?: { payment?: boolean }; source?: { offer?: string; auction?: string }; texts?: PaymentTexts & { payment_retry?: string } };
/** The Checkout that sold the plan: on the screen the address names, else the first one with this offer.
 *  Another version of the funnel can sell other offers only: then its first Checkout stands in. */
function soldBy(engine: LgDynEngineApi, section: number, offerId?: string) {
  const { sections } = engine.config;
  let other: { section: number; checkoutSource?: string; texts?: PaymentTexts } | undefined;
  for (const index of [section, ...sections.keys()]) {
    for (const part of sections[index]?.components ?? []) {
      const { mode, show, source, texts } = part.props as CheckoutPart ?? {};
      if (part.type !== "Checkout" || mode === "one_tap" || !show?.payment || !source) continue;
      // The Checkout's own "retry" belongs to its plans. The payment's stands beside it (l9/client/pay.ts).
      const found = { section: index, checkoutSource: source.auction ?? source.offer, texts: texts && { ...texts, retry: texts.payment_retry } };
      if (source.auction || !offerId || source.offer === offerId) return found;
      other ??= found;
    }
  }
  return other;
}

/** Asks the server about a purchase this browser doesn't remember. No payment form opens before the answer. */
function finishAway(engine: LgDynEngineApi, quote: string, away: AwayReturn, resume: (returned: BankReturn) => void): Promise<void> {
  return new Promise(done => {
    function say(key: keyof typeof returnTextDefaults, retry?: () => void) {
      const screen = engine.sectionEl(engine.current());
      const texts = soldBy(engine, away.section)?.texts;
      const note = document.createElement("div");
      // A question that stays open stands above every screen. A final answer belongs to this one.
      if (retry) screen?.before(note);
      else screen?.prepend(note);
      feedback(note, hostText(texts, "retry")).showError(hostText(texts, key), retry && (() => { note.remove(); retry(); }));
    }
    // No Checkout here to remember it: a later visit on another version must not sell again (l9/client/pack-memory.ts).
    function stands() {
      try { window.localStorage.setItem("lg_dyn_l9_paid:" + quote, "1"); } catch { /* Storage unavailable. */ }
      say("paypro_already_active");
    }
    const { dyn } = engine.config as { dyn?: { quote?: { flow?: { test_all?: true } } } };
    async function ask() {
      try {
        const { returned, ...receipt } = await finalizeAway(quote, away, dyn?.quote?.flow?.test_all === true);
        document.getElementById("lg-bank-wait")?.remove();
        const { offerId, planId, fallback } = returned;
        const sold = soldBy(engine, away.section, offerId);
        const saved = loadAttempt(quote);
        // Finished here before, and the bank's address opened again: only say so.
        if (!sold && saved?.succeeded && saved.attemptId === away.attemptId) {
          forgetAwayReturn(quote, away.attemptId);
          stands();
          return done();
        }
        // Without a Checkout no part reports the purchase or leads on from it.
        resume({ away: sold ? {} : { stands }, token: null, receipt: Promise.resolve(receipt), attempt: {
          attemptId: away.attemptId, section: 0, ...sold, offerId, planId,
          subscriptionId: receipt.transactionId, stripeIntentId: away.paymentIntent, emitMoments: !sold,
          paymentMethod: receipt.cardFunding ? "card" : "digital_wallet", ...(fallback && { useFallback: true, fallback }),
        } });
      } catch (error) {
        document.getElementById("lg-bank-wait")?.remove();
        const code = error instanceof CheckoutError ? error.code : undefined;
        const refused = code === "BANK_DECLINED";
        if (!refused && code !== "FINALIZE_NOT_OWNER" && code !== "FINALIZE_GONE") return say("finalize_failed", ask);
        forgetAwayReturn(quote, away.attemptId);
        if (code !== "FINALIZE_NOT_OWNER" && !purchased()) say(refused ? "bank_declined" : "finalize_gone");
      }
      done();
    }
    void ask();
  });
}

async function mount(view: View, recovery?: Returning): Promise<void> {
  const engine = await booted;
  if (!view.active()) return;
  const { req } = view;
  const quote = req.quote ?? engine.config.quote_id;
  const returning = recovery ?? recoveryState.pending;
  // Every payment form starts here. A buyer who has paid gets none, whoever asks for it.
  if (!returning && (req.receiptOnly || req.mode === "buy" && purchased())) {
    view.el.textContent = "";
    return;
  }
  if (returning) {
    const saved = returning.attempt;
    const mode = "mode" in saved ? saved.mode ?? "buy" : "buy";
    if (quote !== engine.config.quote_id || req.mode !== mode || req.offerId !== saved.offerId || req.planId !== saved.planId ||
        (!("token" in returning) && (checkoutSection(view.el, engine) !== saved.section || req.priceListId !== saved.priceListId))) {
      // The server named this purchase, so it finishes by itself. There is no plan to choose again.
      if ("away" in returning) return;
      const texts = req.texts ?? saved.texts;
      feedback(view.el, hostText(texts, "retry")).showError(hostText(texts, "outcome" in returning ? "choose_paypro_plan" : "choose_bank_plan"));
      return;
    }
    returning.view = view;
    // A matching remount can redraw the existing checkout while confirmation is in flight.
    if (returning.started) {
      returning.redrawRetry?.();
      return;
    }
  }
  const selection: Selection = { quote_id: quote, offer_id: req.offerId, product_id: req.planId };
  const cardReturn = returning && !("outcome" in returning) ? returning : undefined;
  const useFallback = req.use_fallback || cardReturn?.attempt.useFallback;
  const fallback = view.fallback ?? cardReturn?.attempt.fallback;
  if (!returning) {
    selection.price_list_id = req.priceListId;
    selection.ticket = req.ticket;
    if (req.expired) selection.expired = req.expired;
  }
  if (useFallback) selection.use_fallback = true;
  const texts = req.texts ?? returning?.attempt.texts;
  let tools: CheckoutTools | undefined;
  let form: CheckoutForm | undefined;
  const prepare = (input: Selection = selection) => postJson<Prepared>("prepare", {
    ...input, ...(req.mode === "one_tap" && { mode: req.mode }),
    // Paid or refused at the bank already: no price has to be read to finish it.
    ...(returning ? { returning: true } : !useFallback && req.names && { names: req.names() }),
  }, {
    async onResponse(response) {
      tools = await loadProviderPack("checkout", response.headers.get("X-Lg-Checkout-Pack") ?? undefined, () => host.checkoutTools);
      if (response.ok) form = await loadForm(response);
    },
  });
  const current = () => returning?.view ?? view;
  const preparing = () => view.active() && current() === view;
  let prepared: Prepared | undefined;
  try {
    prepared = await prepare(cardReturn?.attempt.useFallback ? { quote_id: quote,
      offer_id: fallback?.offerId ?? req.offerId, product_id: fallback?.productId ?? req.planId } : selection);
    if (!preparing()) return;
    await form!.renderForm({ view, returning, selection, prepared, fallback, prepare, engine, tools: tools!, core: checkoutServices,
      state: recoveryState, host, loadProviderPack, oneTap: oneTapExtension! });
  } catch (error) {
    if (!preparing()) return;
    if (returning) returning.started = false;
    const code = error instanceof CheckoutError ? error.code : undefined;
    const retry = () => { if (view.active()) void mount(view, recovery); };
    view.el.textContent = "";
    if (tools) tools.setupFailure(view, code, texts, prepared?.provider, !!useFallback, retry, !!returning);
    else {
      feedback(view.el, hostText(texts, "retry")).showError(hostText(texts, code === "PACK_LOAD" ? "load_failed" : "open_failed"), retry);
      view.cb.fail("technical");
    }
  }
}

function mountView(el: HTMLElement, req: PaymentRequest, cb: View["cb"], fallback?: Prepared["fallback"], returning?: Returning) {
  const view: View = { el, req, cb, fallback, active: () => el.isConnected && views.get(el) === view };
  views.set(el, view);
  void mount(view, returning);
}
const host: StripeHost = {
  mount: mountView,
  get mountPayPro() { return payProExtension; },
  set mountPayPro(provider) { setPayProMount(provider); },
};

let stripePreloaded = false;
function preloadStripe(): void {
  if (stripePreloaded) return;
  stripePreloaded = true;
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "script";
  link.href = STRIPE_JS_URL;
  document.head.appendChild(link);
}
window.addEventListener(PAYWALL_SEEN, preloadStripe, { once: true });
// Plain JSON data only (the published config); a stored load_on_open false anywhere in it.
function loadsPaymentAtStart(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object" || seen.has(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return false;
  seen.add(value);
  if ((value as Record<string, unknown>).load_on_open === false) return true;
  return Object.values(value).some(child => loadsPaymentAtStart(child, seen));
}
runtime.register("l10", { boot(engine) {
  // P13 (R6): a Checkout with "Load the payment form only when this screen opens" off loads it when the page starts.
  if (loadsPaymentAtStart(engine.config.sections, new Set())) preloadStripe();
  const quote = engine.config.quote_id;
  setRefreshRejected(async (response, account, signal) => {
    try {
      const form = host.checkoutForm ?? await loadForm(response);
      return await form.refreshAccount(engine.config, account, signal);
    } catch { return false; }
  });
  const confirmations = otherConfirmations(quote);
  let selected = loadAttempt(quote);
  const bankId = arrival.searchParams.get("payment_intent") ?? arrival.searchParams.get("setup_intent");
  const bank = bankId && arrival.searchParams.get(PAY_RETURN) === "1" ?
    confirmations.find(({ attempt }) => attempt.stripeIntentId === bankId) : undefined;
  if (bank) selected = bank.attempt;
  let away = handedAway ?? readAwayReturn(quote, arrival);
  // What this browser remembers goes first. On a page without a Checkout nothing could use it: there l12 took the address.
  const byAddress = arrival.searchParams.has(PAY_RETURN);
  if (away && (byAddress || soldBy(engine, away.section)) && [selected, ...confirmations.map(({ attempt }) => attempt)].some(known => known?.attemptId === away!.attemptId)) away = undefined;
  if (away) {
    keepAwayReturn(quote, away);
    selected = null;
  }
  const token = selected ? readBankToken(selected.attemptId) ?? confirmations.find(({ attempt }) => attempt.attemptId === selected.attemptId)?.token : undefined;
  const returned = consumeStripeAddonReturn(quote, arrival) ?? consumePayProReturn(quote) ?? restoreBankReturn(quote, selected, token, !purchased());
  arrival.search = "";
  if (returned === "frame") return;
  function resumeCheckout(returned: Returning, background = false) {
    if (!background) {
      recoveryState.pending = returned;
      engine.goTo(returned.attempt.section);
    }
    const addon = "mode" in returned.attempt && returned.attempt.mode === "one_tap";
    const reload = "receipt" in returned;
    if (addon || reload) void booted.then(() => {
      const resume = runtime.actions[PURCHASE_RETURNED];
      const emit = reload && returned.attempt.emitMoments !== false;
      if ((!resume && !emit) || !background && recoveryState.pending !== returned || returned.view) return;
      const { section, offerId, planId, priceListId } = returned.attempt;
      const parent = engine.sectionEl(section);
      if (!parent) return;
      const el = parent.appendChild(document.createElement("div"));
      const req: PaymentRequest = { offerId, planId, priceListId, texts: returned.attempt.texts, mode: addon ? "one_tap" : "buy", emit_moments: emit };
      const cb: View["cb"] = {
        success(result) {
          el.remove();
          const away = "away" in returned ? returned.away : undefined;
          if (!emit || away) resume?.({ ...result, offerId, planId, mode: req.mode, quote, sectionIndex: section,
            checkoutSource: reload ? returned.attempt.checkoutSource : undefined, ...(away && { away: true }) });
          away?.stands?.();
        },
        fail(reason) {
          // On a decline, the Checkout's Add button can submit its current signed selection again.
          if (reason === "declined" && recoveryState.pending === returned) recoveryState.pending = undefined;
        },
      };
      mountView(el, req, cb, undefined, returned);
    });
  }
  function resume(returned: Returning, background = false) {
    if (!purchased() || !("receipt" in returned) || !returned.receipt) return resumeCheckout(returned, background);
    const { attemptId } = returned.attempt;
    // The buyer has paid and stays where they stand. Only a receipt goes on. An attempt that was replaced ends without a word.
    returned.receipt.then(() => resumeCheckout(returned, !!recoveryState.pending), error => {
      if (!(error instanceof CheckoutError) || error.code !== "FINALIZE_GONE") return;
      clearAttempt(quote, attemptId);
      clearBankToken(quote, attemptId);
    });
  }
  if (!away && byAddress) document.getElementById("lg-bank-wait")?.remove();
  if (returned) resume(returned);
  for (const { attempt, token } of confirmations) {
    if (attempt.attemptId === returned?.attempt.attemptId || attempt.attemptId === away?.attemptId) continue;
    const other = restoreBankReturn(quote, attempt, token, false);
    if (other) resume(other, !!recoveryState.pending);
  }
  if (away) void finishAway(engine, quote, away, resumeCheckout).then(() => start(engine));
  else start(engine);
} });
runtime.payment = host;
const detail = { payment: host };
for (const name of [PAYMENT_EVENT, PAYMENT_READY_EVENT]) window.dispatchEvent(new CustomEvent(name, { detail }));
