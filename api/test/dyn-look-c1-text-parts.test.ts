// C1 · Text parts whose settings need the shape's new options: the Highlight's look, label place, tile layout and tiles per
// row, the Legal line's links and the Sub-headline's look. Rows as in dyn-look-c1-highlight.test.ts (every rule mapped).
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { renderHighlight } from "../src/public/leadgen/dynamic/highlight/render";
import { highlightCss } from "../src/public/leadgen/dynamic/highlight/client/css";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import "../src/public/leadgen/serve";
import { lookCss } from "../src/public/leadgen/look/css";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { validateLook, type Looks, type RoleId } from "../src/public/leadgen/look/shape";

const { rows, faults } = generate(true);
type Node = { type: string; question_id: string; props: Record<string, any> };
const of = (entry: string) => rows.filter(r => r.entry === entry);
const look = (entry: string, role: RoleId, node: Node) => effectiveLook(role, { rows: of(entry), old: { part: { node } } } as never);
const drawn = (looks: Looks) => lookCss(".x", looks, { phone: 767, desktop: 1024 } as never, { partScope: ".x" });
const on = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1]!.includes(selector)).map(m => m[2]!.replaceAll("!important", "")).join(";");
const group = (key: string) => dynOptionGroups().find(g => g.key === key)!;

const highlight = (props: Record<string, unknown> = {}): Node => ({ type: "BigNumber", question_id: "q_1", props: {
  number: { num: 150 }, label: "kg", tiles_under_number: [{ label: "Age", value: "42" }, { label: "Goal", value: "70" }], ...props } });

it("the generator takes the rules", () => expect(faults).toEqual([]));

