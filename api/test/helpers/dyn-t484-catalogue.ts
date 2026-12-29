import type { Page } from "playwright";
import type { CatalogueControl, CatalogueEntry } from "../../src/admin/leadgen/inspector/types";
import { sample, typeMap, type Data } from "./catalogue-edits";

export function controls(rows: readonly CatalogueControl[]): CatalogueControl[] {
  return rows.flatMap(row => [row, ...controls(row.items ?? [])]);
}

// dyn-r7-catalogue-studio opens inspector entries via populate. Use the same
// sample records as the catalogue storage tests for part-specific widgets.
export async function comparePanel(page: Page, entry: CatalogueEntry) {
  const key = Object.keys(typeMap).find(key => typeMap[key] === entry.id);
  const record = key ? sample(key, entry.id) : {};
  return page.evaluate(({ id, record, owner, expected, tabs }) => {
    (window as Data).__LG_INSPECTOR__.populate(id, record, { owner }, true);
    const panel = document.querySelector<HTMLElement>(`[data-insp-entry="${id}"]`)!;
    const failures: string[] = [];
    const label = (el?: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
    const shown = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>("[data-insp-tab-btn]")];
    const names = buttons.filter(shown).map(label);
    if (tabs.length > 1 && names.join("|") !== tabs.join("|"))
      failures.push(`tabs [${names}] expected [${tabs}]`);
    const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
    for (const tab of tabs) {
      buttons.find(b => b.dataset.inspTabBtn === tab)?.click();
      const pane = [...panel.querySelectorAll<HTMLElement>("[data-insp-tab]")].find(p => p.dataset.inspTab === tab);
      if (!pane || !shown(pane)) {
        failures.push(`selected ${tab}, expected visible pane`);
        continue;
      }
      for (const group of pane.querySelectorAll<HTMLDetailsElement>("details")) {
        if (!group.open) group.querySelector("summary")?.click();
      }
      const fields = [...pane.querySelectorAll<HTMLElement>("[data-insp-control],[data-insp-group]")];
      const fieldId = (el: HTMLElement) => el.dataset.inspControl ?? el.dataset.inspGroup!;
      const rows = expected.filter(row => row.tab === tab);
      const order = fields.filter(shown).map(fieldId);
      if (!same(order, rows.map(row => row.id))) failures.push(`${tab} order or contents differ (${order.length} visible, expected ${rows.length})`);
      for (const row of rows) {
        const el = fields.find(f => fieldId(f) === row.id);
        if (!el || !shown(el)) {
          failures.push(`${tab} missing ${row.label || row.id}`);
          continue;
        }
        const groups: string[] = [];
        for (let p = el.parentElement; p && p !== pane; p = p.parentElement)
          if (p.matches("[data-insp-group]")) groups.unshift(label(p.querySelector("summary")));
        const caption = label(el.querySelector("summary,.form-label")) || label(el);
        if (!same(groups, row.groupPath) || caption !== row.label)
          failures.push(`${tab} saw ${groups}/${caption.slice(0, 60)}, expected ${row.groupPath}/${row.label}`);
        if (row.options) {
          const options = [...el.querySelectorAll<HTMLElement>("[data-insp-option],[data-insp-action],option")]
            .filter(o => o.tagName === "OPTION" ? !o.hidden : shown(o)).map(label);
          const wanted = row.options.map(o => o.label);
          if (!same(options, wanted)) failures.push(`${row.id} options [${options}] expected [${wanted}]`);
        }
      }
    }
    buttons[0]?.click();
    return failures;
  }, { id: entry.id, owner: entry.kind, record, expected: controls(entry.controls), tabs: entry.tabs });
}
