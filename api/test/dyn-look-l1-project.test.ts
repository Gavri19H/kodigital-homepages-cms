// L1 (S2-3.3): the stored-value projector look/project.ts — effectiveLook and lookSources (draw-api v1 §2–§4, §6).
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// Pure tables over synthetic rows (no real mapping row is mapped yet): precedence part > funnel's own > saved theme for
// every pair of levels, new key and old field (D9 = funnel's own over the saved theme); the new key beats the old
// field at the same level; old fields projected through value / preset (stored value → options) / valueMap'd value /
// desktop / state / motion rows; the binding owners each level holds; quote-area owners and empty paths ignored;
// invalid values dropped; lookSources reports the same keys and where each came from.
// `planted`: a projector copy that puts the saved theme above the funnel's own is caught by the D9 precedence cases; a
// copy that ignores old fields is caught by every "old field projects" case.
import { describe, expect, it } from "vitest";
import { effectiveLook, lookSources, type LookSource, type StoredLooks } from "../src/public/leadgen/look/index";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import type { LookScope, LookValues } from "../src/public/leadgen/look/shape";

const ROLE = "answer_card";
const FILL = "box.fill.colour";

function row(control: string, owner: string, path: string, look: string[], more: Partial<MapRow> = {}): MapRow {
  return {
    control: `t/style/${control}`, entry: "part-choice", binding: { owner, path, valueMap: [] }, kind: "look",
    look_kind: "value", role: ROLE, look, options: {}, desktop: false, why: "", owner: "S2", ...more,
  };
}
const vm = (...pairs: [string, unknown, string?][]) => pairs.map(([option, stored, path]) => path ? { option, stored, path } : { option, stored });
const withMap = (r: MapRow, valueMap: MapRow["binding"]["valueMap"]): MapRow => ({ ...r, binding: { ...r.binding, valueMap } });

const ROWS: MapRow[] = [
  row("fill", "part", "props.dyn.card_look.fill", [FILL]),
  withMap(row("corners", "part", "design_overrides.corners", ["box.corners.all"], {
    look_kind: "preset", options: { sharp: { "box.corners.all": 0 }, rounded: { "box.corners.all": 12 }, huge: { "box.corners.all": 5000 } },
  }), vm(["Square", "sharp"], ["Rounded", "rounded"], ["Huge", "huge"])),
  row("corner-px", "part", "design_overrides.corner_px", ["box.corners.all"]),
  withMap(row("align", "part", "props.dyn.card_look.align", ["text.align"]), vm(["Left", "left"], ["Centre", "center"])),
  withMap(row("border", "part", "props.dyn.card_look.border", ["box.border.width"], {
    options: { thin: { "box.border.width": 1 }, thick: { "box.border.width": 4 } },
  }), vm(["Thin", "thin"], ["Thick", "thick"])),
  withMap(row("raised", "part", "props.dyn.card_look.raised", ["box.shadow.blur"], {
    look_kind: "preset", options: { true: { "box.shadow.blur": 12 } },
  }), vm(["Raised", true])),
  withMap(row("corner-tl", "part", "props.dyn.card_look.radius_px", ["box.corners.tl"], {
    options: { soft: { "box.corners.tl": 8 } },
  }), vm(["Soft", "soft", "props.dyn.card_look.corners"])),
  row("desktop-pad", "part", "design_overrides.desktop.pad", ["box.pad.top"], { desktop: true }),
  row("picked-fill", "part", "props.dyn.card_look.picked_fill", ["state.picked.fill"], { look_kind: "state" }),
  row("enter-ms", "part", "props.dyn.card_look.enter_ms", ["motion.in.duration_ms"], { look_kind: "motion" }),
  row("fill2", "section", "dyn.card.fill2", ["box.fill.colour2"], { entry: "part-card" }),
  row("frame-fill", "frame", "cards.fill", [FILL], { entry: "theme-frame" }),
  row("border-role", "funnel-theme", "card_defaults.border_role", ["box.border.colour"], { entry: "part-defaults" }),
  row("theme-fill", "theme", "dyn.card_look.fill", [FILL], { entry: "part-defaults" }),
  row("shadow-colour", "theme", "controls.card_shadow", ["box.shadow.colour"], { entry: "part-defaults" }),
  row("quote-fill", "quote-area:progress", "quote.fill", ["box.overlay.colour"], { entry: "theme-progress" }),
  withMap(row("no-path", "part", "", ["box.overlay.colour"]), vm(["Dark", "#333333", "props.dyn.card_look.overlay"])),
  row("headline-colour", "part", "props.dyn.headline.colour", ["text.colour"], { role: "headline" }),
  row("blank", "part", "props.dyn.card_look.blank", ["box.overlay.colour"], { kind: "", look_kind: "" }),
];

