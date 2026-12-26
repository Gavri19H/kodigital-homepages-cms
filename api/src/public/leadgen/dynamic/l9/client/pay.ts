import type { LgDynEngineApi, LgDynRuntime, PaymentHost } from "../../client/hooks";
import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import type { PaymentLook } from "../../l10/client/ui";
import { chargeUnits, type ShownAmount } from "../../l10/client/money";
import { paymentText, paymentTextDefaults, type PaymentTextKey, type PaymentTexts } from "../../l10/shared/texts";
import type { Returned } from "./guards";
import type { OfferSource, OfferState } from "./offer";
import type { CheckoutProps } from "./plans";
import type { Charge, CheckoutExtra, productPrice, OfferAnswer, OfferProduct } from "./price";
import { appendElement } from "./style";

export const PAYMENT_READY = "lg-dyn:payment";
const PAYMENT_INFO_ADDED = "payment_info_added";
const STORAGE = "lg_dyn_l9_";
type Price = ReturnType<typeof productPrice>;
type PaymentReqExtra = {
  expired?: import("../../l10/client/common").ExpiredList;
  ticket: string; amountCents: number; currency: string; productKey: string; variantLabel: string; quote: string;
  emit_moments?: boolean; checkoutSource?: string; shownAmount?: ShownAmount; names?: (pressed?: boolean) => ("regular" | "renewal" | "crossed")[];
};
type PaymentSuccessExtra = {
  /** Another tab has already reported this purchase. */
  replay?: true;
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
export const paymentState: { paidEnd?: { lgPaidEnd: string }; purchase?: Purchase; lastError?: string; subscribers: Set<() => void> } = {
  subscribers: new Set(),
};
const transactions = new Set<string>();
const submittedHere = new Set<string>();
type BuyForm = { current: () => boolean; start: () => void; pending: () => boolean; planId: string; provider?: string };
const buyForms = new Map<HTMLElement, BuyForm>();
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
  answer: OfferAnswer, product: OfferProduct, { cents, list, expired }: Price,
  config: Pick<LgDynEngineApi["config"], "quote_id" | "variant_label">, mode: "buy" | "one_tap" = "buy",
  part?: { section_public_id: string; dyn_id: string },
) {
  const req: Parameters<PaymentHost["mount"]>[1] & PaymentReqExtra = {
    offerId: answer.offer.id, planId: product.id, ...(list && { priceListId: list.id }), mode,
    ticket: answer.ticket, amountCents: chargeUnits(cents, answer.currency.code, answer.offer.provider), currency: answer.currency.code, productKey: product.key,
    variantLabel: config.variant_label, quote: config.quote_id, emit_moments: true, checkoutSource: answer.offer.id,
  };
  if (expired && part && mode === "buy") req.expired = { ...expired, ...part };
  return req;
}

function checkoutPaymentTexts(component: LgComponentConfig | undefined, runtime: LgDynRuntime, showAmount: boolean): PaymentTexts | undefined {
  if (!component) return;
  const texts = component.props.texts as (PaymentTexts & { payment_retry?: string }) | undefined;
  if (!texts && !showAmount) return;
  const overrides: PaymentTexts = {};
  for (const key of Object.keys(paymentTextDefaults) as PaymentTextKey[]) {
    const value = key === "retry" ? texts?.payment_retry : texts?.[key];
    if (typeof value === "string") overrides[key] = runtime.c("formatText", value, component) ?? value;
  }
  if (showAmount && component.props.mode !== "one_tap") {
    const pay = overrides.pay ?? overrides.pay_amount ?? paymentTextDefaults.pay_amount;
    overrides.pay = pay.includes("{amount}") ? pay : pay + " {amount}";
  }
  return Object.keys(overrides).length ? overrides : undefined;
}

function destinationOf(component?: LgComponentConfig): string | undefined {
  const group = component?.props.after_payment as { after_payment_go?: unknown } | undefined;
  if (typeof group?.after_payment_go === "string") return group.after_payment_go;
}

