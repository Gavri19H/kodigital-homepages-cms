import { planTypeOf } from "../../shared/product-offer";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { L4_KEYS, type ButtonAction } from "../../l4/shared/types";
import { ACTION_APPLY_PRICE_LIST, DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";
import type { applyExtraList } from "./offer";
import type { buildPurchaseProps, mountPayment, paymentState, PaymentSuccess, recordPurchase } from "./pay";
import type { CheckoutProps } from "./plans";
import { decideAddon, storedAddonValues, type AddonValues, type AddonValueSettings } from "../addon-value";
import { saleEnd, type CheckoutExtra, type productPrice, type OfferAnswer, type OfferCurrency, type OfferPriceList, type OfferProduct } from "./price";

declare const window: Window & { [DYN_READY_GLOBAL]?: Record<string, unknown> };
const PENDING = "lg_dyn_l9_pending";
const PURCHASE_FIELD = "dyn:l9:has_purchased";
type Receipt = NonNullable<typeof paymentState.purchase>;
type Charge = Pick<Receipt, "transactionId" | "amount" | "currency">;
type Mode = "buy" | "one_tap";
type Facts = Record<string, unknown>;
type Pending = {
  quote: string; sectionIndex: number; pageEnd?: number; mode?: Mode; planId?: string; offerId?: string; planKey?: string;
  facts?: Facts; selection?: Facts; addonPart?: string;
};
type Progress = {
  addonValues?: AddonValues;
  sectionIndex?: number; history: number[]; transactionIds: string[];
  mode?: Mode; selection?: Facts; primaryCharge?: Charge;
};
export type Purchase = Receipt & Progress;
export type Returned = PaymentSuccess & { offerId: string; planId: string; mode: Mode; quote?: string; sectionIndex?: number; checkoutSource?: string; away?: true };
type Checkout = { answer?: OfferAnswer | null; product?: OfferProduct | null };
type View = Checkout & { index: number; active: () => boolean; isAddon: boolean; render?: () => void; buyKey?: string; extra?: CheckoutExtra; deadline?: number; timer?: number };
type ListClaim = { key: string; view?: View; button?: HTMLButtonElement };
type Services = {
  state: typeof paymentState; mount: typeof mountPayment; record: typeof recordPurchase; props: typeof buildPurchaseProps;
  apply: typeof applyExtraList; price: typeof productPrice;
  once(index: number, moment: "addon_accepted", facts: Facts): void;
  pageEnd(index: number): number | undefined;
  paymentInFlight(): boolean;
};
export function hasReceipt(value: unknown): value is { transactionId: string } {
  const id = (value as Partial<Receipt> | null)?.transactionId;
  return typeof id === "string" && !!id;
}

export function storedPurchase(saved: Purchase | undefined): Purchase | undefined {
  if (!hasReceipt(saved)) return;
  // Earlier checkouts saved the provider's original currency casing.
  if (typeof saved.currency === "string") saved.currency = saved.currency.toUpperCase();
  return saved;
}

export function purchaseRuleValue(id: string, purchase: unknown, completed = false): "yes" | "no" | undefined {
  if (id === PURCHASE_FIELD) return completed || hasReceipt(purchase) ? "yes" : "no";
}

// goTo pushes its source onto the engine stack. Use the path since purchase
// for every guarded Back, including subsequent Backs from the new target.
export function backTarget(purchaseIndex: number | undefined, history: readonly number[], current: number): number | true | undefined {
  if (purchaseIndex === undefined || current <= purchaseIndex) return;
  for (let i = history.lastIndexOf(current) - 1; i >= 0; i--) {
    const target = history[i]!;
    if (target !== current && target > purchaseIndex) return target;
  }
  return true;
}

function displayAmount(cents: number, currency: OfferCurrency): number {
  const scale = 10 ** currency.decimals;
  return Math.round(cents * currency.rate * scale / 100) / scale;
}

function listAmount(list: OfferPriceList | undefined, productKey: string, currency: OfferCurrency): number | undefined {
  if (!list || saleEnd(list) <= Date.now()) return;
  const item = list.items.find(row => row.product === productKey);
  if (item) return displayAmount(item.price_cents, currency);
}

export function priceInList(answer: OfferAnswer, productKey: string, listKey: string): number | undefined {
  return listAmount(answer.price_lists.find(list => list.key === listKey), productKey, answer.currency);
}

function watchSales(view: View, render: () => void): void {
  const now = Date.now();
  let next = Infinity;
  for (const list of view.answer?.price_lists ?? []) {
    const end = saleEnd(list);
    if (end > now && end < next) next = end;
  }
  if (view.deadline === next) return;
  if (view.timer !== undefined) {
    clearTimeout(view.timer);
    view.timer = undefined;
  }
  view.deadline = next;
  if (next === Infinity) return;
  // Browser timeouts accept a signed 32-bit delay. Recheck the clock after
  // each bounded wait, including when a background tab wakes up late.
  function schedule(delay: number): void {
    view.timer = setTimeout(() => {
      const remaining = next - Date.now();
      if (remaining > 0) schedule(remaining);
      else render();
    }, Math.min(delay, 2_147_483_647));
  }
  schedule(next - now);
}

function read<T>(key: string): T | undefined {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? undefined; } catch { /* Use page state. */ }
}

