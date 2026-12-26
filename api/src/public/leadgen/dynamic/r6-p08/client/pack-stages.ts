import type { LgDynRuntime } from "../../client/hooks";
import type { PlanHost, PlanNavigation } from "../../plan-stages/client/navigation";
import type { StageOptions } from "../../plan-stages/options";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
interface Presentation { enter(): void; leave(): void }
const presentations = new WeakMap<PlanHost, Presentation>();
const entered = new Map<number, Presentation[]>();

function decorate(host: PlanHost, options: StageOptions): Presentation {
  let entered = false;
  let timer: number | undefined;
  let visibility: MutationObserver | undefined;
  let cancelMotion: (() => void) | undefined;
  const visible = () => entered && !host.closest("[hidden], [inert]");

  function schedule() {
    if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
    const nav = host.lgPlanNavigation;
    if (!nav || !visible() || !options.autoplay_s || nav.index() >= nav.stages.length - 1) return;
    timer = window.setTimeout(() => {
      if (visible()) nav.advance();
    }, options.autoplay_s * 1000);
  }
  function animate(nav: PlanNavigation, current: number, previous: number) {
    const now = nav.stages[current]!, previousStage = nav.stages[previous]!;
    if (current === previous || !now.animate || !visible() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const effect = options.transition ?? "across";
    const computed = window.getComputedStyle(nav.panel);
    const direction = (current > previous ? 1 : -1) * (computed.direction === "rtl" ? -1 : 1);
    const duration = (options.duration_s ?? 0.4) * 1000;
    const ease = computed.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out";
    if (effect === "theme") {
      const from = computed.getPropertyValue("--lg-dyn-motion-from").trim() || "none";
      const opacity = computed.getPropertyValue("--lg-dyn-motion-from-opacity").trim() || "0";
      const animation = now.animate([{ transform: from, opacity }, { transform: "none", opacity: 1 }], { duration, easing: ease });
      cancelMotion = () => animation.cancel();
      return;
    }
    const horizontal = effect === "across";
    const start = horizontal ? "translateX(" + direction * 100 + "%)" : "translateY(2rem)";
    const end = horizontal ? "translateX(" + direction * -100 + "%)" : "translateY(-2rem)";
    const animation = now.animate(effect === "fade" ? [{ opacity: 0 }, { opacity: 1 }] :
      [{ transform: start }, { transform: "none" }], { duration, easing: ease });
    // A backward jump on a peeking deck can place the old stage at the right edge of the new one.
    // Leave that real preview in place; it remains accessible only when selected.
    if (previousStage.hasAttribute("data-lg-plan-peeking")) {
      cancelMotion = () => animation.cancel();
      return;
    }
    previousStage.setAttribute("aria-hidden", "true");
    previousStage.setAttribute("inert", "");
    previousStage.setAttribute("data-lg-plan-outgoing", "");
    nav.panel.setAttribute("data-lg-plan-moving", "");
    nav.panel.appendChild(previousStage);
    const outgoing = previousStage.animate(effect === "fade" ? [{ opacity: 1 }, { opacity: 0 }] :
      [{ transform: "none" }, { transform: end }], { duration, easing: ease });
    function finish() {
      nav.panel.removeAttribute("data-lg-plan-moving");
      previousStage.removeAttribute("data-lg-plan-outgoing");
      previousStage.removeAttribute("aria-hidden");
      previousStage.removeAttribute("inert");
      if (nav.index() !== previous) nav.inactive.appendChild(previousStage);
      cancelMotion = undefined;
    }
    outgoing.onfinish = finish;
    cancelMotion = () => { outgoing.onfinish = null; outgoing.cancel(); animation.cancel(); finish(); };
  }
  host.lgPlanChanged = (current, previous) => {
    cancelMotion?.();
    const nav = host.lgPlanNavigation;
    if (!nav) return;
    if (options.peek) {
      const visible = nav.stages[current]!, next = nav.stages[current + 1];
      for (const stage of Array.from(nav.panel.children)) {
        if (stage === visible || stage === next) continue;
        stage.removeAttribute("data-lg-plan-peeking"); stage.removeAttribute("inert"); stage.removeAttribute("aria-hidden");
        nav.inactive.appendChild(stage);
      }
      visible.removeAttribute("data-lg-plan-peeking"); visible.removeAttribute("aria-hidden"); visible.removeAttribute("inert");
      nav.panel.appendChild(visible);
      if (next) {
        nav.panel.setAttribute("data-lg-plan-peek", "");
        next.setAttribute("data-lg-plan-peeking", ""); next.setAttribute("inert", ""); next.setAttribute("aria-hidden", "true");
        nav.panel.appendChild(next);
      } else nav.panel.removeAttribute("data-lg-plan-peek");
    }
    animate(nav, current, previous);
    schedule();
  };
  return {
    enter() {
      entered = true;
      if (options.autoplay_s && typeof MutationObserver !== "undefined") {
        visibility = new MutationObserver(schedule);
        for (let node: Element | null = host; node; node = node.parentElement) {
          visibility.observe(node, { attributes: true, attributeFilter: ["hidden", "inert"] });
        }
      }
      if (host.lgPlanNavigation) host.lgPlanChanged!(host.lgPlanNavigation.index(), host.lgPlanNavigation.index());
    },
    leave() { entered = false; visibility?.disconnect(); cancelMotion?.(); schedule(); },
  };
}

window.__LG_DYN__.register("r6-p08", {
  renderComponent(comp, host) {
    if (comp.type !== "PlanStages" || presentations.has(host)) return false;
    const settings = (comp as { dyn?: { plan_stage?: StageOptions } }).dyn?.plan_stage;
    if (settings) presentations.set(host, decorate(host, settings));
    return false;
  },
  screenEnter(index, _section, section) {
    if (entered.has(index)) return;
    const list: Presentation[] = [];
    for (const host of Array.from(section.querySelectorAll<PlanHost>('[data-lg-dyn="PlanStages"]'))) {
      const presentation = presentations.get(host);
      if (presentation) { list.push(presentation); presentation.enter(); }
    }
    entered.set(index, list);
  },
  screenLeave(index) { entered.get(index)?.forEach(item => item.leave()); entered.delete(index); },
});
