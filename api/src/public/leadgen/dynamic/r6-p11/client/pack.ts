import { conditionMet } from "../../../runtime/dependencies";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import {
  TOAST_APPEAR_FRAMES, TOAST_LEAVE_FRAMES, TOAST_TICK_STYLE, layoutToastRow, toastPartSpace, toastStyle, type AnswerToast,
} from "../toast-model";

// R6-P11 visitor pack: a question's own answer toast settings (props.dyn.answer_toast). The L2 pack still decides when a
// message shows and what it says (l2/client/after-answer.ts). This pack draws that message as the question's toast:
// it hides L2's node and shows a styled copy in its place, then follows its own timing, events and Show when rule.
declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Rule = Parameters<typeof conditionMet>[0];
type Part = LgComponentConfig & { dyn?: { answer_toast?: AnswerToast } };
type Entry = { comp: Part; el: HTMLElement; toast: AnswerToast };

const runtime = window.__LG_DYN__;
const byKey = new Map<string, Entry>();
let engine: LgDynEngineApi | undefined;
let shown: { node: HTMLElement; source: HTMLElement; entry: Entry; timer?: number; watch?: MutationObserver; restore?: () => void } | undefined;
let hidden: HTMLElement | undefined;
const SOURCE = "[data-l2-toast]:not([data-l2-toast-leaving]):not([data-r6-toast])";

function installStyle(): void {
  if (document.getElementById("lg-dyn-r6-toast")) return;
  const style = document.createElement("style");
  style.id = "lg-dyn-r6-toast";
  style.textContent = Object.entries(TOAST_APPEAR_FRAMES).map(([name, frames]) => `@keyframes r6-toast-in-${name}{${frames}}`)
    .concat(Object.entries(TOAST_LEAVE_FRAMES).map(([name, frames]) => `@keyframes r6-toast-out-${name}{${frames}}`)).join("") +
    `[data-r6-toast][data-r6-toast-tick]::before{${TOAST_TICK_STYLE}}` +
    "@media (prefers-reduced-motion:reduce){[data-r6-toast]{animation:none!important}}";
  document.head.append(style);
}

function unhide(): void {
  if (!hidden) return;
  hidden.style.removeProperty("display");
  hidden.removeAttribute("aria-hidden");
  hidden = undefined;
}

let finishLeave: (() => void) | undefined;
function remove(animate: boolean): void {
  finishLeave?.();
  const current = shown;
  if (!current) return;
  shown = undefined;
  if (current.timer !== undefined) clearTimeout(current.timer);
  current.watch?.disconnect();
  const leave = current.entry.toast.leave;
  const done = () => {
    if (finishLeave === done) finishLeave = undefined;
    current.node.remove();
    current.restore?.();
    current.restore = undefined; // animationend and the fallback timer can both fire.
  };
  if (animate && (leave === "fade_out" || leave === "drop_down") &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    finishLeave = done;
    current.node.style.animation = `r6-toast-out-${leave} var(--lg-dyn-motion-ms,.3s) ease-in both`;
    current.node.addEventListener("animationend", done, { once: true });
    setTimeout(done, 1000);
  } else done();
}

function nextPart(el: HTMLElement): HTMLElement | null {
  let next = el.nextElementSibling;
  while (next && (next.hasAttribute("data-l2-toast") || next.hasAttribute("data-r6-toast"))) next = next.nextElementSibling;
  return next as HTMLElement | null;
}

