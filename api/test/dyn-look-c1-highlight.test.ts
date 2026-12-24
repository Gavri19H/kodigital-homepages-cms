// C1 · Highlight part: the size and weight of its number are look values that draw what the old settings drew.
// The rows come from the generator with every rule mapped (generate.ts --candidates), so a rule is tested before its proof
// run lands it. The old side is the product's own drawing of the old field, not a copy of the rule.
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { renderHighlight } from "../src/public/leadgen/dynamic/highlight/render";
import { highlightAppearanceCss } from "../src/public/leadgen/dynamic/r6-p05/highlight-look";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { lookCss } from "../src/public/leadgen/look/css";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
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

// Settings are pressed one after another on parts that already hold others: the cases a one-setting test cannot see.
describe("pressed on a part that holds other settings", () => {
  const press = (part: unknown, control: string, value: unknown) => {
    const plan = planLookSave({ scope: "part", targetId: "s", rows, control: { id: `part-highlight/style/${control}`, value },
      current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
    return (lookSaveRequests(plan)[0]!.body as any).content_json.components[0];
  };
  const full = node({ number_size: "large", number_size_px: 22, number_weight: "bold", tile_labels: "normal" });
  it("the exact size wins over the named one while both are stored, as the old setting", () => {
    expect(look("big_number", { number_size: "huge", number_size_px: 72 })).toEqual({ "text.size": 72 });
  });
  it.each([["number-size", "huge", 48], ["exact-number-size", 72, 72]])("%s: the last size pressed is the only one left", (control, value, px) => {
    const saved = press(full, control as string, value);
    expect(saved.look).toEqual({ big_number: { "text.size": px } });
    expect(saved.props.dyn.highlight_style).toEqual({ number_weight: "bold", tile_labels: "normal" });
  });
  it("named, exact, named again: each press replaces the one before", () => {
    const sizes: unknown[] = [];
    let part: unknown = full;
    for (const [control, value] of [["number-size", "huge"], ["exact-number-size", 72], ["number-size", "large"]] as const) {
      part = press(part, control, value);
      sizes.push((part as any).look.big_number["text.size"]);
    }
    expect(sizes).toEqual([48, 72, 32]);
  });
  it("the weight leaves both sizes alone, and cleared again nothing of it stays", () => {
    const saved = press(full, "number-weight", "black");
    expect(saved.look).toEqual({ big_number: { "text.weight": 900 } });
    expect(saved.props.dyn.highlight_style).toEqual({ number_size: "large", number_size_px: 22, tile_labels: "normal" });
    expect(press(saved, "number-weight", null).look).toBeUndefined();
  });
});

it("the elements are the ones the part draws, and the old side is what the cases above say", () => {
  const html = renderHighlight(node({}) as never);
  expect(html).toMatch(/<figure class="lg-dyn-highlight"[^>]*><strong [^>]*><span data-hl-value/);
  const attrs = (style: Record<string, unknown>) => dynOptionGroups().find(g => g.key === "highlight_style")!.serverAttrs!(style as never, node(style) as never);
  expect(["large", "extra_large", "huge"].map(s => attrs({ number_size: s }).style)).toEqual(["2rem", "2.5rem", "3rem"].map(v => `--lg-dyn-number-size:${v}`));
  expect(["light", "regular", "semi_bold", "bold", "extra_bold", "black"].map(s => attrs({ number_weight: s }).style)).toEqual([300, 400, 600, 700, 800, 900].map(v => `--lg-dyn-number-weight:${v}`));
});

// One value behind two controls: with only one of them mapped, its look would hide what the other still stores.
it.each([["part-highlight", ["number-size", "exact-number-size"]], ["part-legal", ["links", "link-colour"]]])("%s: %j are mapped together or not at all", (entry, controls) => {
  const kinds = controls.map(c => rowsFor(entry).find(r => r.control === `${entry}/style/${c}`)!.kind);
  expect(new Set(kinds).size, kinds.join(", ")).toBe(1);
});
