// The same save and rendering boundary as dyn-look-s9-custom-css.
import { describe, expect, it } from "vitest";
import { sanitizeCustomCss } from "../src/public/leadgen/dynamic/looks-css/sanitize";
import { customStylingExtra } from "../src/public/leadgen/dynamic/looks-css";

describe("piece 1", () => {
  it("T433.2-11 P08:R7-261 refuse a comment opener inside a theme value", () => {
    const scope = ":is(#lg-funnel-root,.lg-preview)";
    const input = '.title{font-family:"a/*b"}';
    expect(sanitizeCustomCss('.title{font-family:"ab"}', scope)).toHaveProperty("css");
    const result = sanitizeCustomCss(input, scope);
    expect.soft("issues" in result, "Save custom CSS with /* inside quotes accepted the value, expected refusal").toBe(true);
    expect.soft(customStylingExtra.css(input, scope), "Rendering stored /* must emit no custom rule").toBe("");
  });
});

// The nineteen named defaults, not the number of entries in funnel-look-roles.json.
// Same quote editor, bindings, save and real router as dyn-look-p01-theme-sentence.
import { b3Setup, openQuoteEditor } from "./helpers/dyn-look-b3";
const defaults = ['buttons/background', 'buttons/corners', 'buttons/exact-sizes/border-thickness', 'buttons/exact-sizes/corner-radius', 'buttons/exact-sizes/height', 'buttons/exact-sizes/padding', 'buttons/exact-sizes/space-between', 'buttons/height', 'buttons/letters', 'buttons/size', 'buttons/text', 'cards/background', 'cards/border', 'cards/corners', 'cards/exact-sizes/border-thickness', 'cards/exact-sizes/corner-radius', 'cards/exact-sizes/margin', 'cards/exact-sizes/padding', 'fields/field-height'];
describe("piece 14", () => {
  for (const path of defaults) it("T433.1-2 order:184 " + path, async () => {
    const h = await b3Setup();
    h.reset();
    const editor = await openQuoteEditor(h);
    editor.inspector.screens.open("part-defaults");
    await editor.settle();
    const row = editor.document.querySelector('[data-insp-control="part-defaults/' + path + '"]')!;
    const option = row.querySelectorAll("[data-insp-option]").find(n => !n.disabled &&
      n.getAttribute("aria-pressed") !== "true" && n.getAttribute("data-insp-option") !== "Theme default");
    if (option) option.click();
    else {
      const select = row.querySelector("select");
      const input = select ?? row.querySelector("input")!;
      input.value = select ? select.querySelectorAll("option").find(o => o.value && o.value !== select.value)!.value :
        path.endsWith("height") ? "73" : path.endsWith("thickness") ? "3" : "19";
      input.fire("input");
      input.fire("change");
    }
    await editor.settle();
    const pending = () => editor.inspector.collectOwners().flatMap(o => o.paths);
    expect(pending().length, "Edit " + path + " should dirty the setting").toBeGreaterThan(0);
    const result = await editor.inspector.saveOwners();
    await editor.settle();
    expect(pending(), "Save " + path + " left pending edits " + JSON.stringify(result)).toEqual([]);
    expect(h.themesNow() !== h.themesJson || JSON.stringify(h.themeJson(h.a)) !== JSON.stringify(JSON.parse(h.stored.a)),
      "Save " + path + " left both funnel and saved theme unchanged").toBe(true);
  }, 120_000);
});
