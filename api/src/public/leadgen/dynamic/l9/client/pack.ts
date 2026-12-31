import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { planTypeOf } from "../../shared/product-offer";
import type { LgComponentConfig } from "../../../runtime/state";
import type { DynMoment } from "../../shared/moments";
import type { GuardEngine } from "./guards";
import { EVENT_TIMER_END, timerDefinitions } from "../../l1/client/timers";
import { L4_KEYS, type ButtonAction } from "../../l4/shared/types";
import { appendSpinner } from "../../l10/client/ui";
import { EVENT_DYN_VARS, GLOBAL_ACCOUNT } from "../../shared/actions";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { chargeUnits, formattedAmount, majorAmount } from "../../l10/client/money";
import {
  applyExtraList, canRetryOffer, choosePlan, chosenPlan, checkoutExtra, checkoutTimer, extraFor, initOfferPage, keyedValues,
  loadOffer, offerUnavailable, paymentInFlight, reportReachedOffer, setPaymentInFlight, subscribe, type OfferState,
} from "./offer";
import type { AddonSettings, OneTapHost, OneTapPack } from "./onetap";
import type { PaymentEngine } from "./pack-payment";
import { countsPriceChange, createPlanPriceCounter, pickedProduct, renderPlans, shownPlans, type CheckoutProps } from "./plans";
import { chargeFacts, chargedCurrency, chargedPrice, formatMoney, productPrice, type Charge, type OfferAnswer, type OfferProduct } from "./price";
import { appendElement, checkoutPart, installDiscountColour, installStyle, installSummaryLook, role } from "./style";
import type { SummarySettings } from "./summary";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
let guards: GuardEngine["l9Guards"];
let payment: PaymentEngine["l9Payment"];
type CheckoutEngine = GuardEngine & PaymentEngine & {
  pageValid?(): boolean;
  onRecheck?(cb: () => void): void;
};
let engine: CheckoutEngine;
let themeLook: string;
const views: Record<number, {
  host: HTMLElement; props: CheckoutProps; current: () => boolean; owner: { section_public_id: string; dyn_id: string };
  state?: OfferState; update: (leaving?: boolean) => void; check: (changed?: Set<HTMLElement>) => void;
}[]> = {};
const entered = new Set<number>();
const seen = new Set<string>();
const arrivals = new WeakMap<OfferAnswer, number>();
let refreshTimerLines: ((rescan?: boolean) => void) | undefined;
const timerPhases = new Map<string, boolean | undefined>();
let checkoutAdvance: { index: number; host: HTMLElement; pick: () => void } | undefined;
const checkoutDialog = '[role="dialog"]';
const unavailableControl = "[hidden],[inert]";

type LaterPrice = "regular" | "renewal" | "crossed";
type CheckoutTotal = {
  product: OfferProduct; timed?: CheckoutProps["timed_list"]; current: () => boolean;
  price: ReturnType<typeof productPrice>;
  /** The charge named by the payment step. */
  charged?: Charge; amount: string;
};
const totals = new WeakMap<HTMLElement, CheckoutTotal>();
const renewalToken = /(^|[^{])\{renews_at\}(?!\})/;

// A single visible form sets the price for this plan, even while waiting for
// the provider. Only multiple forms need the timed list to distinguish them.
function paymentFor(state: OfferState, product: OfferProduct, timed: CheckoutProps["timed_list"]) {
  const forms: CheckoutTotal[] = [];
  for (const host of state.views.keys()) {
    const form = totals.get(host);
    if (form?.product.key === product.key && form.current()) forms.push(form);
  }
  if (forms.length === 1) return forms[0];
  return forms.find(form => form.timed?.list === timed?.list && form.timed?.timer === timed?.timer);
}

const pageViews = () => [...entered].flatMap(index => views[index] ?? []);

// Resolve forms first so a sibling never draws the previous request at zero.
function refreshPrices(siblingsOf?: OfferState, changed?: Set<HTMLElement>): void {
  const page = pageViews();
  for (const pays of siblingsOf ? [false] : [true, false]) for (const view of page) {
    if (view.props.show.payment === pays && (!siblingsOf || view.state === siblingsOf)) view.check(changed);
  }
  if (exitPopup) drawExitLine();
}

// Share reads only within this signed offer answer. A failed read can be retried on a later draw.
const regularReads = new WeakMap<OfferAnswer, Map<string, Charge | "pending">>();

function priceKey(id: string, list?: string) {
  return JSON.stringify([id, list]);
}

