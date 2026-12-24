import { expect, it } from "vitest";
import { b3Setup, openQuoteEditor, type Editor } from "./helpers/dyn-look-b3";

const sentence = "This setting belongs to a saved theme. Assign a saved theme to this funnel on its Themes tab to change it.";
// Settings a funnel's own theme can't hold are refused by name (S0, REQUESTS line 4131 (2)); the rest keep the sentence above.
const labels: Record<string, string> = {
  "controls.button_size": "Size", "controls.field_height": "Field height", "controls.field_look": "Field look",
  "controls.field_label": "Label", "typography.headline_weight": "Heading weight",
  "typography.base_px": "Body text size, exact", "typography.headline_px": "Heading size, exact",
  "typography.line_height": "Line height", "typography.small_labels": "Small labels",
};
const refusal = (path: string) => labels[path] ? `To set ${labels[path]}, give this funnel a saved theme first (Themes tab).` : sentence;
const palette = { version: 1, palette: { text_primary: "#623187" } };
const rows = {
  "controls.button_size": "part-defaults/buttons/size",
  "controls.field_height": "part-defaults/fields/field-height",
  "controls.field_look": "part-defaults/fields/field-look",
  "controls.field_label": "part-defaults/fields/label",
  "controls.field_focus_role": "part-defaults/fields/focus-colour",
  "typography.headline_weight": "theme-fonts/fonts/heading-weight",
  "typography.base_px": "theme-fonts/sizes/body-text-size-exact",
  "typography.headline_px": "theme-fonts/sizes/heading-size-exact",
  "typography.line_height": "theme-fonts/sizes/line-height",
  "typography.small_labels": "theme-fonts/sizes/small-labels",
  "roles.card": "theme-popups/pop-up-frame/panel-colour",
};
const size = "theme-fonts/sizes/body-text-size";

async function open(initial?: typeof palette | null) {
  const h = await b3Setup();
  function reset() {
    h.reset();
    if (initial !== undefined) h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?")
      .run(initial && JSON.stringify(initial), h.a.id);
  }
  reset();
  const editor = await openQuoteEditor({ ...h, reset });
  return { editor, stored: () => h.themeJson(h.a), themeId: h.themeId };
}

async function edit(editor: Editor, id: string) {
  editor.inspector.screens.open(id.split("/")[0]!);
  await editor.settle();
  const row = editor.document.querySelector(`[data-insp-control="${id}"]`)!;
  const option = row.querySelectorAll("[data-insp-option]").find(n => !n.disabled &&
    n.getAttribute("aria-pressed") !== "true" && n.getAttribute("data-insp-option") !== "Theme default");
  if (option) option.click();
  else {
    const input = row.querySelector("select") ?? row.querySelector("input")!;
    input.value = id.endsWith("focus-colour") ? "accent" : id.endsWith("panel-colour") ?
      input.querySelectorAll("option").find(o => o.value && o.value !== input.value)!.value :
      id.endsWith("heading-size-exact") ? "32" : "18";
    input.fire("input");
    input.fire("change");
  }
  await editor.settle();
}

async function blocked(initial: typeof palette | null, path: keyof typeof rows) {
  const { editor, stored } = await open(initial);
  await edit(editor, rows[path]);
  const pending = () => editor.inspector.collectOwners().flatMap(o => o.paths).sort();
  const edits = pending();
  expect(edits).toEqual([path]);
  const result = await editor.inspector.saveOwners();
  await editor.settle();
  expect(result.failed.map(f => f.message)).toEqual([refusal(path)]);
  expect(editor.writes()).toHaveLength(0);
  expect(pending()).toEqual(edits);
  expect(stored()).toEqual(initial);
}

for (const initial of [null, palette]) {
  for (const path of Object.keys(rows) as (keyof typeof rows)[]) {
    it(`explains ${path} with ${initial ? "own palette" : "no theme"}`, () => blocked(initial, path));
  }
}

// The funnel saves its own sizes independently of the saved-theme field height.
it("stores body and heading sizes across saves while field height stays pending", async () => {
  const { editor, stored } = await open(palette);
  await edit(editor, size);
  await edit(editor, rows["controls.field_height"]);

  // What is allowed is stored, the rest stays pending, and the message names both (S0, REQUESTS line 4131 (2)).
  async function save(typography: Record<string, string>, saved: string) {
    const before = editor.writes().length;
    const result = await editor.inspector.saveOwners();
    await editor.settle();
    const theme = { ...palette, typography };
    expect(stored()).toEqual(theme);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.message).toContain(`Saved: ${saved}. Not saved: Field height.`);
    expect(editor.writes().slice(before).map(w => w.body)).toEqual([{ theme_json: theme }]);
    expect(editor.inspector.collectOwners().flatMap(o => o.paths)).toEqual(["controls.field_height"]);
  }

  await save({ size: "s" }, "Body text size");
  await edit(editor, "theme-fonts/sizes/heading-size");
  await save({ size: "s", display_size: "m" }, "Heading size");
});

it("stores body size on the funnel", async () => {
  const { editor, stored } = await open(palette);
  await edit(editor, size);
  expect((await editor.inspector.saveOwners()).failed).toEqual([]);
  expect(stored()).toEqual({ ...palette, typography: { size: "s" } });
});

it("stores field height beside a saved theme", async () => {
  const { editor, stored, themeId } = await open();
  await edit(editor, rows["controls.field_height"]);
  expect((await editor.inspector.saveOwners()).failed).toEqual([]);
  expect(stored()).toEqual({ theme_id: themeId, controls: { field_height: "small" } });
});