export function nextAfterPayment(engine: LgDynEngineApi, destination?: string): void {
  if (destination) engine.next(destination);
  else engine.next();
}

type PaymentSelection = Pick<Returned, "offerId" | "planId" | "checkoutSource" | "away">;

function checkoutChoices(section: LgSectionConfig | undefined, quote: string, selection: PaymentSelection, planKey: string) {
  if (!section) return;
  const payable = (any?: boolean) => section.components.filter(part => {
    if (part.type !== "Checkout") return false;
    const props = part.props as Partial<CheckoutProps>;
    const source = props.source;
    if (props.mode === "one_tap" || !props.show?.payment || !source) return false;
    if (!any && planKey && props.products && !props.products.includes(planKey)) return false;
    if (!any && "offer" in source && source.offer !== selection.offerId) return false;
    return !selection.checkoutSource || selection.checkoutSource === ("offer" in source ? source.offer : source.auction);
  });
  let candidates = payable();
  // Bought in another version of the funnel: the way on is that of the Checkout standing here.
  if (!candidates.length && selection.away) candidates = payable(true);
  if (!candidates.some(destinationOf)) return;
  const first = destinationOf(candidates[0]);
  const common = candidates.every(part => destinationOf(part) === first) ? first : undefined;
  return { candidates, common, key: [STORAGE + "submitted", quote, section.section_public_id, selection.offerId, selection.planId].join(":") };
}

// A bank receipt can identify the offer and plan without distinguishing two
// Checkout parts on one screen. Remember the submitting part only for that case.
function pendingOrigins(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(sessionStorage.getItem(key) || "[]");
    if (Array.isArray(ids) && ids.every(id => typeof id === "string")) return ids;
  } catch { /* An old tab can have no usable routing information. */ }
  return [];
}

function saveOrigins(key: string, ids: string[]): void {
  try {
    if (ids.length) sessionStorage.setItem(key, JSON.stringify(ids));
    else sessionStorage.removeItem(key);
  } catch { /* Restricted storage still allows an unambiguous receipt to navigate. */ }
}

function settleOrigin(key: string, candidates: LgComponentConfig[]): LgComponentConfig | undefined {
  const ids = pendingOrigins(key);
  const partId = (part: LgComponentConfig) => "dyn_id" in part ? part.dyn_id : undefined;
  const possible = ids.filter(id => !id || candidates.some(part => partId(part) === id));
  if (!possible.length) return;
  const id = candidates.length === 1 ? partId(candidates[0]!) :
    possible.every(entry => entry === possible[0]) ? possible[0] : undefined;
  const index = typeof id === "string" && id ? ids.indexOf(id) : -1;
  if (index >= 0 || candidates.length === 1) {
    ids.splice(index >= 0 ? index : ids.indexOf(""), 1);
    saveOrigins(key, ids);
  } else {
    // One competing attempt settled. Its peers remain unattributed until each
    // settles, so a later submit cannot claim any of their receipts.
    const others = ids.filter(entry => !possible.includes(entry));
    saveOrigins(key, others.concat(possible.slice(1).map(() => "")));
  }
  if (typeof id === "string" && id) return candidates.find(part => partId(part) === id);
}

export function returnedDestination(engine: LgDynEngineApi, receipt: Returned, planKey: string): string | undefined {
  const section = engine.config.sections[receipt.sectionIndex ?? engine.current()];
  const choices = checkoutChoices(section, engine.config.quote_id, receipt, planKey);
  if (!choices) return;
  const origin = settleOrigin(choices.key, choices.candidates);
  return choices.common ?? destinationOf(origin);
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
  return replay || result.replay ? "replay" : "new";
}

function totalPrompt(child: HTMLElement): string | null | undefined {
  const total = child.querySelector<HTMLElement>(".lg-dyn-pay-total");
  return total && !total.hidden ? total.textContent : undefined;
}

