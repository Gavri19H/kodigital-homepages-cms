import { emailAnswer } from "../../client/email-answer";
import { applyComponentVisibility } from "../../../runtime/render";
import type { LgDynRuntime, LgDynSection } from "../../client/hooks";
import { matchShowWhen } from "../../l1/cond";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";
import type { ProgressFlow } from "../../l12/client/progress";
import { readEnv, readItem, safeStorage, writeEnv, writeItem } from "../../l12/client/store";
import { storedPurchase, type GuardEngine, type Purchase } from "./guards";
import type { CheckoutProps } from "./plans";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [DYN_READY_GLOBAL]?: Record<string, unknown> };
type Remembered = Pick<GuardEngine["config"], "section_order_hash" | "content_version"> & { purchase: Purchase };
const PLAN_FIELDS = [
  "chosen_plan", "plan_id", "plan_key", "price", "regular_price", "plan_days", "discount_pct", "currency",
  "payment_provider", "offer_arm", "link_code", "link_code_kind", "checkout_coupon_id",
];

let afterPersist: (() => void) | undefined;
let memory: NonNullable<GuardEngine["l9PurchaseMemory"]> | undefined;
let quote: string;
// "Came back from payment without paying": a buy Checkout mounted its payment form
// (L9 guards keep that record until a purchase) and the visitor is on an earlier
// screen or reopened the page. Page memory only.
let backFromPayment = false;
function paymentRecord(): { quote?: string; sectionIndex?: number; mode?: string } | undefined {
  try { return JSON.parse(sessionStorage.getItem("lg_dyn_l9_pending") ?? "null") ?? undefined; } catch { /* No record. */ }
}
function cameBack(index?: number): void {
  const pending = paymentRecord();
  if (pending?.quote === quote && pending.mode !== "one_tap" && (index === undefined || index < pending.sectionIndex!)) backFromPayment = true;
  publishFacts();
}
// Event-plan values: ready:back_from_payment (live paywall_view back_from_payment, a boolean) and
// ready:addon_bought (an add-on was bought on this visit; kept for the tab).
const addonKey = () => "lg_dyn_l9_addon:" + quote;
function publishFacts(): void {
  const ready = window[DYN_READY_GLOBAL] ??= {};
  ready["ready:back_from_payment"] = backFromPayment && !memory?.completed;
  let stored = false;
  try { stored = sessionStorage.getItem(addonKey()) === "1"; } catch { /* Page memory only. */ }
  ready["ready:addon_bought"] = stored || ready["ready:addon_bought"] === true;
}
window.addEventListener?.("addon_accepted", () => {
  try { sessionStorage.setItem(addonKey(), "1"); } catch { /* Page memory below. */ }
  (window[DYN_READY_GLOBAL] ??= {})["ready:addon_bought"] = true;
});
// "Exit discount claimed": L9 keeps an applied extra price list (exit pop-up) for the tab.
// "Coupon applied": the offer applied a code from the link (L9 publishes it as ready:link_code).
const PAGE_FIELDS = new Map<string, () => unknown>([
  ["dyn:l9:exit_claimed", () => { try { return sessionStorage.getItem("lg_dyn_l9_list:" + quote); } catch { /* No storage. */ } }],
  ["dyn:l9:coupon_applied", () => window[DYN_READY_GLOBAL]?.["ready:link_code"]],
]);
let guardEngine: GuardEngine | undefined;
let shown = "";
const pageValues = () => Array.from(PAGE_FIELDS.values(), read => read() ? 1 : 0).join();
// The engine checks Show-when when it paints a page. These values can change on
// the page (the offer arrives, a pop-up applies a list): re-check the parts that use them.
window.addEventListener?.(EVENT_DYN_VARS, () => {
  const engine = guardEngine;
  if (!engine || shown === (shown = pageValues())) return;
  const runtime = window.__LG_DYN__;
  engine.config.sections.forEach((section: LgDynSection, index) => {
    const host = engine.sectionEl(index);
    if (!host || host.hidden) return;
    const parts = section.lgGrids ? [...section.components, ...section.lgGrids]
      : section.components.flatMap(part => [part, ...(part.children ?? [])]);
    applyComponentVisibility(host, parts.filter(part => /dyn:l9:(exit_claimed|coupon_applied)/.test(JSON.stringify(part.conditional ?? 0)))
      .map(({ question_id, conditional }) => ({ question_id, visible: matchShowWhen(conditional, field => field.startsWith("dyn:")
        ? runtime.c("ruleValue", field) : field.startsWith("answer:") ? runtime.vars(field) : engine.answers()[field]) })));
  });
});
window.__LG_DYN__.register("l9-memory", {
  boot(engine: GuardEngine) {
    const config = engine.config as typeof engine.config & { dyn?: { quote?: { flow?: ProgressFlow } } };
    const local = safeStorage("localStorage");
    quote = config.quote_id;
    guardEngine = engine;
    shown = pageValues();
    cameBack();
    const paidKey = "lg_dyn_l9_paid:" + config.quote_id;
    // Scope the existing marker without putting an email address into local storage.
    function buyer() {
      const email = emailAnswer(engine)?.toLowerCase();
      if (!email) return "1";
      let id = 0;
      for (const ch of email) id = Math.imul(id, 31) + ch.charCodeAt(0) | 0;
      return "e" + id;
    }
    const markers = () => (readItem(local, paidKey) || "").split(",").filter(Boolean);
    const hasPaid = () => {
      const ids = markers();
      return ids.includes("1") || ids.includes(buyer());
    };
    const navigation = typeof performance === "undefined" ? undefined : performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    const resume = !navigation || navigation.type !== "navigate";
    memory = {
      completed: hasPaid(),
      restoreReceipt: !navigation || !local || hasPaid() || !!(resume && markers().length && !emailAnswer(engine)),
      markPaid() {
        memory!.completed = true;
        const ids = markers();
        if (!ids.includes("1") && !ids.includes(buyer())) writeItem(local, paidKey, [...ids, buyer()].join(","));
        publishFacts();
      },
      hadPrimaryBeforeAddon(saved) {
        // An add-on overwrites the current receipt but preserves the first purchase's section and IDs.
        const { mode, sectionIndex, transactionIds, transactionId } = saved;
        if (mode !== "one_tap" || typeof sectionIndex !== "number" || !Number.isInteger(sectionIndex) ||
            !Array.isArray(transactionIds) || !transactionIds.includes(transactionId) ||
            !transactionIds.some(id => typeof id === "string" && !!id && id !== transactionId)) return false;
        const checkouts = config.sections[sectionIndex]?.components.filter(component => component.type === "Checkout")
          .map(component => component.props as Partial<CheckoutProps>);
        return !!checkouts?.some(props => props.show?.payment && props.mode !== "one_tap") &&
          !checkouts.some(props => props.mode === "one_tap");
      },
      selection(facts) {
        const saved: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(facts ?? {})) {
          if ((PLAN_FIELDS.includes(key) || key.startsWith("price_in_")) && (typeof value === "string" || typeof value === "number")) saved[key] = value;
        }
        return saved;
      },
      recovered({ quote, sectionIndex, offerId, planId, mode, checkoutSource, away }) {
        // L10 can finish before the new tab has loaded the offer or mounted L9's checkout.
        if (quote !== config.quote_id || mode !== "buy" || typeof sectionIndex !== "number" || !Number.isSafeInteger(sectionIndex)) return;
        let legacyAuction = false;
        const matches = config.sections[sectionIndex]?.components.some(component => {
          const props = component.props as Partial<CheckoutProps>;
          const source = props.source;
          if (component.type !== "Checkout" || props.mode === "one_tap" || !props.show?.payment || !source) return false;
          if ("auction" in source) {
            if (checkoutSource === undefined) legacyAuction = true;
            return source.auction === checkoutSource;
          }
          // A new browser can be shown a version that sells another offer. The server named this purchase.
          return (away || source.offer === offerId) && (checkoutSource === undefined || checkoutSource === source.offer);
        });
        if (matches) return { quote, sectionIndex, offerId, planId, mode };
        // Old attempts predate the source ID. Finalize verifies the primary belongs to the quote,
        // but it cannot attribute that payment to an auction that may since have changed.
        if (legacyAuction || away) return "paid";
      },
    };
    engine.l9PurchaseMemory = memory;
    publishFacts();
    // Another tab bought this quote. The guards say when this tab can take that over.
    const boughtElsewhere = (button?: Element) => !memory!.completed && hasPaid() && !!memory!.paidElsewhere?.(button);
    memory.check = () => { boughtElsewhere(); };
    window.addEventListener?.("storage", event => { if (event.key === paidKey) boughtElsewhere(); });
    // A sleeping tab can miss that event. The window hears a press before the payment form does.
    window.addEventListener?.("click", event => {
      const button = (event.target as Element).closest?.('[data-l9-mode="buy"] :is(.lg-dyn-pay-submit,.lg-dyn-pay-retry)');
      if (!button || !boughtElsewhere(button)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    globalThis.document?.addEventListener?.("visibilitychange", () => {
      if (document.visibilityState === "visible") memory?.check?.();
    });
    window.addEventListener?.("pageshow", event => { if (event.persisted) memory?.check?.(); });
    const remember = config.dyn?.quote?.flow?.remember;
    if (!remember || !local) return;
    // L12 replaces lgd:p:<quote> whenever it mirrors the engine snapshot.
    // Keep the receipt beside it, with the same envelope, window and binding.
    const key = "lgd:p:" + config.quote_id + ":purchase";
    const lifetime = (remember.days ?? 30) * 86_400_000;
    const { section_order_hash, content_version } = config;
    function read(): Purchase | undefined {
      const entry = readEnv<Remembered>(local, key, Date.now());
      if (!entry || entry.section_order_hash !== section_order_hash || entry.content_version !== content_version) return;
      const saved = storedPurchase(entry.purchase);
      if (saved && Array.isArray(saved.history) && Array.isArray(saved.transactionIds)) return saved;
    }
    function write(purchase: Purchase, newCharge = false): void {
      const latest = read();
      if (latest) {
        // L12 resumes the last tab that saved progress. Pair that tab's path
        // with the latest receipt, even if another tab bought an add-on.
        const receipt = !newCharge && latest.transactionId !== purchase.transactionId ? latest : purchase;
        purchase = { ...receipt, history: purchase.history,
          transactionIds: [...new Set([...latest.transactionIds, ...purchase.transactionIds])] };
      }
      writeEnv(local, key, { section_order_hash, content_version, purchase }, Date.now() + lifetime);
    }
    let current = memory.restoreReceipt ? read() : undefined;
    memory.restored = current;
    memory.save = (purchase, newCharge) => {
      current = purchase;
      write(purchase, newCharge);
    };
    function renew(): void {
      if (current) write(current);
    }
    afterPersist = () => { if (current) setTimeout(renew, 0); };
    window.addEventListener("pagehide", renew);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") renew(); });
  },
  answer() { afterPersist?.(); },
  screenEnter(index) { memory?.check?.(); cameBack(index); shown = pageValues(); afterPersist?.(); },
  ruleValue(id) {
    if (id === "dyn:l9:back_from_payment") return backFromPayment && !memory?.completed ? "yes" : "no";
    const read = PAGE_FIELDS.get(id);
    if (read) return read() ? "yes" : "no";
  },
});
