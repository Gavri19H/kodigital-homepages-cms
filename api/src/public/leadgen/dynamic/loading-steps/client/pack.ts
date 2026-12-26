import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { POPUP_ENDED_EVENT } from "../../l7/popups-model";
import { EVENT_VISUAL_FINISHED } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

import type { LoadingStepsProps } from "../types";

const DEFAULT_STEP_SECONDS = 4;
type Component = LgComponentConfig & { dyn_id?: string; props: Partial<LoadingStepsProps> };
type Visit = { stop(): void; hold(on: boolean): void };
let parts = new WeakMap<HTMLElement, Component>();
const visible = new Map<string, Visit[]>();
let popup: string | undefined;

function stepMotion(props: Component["props"]) {
  if (props.steps_not_started !== "hidden_until_their_turn" && props.tick_appears !== "pops" && props.tick_appears !== "fades") return;
  if (typeof matchMedia !== "function") return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const animations: Animation[] = [];
  function cancel() {
    for (const animation of animations) animation.cancel();
    animations.length = 0;
  }
  reduced.addEventListener("change", cancel);
  return {
    play(target: HTMLElement, frames: Keyframe[]) {
      if (reduced.matches || !target.animate) return;
      const theme = getComputedStyle(target);
      const ms = parseFloat(theme.getPropertyValue("--lg-dyn-motion-ms"));
      const duration = ms >= 0 ? ms : 200;
      const easing = theme.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out";
      if (duration) animations.push(target.animate(frames, { duration, easing }));
    },
    stop() {
      reduced.removeEventListener("change", cancel);
      cancel();
    },
  };
}

function stepDrawer(
  row: HTMLElement, props: Component["props"], motion: ReturnType<typeof stepMotion>, startMs: number, endMs: number,
) {
  const status = row.querySelector<HTMLElement>("[data-lg-step-status]")!;
  const item = props.steps_not_started === "hidden_until_their_turn" ? row.closest("li") : null;
  const durationMs = endMs - startMs;
  let lastFill: number | undefined;
  return (elapsed: number) => {
    const waiting = elapsed < startMs;
    if (item && item.hidden !== waiting) {
      item.hidden = waiting;
      if (!waiting) motion?.play(item, [
        { height: "0px", overflow: "hidden" },
        { height: `${row.offsetHeight}px`, overflow: "hidden" },
      ]);
    }
    const opacity = waiting ? "0.72" : "1";
    if (row.style.opacity !== opacity) row.style.opacity = opacity;
    const time = Math.max(0, Math.min(1, (elapsed - startMs) / durationMs));
    const curve = props.fill?.curve;
    let fraction = time;
    if (curve === "slows_end") fraction = 1 - (1 - time) ** 2;
    else if (curve === "stops_starts_like_real" && time < 0.75) {
      const start = time < 0.375 ? 0 : 0.375;
      fraction = start + Math.min(0.375, 1.5 * (time - start));
    }
    const fill = fraction * 100;
    if (lastFill === fill) return;
    lastFill = fill;
    row.style.setProperty("--lg-step-fill", `${fill}%`);
    const value = String(Math.floor(fill));
    if (row.getAttribute("aria-valuenow") !== value) {
      row.setAttribute("aria-valuenow", value);
      const tick = fill === 100 && props.bars?.tick !== false;
      const percent = props.fill?.show !== "none" && props.fill?.counts !== "off";
      status.textContent = tick ? "✓" : percent ? value + "%" : "";
      status.style.color = fill === 100 ? "var(--lg-step-success)" : "";
      if (tick && props.tick_appears === "pops") {
        motion?.play(status, [{ transform: "scale(0.5)" }, { transform: "scale(1.15)" }, { transform: "scale(1)" }]);
      } else if (tick && props.tick_appears === "fades") {
        motion?.play(status, [{ opacity: 0 }, { opacity: 1 }]);
      }
    }
  };
}

function startVisit(host: HTMLElement, comp: Component, section: string): Visit | undefined {
  const bars = host.querySelectorAll<HTMLElement>('[data-lg-loading-steps] [role="progressbar"]');
  if (!bars.length) return;
  const motion = stepMotion(comp.props);
  const seconds = comp.props.step_seconds;
  let totalMs = 0;
  const rows = Array.from(bars, (row, index) => {
    const startMs = comp.props.bars?.order === "together" ? 0 : totalMs;
    const endMs = startMs + (seconds?.[index] ?? comp.props.fill?.seconds ?? DEFAULT_STEP_SECONDS) * 1000;
    totalMs = Math.max(totalMs, endMs);
    return stepDrawer(row, comp.props, motion, startMs, endMs);
  });
  // The finish carries the same host identity and section as l6/client/core.ts:248,368.
  const part = comp.dyn_id ?? host.getAttribute("data-lg-dyn-id") ?? comp.question_id;
  let start = performance.now();
  let frame: number | undefined;
  let heldAt: number | undefined;
  const messages = comp.props.fill?.messages;
  const caption = messages?.length ? host.querySelector<HTMLElement>("[data-lg-step-message]") : null;
  function draw(elapsed: number) {
    if (messages?.length && caption) {
      const raw = messages[Math.min(messages.length - 1, Math.floor(elapsed / totalMs * messages.length))]!;
      const text = window.__LG_DYN__.c("formatText", raw, comp) ?? raw;
      if (caption.textContent !== text) caption.textContent = text;
    }
    rows.forEach(paint => paint(elapsed));
  }
  // Like l6/client/core.ts announce(): each whole percent once; no tick runs while held.
  let percent = 0;
  function announce(elapsed: number) {
    const reached = totalMs > 0 ? elapsed / totalMs : 1;
    while (heldAt === undefined && percent < 100 && (percent + 1) / 100 <= reached) {
      window.dispatchEvent?.(new CustomEvent("part_percent", { detail: { part, section, percent: ++percent } }));
    }
  }
  function tick(now: number) {
    const elapsed = Math.max(0, now - start);
    draw(elapsed);
    announce(elapsed);
    // A pop-up a percent opened (inside announce) holds the fill here; hold(false) books the next frame.
    if (heldAt !== undefined) return;
    if (elapsed < totalMs) frame = requestAnimationFrame(tick);
    else {
      frame = undefined;
      host.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { bubbles: true, detail: { part, section } }));
    }
  }
  function stopFrame() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  draw(0);
  frame = requestAnimationFrame(tick);
  return {
    stop() {
      stopFrame();
      motion?.stop();
    },
    // Like l6/client/core.ts:259-274, suspend the fill and its finish together.
    hold(on) {
      if (!comp.props.pause_for_popup) return;
      if (on && frame !== undefined) {
        heldAt = performance.now();
        stopFrame();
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
