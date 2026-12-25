import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { LgComponentConfig } from "../../../runtime/state";
import type { DynMoment } from "../../shared/moments";
import type { GuardEngine } from "./guards";
import type { ChargedPrices } from "./pay";
import { EVENT_TIMER_END, timerDefinitions } from "../../l1/client/timers";
import { L4_KEYS, type ButtonAction } from "../../l4/shared/types";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { SPAN_TOKEN_RE, type VarSpan } from "../../shared/variables";
import { formattedAmount } from "../../l10/client/money";
import {
  applyExtraList, canRetryOffer, choosePlan, chosenPlan, extraFor, initOfferPage, keyedValues,
  loadOffer, offerUnavailable, paymentInFlight, reportReachedOffer, setPaymentInFlight, subscribe, type OfferState,
} from "./offer";
import type { AddonSettings, OneTapHost, OneTapPack } from "./onetap";
import type { PaymentEngine } from "./pack-payment";
import { countsPriceChange, createPlanPriceCounter, pickedProduct, renderPlans, shownPlans, type CheckoutProps } from "./plans";
import { formatMoney, chargedPrice, freeTrialDays, productPrice, type OfferAnswer, type OfferProduct } from "./price";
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
const views: Record<number, ((leaving?: boolean) => void)[]> = {};
const entered = new Set<number>();
const seen = new Set<string>();
const arrivals = new WeakMap<OfferAnswer, number>();
let refreshTimerLines: ((rescan?: boolean) => void) | undefined;
const timerPhases = new Map<string, boolean | undefined>();
const timerUsers = new Map<string, (() => boolean)[]>();
let timerRevision = 0;
let checkoutAdvance: { index: number; host: HTMLElement; pick: () => void } | undefined;
const checkoutDialog = '[role="dialog"]';
const unavailableControl = "[hidden],[inert]";

type CheckoutTotal = {
  product: OfferProduct; listId?: string; pays: boolean; current: () => boolean;
  charged?: ChargedPrices; amount?: string; requested?: () => string; draw?: (amount?: string) => void;
};
const totals = new WeakMap<HTMLElement, CheckoutTotal>();

// An operator can place Summary and Payment in separate parts of the same page.
function refreshSeparateSummaries(state: OfferState): void {
  const visible: CheckoutTotal[] = [];
  for (const host of state.views.keys()) {
    const view = totals.get(host);
    if (view?.current()) visible.push(view);
  }
  for (const summary of visible) {
    if (summary.pays || !summary.draw) continue;
    const candidates = visible.filter(view => view.pays && view.product === summary.product);
    // A submitted form can still hold the timed price when its sibling has already seen zero.
    const forms = candidates.length === 1 ? candidates : candidates.filter(form => form.listId === summary.listId);
    const amounts = forms.map(form => form.amount ?? (form.listId !== summary.listId ? form.requested?.() : undefined));
    summary.draw(amounts.every(value => value === amounts[0]) ? amounts[0] : undefined);
  }
}

// A payment form can charge another price than its offer (a fallback). Every part that shows this plan follows it.
function chargeOf(state: OfferState | undefined, product: OfferProduct | undefined): ChargedPrices | undefined {
  for (const host of state?.views.keys() ?? []) {
    const view = totals.get(host);
    if (view?.charged !== undefined && view.product === product && view.current()) return view.charged;
  }
}