type Form = "new" | "old";
interface Case { name: string; src: StoredLooks; want: LookValues; sources: Record<string, LookSource> }
type Projector = (role: string, src: StoredLooks) => LookValues;

const looks = (values: LookValues) => ({ [ROLE]: values });
const src = (s: Omit<StoredLooks, "rows">): StoredLooks => ({ ...s, rows: ROWS });
const node = (cardLook: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ props: { dyn: { card_look: cardLook } }, ...extra });
const oldOf = (control: string, level: LookScope): LookSource => ({ from: "old", level, control: `t/style/${control}` });

/** The fill colour each level supplies in the precedence matrix, as a new key or an old field. */
const COLOUR: Record<LookScope, Record<Form, string>> = {
  part: { new: "#000001", old: "#000002" }, funnel: { new: "#000003", old: "#000004" }, theme: { new: "#000005", old: "#000006" },
};
const OLD_FILL: Record<LookScope, { control: string; at: (v: string) => StoredLooks["old"] }> = {
  part: { control: "fill", at: v => ({ part: { node: node({ fill: v }) } }) },
  funnel: { control: "frame-fill", at: v => ({ funnel: { frame: { cards: { fill: v } } } }) },
  theme: { control: "theme-fill", at: v => ({ theme: { theme: { dyn: { card_look: { fill: v } } } } }) },
};
const NEW_AT: Record<LookScope, keyof StoredLooks> = { part: "node", funnel: "funnelTheme", theme: "savedTheme" };

/** One level's fill as a new key or an old field (merged into `s`). */
function put(s: Omit<StoredLooks, "rows">, level: LookScope, form: Form): Omit<StoredLooks, "rows"> {
  const v = COLOUR[level][form];
  if (form === "new") return { ...s, [NEW_AT[level]]: looks({ [FILL]: v }) };
  return { ...s, old: { ...s.old, ...OLD_FILL[level].at(v) } };
}
const sourceOf = (level: LookScope, form: Form): LookSource => form === "new" ? { from: level } : oldOf(OLD_FILL[level].control, level);

const LEVEL_NAME: Record<LookScope, string> = { part: "part", funnel: "funnel's own", theme: "saved theme" };
const PAIRS: [LookScope, LookScope][] = [["part", "funnel"], ["part", "theme"], ["funnel", "theme"]];
const FORMS: [Form, Form][] = [["new", "new"], ["new", "old"], ["old", "new"], ["old", "old"]];

const PRECEDENCE: Case[] = PAIRS.flatMap(([hi, lo]) => FORMS.map(([hf, lf]): Case => ({
  name: `${hi === "funnel" && lo === "theme" ? "D9 " : ""}precedence: ${LEVEL_NAME[hi]} ${hf === "new" ? "new key" : "old field"} beats ${LEVEL_NAME[lo]} ${lf === "new" ? "new key" : "old field"}`,
  src: src(put(put({}, lo, lf), hi, hf)),
  want: { [FILL]: COLOUR[hi][hf] },
  sources: { [FILL]: sourceOf(hi, hf) },
})));

const SAME_LEVEL: Case[] = (["part", "funnel", "theme"] as const).map(level => ({
  name: `new key beats old field at the same level: ${LEVEL_NAME[level]}`,
  src: src(put(put({}, level, "old"), level, "new")),
  want: { [FILL]: COLOUR[level].new },
  sources: { [FILL]: { from: level } },
}));

const part = (n: unknown, section?: unknown): StoredLooks => src({ old: { part: { node: n, ...(section ? { section } : {}) } } });