function save(key: string, value?: object): void {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
  } catch { /* Restricted storage still permits this page's checkout. */ }
}

function isReturn(arg: unknown): arg is Returned {
  if (!hasReceipt(arg)) return false;
  const r = arg as Partial<Returned>;
  return Number.isFinite(r.amount) && typeof r.currency === "string" &&
    (r.provider === "stripe" || r.provider === "paypro") && (r.mode === "buy" || r.mode === "one_tap") &&
    typeof r.offerId === "string" && !!r.offerId && typeof r.planId === "string" && !!r.planId;
}

export type GuardEngine = LgDynEngineApi & {
  bankReturning?: boolean;
  l9Guards?: ReturnType<typeof createCheckoutGuards>;
  l9PurchaseMemory?: {
    restoreReceipt?: boolean;
    completed: boolean; markPaid(): void;
    /** Reads whether another tab bought this quote. */
    check?(): void;
    /** Takes over that purchase. False while this tab still has a payment of its own to finish. */
    paidElsewhere?(button?: Element): boolean;
    recovered(result: Returned): Pending | "paid" | undefined;
    hadPrimaryBeforeAddon(saved: Purchase): boolean;
    selection(facts?: Facts): Facts;
    restored?: Purchase; save?(purchase: Purchase, newCharge: boolean): void;
  };
};

