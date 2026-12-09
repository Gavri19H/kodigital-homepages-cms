import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { POPUP_ENDED_EVENT } from "../../l7/popups-model";
import { EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const STEP_MS = 4_000;
type Component = LgComponentConfig & { dyn_id?: string };
type Visit = { stop(): void; hold(on: boolean): void };
let parts = new WeakMap<HTMLElement, Component>();
const visible = new Map<string, Visit[]>();
let popup: string | undefined;

function stepDrawer(row: HTMLElement) {
  const status = row.querySelector<HTMLElement>("[data-lg-step-status]")!;
  let lastFill: number | undefined;
  return (elapsed: number) => {
    const opacity = elapsed < 0 ? "0.72" : "1";
    if (row.style.opacity !== opacity) row.style.opacity = opacity;
    const fill = Math.max(0, Math.min(100, elapsed * 100 / STEP_MS));
    if (lastFill === fill) return;
    lastFill = fill;
    row.style.setProperty("--lg-step-fill", `${fill}%`);
    const value = String(Math.floor(fill));
    if (row.getAttribute("aria-valuenow") !== value) {
      row.setAttribute("aria-valuenow", value);
      status.textContent = fill === 100 ? "✓" : value + "%";
      status.style.color = fill === 100 ? "var(--lg-step-success)" : "";
    }
  };
}

function startVisit(host: HTMLElement, comp: Component, section: string): Visit | undefined {
  const rows = Array.from(host.querySelectorAll<HTMLElement>('[data-lg-loading-steps] [role="progressbar"]'), stepDrawer);
  if (!rows.length) return;
  // The finish carries the same host identity and section as l6/client/core.ts:248,368.
  const part = comp.dyn_id ?? host.getAttribute("data-lg-dyn-id") ?? comp.question_id;
  let start = performance.now();
  let frame: number | undefined;
  let heldAt: number | undefined;
  function draw(elapsed: number) {
    rows.forEach((paint, index) => paint(elapsed - index * STEP_MS));
  }
  function tick(now: number) {
    const elapsed = Math.max(0, now - start);
    draw(elapsed);
    if (elapsed < rows.length * STEP_MS) frame = requestAnimationFrame(tick);
    else {
      frame = undefined;
      host.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { bubbles: true, detail: { part, section } }));
    }
  }
  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  draw(0);
  frame = requestAnimationFrame(tick);
  return {
    stop,
    // Like l6/client/core.ts:259-274, suspend the fill and its finish together.
    hold(on) {
      if (!comp.props.pause_for_popup) return;
      if (on && frame !== undefined) {
        heldAt = performance.now();
        stop();
      } else if (!on && heldAt !== undefined) {
        start += performance.now() - heldAt;
        heldAt = undefined;
        frame = requestAnimationFrame(tick);
      }
    },
  };
}

// l6/client/core.ts:319-331: a pop-up leaves the parts on its own screen running.
window.addEventListener("popup_shown", event => {
  popup = (event as CustomEvent).detail?.popup;
  // L7 enters the screen before emitting popup_shown (l7/client/popup.ts:277-278).
  // A newly stacked pop-up may have entered while the one below it still held the fill.
  visible.forEach((visits, section) => {
    visits.forEach(visit => visit.hold(section !== popup));
  });
});
for (const closed of ["popup_closed", POPUP_ENDED_EVENT]) {
  window.addEventListener(closed, () => {
    popup = undefined;
    visible.forEach(visits => visits.forEach(visit => visit.hold(false)));
  });
}

function leave(section: string) {
  visible.get(section)?.forEach(visit => visit.stop());
  visible.delete(section);
}

window.__LG_DYN__.register("loading-steps", {
  boot() {
    for (const section of visible.keys()) leave(section);
    parts = new WeakMap();
  },
  renderComponent(comp: Component, host) {
    if (comp.type !== "LoadingSteps") return false;
    markRuleHost(comp, host);
    parts.set(host, comp);
    return true;
  },
  screenEnter(_index, section, el) {
    const id = section.section_public_id;
    leave(id);
    const visits: Visit[] = [];
    for (const host of Array.from(el.querySelectorAll<HTMLElement>('[data-lg-dyn="LoadingSteps"]'))) {
      const comp = parts.get(host);
      if (!comp) continue;
      const visit = startVisit(host, comp, id);
      if (visit) {
        visits.push(visit);
        if (popup !== undefined && popup !== id) visit.hold(true);
      }
    }
    if (visits.length) visible.set(id, visits);
  },
  screenLeave(_index, section) { leave(section.section_public_id); },
});
