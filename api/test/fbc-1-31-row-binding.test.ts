import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import type { Binding, ScalarBinding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenChoice, LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const sectionsFile = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const skipLiveCopy = !existsSync(sectionsFile) && process.env.REQUIRE_LIVE_COPY !== "1";
if (skipLiveCopy) console.warn("Skipping row binding tests because the live section copy is missing at " + sectionsFile.pathname);

type Grid = LeadgenComponentNode & { choices: LeadgenChoice[] };
const entry = "part-picture-answers";
const image: ScalarBinding = {
  kind: "scalar", owner: "part", path: "choices.$row.imageMediaId", key: "existing:choices.$row.imageMediaId",
};
const picker: WidgetBinding = {
  kind: "widget", widget: "test-row-picture", covers: ["pick"], owns: [image.path, "choices.$row.image_alt"],
};
const width: ScalarBinding = { kind: "scalar", owner: "part", path: "layout.width", key: "existing:layout.width", absentOption: "Auto" };

function unexpected(): never { throw new Error("An untouched or unbound control was read"); }

function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  function ", start + 1);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end);
}

// The picker supplies the stored image and alt text (ui-section-studio.ts:16507–16509).
function pickPicture(node: Grid, row: number, storageKey: string) {
  runInNewContext(["choiceIndexOf", "findChoice", "trimStr", "applyMediaPick"].map(studioFunction).join("\n")
    + "\napplyMediaPick(storageKey)", {
    storageKey, mediaPickTarget: { qid: node.question_id, value: { index: row, value: node.choices[row]!.value } },
    findRef: (qid: string) => qid === node.question_id && { node },
    closeMediaPicker() {}, afterModelChange() {}, renderChoiceEditor() {},
  });
}

type StudioSelection = { selectedQuestionId: string; selectedChoiceIndex: number; selectedChoiceValue: unknown };

function inspector(bindings: Record<string, Binding>, selected?: StudioSelection) {
  const controls = Object.entries(bindings).map(([id, binding]) => renderControl({
    id, label: id, t: binding.kind === "widget" ? "btns" : binding.kind === "scalar" && binding.valueMap ? "select" : "text",
    groupPath: [], tab: "Content", isNew: false,
  }, binding));
  const document = miniDocument(`<div data-insp-root data-insp-live="true"><div data-insp-entry="${entry}">${controls.join("")}</div></div>
    <script id="lg-inspector-bootstrap">${JSON.stringify({ bindings, typeMap: { ImageCardAnswerGrid: entry } })}</script>`);
  const selection = studioFunction("selectedChoiceObject") + "\n" + studioFunction("choiceIndexOf");
  const api = runInNewContext(selection + "\n" + inspectorClientScript() + "\nwindow.__LG_INSPECTOR__",
    { window: {}, document, ...selected });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return { api, field, input: (id: string) => field(id).querySelector("[data-insp-input]")! };
}

