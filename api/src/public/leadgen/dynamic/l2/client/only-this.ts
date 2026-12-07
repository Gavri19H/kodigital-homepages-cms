import { CHOICE_SEL } from "../../../runtime/render";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { planOnlyThisClicks } from "../only-this";
import { L2_KEYS, type OnlyThis } from "../shared/types";

type OnlyThisComponent = LgComponentConfig & { dyn?: { [L2_KEYS.onlyThis]?: OnlyThis } };
let engine: LgDynEngineApi;
const decorated = new WeakSet<HTMLElement>();

export const hooks: Partial<LgDynHooks> = {
  boot(api) { engine = api; },
  decorateComponent(comp: OnlyThisComponent, el) {
    const only = comp.dyn?.[L2_KEYS.onlyThis];
    const field = comp.internal_field;
    if (!only || !field || decorated.has(el)) return;
    decorated.add(el);
    let clearing = false;
    el.addEventListener("click", event => {
      if (clearing || !(event.target instanceof Element)) return;
      const tapped = event.target.closest(CHOICE_SEL);
      if (!tapped || !el.contains(tapped)) return;
      const selected = engine.answers()[field];
      if (!Array.isArray(selected)) return;

      const pending = new Set(planOnlyThisClicks(selected.map(String), tapped.getAttribute("data-lg-choice")!, only.values));
      if (!pending.size) return;
      clearing = true;
      try {
        el.querySelectorAll<HTMLElement>(CHOICE_SEL).forEach(button => {
          if (pending.delete(button.getAttribute("data-lg-choice")!)) button.click();
        });
      } finally {
        clearing = false;
      }
    }, true);
  },
};
export const css = "";
