import type { LgDynEngineApi, LgDynRuntime, PaymentHost } from "../../client/hooks";
import { paymentTextDefaults, type PaymentTextKey, type PaymentTexts } from "../../l10/shared/texts";
import type { OfferSource, OfferState } from "./offer";
import type { productPrice, OfferAnswer, OfferProduct } from "./price";
import { appendElement } from "./style";

export const PAYMENT_READY = "lg-dyn:payment";
const PAYMENT_INFO_ADDED = "payment_info_added";
const STORAGE = "lg_dyn_l9_";
type Price = ReturnType<typeof productPrice>;
type PaymentReqExtra = {
  ticket: string; amountCents: number; currency: string; productKey: string; variantLabel: string; quote: string;
};
type PaymentSuccessExtra = {
  planName?: string;
  planType?: string;
  firstPurchase?: "first" | "returning" | "unknown";
  paymentMethod?: "card" | "digital_wallet" | "paypro";
  cardFunding?: string;
  predictedValue?: number;
  contentName?: string;
  addonId?: string;
  addonName?: string;
};
export type PaymentSuccess = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0] & PaymentSuccessExtra;
type Purchase = PaymentSuccess & { planKey: string };
export const paymentState: { purchase?: Purchase; lastError?: string; subscribers: Set<() => void> } = {
  subscribers: new Set(),
};
const transactions = new Set<string>();
const buyForms = new Map<HTMLElement, { current: () => boolean; start: () => void; pending: () => boolean; planId: string }>();
type PaymentOffers = Pick<typeof import("./offer"), "loadOffer" | "setPaymentInFlight">;
let offers: PaymentOffers;

export function bindPaymentOffers(services: PaymentOffers): void {
  offers = services;
}

// A wallet confirms inside a provider frame. L10 publishes this moment when it
// starts the attempt, including when no click reaches the Checkout element.
function providerSubmitted(event: Event): void {
  const planId = (event as CustomEvent<{ plan_id?: string }>).detail?.plan_id;
  const active = Array.from(buyForms).filter(([, form]) => form.current());
  const matches = active.filter(([, form]) => form.planId === planId);
  // The provider can report its app plan ID instead of the catalog ID.
  const forms = matches.length ? matches : active;
  const form = forms.length === 1 ? forms[0] :
    forms.find(([child]) => child.contains(document.activeElement)) ??
    forms.find(([child]) => child.querySelector('[aria-busy="true"]'));
  form?.[1].start();
}

export function buildPaymentRequest(
  answer: OfferAnswer, product: OfferProduct, { cents, list }: Price,
  config: Pick<LgDynEngineApi["config"], "quote_id" | "variant_label">, mode: "buy" | "one_tap" = "buy",
) {
  const req: Parameters<PaymentHost["mount"]>[1] & PaymentReqExtra & { emit_moments: false } = {
    offerId: answer.offer.id, planId: product.id, ...(list && { priceListId: list.id }), mode,
    ticket: answer.ticket, amountCents: cents, currency: answer.currency.code, productKey: product.key,
    variantLabel: config.variant_label, quote: config.quote_id, emit_moments: false,
  };
  return req;
}

function checkoutPaymentTexts(slot: HTMLElement, sectionIndex: number, engine: LgDynEngineApi, runtime: LgDynRuntime): PaymentTexts | undefined {
  // Two Checkouts can share an offer and still have different wording and variable bindings.
  const id = slot.closest<HTMLElement>("[data-lg-dyn-id]")?.dataset.lgDynId;
  const component = engine.config.sections[sectionIndex]?.components.find(part => "dyn_id" in part && part.dyn_id === id);
  if (!component?.props.texts) return;
  const texts = component.props.texts as PaymentTexts & { payment_retry?: string };
  const overrides: PaymentTexts = {};
  for (const key of Object.keys(paymentTextDefaults) as PaymentTextKey[]) {
    const value = key === "retry" ? texts.payment_retry : texts[key];
    if (typeof value === "string") overrides[key] = runtime.c("formatText", value, component) ?? value;
  }
  return Object.keys(overrides).length ? overrides : undefined;
}

// L10 may carry provider-internal data alongside the documented receipt.
// Only the fields in the Checkout interface belong in storage or a moment.
function receiptFields(result: PaymentSuccess, moment: boolean): Record<string, unknown> {
  const fields: Record<string, unknown> = { currency: result.currency.toUpperCase() };
  for (const key of [
    "transactionId", "amount", "provider", "planName", "planType", "firstPurchase",
    "predictedValue", "cardFunding", "paymentMethod", "contentName", "addonId", "addonName",
  ] as const) {
    if (result[key] === undefined || (moment && key.startsWith("addon"))) continue;
    fields[moment ? key.replace(/[A-Z]/g, c => "_" + c.toLowerCase()) : key] = result[key];
  }
  return fields;
}

export function buildPurchaseProps(result: PaymentSuccess, planKey: string): Record<string, unknown> {
  return { ...receiptFields(result, true), plan_key: planKey, purchase_kind: "plan" };
}

function save(key: string, value: object): void {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Keep in-page state. */ }
}

function notify(reason?: string): void {
  paymentState.lastError = reason;
  paymentState.subscribers.forEach(write => write());
}