export function createCheckoutGuards(runtime: LgDynRuntime) {
  let services: Services;
  let engine: GuardEngine;
  let memory: GuardEngine["l9PurchaseMemory"];
  let quote: string;
  let purchaseKey: string;
  let purchase: Purchase | undefined;
  let primaryPaid = false;
  let onReload: Pending | undefined;
  let mounted: Pending | undefined;
  let paintQueued = false;
  let settling: Pending | undefined;
  let queued: Returned | undefined;
  let returning = false;
  let retryReturn: Pending | undefined;
  let retryQueued = false;
  let backPath: number[] | undefined;
  const checkouts = new Map<HTMLElement, View>();
  let plan: View | undefined;
  let addon: View | undefined;
  let lastKeys: string[] = [];
  let unknownFloor = -1;
  let waitingList: ListClaim | undefined;
  let registering = true;
  const heldViews = new Set<() => void>();

  function rememberPaid(): void {
    primaryPaid = true;
    memory?.markPaid();
  }

  function paidElsewhere(button?: Element): boolean {
    const failed = services.state.lastError;
    const buys = Array.from(checkouts).filter(([, view]) => !view.isAddon && view.active());
    // A form that never failed offers a second look only at a payment already made (a bank or PayPro return).
    const unsettled = ".lg-dyn-pay-retry:not([hidden]),.lg-dyn-pay-submit:not([hidden],[data-lg-pay-confirm=true])";
    if (returning || onReload && !failed || engine.bankReturning || services.paymentInFlight() || !failed && buys.some(([host]) => host.querySelector(unsettled))) return false;
    // "You already have a membership" keeps its own way on while its button stands. Another press on Pay doesn't buy a second plan.
    if (failed === "already_purchased" && !button?.classList.contains("lg-dyn-pay-submit") &&
        buys.some(([host]) => host.querySelector(".lg-dyn-pay-retry:not([hidden])"))) return false;
    services.state.lastError = undefined;
    rememberPaid();
    publish();
    for (const [, view] of buys) view.render?.();
    return true;
  }

  function persistPurchase(record: Purchase, newCharge = false): void {
    if (!primaryPaid && record.mode === "buy") rememberPaid();
    save(purchaseKey, record);
    memory?.save?.(record, newCharge);
  }

  function selection(answer: Checkout["answer"], product: Checkout["product"], extra: CheckoutExtra | undefined): Facts {
    if (!answer) return {};
    const currency = answer.currency;
    const price = product && services.price(answer, product, extra);
    // A just-claimed list takes effect before its replacement form mounts.
    const charge = product?.charge?.listId === price?.list?.id ? product?.charge : undefined;
    const interval = product?.interval;
    const code = answer.applied.code;
    const values: Facts = {
      chosen_plan: product?.name, plan_id: product?.id, plan_key: product?.key, plan_type: product?.plan_type,
      price: price ? displayAmount(charge?.cents ?? price.cents, currency) : undefined,
      regular_price: product ? displayAmount(charge?.regular ?? product.regular_cents, currency) : undefined,
      plan_days: interval && interval.unit !== "once" ? interval.count * (interval.unit === "week" ? 7 : 30) : undefined,
      discount_pct: price?.savingPct, currency: currency.display, payment_provider: answer.offer.provider,
      offer_arm: answer.arm, link_code: code?.code, link_code_kind: code?.kind, checkout_coupon_id: answer.applied.coupon_id,
    };
    if (product) {
      for (const list of answer.price_lists) values["price_in_" + list.key] = listAmount(list, product.key, currency);
    }
    return values;
  }

  function currentSelection(): Facts {
    const saved = purchase?.selection;
    if (settling?.selection) return settling.selection;
    const visible = visiblePlan();
    if (visible?.answer) return selection(visible.answer, visible.product, visible.extra);
    // On a restored post-purchase screen a hidden Checkout's editor default
    // can differ from the plan actually bought. Refresh that plan's prices.
    if (saved) {
      for (const view of checkouts.values()) {
        const product = view.answer?.products.find(p => !p.addon && (p.id === saved.plan_id || (!saved.plan_id && p.key === saved.plan_key)));
        if (product) return selection(view.answer, product, view.extra);
      }
      return saved;
    }
    if (plan) return selection(plan.answer, plan.product, plan.extra);
    const product = addon?.answer?.products.find(p => !p.addon && p.key === addon?.buyKey);
    return selection(addon?.answer, product, addon?.extra);
  }

  function primaryCharge(): Charge | undefined {
    return purchase?.mode === "one_tap" ? purchase.primaryCharge : purchase;
  }

  function publish(): void {
    const store = window[DYN_READY_GLOBAL] ??= {};
    const {
      mode, planKey, addonName, amount: latestAmount, planType, firstPurchase, paymentMethod, cardFunding, predictedValue,
    } = purchase ?? {};
    const { answer: addonAnswer, product: addonProduct } = addon ?? {};
    const paidAddon = mode === "one_tap" &&
      (settling?.mode === "one_tap" || !addonProduct || addonProduct.key === planKey);
    const addonPrice = addonAnswer && addonProduct && services.price(addonAnswer, addonProduct, addon?.extra);
    const addonCurrency = addonAnswer?.currency.code;
    // A receipt fixes the currency of the charge facts. An uncharged add-on
    // can publish its offer amount here only when that same code describes it.
    const { transactionId, amount, currency } = primaryCharge() ?? {};
    const chargedCurrency = currency ?? (mode === "one_tap" ? undefined : addonCurrency ?? plan?.answer?.currency.code);
    const hasPurchased = primaryPaid || !!purchase;
    // Keep the existing publication order when the picked plan supplies plan_type before payment.
    const { plan_type: selectedPlanType, ...selected } = currentSelection();
    const selectedProduct = plan?.product;
    const values: Facts = {
      ...selected, has_purchased: hasPurchased,
      transaction_id: transactionId, charged_amount: amount, charged_currency: chargedCurrency,
      addon_name: (paidAddon ? addonName : undefined) ?? addonProduct?.name,
      addon_amount: paidAddon ? latestAmount : addonPrice && addonCurrency === chargedCurrency ? addonPrice.cents / 100 : undefined,
      plan_type: hasPurchased ? planType : selectedPlanType || (selectedProduct && planTypeOf(selectedProduct)), first_purchase: firstPurchase,
      payment_method: paymentMethod, card_funding: cardFunding,
      predicted_value: predictedValue ?? latestAmount, payment_error: services.state.lastError,
      ...(purchase?.addonValues?.final !== undefined && { final_predicted_value: purchase.addonValues.final }),
    };
    const ids: string[] = [];
    const keys = Object.keys(values);
    for (const key of new Set([...lastKeys, ...keys])) {
      const value = values[key];
      const id = "ready:" + key;
      if (value === store[id]) continue;
      if (value === undefined) delete store[id];
      else store[id] = value;
      ids.push(id);
    }
    lastKeys = keys;
    if (ids.length) window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
  }

  function pendingHere(p?: Pending): p is Pending {
    return p?.quote === quote && Number.isInteger(p.sectionIndex) && p.sectionIndex >= 0 && p.sectionIndex < engine.config.sections.length;
  }

  function clearPending(pending: Pending): void {
    const live = read<Pending>(PENDING);
    if (live?.quote === pending.quote && live.sectionIndex === pending.sectionIndex &&
      (!live.planId || !pending.planId || live.planId === pending.planId) &&
      (!live.offerId || !pending.offerId || live.offerId === pending.offerId)) {
      mounted = undefined;
      save(PENDING);
    }
  }

  function rememberPaymentPage(): void {
    if (!mounted || paintQueued) return;
    paintQueued = true;
    // A page enters one visible section at a time. Record its boundary after
    // that paint, including siblings revealed by the initial page plan.
    void Promise.resolve().then(() => {
      paintQueued = false;
      if (!mounted) return;
      const end = services.pageEnd(mounted.sectionIndex);
      if (end !== undefined && end !== mounted.pageEnd) {
        mounted.pageEnd = end;
        save(PENDING, mounted);
      }
    });
  }

  function paymentPageEnd(pending: Pending): number {
    const end = pending.pageEnd;
    return end !== undefined && Number.isInteger(end) && end >= pending.sectionIndex && end < engine.config.sections.length
      ? end : pending.sectionIndex;
  }

  function originalCheckout(saved: Purchase, pending?: Pending): number | undefined {
    const choices = read<Record<string, string>>("lg_dyn_l9_plan:" + quote);
    const candidates = new Set<number>();
    const chosenSources = new Set<number>();
    const payments = new Set<number>();
    const key = saved.selection?.plan_key ?? saved.planKey;
    engine.config.sections.forEach((section, index) => {
      for (const component of section.components) {
        if (component.type !== "Checkout") continue;
        const props = component.props as Partial<CheckoutProps>;
        if (props.mode === "one_tap") continue;
        // A plans-only section is also a paywall for an unknown legacy floor.
        unknownFloor = Math.max(unknownFloor, index);
        if (props.show?.payment === false) continue;
        payments.add(index);
        if (typeof key === "string" && props.products && !props.products.includes(key)) continue;
        candidates.add(index);
        const source = props.source;
        if (source && choices?.["offer" in source ? source.offer : source.auction] === key) chosenSources.add(index);
      }
    });
    const possible = chosenSources.size ? chosenSources : candidates.size ? candidates : payments;
    if (pending && pending.mode !== "one_tap" && (!pending.planKey || pending.planKey === key) && possible.has(pending.sectionIndex)) {
      return pending.sectionIndex;
    }
    if (possible.size === 1) return Array.from(possible)[0];
  }

  // Snapshot unrounded inputs once, with the primary receipt's plan and card
  // facts in scope. Add-on receipts will replace the current payment facts.
  function snapshotValues(record: Purchase): void {
    const offers: AddonValues["offers"] = [];
    let published = false;
    for (const section of engine.config.sections) {
      for (const part of section.components) {
        if (part.type !== "Checkout") continue;
        const props = part.props as Partial<CheckoutProps> & AddonValueSettings;
        const id = (part as { dyn_id?: string }).dyn_id;
        if (!id || props.mode !== "one_tap" || (!props.value_multiplier && !props.final_value_base)) continue;
        const offer: AddonValues["offers"][number] = { id: section.section_public_id + ":" + id, multiplier: props.value_multiplier };
        const ref = props.final_value_base;
        if (ref) {
          if (!published) {
            publish();
            published = true;
          }
          try {
            const raw = "num" in ref ? ref.num : runtime.vars(ref.var) ?? window[DYN_READY_GLOBAL]?.[ref.var];
            if (typeof raw === "number" && Number.isFinite(raw)) offer.base = raw;
          } catch { /* An unavailable calculation must never interrupt payment. */ }
        }
        offers.push(offer);
      }
    }
    if (offers.some(offer => offer.base !== undefined)) record.addonValues = { offers };
  }

  function paid(): void {
    const receipt = services.state.purchase;
    if (receipt && services.state.lastError === undefined) {
      const pending = settling;
      const mode = pending?.mode ?? purchase?.mode;
      const sectionIndex = purchase?.sectionIndex ?? (purchase && mode === "one_tap" ? undefined : pending?.sectionIndex);
      const transactionIds = purchase?.transactionIds ?? [];
      const newCharge = !transactionIds.includes(receipt.transactionId);
      if (newCharge) transactionIds.push(receipt.transactionId);
      const selected = pending?.selection ?? currentSelection();
      if (mode !== "one_tap") {
        selected.plan_id ??= pending?.planId;
        selected.plan_key ??= receipt.planKey || undefined;
        selected.chosen_plan ??= pending?.facts?.plan_name ?? receipt.planName;
      }
      selected.payment_provider ??= receipt.provider;
      // Carry the plan's charge facts with the latest receipt so reloads keep both.
      const charge = mode === "one_tap" ? primaryCharge() : undefined;
      purchase = {
        ...receipt, sectionIndex, history: purchase?.history ?? [], transactionIds, mode, selection: selected,
        ...((mode === "one_tap" || !newCharge) && purchase?.addonValues && {
          addonValues: purchase.addonValues,
        }),
        primaryCharge: charge && { transactionId: charge.transactionId, amount: charge.amount, currency: charge.currency },
      };
      if (newCharge && mode === "buy") snapshotValues(purchase);
      if (newCharge && pending?.addonPart) decideAddon(purchase.addonValues, pending.addonPart, true);
      onReload = undefined;
      persistPurchase(purchase, newCharge);
      if (pending) clearPending(pending);
    }
    publish();
    settling = undefined;
    // This tab's own payment came first. It failed, so another tab's purchase counts now.
    if (services.state.lastError !== undefined) memory?.check?.();
  }

  function boot(api: GuardEngine, checkout: Services): void {
    services = checkout;
    engine = api;
    memory = api.l9PurchaseMemory;
    if (memory) memory.paidElsewhere = paidElsewhere;
    quote = api.config.quote_id;
    purchaseKey = "lg_dyn_l9_purchase:" + quote;
    primaryPaid = !!memory?.completed;
    const saved = memory?.restoreReceipt === false ? undefined : storedPurchase(read<Purchase>(purchaseKey)) ?? memory?.restored;
    const pending = read<Pending>(PENDING);
    onReload = pendingHere(pending) ? pending : undefined;
    if (saved) {
      if (!primaryPaid && (saved.mode === "buy" || memory?.hadPrimaryBeforeAddon(saved))) rememberPaid();
      const selection = memory?.selection(saved.selection) ?? {};
      if (saved.mode === "buy" || (!saved.mode && !saved.addonName)) {
        selection.plan_key ??= saved.planKey;
        selection.chosen_plan ??= saved.planName;
      }
      selection.payment_provider ??= saved.provider;
      purchase = {
        ...saved, sectionIndex: Number.isInteger(saved.sectionIndex) ? saved.sectionIndex : originalCheckout(saved, onReload),
        history: Array.isArray(saved.history) ? saved.history.filter(Number.isInteger) : [],
        transactionIds: Array.isArray(saved.transactionIds) ? saved.transactionIds : [saved.transactionId],
        selection,
      };
      if (purchase.addonValues) {
        purchase.addonValues = storedAddonValues(purchase.addonValues);
        // Restore a completed value silently. Only the live decision announces it.
        if (purchase.addonValues?.final !== undefined) {
          (window[DYN_READY_GLOBAL] ??= {})["ready:final_predicted_value"] = purchase.addonValues.final;
        }
      }
      if (memory?.save) persistPurchase(purchase);
    }
    services.state.subscribers.add(paid);
    bindPopupClaims();
    publish();
    void Promise.resolve().then(() => {
      registering = false;
      if (!heldViews.size) applyWaitingList();
      if (queued) handleReturn(queued);
      queued = undefined;
    });
  }

  function visiblePlan(): View | undefined {
    return plan?.active() ? plan : Array.from(checkouts.values()).find(view => !view.isAddon && view.active());
  }

  function hasExtra(claim: ListClaim): boolean | undefined {
    const view = visiblePlan();
    if (claim.view && claim.view !== view) return false;
    if (!view) return !registering && checkouts.size > 0 ? false : undefined;
    // A Claim made during loading belongs to that checkout, even if a sibling answers first.
    claim.view = view;
    if (view.answer === undefined) return;
    return !!view.answer?.price_lists.some(list => list.kind === "extra" && list.key === claim.key);
  }

  function applyWaitingList(): boolean {
    if (!waitingList) return false;
    const allowed = hasExtra(waitingList);
    if (allowed === undefined) return false;
    const { key } = waitingList;
    waitingList = undefined;
    return allowed && services.apply(key);
  }

  function claimList(key: string): void {
    waitingList = { key };
    if (applyWaitingList()) heldViews.clear();
  }

  function bindPopupClaims(): void {
    const claims = new Map<Element, string>();
    engine.config.sections.forEach((section, index) => {
      if (!("display_mode" in section) || section.display_mode !== "popup") return;
      for (const part of section.components) {
        const action = (part as { dyn?: { [L4_KEYS.action]?: ButtonAction } }).dyn?.[L4_KEYS.action];
        if (part.type !== "ContinueButton" || action?.do !== "price_list" || !action.list) continue;
        const button = engine.sectionEl(index)?.querySelector(`button[data-question-id="${CSS.escape(part.question_id)}"]`);
        if (button) claims.set(button, action.list);
      }
    });
    // L7 reports conversion in dialog capture. Apply the same guarded, idempotent
    // action before the click reaches the dialog. L4 still owns close and navigation.
    if (claims.size) document.addEventListener("click", event => {
      const button = event.target instanceof Element && event.target.closest("button");
      if (!button || button.hasAttribute("data-lg-continue") || !button.closest("[data-lg-dyn-popup-open]")) return;
      const key = claims.get(button);
      if (!key) return;
      claimList(key);
      if (waitingList?.key === key && waitingList.view) {
        // There is no price to report yet. Finish this tap when the offer settles.
        waitingList.button = button;
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
  }

  // An exit sheet can be used while the offer request is in flight. Hold
  // its first render until the confirmed list can redraw every offer view.
  function waitForList(render: () => void): boolean {
    if (!waitingList) return false;
    const allowed = hasExtra(waitingList);
    if (allowed === undefined) return false;
    if (!allowed && !waitingList.button) {
      waitingList = undefined;
      return false;
    }
    if (!heldViews.size) void Promise.resolve().then(() => {
      const held = Array.from(heldViews);
      heldViews.clear();
      const claim = waitingList;
      const button = claim?.button;
      if (button && !button.closest("[data-lg-dyn-popup-open]")) waitingList = undefined;
      if (!applyWaitingList()) held.forEach(draw => draw());
      if (button?.closest("[data-lg-dyn-popup-open]") && claim?.view === visiblePlan()) button.click();
    });
    heldViews.add(render);
    return true;
  }

  function observe(
    host: HTMLElement, index: number, active: () => boolean, isAddon: boolean, view: Checkout,
    buyKey: string | undefined, appliedExtra: CheckoutExtra | undefined, render: () => void,
  ): boolean {
    const source = checkouts.get(host) ?? { index, active, isAddon };
    Object.assign(source, view, { buyKey, extra: appliedExtra, render });
    checkouts.set(host, source);
    watchSales(source, render);
    if (purchase && !purchase.mode && view.answer) {
      // T7/T8 receipts predate the mode field. The offer identifies whether
      // this charge bought a plan or an add-on, including old buy receipts
      // that happen to carry optional add-on metadata.
      const paid = view.answer.products.find(p => p.key === purchase!.planKey);
      if (paid) {
        purchase.mode = paid.addon ? "one_tap" : "buy";
        const buy = paid.addon ? view.answer.products.find(p => !p.addon && p.key === buyKey) : paid;
        if (paid.addon) purchase.addonName ??= paid.name;
        purchase.selection = selection(view.answer, buy, appliedExtra);
        persistPurchase(purchase);
      }
    }
    if (isAddon) {
      if (active()) addon = source;
    } else if (!plan || (active() && (!plan.active() || (index !== plan.index && index === engine.current())))) {
      plan = source;
    }
    if (waitForList(render)) return true;
    publish();
    return false;
  }

  function restoredPaymentPage(): boolean {
    const pending = retryReturn;
    if (!pending) return false;
    const current = engine.current();
    const end = paymentPageEnd(pending);
    if (current > end) {
      retryReturn = undefined;
      return false;
    }
    if (current === pending.sectionIndex) return false;
    // The attempt may normalize the hidden payment section to a sibling
    // already on screen. Its only transition can be the Checkout leaving.
    if (!retryQueued) {
      retryQueued = true;
      void Promise.resolve().then(() => {
        retryQueued = false;
        if (retryReturn !== pending) return;
        retryReturn = undefined;
        if (engine.current() <= end && engine.current() !== pending.sectionIndex) resume(pending, false);
      });
    }
    return true;
  }

  function enter(index: number): void {
    rememberPaymentPage();
    if (restoredPaymentPage()) return;
    const floor = purchase?.sectionIndex ?? unknownFloor;
    // All visible sections of a same-screen page enter together; the engine
    // navigates between page anchors. Its initial DOM scan can also announce
    // a visible shell section before the restored anchor is painted.
    if (!purchase || index <= floor || index !== engine.current()) return;
    const history = backPath ?? purchase.history;
    if (history[history.length - 1] !== index) history.push(index);
    purchase.history = history;
    persistPurchase(purchase);
  }

  function back(): true | undefined {
    if (!purchase) return;
    const current = engine.current();
    if (purchase.sectionIndex === undefined && current <= unknownFloor) return true;
    const floor = purchase.sectionIndex ?? unknownFloor;
    if (primaryPaid && current <= floor &&
        globalThis.document?.querySelector?.<HTMLElement>("#lg-funnel-root")?.dataset.lgAuction === "unfilled") {
      // Browser Back already popped the entry that reload needs.
      const end = services.state.paidEnd;
      try {
        if (end && history.state?.lgPaidEnd !== end.lgPaidEnd) history.pushState(end, "");
      } catch { /* Restricted history. */ }
      return true;
    }
    let path = purchase.history;
    let target = backTarget(floor, path, current);
    while (typeof target === "number") {
      const previous = path.lastIndexOf(target, path.lastIndexOf(current) - 1);
      backPath = path.slice(0, previous + 1);
      try {
        engine.goTo(target);
        if (engine.current() === target) {
          purchase.history = backPath;
          persistPurchase(purchase);
          return true;
        }
      } finally { backPath = undefined; }
      // A rule may have hidden the previous page since it was visited.
      path = [...path.slice(0, previous), current];
      target = backTarget(floor, path, current);
    }
    return target;
  }

  // Enrich T7's pending record at the actual provider mount. This also covers
  // one-tap, whose mount occurs inside its Add button click. Only the public
  // identifiers and moment facts survive a redirect; the ticket stays here.
  const mount: typeof mountPayment = (...args) => {
    const [, hostRuntime, , state, , req, , sectionIndex, active, , facts, , , pricing] = args;
    const receiptOnly = primaryPaid && req.mode === "buy";
    if (receiptOnly && !purchase) return;
    const provider = hostRuntime.payment;
    if (provider) {
      const product = state.answer?.products.find(p => p.id === req.planId);
      const selected = req.mode === "buy" ? selection(state.answer, product, pricing?.extra) : currentSelection();
      const pending: Pending = { quote, sectionIndex, offerId: req.offerId, planId: req.planId, planKey: req.productKey, mode: req.mode, facts, selection: selected };
      if (req.mode === "one_tap" && purchase?.addonValues) {
        const part = args[0].closest<HTMLElement>("[data-lg-dyn-id]")?.dataset.lgDynId;
        if (part) pending.addonPart = engine.config.sections[sectionIndex]!.section_public_id + ":" + part;
      }
      const revise = args[12];
      if (revise) args[12] = (amount, charge) => {
        revise(amount, charge);
        if (mounted !== pending || !active()) return;
        pending.selection = selection(state.answer, product, pricing?.extra);
        save(PENDING, pending);
        publish();
      };
      args[1] = { ...hostRuntime, payment: { mount(el, request, callbacks) {
        mounted = pending;
        if (engine.sectionEl(sectionIndex)?.hidden === false) pending.pageEnd = services.pageEnd(sectionIndex);
        save(PENDING, pending);
        rememberPaymentPage();
        const paymentRequest = { ...request, checkoutSource: state.key, ...(receiptOnly && { receiptOnly: true }) };
        provider.mount(el, paymentRequest, { ...callbacks, success(result) {
          if (receiptOnly && !purchase?.transactionIds.includes(result.transactionId)) return;
          if (purchase?.transactionIds.includes(result.transactionId) && purchase.transactionId !== result.transactionId) return;
          // A sale expiry can replace the form during confirmation. Settle
          // against the submitted selection, then republish the visible price.
          const current = el.isConnected && active();
          settling = pending;
          try { callbacks.success(result); } finally {
            settling = undefined;
            if (!current) publish();
          }
        } });
      } } };
    }
    services.mount(...args);
    // Another plan was picked after "You already have a membership": its button is gone.
    if (req.mode === "buy" && services.state.lastError === "already_purchased") void Promise.resolve().then(() => memory?.check?.());
  };

  function resume(pending: Pending, canRetry: boolean): void {
    const index = pending.sectionIndex;
    const end = paymentPageEnd(pending);
    engine.goTo(index);
    // goTo can remount the returned Checkout, restoring its pending marker.
    clearPending(pending);
    const current = engine.current();
    if (current === index) {
      engine.next();
      if (canRetry && engine.current() === index) retryReturn = pending;
    } else if (current <= end) {
      // The purchase rule can hide the Checkout itself. Resume at the first
      // eligible page after it. A restored post-purchase page already fits.
      for (let i = end + 1; i < engine.config.sections.length && engine.current() === current; i++) engine.goTo(i);
      if (canRetry && engine.current() > end) retryReturn = pending;
    }
  }

  function handleReturn(result: Returned): void {
    if (returning || result.quote !== undefined && result.quote !== quote) return;
    const matches = (p?: Pending): p is Pending => pendingHere(p) && (!p.planId || p.planId === result.planId) &&
      (!p.offerId || p.offerId === result.offerId) && (!p.mode || p.mode === result.mode);
    const stored = matches(onReload) ? onReload : read<Pending>(PENDING);
    const pending = matches(stored) ? stored : memory?.recovered(result);
    if (!pending) return;
    if (pending === "paid") { rememberPaid(); publish(); return; }
    if (purchase?.transactionIds.includes(result.transactionId) && purchase.transactionId !== result.transactionId) return;
    onReload = undefined;
    const view = Array.from(checkouts.values()).find(v => v.answer?.offer.id === result.offerId);
    const product = view?.answer?.products.find(p => p.id === result.planId);
    const planKey = pending.planKey ?? product?.key ?? "";
    const facts: Facts = {};
    for (const key of ["arm", "plan_name", "price", "price_cents", "regular_price", "price_list", "discount_pct"]) {
      const value = pending.facts?.[key];
      if (typeof value === "number" || typeof value === "string") facts[key] = value;
    }
    if (product) facts.plan_name ??= product.name;
    const addon = result.mode === "one_tap";
    if (addon && result.addonName === undefined && typeof facts.plan_name === "string") result = { ...result, addonName: facts.plan_name };
    const selected = pending.selection ? memory?.selection(pending.selection) ?? {} :
      addon ? currentSelection() : selection(view?.answer, product, view?.extra);
    returning = true;
    settling = { ...pending, planId: result.planId, mode: result.mode, facts, selection: selected };
    try {
      const status = services.record(result, planKey, quote);
      clearPending(pending);
      if (!status) return;
      if (status === "new") {
        const moment: Facts = { ...facts, ...services.props(result, planKey), offer_id: result.offerId, plan_id: result.planId };
        if (!planKey) delete moment.plan_key;
        if (addon) {
          const accepted = { ...moment, purchase_kind: "addon", addon_key: planKey || undefined, addon_name: result.addonName,
            ...(result.addonId !== undefined && { addon_id: result.addonId }) };
          Object.assign(moment, accepted);
          services.once(pending.sectionIndex, "addon_accepted", accepted);
        }
        runtime.emit("purchase", moment);
      }
      resume(pending, true);
    } finally { settling = undefined; returning = false; }
  }

  runtime.actions.purchase_returned = arg => {
    if (!isReturn(arg)) return;
    if (engine) handleReturn(arg);
    else queued = arg;
  };
  runtime.actions[ACTION_APPLY_PRICE_LIST] = arg => {
    const key = (arg as { list?: unknown } | null)?.list;
    if (typeof key !== "string" || !key) return;
    claimList(key);
  };
  return {
    boot, enter, back, observe, mount,
    decline(index: number, part?: string) {
      if (!part || !purchase?.addonValues || purchase.addonValues.final !== undefined) return;
      decideAddon(purchase.addonValues, engine.config.sections[index]!.section_public_id + ":" + part, false);
      if (purchase.addonValues.final === undefined) return;
      persistPurchase(purchase);
      publish();
    },
    leave(index: number) {
      rememberPaymentPage();
      restoredPaymentPage();
      if (waitingList?.button && waitingList.button.closest("[data-lg-section]") === engine.sectionEl(index)) waitingList = undefined;
      if (addon?.index === index) addon = undefined;
      if (plan?.index === index) {
        const visible = visiblePlan();
        if (visible) plan = visible;
      }
      publish();
    },
    ruleValue(id: string) { return purchaseRuleValue(id, purchase, primaryPaid); },
  };
}
