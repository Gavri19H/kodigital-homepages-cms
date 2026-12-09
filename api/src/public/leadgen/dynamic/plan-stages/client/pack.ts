import type { LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
interface StageControls {
  reset(): void;
  advance(): boolean;
}

const parts = new WeakMap<HTMLElement, StageControls>();
const entered = new Map<number, HTMLElement[]>();
let partCount = 0;

function bindStages(host: HTMLElement): StageControls | undefined {
  const row = host.querySelector<HTMLElement>('[role="tablist"]');
  const panel = host.querySelector<HTMLElement>('[role="tabpanel"]');
  const inactive = host.querySelector<HTMLElement>("[data-lg-plan-inactive]");
  if (!row || !panel || !inactive) return;
  const tabs = Array.from(row.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const stages = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-plan-stage]"));
  if (!tabs.length || tabs.length !== stages.length) return;
  let current = 0;
  const panelId = `lg-plan-panel-${++partCount}`;
  panel.setAttribute("id", panelId);
  panel.removeAttribute("aria-label");

  const select = (index: number): void => {
    const tab = tabs[index]!;
    if (index !== current) {
      inactive.appendChild(stages[current]!);
      panel.appendChild(stages[index]!);
      tabs[current]!.setAttribute("aria-selected", "false");
      tabs[current]!.setAttribute("tabindex", "-1");
      current = index;
    }
    tab.setAttribute("aria-selected", "true");
    tab.setAttribute("tabindex", "0");
    panel.setAttribute("aria-labelledby", tab.id);
    // Scroll only this row, including when it runs right to left.
    const port = row.getBoundingClientRect();
    const bounds = tab.getBoundingClientRect();
    if (bounds.left < port.left) row.scrollLeft += bounds.left - port.left;
    else if (bounds.right > port.right) row.scrollLeft += bounds.right - port.right;
  };

  tabs.forEach((tab, i) => {
    tab.setAttribute("id", `${panelId}-tab-${i + 1}`);
    tab.setAttribute("aria-controls", panelId);
    tab.addEventListener("click", () => select(i));
    tab.addEventListener("keydown", event => {
      let next: number;
      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const rtl = window.getComputedStyle(row).direction === "rtl";
        const forward = (event.key === "ArrowRight") !== rtl;
        next = (i + (forward ? 1 : -1) + tabs.length) % tabs.length;
      } else return;
      event.preventDefault();
      select(next);
      tabs[next]!.focus({ preventScroll: true });
    });
  });
  panel.setAttribute("aria-labelledby", tabs[0]!.id);
  return {
    reset() { select(0); row.scrollLeft = 0; },
    advance() {
      if (current === tabs.length - 1) return false;
      select(current + 1);
      return true;
    },
  };
}

window.__LG_DYN__.register("plan-stages", {
  renderComponent(comp, host) {
    if (comp.type !== "PlanStages") return false;
    markRuleHost(comp, host);
    if (!parts.has(host)) {
      const controls = bindStages(host);
      if (controls) parts.set(host, controls);
    }
    return true;
  },
  screenEnter(index, _section, el) {
    if (entered.has(index)) return;
    const hosts = Array.from(el.querySelectorAll<HTMLElement>('[data-lg-dyn="PlanStages"]'));
    entered.set(index, hosts);
    hosts.forEach(host => parts.get(host)?.reset());
  },
  screenLeave(index) { entered.delete(index); },
  beforeNext(index) {
    // Like l3/client/slides.ts:406–411,460–467, a grouped page passes its anchor section.
    if (!entered.has(index)) return;
    for (const hosts of entered.values()) {
      for (const host of hosts) {
        if (!host.closest("[hidden], [inert]") && parts.get(host)?.advance()) return false;
      }
    }
  },
});
