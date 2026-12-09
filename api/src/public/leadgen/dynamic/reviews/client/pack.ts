import type { LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
window.__LG_DYN__.register("reviews", {
  renderComponent(comp, host) {
    if (comp.type !== "Reviews") return false;
    markRuleHost(comp, host);
    return true;
  },
});
