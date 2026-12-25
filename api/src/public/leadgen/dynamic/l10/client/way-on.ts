import type { LgDynEngineApi } from "../../client/hooks";

type Messages = { showError(message: string, action?: () => void): void; busy(on: boolean): void };
const SECOND_TAP_MS = 400;

/** The later screens to try: those with a GetApp part first, then the rest from the last one back. Pop-ups and this page's own parts are none. */
function laterScreens(engine: LgDynEngineApi): number[] {
  const { sections } = engine.config;
  const order = engine.order?.() ?? sections.map((_, i) => i);
  const later = order.slice(order.indexOf(engine.current()) + 1).filter(i => {
    const section = sections[i] as (typeof sections)[number] & { display_mode?: string } | undefined;
    return section && section.display_mode !== "popup" && engine.sectionEl(i)?.hidden !== false;
  });
  const getsApp = (i: number) => sections[i]!.components.some(part => part.type === "GetApp");
  return [...later.filter(getsApp), ...later.filter(i => !getsApp(i)).reverse()];
}

/** The buyer already has the membership: the sentence, and a button to the app. Nothing here counts them as paid. */
export function showWayOn(host: HTMLElement, ui: Messages, engine: LgDynEngineApi, message: string): void {
  // No payment runs any more. A busy form would dim the button and hold the plan choice.
  ui.busy(false);
  if (!laterScreens(engine).length) return ui.showError(message);
  ui.showError(message, () => {
    const from = engine.current();
    for (const to of laterScreens(engine)) {
      // goTo does nothing for a screen that a rule hides.
      engine.goTo(to);
      if (engine.current() === from) {
        const el = engine.sectionEl(to), here = engine.sectionEl(from);
        if (el && here) { here.hidden = true; el.hidden = false; here.style.display = "none"; el.style.display = "block"; }
        return;
      }
      // The second tap of a double press must not land on the new screen.
      const swallow = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
      window.addEventListener("click", swallow, true);
      setTimeout(() => window.removeEventListener("click", swallow, true), SECOND_TAP_MS);
      return;
    }
    ui.showError(message);
  });
  const button = host.querySelector(".lg-dyn-pay-retry");
  if (button) button.textContent = "Continue";
}
