import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { scheduleParts } from "../../l5/client/schedule";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

const revealAttribute = "data-lg-table-reveal";
const visits = new Map<number, () => void>();

function mountTable(comp: LgComponentConfig, host: HTMLElement): boolean {
  if (comp.type !== "Table") return false;
  markRuleHost(comp, host);
  if (comp.props?.rows_appear === "one_by_one") host.setAttribute(revealAttribute, "");
  else host.removeAttribute(revealAttribute);
  return true;
}

function leave(index: number): void {
  visits.get(index)?.();
}

const hooks: Partial<LgDynHooks> = {
  // Flat Table props take the runtime's renderComponent path. A Table with
  // option groups also receives decorateComponent during hydration.
  renderComponent: mountTable,
  decorateComponent: mountTable,
  screenEnter(index, _section, root) {
    leave(index);
    const tables = root.querySelectorAll<HTMLElement>(`[data-lg-dyn="Table"][${revealAttribute}]`);
    if (!tables.length || typeof matchMedia !== "function") return;

    // Match l5/client/motion.ts:155–166 (including a preference change)
    // and :178–180 for the theme's entry duration.
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    const theme = getComputedStyle(document.documentElement);
    const ms = parseFloat(theme.getPropertyValue("--lg-dyn-motion-ms"));
    const duration = ms >= 0 ? ms : 400;
    if (duration === 0) return;
    const easing = theme.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out";

    const animations: Animation[] = [];
    for (const table of Array.from(tables)) {
      const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>(".lg-dyn-table tbody tr"));
      const schedule = scheduleParts(rows.map((_, i) => ({
        id: String(i), start: "after_prev", enter: "fade", delay: 0,
      })), duration);
      rows.forEach((row, i) => {
        if (!row.animate) return;
        const delay = Math.round(schedule[i]!.start! * 1000);
        // Only the animation hides a waiting row. After it ends or is
        // cancelled the browser displays the original server-rendered row.
        animations.push(row.animate([{ opacity: 0 }, { opacity: 1 }], { delay, duration, easing, fill: "backwards" }));
      });
    }
    if (!animations.length) return;
    const cancel = () => {
      for (const animation of animations) animation.cancel();
      reduced.removeEventListener("change", cancel);
      visits.delete(index);
    };
    visits.set(index, cancel);
    reduced.addEventListener("change", cancel, { once: true });
  },
  screenLeave: leave,
};

if (typeof window !== "undefined" && window.__LG_DYN__) window.__LG_DYN__.register("table", hooks);
