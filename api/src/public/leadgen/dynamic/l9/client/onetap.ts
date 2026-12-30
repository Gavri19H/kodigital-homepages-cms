import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { DynMoment } from "../../shared/moments";
import type { OfferState } from "./offer";
import { buildPaymentRequest, buildPurchaseProps, PAYMENT_READY, type mountPayment, type PaymentSuccess } from "./pay";
import { pickedProduct, type renderPlans, type CheckoutProps } from "./plans";
import { chargedCurrency, chargedPrice, productPrice, type OfferAnswer, type OfferProduct } from "./price";
import { addonActionStyles, type AddonActionLook } from "../plan-css";
import { appendElement, checkoutPart, installAddonLookStyle, installAddonRadioStyle } from "./style";

const PAYMENT_READY_ALIAS = "lg-dyn-payment-ready";
export type AddonSettings = {
  addon_look?: AddonActionLook & {
    steps_shown?: "hidden" | "shown"; under_button?: string; lines_look?: "boxed" | "plain";
    after_buy?: string; after_skip?: string;
  };
  texts?: { button?: string; skip?: string; load_error?: string; checkout_progress?: string; create_account?: string; add_offer?: string; get_the_app?: string };
};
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

// Walk reference 41-coaching_upsell (cmp-walk/FORCED-41-00.png), with Add offer current.
function renderAddonSteps(host: HTMLElement, texts?: { checkout_progress?: string; create_account?: string; add_offer?: string; get_the_app?: string }): void {
  const role = (name: string) => `var(--lg-role-${name},var(--lg-dyn-role-${name}))`;
  const brand = role("brand_primary");
  const track = role("border");
  const list = appendElement(host, "ol");
  list.setAttribute("data-l9-steps", "");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", texts?.checkout_progress || "Checkout progress");
  Object.assign(list.style, {
    display: "flex", listStyle: "none", margin: "0 0 var(--lg-space-md)", padding: "var(--lg-space-sm) 0",
    backgroundColor: role("surface_wash"), color: role("text_muted"), fontSize: ".75em",
  });
  const labels = [texts?.create_account || "Create account", texts?.add_offer || "Add offer", texts?.get_the_app || "Get the app"];
  const current = 1;
  labels.forEach((label, index) => {
    const step = appendElement(list, "li");
    Object.assign(step.style, {
      position: "relative", flex: "1 1 0", minWidth: "0", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "flex-end", gap: "var(--lg-space-xs)", textAlign: "center", overflowWrap: "anywhere",
    });
    const name = appendElement(step, "span");
    name.dir = "auto";
    name.textContent = label;
    if (index === current) {
      step.setAttribute("aria-current", "step");
      Object.assign(name.style, { color: role("text_primary"), fontWeight: "bold" });
    }
    const marker = appendElement(step, "b");
    marker.textContent = String(index + 1);
    marker.setAttribute("aria-hidden", "true");
    Object.assign(marker.style, {
      display: "grid", placeItems: "center", width: "var(--lg-space-lg)", height: "var(--lg-space-lg)",
      borderRadius: "var(--lg-radius-full)", backgroundColor: index <= current ? brand : track,
      color: index <= current ? role("button_primary_text") : role("text_muted"),
    });
    if (index < labels.length - 1) {
      const connector = appendElement(step, "span");
      connector.setAttribute("aria-hidden", "true");
      Object.assign(connector.style, {
        position: "absolute", bottom: "calc(var(--lg-space-lg) / 2)", height: "calc(var(--lg-space-xs) / 2)",
        insetInlineStart: "calc(50% + var(--lg-space-lg))", insetInlineEnd: "calc(-50% + var(--lg-space-lg))",
        backgroundColor: index < current ? brand : track,
      });
    }
  });
}

