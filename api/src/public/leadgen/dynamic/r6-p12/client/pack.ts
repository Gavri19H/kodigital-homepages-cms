import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { EVENT_DYN_VARS } from "../../shared/actions";
import type { TimerFace, TimerEnd } from "../types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
type Part = LgComponentConfig & { dyn?: { timer_face?: TimerFace; timer_end?: TimerEnd } };
type View = { part: Part; host: HTMLElement; ref: string; ended: boolean; section: HTMLElement | null };
let engine: LgDynEngineApi;
const views = new Map<HTMLElement, View>();

function text(raw: string, part: Part) { return runtime.c("formatText", raw, part) ?? raw; }
function draw(view: View) {
  const { part, host } = view;
  const face = part.dyn?.timer_face;
  const end = part.dyn?.timer_end;
  const clock = host.querySelector<HTMLElement>("[data-lg-timer]");
  if (!clock) return;
  for (const field of ["before", "under"] as const) {
    const label = clock.querySelector<HTMLElement>("[data-lg-timer-" + field + "]");
    const raw = face?.[field];
    if (label && raw) {
      const copy = text(raw, part);
      if (copy !== label.textContent) label.textContent = copy;
    }
  }
  if (!end?.action) return;
  const seconds = runtime.vars(view.ref);
  if (typeof seconds !== "number") return;
  const ended = runtime.c("ruleValue", "dyn:l1:timer_" + view.ref.slice(6) + "_ended") === true;
  const atZero = seconds === 0 && ended;
  // The clock root carries an inline display, so the hidden attribute alone would leave it painted.
  const hide = atZero && (end.action === "hide" || end.action === "message");
  if (clock.hidden !== hide) { clock.hidden = hide; clock.style.display = hide ? "none" : "grid"; }
  let message = host.querySelector<HTMLElement>("[data-lg-timer-ended]");
  if (atZero && end.action === "message" && end.message) {
    if (!message) {
      message = document.createElement("p");
      message.setAttribute("data-lg-timer-ended", "");
      message.setAttribute("role", "status");
      host.appendChild(message);
    }
    message.textContent = text(end.message, part);
  } else if (message) host.removeChild(message);
  if (!atZero) { view.ended = false; return; }
  if (view.ended || !view.section || view.section.hidden) return;
  view.ended = true;
  if (end.action === "go_screen") {
    const target = engine.config.sections.findIndex(s => s.section_public_id === end.screen);
    if (target >= 0 && target !== engine.current()) queueMicrotask(() => {
      if (view.section && !view.section.hidden && view.ended) engine.goTo(target);
    });
  } else if (end.action === "restart") {
    // The Values clock owns the reset so every display and price rule sees the same remaining time.
    queueMicrotask(() => {
      if (view.section && !view.section.hidden && view.ended) runtime.actions.restart_timer?.(view.ref.slice(6));
    });
  }
}
function refresh() { for (const view of views.values()) draw(view); }
window.addEventListener(EVENT_DYN_VARS, refresh);
window.addEventListener("lg-dyn-timer-end", refresh);
runtime.register("r6-p12", {
  boot(api) { engine = api; views.clear(); },
  decorateComponent(part: Part, host) {
    if (part.type !== "Timer" || (!part.dyn?.timer_face && !part.dyn?.timer_end)) return;
    const view = { part, host, ref: "timer:" + part.props.timer_id, ended: false, section: host.closest<HTMLElement>("[data-lg-section]") };
    views.set(host, view);
    draw(view);
  },
  screenEnter(_index, _section, el) {
    // screenEnter precedes the reveal of the section.
    queueMicrotask(() => { for (const view of views.values()) if (view.section === el) draw(view); });
  },
});
