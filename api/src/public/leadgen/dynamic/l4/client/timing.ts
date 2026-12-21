import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { revealDelay, sectionTiming } from "../shared/timing-plan";
import { L4_KEYS, type ContinueTiming, type VisualTiming } from "../shared/types";

type TimedSection = LgSectionConfig & { [L4_KEYS.timing]?: unknown; dyn?: { [L4_KEYS.timing]?: unknown; [L4_KEYS.delay]?: unknown } };
interface Entry {
  index: number;
  sectionId: string;
  el: HTMLElement;
  mode: ContinueTiming["mode"];
  unlock: boolean;
  // Undefined keeps the original any-Visual rule. Null means the pick has no host on this visit.
  target?: Element | null;
  until?: VisualTiming["until"];
  locked?: HTMLElement[];
  // Unlock Continue: a shown Visual finished, or parts that finished while a rule hid them.
  released?: boolean;
  done: Set<string>;
  fills: Map<HTMLElement, HTMLElement>;
  visibility?: MutationObserver;
  timeout?: number;
}

let engine: LgDynEngineApi;
let answerGate: AnswerGate | undefined;
const entries = new Map<number, Entry>();
// Wait tokens on a Continue, shared with the L2 tick box: the theme greys the
// button (aria-disabled) while any token remains.
const WAIT = "data-l2-wait";
const VISUAL = '[data-lg-dyn="Visual"]';
// A covered Scratch card can release the same Continue hold as a Visual.
const HOLD_HOST = VISUAL + ",[data-lg-scratch-continue]";
// C-20: a stepped slide deck (l3/client/slides.ts createDeck) holds Continue for "When the slides finish › Turn on
// Continue". A looping Story's inner deck never finishes for the screen (r6-p08/client/pack-story.ts).
const DECK = '[data-lg-show-as="slides"]';
// Decks can finish while their screen enters, before this pack's entry exists. Cleared when the screen leaves.
let finishedDecks = new WeakSet<Element>();

function pickedHost(section: TimedSection, el: HTMLElement, questionId: string): Element | null {
  // The picker stores question_id; L6 and Loading Steps publish dyn_id in the finish event.
  const part = section.components.find(node => node.question_id === questionId) as
    (LgComponentConfig & { dyn_id?: string }) | undefined;
  if (!part || (part.type !== "Visual" && part.type !== "LoadingSteps")) return null;
  return el.querySelector(`[data-lg-dyn-id="${CSS.escape(part.dyn_id ?? questionId)}"]`);
}

function hold(buttons: HTMLElement[], on: boolean, token = "visual"): void {
  for (const button of buttons) {
    const tokens = new Set(button.getAttribute(WAIT)?.match(/\S+/g));
    if (on) tokens.add(token);
    else tokens.delete(token);
    if (tokens.size) {
      button.setAttribute(WAIT, [...tokens].join(" "));
      button.setAttribute("aria-disabled", "true");
    } else {
      button.removeAttribute(WAIT);
      button.removeAttribute("aria-disabled");
    }
  }
}

// A page enters one section at a time. Its Continue can belong to a sibling of the setting.
class AnswerGate {
  readonly sections = new Map<number, { el: HTMLElement; gated: boolean; hide: boolean }>();
  private readonly held = new Map<HTMLElement, boolean>();
  private observer?: MutationObserver;

  constructor(private readonly pageValid: () => boolean) {}

