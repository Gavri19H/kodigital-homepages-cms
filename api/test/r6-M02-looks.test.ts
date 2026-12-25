// M02 "Look for the whole funnel": the binding of all 31 controls, the funnel-level store (quote area part_looks,
// absent by default, validated), and the visitor drawing on REAL stored parts (prod-snapshot-3 section 82 of Walk,
// quote 16 / funnel 41).
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES, TYPE_MAPS } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { INLINE, SHARED } from "../src/admin/leadgen/inspector/spec/pending/M02";
import { M02_ENTRIES } from "../src/admin/leadgen/inspector/spec/std/M02";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynQuoteAreas, packsFor } from "../src/public/leadgen/dynamic/registry";
import { lookPaths, lookStays, lookUnitsFor, type LookControl } from "../src/public/leadgen/dynamic/r6-m02/look-units";
import {
  applyPartLooksToContentJson, applyPartLooksToNodes, applyQuotePartLooks, lookEntryOf, M02_LOOK_ENTRIES, M02_ENTRY_SET, M02_LOOK_UNITS, M02_TYPE_MAP,
  PART_LOOKS_AREA, validatePartLooks,
} from "../src/public/leadgen/dynamic/r6-m02/looks";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const SNAP = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const PLAN = new URL("./fixtures/r6-slice-ids.json", import.meta.url);
const haveSnapshot = existsSync(new URL("leadgen_sections.json", SNAP));
type Row = { id: number; public_id: string; content_json: string };
const sections: Row[] = haveSnapshot ? JSON.parse(readFileSync(new URL("leadgen_sections.json", SNAP), "utf8")) : [];
const settings: { quote_id: number; area: string }[] = haveSnapshot
  ? JSON.parse(readFileSync(new URL("leadgen_dyn_quote_settings.json", SNAP), "utf8")) : [];
const ids: string[] = existsSync(PLAN) ? JSON.parse(readFileSync(PLAN, "utf8")).M02 : M02_LOOK_ENTRIES.map(e => `${e}/style/look-for-the-whole-funnel`);
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;

function controlsOf(entry: string): LookControl[] {
  const out: LookControl[] = [];
  const walk = (list: readonly any[]) => list.forEach(c => { out.push({ id: c.id, t: c.t, label: c.label }); if (c.items) walk(c.items); });
  walk(CATALOGUE.find(item => item.id === entry)!.controls);
  return out;
}
function nodesOf(row: Row): any[] {
  const out: any[] = [];
  const walk = (list: any[]) => list.forEach(node => { out.push(node); if (Array.isArray(node.children)) walk(node.children); });
  walk(JSON.parse(row.content_json).components ?? []);
  return out;
}
const section82 = sections.find(row => row.id === 82);

describe("M02 binding", () => {
  it("binds the 31 controls to the r6-m02 widget, with no pending reason left", () => {
    expect(ids).toHaveLength(31);
    expect(new Set(ids.map(id => id.split("/")[0]))).toEqual(new Set(M02_LOOK_ENTRIES));
    expect([...M02_ENTRIES]).toEqual([...M02_LOOK_ENTRIES]);
    for (const id of ids) {
      expect(bindings[id], id).toEqual({ kind: "widget", widget: "r6-m02", covers: [id], owns: [] });
      expect(PENDING_CONTROLS[id], id).toBeUndefined();
      expect(SPEC_FILES.some(file => file.pending.includes(id)), id).toBe(false);
    }
    expect(Object.keys(INLINE)).toHaveLength(0);
    expect(Object.keys(SHARED)).toHaveLength(0);
  });

  it("gives every one of the 31 kinds a non-empty look from its own Style controls", () => {
    for (const entry of M02_LOOK_ENTRIES) {
      const paths = lookPaths(lookUnitsFor(entry, controlsOf(entry), bindings));
      expect(paths.length, entry).toBeGreaterThan(0);
      // Placement is not the look, but a picture's space above and below goes along (S0-0392).
      expect(paths.filter(path => /^layout\.width|pull_up|spacing|props\.dyn\.corner$/.test(path)), entry)
        .toEqual(entry === "part-picture" ? ["props.dyn.spacing.space_above_below"] : []);
    }
    expect(lookPaths(lookUnitsFor("part-rating", controlsOf("part-rating"), bindings)))
      .toEqual(["props.show", "props.colour", "props.size", "props.alignment"]);
  });

  it("keeps its control units equal to the bindings' alternative paths", () => {
    const derived: Record<string, string[][]> = {};
    for (const entry of M02_LOOK_ENTRIES) {
      const multi = lookUnitsFor(entry, controlsOf(entry), bindings).filter(unit => unit.paths.length > 1).map(unit => unit.paths);
      if (multi.length) derived[entry] = multi;
    }
    expect(derived).toEqual(M02_LOOK_UNITS);
  });

  it.each([
    ["its own named size keeps the funnel's exact size out", { number_size: "large" }],
    ["its own exact size keeps the funnel's named size out", { number_size_px: 22 }],
  ])("a highlight's number size is one choice: %s", (_name, own) => {
    const node = { type: "BigNumber", question_id: "note", props: { value: "42", dyn: { highlight_style: own } } };
    expect(lookEntryOf(M02_TYPE_MAP, node)).toBe("part-highlight");
    const funnel = { "part-highlight": { "props.dyn.highlight_style.number_size": "small", "props.dyn.highlight_style.number_size_px": 40 } };
    const [drawn] = applyPartLooksToNodes([node], funnel) as (typeof node)[];
    expect(drawn!.props.dyn.highlight_style).toEqual(own);
  });

  it("resolves a part to the same entry as the editor's type map", () => {
    const merged: Record<string, string> = Object.assign({}, ...TYPE_MAPS);
    const bases = new Set(Object.entries(merged).filter(([, entry]) => M02_LOOK_ENTRIES.includes(entry as never))
      .map(([key]) => key.split(/[?:]/)[0]));
    const subset = Object.fromEntries(Object.entries(merged).filter(([key]) => bases.has(key.split(/[?:]/)[0])));
    expect(M02_TYPE_MAP).toEqual(subset);
    let checked = 0;
    for (const row of sections) for (const node of nodesOf(row)) {
      const engine = entryForNode(node);
      const mine = lookEntryOf(M02_TYPE_MAP, node);
      if (M02_LOOK_ENTRIES.includes(engine as never) || M02_LOOK_ENTRIES.includes(mine as never)) {
        expect(mine, node.question_id).toBe(engine);
        checked++;
      }
    }
    if (haveSnapshot) expect(checked).toBeGreaterThan(800);
  });
});