const PROJECTS: Case[] = [
  { name: "old field projects: value row copies the stored value", src: part(node({ fill: "#123456" })),
    want: { [FILL]: "#123456" }, sources: { [FILL]: oldOf("fill", "part") } },
  { name: "old field projects: preset row applies options[<stored value>]", src: part({ design_overrides: { corners: "rounded" } }),
    want: { "box.corners.all": 12 }, sources: { "box.corners.all": oldOf("corners", "part") } },
  { name: "old field projects: valueMap'd value row copies the stored value, not the option label", src: part(node({ align: "center" })),
    want: { "text.align": "center" }, sources: { "text.align": oldOf("align", "part") } },
  { name: "old field projects: valueMap'd value row with options[<stored value>]", src: part(node({ border: "thick" })),
    want: { "box.border.width": 4 }, sources: { "box.border.width": oldOf("border", "part") } },
  { name: "old field projects: a non-string stored value is keyed by its JSON text", src: part(node({ raised: true })),
    want: { "box.shadow.blur": 12 }, sources: { "box.shadow.blur": oldOf("raised", "part") } },
  { name: "old field projects: an option kept at its own path (C6)", src: part(node({ corners: "soft" })),
    want: { "box.corners.tl": 8 }, sources: { "box.corners.tl": oldOf("corner-tl", "part") } },
  { name: "X64 (a): a pathless row reads through its option's own path", src: part(node({ overlay: "#333333" })),
    want: { "box.overlay.colour": "#333333" }, sources: { "box.overlay.colour": oldOf("no-path", "part") } },
  { name: "old field projects: the binding path wins over an option's own path", src: part(node({ corners: "soft", radius_px: 20 })),
    want: { "box.corners.tl": 20 }, sources: { "box.corners.tl": oldOf("corner-tl", "part") } },
  { name: "old field projects: desktop row writes <key>@desktop", src: part({ design_overrides: { desktop: { pad: 24 } } }),
    want: { "box.pad.top@desktop": 24 }, sources: { "box.pad.top@desktop": oldOf("desktop-pad", "part") } },
  { name: "old field projects: state row", src: part(node({ picked_fill: "#00FF00" })),
    want: { "state.picked.fill": "#00FF00" }, sources: { "state.picked.fill": oldOf("picked-fill", "part") } },
  { name: "old field projects: motion row", src: part(node({ enter_ms: 300 })),
    want: { "motion.in.duration_ms": 300 }, sources: { "motion.in.duration_ms": oldOf("enter-ms", "part") } },
  { name: "old field projects: a later row wins within a level (exact after preset)", src: part({ design_overrides: { corners: "rounded", corner_px: 6 } }),
    want: { "box.corners.all": 6 }, sources: { "box.corners.all": oldOf("corner-px", "part") } },
  { name: "old field projects: owner section at the part level", src: part({}, { dyn: { card: { fill2: "#ABCDEF" } } }),
    want: { "box.fill.colour2": "#ABCDEF" }, sources: { "box.fill.colour2": oldOf("fill2", "part") } },
  { name: "old field projects: owner funnel-theme at the funnel level", src: src({ old: { funnel: { theme: { card_defaults: { border_role: "border" } } } } }),
    want: { "box.border.colour": "border" }, sources: { "box.border.colour": oldOf("border-role", "funnel") } },
  { name: "old field projects: owner theme dyn.* inside the funnel's own theme", src: src({ old: { funnel: { theme: { dyn: { card_look: { fill: "#0000AA" } } } } } }),
    want: { [FILL]: "#0000AA" }, sources: { [FILL]: oldOf("theme-fill", "funnel") } },
  { name: "old field projects: owner theme outside dyn.* at the saved-theme level", src: src({ old: { theme: { theme: { controls: { card_shadow: "#111111" } } } } }),
    want: { "box.shadow.colour": "#111111" }, sources: { "box.shadow.colour": oldOf("shadow-colour", "theme") } },
  { name: "old field projects: a part old field beats every lower new key", src: src({
    funnelTheme: looks({ [FILL]: "#000003" }), savedTheme: looks({ [FILL]: "#000005", "text.align": "right" }), old: { part: { node: node({ fill: "#123456" }) } },
  }), want: { [FILL]: "#123456", "text.align": "right" }, sources: { [FILL]: oldOf("fill", "part"), "text.align": { from: "theme" } } },
];