  sync(): boolean {
    const active = [...this.sections.values()].some(section => section.gated);
    if (active && !this.observer && typeof MutationObserver !== "undefined") {
      this.observer = new MutationObserver(() => this.sync());
      // Rules can change in any section. Unchecking No specific date changes only its marker.
      this.observer.observe(document.getElementById("lg-funnel-root") ?? document.documentElement, {
        subtree: true, attributes: true, attributeFilter: ["hidden", "data-l1-no-date"],
      });
    } else if (!active && this.observer) {
      this.observer.disconnect();
      this.observer = undefined;
    }
    const blocked = active && !this.pageValid();
    const hide = blocked && [...this.sections.values()].some(section => section.hide);
    const buttons = new Set<HTMLElement>();
    if (blocked) {
      for (const { el } of this.sections.values()) {
        el.querySelectorAll<HTMLElement>("[data-lg-continue]").forEach(button => buttons.add(button));
      }
    }
    for (const [button, wasDisabled] of this.held) {
      if (buttons.has(button)) continue;
      if (!wasDisabled) button.removeAttribute("disabled");
      button.removeAttribute("data-l4-answer-hidden");
      hold([button], false, "valid_answers");
      this.held.delete(button);
    }
    for (const button of buttons) {
      if (hide) button.setAttribute("data-l4-answer-hidden", "");
      else button.removeAttribute("data-l4-answer-hidden");
      if (this.held.has(button)) continue;
      this.held.set(button, button.hasAttribute("disabled"));
      button.setAttribute("disabled", "");
      hold([button], true, "valid_answers");
    }
    return blocked;
  }
}

