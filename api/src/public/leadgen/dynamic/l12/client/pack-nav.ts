import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { ScreenFlow } from "./back";
import { GUARD_STATE, navPlan, screenHref, STAY_ATTR, STAY_CSS } from "./nav";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// Loaded by the l12 pack only for a quote with a "Stay on this screen" or an
// address name. Back itself never moves on a Stay screen (back.ts answers it).
const hooks: Partial<LgDynHooks> = {
  boot(engine) {
    const flow = (engine.config as { dyn?: { quote?: { flow?: ScreenFlow } } }).dyn?.quote?.flow ?? {};
    const plan = navPlan(engine.config.sections, flow);
    if (plan.stay.size && !document.getElementById("lg-l12-nav")) {
      const style = document.createElement("style");
      style.setAttribute("id", "lg-l12-nav");
      style.textContent = STAY_CSS;
      document.head.appendChild(style);
    }
    // "ours": the entry on view is one this page added (so the entry under it
    // belongs to this page too). "dropping": this pack is taking it off again.
    let ours = false;
    let dropping = false;
    const update = (afterBack: boolean): void => {
      const at = engine.current();
      const stay = plan.stay.has(at);
      const root = document.documentElement;
      if (stay) root.setAttribute(STAY_ATTR, "");
      else root.removeAttribute(STAY_ATTR);
      const href = screenHref(location.href, plan, at);
      const state = history.state;
      try {
        // Leaving a Stay screen forward: its added entry is still the one on view.
        // Left there, the next browser Back would only pop it and change nothing.
        if (!stay && !afterBack && ours && state?.[GUARD_STATE] === 1 && !dropping) {
          dropping = true;
          ours = false;
          history.back();
          return;
        }
        // Browser Back leaves the added entry; the next update adds it again. After Back,
        // an exit pop-up's own entry (l7) also keeps the visitor here: adding ours on top
        // would grow the history on every press. On entering, ours goes above it, so a
        // Back the pop-up lets through still lands on this page.
        if (stay && state?.[GUARD_STATE] !== 1 && !(afterBack && state?.lgDynL7 === 1)) {
          history.pushState({ [GUARD_STATE]: 1 }, "", href);
          ours = true;
        } else if (href !== location.href) history.replaceState(state, "", href);
      } catch {
        // A restricted history API leaves the address and browser Back as they are.
        dropping = false;
      }
    };
    // A pop-up section is shown over the screen on view and leaves both alone.
    hooks.screenEnter = index => { if (index === engine.current()) update(false); };
    // Our own removal is not a Back press. Capture listeners on the window run
    // before the engine's, so no other part sees this one.
    window.addEventListener("popstate", event => {
      if (!dropping) return;
      dropping = false;
      event.stopImmediatePropagation();
      update(false);
    }, true);
    window.addEventListener("popstate", () => {
      ours = false;
      update(true);
    });
  },
};

window.__LG_DYN__.register("l12-nav", hooks);