function readRegular(answer: OfferAnswer, id: string, list?: string) {
  const key = priceKey(id, list);
  let reads = regularReads.get(answer);
  if (!reads) regularReads.set(answer, reads = new Map());
  if (reads.has(key)) return;
  reads.set(key, "pending");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  void fetch("/lg/dyn/pay/regular-prices", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
    body: JSON.stringify({ quote_id: engine.config.quote_id, offer_id: answer.offer.id, ticket: answer.ticket, product_ids: [id], price_list_id: list }),
  }).then(res => res.ok ? res.json() : undefined).then(prices => {
    const price = prices?.[id];
    const currency = price?.currency?.toUpperCase();
    if (currency === answer.currency.code.toUpperCase() && Number.isSafeInteger(price.amount) && price.amount >= 0) {
      const cents = (value: number) => Math.round(majorAmount(value, currency) * 100);
      return { cents: cents(price.amount), currency, regular: list ? cents(price.regular ?? price.amount) : undefined };
    }
  }).catch(() => undefined).then(charge => {
    clearTimeout(timer);
    if (!charge) reads.delete(key);
    else {
      reads.set(key, charge);
      for (const view of pageViews()) if (view.state?.answer === answer) view.check();
    }
  });
}

function watchCheckoutTimerLines(config: LgDynEngineApi["config"]) {
  const timers: { id: string; at_zero?: string }[] = timerDefinitions(config);
  // An explicit quote-wide "Hide timer parts" outcome belongs to the Values pack.
  const refs = timers.filter(timer => timer.at_zero !== "hide_parts").map(timer => "timer:" + timer.id);
  if (!refs.length) return;
  const checkoutSections = config.sections.map(section => section.components.some(part => part.type === "Checkout"));
  if (!checkoutSections.includes(true)) return;
  let ended = new Set<string>();
  let hidden = new Set<HTMLElement>();
  let style: HTMLStyleElement | undefined;

  return (rescan = false) => {
    const expired = refs.filter(ref => runtime.c("ruleValue", ref) === 0);
    if (!rescan && expired.length === ended.size && expired.every(ref => ended.has(ref))) return;
    ended = new Set(expired);
    const parts = new Set<HTMLElement>();
    if (ended.size && [...entered].some(index => checkoutSections[index])) {
      for (const index of entered) {
        engine.sectionEl(index)?.querySelectorAll("[data-lg-var]").forEach(span => {
          if (!ended.has(span.getAttribute("data-lg-var")!)) return;
          // A timer inside the hidden Studio preview must never hide the Checkout that contains it.
          const part = span.closest<HTMLElement>("[data-question-id],[data-lg-dyn-id],[hidden]");
          if (part && (part.hasAttribute("data-question-id") || part.hasAttribute("data-lg-dyn-id"))) parts.add(part);
        });
      }
    }
    // Show-when owns the hidden attribute. Releasing this rule preserves its current verdict.
    if (parts.size && !style) {
      style = appendElement(document.head, "style");
      style.textContent = "[data-l9-expired-line]{display:none!important}";
    }
    for (const part of hidden) if (!parts.has(part)) part.removeAttribute("data-l9-expired-line");
    for (const part of parts) if (!hidden.has(part)) part.setAttribute("data-l9-expired-line", "");
    hidden = parts;
  };
}

// Exit offer price line (Checkout "Show the old and new price"): a pop-up holding a price-list Claim shows the
// picked plan's name, the Claim's price and today's price struck through (walk controller.ts:1836 overlayPrice).
type ExitShown = { answer: OfferAnswer; product: OfferProduct; today: () => string; name: string };
const exitSources: { index: number; read: () => ExitShown | undefined }[] = [];
let exitPopup: { index: number; el: HTMLElement } | undefined;
type ExitSection = { display_mode?: string; components: LgComponentConfig[] };
function clearExitLine(): void {
  const old = exitPopup?.el.querySelector("[data-l9-exit-price]");
  old?.parentNode?.removeChild(old);
}
function drawExitLine(): void {
  if (!exitPopup) return;
  const section = engine.config.sections[exitPopup.index] as ExitSection;
  const action = (part?: LgComponentConfig) => (part as { dyn?: { [L4_KEYS.action]?: ButtonAction } } | undefined)?.dyn?.[L4_KEYS.action];
  const claim = section.components.find(part => part.type === "ContinueButton" && action(part)?.do === "price_list");
  const list = action(claim)?.list;
  const shown = exitSources.find(source => source.index === engine.current())?.read();
  const button = claim && exitPopup.el.querySelector(`[data-question-id="${CSS.escape(claim.question_id)}"]`);
  if (!list || !shown || !button?.parentNode) return clearExitLine();
  const { answer, product } = shown;
  const next = productPrice(answer, product, list);
  if (next.list?.key !== list) return clearExitLine();
  const today = shown.today(), offer = formatMoney(next.cents, answer.currency);
  const old = exitPopup.el.querySelector("[data-l9-exit-price]");
  if (old?.textContent === shown.name + offer + today) return;
  clearExitLine();
  const line = document.createElement("div");
  line.setAttribute("data-l9-exit-price", "");
  line.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:var(--lg-space-xs);" +
    "margin-block:var(--lg-space-sm);overflow-wrap:anywhere";
  appendElement(line, "span").textContent = shown.name;
  appendElement(line, "b").textContent = offer;
  const crossed = appendElement(line, "s");
  crossed.textContent = today;
  crossed.style.color = role("text_muted");
  button.parentNode.insertBefore(line, button);
}

function update(index: number, leaving?: boolean): void {
  for (const view of views[index] || []) view.update(leaving);
}

