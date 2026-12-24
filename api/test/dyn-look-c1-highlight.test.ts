// C1 · Highlight part: the settings of its number and its tiles are look values that draw what the old settings drew.
// The rows come from the generator with every rule mapped (generate.ts --candidates), so a rule is tested before its proof
// run lands it. The old side is the product's own drawing of the old field, not a copy of the rule.
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { renderHighlight } from "../src/public/leadgen/dynamic/highlight/render";
import { highlightAppearanceCss } from "../src/public/leadgen/dynamic/r6-p05/highlight-look";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { lookCss } from "../src/public/leadgen/look/css";
import { effectiveLook } from "../src/public/leadgen/look/project";
import type { Looks, RoleId } from "../src/public/leadgen/look/shape";

const { rows, faults } = generate(true);
const row = (control: string) => rows.find(r => r.control === `part-highlight/style/${control}`)!;
const node = (style: Record<string, unknown>) => ({ type: "BigNumber", question_id: "q_1", props: {
  number: { num: 150 }, label: "kg", tiles_under_number: [{ label: "Age", value: "42" }], look: "number_and_tiles", dyn: { highlight_style: style } } });
const look = (role: RoleId, style: Record<string, unknown>) =>
  effectiveLook(role, { rows: rows.filter(r => r.entry === "part-highlight"), old: { part: { node: node(style) } } } as never);
const drawn = (looks: Looks) => lookCss(".x", looks, { phone: 767, desktop: 1024 } as never, { partScope: ".x" });
/** The declarations the look writes on `selector`. */
const on = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1]!.includes(selector)).map(m => m[2]!.replaceAll("!important", "")).join(";");

it("the generator takes the rules", () => expect(faults).toEqual([]));

describe.each([
  ["number-size", "number_size", "large", "text.size", 32, "font-size:32px"],
  ["number-size", "number_size", "extra_large", "text.size", 40, "font-size:40px"],
  ["number-size", "number_size", "huge", "text.size", 48, "font-size:48px"],
  ["number-weight", "number_weight", "light", "text.weight", 300, "font-weight:300"],
  ["number-weight", "number_weight", "regular", "text.weight", 400, "font-weight:400"],
  ["number-weight", "number_weight", "semi_bold", "text.weight", 600, "font-weight:600"],
  ["number-weight", "number_weight", "bold", "text.weight", 700, "font-weight:700"],
  ["number-weight", "number_weight", "extra_bold", "text.weight", 800, "font-weight:800"],
  ["number-weight", "number_weight", "black", "text.weight", 900, "font-weight:900"],
])("%s: %s = %s", (control, field, stored, key, value, css) => {
  it("is a look value of the big number", () => {
    expect(row(control)).toMatchObject({ kind: "look", role: "big_number", look: [key] });
    expect(look("big_number", { [field]: stored })).toEqual({ [key]: value });
  });
  it("draws on the number, never on the tiles under it, as the old setting", () => {
    const sheet = drawn({ big_number: look("big_number", { [field]: stored }) });
    expect(on(sheet, "figure.lg-dyn-highlight > strong")).toContain(css);
    expect(on(sheet, "data-hl-tile-value")).toBe("");
  });
});

// Already mapped before this piece; the same rule holds: the old colour is drawn on the number line only.
it("number-colour draws on the number, never on the tiles under it", () => {
  expect(highlightAppearanceCss).toContain("[data-hl-number-colour] > .lg-dyn-highlight > strong {");
  const sheet = drawn({ big_number: look("big_number", { number_colour: "accent" }) });
  expect(on(sheet, "figure.lg-dyn-highlight > strong")).toContain("--lg-dyn-role-accent");
  expect(on(sheet, "data-hl-tile-value")).toBe("");
});

describe.each([["normal", "none", 0, "text-transform:none"], ["caps_spaced", "upper", "0.1em", "text-transform:uppercase"]])(
  "tile-labels = %s", (stored, textCase, spacing, css) => {
    it("is a look value of the helper text", () => {
      expect(row("tile-labels")).toMatchObject({ kind: "look", role: "helper_text", look: ["text.case", "text.letter_spacing"] });
      expect(look("helper_text", { tile_labels: stored })).toEqual({ "text.case": textCase, "text.letter_spacing": spacing });
    });
    it("draws on the tile's label", () => {
      const sheet = on(drawn({ helper_text: look("helper_text", { tile_labels: stored }) }), "[data-hl-tile-label]");
      expect(sheet).toContain(css);
      expect(sheet).toMatch(stored === "normal" ? /letter-spacing:(0(px)?|normal)/ : /letter-spacing:0?\.1em/);
    });
  });

it("the elements are the ones the part draws, and the old side is what the cases above say", () => {
  const html = renderHighlight(node({}) as never);
  expect(html).toMatch(/<figure class="lg-dyn-highlight"[^>]*><strong [^>]*><span data-hl-value/);
  expect(html).toContain("<div data-hl-tile-label>Age</div>");
  const attrs = (style: Record<string, unknown>) => dynOptionGroups().find(g => g.key === "highlight_style")!.serverAttrs!(style as never, node(style) as never);
  expect(["large", "extra_large", "huge"].map(s => attrs({ number_size: s }).style)).toEqual(["2rem", "2.5rem", "3rem"].map(v => `--lg-dyn-number-size:${v}`));
  expect(["light", "regular", "semi_bold", "bold", "extra_bold", "black"].map(s => attrs({ number_weight: s }).style)).toEqual([300, 400, 600, 700, 800, 900].map(v => `--lg-dyn-number-weight:${v}`));
});