function blockTap(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function hasButtonTiming(entry: Entry): boolean {
  return entry.target !== undefined || entry.until !== undefined;
}

function setVisualHold(entry: Entry, buttons: HTMLElement[], on: boolean): void {
  hold(buttons, on);
  if (!hasButtonTiming(entry)) return;
  for (const button of buttons) {
    // Button actions such as opening a link handle clicks before the engine's beforeNext hook.
    if (on) button.addEventListener("click", blockTap, true);
    else button.removeEventListener("click", blockTap, true);
    if (entry.until === "hidden") {
      // The engine and show rules own hidden. Releasing timing must preserve their decision.
      if (on) button.setAttribute("data-l4-wait-hidden", "");
      else button.removeAttribute("data-l4-wait-hidden");
    }
  }
}

function release(entry: Entry): void {
  if (entry.locked) setVisualHold(entry, entry.locked, false);
  entry.locked = undefined;
}

// Each branch starts its own clock when its button (or its containing
// group) is shown. The token composes with valid answers and visual holds.
const delays = new Map<number, { stop(): void; blocked(): boolean }>();
function waitForReveal(index: number, el: HTMLElement, seconds: number): void {
  const buttons = Array.from(el.querySelectorAll<HTMLElement>("[data-lg-continue]"));
  if (!buttons.length) return;
  const waiting = new Set(buttons);
  const timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  const preventTap = (event: Event) => blockTap(event);
  const visible = (button: HTMLElement) => !button.closest(
    '[hidden],[inert],[data-lg-motion="pending"],[data-lg-reveal="wait"],[data-lg-stick-wait],[data-l4-answer-hidden],[data-l4-wait-hidden]');
  const releaseButton = (button: HTMLElement) => {
    waiting.delete(button);
    timers.delete(button);
    button.removeEventListener("click", preventTap, true);
    hold([button], false, "reveal");
    if (!waiting.size) observer?.disconnect();
  };
  const sync = () => {
    for (const button of waiting) {
      if (!visible(button)) {
        clearTimeout(timers.get(button));
        timers.delete(button);
      } else if (!timers.has(button)) {
        timers.set(button, setTimeout(() => releaseButton(button), seconds * 1000));
      }
    }
  };
  const observer = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(sync);
  observer?.observe(el, { subtree: true, attributes: true,
    attributeFilter: ["hidden", "inert", "data-lg-motion", "data-lg-reveal", "data-lg-stick-wait", "data-l4-answer-hidden", "data-l4-wait-hidden"] });
  hold(buttons, true, "reveal");
  buttons.forEach(button => button.addEventListener("click", preventTap, true));
  delays.set(index, {
    blocked: () => waiting.size > 0 && !buttons.some(button => !waiting.has(button) && visible(button)),
    stop() {
      observer?.disconnect();
      timers.forEach(timer => clearTimeout(timer));
      waiting.forEach(releaseButton);
    },
  });
  // Allow the engine to apply conditions and mark pending entrances first.
  void Promise.resolve().then(sync);
}

function stop(index: number): void {
  delays.get(index)?.stop();
  delays.delete(index);
  const entry = entries.get(index);
  if (!entry) return;
  entries.delete(index);
  entry.visibility?.disconnect();
  release(entry);
  if (entry.timeout !== undefined) clearTimeout(entry.timeout);
  for (const fill of entry.fills.values()) fill.parentNode?.removeChild(fill);
}

function advance(entry: Entry): void {
  if (entries.get(entry.index) !== entry || engine.current() !== entry.index) return;
  stop(entry.index);
  engine.next();
}

function growFills(fills: Iterable<HTMLElement>, elapsedMs = 0): void {
  for (const fill of fills) {
    if (elapsedMs > 0) fill.style.transitionDelay = `-${elapsedMs}ms, 0ms`;
    fill.classList.add("lg-l4-filling");
  }
}

function reconcileFills(entry: Entry, seconds: number, startedAt?: number): void {
  const visible = new Set(Array.from(entry.el.querySelectorAll<HTMLElement>("[data-lg-continue]")).filter(button =>
    button.getAttribute("data-l4-look") !== "text_link" &&
    !button.closest('[hidden],[data-lg-motion="pending"],[data-lg-reveal="wait"]') &&
    button.getClientRects().length > 0 && getComputedStyle(button).visibility === "visible"));
  for (const [button, fill] of entry.fills) {
    if (visible.has(button)) continue;
    fill.parentNode?.removeChild(fill);
    entry.fills.delete(button);
  }
  const added: HTMLElement[] = [];
  const revealed: HTMLElement[] = [];
  const elapsed = startedAt === undefined ? 0 : performance.now() - startedAt;
  for (const button of visible) {
    if (entry.fills.has(button)) continue;
    const fill = document.createElement("span");
    const tint = getComputedStyle(button).getPropertyValue?.("--lg-look-timer-fill").trim();
    fill.setAttribute("data-l4-fill", tint ? "tint" : "");
    fill.setAttribute("aria-hidden", "true");
    // A scheduled entrance (including one on a containing Stack) starts empty.
    // A rule alone still tracks elapsed screen time when it re-shows a button.
    const scheduled = button.closest("[data-lg-motion],[data-lg-reveal]");
    const duration = scheduled ? Math.max(0, seconds - elapsed / 1000) : seconds;
    fill.style.setProperty("--lg-l4-fill-time", `${duration}s`);
    button.appendChild(fill);
    entry.fills.set(button, fill);
    (scheduled ? revealed : added).push(fill);
  }
  if (!added.length && !revealed.length) return;
  // Measure once for all buttons before starting their transitions.
  void entry.el.offsetWidth;
  if (startedAt !== undefined) {
    growFills(revealed);
    growFills(added, elapsed);
  }
}

async function startTimer(entry: Entry, timing: Extract<ContinueTiming, { mode: "timer" }>): Promise<void> {
  // screenEnter can precede the engine's reveal and Continue visibility pass.
  await Promise.resolve();
  if (entries.get(entry.index) !== entry) return;
  let startedAt: number | undefined;
  if (timing.fill) {
    const reconcile = () => reconcileFills(entry, timing.seconds, startedAt);
    if (typeof MutationObserver !== "undefined") {
      // Both Continue conditions and conditional ancestors use the hidden attribute.
      entry.visibility = new MutationObserver(reconcile);
      entry.visibility.observe(entry.el, { attributes: true, subtree: true,
        attributeFilter: ["hidden", "data-lg-motion", "data-lg-reveal", "data-lg-stick-wait", "data-l4-answer-hidden"] });
    }
    reconcile();
  }

  // The reveal's mutation observers can now see the screen and its zero-width
  // fills. Start both clocks together, including while animation frames are paused.
  await Promise.resolve();
  if (entries.get(entry.index) !== entry) return;
  if (entry.visibility) startedAt = performance.now();
  growFills(entry.fills.values());
  entry.timeout = setTimeout(() => advance(entry), timing.seconds * 1000);
}

// A rule hides a part with the hidden attribute on the part or on a container around it.
function shown(el: Element, screen: Element): boolean {
  for (let at: Element | null = el; at && at !== screen; at = at.parentNode as Element | null) {
    if (at.hasAttribute("hidden")) return false;
  }
  return true;
}

function decks(screen: Element): Element[] {
  return Array.from(screen.querySelectorAll(DECK)).filter(deck =>
    deck.querySelector("[data-lg-slide]") && !deck.closest('[data-lg-show-as="story-loop"]'));
}

// Unlock Continue waits only for unfinished hosts that a rule allows the visitor to see.
function syncLock(entry: Entry): void {
  if (entries.get(entry.index) !== entry || entry.released) return;
  // A deck inside a slide that is not showing (inert) cannot finish yet, as in l3 slides visibleNow.
  const waiting = entry.mode === "slides"
    ? decks(entry.el).some(deck => shown(deck, entry.el) && !deck.closest("[inert]") && !finishedDecks.has(deck))
    : (entry.target === undefined ? Array.from(entry.el.querySelectorAll(HOLD_HOST)) : [entry.target]).some(host => host &&
      shown(host, entry.el) && !entry.done.has(host.getAttribute("data-lg-dyn-id") ?? ""));
  if (waiting && !entry.locked) {
    const selector = hasButtonTiming(entry)
      ? '[data-lg-continue],[data-component-type="ContinueButton"]' : "[data-lg-continue]";
    entry.locked = Array.from(entry.el.querySelectorAll<HTMLElement>(selector));
    setVisualHold(entry, entry.locked, true);
  } else if (!waiting) release(entry);
}

function finished(mode: "visual" | "slides", event: Event): void {
  const detail = (event as CustomEvent<{ section?: unknown; part?: unknown }>).detail;
  // Any node can carry the bubbling event; only an element that is a deck marks a deck finished.
  const target = event.target as Element | null;
  const deck = mode === "slides" && target?.nodeType === 1 && typeof target.matches === "function" && target.matches(DECK)
    ? target : null;
  if (deck) finishedDecks.add(deck);
  const section = detail?.section;
  let entry = entries.get(engine.current());
  // The engine can anchor a page at a sibling of the screen that owns the selected part.
  if (typeof section === "string" && section !== entry?.sectionId) {
    entry = Array.from(entries.values()).find(active => active.sectionId === section && hasButtonTiming(active));
  }
  if (!entry || entry.mode !== mode) return;
  if (section !== undefined) {
    if (section !== entry.sectionId) return;
  } else {
    // A bubbling part can be on a different, even hidden, screen. Events
    // sent from outside all screens use the engine's current entry.
    const target = event.target as Node | null;
    const element = target?.nodeType === 1 ? target as Element : target?.parentElement;
    const screen = element?.closest("[data-lg-section]");
    if (screen && screen !== entry.el) return;
  }
  // Turn on Continue after the slides: release once every shown deck on the screen has finished.
  if (mode === "slides" && entry.unlock) {
    syncLock(entry);
    return;
  }
  const part = typeof detail?.part === "string" ? detail.part : undefined;
  if (entry.target !== undefined && (!entry.target || entry.target.getAttribute("data-lg-dyn-id") !== part)) return;
  const host = entry.target ?? ((entry.unlock || entry.until !== undefined) && part !== undefined
    ? entry.el.querySelector(`${VISUAL}[data-lg-dyn-id="${CSS.escape(part)}"]`) : null);
  if (part !== undefined && host && !shown(host, entry.el)) {
    entry.done.add(part);
    if (hasButtonTiming(entry)) syncLock(entry);
    return;
  }
  if (entry.unlock || entry.until !== undefined) {
    entry.released = true;
    release(entry);
  }
  if (!entry.unlock) advance(entry);
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) {
    if (!engine) {
      window.addEventListener?.(EVENT_VISUAL_FINISHED, event => finished("visual", event));
      window.addEventListener?.(EVENT_SLIDES_FINISHED, event => finished("slides", event));
    }
    for (const index of entries.keys()) stop(index);
    for (const index of delays.keys()) stop(index);
    finishedDecks = new WeakSet();
    if (answerGate) {
      answerGate.sections.clear();
      answerGate.sync();
      answerGate = undefined;
    }
    engine = api;
    const validity = api as LgDynEngineApi & { pageValid?(): boolean; onRecheck?(cb: () => void): void };
    if (typeof validity.pageValid === "function" && api.config.sections.some((section: TimedSection) => sectionTiming(section)?.mode === "valid_answers")) {
      const gate = new AnswerGate(validity.pageValid.bind(validity));
      answerGate = gate;
      validity.onRecheck?.(() => gate.sync());
    }
  },
  screenEnter(index, section: TimedSection, el) {
    stop(index);
    const timing = sectionTiming(section);
    const delay = revealDelay(section.dyn?.[L4_KEYS.delay]);
    if (delay) waitForReveal(index, el, delay);
    if (answerGate) {
      answerGate.sections.set(index, { el, gated: timing?.mode === "valid_answers",
        hide: timing?.mode === "valid_answers" && timing.wait === "hidden" });
      answerGate.sync();
    }
    if (!timing || timing.mode === "valid_answers") return;
    const unlock = (timing.mode === "visual" || timing.mode === "slides") && timing.after === "unlock";
    const entry: Entry = { index, sectionId: section.section_public_id, el, mode: timing.mode, unlock, fills: new Map(), done: new Set() };
    if (timing.mode === "visual") {
      if (timing.part !== undefined) entry.target = pickedHost(section, el, timing.part);
      entry.until = timing.until;
    } else if (timing.mode === "slides") entry.until = timing.wait;
    entries.set(index, entry);
    // Lock only when a shown visual on this screen will finish; otherwise Continue works as today.
    // The engine applies the screen's rules after this hook and again on each answer.
    if (unlock || entry.until !== undefined) {
      syncLock(entry);
      const slides = timing.mode === "slides";
      if (typeof MutationObserver !== "undefined" &&
        (slides ? decks(el).length : entry.target === undefined ? el.querySelector(HOLD_HOST) : entry.target)) {
        entry.visibility = new MutationObserver(() => syncLock(entry));
        // A nested deck starts when its slide turns active (inert removed).
        entry.visibility.observe(el, { attributes: true, attributeFilter: slides ? ["hidden", "inert"] : ["hidden"], subtree: true });
      }
    }
    if (timing.mode === "timer") void startTimer(entry, timing);
  },
  answer() {
    answerGate?.sync();
  },
  // Continue may start an asynchronous route before screenLeave is delivered.
  // A Continue still locked by its visual does not move on.
  beforeNext(index) {
    if (answerGate?.sync() || delays.get(index)?.blocked() || entries.get(index)?.locked) return false;
    stop(index);
  },
  screenLeave(index) {
    const leaving = entries.get(index)?.el ?? engine?.sectionEl(index);
    if (leaving) for (const deck of decks(leaving)) finishedDecks.delete(deck);
    stop(index);
    if (answerGate) {
      answerGate.sections.delete(index);
      answerGate.sync();
    }
  },
};

// The shared L4 pack mounts CSS through head.append when a rendering host is present.
// A stuck Continue (L3 Stick: fixed or sticky) already anchors its fill; forcing
// relative there would shift it by the stick offset and widen the page.
export const css = typeof document !== "undefined" && typeof document.head?.append === "function" ? `
[data-l4-wait-hidden],[data-l4-answer-hidden]{display:none!important}
[data-lg-continue]:has(> [data-l4-fill]){overflow:hidden!important}
[data-lg-continue]:not([data-lg-stick-active]):has(> [data-l4-fill]){position:relative!important}
[data-l4-fill]{position:absolute;inset-block:0;inset-inline-start:0;width:0;opacity:0;background:currentColor;pointer-events:none;transition:width var(--lg-l4-fill-time) linear,opacity var(--lg-dyn-motion-ms,300ms) linear}
[data-l4-fill].lg-l4-filling{width:100%;opacity:.16}
[data-l4-fill=tint].lg-l4-filling{background-color:var(--lg-look-timer-fill);opacity:1}
@media(prefers-reduced-motion:reduce){[data-l4-fill]{transition:none}}
` : "";