describe.skipIf(skipLiveCopy)("row-relative inspector bindings on the live section copy", () => {
  let grid: Grid;
  let widthOnly: LeadgenComponentNode;

  beforeAll(() => {
    const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(sectionsFile, "utf8"));
    const parts = (id: number): LeadgenComponentNode[] => JSON.parse(rows.find(row => row.id === id)!.content_json).components;
    grid = parts(22).find(node => node.type === "ImageCardAnswerGrid") as Grid;
    expect(grid.choices).toHaveLength(16);
    widthOnly = parts(11).find(node => node.layout?.width && Object.keys(node.layout).length === 1)!;
    expect(widthOnly.layout).toEqual({ width: "s" });
  });

  it("collects only the second choice's touched image and reports its concrete path", () => {
    const state = load(grid, { live: true });
    const bindings = { image: { ...image, row: 1 }, picker: { ...picker, row: 1 } };
    expect(collect(state, bindings, unexpected, unexpected)).toEqual({ record: grid, changed: false, paths: [] });
    touch(state, "image");
    const expected = structuredClone(grid);
    expected.choices[1]!.imageMediaId = "new-image.png";
    const edited = collect(state, bindings, () => "new-image.png", unexpected);
    expect(edited.paths).toEqual(["choices.1.imageMediaId"]);
    expect(edited.changed).toBe(true);
    expect(JSON.stringify(edited.record)).toBe(JSON.stringify(expected));
    expect(JSON.stringify(state.snapshot)).toBe(JSON.stringify(grid));
    expect(collect(state, bindings, () => grid.choices[1]!.imageMediaId, unexpected)).toEqual({ record: grid, changed: false, paths: [] });
  });

  it("populates the Studio's selected choice and flushes its pending edit before binding the third choice", () => {
    const part = structuredClone(grid);
    const expected = structuredClone(grid);
    const ui = inspector({ image, picker }, {
      selectedQuestionId: part.question_id, selectedChoiceIndex: 1, selectedChoiceValue: part.choices[1]!.value,
    });
    ui.api.widget(picker.widget, { collect(draft: Grid, _slot: MiniNode, ctx: { row: number }) {
      expect(ctx.row).toBe(2);
      pickPicture(draft, ctx.row, "third.png");
      draft.choices[0]!.imageMediaId = "unowned.png";
      draft.choices[ctx.row]!.label = "unowned label";
    } });
    ui.api.select(part);
    expect(ui.input("image").value).toBe(grid.choices[1]!.imageMediaId);
    ui.input("image").value = "second.png";
    ui.input("image").fire("input");
    ui.api.populate(entry, part, { row: 2 });
    expected.choices[1]!.imageMediaId = "second.png";
    expect(JSON.stringify(part)).toBe(JSON.stringify(expected));
    expect(ui.input("image").value).toBe(grid.choices[2]!.imageMediaId);
    expect(ui.api.collect(part)).toEqual({ record: part, changed: false });

    ui.api.onInput("picker");
    expected.choices[2]!.imageMediaId = "third.png";
    const result = ui.api.collect(part);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
  });

  it.each(["stored", "blank"])("copies only the picked image and the Studio's %s alt text", alt => {
    const part = structuredClone(grid);
    if (alt === "blank") part.choices[1]!.image_alt = "  ";
    const state = load(part, { live: true });
    touch(state, "pick");
    const result = collect(state, { picker: { ...picker, row: 1 } }, unexpected, (_id, scratch) => {
      const draft = scratch as Grid;
      pickPicture(draft, 1, "picked.png");
      draft.choices[0]!.image_alt = "unowned";
      draft.choices[2]!.imageMediaId = "unowned.png";
      draft.choices[1]!.value = "unowned";
    });
    const expected = structuredClone(part);
    expected.choices[1]!.imageMediaId = "picked.png";
    if (alt === "blank") expected.choices[1]!.image_alt = expected.choices[1]!.label;
    expect(result.paths).toEqual(alt === "blank" ? ["choices.1.imageMediaId", "choices.1.image_alt"] : ["choices.1.imageMediaId"]);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
  });

  it.each(["move", "rebuild", "remove"])("applies a pending edit to its original choice after a canvas %s", action => {
    const part = structuredClone(grid);
    const ui = inspector({ image });
    ui.api.populate(entry, part, { row: 1 });
    ui.input("image").value = "pending.png";
    ui.input("image").fire("input");
    const [picked] = part.choices.splice(1, 1);
    if (action !== "remove") part.choices.push(picked!);
    if (action === "rebuild") part.choices = structuredClone(part.choices);

    const expected = structuredClone(part);
    if (action !== "remove") expected.choices.at(-1)!.imageMediaId = "pending.png";
    const result = ui.api.collect(part);
    expect(result.changed).toBe(action !== "remove");
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    if (result.changed) {
      // Studio installs a successful collect in the component tree.
      expect(ui.api.collect(result.record).changed).toBe(false);
      ui.input("image").value = "next.png";
      ui.input("image").fire("input");
      expected.choices.at(-1)!.imageMediaId = "next.png";
      expect(JSON.stringify(ui.api.collect(result.record).record)).toBe(JSON.stringify(expected));
    }
  });

  it("ignores a missing list or an unselected, fractional or out-of-range row", () => {
    for (const part of [grid, widthOnly]) {
      const state = load(part, { live: true });
      touch(state, "image");
      touch(state, "pick");
      for (const row of [undefined, -1, 1.5, 16, ...(part === widthOnly ? [0] : [])]) {
        const result = collect(state, { image: { ...image, row }, picker: { ...picker, row } }, unexpected, unexpected);
        expect(result.paths).toEqual([]);
        expect(result.changed).toBe(false);
        expect(JSON.stringify(result.record)).toBe(JSON.stringify(part));
      }
    }
  });

  it("keeps an unmapped image and scopes a live unlock to the selected row", () => {
    const part = structuredClone(grid);
    const path = "choices.$row.value";
    const ui = inspector({
      image: { ...image, valueMap: [{ option: "Replacement", stored: "replacement.png" }] },
      value: { ...image, path, key: "existing:" + path, lock: { fields: [path], when: "live" } },
    });
    ui.api.populate(entry, part, { row: 1 });
    expect(ui.field("image").querySelector("[data-insp-custom-kept]")!.getAttribute("title")).toBe(grid.choices[1]!.imageMediaId);
    ui.api.onInput("image");
    ui.api.onInput("unlock:choices.1.value");
    ui.api.populate(entry, part, { row: 2 });
    expect(ui.input("value").disabled).toBe(true);
    ui.input("value").value = "foreign unlock";
    ui.api.onInput("value");
    expect(ui.api.collect(part)).toEqual({ record: grid, changed: false });
  });

  it("keeps an emptied live layout on selection change and preserves concurrent siblings", () => {
    for (const withSibling of [false, true]) {
      const part = structuredClone(widthOnly);
      const ui = inspector({ width });
      ui.api.populate(entry, part);
      ui.input("width").value = "Auto";
      ui.input("width").fire("input");
      if (withSibling) part.layout!.align = "center";
      ui.api.select(null);
      if (withSibling) expect(part.layout).toEqual({ align: "center" });
      // contract existing-funnels#A4, L1-16: the loaded layout survives the clear.
      else expect(part.layout).toEqual({});
    }
  });

  it("preserves a previously empty layout after setting and clearing its only child", () => {
    const part = { ...widthOnly, layout: {} };
    const state = load(part, { live: true });
    touch(state, "set");
    touch(state, "clear");
    const placement: WidgetBinding = { kind: "widget", widget: "placement", covers: ["set"], owns: ["layout"] };
    const result = collect(state, { placement, clear: width }, () => "Auto", (_id, scratch) => {
      (scratch as LeadgenComponentNode).layout!.width = "m";
    });
    expect(result).toEqual({ record: part, changed: false, paths: [] });
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(part));
  });
});