const EVERYWHERE = { quote: { fill: "#222222" } };
const IGNORED: Case[] = [
  { name: "nothing stored: design default (empty)", src: src({ old: { part: { node: {} }, funnel: { theme: {}, frame: {} }, theme: { theme: {} } } }), want: {}, sources: {} },
  { name: "ignored: an editor label is not an options key", src: part({ design_overrides: { corners: "Rounded" } }), want: {}, sources: {} },
  { name: "ignored: a stored value with no option on a preset row", src: part({ design_overrides: { corners: "wavy" } }), want: {}, sources: {} },
  { name: "ignored: owner quote-area:* at every level and record", src: src({ old: {
    part: { node: EVERYWHERE, section: EVERYWHERE }, funnel: { theme: EVERYWHERE, frame: EVERYWHERE, node: EVERYWHERE, section: EVERYWHERE },
    theme: { theme: EVERYWHERE, frame: EVERYWHERE, node: EVERYWHERE, section: EVERYWHERE },
  } }), want: {}, sources: {} },
  { name: "ignored: an owner the level does not hold (part at funnel, frame at saved theme)", src: src({ old: {
    funnel: { node: node({ fill: "#123456" }), section: { dyn: { card: { fill2: "#ABCDEF" } } } }, theme: { frame: { cards: { fill: "#000004" } } },
  } }), want: {}, sources: {} },
  { name: "ignored: owner theme outside dyn.* inside the funnel's own theme", src: src({ old: { funnel: { theme: { controls: { card_shadow: "#111111" } } } } }), want: {}, sources: {} },
  { name: "ignored: a level absent from src.old", src: src({ old: { funnel: { frame: {} } } }), want: {}, sources: {} },
  { name: "ignored: another role's rows and non-look rows", src: part({ props: { dyn: { headline: { colour: "#444444" }, card_look: { blank: "#555555" } } } }), want: {}, sources: {} },
  { name: "ignored: a null old field", src: part(node({ fill: null })), want: {}, sources: {} },
];

const INVALID: Case[] = [
  { name: "invalid: a projected value that fails validateLook is dropped", src: part(node({ fill: "big", enter_ms: 99999 })), want: {}, sources: {} },
  { name: "invalid: a preset option value out of range is dropped", src: part({ design_overrides: { corners: "huge" } }), want: {}, sources: {} },
  { name: "invalid: a dropped part value falls through to the funnel's own", src: src({ ...put({}, "funnel", "new"), old: { part: { node: node({ fill: "big" }) } } }),
    want: { [FILL]: COLOUR.funnel.new }, sources: { [FILL]: { from: "funnel" } } },
  { name: "invalid: a dropped new key falls through to the old field at the same level", src: src({
    node: looks({ [FILL]: "nope", "text.size": null as never, "box.nope": 1 }), old: { part: { node: node({ fill: "#123456" }) } },
  }), want: { [FILL]: "#123456" }, sources: { [FILL]: oldOf("fill", "part") } },
  { name: "invalid: unknown keys and a non-object role look are dropped", src: src({ funnelTheme: { [ROLE]: "red" as never }, savedTheme: looks({ "box.nope": 3, [FILL]: "accent" }) }),
    want: { [FILL]: "accent" }, sources: { [FILL]: { from: "theme" } } },
];

const CASES: Case[] = [...PRECEDENCE, ...SAME_LEVEL, ...PROJECTS, ...IGNORED, ...INVALID];

/** The cases a projector gets wrong (effectiveLook value table). */
function misses(project: Projector): string[] {
  return CASES.filter(c => {
    try { return JSON.stringify(sorted(project(ROLE, c.src))) !== JSON.stringify(sorted(c.want)); } catch { return true; }
  }).map(c => c.name);
}
const sorted = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

describe("effectiveLook", () => {
  it(`the table: ${CASES.length} cases (12 precedence pairs, 3 same-level, ${PROJECTS.length} projections, ${IGNORED.length} ignored, ${INVALID.length} invalid)`, () => {
    expect(PRECEDENCE).toHaveLength(12);
    expect(new Set(CASES.map(c => c.name)).size).toBe(CASES.length);
    expect(misses(effectiveLook)).toEqual([]);
    const unstored = part(node({}, { overlay: "#333333" }));
    expect(effectiveLook(ROLE, unstored), "planted: the option's path is not stored").toEqual({});
    expect(lookSources(ROLE, unstored)).toEqual({});
  });

  for (const c of CASES) it(c.name, () => { expect(effectiveLook(ROLE, c.src)).toEqual(c.want); });

  it("never throws on odd stored data", () => {
    const odd: StoredLooks = { node: null as never, funnelTheme: [] as never, savedTheme: { [ROLE]: null as never },
      old: { part: { node: "text", section: 3 }, funnel: { theme: [], frame: null }, theme: { theme: { dyn: "x" } } }, rows: ROWS };
    expect(effectiveLook(ROLE, odd)).toEqual({});
    expect(lookSources(ROLE, odd)).toEqual({});
    expect(effectiveLook("not_a_role", src({ node: { not_a_role: { [FILL]: "#000001" } } }))).toEqual({});
  });
});

