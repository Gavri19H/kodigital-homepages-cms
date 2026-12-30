import { Script } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { part as bars } from "../src/admin/leadgen/inspector/spec/motion/part-bars-chart";
import { part as scale } from "../src/admin/leadgen/inspector/spec/motion/part-scale";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

const cases = [
  { part: bars, kind: "bars", mode: "look", on: "Segments", off: "Continuous", key: "segments" },
  { part: scale, kind: "scale", mode: "track", on: "Blocks", off: "Smooth colours", key: "blocks" },
] as const;
type Case = typeof cases[number];
const geometry = { count: 7, gap_px: 1.5, corner_px: 0 };
const fields = ["count", "gap", "corners"] as const;

let html: string;
let script: Script;
beforeAll(() => {
  // Supply only missing S0 rows in memory until the catalogue is regenerated.
  const entries = catalogue.CATALOGUE.map(entry => {
    if (!cases.some(c => c.part.entry === entry.id)) return entry;
    const style = { tab: "Style", groupPath: [], isNew: true };
    const prefix = entry.id + "/style/";
    const rows: CatalogueControl[] = fields.map(field => ({
      ...style, id: prefix + "segment-" + field, t: "num", label: "Segment " + field,
    }));
    if (entry.id === bars.entry) rows.unshift({
      ...style, id: prefix + "look", t: "chips", label: "Look", drawn: "Continuous",
      options: ["Continuous", "Segments"].map(label => ({ label, isNew: false })),
    });
    return { ...entry, controls: [...entry.controls, ...rows.filter(row => !entry.controls.some(c => c.id === row.id))] };
  });
  const spy = vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue(entries);
  try {
    html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: cases.map(c => c.part.entry) });
    script = new Script(inspectorClientScript());
  } finally {
    spy.mockRestore();
  }
});

function visual({ kind }: Case, settings: object = {}) {
  const props = defaultVisualProps(kind);
  return { type: "Visual", props: { ...props, title: "Chart", [kind]: { ...props[kind], ...settings } } };
}
type Visual = ReturnType<typeof visual>;

function open({ part, mode }: Case, node: Visual) {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    select(node: Visual): void;
    collect(node: Visual): { changed: boolean; record: Visual };
  } };
  script.runInNewContext({ window, document, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  const row = (name: string) => document.querySelector(`[data-insp-control="${part.entry}/style/${name}"]`)!;
  const input = (name: string) => row("segment-" + name).querySelector("[data-insp-input]")!;
  return {
    row, input, collect: () => client.collect(node),
    pressed: () => row(mode).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option"),
    pick: (label: string) => row(mode).querySelector(`[data-insp-option="${label}"]`)!.click(),
    edit(name: string, value: number | "") {
      input(name).value = String(value);
      input(name).fire("input");
    },
  };
}

it("ships each mode and geometry control exactly once with its binding in the real catalogue", () => {
  const stored = { count: "count", gap: "gap_px", corners: "corner_px" };
  for (const { part, kind, mode, key } of cases) {
    // allControlsOf reads CATALOGUE after beforeAll has restored the spy.
    const ids = allControlsOf([part.entry]);
    function check(name: string, path: string) {
      const id = part.entry + "/style/" + name;
      expect(ids.filter(control => control === id), id).toHaveLength(1);
      expect(part.bindings[id], id).toMatchObject({ kind: "scalar", path: "props." + kind + "." + path });
    }
    check(mode, mode);
    for (const field of fields) check("segment-" + field, key + "." + stored[field]);
  }
});

it("reads both stored presentations and leaves absent, legacy and authored settings untouched", () => {
  for (const c of cases) {
    const explicit = c.kind === "bars" ? { look: "continuous" } : { track: "smooth" };
    for (const [settings, enabled] of [
      [{}, false], [explicit, false], [{ [c.mode]: c.key }, true], [{ [c.mode]: c.key, [c.key]: geometry }, true],
    ] as const) {
      const node = visual(c, settings);
      const before = JSON.stringify(node);
      const ui = open(c, node);
      expect(ui.pressed()).toBe(enabled ? c.on : c.off);
      for (const field of fields) expect(ui.row("segment-" + field).hidden).toBe(!enabled);
      if (c.key in settings) expect(fields.map(field => ui.input(field).value)).toEqual(["7", "1.5", "0"]);
      expect(ui.collect()).toEqual({ changed: false, record: node });
      expect(JSON.stringify(node)).toBe(before);
    }
  }
});

it("stores complete settings on a first edit and round-trips inclusive bounds and fractional pixels", () => {
  for (const c of cases) {
    const prefix = c.part.entry + "/style/segment-";
    expect(c.part.bindings[prefix + "count"]).toMatchObject({ number: { min: 2, max: 20, step: 1 } });
    for (const field of ["gap", "corners"]) expect(c.part.bindings[prefix + field]).toMatchObject({ number: { min: 0, max: 24 } });
    for (const values of [geometry, { count: 2, gap_px: 0, corner_px: 24 }, { count: 20, gap_px: 24, corner_px: 0 }]) {
      const node = visual(c);
      delete node.props[c.kind];
      const ui = open(c, node);
      ui.pick(c.on);
      expect(ui.row("segment-count").hidden).toBe(false);
      ui.edit("gap", values.gap_px);
      expect(ui.collect().record).toEqual(visual(c, { [c.mode]: c.key, [c.key]: { count: 10, gap_px: values.gap_px, corner_px: 2 } }));
      ui.edit("count", values.count);
      ui.edit("corners", values.corner_px);
      const { record } = ui.collect();
      expect(record).toEqual(visual(c, { [c.mode]: c.key, [c.key]: values }));
      expect(validateVisualProps(record.props)).toEqual([]);
      expect(projectVisualProps(record.props)).toEqual(record.props);
    }
  }
});

it("clears geometry together and preserves other visual settings when switching modes", () => {
  for (const c of cases) {
    const other = c.kind === "bars" ? { tick: true, direction: "up" } : { marker_look: "pin", you_label: "Here" };
    const active = { ...other, [c.mode]: c.key };
    const node = visual(c, { ...active, [c.key]: geometry });
    const ui = open(c, node);
    ui.edit("corners", 3);
    expect(ui.collect().record).toEqual(visual(c, { ...active, [c.key]: { ...geometry, corner_px: 3 } }));
    ui.edit("count", "");
    expect(ui.collect()).toEqual({ changed: true, record: visual(c, active) });
    for (const option of c.kind === "scale" ? [c.off, "One colour"] : [c.off]) {
      const panel = open(c, node);
      panel.pick(option);
      expect(panel.row("segment-count").hidden).toBe(true);
      const expected = option === "One colour" ? { ...other, track: "one_colour" } : other;
      expect(panel.collect()).toEqual({ changed: true, record: visual(c, expected) });
    }
  }
});