export function renderOneTap(
  host: HTMLElement, props: CheckoutProps & AddonSettings, state: OfferState, picker: OfferState, products: OfferProduct[],
  product: OfferProduct | undefined, price: Price | undefined, runtime: LgDynRuntime, engine: LgDynEngineApi,
  format: (text: string) => string, active: () => boolean, once: EmitOnce, facts: Facts, receivedAt: number, index: number,
  shared: { renderPlans: typeof renderPlans; mountPayment: typeof mountPayment; allowNext: () => void; decline?: () => void },
): void {
  const answer = state.answer!;
  if (props.addon_look?.steps_shown === "shown") renderAddonSteps(host, props.texts);
  // The plan renderer takes a plan-only offer. Project just its card inputs:
  // the signed offer, charge product and original buy selection stay separate.
  picker.answer = { ...answer, products: products.map(addon => ({ ...addon, addon: false })) };
  if (products.length > 1) installAddonRadioStyle();
  shared.renderPlans(host, props, picker, engine.config.variant_label, format);

  function button(name: string, text: string): HTMLButtonElement {
    const el = appendElement(host, "button");
    el.type = "button";
    el.setAttribute("data-l9-" + name, "");
    el.textContent = format(text);
    return el;
  }
  const actions = addonActionStyles(props.addon_look);
  const makeSkip = () => button("skip", props.texts?.skip ?? "No thanks");
  const before = actions.above ? makeSkip() : undefined;
  const add = button("add", props.texts?.button ?? "Add to my plan");
  if (actions.add) add.setAttribute("style", actions.add);
  add.className = "lg-btn";
  // P13 (R6): the line under the button, Price lines look and Skip as (absent = today's look).
  const own = props.addon_look;
  if (own?.under_button || own?.lines_look === "plain" || own?.skip_as === "button") installAddonLookStyle();
  if (own?.under_button) {
    const line = appendElement(host, "p");
    line.setAttribute("data-l9-under-button", "");
    line.textContent = format(own.under_button);
  }
  if (own?.lines_look === "plain") host.setAttribute("data-l9-addon-lines", "plain");
  const skip = before ?? makeSkip();
  if (actions.skip) skip.setAttribute("style", actions.skip);
  if (own?.skip_as === "button") skip.setAttribute("data-l9-skip-button", "");
  const controls = host.querySelectorAll<HTMLButtonElement>("button");
  const lock = (disabled: boolean) => {
    controls.forEach(control => { control.disabled = disabled; });
    // Expiring a price list can refresh the radio rows while the form stays mounted.
    host.querySelectorAll<HTMLInputElement>("input.l9-dot").forEach(input => { input.disabled = disabled; });
  };
  const current = () => active() && add.isConnected;
  const advance = (to?: string) => { shared.allowNext(); engine.next(to); };
  let cancelWait: (() => void) | undefined;
  const identity = addonIdentity(product);
  if (active()) once("addon_viewed", identity);
  skip.onclick = () => {
    if (!current() || skip.disabled) return;
    cancelWait?.();
    lock(true);
    shared.decline?.();
    once("addon_declined", identity);
    advance(own?.after_skip);
    // A required answer elsewhere on this page can still need attention.
    if (current()) skip.disabled = false;
  };
  add.disabled = !product;
  if (!product || !price) return;
  const req = oneTapRequest(answer, product, price, engine.config);
  function revisedAddon(cents: number, currency: string) {
    if (!current()) return;
    const charge = { cents, currency };
    const cards = products.map(row => row.key === product!.key
      ? { price: chargedPrice(answer, price!, charge), currency: chargedCurrency(answer.currency, charge) }
      : { price: productPrice(answer, row), currency: answer.currency });
    shared.renderPlans(host, props, picker, engine.config.variant_label, format, {
      cards, preserveControlsBefore: before ?? add,
    });
    // The confirmation button now owns the next press.
    add.style.display = "none";
  }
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
          Object.defineProperty(request, "revisedAddon", { value: revisedAddon, configurable: true });
          provider.mount(child, request, {
            retryAddon() {
              if (child.isConnected && current()) lock(true);
              callbacks.retryAddon?.();
            },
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
    shared.mountPayment(slot, addonRuntime, { ...engine, next: () => advance(own?.after_buy) }, state, props.source!, req, receivedAt, index, current, charge, facts);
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

let addonGroupCount = 0;
export function addonPicker(state: OfferState, host: HTMLElement, index: number, render: () => void): OfferState {
  // Choices on two upsell screens can differ even when both use the same offer.
  return { key: state.key + ":addon:" + index + ":" + host.dataset.lgDynId, views: new Map([[host, render]]),
    radioGroup: "l9-addon-" + ++addonGroupCount };
}