describe("Highlight: a choice kept as a look value draws the old setting's page", () => {
  const at = (path: string, value: unknown) => path === "label_position"
    ? highlight({ dyn: { highlight_style: { label_position: value } } }) : highlight({ [path]: value });
  it.each([
    ...["plain", "card", "soft_tint", "circle", "solid_panel", "tiles_row", "number_and_tiles"].map(v => ["look", v, "highlight", v]),
    ...["value_over_label", "label_above_value_icon"].map(v => ["inside_tile", v, "helper_text", v]),
    ...["under", "above", "beside"].map(v => ["label_position", v, "big_number", "label_" + v]),
  ])("%s = %s", (path, stored, role, variant) => {
    const old = at(path!, stored);
    const looks = { [role!]: look("part-highlight", role!, old) };
    expect(looks).toEqual({ [role!]: { "place.variant": variant } });
    expect(validateLook(looks, "part")).toEqual([]);
    // Kept as a look only, the part the renderer gets is the old one again: same markup, same attributes.
    const read = markupRecord(highlight(), looks, of("part-highlight"));
    expect(read).toEqual(old);
    expect(renderHighlight(read as never)).toBe(renderHighlight(old as never));
    // The look wins over another choice still stored in the old field.
    const other = at(path!, path === "look" ? (stored === "card" ? "circle" : "card") : path === "inside_tile"
      ? (stored === "value_over_label" ? "label_above_value_icon" : "value_over_label") : stored === "above" ? "beside" : "above");
    expect(renderHighlight(markupRecord(other, looks, of("part-highlight")) as never)).toBe(renderHighlight(old as never));
  });

  it.each([1, 2, 3, 4])("tiles per row = %i", count => {
    const value = look("part-highlight", "highlight", highlight({ look: "tiles_row", tiles_per_row: count }));
    expect(value).toEqual({ "place.variant": "tiles_row", "place.columns": count });
    expect(highlightCss()).toContain(`[data-hl-tiles="${count}"] [data-hl-tile-row] {\n  grid-template-columns: repeat(${count}, minmax(0, 1fr));`);
    const css = drawn({ highlight: { "place.columns": count } });
    expect(on(css, "[data-hl-tile-row]")).toBe(`grid-template-columns:repeat(${count},minmax(0,1fr))`);
    // In this part it reaches the tile row only (the role's other elements are words inside text parts).
    expect([...css.matchAll(/([^{}]+)\{/g)].filter(m => m[1]!.includes("lg-dyn-highlight")).map(m => m[1]!.includes("[data-hl-tile-row]"))).toEqual([true]);
  });
});

describe("Highlight: panel colour", () => {
  const panel = (colour: string, kind = "solid_panel") => highlight({ look: kind, panel_colour: colour });
  it.each(["accent", "card_background", "own_1b3a5c", "own_f5f5f5"])("%s: the fill, with a text colour that reads on it", colour => {
    const { "place.variant": _, ...value } = look("part-highlight", "highlight", panel(colour));
    const own = colour.startsWith("own_") ? "#" + colour.slice(4) : colour;
    expect(value).toEqual({ "box.fill.colour": own, "text.colour": "auto" });
    expect(validateLook({ highlight: value }, "part")).toEqual([]);
    const css = on(drawn({ highlight: value as never }), "[data-hl-look=solid_panel]").toLowerCase();
    // The old box says the same fill and, for an own colour, the same black or white.
    const old = /<figure [^>]*style="([^"]*)"/.exec(renderHighlight(panel(colour) as never))![1]!.toLowerCase();
    if (colour.startsWith("own_")) {
      expect(old).toContain("background-color:#" + colour.slice(4));
      expect(css).toContain("background-color:#" + colour.slice(4));
      const ink = /;color:(#\w+)$/.exec(old)![1]!;
      expect(css).toContain("color:" + ink);
    } else {
      expect(old).toContain(`--lg-dyn-role-${colour}`);
      expect(css).toContain(`background-color:var(--lg-dyn-role-${colour}`);
      expect(css).toContain(`color:var(--lg-dyn-ink-on-${colour}`);
    }
  });
  it("is not drawn on another look, as before", () => {
    expect(renderHighlight(panel("accent", "card") as never)).not.toContain("role-accent");
    const css = drawn({ highlight: { "box.fill.colour": "accent", "text.colour": "auto" } });
    expect([...css.matchAll(/([^{}]+)\{/g)].filter(m => m[1]!.includes("lg-dyn-highlight")).every(m => m[1]!.includes("[data-hl-look=solid_panel]"))).toBe(true);
  });
});

describe("Legal line: its links", () => {
  const legal = (value: Record<string, unknown>): Node => ({ type: "LegalNote", question_id: "q_2", props: { html: "See <a href=\"/terms\">terms</a>", dyn: { legal: value } } });
  const LINKS = ["div.lg-legal a", "div.lg-legal .lg-legal-link", "div.lg-legal [data-l2-link]"];
  it.each(["brand_primary", "accent"])("colour %s: on the three kinds of link, never on the note", colour => {
    expect(look("part-legal", "link", legal({ link_colour: colour }))).toEqual({ "text.colour": colour });
    const css = drawn({ link: { "text.colour": colour } });
    for (const link of LINKS) expect(on(css, link)).toContain(`color:var(--lg-dyn-role-${colour}`);
    expect(css).not.toMatch(/div\.lg-legal\{/);
    expect(look("part-legal", "legal_text", legal({ link_colour: colour }))).toEqual({});
  });
  it("no underline", () => {
    expect(look("part-legal", "link", legal({ decoration: "none" }))).toEqual({ "text.decoration": "none" });
    const css = drawn({ link: { "text.decoration": "none" } });
    for (const link of LINKS) expect(on(css, link)).toBe("text-decoration-line:none");
  });
});

describe("Sub-headline: its look", () => {
  const sub = (value: string): Node => ({ type: "Subheadline", question_id: "q_3", props: { dyn: { text_look: { look: value } } } });
  const oldStyle = (value: string) => String(group("text_look").serverAttrs!(group("text_look").project!({ look: value } as never, sub(value) as never) as never, sub(value) as never)?.style ?? "");
  it.each([
    ["plain", {}, []],
    ["small_caps", { "text.case": "small_caps", "text.weight": 600, "text.letter_spacing": "0.1em" }, ["font-variant-caps:all-small-caps", "font-weight:600", "letter-spacing:.1em"]],
    ["strong", { "text.colour": "text_primary", "text.weight": 600 }, ["color:var(--lg-dyn-role-text_primary)", "font-weight:600"]],
  ])("%s", (stored, value, css) => {
    expect(look("part-subheadline", "sub_line", sub(stored))).toEqual(value);
    const now = on(drawn({ sub_line: value as never }), "p.lg-subheadline").replace("letter-spacing:0.1em", "letter-spacing:.1em");
    for (const declaration of css) { expect(oldStyle(stored)).toContain(declaration); expect(now).toContain(declaration); }
  });
});