function atCharge(answer: OfferAnswer, product: OfferProduct, { regular, renewal }: ChargedPrices): OfferAnswer {
  return { ...answer, products: answer.products.map(row =>
    row === product && regular !== undefined ? { ...row, regular_cents: regular } :
    row !== product && row.key === product.renews_into && renewal !== undefined ? { ...row, regular_cents: renewal } : row) };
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
type ExitShown = { answer: OfferAnswer; product: OfferProduct; extra?: string; name: string };
const exitSources: { index: number; read: () => ExitShown | undefined }[] = [];
let exitPopup: { index: number; el: HTMLElement } | undefined;
type ExitSection = { display_mode?: string; components: LgComponentConfig[] };
function clearExitLine(): void {
  const old = exitPopup?.el.querySelector("[data-l9-exit-price]");
  old?.parentNode?.removeChild(old);
}
function drawExitLine(): void {
  clearExitLine();
  if (!exitPopup) return;
  const section = engine.config.sections[exitPopup.index] as ExitSection;
  const action = (part?: LgComponentConfig) => (part as { dyn?: { [L4_KEYS.action]?: ButtonAction } } | undefined)?.dyn?.[L4_KEYS.action];
  const claim = section.components.find(part => part.type === "ContinueButton" && action(part)?.do === "price_list");
  const list = action(claim)?.list;
  const shown = exitSources.find(source => source.index === engine.current())?.read();
  const button = claim && exitPopup.el.querySelector(`[data-question-id="${CSS.escape(claim.question_id)}"]`);
  if (!list || !shown || !button?.parentNode) return;
  const { answer, product } = shown;
  const next = productPrice(answer, product, list);
  if (next.list?.key !== list) return;
  const line = document.createElement("div");
  line.setAttribute("data-l9-exit-price", "");
  line.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:var(--lg-space-xs);" +
    "margin-block:var(--lg-space-sm);overflow-wrap:anywhere";
  appendElement(line, "span").textContent = shown.name;
  appendElement(line, "b").textContent = formatMoney(next.cents, answer.currency);
  const crossed = appendElement(line, "s");
  crossed.textContent = formatMoney(productPrice(answer, product, shown.extra).cents, answer.currency);
  crossed.style.color = role("text_muted");
  button.parentNode.insertBefore(line, button);
}

function update(index: number, leaving?: boolean): void {
  for (const draw of views[index] || []) draw(leaving);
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
    if (timerUsers.get(ref)?.some(current => current())) changed = true;
  }
  if (changed) {
    ++timerRevision;
    entered.forEach(index => update(index));
  }
  refreshTimerLines?.(!ids?.length);
}
window.addEventListener(EVENT_TIMER_END, recheck);
window.addEventListener(EVENT_DYN_VARS, recheck);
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
    initOfferPage(api.config.quote_id);
    guards = api.l9Guards;
    payment = api.l9Payment;
    payment.bindOffers({ loadOffer, setPaymentInFlight });
    guards?.boot({ ...api, next: payment.nextAfterReturn }, { state: payment.state, apply: applyExtraList, price: productPrice, once: emitOnce,
      mount: payment.mount, record: payment.record, props: payment.props,
      pageEnd: index => entered.has(index) ? Math.max(index, ...entered) : undefined });
    themeLook ||= installStyle();
  },
  screenEnter(index, section, el) {
    entered.add(index);
    guards?.enter(index);
    update(index);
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

function mountCheckout(comp: LgComponentConfig, host: HTMLElement, addon?: OneTapPack): void {
  const props = comp.props as CheckoutProps & SummarySettings & AddonSettings & {
    texts?: { retry?: string; no_offer?: string }; pay_look?: { secure_line?: string };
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
  function hasExpiredTimer(raw: string): boolean {
    let expired = false;
    readTimerRefs(raw, ref => { if (timerPhase(ref)) expired = true; });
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
  payment.observeOffer(host, index, state);
  const active = () => entered.has(index);
  const current = () => active() && payment.visible(host, section);
  const timers = new Set<string>();
  if (props.timed_list?.timer) timers.add("timer:" + props.timed_list.timer);
  // A saved span can outlive the text that included it. Track picked timers only
  // when a Checkout setting still contains the matching token.
  if (spans) readTimerRefs(JSON.stringify(props), ref => { timers.add(ref); });
  for (const ref of timers) {
    const users = timerUsers.get(ref) ?? [];
    users.push(current);
    timerUsers.set(ref, users);
  }
  const redrawOnReady = () => { if (active()) render(); };
  (views[index] ||= []).push(payment.watchVisibility(comp, host, render, redrawOnReady));
  let redrawAfterFailure = false;
  let displayedPrice: ReturnType<typeof productPrice> | null | undefined;
  let drawnTimerRevision = timerRevision;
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
        if (total?.pays && total.product.key === selected && total.current()) return slot;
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

  let repriced = false;
  function render(leaving = false): void {
    const recharged = repriced;
    repriced = false;
    const answer = state ? state.answer : null;
    const addons = answer && addon && picker ? addon.choices(answer, props, variantLabel, chosenPlan(picker)) : undefined;
    const plans = answer && (addons?.products ?? shownPlans(answer.products, props));
    const product = addons ? addons.picked : plans && pickedProduct(plans, props, variantLabel, chosenPlan(state!));
    const extra = extraFor(props);
    const price = product && productPrice(answer!, product, extra);
    // The plan's type as the payment step names it ("4_week"); every answer is fetched fresh from L8.
    const planType = product && product.plan_type;
    if (oldNew) {
      const name = product ? keyedValues(props.items)[product.key]?.name : undefined;
      exitShown = answer && product ? {
        answer, product, extra, name: formatLabel(name, product.name, "Plan"),
      } : undefined;
      if (exitPopup) drawExitLine();
    }
    const facts = answer ? {
      offer_id: answer.offer.id, arm: answer.arm, provider: answer.offer.provider, currency: answer.currency.code,
      ...(product && price && {
        plan_id: product.id, plan_key: product.key, plan_name: product.name, price: price.cents / 100,
        price_cents: price.cents, regular_price: product.regular_cents / 100, discount_pct: price.savingPct,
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
    refreshGate();
    payment.publishAvailability(entered);
    const timerChanged = drawnTimerRevision !== timerRevision;
    drawnTimerRevision = timerRevision;
    const priceChanged = displayedPrice?.cents !== price?.cents || displayedPrice?.list?.id !== price?.list?.id;
    const submitted = paymentInFlight(host);
    let retainedSlot: HTMLElement | undefined;
    if (submitted) {
      redrawAfterFailure = priceChanged;
      if (!timerChanged && !recharged || !answer) return;
      if (picker) {
        refreshSubmittedAddon(picker);
        return;
      }
      if (!mountedSlot) return;
      // Retain the submitted form and the total object its provider updates.
      retainedSlot = mountedSlot;
    } else {
      if (guards?.observe(host, index, current, !!addon, { answer, product }, state && chosenPlan(state), extra, render)) return;
      // A timer can change copy on this screen without changing this form's request.
      if ((timerChanged || recharged) && !priceChanged && mountedSlot?.firstChild && product &&
          totals.get(host)?.product === product && current()) retainedSlot = mountedSlot;
      displayedPrice = price;
      if (!retainedSlot && totals.delete(host) && state && state.views.size > 1) refreshSeparateSummaries(state);
    }
    const mount = guards?.mount ?? payment.mount;
    // Keep the server's reserved space during the initial request.
    if (answer === undefined) {
      if (data.l9State && data.l9State !== "loading") host.textContent = "";
      data.l9State = "loading";
      return;
    }
    data.l9State = answer ? "ready" : "error";
    if (!answer) {
      host.textContent = offerUnavailable(state)
        ? formatLabel(props.texts?.no_offer, "This offer isn't available right now.")
        : formatLabel(props.texts?.load_error, "Prices could not load. Please try again.");
      if (source && canRetryOffer(state)) {
        const retry = appendElement(host, "button");
        retry.type = "button";
        retry.textContent = formatLabel(props.texts?.retry, "Retry");
        retry.onclick = () => { void loadOffer(source, true); };
      }
      return;
    }
    if (retainedSlot) {
      for (const child of Array.from(host.childNodes)) if (child !== retainedSlot) host.removeChild(child);
    } else {
      mountedSlot = undefined;
      host.textContent = "";
    }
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
      const trial = !!product && freeTrialDays(answer, product) > 0;
      const terms = chargeOf(state, product);
      const drawn = terms && product ? atCharge(answer, product, terms) : answer;
      const drawnProduct = product && (drawn.products.find(row => row.key === product.key) ?? product);
      // The same amount keeps the name of its price list.
      const listed = drawnProduct && productPrice(drawn, drawnProduct, extra);
      const charged = trial || !terms || terms.cents === listed?.cents ? undefined : terms.cents;
      const shownPrice = drawnProduct && charged !== undefined ? chargedPrice(drawnProduct, charged) : listed;
      if (show.plans) {
        const picker = tapOpensCheckout ? { ...state!, answer: drawn } : { ...state!, answer: drawn, onPick: () => render(true) };
        renderPlans(host, props, picker, variantLabel, format, { ...planOptions, charged, activate: tapOpensCheckout ? openCheckout : undefined });
      }
      let total = retainedSlot ? totals.get(host) : undefined;
      if (!total && product && price && (show.summary || show.payment)) {
        total = { product, listId: price.list?.id, pays: show.payment, current };
        totals.set(host, total);
      }
      if (total && product && shownPrice && show.summary) {
        const summary = checkoutPart(host, "summary");
        let last: string | undefined;
        total.draw = (payable = trial ? formatMoney(0, answer.currency) : undefined) => {
          if (summary.firstChild && last === payable) return;
          last = payable;
          summary.textContent = "";
          for (const [part, line] of payment.summary(drawn, drawnProduct!, shownPrice, props, payable)) {
            const text = formatLine(line);
            if (text !== undefined) checkoutPart(summary, part, text);
            else if (typeof part !== "string" && part.kind === "total") {
              // A timer can appear in the authored Total text. Keep the amount visible.
              const amount = part.amount || payable || formatMoney(shownPrice.cents, answer.currency);
              checkoutPart(summary, { ...part, amount }, "Total today:");
            }
          }
          if (!submitted) countTotal(summary, trial ? 0 : shownPrice.cents, answer.currency);
        };
      }
      if (retainedSlot) {
        for (const child of Array.from(host.childNodes)) if (child !== retainedSlot) host.insertBefore(child, retainedSlot);
      }
      const slot = retainedSlot ?? (show.payment && checkoutPart(host, "pay"));
      const secure = slot && secureLine && formatLine(secureLine);
      if (secure && secure.trim()) checkoutPart(host, "secure", secure);
      const guarantee = show.guarantee && props.texts?.guarantee;
      const line = guarantee && formatLine(guarantee);
      if (line && line.trim()) checkoutPart(host, "guarantee", line);
      if (!retainedSlot && slot && current() && total && product && price) {
        const req = payment.request(answer, product, trial ? { ...price, cents: 0 } : price, engine.config);
        // A converted price is display only. Pay repeats the card's price and names the real charge beside it.
        if (answer.currency.display !== answer.currency.code) req.shownAmount = formatMoney(trial ? 0 : price.cents, answer.currency);
        const pick = show.plans ? () => once("plan_picked", { plan_type: planType }) : undefined;
        // A timed price is quoted in the charge currency unless the plan cards use a converted currency.
        total.requested = () => formattedAmount(req.amountCents, req.currency, answer.offer.provider);
        const quoted = props.timed_list?.timer && !req.shownAmount ? total.requested() : undefined;
        const showTotal = (payable = quoted, terms?: ChargedPrices) => {
          total.amount = payable;
          if (JSON.stringify(total.charged) !== JSON.stringify(terms)) {
            total.charged = terms;
            repriced = true;
            render();
            // Parts with a form of their own keep it; the others draw the plan at its charge.
            for (const [view, draw] of state!.views) if (view !== host && !totals.get(view)?.pays) draw();
          }
          total.draw?.(payable);
          if (state!.views.size > 1) refreshSeparateSummaries(state!);
        };
        showTotal();
        mountedSlot = slot;
        mount(slot, runtime, engine, state!, source!, req, receivedAt, index, current, redrawOnReady, facts, pick, showTotal);
      } else if (total?.draw) {
        total.draw(total.amount ?? (submitted ? total.requested?.() : undefined));
        if (state!.views.size > 1) refreshSeparateSummaries(state!);
      }
    } else if (picker && addons) {
      const texts = { ...props.texts };
      for (const key of ["button", "skip", "load_error"] as const) {
        const text = texts[key];
        if (text && hasExpiredTimer(text)) delete texts[key];
      }
      addon.render(host, { ...props, texts }, state!, picker, addons.products, addons.picked, price ?? undefined,
        runtime, engine, format, current, once, facts, receivedAt, index, {
          renderPlans: (el, settings, plans, label, format) => renderPlans(el, settings, plans, label, format, planOptions),
          mountPayment: mount, allowNext: () => payment.allowAddon(host), decline: () => guards?.decline(index, host.dataset.lgDynId),
        });
    }
  }

  render();
}