export function recordPurchase(result: PaymentSuccess, planKey: string, quote: string): "new" | "replay" | undefined {
  if (transactions.has(result.transactionId)) return;
  transactions.add(result.transactionId);
  const key = STORAGE + "purchase:" + quote;
  let saved: Purchase | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(key) || "null"); } catch { /* Use the callback receipt. */ }
  const replay = saved && saved.transactionId === result.transactionId;
  if (replay) {
    result = { ...saved, ...result };
    planKey = saved!.planKey;
  }
  paymentState.purchase = { ...(receiptFields(result, false) as PaymentSuccess), planKey };
  save(key, paymentState.purchase);
  notify();
  return replay ? "replay" : "new";
}

function trackBuyForm(child: HTMLElement, planId: string, current: () => boolean, onSubmit?: () => void): () => void {
  const primary = () => child.querySelector<HTMLButtonElement>(".lg-dyn-pay-submit");
  function totalPrompt(): string | null | undefined {
    const total = child.querySelector<HTMLElement>(".lg-dyn-pay-total");
    return total && !total.hidden ? total.textContent : undefined;
  }
  let submitted = false;
  let controlAtSubmit: HTMLButtonElement | null = null;
  let totalAtSubmit: string | null | undefined;
  let starting = false;
  let settlements = 0;
  function pending(): boolean {
    const pay = primary();
    if (pay && !pay.hidden) {
      // Wallet confirmation in a provider frame can start without a DOM click or moment.
      if (pay.getAttribute("aria-busy") === "true") return true;
      // A fresh fallback form or a revised total needs new consent. Neither
      // concludes a transaction. PayPro also reuses this button and status
      // while an accepted order is open or polling for confirmation.
      if (submitted && !starting && !pay.disabled && pay.getAttribute("data-lg-pay-confirm") === "true") {
        const reopened = controlAtSubmit !== null && pay !== controlAtSubmit;
        const total = totalPrompt();
        if (reopened || (pay.getAttribute("aria-busy") === "false" && total && total !== totalAtSubmit)) submitted = false;
      }
    }
    return submitted;
  }
  function track(): void { offers.setPaymentInFlight(child, pending); }
  function start(): void {
    if (!current()) return;
    submitted = starting = true;
    controlAtSubmit = primary();
    totalAtSubmit = totalPrompt();
    track();
    void Promise.resolve().then(() => { starting = false; });
    onSubmit?.();
  }
  for (const [el, form] of buyForms) if (!el.isConnected) {
    if (!form.pending()) offers.setPaymentInFlight(el, false);
    buyForms.delete(el);
  }
  track();
  buyForms.set(child, { current, start, pending, planId });
  window.addEventListener(PAYMENT_INFO_ADDED, providerSubmitted);
  child.addEventListener("submit", start, true);
  child.addEventListener("click", event => {
    const button = (event.target as Element).closest("button,input[type=submit]");
    if (!button) return;
    if (!button.classList.contains("lg-dyn-pay-retry")) return start();
    // Retry can just reload the form. Only a running confirmation locks the choice.
    track();
    const before = settlements;
    const pay = primary();
    if (pay?.getAttribute("aria-busy") === "true") void Promise.resolve().then(() => {
      if (before === settlements && pay.isConnected && pay.getAttribute("aria-busy") === "true") start();
    });
  }, true);
  return () => {
    ++settlements;
    submitted = false;
    offers.setPaymentInFlight(child, false);
  };
}

export function mountPayment(
  slot: HTMLElement, runtime: LgDynRuntime, engine: LgDynEngineApi, state: OfferState, source: OfferSource,
  req: ReturnType<typeof buildPaymentRequest>, receivedAt: number, sectionIndex: number,
  entered: () => boolean, redrawOnReady: () => void, facts: Record<string, unknown>, onSubmit?: () => void,
): void {
  if (!runtime.payment) {
    // Each Checkout supplies the same callback on every draw while waiting.
    window.addEventListener(PAYMENT_READY, redrawOnReady, { once: true });
    return;
  }
  if (Date.now() - receivedAt > 90 * 60_000) {
    // This is a settled request. T6 starts one shared request for all views
    // when the cached promise is absent, including its loading and retry UI.
    state.request = undefined;
    void offers.loadOffer(source, true);
    return;
  }
  const child = appendElement(slot, "div");
  const current = () => child.isConnected && entered();
  let settle: () => void;
  if (req.mode === "one_tap") {
    // One-tap submits immediately. A buy mount only presents a form.
    offers.setPaymentInFlight(child, true);
    settle = () => offers.setPaymentInFlight(child, false);
  } else {
    settle = trackBuyForm(child, req.planId, current, onSubmit);
  }
  save(STORAGE + "pending", { quote: req.quote, sectionIndex });
  try {
    const texts = checkoutPaymentTexts(slot, sectionIndex, engine, runtime);
    const request = texts ? { ...req, texts } : req;
    runtime.payment.mount(child, request, {
      success(result) {
        settle();
        buyForms.delete(child);
        const status = recordPurchase(result, req.productKey, req.quote);
        if (status === "new") {
          // Some hosts deliver the receipt directly, without a DOM submit.
          onSubmit?.();
          runtime.emit("purchase", { ...facts, ...buildPurchaseProps(result, req.productKey) });
        }
        if (status && current()) engine.next();
      },
      fail(reason) {
        settle();
        if (current()) notify(reason);
      },
    });
  } catch (error) {
    settle();
    buyForms.delete(child);
    throw error;
  }
}
