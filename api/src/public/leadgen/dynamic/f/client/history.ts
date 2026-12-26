import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";

// Each move to a later screen adds a browser history entry, so the phone or
// browser Back gesture goes back one screen, as the in-page Back button does
// (the flow's Back choices and an open pop-up answer it first). The first
// screen has no entry of ours under it: Back there leaves the page.
// Each entry carries the number of entries this page added under it.
export const HISTORY_STATE = "lgDynH";
const POPUP_OPEN = "[data-lg-dyn-popup-open]";
const CONTINUE = "[data-lg-continue],[data-lg-vgo]";
// Choices, cards, chips and tiles; the tick box; a date's "I don't know" row. Not the options of a list.
const ANSWER = "[data-lg-choice]:not(option),.l2-tick-label,.l1-date-with-option>label";
// The second tap of a double tap: this soon (ms) and this close (px) after the first.
const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_PX = 40;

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
  // The last pointer press on a Continue: its screen, time and place.
  let press: { screen: number; time: number; x: number; y: number } | undefined;
  const level = (state: unknown): number => Number((state as Record<string, unknown> | null)?.[HISTORY_STATE]) || 0;
  const popupOpen = () => document.querySelector(POPUP_OPEN) !== null;
  function push(): void {
    try {
      // Entries another part added on this screen (an exit pop-up, a Stay screen)
      // are marked too, so Back from the next screen is known to be ours.
      history.replaceState({ ...history.state, [HISTORY_STATE]: depth }, "");
      history.pushState({ [HISTORY_STATE]: depth + 1 }, "");
      depth++;
    } catch {
      // A restricted history API leaves browser Back as it was.
    }
  }
  // One press moves one screen on: the second tap of a double tap on Continue
  // must not press the next screen's Continue, or give an answer there, at the
  // same place. An answer is never remembered: two quick answers both count.
  function onClick(event: MouseEvent): void {
    // The page's own replay of a press (serve.ts) says nothing about the finger.
    if (!event.isTrusted) return;
    const last = press;
    press = undefined;
    const { target } = event;
    if (!(target instanceof Element)) return;
    const button = target.closest(CONTINUE);
    // Linked words inside a tick box's text stay links.
    const control = button || (!target.closest("[data-l2-link]") && target.closest(ANSWER));
    // A click made with the keyboard has no click count.
    if (!control || !event.detail || control.closest(".lg-dyn-popup-host")) return;
    const { timeStamp: time, clientX: x, clientY: y } = event;
    const screen = engine.current();
    if (last && last.screen !== screen && time - last.time <= (button ? DOUBLE_TAP_MS : 1e6) &&
      Math.hypot(x - last.x, y - last.y) <= DOUBLE_TAP_PX) {
      event.preventDefault();
      event.stopImmediatePropagation();
      press = last;
    } else if (button) press = { screen, time, x, y };
  }
  return {
    boot(api) {
      engine = api;
      // Without the engine's Back (an older engine) or inside the Studio preview,
      // the page keeps the browser's own Back.
      // A page with no history API (an embedded or scripted host) keeps its own Back too.
      if (!api.back || typeof history === "undefined" || document.querySelector('[data-lg-preview="1"]')) return;
      depth = level(history.state);
      // The engine picks its first screen right after the packs boot.
      queueMicrotask(() => { at = engine.current(); });
      addEventListener("click", onClick, true);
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
        const from = engine.current();
        const popup = popupOpen();
        removed = true;
        engine.back!();
        setTimeout(() => {
          // A pop-up closed (or an exit pop-up opened) instead of a move: the
          // visitor stays, so the screen gets its entry back.
          if (engine.current() === from && removed && (popup || popupOpen())) {
            removed = false;
            push();
          }
        });
      }, true);
    },
    back() {
      press = undefined;
      pressed = true;
      setTimeout(() => { pressed = false; });
    },
    screenEnter() {
      const now = engine.current();
      if (at < 0 || now === at) return;
      at = now;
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
