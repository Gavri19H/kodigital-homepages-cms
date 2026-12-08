import type { LgSectionConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { EVENT_SLIDES_FINISHED, EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { parseTiming } from "../shared/timing-plan";
import { L4_KEYS, type ContinueTiming } from "../shared/types";

type TimedSection = LgSectionConfig & { [L4_KEYS.timing]?: unknown };
interface Entry {
  index: number;
  sectionId: string;
  el: HTMLElement;
  mode: ContinueTiming["mode"];
  unlock: boolean;
  locked?: HTMLElement[];
  // Unlock Continue: a shown Visual finished, or parts that finished while a rule hid them.
  released?: boolean;
  done: Set<string>;
  fills: Map<HTMLElement, HTMLElement>;
  visibility?: MutationObserver;
  timeout?: number;
}

let engine: LgDynEngineApi;
const entries = new Map<number, Entry>();
// Wait tokens on a Continue, shared with the L2 tick box: the theme greys the
// button (aria-disabled) while any token remains.
const WAIT = "data-l2-wait";
// L6 Visual hosts. Each one finishes after the screen opens.
const VISUAL = '[data-lg-dyn="Visual"]';

function hold(buttons: HTMLElement[], on: boolean): void {
  for (const button of buttons) {
    const tokens = new Set(button.getAttribute(WAIT)?.match(/\S+/g));
    if (on) tokens.add("visual");
    else tokens.delete("visual");
    if (tokens.size) {
      button.setAttribute(WAIT, [...tokens].join(" "));
      button.setAttribute("aria-disabled", "true");
    } else {
      button.removeAttribute(WAIT);
      button.removeAttribute("aria-disabled");
    }
  }
}

function release(entry: Entry): void {
  if (entry.locked) hold(entry.locked, false);
  entry.locked = undefined;
}

function stop(index: number): void {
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
    !button.closest("[hidden]") && button.getClientRects().length > 0 && getComputedStyle(button).visibility === "visible"));
  for (const [button, fill] of entry.fills) {
    if (visible.has(button)) continue;
    fill.parentNode?.removeChild(fill);
    entry.fills.delete(button);
  }
  const added: HTMLElement[] = [];
  for (const button of visible) {
    if (entry.fills.has(button)) continue;
    const fill = document.createElement("span");
    fill.setAttribute("data-l4-fill", "");
    fill.setAttribute("aria-hidden", "true");
    fill.style.setProperty("--lg-l4-fill-time", `${seconds}s`);
    button.appendChild(fill);
    entry.fills.set(button, fill);
    added.push(fill);
  }
  if (!added.length) return;
  // Resolve new fills at zero width once, then catch them up to the same clock.
  void entry.el.offsetWidth;
  if (startedAt !== undefined) growFills(added, performance.now() - startedAt);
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
      entry.visibility.observe(entry.el, { attributes: true, attributeFilter: ["hidden"], subtree: true });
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

// Unlock Continue ignores a Visual that a rule hides: Continue waits only while
// a shown Visual on the screen has not finished.
function syncLock(entry: Entry): void {
  if (entries.get(entry.index) !== entry || entry.released) return;
  const waiting = Array.from(entry.el.querySelectorAll(VISUAL)).some(visual =>
    shown(visual, entry.el) && !entry.done.has(visual.getAttribute("data-lg-dyn-id") ?? ""));
  if (waiting && !entry.locked) hold(entry.locked = Array.from(entry.el.querySelectorAll<HTMLElement>("[data-lg-continue]")), true);
  else if (!waiting) release(entry);
}

function finished(mode: "visual" | "slides", event: Event): void {
  const entry = entries.get(engine.current());
  if (!entry || entry.mode !== mode) return;
  const detail = (event as CustomEvent<{ section?: unknown; part?: unknown }>).detail;
  const section = detail?.section;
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
  // "Unlock Continue": the visitor's tap moves on. A part a rule hides does not unlock.
  if (entry.unlock) {
    const part = typeof detail?.part === "string" ? detail.part : undefined;
    const host = part === undefined ? null : entry.el.querySelector(`${VISUAL}[data-lg-dyn-id="${CSS.escape(part)}"]`);
    if (part !== undefined && host && !shown(host, entry.el)) {
      entry.done.add(part);
    } else {
      entry.released = true;
      release(entry);
    }
  } else advance(entry);
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) {
    if (!engine) {
      window.addEventListener?.(EVENT_VISUAL_FINISHED, event => finished("visual", event));
      window.addEventListener?.(EVENT_SLIDES_FINISHED, event => finished("slides", event));
    }
    for (const index of entries.keys()) stop(index);
    engine = api;
  },
  screenEnter(index, section: TimedSection, el) {
    stop(index);
    const timing = parseTiming(section[L4_KEYS.timing]);
    if (!timing) return;
    const unlock = timing.mode === "visual" && timing.after === "unlock";
    const entry: Entry = { index, sectionId: section.section_public_id, el, mode: timing.mode, unlock, fills: new Map(), done: new Set() };
    entries.set(index, entry);
    // Lock only when a shown visual on this screen will finish; otherwise Continue works as today.
    // The engine applies the screen's rules after this hook and again on each answer.
    if (unlock) {
      syncLock(entry);
      if (typeof MutationObserver !== "undefined" && el.querySelector(VISUAL)) {
        entry.visibility = new MutationObserver(() => syncLock(entry));
        entry.visibility.observe(el, { attributes: true, attributeFilter: ["hidden"], subtree: true });
      }
    }
    if (timing.mode === "timer") void startTimer(entry, timing);
  },
  // Continue may start an asynchronous route before screenLeave is delivered.
  // A Continue still locked by its visual does not move on.
  beforeNext(index) {
    if (entries.get(index)?.locked) return false;
    stop(index);
  },
  screenLeave: stop,
};

// The shared L4 pack mounts CSS through head.append when a rendering host is present.
// A stuck Continue (L3 Stick: fixed or sticky) already anchors its fill; forcing
// relative there would shift it by the stick offset and widen the page.
export const css = typeof document !== "undefined" && typeof document.head?.append === "function" ? `
[data-lg-continue]:has(> [data-l4-fill]){overflow:hidden!important}
[data-lg-continue]:not([data-lg-stick-active]):has(> [data-l4-fill]){position:relative!important}
[data-l4-fill]{position:absolute;inset-block:0;inset-inline-start:0;width:0;opacity:0;background:currentColor;pointer-events:none;transition:width var(--lg-l4-fill-time) linear,opacity var(--lg-dyn-motion-ms,300ms) linear}
[data-l4-fill].lg-l4-filling{width:100%;opacity:.16}
@media(prefers-reduced-motion:reduce){[data-l4-fill]{transition:none}}
` : "";
