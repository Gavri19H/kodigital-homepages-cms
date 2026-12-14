// FULL-U1 (sweep B1): "Look for the whole funnel › Back to the funnel default" clears only look settings. It never
// removes content the part needs (a bars chart's bars and direction, a scratch card's cover) nor what makes the part
// its kind (an icon list's props.dyn.icon_list), so Save is never refused. Driven through the editor's real binder
// (the clear the engine's clearPaths installs) on the real stored parts of the committed snapshot fixture, and checked
// with the section validator the PATCH runs.
import { existsSync, readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_R6_P10 } from "../src/public/leadgen/dynamic/keys/r6-p10";
import {
  LOOK_RESET_KEEPS, lookPaths, lookResetKeeps, lookResetPaths, lookUnitsFor, type LookControl,
} from "../src/public/leadgen/dynamic/r6-m02/look-units";
import { lookEntryOf, M02_LOOK_ENTRIES, M02_TYPE_MAP } from "../src/public/leadgen/dynamic/r6-m02/looks";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const SNAP = new URL("./fixtures/prod-config-fixture/", import.meta.url);
type Row = { id: number; public_id: string; content_json: string; display_mode: string };
const sections: Row[] = existsSync(new URL("leadgen_sections.json", SNAP))
  ? JSON.parse(readFileSync(new URL("leadgen_sections.json", SNAP), "utf8")) : [];
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;

function controlsOf(entry: string): LookControl[] {
  const out: LookControl[] = [];
  const walk = (list: readonly any[]) => list.forEach(c => { out.push({ id: c.id, t: c.t, label: c.label }); if (c.items) walk(c.items); });
  walk(CATALOGUE.find(item => item.id === entry)!.controls);
  return out;
}
function readPath(record: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, key) =>
    at !== null && typeof at === "object" && Object.hasOwn(at as object, key) ? (at as Record<string, unknown>)[key] : undefined, record);
}
function deletePath(record: unknown, path: string): void {
  const keys = path.split(".");
  const parent = readPath(record, keys.slice(0, -1).join("."));
  if (parent !== null && typeof parent === "object") delete (parent as Record<string, unknown>)[keys[keys.length - 1]!];
}
// The engine's clearPaths: one widget binding owning the cleared paths (engine.ts edits() deletes each owned path in
// the scratch copy), with the keeps the reset passes; the binder prunes what that leaves empty.
function clearThroughBinder(node: Record<string, unknown>, paths: string[], keeps?: string[]): Record<string, unknown> {
  const id = "clear:" + JSON.stringify(paths);
  const binding: any = { kind: "widget", widget: id, covers: [id], owns: paths };
  if (keeps?.length) binding.keeps = keeps;
  const state = load(node, { live: false });
  touch(state, id);
  return collect(state, { [id]: binding }, () => undefined, (_widget, scratch) => {
    paths.forEach(path => deletePath(scratch, path));
  }).record as Record<string, unknown>;
}
// The plan widgets/r6/m02.ts runs (m02Resets + clearPaths keeps).
function resetLook(entry: string, node: Record<string, unknown>): Record<string, unknown> {
  const paths = lookPaths(lookUnitsFor(entry, controlsOf(entry), bindings));
  const keeps = lookResetKeeps(entry, M02_TYPE_MAP);
  const items = Object.fromEntries(Object.entries(LOOK_RESET_KEEPS[entry] ?? {}).filter(([, fields]) => fields.length));
  return clearThroughBinder(node, lookResetPaths(paths, keeps, items, node), keeps);
}
function errorsWith(row: Row, index: number, part: Record<string, unknown>): string[] {
  const content = JSON.parse(row.content_json);
  content.components[index] = part;
  return validateSectionContent(content, row.display_mode as never).errors
    .filter(error => error.path.startsWith(`components[${index}]`))
    .map(error => `${error.path}: ${error.message}`);
}
function storedPart(publicId: string, index: number): { row: Row; node: Record<string, unknown> } {
  const row = sections.find(item => item.public_id === publicId)!;
  return { row, node: JSON.parse(row.content_json).components[index] };
}

