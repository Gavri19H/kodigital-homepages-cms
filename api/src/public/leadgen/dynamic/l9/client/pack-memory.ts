import type { LgDynRuntime } from "../../client/hooks";
import type { ProgressFlow } from "../../l12/client/progress";
import { readEnv, safeStorage, writeEnv } from "../../l12/client/store";
import { storedPurchase, type GuardEngine, type Purchase } from "./guards";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Remembered = Pick<GuardEngine["config"], "section_order_hash" | "content_version"> & { purchase: Purchase };

let afterPersist: (() => void) | undefined;
window.__LG_DYN__.register("l9-memory", {
  boot(engine: GuardEngine) {
    const config = engine.config as typeof engine.config & { dyn?: { quote?: { flow?: ProgressFlow } } };
    const remember = config.dyn?.quote?.flow?.remember;
    if (!remember) return;
    const local = safeStorage("localStorage");
    if (!local) return;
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
    engine.l9PurchaseMemory = {
      restored: current,
      save(purchase, newCharge) {
        current = purchase;
        write(purchase, newCharge);
      },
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
