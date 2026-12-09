import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { LgComponentConfig } from "../../../runtime/state";
import type { DynMoment } from "../../shared/moments";
import type { GuardEngine } from "./guards";
import { EVENT_TIMER_END, timerDefinitions } from "../../l1/client/timers";
import { L4_KEYS, type ButtonAction } from "../../l4/shared/types";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { formattedAmount } from "../../l10/client/money";
import {
  applyExtraList, canRetryOffer, choosePlan, chosenPlan, extraFor, initOfferPage, keyedValues,
  loadOffer, offerUnavailable, paymentInFlight, reportReachedOffer, setPaymentInFlight, subscribe, type OfferState,
} from "./offer";
import type { AddonSettings, OneTapHost, OneTapPack } from "./onetap";
import type { PaymentEngine } from "./pack-payment";
import { pickedProduct, renderPlans, type CheckoutProps } from "./plans";
import { formatMoney, productPrice, type OfferAnswer, type OfferProduct } from "./price";
import { appendElement, checkoutPart, installDiscountColour, installStyle, installSummaryLook, role } from "./style";
import type { SummarySettings } from "./summary";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
let guards: GuardEngine["l9Guards"];
let payment: PaymentEngine["l9Payment"];
let engine: LgDynEngineApi;
let themeLook: string;
const views: Record<number, ((leaving?: boolean) => void)[]> = {};
const entered = new Set<number>();
const seen = new Set<string>();
const arrivals = new WeakMap<OfferAnswer, number>();
let refreshTimerLines: ((rescan?: boolean) => void) | undefined;