it.each(["part-picture", "part-beforeafter"])("applies column width and side space together for %s", entry => {
  const dyn = entry === "part-beforeafter" ? { compare: { right: "hero.webp" } } : {};
  const image = (picture: Record<string, unknown>) => ({ type: "ImageBlock", props: { dyn: { ...dyn, picture } } });
  const looks = { [entry]: { "props.dyn.picture.column_width": "edge", "props.dyn.picture.column_inset": 17 } };
  const localWidth = image({ column_width: "content" });
  const localInset = image({ column_inset: 8 });
  const applied = applyPartLooksToNodes([image({}), localWidth, localInset], looks);
  expect(applied[0]).toEqual(image({ column_width: "edge", column_inset: 17 }));
  expect(applied[1]).toBe(localWidth);
  expect(applied[2]).toBe(localInset);
});

describe("M02 storage (quote area part_looks)", () => {
  it("adds one key per kind, all new, absent on every stored funnel", () => {
    const keys = ALL_KEYS.filter(key => key.id.startsWith("KR6-M02-"));
    expect(keys).toHaveLength(31);
    expect(keys.map(key => key.backs[0]).sort()).toEqual([...ids].sort());
    expect(new Set(keys.map(key => key.record))).toEqual(new Set(["quote-area:part_looks"]));
    expect(keys.every(key => key.status === "new" && key.drawnStart === undefined)).toBe(true);
    if (haveSnapshot) expect(settings.filter(row => row.area === PART_LOOKS_AREA)).toEqual([]);
    ensureDynamicRegistered();
    const area = dynQuoteAreas().find(def => def.area === PART_LOOKS_AREA)!;
    expect(area.lane).toBe("r6-m02");
    expect(area.packs).toEqual([]);
  });

  it("rejects bad values", () => {
    expect(validatePartLooks({ "part-text": { "design_overrides.featureColor": "accent" } })).toEqual([]);
    const codes = (value: unknown) => validatePartLooks(value).map(issue => issue.code);
    expect(codes([])).toEqual(["invalid_part_looks"]);
    expect(codes({ "part-button": { "props.x": 1 } })).toEqual(["unknown_part_kind"]);
    expect(codes({ "part-text": {} })).toEqual(["invalid_part_look"]);
    expect(codes({ "part-text": { "content.html": "x" } })).toEqual(["invalid_look_path"]);
    expect(codes({ "part-text": { "props.a": { b: 1 }, "props.a.b": 1 } })).toEqual(["overlapping_look_path"]);
    expect(codes({ "part-text": { "props.a": null } })).toEqual(["empty_look_setting"]);
    expect(codes({ "part-text": { "props.a": "x".repeat(20000) } })).toEqual(["part_looks_too_large"]);
  });
});

