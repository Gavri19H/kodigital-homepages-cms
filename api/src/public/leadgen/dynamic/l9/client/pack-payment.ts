import type { LgDynEngineApi, LgDynRuntime, LgDynSectionHost } from "../../client/hooks";
import { showCompletionState } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";
import type { Returned } from "./guards";
import { offerUnavailable, type OfferState } from "./offer";
import { bindPaymentOffers, buildPaymentRequest, buildPurchaseProps, mountPayment, nextAfterPayment, paymentState, recordPurchase, returnedDestination, type PaymentSuccess } from "./pay";
import { appendElement } from "./style";
import { formatMoney, type OfferCurrency } from "./price";
import { buildSummaryLines } from "./summary";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [DYN_READY_GLOBAL]?: Record<string, unknown> };
const GATE = "data-l9-gate";
const OFFER_STATUS = "ready:offer_status";
const OFFER_AVAILABLE = "dyn:l9:offer_available";
const addonSelector = '[data-l9-mode="one_tap"]';

let pendingVisibility = new Set<HTMLElement>();
function watchVisibility(comp: LgComponentConfig, host: LgDynSectionHost, render: (leaving?: boolean) => void,
  refresh: (changed: Set<HTMLElement>) => void) {
  if (!comp.conditional) return render;
  const id = comp.question_id || host.dataset.lgDynId;
  if (id) {
    comp.question_id = id;
    host.setAttribute("data-lg-node", id);
  }
  // Wait for the frame to apply hidden to every part before checking the page once.
  function afterVisibility(): void {
    if (!pendingVisibility.size) void Promise.resolve().then(() => {
      const changed = pendingVisibility;
      pendingVisibility = new Set();
      refresh(changed);
    });
    pendingVisibility.add(host);
  }
  host.lgShow = afterVisibility;
  return (leaving?: boolean) => leaving ? render(true) : afterVisibility();
}