type CheckoutTotal = {
  product: OfferProduct; listId?: string; pays: boolean; current: () => boolean;
  amount?: string; requested?: () => string; draw?: (amount?: string) => void;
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

// Timed price lists: redraw a Checkout only when its list starts or stops applying. The timer
// pack announces its timers when it arrives (also after the prices drew), every tick and at the end.
const timedChecks: (() => void)[] = [];
function recheck(event: Event): void {
  timedChecks.forEach(check => check());
  if (!refreshTimerLines) return;
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  if (!ids?.length || ids.some(id => id.startsWith("timer:"))) refreshTimerLines(!ids?.length);
}
window.addEventListener(EVENT_TIMER_END, recheck);
window.addEventListener(EVENT_DYN_VARS, recheck);
runtime.register("l9", {
  boot(api: GuardEngine & PaymentEngine) {
    engine = api;
    refreshTimerLines = watchCheckoutTimerLines(api.config);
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
    payment.leave(index, entered);
    guards?.leave(index);
    refreshTimerLines?.(true);
  },
  ruleValue(id) { return payment?.offerRule(id) ?? guards?.ruleValue(id); },
  back() { return guards?.back(); },
  // Continue advances all visible sections of a same-screen page together.
  beforeNext() {
    if (payment.blocksForward(entered)) return false;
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
  payment.observeOffer(host, index, state);
  const active = () => entered.has(index);
  const current = () => active() && payment.visible(host, section);
  const redrawOnReady = () => { if (active()) render(); };
  (views[index] ||= []).push(payment.watchVisibility(comp, host, render, redrawOnReady));
  let redrawAfterFailure = false;
  let displayedPrice: ReturnType<typeof productPrice> | null | undefined;
  let drawnExtra: string | undefined;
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
      const count = exit && look?.new_price ? look.new_price === "count_down_old_price" : look?.total_changes === "count_new_price";
      countFrom = shownCents;
      countStart = count ? Date.now() : 0;
    }
    shownCents = cents;
    const amount = summary.querySelector("[data-l9-total]")?.querySelector<HTMLElement>("[data-l9-amount]");
    if (amount?.textContent && Date.now() - countStart < 600) payment.count(amount, countFrom, cents, currency, countStart);
  }
  if (props.timed_list) timedChecks.push(() => { if (extraFor(props) !== drawnExtra) render(); });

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

  function render(leaving = false): void {
    const answer = state ? state.answer : null;
    const addons = answer && addon && picker ? addon.choices(answer, props, variantLabel, chosenPlan(picker)) : undefined;
    const plans = answer && (addons?.products ?? answer.products.filter(p => !p.addon && (!props.products || props.products.includes(p.key))));
    const product = addons ? addons.picked : plans && pickedProduct(plans, props, variantLabel, chosenPlan(state!));
    const extra = drawnExtra = extraFor(props);
    const price = product && productPrice(answer!, product, extra);
    // The plan's type as the payment step names it ("4_week"); every answer is fetched fresh from L8.
    const planType = product && product.plan_type;
    if (oldNew) {
      const name = product && (keyedValues(props.items)[product.key]?.name ?? product.name);
      exitShown = answer && product ? { answer, product, extra, name: format(name!) } : undefined;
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
    if (paymentInFlight(host)) {
      redrawAfterFailure = displayedPrice?.cents !== price?.cents || displayedPrice?.list?.id !== price?.list?.id;
      return;
    }
    if (guards?.observe(host, index, current, !!addon, { answer, product }, state && chosenPlan(state), extra, render)) return;
    displayedPrice = price;
    if (totals.delete(host) && state && state.views.size > 1) refreshSeparateSummaries(state);
    const mount = guards?.mount ?? payment.mount;
    // Keep the server's reserved space during the initial request.
    if (answer === undefined) {
      if (data.l9State && data.l9State !== "loading") host.textContent = "";
      data.l9State = "loading";
      return;
    }
    data.l9State = answer ? "ready" : "error";
    if (!answer) {
      host.textContent = format(offerUnavailable(state) ? props.texts?.no_offer ?? "This offer isn't available right now."
        : props.texts?.load_error ?? "Prices could not load. Please try again.");
      if (source && canRetryOffer(state)) {
        const retry = appendElement(host, "button");
        retry.type = "button";
        retry.textContent = format(props.texts?.retry ?? "Retry");
        retry.onclick = () => { void loadOffer(source, true); };
      }
      return;
    }
    host.textContent = "";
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
      if (show.plans) renderPlans(host, props, { ...state!, onPick: () => render(true) }, variantLabel, format);
      let total: CheckoutTotal | undefined;
      if (product && price && (show.summary || show.payment)) {
        total = { product, listId: price.list?.id, pays: show.payment, current };
        totals.set(host, total);
      }
      if (total && product && price && show.summary) {
        const summary = checkoutPart(host, "summary");
        let last: string | undefined;
        total.draw = payable => {
          if (summary.firstChild && last === payable) return;
          last = payable;
          summary.textContent = "";
          for (const [part, line] of payment.summary(answer, product, price, props, payable)) {
            checkoutPart(summary, part, format(line));
          }
          countTotal(summary, price.cents, answer.currency);
        };
      }
      const slot = show.payment && checkoutPart(host, "pay");
      const secure = slot && secureLine && format(secureLine);
      if (secure && secure.trim()) checkoutPart(host, "secure", secure);
      const line = show.guarantee && format((props.texts && props.texts.guarantee) || "");
      if (line && line.trim()) checkoutPart(host, "guarantee", line);
      if (slot && current() && total && product && price) {
        const req = payment.request(answer, product, price, engine.config);
        const pick = show.plans ? () => once("plan_picked", { plan_type: planType }) : undefined;
        // For a timed price, Pay displays the charge currency even when the plan cards use a converted currency.
        total.requested = () => formattedAmount(req.amountCents, req.currency, answer.offer.provider);
        const quoted = props.timed_list?.timer ? total.requested() : undefined;
        const showTotal = (payable = quoted) => {
          total.amount = payable;
          total.draw?.(payable);
          if (state!.views.size > 1) refreshSeparateSummaries(state!);
        };
        showTotal();
        mount(slot, runtime, engine, state!, source!, req, receivedAt, index, current, redrawOnReady, facts, pick, showTotal);
      } else if (total?.draw) {
        total.draw();
        if (state!.views.size > 1) refreshSeparateSummaries(state!);
      }
    } else if (picker && addons) {
      addon.render(host, props, state!, picker, addons.products, addons.picked, price ?? undefined,
        runtime, engine, format, current, once, facts, receivedAt, index, { renderPlans, mountPayment: mount, allowNext: () => payment.allowAddon(host) });
    }
  }

  render();
}