describe("lookSources", () => {
  it("names the source of every effective value, and only those", () => {
    for (const c of CASES) {
      expect(lookSources(ROLE, c.src), c.name).toEqual(c.sources);
      expect(Object.keys(lookSources(ROLE, c.src)).sort(), c.name).toEqual(Object.keys(effectiveLook(ROLE, c.src)).sort());
    }
  });
});

describe("planted", () => {
  it("a projector copy that puts the saved theme above the funnel's own is caught by the D9 precedence cases", () => {
    const savedOverFunnel: Projector = (role, s) => effectiveLook(role, { ...s, savedTheme: s.funnelTheme, funnelTheme: s.savedTheme });
    // (funnel new over saved old still holds: swapped, the funnel's new key sits as a saved-theme new key, which also
    // beats a saved-theme old field.)
    expect(misses(savedOverFunnel)).toEqual([
      "D9 precedence: funnel's own new key beats saved theme new key",
      "D9 precedence: funnel's own old field beats saved theme new key",
      "new key beats old field at the same level: funnel's own",
    ]);
  });

  it("a projector copy that ignores old fields is caught by every \"old field projects\" case", () => {
    const noOld: Projector = (role, s) => effectiveLook(role, { ...s, old: undefined });
    const caught = misses(noOld);
    expect(caught).toEqual(expect.arrayContaining(PROJECTS.map(c => c.name)));
    expect(caught).toEqual(CASES.filter(c => Object.values(c.sources).some(s => s.from === "old")).map(c => c.name));
  });
});

// S2-lead ruling on 3.6a: one rule turns an old stored colour into a look colour, for reading (effectiveLook) and for
// a control writing through its row (planLookSave): own_xxxxxx → #xxxxxx, #rgb → #rrggbb, nothing else.
describe("oldToLook (old stored value → look value)", () => {
  it("4.3b: a bare number becomes \"<n>px\" only for values stored as px text with no bare-number form", async () => {
    const { oldToLook, lookSpecOf } = await import("../src/public/leadgen/look/project");
    expect(oldToLook(320, lookSpecOf("size.width"))).toBe("320px");
    expect(oldToLook(48, lookSpecOf("size.height"))).toBe("48px");
    for (const same of ["320px", "50%", "auto", Number.NaN, null]) expect(oldToLook(same, lookSpecOf("size.width"))).toBe(same);
    expect(oldToLook(1.4, lookSpecOf("text.line_height"))).toBe(1.4);   // a bare number there is a multiple, not px
    expect(oldToLook(12, lookSpecOf("box.pad.top"))).toBe(12);          // stored as a number already
  });
  it("colour rules: own_xxxxxx → #xxxxxx, #rgb → #rrggbb; everything else unchanged", async () => {
    const { oldToLook, lookSpecOf } = await import("../src/public/leadgen/look/project");
    const colour = lookSpecOf(FILL);
    expect(colour).toBe("colour");
    expect(oldToLook("own_1a2B3c", colour)).toBe("#1a2B3c");
    expect(oldToLook("#a1F", colour)).toBe("#aa11FF");
    for (const same of ["#aa11ff", "#aa11ff80", "accent", "own_12345", "own_1234567", "#ab", "#abcd", "red", 3, null, true]) {
      expect(oldToLook(same, colour)).toBe(same);
    }
    // Not a colour rule: never converted.
    expect(oldToLook("#abc", lookSpecOf("text.size"))).toBe("#abc");
    expect(oldToLook("own_1a2b3c", lookSpecOf("box.corners.all"))).toBe("own_1a2b3c");
    expect(oldToLook("own_1a2b3c", undefined)).toBe("own_1a2b3c");
    expect(lookSpecOf("state.picked.fill")).toBe("colour");
    expect(lookSpecOf("box.fill.colour@desktop")).toBe("colour");
    expect(lookSpecOf("box.nope")).toBeUndefined();
  });

  it("effectiveLook reads an own colour and a short hex through a value row", () => {
    const fill = row("fill", "part", "props.dyn.card_look.fill", [FILL]);
    const read = (stored: unknown) => effectiveLook(ROLE, { rows: [fill], old: { part: { node: { props: { dyn: { card_look: { fill: stored } } } } } } });
    expect(read("own_0a0b0c")).toEqual({ [FILL]: "#0a0b0c" });
    expect(read("#abc")).toEqual({ [FILL]: "#aabbcc" });
    expect(read("not_a_colour")).toEqual({});
  });
});
