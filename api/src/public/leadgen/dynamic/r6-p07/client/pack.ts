import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { EVENT_SLIDES_FINISHED } from "../../shared/actions";
import { foldStyle } from "../fold-style";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };
type Finish = "unlock" | "next";
type Deck = { action: Finish; part: string; screen?: HTMLElement; done: boolean };
const decks = new WeakMap<HTMLElement, Deck>();
const visits = new Map<number, { hosts: HTMLElement[]; observer?: MutationObserver }>();
let engine: LgDynEngineApi;

// Continue can also be held by a tick box or by a timed visual. Change only
// this deck's token, and keep all other reasons for holding the button.
function hold(deck: Deck, on: boolean): void {
  if (deck.action !== "unlock" || !deck.screen) return;
  const token = "slides:" + encodeURIComponent(deck.part);
  deck.screen.querySelectorAll<HTMLElement>("[data-lg-continue]").forEach(button => {
    const tokens = new Set(button.getAttribute("data-l2-wait")?.match(/\S+/g));
    if (on) tokens.add(token);
    else if (!tokens.delete(token)) return;
    if (tokens.size) {
      button.setAttribute("data-l2-wait", [...tokens].join(" "));
      button.setAttribute("aria-disabled", "true");
    } else {
      button.removeAttribute("data-l2-wait");
      button.removeAttribute("aria-disabled");
    }
  });
}
function visible(host: HTMLElement): boolean { return !host.closest("[hidden],[inert]"); }

const hooks: Partial<LgDynHooks> = {
  boot(api) { engine = api; },
  decorateComponent(comp, host) {
    const node = comp as typeof comp & { dyn_id?: string; dyn?: { display_details?: { finish?: Finish; title_size?: string; line_colour?: string } } };
    const settings = node.dyn?.display_details;
    if (!settings) return;
    if ((settings.title_size || settings.line_colour) && !document.getElementById("lg-fold-details")) {
      const style = document.createElement("style");
      style.id = "lg-fold-details";
      style.textContent = foldStyle;
      document.head.appendChild(style);
    }
    if (!settings.finish || decks.has(host)) return;
    const deck: Deck = { action: settings.finish, part: node.dyn_id || node.question_id, done: false };
    decks.set(host, deck);
    host.setAttribute("data-lg-deck-finish", deck.action);
    host.addEventListener(EVENT_SLIDES_FINISHED, event => {
      if (event.target !== host || (event as CustomEvent).detail?.part !== deck.part) return;
      function finish() {
        if (!deck.screen || deck.done || !visible(host) || deck.screen !== engine.sectionEl(engine.current())) return;
        deck.done = true;
        if (deck.action === "unlock") hold(deck, false);
        else engine.next();
      }
      // L3 can finish a single slide during screenEnter, before our hook has
      // attached the deck to this visit. A departed screen has no such visit.
      if (deck.screen) finish();
      else queueMicrotask(finish);
    });
  },
  screenEnter(index, _section, screen) {
    const hosts = Array.from(screen.querySelectorAll<HTMLElement>("[data-lg-deck-finish]")).filter(el => decks.has(el));
    if (!hosts.length) return;
    for (const host of hosts) {
      const deck = decks.get(host)!;
      deck.screen = screen;
    }
    const unlock = hosts.filter(host => decks.get(host)!.action === "unlock");
    function update() {
      for (const host of unlock) {
        const deck = decks.get(host)!;
        hold(deck, !deck.done && visible(host));
      }
    }
    update();
    // The engine unhides the screen after screenEnter. Conditional parts and
    // nested slides can also enter or leave while this screen stays open.
    const observer = unlock.length && typeof MutationObserver !== "undefined" ? new MutationObserver(update) : undefined;
    observer?.observe(screen, { subtree: true, attributes: true, attributeFilter: ["hidden", "inert"] });
    visits.set(index, { hosts, observer });
  },
  screenLeave(index) {
    visits.get(index)?.observer?.disconnect();
    for (const host of visits.get(index)?.hosts || []) {
      const deck = decks.get(host)!;
      hold(deck, false);
      deck.screen = undefined;
      deck.done = false;
    }
    visits.delete(index);
  },
  beforeNext(index) {
    const visit = visits.get(index);
    if (visit?.hosts.some(host => {
      const deck = decks.get(host)!;
      return deck.action === "unlock" && !deck.done && visible(host);
    })) return false;
  },
};
if (typeof window !== "undefined") window.__LG_DYN__?.register("r6-p07", hooks);
