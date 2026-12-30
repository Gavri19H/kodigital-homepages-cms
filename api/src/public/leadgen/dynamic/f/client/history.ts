import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";

// Each move to a later screen adds a browser history entry, so the phone or
// browser Back gesture goes back one screen, as the in-page Back button does
// (the flow's Back choices and an open pop-up answer it first). The first
// screen has no entry of ours under it: Back there leaves the page.
// Each entry carries the number of entries this page added under it.
// The end (offers, last page) has an entry too: Back there shows the last screen.
export const HISTORY_STATE = "lgDynH";
const END_STATE = "lgDynEnd";
const POPUP_OPEN = "[data-lg-dyn-popup-open]";

export function screenHistory(): Partial<LgDynHooks> {
  let engine: LgDynEngineApi;
  // The screen on view; -1 until the engine has shown its first screen.
  let at = -1;
  // Entries this page added under the one on view.
  let depth = 0;
  // A Back press is being answered (in-page button, or browser Back below).
  let pressed = false;
  // Browser Back already removed the entry for the screen it leaves.
  let removed = false;
  // This pack is taking an entry off after the in-page Back button moved.
  let dropping = false;
  // The end is on view, on an entry of its own.
  let ended = false;
  // The offers put away while the visitor is back on the screens.
  let offers: HTMLElement | null = null;
  // The page was loaded anew on the end's entry: that entry has no screen under it.
  let stale = false;
  const level = (state: unknown): number => Number((state as Record<string, unknown> | null)?.[HISTORY_STATE]) || 0;
  const popupOpen = () => document.querySelector(POPUP_OPEN) !== null;
  function push(end?: boolean): void {
    try {
      // Entries another part added on this screen (an exit pop-up, a Stay screen)
      // are marked too, so Back from the next screen is known to be ours.
      history.replaceState({ ...history.state, [HISTORY_STATE]: depth }, "");
      history.pushState({ [HISTORY_STATE]: depth + 1, ...(end && { [END_STATE]: 1 }) }, "");
      stale = false;
      depth++;
    } catch {
      // A restricted history API leaves browser Back as it was.
    }
  }
  return {
    boot(api) {
      engine = api;
      // Without the engine's Back (an older engine) or inside the Studio preview,
      // the page keeps the browser's own Back.
      // A page with no history API (an embedded or scripted host) keeps its own Back too.
      if (!api.back || typeof history === "undefined" || document.querySelector('[data-lg-preview="1"]')) return;
      depth = level(history.state);
      // A paid end is shown again after a reload (l9) and answers Back itself.
      stale = !!history.state?.[END_STATE] && !history.state.lgPaidEnd;
      // The engine picks its first screen right after the packs boot.
      queueMicrotask(() => { at = engine.current(); });
      // Capture listeners on the window run before the engine's and the other packs'.
      addEventListener("popstate", event => {
        if (dropping) {
          dropping = false;
          event.stopImmediatePropagation();
          return;
        }
        const to = level(history.state);
        // Another part's entry on this screen: that part answers it as before.
        if (to >= depth) return;
        event.stopImmediatePropagation();
        depth = to;
        if (stale) {
          stale = false;
          history.back();
          return;
        }
        const from = engine.current();
        // While the end loads the last screen is still the open one: Back only shows it again.
        const popup = popupOpen() || document.getElementById("lg-funnel-root")?.getAttribute("data-lg-auction") === "pending";
        removed = true;
        engine.back!();
        setTimeout(() => {
          // A pop-up closed (or an exit pop-up opened) instead of a move: the
          // visitor stays, so the screen gets its entry back.
          if (engine.current() === from && removed && (popup || popupOpen())) {
            removed = false;
            push(ended);
          }
        });
      }, true);
    },
    back() {
      pressed = true;
      setTimeout(() => { pressed = false; });
    },
    screenLeave() {
      // The engine hides the last screen for the end with its index still current.
      if (ended || at < 0 || engine.current() !== at ||
        document.getElementById("lg-funnel-root")?.getAttribute("data-lg-auction") !== "pending") return;
      ended = true;
      if (offers) offers.hidden = false;
      offers = null;
      push(true);
    },
    screenEnter() {
      const now = engine.current();
      // A pop-up over the end enters too: the end itself is still on view then.
      const left = ended && !document.querySelector("#lg-funnel-root[data-lg-complete]");
      if (at < 0 || (now === at && !left)) return;
      at = now;
      if (left) {
        ended = false;
        offers = document.querySelector<HTMLElement>("[data-lg-banners]:not([hidden])");
        if (offers) offers.hidden = true;
      }
      if (!pressed) {
        removed = false;
        push();
      } else if (removed) removed = false;
      else if (depth > 0) {
        depth--;
        dropping = true;
        try {
          history.back();
        } catch {
          dropping = false;
        }
      }
    },
  };
}