describe.skipIf(!haveSnapshot)("M02 visitor drawing on Walk section 82", () => {
  const looks = { "part-text": { "design_overrides.featureColor": "success" },
    "part-rating": { "props.size": "lg", "props.colour": "brand_primary" } };

  it("draws the funnel look on parts without their own value; parts with their own keep it", () => {
    const before = nodesOf(section82!);
    const json = applyPartLooksToContentJson(section82!.content_json, looks);
    expect(json).not.toBe(section82!.content_json);
    const after = nodesOf({ ...section82!, content_json: json });
    expect(after).toHaveLength(before.length);
    let drawn = 0, kept = 0, ratings = 0;
    before.forEach((node, index) => {
      const next = after[index];
      const entry = entryForNode(node);
      if (entry === "part-text") {
        if (node.design_overrides?.featureColor) {
          expect(next.design_overrides.featureColor).toBe(node.design_overrides.featureColor);
          kept++;
        } else {
          expect(next.design_overrides.featureColor).toBe("success");
          drawn++;
        }
      } else if (entry === "part-rating") {
        expect(next.props.colour).toBe(node.props.colour ?? "brand_primary");
        expect(next.props.size).toBe(node.props.size ?? "lg");
        ratings++;
      } else {
        const { children: _a, ...own } = next;
        const { children: _b, ...was } = node;
        expect(own, node.question_id).toEqual(was);
      }
    });
    expect(drawn).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(0);
    expect(ratings).toBeGreaterThan(0);
    // q_mxegnrrk_e9yq keeps its own Muted text; q_mxdwyq5l_ev6x had none and draws the funnel's.
    expect(after.find(n => n.question_id === "q_mxegnrrk_e9yq").design_overrides.featureColor).toBe("text_muted");
    expect(after.find(n => n.question_id === "q_mxdwyq5l_ev6x").design_overrides.featureColor).toBe("success");
  });

  it("leaves every stored section byte-identical when the funnel has no look", () => {
    for (const row of sections) {
      expect(applyPartLooksToContentJson(row.content_json, undefined)).toBe(row.content_json);
      expect(applyPartLooksToContentJson(row.content_json, {})).toBe(row.content_json);
    }
    const rows = sections.map(row => ({ section: { ...row } }));
    applyQuotePartLooks(rows, { quote: { flow: {} } });
    expect(rows.map(row => row.section.content_json)).toEqual(sections.map(row => row.content_json));
  });

  it("serves the drawn parts through the resolver hook, and the packs follow the drawn values", () => {
    const rows = [{ section: { ...section82! } }];
    applyQuotePartLooks(rows, { quote: { [PART_LOOKS_AREA]: looks } });
    expect(rows[0]!.section.content_json).toBe(applyPartLooksToContentJson(section82!.content_json, looks));
    ensureDynamicRegistered();
    const config = (json: string) => ({ sections: [{ components: JSON.parse(json).components }] }) as never;
    expect(packsFor(config(rows[0]!.section.content_json))).toEqual(packsFor(config(section82!.content_json)));
  });
});

// S0-0375: whatever a part's Style tab can set either goes along with "Use for whole funnel" or is named as staying.
describe("Use for whole funnel leaves nothing out without a word", () => {
  it("every setting of every part's Style tab is sent or named", async () => {
    const { lookNames } = await import("../src/admin/leadgen/inspector/widgets/r6/m02");
    const names = lookNames(), silent: string[] = [];
    let walked = 0;
    for (const entry of M02_ENTRY_SET) {
      const controls = controlsOf(entry);
      const sent = lookPaths(lookUnitsFor(entry, controls, bindings));
      for (const control of controls) {
        const binding = bindings[control.id];
        if (!control.id.startsWith(entry + "/style/") || !binding || (binding.owner && binding.owner !== "part")) continue;
        const homes = [binding.path, ...(binding.valueMap ?? []).map((v: any) => v.path), ...(binding.owns ?? [])];
        for (const path of new Set<string>(homes.filter(p => typeof p === "string" && p && !p.includes("$")))) {
          walked++;
          const record: any = {};
          path.split(".").reduce((at, key, i, all) => at[key] = i === all.length - 1 ? "x" : {}, record);
          if (sent.some(p => p === path || path.startsWith(p + ".") || p.startsWith(path + "."))) continue;
          const named = lookStays(entry, controls, bindings, sent, record, names);
          if (!named.length) silent.push(`${control.id} ${path}`);
        }
      }
    }
    expect(walked).toBeGreaterThan(100);
    expect(silent).toEqual([]);
  });
  it("names a value of the part's own look by its element and setting", async () => {
    const { lookNames } = await import("../src/admin/leadgen/inspector/widgets/r6/m02");
    expect(lookStays("part-picture", [], {}, [], { look: { headline: { "place.above": 48 } } }, lookNames())).toEqual(["Headline: space above"]);
  });
});

// S0-0375: a picture's space goes to the funnel's other pictures; one with its own keeps it.
it("a picture's Space above and below goes along with the press", () => {
  const path = "props.dyn.spacing.space_above_below";
  expect(lookPaths(lookUnitsFor("part-picture", controlsOf("part-picture"), bindings))).toContain(path);
  const looks = { "part-picture": { [path]: "xl" } };
  expect(validatePartLooks(looks)).toEqual([]);
  const own = { type: "ImageBlock", question_id: "b", props: { dyn: { spacing: { space_above_below: "s" } } } };
  const [plain, kept] = applyPartLooksToNodes([{ type: "ImageBlock", question_id: "a" }, own], looks) as any[];
  expect(plain.props.dyn.spacing.space_above_below).toBe("xl");
  expect(kept.props.dyn.spacing.space_above_below).toBe("s");
});
