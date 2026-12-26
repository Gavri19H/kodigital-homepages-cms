import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";

type FillMode = "one_by_one" | "at_once";
type RatingComponent = LgComponentConfig & {
  props?: { avatar?: { var?: string }; stars_fill?: FillMode; fill_seconds?: number };
};
type StarFill = {
  mode: FillMode;
  duration: number;
  layers: { el: HTMLElement; target: number }[];
  screen?: number;
  frame?: number;
};

const hosts = new Map<HTMLElement, string>();

// The avatar shows the first letter of the picked variable's current value.
function fill(host: HTMLElement, ref: string, runtime: LgDynRuntime): void {
  const avatar = host.querySelector<HTMLElement>("[data-lg-rating-avatar]");
  if (!avatar) return;
  const value = runtime.vars(ref);
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const first = Array.from(text)[0];
  avatar.textContent = first === undefined ? "" : first.toLocaleUpperCase();
}

function playStars(fill: StarFill): void {
  // Respect the visitor and theme motion settings just as l3/client/count-up.ts:14–17 does.
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
    && getComputedStyle(document.documentElement).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
  const start = performance.now();
  function draw(now: number) {
    const progress = reduced ? 1 : Math.min(1, Math.max(0, (now - start) / fill.duration));
    fill.layers.forEach(({ el, target }, index) => {
      const fraction = fill.mode === "one_by_one" ? Math.min(1, Math.max(0, progress * fill.layers.length - index)) : progress;
      el.style.width = `${target * fraction}%`;
    });
    fill.frame = progress < 1 ? requestAnimationFrame(draw) : undefined;
  }
  draw(start);
}

export function ratingHooks(runtime: LgDynRuntime): Partial<LgDynHooks> {
  const fills = new Map<HTMLElement, StarFill>();
  const refill = () => hosts.forEach((ref, host) => fill(host, ref, runtime));
  return {
    renderComponent(comp: RatingComponent, host) {
      if (comp.type !== "Rating") return false;
      markRuleHost(comp, host);
      const ref = comp.props?.avatar?.var;
      if (typeof ref === "string") {
        hosts.set(host, ref);
        fill(host, ref, runtime);
      }
      const mode = comp.props?.stars_fill;
      if (mode) {
        const layers = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-rating-fill]"), el =>
          ({ el, target: Number(el.getAttribute("data-lg-rating-fill")) }));
        if (layers.length) fills.set(host, { mode, duration: (comp.props.fill_seconds ?? 0.8) * 1000, layers });
      }
      return true;
    },
    answer: refill,
    screenEnter(index, _section, root) {
      refill();
      for (const [host, fill] of fills) {
        if (fill.screen !== undefined || !root.contains(host)) continue;
        fill.screen = index;
        playStars(fill);
      }
    },
    screenLeave(index) {
      for (const fill of fills.values()) {
        if (fill.screen !== index) continue;
        if (fill.frame !== undefined) cancelAnimationFrame(fill.frame);
        fill.frame = undefined;
        fill.screen = undefined;
      }
    },
  };
}
