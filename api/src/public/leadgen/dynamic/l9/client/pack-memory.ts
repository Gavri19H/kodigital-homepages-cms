import type { LgDynRuntime } from "../../client/hooks";
import type { ProgressFlow } from "../../l12/client/progress";
import { readEnv, readItem, safeStorage, writeEnv, writeItem } from "../../l12/client/store";
import { storedPurchase, type GuardEngine, type Purchase } from "./guards";
import type { CheckoutProps } from "./plans";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Remembered = Pick<GuardEngine["config"], "section_order_hash" | "content_version"> & { purchase: Purchase };
const PLAN_FIELDS = [
  "chosen_plan", "plan_id", "plan_key", "price", "regular_price", "plan_days", "discount_pct", "currency",
  "payment_provider", "offer_arm", "link_code", "link_code_kind",
];

let afterPersist: (() => void) | undefined;
window.__LG_DYN__.register("l9-memory", {
  boot(engine: GuardEngine) {
    const config = engine.config as typeof engine.config & { dyn?: { quote?: { flow?: ProgressFlow } } };
    const local = safeStorage("localStorage");
    const paidKey = "lg_dyn_l9_paid:" + config.quote_id;
    const memory: NonNullable<GuardEngine["l9PurchaseMemory"]> = {
      completed: readItem(local, paidKey) === "1",
      markPaid() { writeItem(local, paidKey, "1"); },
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
      recovered({ quote, sectionIndex, offerId, planId, mode, checkoutSource }) {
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
          return source.offer === offerId && (checkoutSource === undefined || checkoutSource === source.offer);
        });
        if (matches) return { quote, sectionIndex, offerId, planId, mode };
        // Old attempts predate the source ID. Finalize verifies the primary belongs to the quote,
        // but it cannot attribute that payment to an auction that may since have changed.
        if (legacyAuction) return "paid";
      },
    };
    engine.l9PurchaseMemory = memory;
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
    let current = read();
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
  screenEnter() { afterPersist?.(); },
});
