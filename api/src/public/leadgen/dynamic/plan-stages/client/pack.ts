import type { LgDynRuntime } from "../../client/hooks";
import type { PlanHost } from "./navigation";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
interface StageControls {
  reset(): void;
  advance(): boolean;
  hasNext(): boolean;
  onSelect?: () => void;
}

const parts = new WeakMap<HTMLElement, StageControls>();
const entered = new Map<number, { hosts: HTMLElement[]; leaveLabels?: () => void }>();
let partCount = 0;

function bindStages(host: PlanHost): StageControls | undefined {
  const row = host.querySelector<HTMLElement>('[role="tablist"]');
  const panel = host.querySelector<HTMLElement>('[role="tabpanel"]');
  const inactive = host.querySelector<HTMLElement>("[data-lg-plan-inactive]");
  if (!row || !panel || !inactive) return;
  const tabs = Array.from(row.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const stages = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-plan-stage]"));
  if (!tabs.length || tabs.length !== stages.length) return;
  if (panel.hasAttribute("data-lg-plan-preview")) {
    for (const stage of stages.slice(1)) {
      if (!stage.hasAttribute("data-lg-plan-peeking")) inactive.appendChild(stage);
    }
  }
  const bar = host.querySelector<HTMLElement>('[role="progressbar"]');
  let current = 0;
  const panelId = `lg-plan-panel-${++partCount}`;
  panel.setAttribute("id", panelId);
  panel.removeAttribute("aria-label");

  const select = (index: number): void => {
    const tab = tabs[index]!;
    const previous = current;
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
    if (bar) {
      bar.style.width = (index + 1) * 100 / tabs.length + "%";
      bar.setAttribute("aria-valuenow", String(index + 1));
    }
    host.lgPlanChanged?.(index, previous);
    controls.onSelect?.();
    // Scroll only this row, including when it runs right to left.
    const port = row.getBoundingClientRect();
    const bounds = tab.getBoundingClientRect();
    if (bounds.left < port.left) row.scrollLeft += bounds.left - port.left;
    else if (bounds.right > port.right) row.scrollLeft += bounds.right - port.right;
  };

  tabs.forEach((tab, i) => {
    tab.setAttribute("id", `${panelId}-tab-${i + 1}`);
    tab.setAttribute("aria-controls", panelId);
    if (tab.hasAttribute("disabled")) return;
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
  const controls: StageControls = {
    reset() { select(0); row.scrollLeft = 0; },
    hasNext() { return current < tabs.length - 1; },
    advance() {
      if (!controls.hasNext()) return false;
      select(current + 1);
      return true;
    },
  };
  host.lgPlanNavigation = { stages, panel, inactive, index: () => current, advance: controls.advance };
  host.setAttribute("data-lg-plan-ready", "");
  host.lgPlanChanged?.(current, current);
  return controls;
}

// Keep the original span or bare manual label nodes, as in l3/client/slides.ts:119–141.
function bindContinueLabel(button: Element): (text: string) => void {
  const replacement = document.createElement("span");
  replacement.className = "lg-btn-label";
  let original: HTMLElement | null = null;
  let nodes: ChildNode[] = [];
  return text => {
    if (!text) {
      if (replacement.parentNode === button) {
        button.removeChild(replacement);
        if (original) original.hidden = false;
        nodes.forEach(node => button.appendChild(node));
      }
      return;
    }
    if (replacement.parentNode !== button) {
      original = button.querySelector<HTMLElement>(".lg-btn-label");
      nodes = original ? [] : Array.from(button.childNodes);
      nodes.forEach(node => button.removeChild(node));
      if (original) original.hidden = true;
      button.appendChild(replacement);
    }
    if (replacement.textContent !== text) replacement.textContent = text;
  };
}

function bindNextLabels(section: HTMLElement, hosts: HTMLElement[]): (() => void) | undefined {
  if (!section.querySelector("[data-lg-plan-next]") && !section.querySelector("[data-lg-plan-last]")) return;
  const buttons = Array.from(section.querySelectorAll("[data-lg-continue]"));
  const setLabels = buttons.map(bindContinueLabel);

  // Use the same visible, unfinished part that beforeNext will advance in this section.
  function update(): void {
    const visible = hosts.filter(host => parts.has(host) && !host.closest("[hidden], [inert]"));
    const unfinished = visible.find(host => host.getAttribute("data-lg-plan-through") !== "off" && parts.get(host)!.hasNext());
    const final = unfinished ? undefined : visible.slice().reverse().find(host => !parts.get(host)!.hasNext());
    const text = unfinished?.querySelector("[data-lg-plan-next]")?.textContent ?? final?.querySelector("[data-lg-plan-last]")?.textContent ?? "";
    setLabels.forEach(setLabel => setLabel(text));
  }

  const observer = typeof MutationObserver === "undefined" ? undefined : new MutationObserver(update);
  // L1 can replace a bare button's children when its own picked value changes.
  for (const button of buttons) observer?.observe(button, { childList: true });
  for (const host of hosts) {
    const controls = parts.get(host);
    if (!controls) continue;
    controls.onSelect = update;
    // L1 owns the picked-value text in both button labels, including changes after an answer.
    for (const source of Array.from(host.querySelectorAll("[data-lg-plan-next], [data-lg-plan-last]"))) {
      observer?.observe(source, { childList: true, characterData: true, subtree: true });
    }
    // A section can still be hidden on entry (l3/client/slides.ts:386–394).
    for (let el: Element | null = host; el; el = el.parentElement) {
      observer?.observe(el, { attributes: true, attributeFilter: ["hidden", "inert"] });
    }
  }
  update();
  return () => {
    observer?.disconnect();
    for (const host of hosts) {
      const controls = parts.get(host);
      if (controls) delete controls.onSelect;
    }
    setLabels.forEach(setLabel => setLabel(""));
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
    hosts.forEach(host => parts.get(host)?.reset());
    entered.set(index, { hosts, leaveLabels: bindNextLabels(el, hosts) });
  },
  screenLeave(index) {
    entered.get(index)?.leaveLabels?.();
    entered.delete(index);
  },
  beforeNext(index) {
    // Like l3/client/slides.ts:406–411,460–467, a grouped page passes its anchor section.
    if (!entered.has(index)) return;
    for (const { hosts } of entered.values()) {
      for (const host of hosts) {
        if (host.getAttribute("data-lg-plan-through") !== "off" && !host.closest("[hidden], [inert]") && parts.get(host)?.advance()) return false;
      }
    }
  },
});
