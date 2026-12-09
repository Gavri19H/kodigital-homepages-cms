import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { collect, isUnchanged, load, touch } from "../src/admin/leadgen/inspector/binder";
import type { ScalarBinding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";

const path = fileURLToPath(new URL(
  "../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url,
));
type SectionRow = { id: number; section_name: string; headline_text: string; content_json: string };
type Content = { components: LeadgenComponentNode[] };

function part(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

const width = part("layout.width", {
  valueMap: [
    { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
    { option: "Large", stored: "l" }, { option: "Full", stored: "full" },
  ],
  absentOption: "Auto",
  seed: "drawn",
});
const reportName = part("question_key", { lock: { when: "live", fields: ["question_key"] } });
const rules: WidgetBinding = {
  kind: "widget", widget: "rules", covers: ["field", "comparison"], owns: ["design_overrides.size", "conditional"],
};
const bindings = { width, reportName, rules, row: part("layout.row", { seed: { value: "new-row" } }) };

function unexpected(id: string): never {
  throw new Error("Unexpected binder callback for " + id);
}

function* walk(components: LeadgenComponentNode[]): Generator<LeadgenComponentNode> {
  for (const node of components) {
    yield node;
    if (node.children) yield* walk(node.children);
  }
}

const hasLiveCopy = existsSync(path);
const skipLiveCopy = !hasLiveCopy && process.env.REQUIRE_LIVE_COPY !== "1";
if (skipLiveCopy) console.warn(`Skipping inspector binder live-copy tests because the evidence file is missing at ${path}`);

describe.skipIf(skipLiveCopy)("inspector binder on the live section copy", () => {
  let sections: { row: SectionRow; content: Content }[];
  let nodes: LeadgenComponentNode[];

  beforeAll(() => {
    if (!hasLiveCopy) throw new Error(`REQUIRE_LIVE_COPY=1 requires the live-copy evidence file at ${path}`);
    const rows: SectionRow[] = JSON.parse(readFileSync(path, "utf8"));
    sections = rows.map(row => ({ row, content: JSON.parse(row.content_json) as Content }));
    nodes = sections.flatMap(({ content }) => [...walk(content.components)]);
    expect(sections.length).toBeGreaterThan(0);
    expect(nodes.length).toBeGreaterThan(0);
  });

  it("round-trips every node and the stored content_json text without reading controls or applying seeds", () => {
    function roundTrip(node: LeadgenComponentNode): LeadgenComponentNode {
      const input = JSON.stringify(node);
      const state = load(node, { live: true });
      expect(JSON.stringify(state.snapshot)).toBe(input);
      expect(state.touched.size).toBe(0);
      const { record, changed, paths } = collect(state, bindings, unexpected, unexpected);
      expect(changed).toBe(false);
      expect(paths).toEqual([]);
      expect(JSON.stringify(record)).toBe(input);
      const output = record as LeadgenComponentNode;
      if (node.children) output.children = node.children.map(roundTrip);
      return output;
    }
    for (const { row, content } of sections) {
      const components = content.components.map(roundTrip);
      expect(JSON.stringify({ ...content, components }), "section " + row.id).toBe(row.content_json);
    }
  });

  it("maps a width selection and removes a layout emptied by Auto", () => {
    for (const node of nodes) {
      const input = JSON.stringify(node);
      const state = load(node, { live: true });
      touch(state, "width");
      const expected = structuredClone(node);
      const alreadyFull = node.layout?.width === "full";
      (expected.layout ??= {}).width = alreadyFull ? "s" : "full";
      expect(collect(state, bindings, () => alreadyFull ? "Small" : "Full", unexpected)).toEqual({
        record: expected, changed: true, paths: ["layout.width"],
      });

      const cleared = structuredClone(node);
      const hadWidth = node.layout?.width !== undefined;
      // L1-31: absent stays absent
      if (hadWidth && cleared.layout) {
        delete cleared.layout.width;
        if (Object.keys(cleared.layout).length === 0) delete cleared.layout;
      }
      expect(collect(state, bindings, () => "Auto", unexpected)).toEqual({
        record: cleared, changed: hadWidth, paths: hadWidth ? ["layout.width"] : [],
      });
      expect(JSON.stringify(state.snapshot)).toBe(input);
      expect(JSON.stringify(node)).toBe(input);
    }
  });

  it("prunes empty parents introduced earlier in the same collect and stops at an original parent", () => {
    const size: WidgetBinding = { kind: "widget", widget: "size", covers: ["size"], owns: ["design_overrides.size"] };
    const clear = part("design_overrides.size.width", { absentOption: "Auto" });
    for (const node of nodes) {
      const state = load(node, { live: true });
      touch(state, "size");
      touch(state, "clear");
      const result = collect(state, { size, clear }, () => "Auto", (_id, scratch) => {
        const draft = scratch as LeadgenComponentNode;
        ((draft.design_overrides ??= {}).size ??= {}).width = "l";
      });
      const expected = structuredClone(node);
      const before = node.design_overrides?.size?.width;
      if (expected.design_overrides?.size) delete expected.design_overrides.size.width;
      expect(result).toEqual({
        record: expected, changed: before !== undefined,
        paths: before === undefined ? [] : ["design_overrides.size", "design_overrides.size.width"],
      });
    }
  });

  it("prunes the layout a widget removes and a scalar recreates then empties in the same collect", () => {
    const node = nodes.find(n => n.layout?.width !== undefined)!;
    const state = load(node, { live: true });
    const placement: WidgetBinding = { kind: "widget", widget: "placement", covers: ["reset"], owns: ["layout"] };
    const controls = { placement, set: width, clear: width };
    for (const id of ["reset", "set", "clear"]) touch(state, id);
    const result = collect(state, controls, id => id === "set" ? "Large" : "Auto", (_id, scratch) => {
      delete (scratch as LeadgenComponentNode).layout;
    });
    // L1-31: absent stays absent
    const expected = structuredClone(node);
    delete expected.layout;
    expect(result).toEqual({ record: expected, changed: true, paths: ["layout", "layout.width"] });
  });

  it("keeps an unmatched stored width byte for byte until an exact mapped label replaces it", () => {
    for (const node of nodes) {
      // Exercise the real stored preset where present and the schema's custom
      // width form on nodes whose layout has no stored width.
      const record = node.layout?.width === undefined
        ? { ...node, layout: { ...node.layout, width: { custom_px: 320 } } } : node;
      const onlyOption = record.layout?.width === "full"
        ? { option: "Small", stored: "s" } : { option: "Full", stored: "full" };
      const limited = { width: { ...width, valueMap: [onlyOption] } };
      const state = load(record, { live: true });
      const input = JSON.stringify(record);
      expect(JSON.stringify(collect(state, limited, unexpected, unexpected).record)).toBe(input);
      touch(state, "width");
      for (const unmatched of ["Custom (kept)", onlyOption.option.toLowerCase(), undefined]) {
        expect(collect(state, limited, () => unmatched, unexpected)).toEqual({ record, changed: false, paths: [] });
      }
      expect(collect(state, limited, () => onlyOption.option, unexpected)).toEqual({
        record: { ...record, layout: { ...record.layout, width: onlyOption.stored } },
        changed: true, paths: ["layout.width"],
      });
    }
  });

  it("requires the confirmed question_key unlock on each live load", () => {
    for (const node of nodes) {
      const state = load(node, { live: true });
      touch(state, "reportName");
      touch(state, "unlock:reportName");
      expect(collect(state, bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });
      touch(state, "unlock:question_key");
      const key = node.question_id + "_edited";
      const result = collect(state, bindings, () => key, unexpected);
      expect(result).toEqual({ record: { ...node, question_key: key }, changed: true, paths: ["question_key"] });
      const reloaded = load(result.record, { live: true });
      touch(reloaded, "reportName");
      expect(collect(reloaded, bindings, unexpected, unexpected)).toEqual({
        record: result.record, changed: false, paths: [],
      });
    }
  });

  it("matches lock fields by full path or last segment and permits a draft edit", () => {
    const node = nodes[0]!;
    for (const field of ["layout.width", "width"]) {
      const locked = { width: { ...width, lock: { when: "live" as const, fields: [field] } } };
      const live = load(node, { live: true });
      touch(live, "width");
      touch(live, "unlock:width");
      expect(collect(live, locked, unexpected, unexpected).changed).toBe(false);
      touch(live, "unlock:layout.width");
      const draft = load(node, { live: false });
      touch(draft, "width");
      for (const state of [live, draft]) {
        expect(collect(state, locked, () => "Large", unexpected)).toEqual({
          record: { ...node, layout: { ...node.layout, width: "l" } }, changed: true, paths: ["layout.width"],
        });
      }
    }
  });

  it("collects a covered widget once and copies only its owned additions, changes and deletions", () => {
    const condition = nodes.find(node => node.conditional)!.conditional!;
    for (const node of nodes) {
      const input = JSON.stringify(node);
      const state = load(node, { live: true });
      touch(state, "field");
      touch(state, "comparison");
      let calls = 0;
      const result = collect(state, bindings, unexpected, (id, scratch) => {
        expect(id).toBe("rules");
        calls++;
        const draft = scratch as LeadgenComponentNode;
        delete draft.props;
        draft.question_key = "unowned";
        if (draft.conditional) delete draft.conditional;
        else draft.conditional = condition;
        if (draft.design_overrides?.size) delete draft.design_overrides;
        else draft.design_overrides = { size: { width: "l" }, corners: "unowned" };
      });
      const expected = structuredClone(node);
      if (node.conditional) delete expected.conditional;
      else expected.conditional = condition;
      if (expected.design_overrides?.size) delete expected.design_overrides.size;
      else (expected.design_overrides ??= {}).size = { width: "l" };
      expect(calls).toBe(1);
      expect(result).toEqual({ record: expected, changed: true, paths: ["conditional", "design_overrides.size"] });
      expect(JSON.stringify(state.snapshot)).toBe(input);
      expect(JSON.stringify(node)).toBe(input);
    }
  });

  it("scales numbers, preserves typed text and explicit false, and ignores missing input", () => {
    const node = nodes.find(n => !n.layout && n.props?.text === undefined && n.required === undefined)!;
    const controls = {
      x: part("layout.nudge_x", { number: { scale: 4 } }), y: part("layout.nudge_y", { number: {} }),
      text: part("props.text"), required: part("required", { valueMap: [{ option: "Off", stored: false }] }),
      row: bindings.row,
    };
    const values: Record<string, unknown> = { x: "-2", y: 0, text: "  Two lines\n ", required: "Off" };
    const state = load(node, { live: false });
    Object.keys(values).forEach(id => touch(state, id));
    const expected = {
      ...node, layout: { ...node.layout, nudge_x: -8, nudge_y: 0 },
      props: { ...node.props, text: values.text }, required: false,
    };
    const paths = ["layout.nudge_x", "layout.nudge_y", "props.text", "required"];
    expect(collect(state, controls, id => values[id], unexpected)).toEqual({ record: expected, changed: true, paths });
    for (const missing of [undefined, null, "", " ", "not a number"]) {
      const numeric = load(node, { live: true });
      touch(numeric, "x");
      expect(collect(numeric, controls, () => missing, unexpected)).toEqual({ record: node, changed: false, paths: [] });
    }
  });

  it("reports net changed paths once and preserves key order when a later binding restores a width", () => {
    const node = nodes.find(n => n.layout?.width && Object.keys(n.layout).at(-1) !== "width")!;
    const initial = width.valueMap!.find(option => option.stored === node.layout!.width)!.option;
    const state = load(node, { live: true });
    const observer: WidgetBinding = { kind: "widget", widget: "placement", covers: ["check"], owns: ["layout.width"] };
    const controls = { clear: width, observer, restore: width };
    for (const id of ["clear", "check", "restore"]) touch(state, id);
    const observe = (_id: string, scratch: unknown) => {
      expect((scratch as LeadgenComponentNode).layout).not.toHaveProperty("width");
    };
    const restored = collect(state, controls, id => id === "clear" ? "Auto" : initial, observe);
    expect(restored).toEqual({ record: node, changed: false, paths: [] });
    expect(JSON.stringify(restored.record)).toBe(JSON.stringify(node));
    const other = initial === "Small" ? "Medium" : "Small";
    expect(collect(state, controls, id => id === "clear" ? "Auto" : other, observe).paths).toEqual(["layout.width"]);
  });

  it("isolates nested input, snapshot and output and compares their JSON text including key order", () => {
    const parent = structuredClone(nodes.find(n => n.children?.length)!);
    const input = JSON.stringify(parent);
    const state = load(parent, { live: true });
    parent.children![0]!.question_key = "input edit";
    expect(isUnchanged(state, parent)).toBe(false);
    const output = collect(state, bindings, unexpected, unexpected).record as LeadgenComponentNode;
    expect(JSON.stringify(output)).toBe(input);
    const reordered = Object.fromEntries(Object.entries(output).reverse());
    expect(isUnchanged(state, reordered)).toBe(false);
    output.children![0]!.question_key = "output edit";
    expect(JSON.stringify(state.snapshot)).toBe(input);
  });

  it("runs the four exported function sources in a fresh VM with the same results on a section row", () => {
    const imported = { load, touch, collect, isUnchanged };
    const embedded: typeof imported = runInNewContext(`(function () {
      var load = ${load.toString()};
      var touch = ${touch.toString()};
      var isUnchanged = ${isUnchanged.toString()};
      var collect = ${collect.toString()};
      return { load, touch, collect, isUnchanged };
    })()`);
    function editRow(binder: typeof imported) {
      const { row } = sections[0]!;
      const controls = {
        name: { ...part("section_name"), owner: "section" as const },
        headline: { kind: "widget" as const, widget: "headline", covers: ["edit"], owns: ["headline_text"] },
      };
      const state = binder.load(row, { live: true });
      const original = binder.collect(state, controls, unexpected, unexpected);
      for (const id of ["name", "name", "edit"]) binder.touch(state, id);
      const edited = binder.collect(state, controls, () => row.section_name + " edited", (_id, scratch) => {
        const draft = scratch as SectionRow;
        expect(draft.section_name).toBe(row.section_name + " edited");
        draft.headline_text += " edited";
        draft.content_json = "";
      });
      return {
        snapshot: state.snapshot, live: state.live, touched: [...state.touched], original, edited,
        before: binder.isUnchanged(state, original.record), after: binder.isUnchanged(state, edited.record),
      };
    }
    const result = editRow(imported);
    expect(result.edited.paths).toEqual(["headline_text", "section_name"]);
    expect([result.before, result.after]).toEqual([true, false]);
    expect(JSON.stringify(editRow(embedded))).toBe(JSON.stringify(result));
  });
});