// "Count to the new price": a drawn amount runs from the old to the new value and ends on its exact text.
// It ships here with the summary to keep the base Checkout pack within its budget.
function countAmount(node: HTMLElement, from: number, to: number, currency: OfferCurrency, start: number,
  draw?: (cents: number) => void): void {
  const progress = () => (Date.now() - start) / 600;
  const initial = progress();
  if (initial >= 1 || (typeof matchMedia == "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
  const end = node.textContent;
  function frame(t: number, done = false): void {
    const cents = done ? to : Math.round(from + (to - from) * t * (2 - t));
    if (draw) draw(cents);
    else node.textContent = done ? end : formatMoney(cents, currency);
  }
  const timer = setInterval(() => {
    const t = progress();
    const done = t >= 1 || !node.isConnected;
    frame(t, done);
    if (done) clearInterval(timer);
  }, 32);
  frame(initial);
}

const SUCCESS = "Payment successful!";

function paid(): boolean {
  return !!paymentState.purchase || window[DYN_READY_GLOBAL]?.["ready:has_purchased"] === true;
}

function watchCompletion(engine: LgDynEngineApi & { onRecheck?(cb: () => void): void }, paidPage: () => boolean): void {
  if (typeof MutationObserver === "undefined") return;
  const root = document.querySelector<HTMLElement>("#lg-funnel-root");
  const message = root?.querySelector<HTMLElement>("[data-lg-no-match]");
  const title = message?.firstElementChild;
  const subtitle = title?.nextElementSibling as HTMLElement | null;
  if (!root || !title || !subtitle || document.querySelector('[data-lg-preview="1"]')) return;
  const { quote_id, funnel_variant_id, content_version } = engine.config;
  const mark = JSON.stringify([quote_id, funnel_variant_id, content_version]);
  const thankBuyer = () => {
    title.textContent = SUCCESS;
    subtitle.hidden = true;
    message.setAttribute("data-l9-paid-end", "");
    try {
      if (history.state?.lgPaidEnd !== mark) history.replaceState({ ...history.state, lgPaidEnd: mark }, "");
      paymentState.paidEnd = history.state;
    } catch { /* Restricted history. */ }
  };

  // The completion render leaves the sections before setting unfilled.
  let pending = false;
  new MutationObserver(records => {
    for (const [i, change] of records.entries()) {
      const status = i + 1 < records.length ? records[i + 1]!.oldValue : root.dataset.lgAuction;
      if (pending && change.oldValue === "pending" && status === "unfilled") thankBuyer();
      pending = status === "pending" && paid() && paidPage();
    }
  }).observe(root, { attributes: true, attributeFilter: ["data-lg-auction"], attributeOldValue: true });

  if (paid() && typeof history !== "undefined" && history.state?.lgPaidEnd === mark &&
      (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload") {
    const restore = () => {
      thankBuyer();
      showCompletionState(root, "unfilled");
    };
    void Promise.resolve().then(restore);
    engine.onRecheck?.(restore);
  }
}

function paymentServices(engine: LgDynEngineApi) {
  const resolvedAddons = new WeakSet<HTMLElement>();
  type OfferView = { host: HTMLElement; index: number; pays: boolean; source?: OfferState };
  const offers: OfferView[] = [];
  let lastOffer: OfferView | undefined;
  let status: "available" | "none" | undefined;
  let returned: { receipt: Returned; planKey: string } | undefined;
  let destination: string | undefined;

  function visible(host: Element, section: HTMLElement | null): boolean {
    // screenEnter runs immediately before the engine unhides the section.
    const hidden = host.closest("[hidden]");
    return !hidden || hidden === section;
  }

  let success: HTMLElement | undefined;
  function showSuccess(entered: Set<number>): void {
    const first = offers.find(({ host, index }) => host.dataset.l9Mode === "buy" &&
      entered.has(index) && visible(host, engine.sectionEl(index)));
    if (!first) return;
    if (!success) {
      success = document.createElement("div");
      success.textContent = SUCCESS;
    }
    if (success.parentNode !== first.host) {
      if (first.host.insertBefore) first.host.insertBefore(success, first.host.firstChild);
      else first.host.appendChild(success);
    }
  }

  function publishAvailability(entered: Set<number>): void {
    const page = offers.filter(({ host, index }) => entered.has(index) && visible(host, engine.sectionEl(index)));
    // Share one value across the page. A late response on a sibling must not
    // overwrite the anchor's offer. Later screens retain the last decision.
    lastOffer = page.find(view => view.index === engine.current()) ?? page[0] ?? lastOffer ?? offers[0];
    const source = lastOffer?.source;
    status = source?.answer ? "available" : offerUnavailable(source) ? "none" : undefined;
    const ready = window[DYN_READY_GLOBAL] ??= {};
    if (ready[OFFER_STATUS] === status) return;
    if (status) ready[OFFER_STATUS] = status;
    else delete ready[OFFER_STATUS];
    window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [OFFER_STATUS] } }));
  }

  function allowAddon(host: HTMLElement): void {
    resolvedAddons.add(host);
    host.removeAttribute(GATE);
  }
  return {
    // The order summary ships here to keep the base Checkout pack within its budget.
    bindOffers: bindPaymentOffers, state: paymentState, request: buildPaymentRequest, summary: buildSummaryLines,
    props: buildPurchaseProps, mount: mountPayment, allowAddon, publishAvailability, visible, watchVisibility, count: countAmount,
    record(receipt: PaymentSuccess, planKey: string, quote: string) {
      // This entry point is used only after the return guard matches the receipt.
      const status = recordPurchase(receipt, planKey, quote);
      if (status) {
        const result = receipt as Returned;
        returned = result.mode === "buy" ? { receipt: result, planKey } : undefined;
        destination = undefined;
      }
      return status;
    },
    paid, showSuccess,
    watchCompletion(entered: Set<number>) {
      // The other forms on this page were opened before the payment and could charge again.
      // Take them out once the paying form has asked for the next step, for which it must still stand.
      // A screen entered later is drawn as paid.
      paymentState.subscribers.add(() => {
        if (paymentState.purchase && paymentState.lastError === undefined) void Promise.resolve().then(() => {
          for (const { host, index } of offers) if (host.dataset.l9Mode === "buy" && entered.has(index)) host.textContent = "";
          showSuccess(entered);
        });
      });
      watchCompletion(engine, () => offers.some(({ host, index, pays }) =>
        pays && entered.has(index) && !host.closest("[hidden]")));
    },
    observeOffer(host: HTMLElement, index: number, pays: boolean, source?: OfferState) { offers.push({ host, index, pays, source }); },
    offerRule(id: string) {
      if (id === OFFER_AVAILABLE && status) return status === "available" ? "yes" : "no";
    },
    gate(host: HTMLElement, showsPayment: boolean, unavailable: boolean) {
      const resolved = host.dataset.l9Mode === "one_tap" ? resolvedAddons.has(host)
        : !showsPayment || paid();
      if (resolved || unavailable) host.removeAttribute(GATE);
      else host.setAttribute(GATE, "");
    },
    blocksForward(entered: Set<number>): boolean {
      for (const index of entered) {
        const section = engine.sectionEl(index);
        for (const host of Array.from(section?.querySelectorAll("[" + GATE + "]") ?? [])) {
          if (visible(host, section)) return true;
        }
      }
      return false;
    },
    leave(index: number, entered: Set<number>) {
      engine.sectionEl(index)?.querySelectorAll<HTMLElement>(addonSelector).forEach(host => resolvedAddons.delete(host));
      publishAvailability(entered);
      if (success) showSuccess(entered);
    },
    nextAfterReturn() {
      // Only the guard's verified redirect receipt reaches this entry point.
      engine.sectionEl(engine.current())?.querySelectorAll<HTMLElement>(addonSelector).forEach(allowAddon);
      if (returned) {
        destination = returnedDestination(engine, returned.receipt, returned.planKey);
        returned = undefined; // The guard can retry this same advance after plan hydration.
      }
      nextAfterPayment(engine, destination);
    },
  };
}

export type PaymentEngine = LgDynEngineApi & { l9Payment: ReturnType<typeof paymentServices> };

window.__LG_DYN__.register("l9-payment", {
  boot(api: PaymentEngine) {
    api.l9Payment = paymentServices(api);
    // The frame re-applies hidden after our hooks. Its visible Continue may
    // belong to a sibling of the Checkout on the same page.
    appendElement(document.head, "style").textContent =
      // Keep the button as the tap target while its price labels are redrawn.
      "[data-l9-mode=buy] button[data-l9-plan] *{pointer-events:none}" +
      "#lg-funnel-root:has([data-l9-gate]:not([hidden],[hidden] *)) [data-lg-continue]{display:none!important}" +
      // Back from the paid end: the Checkout says it on its own screen.
      "#lg-funnel-root:has([data-lg-section]:not([hidden])) [data-l9-paid-end]{display:none!important}";
  },
});