function emitOnce(index: number, name: DynMoment, facts: Record<string, unknown>, key = index + name): void {
  if (seen.has(key)) return;
  seen.add(key);
  runtime.emit(name, facts);
}

function timerPhase(ref: string): boolean | undefined {
  const seconds = runtime.c("ruleValue", ref);
  if (typeof seconds === "number") return seconds === 0;
}

// Values announces an expired timer in a variables update, then emits the end event.
// Process each phase once. A relevant timer refreshes the whole Checkout page,
// including sibling views with no timed list.
function recheck(event: Event): void {
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  if (ids?.length && !ids.some(id => id.startsWith("timer:"))) return;
  let changed = false;
  for (const [ref, previous] of timerPhases) {
    const phase = timerPhase(ref);
    if (phase === previous) continue;
    timerPhases.set(ref, phase);
    changed = true;
  }
  if (changed) refreshPrices();
  refreshTimerLines?.(!ids?.length);
}
window.addEventListener(EVENT_TIMER_END, recheck);
window.addEventListener(EVENT_DYN_VARS, recheck);
const deferred = typeof document !== "undefined" && document.currentScript?.getAttribute("data-checkout-packs");
if (!deferred) registerCheckout();
else {
  let loading = false;
  let ready = false;
  let api: LgDynEngineApi;
  const urls = deferred.split(" ");
  const loaded = new Set<string>();
  async function start() {
    if (loading) return;
    loading = true;
    try {
      for (const url of urls) {
        if (loaded.has(url)) continue;
        if (!ready && /\/(l9-onetap|l10)\./.test(url)) {
          registerCheckout();
          ready = true;
        }
        await runtime.loadPack(url);
        loaded.add(url);
      }
    } catch {
      loading = false;
    }
  }
  const checkout = (index: number) => api.config.sections[index]?.components.some(part => part.type === "Checkout");
  runtime.register("l9-base", {
    boot(engine) {
      api = engine;
      if (/payment_intent|setup_intent|pay_return|paypro|lg_pay/.test(location.search)) void start();
      try {
        if (sessionStorage.getItem("lg_dyn_l9_purchase:" + engine.config.quote_id) || sessionStorage.getItem("lg_dyn_l9_pending")) void start();
      } catch { /* Restricted storage. */ }
    },
    screenEnter(index) {
      const order = api.order?.();
      if (checkout(index) || checkout(order?.[order.indexOf(index) + 1] ?? index + 1)) void start();
    },
    beforeNext(index) {
      if (!ready && checkout(index)) {
        void start();
        return false;
      }
    },
  });
}

function registerCheckout() {
runtime.register("l9", {
  boot(api: CheckoutEngine) {
    engine = api;
    refreshTimerLines = watchCheckoutTimerLines(api.config);
    timerPhases.clear();
    for (const timer of timerDefinitions(api.config)) {
      const ref = "timer:" + timer.id;
      timerPhases.set(ref, timerPhase(ref));
    }
    api.onRecheck?.(() => {
      const waiting = checkoutAdvance;
      // Attempt binding replays the queued navigation after these callbacks.
      if (waiting) void Promise.resolve().then(() => {
        if (checkoutAdvance === waiting) checkoutAdvance = undefined;
      });
    });
    initOfferPage(api.config.quote_id, pageViews);
    guards = api.l9Guards;
    payment = api.l9Payment;
    payment.bindOffers({ loadOffer, setPaymentInFlight });
    guards?.boot({ ...api, get bankReturning() { return api.bankReturning; }, next: payment.nextAfterReturn }, { state: payment.state, apply: applyExtraList, price: productPrice, once: emitOnce, paymentInFlight,
      mount: payment.mount, record: payment.record, props: payment.props,
      pageEnd: index => entered.has(index) ? Math.max(index, ...entered) : undefined });
    payment.watchCompletion(entered);
    themeLook ||= installStyle();
  },
  screenEnter(index, section, el) {
    entered.add(index);
    guards?.enter(index);
    update(index);
    refreshPrices();
    refreshTimerLines?.(true);
    if (exitSources.length && (section as ExitSection).display_mode === "popup") {
      exitPopup = { index, el };
      drawExitLine();
    }
  },
  screenLeave(index) {
    if (exitPopup?.index === index) {
      clearExitLine();
      exitPopup = undefined;
    }
    entered.delete(index);
    seen.delete(index + "paywall_seen");
    refreshPrices();
    if (checkoutAdvance?.index === index) checkoutAdvance = undefined;
    payment.leave(index, entered);
    guards?.leave(index);
    refreshTimerLines?.(true);
  },
  ruleValue(id) { return payment?.offerRule(id) ?? guards?.ruleValue(id); },
  back() { return guards?.back(); },
  // Continue advances all visible sections of a same-screen page together.
  beforeNext() {
    const advance = checkoutAdvance;
    checkoutAdvance = undefined;
    if (payment.blocksForward(entered)) return false;
    if (advance && entered.has(advance.index) && !advance.host.closest(unavailableControl)) {
      if (paymentInFlight()) return false;
      // An overlay holds normal navigation until it closes (L7 popup.ts beforeNext).
      if (advance.host.closest(checkoutDialog) !== engine.sectionEl(engine.current())?.closest(checkoutDialog)) return;
      advance.pick();
      return;
    }
    entered.forEach(index => update(index, true));
  },
  renderComponent(comp, host) {
    if (comp.type !== "Checkout") return false;
    if (comp.props.mode === "one_tap") {
      // The companion uses this Checkout's offer, plan selection and payment state.
      host.setAttribute("data-l9-gate", "");
      (host as OneTapHost).l9OneTap = addon => mountCheckout(comp, host, addon);
    } else mountCheckout(comp, host);
    return true;
  },
});
}