// Stripe and PayPro publish the formatted charge in this prompt at prepare or confirmation.
// Use L10's own template so translated copy, repeated placeholders and currency precision survive.
function watchRevisedTotal(child: HTMLElement, texts: PaymentTexts | undefined, shownAmount: ShownAmount | undefined, draw: (total?: string, charge?: Charge) => void): void {
  const format = paymentText(texts);
  const parts = format("revised_total", { total: "{total}" }).split("{total}");
  const literalLength = parts.join("").length;
  const plainPay = texts?.pay_amount;
  function amountIn(message: string | null | undefined): string | undefined {
    if (!message) return;
    // Removing the literal text leaves one identical copy of the charge for each placeholder.
    const length = (message.length - literalLength) / (parts.length - 1);
    const start = parts[0]!.length;
    const value = message.slice(start, start + length);
    if (value && format("revised_total", { total: value }) === message) return value;
  }
  let previous = "[null,null]";
  const observer = new MutationObserver(() => {
    if (!child.isConnected) { observer.disconnect(); return; }
    const charged = amountIn(totalPrompt(child));
    // L10 states the charge beside the message in whole currency units. The offer counts every price times 100.
    const submit = child.querySelector(".lg-dyn-pay-submit");
    const stated = (name: string) => {
      const amount = submit?.getAttribute("data-lg-pay-" + name);
      return amount ? Math.round(Number(amount) * 100) : undefined;
    };
    const cents = stated("charge"), currency = submit?.getAttribute("data-lg-pay-currency");
    const later = { regular: stated("regular"), renewal: stated("renewal") };
    // A renewal price of its own changes the page without a message about today's total.
    const charge = cents !== undefined && currency && (charged || later.regular !== undefined || later.renewal !== undefined)
      ? { cents, currency, ...later } : undefined;
    // The message names the real charge. The card, the total and Pay stay in the visitor's currency.
    const total = charged && charge && shownAmount?.(charge.cents, charge.currency) || charged;
    // The author may use a plain confirmation label. Keep the charge on that button at repricing too.
    if (total && plainPay !== undefined && !plainPay.includes("{amount}")) {
      const pay = child.querySelector<HTMLButtonElement>(".lg-dyn-pay-submit");
      if (pay?.getAttribute("data-lg-pay-confirm") === "true" && pay.textContent === plainPay) {
        pay.textContent = plainPay + " " + total;
      }
    }
    const next = JSON.stringify([total, charge]);
    if (next !== previous) {
      previous = next;
      draw(total, charge);
    }
  });
  observer.observe(child, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
}

// Two Checkouts on one page sell once. A Stripe form whose Pay stands ready again is not paying.
// Nor is one without any Pay: only an open PayPro order removes it, and never after a confirmation.
function otherStripePays(own: HTMLElement): boolean {
  return Array.from(buyForms).some(([child, form]) => {
    if (child === own || form.provider !== "stripe" || !form.current() || !form.pending()) return false;
    const pay = child.querySelector<HTMLButtonElement>(".lg-dyn-pay-submit");
    return !!pay && (pay.hidden || pay.disabled || pay.getAttribute("aria-busy") !== "false");
  });
}

function trackBuyForm(child: HTMLElement, planId: string, provider: string | undefined, current: () => boolean, onSubmit?: () => void): () => void {
  const primary = () => child.querySelector<HTMLButtonElement>(".lg-dyn-pay-submit");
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
        const reopened = pay.getAttribute("data-lg-pay-reopened") === "true" ||
          (controlAtSubmit !== null && pay !== controlAtSubmit);
        const total = totalPrompt(child);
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
    totalAtSubmit = totalPrompt(child);
    track();
    void Promise.resolve().then(() => { starting = false; });
    onSubmit?.();
  }
  for (const [el, form] of buyForms) if (!el.isConnected) {
    if (!form.pending()) offers.setPaymentInFlight(el, false);
    buyForms.delete(el);
  }
  track();
  buyForms.set(child, { current, start, pending, planId, provider });
  window.addEventListener(PAYMENT_INFO_ADDED, providerSubmitted);
  child.addEventListener("submit", start, true);
  child.addEventListener("click", event => {
    const button = (event.target as Element).closest("button,input[type=submit]");
    if (!button) return;
    const retry = button.classList.contains("lg-dyn-pay-retry");
    // Try again can pay too. Only a form that waits for its own receipt may always ask for it.
    if (provider === "stripe" && (retry ? !pending() : button.classList.contains("lg-dyn-pay-submit")) && otherStripePays(child)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!retry) return start();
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
  onRevisedTotal?: (total?: string, charge?: Charge) => void,
  pricing?: { timed: boolean; extra?: CheckoutExtra },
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
  const section = engine.config.sections[sectionIndex];
  const id = slot.closest<HTMLElement>("[data-lg-dyn-id]")?.dataset.lgDynId;
  const component = section?.components.find(part => "dyn_id" in part && part.dyn_id === id);
  // PayPro can return just the offer and plan. Remember the submitting part when those match multiple sources.
  const choices = req.mode === "buy" ? checkoutChoices(section, req.quote, { offerId: req.offerId, planId: req.planId }, req.productKey) : undefined;
  const marker = choices && !choices.common && component && choices.candidates.includes(component) ? choices.key : undefined;
  let restoring = !!marker && !submittedHere.has(marker) && pendingOrigins(marker).length > 0;
  let submitted = false;
  let settle: () => void;
  if (req.mode === "one_tap") {
    // One-tap submits immediately. A buy mount only presents a form.
    offers.setPaymentInFlight(child, true);
    settle = () => offers.setPaymentInFlight(child, false);
  } else {
    let start = onSubmit;
    if (marker && id) start = () => {
      if (!submitted) {
        submitted = true;
        submittedHere.add(marker);
        saveOrigins(marker, [...pendingOrigins(marker), id]);
      }
      onSubmit?.();
    };
    settle = trackBuyForm(child, req.planId, state.answer?.offer.provider, current, start);
  }
  save(STORAGE + "pending", { quote: req.quote, sectionIndex });
  try {
    const texts = checkoutPaymentTexts(component, runtime, !!pricing?.timed || req.shownAmount !== undefined);
    const look = component?.props.pay_look as PaymentLook | undefined;
    const checkoutSource = "offer" in source ? source.offer : source.auction;
    // Older Checkout companions supplied a hard-coded false and no source. The mounted part owns that request too.
    const olderCheckout = component?.type === "Checkout" && req.emit_moments === false && req.checkoutSource === undefined;
    const origin = (req.emit_moments === true || olderCheckout) && req.checkoutSource !== checkoutSource
      ? { emit_moments: true, checkoutSource } : undefined;
    const request = texts || look || origin ? { ...req, ...origin, ...(texts && { texts }), ...(look && { look }) } : req;
    if (onRevisedTotal && typeof MutationObserver !== "undefined") watchRevisedTotal(child, texts, req.shownAmount, onRevisedTotal);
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
        if (status) {
          let origin = component;
          if (marker && component && choices) {
            // L10 can redeliver a bank receipt to a matching, remounted form.
            // A fresh submission in this document belongs to its own host.
            if (restoring && !submitted) origin = settleOrigin(marker, choices.candidates);
            else settleOrigin(marker, [component]);
          }
          if (current()) nextAfterPayment(engine, req.mode === "buy" ? destinationOf(origin) : undefined);
        }
      },
      fail(reason) {
        settle();
        if (reason === "declined" && marker && component && choices && (restoring || submitted)) {
          settleOrigin(marker, restoring && !submitted ? choices.candidates : [component]);
          restoring = submitted = false;
        }
        if (current()) notify(reason);
      },
    });
  } catch (error) {
    settle();
    buyForms.delete(child);
    throw error;
  }
}
