import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { DynMoment } from "../../shared/moments";
import { keyedValues, type OfferState } from "./offer";
import { buildPaymentRequest, buildPurchaseProps, PAYMENT_READY, type mountPayment, type PaymentSuccess } from "./pay";
import { pickedProduct, type renderPlans, type CheckoutProps } from "./plans";
import type { OfferAnswer, OfferProduct, productPrice } from "./price";
import { appendElement, checkoutPart } from "./style";

const PAYMENT_READY_ALIAS = "lg-dyn-payment-ready";
export type AddonSettings = { texts?: { button?: string; skip?: string; load_error?: string } };
type Price = ReturnType<typeof productPrice>;
type Facts = Record<string, unknown>;
type EmitOnce = (name: DynMoment, props: Facts) => void;

export type OneTapPack = {
  picker: typeof addonPicker;
  choices: typeof addonChoices;
  render: typeof renderOneTap;
};
export type OneTapHost = HTMLElement & { l9OneTap?: (pack: OneTapPack) => void };

export function addonChoices(answer: OfferAnswer, props: CheckoutProps, variant: string, chosen?: string) {
  const addons = answer.products.filter(product => product.addon);
  let products = addons;
  if (props.products) {
    const byKey = new Map(addons.map(product => [product.key, product]));
    products = [];
    for (const key of new Set(props.products)) {
      const product = byKey.get(key);
      if (product) products.push(product);
    }
  }
  return { products, picked: pickedProduct(products, props, variant, chosen) };
}

export function oneTapRequest(answer: OfferAnswer, product: OfferProduct, price: Price, config: Parameters<typeof buildPaymentRequest>[3]) {
  return buildPaymentRequest(answer, product, price, config, "one_tap");
}
export function addonIdentity(product?: OfferProduct, name = product?.name): Facts {
  return product ? { addon_key: product.key, addon_name: name } : {};
}

export function addonMoments(product: OfferProduct, result: PaymentSuccess, purchase = buildPurchaseProps(result, product.key)) {
  const accepted = {
    ...addonIdentity(product, result.addonName), purchase_kind: "addon", transaction_id: result.transactionId,
    amount: result.amount, currency: purchase.currency, provider: result.provider,
    ...(result.addonId !== undefined && { addon_id: result.addonId }),
    ...(result.contentName !== undefined && { content_name: result.contentName }),
  };
  return { accepted, purchase: { ...purchase, ...accepted } };
}

export function renderOneTap(
  host: HTMLElement, props: CheckoutProps & AddonSettings, state: OfferState, picker: OfferState, products: OfferProduct[],
  product: OfferProduct | undefined, price: Price | undefined, runtime: LgDynRuntime, engine: LgDynEngineApi,
  format: (text: string) => string, active: () => boolean, once: EmitOnce, facts: Facts, receivedAt: number, index: number,
  shared: { renderPlans: typeof renderPlans; mountPayment: typeof mountPayment; allowNext: () => void },
): void {
  const answer = state.answer!;
  // The plan renderer takes a plan-only offer. Project just its card inputs:
  // the signed offer, charge product and original buy selection stay separate.
  picker.answer = { ...answer, products: products.map(addon => ({ ...addon, addon: false })) };
  shared.renderPlans(host, props, picker, engine.config.variant_label, format);
  const items = keyedValues(props.items);
  for (const row of Array.from(host.querySelectorAll<HTMLElement>("[data-l9-plan]"))) {
    const image = row.querySelector("img");
    if (image) image.decoding = "async";
    const badge = items[row.dataset.l9Plan!]?.badge;
    const pill = row.querySelector<HTMLElement>("[data-l9-badge]");
    if (badge && pill) pill.textContent = format(badge);
  }

  function button(name: string, text: string): HTMLButtonElement {
    const el = appendElement(host, "button");
    el.type = "button";
    el.setAttribute("data-l9-" + name, "");
    el.textContent = format(text);
    return el;
  }
  const add = button("add", props.texts?.button ?? "Add to my plan");
  add.className = "lg-btn";
  const skip = button("skip", props.texts?.skip ?? "No thanks");
  const controls = host.querySelectorAll<HTMLButtonElement>("button");
  const lock = (disabled: boolean) => controls.forEach(control => { control.disabled = disabled; });
  const current = () => active() && add.isConnected;
  const advance = () => { shared.allowNext(); engine.next(); };
  let cancelWait: (() => void) | undefined;
  const identity = addonIdentity(product);
  if (active()) once("addon_viewed", identity);
  skip.onclick = () => {
    if (!current() || skip.disabled) return;
    cancelWait?.();
    lock(true);
    once("addon_declined", identity);
    advance();
    // A required answer elsewhere on this page can still need attention.
    if (current()) skip.disabled = false;
  };
  add.disabled = !product;
  if (!product || !price) return;
  const req = oneTapRequest(answer, product, price, engine.config);
  const slot = checkoutPart(host, "pay");
  function charge(): void {
    const provider = runtime.payment;
    if (!provider) return;
    cancelWait?.();
    if (!current()) return;
    lock(true);
    let receipt: PaymentSuccess;
    const addonRuntime: LgDynRuntime = {
      ...runtime,
      payment: {
        mount(child, request, callbacks) {
          provider.mount(child, request, {
            success(result: PaymentSuccess) {
              receipt = { ...result, addonName: result.addonName ?? product!.name };
              callbacks.success(receipt);
            },
            fail(reason) {
              if (receipt) return;
              if (child.isConnected && current()) lock(false);
              callbacks.fail(reason);
            },
          });
        },
      },
      emit(_name, purchase) {
        const moments = addonMoments(product!, receipt, purchase);
        once("addon_accepted", moments.accepted);
        runtime.emit("purchase", moments.purchase);
      },
    };
    shared.mountPayment(slot, addonRuntime, { ...engine, next: advance }, state, props.source!, req, receivedAt, index, current, charge, facts);
  }
  add.onclick = () => {
    if (!current() || add.disabled) return;
    add.disabled = true;
    slot.textContent = "";
    if (runtime.payment) return charge();
    window.addEventListener(PAYMENT_READY, charge);
    window.addEventListener(PAYMENT_READY_ALIAS, charge);
    const timer = window.setTimeout(() => {
      cancelWait?.();
      if (!current()) return;
      slot.setAttribute("role", "status");
      slot.textContent = format(props.texts?.load_error ?? "Prices could not load. Please try again.");
      add.disabled = false;
    }, 10_000);
    cancelWait = () => {
      window.clearTimeout(timer);
      window.removeEventListener(PAYMENT_READY, charge);
      window.removeEventListener(PAYMENT_READY_ALIAS, charge);
      cancelWait = undefined;
    };
  };
}

export function addonPicker(state: OfferState, host: HTMLElement, index: number, render: () => void): OfferState {
  // Choices on two upsell screens can differ even when both use the same offer.
  return { key: state.key + ":addon:" + index + ":" + host.dataset.lgDynId, views: new Map([[host, render]]) };
}