function mountCheckout(comp: LgComponentConfig, host: HTMLElement, addon?: OneTapPack): void {
  const props = comp.props as CheckoutProps & SummarySettings & AddonSettings & {
    texts?: { retry?: string; no_offer?: string; payment_success?: string }; pay_look?: { secure_line?: string };
  };
  const source = props.source;
  // The engine visits every Checkout host at boot, including hidden screens.
  const state = source && subscribe(source, host, render);
  const format = (text: string) => runtime.c("formatText", text, comp) ?? text;
  const spans = (comp as LgComponentConfig & { dyn?: { vars?: { spans?: Record<string, VarSpan> } } }).dyn?.vars?.spans;
  function readTimerRefs(text: string, read: (ref: string) => void): void {
    if (!spans || !text.includes("{{")) return;
    text.replace(SPAN_TOKEN_RE, (token, key: string) => {
      const ref = spans[key]?.var;
      if (ref?.startsWith("timer:")) read(ref);
      return token;
    });
  }
  const timers = new Map<string, boolean>();
  function hasExpiredTimer(raw: string): boolean {
    let expired = false;
    readTimerRefs(raw, ref => {
      const ended = !!timerPhase(ref);
      timers.set(ref, ended);
      if (ended) expired = true;
    });
    return expired;
  }
  const formatLine = (raw: string) => hasExpiredTimer(raw) ? undefined : format(raw);
  function formatLabel(raw: string | undefined, fallback: string, defaultLabel = ""): string {
    return (raw === undefined ? undefined : formatLine(raw)) ?? formatLine(fallback) ?? defaultLabel;
  }
  const planOptions = { formatLine, formatLabel, countPrice: createPlanPriceCounter(props.summary_look, payment.count) };
  const data = host.dataset;
  data.l9Checkout = "";
  data.l9Mode = props.mode;
  data.l9Look = props.plans_look === "theme" ? themeLook : props.plans_look;
  installDiscountColour(host, props.summary_look?.discount_save_colour);
  const section = host.closest<HTMLElement>("[data-lg-section]")!;
  const index = Number(section.dataset.lgIndex);
  const picker = addon && state ? addon.picker(state, host, index, render) : undefined;
  const { show } = props;
  const secureLine = show.payment && props.pay_look?.secure_line;
  if (props.summary_look?.summary_look || secureLine) installSummaryLook(host, props.summary_look?.summary_look);
  const variantLabel = engine.config.variant_label;
  const tapOpensCheckout = !addon && props.plan_cards_look?.tap_action === "picks_opens_checkout";
  payment.observeOffer(host, index, props.mode === "buy" && show.payment, state, props.texts?.payment_success);
  const active = () => entered.has(index);
  const current = () => active() && payment.visible(host, section);
  const redrawOnReady = () => { if (active()) render(); };
  /** The later prices this page names, in any of its sections: that of the plan it renews into, and after a trial its own. */
  const laterNames = (product: OfferProduct, pressed = false) => {
    const names = new Set<LaterPrice>();
    const trial = !!product.trial_days, next = !!product.renews_into && product.renews_into !== product.key;
    for (const { host: view, props, current, state: other } of pageViews()) {
      const { mode, show, products } = props;
      if (other !== state || !current() || mode === "one_tap" || products && !products.includes(product.key)) continue;
      const line = show.plans && renewalToken.test(props.plan_cards_look?.line_under_button ?? "");
      if (pressed) {
        // Compare only prices still visible on the selected card at authorization.
        const picked = view.querySelector<HTMLElement>('[data-l9-plan][aria-checked=true],[data-l9-plan][aria-selected=true]');
        if (picked?.dataset.l9Plan !== product.key) continue;
        const card = view.querySelector(".l9-panel") ?? picked;
        const drawn = (node: Element | null) => node && (node.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })
          ?? node.getClientRects().length > 0);
        if (line && drawn(view.querySelector("[data-l9-renewal]"))) names.add(next ? "renewal" : "regular");
        if (drawn(card.querySelector("[data-l9-crossed]"))) names.add("crossed");
        continue;
      }
      if (line && (next || trial)) names.add(next ? "renewal" : "regular");
      const answer = other?.answer;
      if (trial && answer && (show.plans || show.summary)) names.add("regular");
    }
    return [...names];
  };
  const owner = { section_public_id: engine.config.sections[index]!.section_public_id, dyn_id: data.lgDynId! };
  const updateView = payment.watchVisibility(comp, host, render, changed => refreshPrices(undefined, changed));
  (views[index] ||= []).push({
    host, state, props, current, owner,
    update(leaving) {
      // On entry, prepare with the current answers unless a charge is still in progress.
      if (!leaving && show.payment && !paymentInFlight(host)) requestedPrice = undefined;
      updateView(leaving);
    },
    check(changed) {
      if (changed?.has(host)) lastShown = undefined;
      else if (!current() || !state?.answer || (!addon && payment.paid())) return;
      render(false, true);
    },
  });
  let redrawAfterFailure = false;
  let requestedPrice: string | undefined;
  let lastShown: string | undefined;
  let mountedSlot: HTMLElement | undefined;
  // "When the total changes" / exit "New price": the total counts from the last drawn value.
  let shownCents: number | undefined, countFrom = 0, countStart = 0, claimed = extraFor({});
  const oldNew = props.summary_look?.show_old_new === true;
  let exitShown: ExitShown | undefined;
  if (oldNew) exitSources.push({ index, read: () => exitShown });
  function countTotal(summary: HTMLElement, cents: number, currency: OfferAnswer["currency"]): void {
    const look = props.summary_look;
    const exit = extraFor({}) !== claimed;
    claimed = extraFor({});
    if (shownCents !== undefined && shownCents !== cents) {
      const count = countsPriceChange(look, exit);
      countFrom = shownCents;
      countStart = count ? Date.now() : 0;
    }
    shownCents = cents;
    const amount = summary.querySelector("[data-l9-total]")?.querySelector<HTMLElement>("[data-l9-amount]");
    if (amount?.textContent && Date.now() - countStart < 600) payment.count(amount, countFrom, cents, currency, countStart);
  }
  function openCheckout(): void {
    if (host.closest(unavailableControl) || !current() || paymentInFlight()) return;
    const selector = '[data-l9-mode="buy"] [data-l9-pay]';
    const dialog = host.closest(checkoutDialog);
    const selected = state && chosenPlan(state);
    let fallback: HTMLElement | undefined;
    function preferredSlot(root: HTMLElement | null): HTMLElement | undefined {
      for (const slot of Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? [])) {
        if (!slot.firstChild || slot.closest(unavailableControl) || slot.closest(checkoutDialog) !== dialog) continue;
        fallback ??= slot;
        const checkout = slot.closest<HTMLElement>("[data-l9-checkout]");
        if (!checkout || !state?.views.has(checkout)) continue;
        const total = totals.get(checkout);
        if (total && total.product.key === selected && total.current()) return slot;
      }
    }
    let slot = preferredSlot(host) ?? preferredSlot(section);
    for (const sibling of entered) {
      if (slot) break;
      if (sibling !== index) slot = preferredSlot(engine.sectionEl(sibling));
    }
    slot ??= fallback;
    if (!slot) {
      // Engine.next enters the same validation and beforeNext path as Continue.
      const advance = checkoutAdvance = { index, host, pick: () => render(true) };
      engine.next();
      if (checkoutAdvance === advance && engine.pageValid?.() === false) checkoutAdvance = undefined;
      return;
    }
    checkoutAdvance = undefined;
    render(true);
    slot.tabIndex = -1;
    slot.focus({ preventScroll: true });
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    slot.scrollIntoView?.({ block: "start", behavior: reduce ? "instant" : "smooth" });
  }

  function refreshSubmittedAddon(addonPicker: OfferState): void {
    const add = host.querySelector<HTMLElement>("[data-l9-add]");
    const skip = host.querySelector<HTMLElement>("[data-l9-skip]");
    if (!add || !skip || !addonPicker.answer) return;
    renderPlans(host, props, addonPicker, variantLabel, format, { ...planOptions, preserveControlsBefore: props.addon_look?.skip_position === "above" ? skip : add });
    add.textContent = formatLabel(props.texts?.button, "Add to my plan");
    skip.textContent = formatLabel(props.texts?.skip, "No thanks");
  }

  function refreshGate(): void {
    payment.gate(host, show.payment, offerUnavailable(state));
  }
  payment.state.subscribers.add(() => {
    refreshGate();
    if (redrawAfterFailure && !paymentInFlight(host)) {
      redrawAfterFailure = false;
      // A technical retry can still finalize the original transaction.
      if (payment.state.lastError?.toLowerCase() === "declined") void Promise.resolve().then(redrawOnReady);
    }
  });

  let processing: HTMLElement | undefined;
  let waiting: Promise<unknown> | undefined;
  function render(leaving = false, checking = false): void {
    draw(leaving, checking);
    if (leaving || props.mode !== "buy" || !show.payment || !current() || payment.paid()) return;
    const account = (window as Window & { [GLOBAL_ACCOUNT]?: object })[GLOBAL_ACCOUNT];
    if (account instanceof Promise) {
      if (!processing) {
        processing = document.createElement("div");
        processing.setAttribute("role", "status");
        processing.textContent = "Processing";
      }
      if (processing.parentNode !== host) host.insertBefore(processing, host.firstChild);
      if (waiting === account) return;
      waiting = account;
      const clear = () => {
        if (waiting !== account) return;
        processing?.remove();
        waiting = undefined;
      };
      void account.then(clear, clear);
    }
  }

  function draw(leaving: boolean, checking: boolean): void {
    const answer = state ? state.answer : null;
    const timed = checkoutTimer(props, answer);
    const addons = answer && addon && picker ? addon.choices(answer, props, variantLabel, chosenPlan(picker)) : undefined;
    const plans = answer && (addons?.products ?? shownPlans(answer.products, props));
    const product = addons ? addons.picked : plans && pickedProduct(plans, props, variantLabel, chosenPlan(state!));
    const extra = checkoutExtra(props, answer, timed);
    const price = product && productPrice(answer!, product, extra);
    // The plan's type as the payment step names it ("4_week"); every answer is fetched fresh from L8.
    const planType = product && (product.plan_type || planTypeOf(product));
    if (oldNew) {
      const name = product ? keyedValues(props.items)[product.key]?.name : undefined;
      exitShown = answer && product && price ? {
        answer, product, name: formatLabel(name, product.name, "Plan"),
        today() {
          const form = paymentFor(state!, product, timed);
          return form?.amount ?? formatMoney(price.cents, answer.currency);
        },
      } : undefined;
      if (!checking && exitPopup) drawExitLine();
    }
    // A list change precedes the replacement form. Never publish the old form's charge.
    if (product?.charge && product.charge.listId !== price?.list?.id) product.charge = undefined;
    const facts = answer ? {
      offer_id: answer.offer.id, arm: answer.arm, provider: answer.offer.provider, currency: answer.currency.code,
      ...(product && price && {
        plan_id: product.id, plan_key: product.key, plan_name: product.name, ...chargeFacts(product.charge?.cents ?? price.cents, product.charge?.regular ?? product.regular_cents),
        ...(price.list && { price_list: price.list.key }),
      }),
    } : {};
    function once(name: DynMoment, extra?: Record<string, unknown>, key = index + name): void {
      emitOnce(index, name, { ...facts, ...extra }, key);
    }
    if (leaving) {
      if (!addon && show.plans && product && !host.closest("[hidden]")) {
        // The default can be accepted by continuing or buying without a card click.
        if (!show.payment) choosePlan(state!, product.key);
        once("plan_picked", { plan_type: planType });
      }
      return;
    }
    const submitted = paymentInFlight(host);
    const previous = totals.get(host);
    const requestKey = answer && product && price ? JSON.stringify([
      product.id, chargeUnits(price.cents, answer.currency.code, answer.offer.provider), answer.currency.code, price.list?.id,
      // A regular-only form has no introductory or sale price to replace on expiry.
      (product.first_cents !== undefined || price.list) && price.expired,
    ]) : undefined;
    const priceChanged = requestedPrice !== requestKey;
    const purchased = props.mode === "buy" && payment.paid();
    const retainedSlot = submitted || (!purchased && !priceChanged && mountedSlot?.firstChild) ? mountedSlot : undefined;
    // Authorization pins the payable amount. Publish the live discount even
    // when the form itself has no cards or summary to redraw.
    if (submitted) {
      redrawAfterFailure ||= priceChanged || checking;
      if (!checking || !answer) return;
    }
    if (retainedSlot && previous && price) {
      previous.price = price;
      previous.timed = timed;
      // A submitted form keeps its authorized amount. The cards now describe the new offer.
      if (priceChanged) previous.charged = undefined;
    }
    const form = show.payment ? retainedSlot && previous :
      product && current() ? paymentFor(state!, product, timed) : undefined;
    const shownPrice = form?.price ?? price ?? undefined;
    const charged = form?.charged;
    const req = !retainedSlot && !addon && show.payment && current() && answer && product && price
      ? payment.request(answer, product, price, engine.config, "buy", timed?.owner ?? owner) : undefined;
    let payable = form?.amount;
    if (req && answer && price) {
      const { currency } = answer;
      // A converted price is display only. Pay repeats it and names the real charge beside it.
      if (currency.display !== currency.code) req.shownAmount = (cents, code) => code === currency.code ? formatMoney(cents, currency) : undefined;
      payable = req.shownAmount?.(price.cents, currency.code) ?? formattedAmount(req.amountCents, req.currency, answer.offer.provider);
    }
    // A mounted form supplies its own regular and renewal prices. For plans
    // without a form, wait until all siblings have mounted before reading.
    const stripe = !addon && answer?.offer.provider === "stripe";
    function readPrice(row: OfferProduct, plan: OfferProduct, list?: string) {
      const known = regularReads.get(answer!)?.get(priceKey(row.id, list));
      if (known && known !== "pending") return known;
      if (!known && current() && !purchased) void Promise.resolve().then(() => {
        if (current() && state!.answer === answer && !payment.paid() && !paymentFor(state!, plan, timed)) readRegular(answer!, row.id, list);
      });
    }
    // A provisional regular price must not seed a price-change animation.
    let pending = false;
    function displayed(row: OfferProduct, typed: ReturnType<typeof productPrice>, charge?: Charge, covered = false) {
      if (stripe && (show.plans || show.summary) && !charge && row.kind === "subscription" && typed.list) {
        const verified = !covered && readPrice(row, row, typed.list.id);
        if (!verified) {
          pending = true;
          return { cents: row.regular_cents, savingPct: 0 };
        }
        charge = verified;
      }
      if (stripe && (show.plans || show.summary) && !charge && row.kind === "subscription" && typed.crossed !== undefined && !typed.list) {
        // Never display a guessed introductory comparison while waiting.
        const value = covered ? undefined : readPrice(row, row)?.cents;
        charge = { cents: typed.cents, currency: answer!.currency.code, regular: value ?? typed.cents };
      }
      return chargedPrice(answer!, typed, charge);
    }
    const today = product && shownPrice && displayed(product, shownPrice, charged, !!(form || req));
    const currency = answer && chargedCurrency(answer.currency, charged);
    const lines = show.summary && answer && product && today && currency && payment.summary(
      { ...answer, currency }, { ...product, regular_cents: today.crossed ?? today.cents }, today, props, payable);
    const cards = show.plans && answer && product && today && currency ? plans!.map(other => {
      if (other.key === product.key) return { price: today, currency };
      const otherForm = !addon && current() ? paymentFor(state!, other, timed) : undefined;
      return {
        price: displayed(other, otherForm?.price ?? productPrice(answer, other, extra), otherForm?.charged, !!otherForm),
        currency: chargedCurrency(answer.currency, otherForm?.charged),
      };
    }) : undefined;
    let renewalAmount: string | null | undefined;
    if (answer && product && today && currency) {
      if (cards && (stripe || charged) && renewalToken.test(props.plan_cards_look?.line_under_button ?? "")) {
        const renewal = answer.products.find(p => p.key === product.renews_into) ?? product;
        const cents = form || req ? (renewal === product ? charged?.regular : charged?.renewal) : readPrice(renewal, product)?.cents;
        renewalAmount = cents === undefined ? null : formatMoney(cents, currency);
      }
      const shown = JSON.stringify([lines, renewalAmount, pending, cards?.map(({ price, currency }) =>
        [price.cents, price.crossed, price.badge, currency.code])]);
      const copyChanged = [...timers].some(([ref, ended]) => ended !== !!timerPhase(ref));
      if (checking && shown === lastShown && !copyChanged && !(show.payment && priceChanged && !submitted)) return;
      lastShown = shown;
      timers.clear();
    }
    refreshGate();
    payment.publishAvailability(entered);
    if (submitted) {
      if (picker) {
        refreshSubmittedAddon(picker);
        return;
      }
      if (!mountedSlot) return;
    } else {
      if (guards?.observe(host, index, current, !!addon, { answer, product }, state && chosenPlan(state), extra, render)) return;
      requestedPrice = requestKey;
      if (!retainedSlot && totals.delete(host) && !checking && state && (!product || !current())) refreshPrices(state);
    }
    const mount = guards?.mount ?? payment.mount;
    if (purchased && !answer) {
      data.l9State = "ready";
      host.textContent = "";
      payment.showSuccess(entered);
      return;
    }
    // Keep the server's reserved space during the initial request.
    if (answer === undefined) {
      if (data.l9State && data.l9State !== "loading") host.textContent = "";
      if (props.mode === "buy" && data.l9State !== "loading") {
        const loading = appendElement(host.querySelector<HTMLElement>("[data-l9-spacer]") ?? host, "div");
        loading.style.cssText = "text-align:center;font-size:1.5em";
        appendSpinner(loading);
      }
      data.l9State = "loading";
      return;
    }
    data.l9State = answer ? "ready" : "error";
    if (!answer) {
      host.textContent = "";
      const notice = appendElement(host, "div");
      notice.setAttribute("role", "alert");
      notice.dir = "auto";
      notice.style.cssText = "color:#C0392B;margin-block:8px;overflow-wrap:anywhere";
      notice.textContent = offerUnavailable(state)
        ? formatLabel(props.texts?.no_offer, "This offer isn't available right now.")
        : formatLabel(props.texts?.load_error, "Prices could not load. Please try again.");
      const eligible = () => props.mode === "buy"
        ? state?.answer === null && !payment.paid() && !offerUnavailable(state)
        : canRetryOffer(state);
      if (source && state && eligible()) {
        const request = state.request;
        const retry = appendElement(host, "button");
        retry.type = "button";
        retry.className = "lg-btn lg-continue";
        retry.style.cssText = "min-height:40px;white-space:normal;overflow-wrap:anywhere";
        retry.dir = "auto";
        retry.textContent = formatLabel(props.texts?.retry, "Retry");
        retry.onclick = () => {
          if (state.request !== request || !eligible()) return;
          if (props.mode === "buy") state.request = undefined;
          void loadOffer(source, true);
        };
      }
      return;
    }
    const focused = document.activeElement?.closest<HTMLElement>("[data-l9-plan]");
    const focusKey = focused && host.contains(focused) && focused.dataset.l9Plan;
    const summaryNode = retainedSlot && !show.plans && host.querySelector<HTMLElement>("[data-l9-summary]");
    const group = checking && show.plans && !addon && !purchased && host.querySelector(".l9-plans");
    const panel = group && host.querySelector(".l9-panel");
    if (!retainedSlot) mountedSlot = undefined;
    if (retainedSlot || group) {
      for (const child of Array.from(host.childNodes)) {
        if (child !== retainedSlot && child !== summaryNode && child !== group && child !== panel) host.removeChild(child);
      }
    } else host.textContent = "";
    if (answer.test_visit && current()) reportReachedOffer(engine, answer.offer.id);
    if (!addon && current()) {
      if (show.plans) once("paywall_seen", { plan_ids: plans!.map(p => p.id), plan_type: planType, ab_variant: variantLabel });
      if (show.payment) once("checkout_opened", { plan_type: planType });
    }
    const receivedAt = arrivals.get(answer) ?? Date.now();
    arrivals.set(answer, receivedAt);
    const code = answer.applied.code;
    if (code) once("code_applied", { code: code.code, discount_percent: price && price.savingPct, label: code.kind }, "code");
    if (!addon) {
      if (purchased) payment.showSuccess(entered);
      if (!purchased && show.plans) {
        const picker = tapOpensCheckout ? state! : { ...state!, onPick: () => render(true) };
        renderPlans(host, props, picker, variantLabel, format, {
          ...planOptions, renewalAmount, regularAmount: charged?.regular, cards,
          countPrice: pending ? undefined : planOptions.countPrice,
          activate: tapOpensCheckout ? openCheckout : undefined,
        });
      }
      if (!purchased && lines && today && currency) {
        const summary = summaryNode || checkoutPart(host, "summary");
        summary.textContent = "";
        for (const [part, line] of lines) {
          const text = formatLine(line);
          if (text !== undefined) checkoutPart(summary, part, text);
          else if (typeof part !== "string" && part.kind === "total") {
            // A timer can appear in the authored Total text. Keep the amount visible.
            const amount = part.amount || payable || formatMoney(today.cents, currency);
            checkoutPart(summary, { ...part, amount }, "Total today:");
          }
        }
        if (!paymentInFlight() && !pending) countTotal(summary, today.cents, currency);
      }
      if (retainedSlot && show.plans) {
        while (retainedSlot.nextSibling) host.insertBefore(retainedSlot.nextSibling, retainedSlot);
      }
      if (focusKey) host.querySelector<HTMLElement>(`[data-l9-plan="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
      const slot = retainedSlot ?? (show.payment && checkoutPart(host, "pay"));
      const secure = !purchased && slot && secureLine && formatLine(secureLine);
      if (secure && secure.trim()) checkoutPart(host, "secure", secure);
      const guarantee = !purchased && show.guarantee && props.texts?.guarantee;
      const line = guarantee && formatLine(guarantee);
      if (line && line.trim()) checkoutPart(host, "guarantee", line);
      if (req && slot && product && price && payable) {
        const pick = show.plans ? () => once("plan_picked", { plan_type: planType }) : undefined;
        const { currency } = answer;
        const form: CheckoutTotal = { product, timed, price, current, amount: payable };
        totals.set(host, form);
        req.names = pressed => {
          if (pressed) return laterNames(product, true);
          // Prepare both prices so revealing a renewal line keeps the mounted form.
          const names = new Set<LaterPrice>(["regular", ...laterNames(product)]);
          // Trial: retain only renewals requested by laterNames above.
          return [...names];
        };
        const showTotal = (amount?: string, charge?: Charge) => {
          // A payment status can replace the correction prompt during authorization.
          if (totals.get(host) !== form || payment.paid() || (!amount && paymentInFlight(host))) return;
          form.amount = amount ?? (charge ? formatMoney(charge.cents, chargedCurrency(currency, charge)) : payable);
          form.charged = charge;
          product.charge = charge && { ...charge, listId: price.list?.id };
          Object.assign(facts, chargeFacts(charge?.cents ?? price.cents, charge?.regular ?? product.regular_cents),
            { currency: charge?.currency ?? currency.code });
          // Another form can also show this plan as an unselected card.
          refreshPrices();
        };
        if (!checking) refreshPrices(state!);
        mountedSlot = slot;
        mount(slot, runtime, engine, state!, source!, req, receivedAt, index, current, redrawOnReady, facts, pick, showTotal, { timed: !!timed, extra });
      }
    } else if (picker && addons) {
      const texts = { ...props.texts };
      for (const key of ["button", "skip", "load_error"] as const) {
        const text = texts[key];
        if (text && hasExpiredTimer(text)) delete texts[key];
      }
      addon.render(host, { ...props, texts }, state!, picker, addons.products, addons.picked, price ?? undefined,
        runtime, engine, format, current, once, facts, receivedAt, index, {
          renderPlans: (el, settings, plans, label, format, options) => renderPlans(el, settings, plans, label, format, { ...planOptions, ...options }),
          mountPayment: mount, allowNext: () => payment.allowAddon(host), decline: () => guards?.decline(index, host.dataset.lgDynId),
        });
    }
  }

  render();
}