describe.skipIf(!sections.length)("FULL-U1 B1 — Back to the funnel default keeps what the part needs", () => {
  it("Bars chart (Walk 33, components[2]): its bars and direction stay; only the look settings go; Save is valid", () => {
    const { row, node } = storedPart("lgs_01M99EPEG3219STT43EY89CPZA", 2);
    const props = node.props as any;
    expect(props.bars.items[0]).not.toHaveProperty("colour");
    expect(KEYS_R6_P10.find(key => key.path === "props.bars.items[].colour")?.backs).toEqual(["part-bars-chart/style/colour"]);
    // The sweep's earlier Style edits (stored by the editor's own Save) plus a colour per bar.
    const edited = structuredClone(node) as any;
    Object.assign(edited.props.bars, { value_position: "inside_bar", icon: "plain" });
    edited.props.bars.items[0].colour = "success";
    edited.props.dyn = { chart: { bar_thickness: "thick", bar_colour: "per_bar" } };
    expect(errorsWith(row, 2, edited)).toEqual([]);
    const reset = resetLook("part-bars-chart", edited);
    expect(errorsWith(row, 2, reset)).toEqual([]);
    expect(reset).toEqual(node);
    expect((reset.props as any).bars.items).toEqual(props.bars.items);
    // Reproduce the original 400 using the colour picker's unfiltered ownership.
    // LIVEFIX-3 excludes the list from the paths shared with other charts.
    const paths = lookPaths(lookUnitsFor("part-bars-chart", controlsOf("part-bars-chart"), bindings));
    expect(paths).not.toContain("props.bars.items");
    const before = clearThroughBinder(edited, [...new Set([...paths, ...bindings["part-bars-chart/style/colour"].owns])]);
    expect(errorsWith(row, 2, before)).toEqual([
      "components[2].props.bars.direction: Choose a supported bar direction.",
      "components[2].props.bars.items: Bars need between 1 and 8 items.",
    ]);
  });

  it("clears local colours even without a chart-wide colour mode and preserves every bar's content", () => {
    const items = [
      { label: "First", value: { num: 20 }, tap_value: "a" },
      { label: "Second", value: { num: 30 } },
      { label: "Third", value: { num: 50 }, icon: "⭐" },
    ];
    const bars = { direction: "up", shares: true, items };
    const edited = [{ ...items[0], colour: "success" }, items[1], { ...items[2], colour: "brand_primary" }];
    const part = { type: "Visual", props: { kind: "bars", bars: { ...bars, items: edited } } };
    expect(resetLook("part-bars-chart", part)).toEqual({ ...part, props: { ...part.props, bars } });
  });

  it("Scratch card (WF P2, components[2]): its cover stays; pattern and size go; Save is valid", () => {
    const { row, node } = storedPart("lgs_01M9AXWGR3GEG0SGXSNT83X0CP", 2);
    const edited = structuredClone(node) as any;
    Object.assign(edited.props.dyn.scratch, { cover_pattern: "stripes", size: "medium" });
    expect(errorsWith(row, 2, edited)).toEqual([]);
    const reset = resetLook("part-scratch", edited);
    expect(errorsWith(row, 2, reset)).toEqual([]);
    expect(reset).toEqual(node);
    const before = clearThroughBinder(edited, lookPaths(lookUnitsFor("part-scratch", controlsOf("part-scratch"), bindings)));
    expect(errorsWith(row, 2, before)).toEqual([
      "components[2].props.dyn.scratch.cover: Pick a theme colour or the first picture for the cover.",
    ]);
  });

  it("Icon list (WF 13, components[18]): stays an icon list (props.dyn.icon_list kept); Save is valid", () => {
    const { row, node } = storedPart("lgs_01M9AX459GZDCCBGJZX383149X", 18);
    // The stored shape after the sweep's Content › Number and Style edits (read back from the local D1).
    const edited = structuredClone(node) as any;
    edited.props.dyn = { icon_list: { columns_phones: 1, icon_size: "large" }, icon_list_style: { marker: "number", look: "lines", align: "center" } };
    expect(errorsWith(row, 18, edited)).toEqual([]);
    const reset = resetLook("part-iconlist", edited);
    expect(errorsWith(row, 18, reset)).toEqual([]);
    expect((reset.props as any).dyn).toEqual({ icon_list: {}, icon_list_style: { marker: "number" } });
    expect(lookEntryOf(M02_TYPE_MAP, reset)).toBe("part-iconlist");
    const before = clearThroughBinder(edited, lookPaths(lookUnitsFor("part-iconlist", controlsOf("part-iconlist"), bindings)));
    expect(errorsWith(row, 18, before)).toEqual([
      "components[18].props.dyn.icon_list_style: Choose an icon list to set its appearance.",
    ]);
  });

  it("every stored part of the 31 kinds in the snapshot stays valid and the same kind after the reset", () => {
    let parts = 0;
    const kinds = new Set<string>();
    const broken: string[] = [];
    for (const row of sections) {
      let content: any;
      try { content = JSON.parse(row.content_json); } catch { continue; }
      if (!Array.isArray(content?.components)) continue;
      const all = (list: any[]) => validateSectionContent({ ...content, components: list }, row.display_mode as never)
        .errors.map(error => `${error.path}: ${error.message}`);
      const seen = new Set(all(content.components));
      // Every part, nested ones too: the reset runs on one part; the whole section is validated as the PATCH does.
      const visit = (list: any[], swap: (next: any[]) => any[]) => list.forEach((node: any, index: number) => {
        if (Array.isArray(node?.children)) {
          visit(node.children, next => swap(list.map((item, at) => at === index ? { ...node, children: next } : item)));
        }
        const entry = lookEntryOf(M02_TYPE_MAP, node);
        if (!entry || !(M02_LOOK_ENTRIES as readonly string[]).includes(entry)) return;
        const reset = resetLook(entry, node);
        parts++;
        kinds.add(entry);
        for (const error of all(swap(list.map((item, at) => at === index ? reset : item)))) {
          if (!seen.has(error)) broken.push(`${entry} ${row.public_id} ${error}`);
        }
        if (lookEntryOf(M02_TYPE_MAP, reset) !== entry) broken.push(`${entry} ${row.public_id} became ${lookEntryOf(M02_TYPE_MAP, reset)}`);
      });
      visit(content.components, next => next);
    }
    expect([...new Set(broken)]).toEqual([]);
    expect(parts).toBeGreaterThan(100);
    expect(kinds.size).toBeGreaterThanOrEqual(15);
  });
});
