// P07 M3 (WI-37): "Custom pair" opens the fields for the two units, and a person can type in them. In the real Studio, at 1280 and 390.
// Source: PLAN-P07 WI-37 changes how the rows sit, not what can be set. On 4192a550 (P07 M2) all of these fields can be reached.
// Red on e90b264f: inspector/layout.ts counts a row whose only input stands inside its label as empty and hides it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const FIELDS: Record<string, string[]> = {
  "part-number": ["First unit, the one saved", "Second unit", "1 stone ="],
  "part-choice": ["First unit", "Second unit"],
  "part-multi-select": ["First unit", "Second unit"],
};

describe("Units, Custom pair: its fields can be reached", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });

  for (const width of [1280, 390]) for (const [entry, names] of Object.entries(FIELDS)) {
    it(`${entry} at ${width}: ${names.map(n => n.replace("stone", "first unit")).join(", ")}`, async () => {
      const { page } = editor;
      await editor.open(entry, width);
      await editor.tab("Content");
      const panel = page.locator(`[data-insp-entry="${entry}"]`);
      // The units can stand in closed groups: a person opens them.
      for (const closed = panel.locator("details:not([open]) > summary:visible"); await closed.count(); ) await closed.first().click();
      await panel.locator("label:visible", { hasText: /^\s*Custom pair\s*$/ }).click();
      const seen: Record<string, string> = {};
      for (const [i, name] of names.entries()) {
        const field = panel.locator("label:visible").filter({ hasText: new RegExp(`^\\s*${name.replace(/ /g, "\\s+")}`) }).locator("input:is([type=text], [type=number]):visible"); // "Start in" has options of the same names
        const typed = ["stone", "feather", "12.5"][i]!;
        seen[name] = await field.fill(typed, { timeout: 3_000 }).then(() => field.inputValue({ timeout: 3_000 })).catch(() => "cannot be reached");
      }
      expect(seen).toEqual(Object.fromEntries(names.map((name, i) => [name, ["stone", "feather", "12.5"][i]])));
      expect(editor.errors).toEqual([]);
    }, 60_000);
  }
});