function show(entry: Entry): void {
  const source = document.querySelector<HTMLElement>(SOURCE);
  if (!source || !source.textContent) return;
  remove(false);
  const { toast, el, comp } = entry;
  // Show when: a false rule keeps the message hidden for this answer.
  if (toast.show_when && !conditionMet(toast.show_when as unknown as Rule, engine?.answers() ?? {})) {
    hidden = source;
    source.style.setProperty("display", "none", "important");
    source.setAttribute("aria-hidden", "true");
    return;
  }
  installStyle();
  const node = source.cloneNode(true) as HTMLElement;
  node.setAttribute("data-r6-toast", comp.question_id);
  // L2 uses its tick by default. Let L2 keep handling a leading emoji and the explicit None option.
  if (toast.icon_colour && (source.getAttribute("data-l2-toast-icon") ?? "tick") === "tick") {
    node.setAttribute("data-r6-toast-tick", "");
  }
  if (toast.name) node.setAttribute("data-lg-report-name", toast.name);
  const root = el.closest<HTMLElement>("#lg-funnel-root, [data-funnel-design]") ?? document.body;
  const inherited = source.getAttribute("data-l2-toast");
  const place = toast.position ?? (inherited === "top" || inherited === "bottom" ? inherited : "inline");
  let restore: (() => void) | undefined;
  node.setAttribute("data-l2-toast", place);
  const placed = { ...toast, position: place } as const;
  if (place === "inline") {
    node.style.maxWidth = "";
    node.style.cssText += ";" + toastStyle(placed);
    const next = toast.beside_next ? nextPart(el) : null;
    if (next) {
      // Side by side with the next part: the toast and that part share one row while the toast shows.
      const before = next.getAttribute("style");
      layoutToastRow(node, next);
      next.before(node);
      restore = () => { if (before === null) next.removeAttribute("style"); else next.setAttribute("style", before); };
    } else el.after(node);
  } else {
    const column = el.closest(".lg-content") ?? el;
    node.style.maxWidth = `min(${column.getBoundingClientRect().width}px, calc(100% - 2rem))`;
    node.style.cssText += ";" + toastStyle(placed);
    if (place === "top") {
      for (const progress of Array.from(root.querySelectorAll(".lg-frame-progress,.lg-progress,[role=progressbar]"))) {
        const rect = progress.getBoundingClientRect();
        if (rect.height && rect.bottom > 0 && rect.top < window.innerHeight / 2) {
          node.style.top = `max(1rem,env(safe-area-inset-top),${rect.bottom + 8}px)`;
          break;
        }
      }
    }
    root.appendChild(node);
  }
  if (toast.appear) {
    node.style.animation = toast.appear === "none" ? "none"
      : `r6-toast-in-${toast.appear} var(--lg-dyn-motion-ms,.3s) ease-out both`;
  }
  hidden = source;
  source.style.setProperty("display", "none", "important");
  source.setAttribute("aria-hidden", "true");
  const space = toastPartSpace(placed);
  const section = space && el.closest<HTMLElement>("[data-lg-section]");
  if (space && section) {
    node.setAttribute("data-lg-part-space", space);
    runtime.c("partSpacing", section);
    // Recompute from the copies still on screen, including a replacement during fade-out.
    restore = () => runtime.c("partSpacing", section);
  }
  const current: NonNullable<typeof shown> = { node, source, entry, restore };
  shown = current;
  if (toast.stays_s !== undefined && toast.leave !== "stays") {
    current.timer = window.setTimeout(() => { if (shown === current) remove(true); }, toast.stays_s * 1000);
  }
  if (toast.stays_s === undefined && toast.leave !== "stays") {
    // Without its own time the toast goes when L2 takes its message away (3 s, or the next answer).
    current.watch = new MutationObserver(() => {
      if (shown === current && (!source.isConnected || !source.textContent || source.hasAttribute("data-l2-toast-leaving"))) remove(true);
    });
    current.watch.observe(source.parentNode ?? root, { childList: true });
    current.watch.observe(source, { childList: true, characterData: true, subtree: true, attributes: true });
  }
  for (const event of toast.events ?? []) {
    runtime.emit("part_seen", { part_name: event.label || toast.name || event.name, event_name: event.name, part_id: comp.question_id });
  }
}

runtime.register("r6-p11", {
  boot(api) {
    engine = api;
    byKey.clear();
    remove(false);
    unhide();
  },
  decorateComponent(comp: Part, el) {
    const toast = comp.dyn?.answer_toast;
    const key = comp.question_key || comp.internal_field;
    if (toast && key) byKey.set(key, { comp, el, toast });
  },
  answer(key) {
    unhide();
    const entry = byKey.get(key);
    if (!entry) {
      // Another question's message replaces this toast, as L2 replaces its own.
      if (shown && shown.entry.toast.leave !== "stays") queueMicrotask(() => { if (document.querySelector(SOURCE)) remove(true); });
      return;
    }
    if (entry.el.closest("[hidden]")) return;
    // L2's answer hook draws its message in this same dispatch. Read it once every hook has run.
    queueMicrotask(() => show(entry));
  },
  screenLeave() {
    remove(false);
    unhide();
  },
});
