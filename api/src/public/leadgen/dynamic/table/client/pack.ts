import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import type { SpanMap, SpanText } from "../../l2/shared/types";
import { scheduleParts } from "../../l5/client/schedule";
import { EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";

declare const window: Window & {
  __LG_DYN__?: LgDynRuntime;
  [GLOBAL_TEXT]?: { fill(text: string, spans: SpanMap): string };
};

const revealAttribute = "data-lg-table-reveal";
const visits = new Map<number, () => void>();
const boundCells = new Map<Element, Required<SpanText>>();

function fillCell(cell: Required<SpanText>, element: Element): void {
  // When l1 boots later, its first lg:dyn-vars event fills the server-rendered placeholders.
  const filler = window[GLOBAL_TEXT];
  if (!filler) return;
  // Ranked-list position and count read the element being filled (l1/client/fill.ts).
  const vars = window.__LG_DYN__!.vars as ScopedVars;
  const previous = vars.at;
  vars.at = element;
  try {
    const text = filler.fill(cell.text, cell.spans);
    if (element.textContent !== text) element.textContent = text;
  } finally {
    vars.at = previous;
  }
}

function refillCells(): void {
  boundCells.forEach(fillCell);
}

function bindCells(rows: SpanText[][] | undefined, host: HTMLElement): void {
  if (!rows?.some(row => row.some(cell => cell.spans))) return;
  const body = host.querySelector(".lg-dyn-table tbody");
  if (!body) return;
  window.addEventListener(EVENT_DYN_VARS, refillCells);
  rows.forEach((row, i) => {
    const elements = body.children[i]?.children;
    row.forEach(({ text, spans }, column) => {
      const element = elements?.[column];
      if (!spans || !element) return;
      const cell = { text, spans };
      boundCells.set(element, cell);
      fillCell(cell, element);
    });
  });
}

function mountTable(comp: LgComponentConfig & { props?: { rows?: SpanText[][] } }, host: HTMLElement): boolean {
  if (comp.type !== "Table") return false;
  markRuleHost(comp, host);
  bindCells(comp.props?.rows, host);
  if (comp.props?.rows_appear === "one_by_one") host.setAttribute(revealAttribute, "");
  else host.removeAttribute(revealAttribute);
  return true;
}

function leave(index: number): void {
  visits.get(index)?.();
}

const hooks: Partial<LgDynHooks> = {
  boot() {
    if (boundCells.size) window.removeEventListener(EVENT_DYN_VARS, refillCells);
    boundCells.clear();
  },
  // Flat Table props take the runtime's renderComponent path. A Table with
  // option groups also receives decorateComponent during hydration.
  renderComponent: mountTable,
  decorateComponent: mountTable,
  screenEnter(index, _section, root) {
    leave(index);
    // Screen values change on navigation. Read them after l1 has entered the new screen.
    if (boundCells.size) void Promise.resolve().then(refillCells);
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
