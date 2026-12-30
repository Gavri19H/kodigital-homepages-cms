import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { collect, load, pendingChanges, touch, type PendingChange } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { miniDocument } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
type Section = { id: number; public_id: string; section_name: string; content_json: string };
type Change = Pick<PendingChange, "control" | "path" | "label"> & { part: string | null };
interface Client {
  changes(): Change[];
  canSave(): boolean;
  on(event: "changes", fn: (list: Change[]) => void): void;
  records(owner: "section", provider: { label: string; read(): Section; write(record: Section, paths: string[]): void }): void;
  select(part: Part | null): void;
  populate(entry: string, record: Part | Section, target?: { row: number }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  widget(id: string, impl: { collect(record: Part): void }): void;
  onInput(id: string): void;
}

const textWidth = "part-text/style/more-placement/width-in-its-row";
const buttonWidth = "part-button/style/more-style/width-in-its-row";
const buttonLabel = "part-button/content/label";
const raw = "part-text/content/advanced/raw-part-data";
const sectionName = "fn-outline/section/section-name";
const altText = "part-picture-answers/content/picture-description-for-screen-readers";
const sectionBinding: Binding = { kind: "scalar", owner: "section", path: "section_name", key: "existing:section_name" };
const labelBinding: Binding = { kind: "scalar", owner: "part", path: "props.label", key: "existing:props.label", absentOption: "" };
const altBinding: Binding = { kind: "scalar", owner: "part", path: "choices.$row.image_alt", key: "existing:choices.$row.image_alt" };
const bindings = { ...std("part-text"), ...std("part-button"), [sectionName]: sectionBinding,
  [buttonLabel]: labelBinding, [altText]: altBinding };
const sectionControl = CATALOGUE.find(entry => entry.id === "fn-outline")!.controls.find(c => c.id === sectionName)!;
const widthChange = { control: textWidth, path: "layout.width", label: "Width in its row", part: "Text" };

function unexpected(id: string): never { throw new Error("Untouched control read: " + id); }

function* parts(nodes: Part[]): Generator<Part> {
  for (const node of nodes) {
    yield node;
    if (node.children) yield* parts(node.children);
  }
}

function page(island = "", globals: Record<string, unknown> = {}) {
  // Wave A spec files are still stubs. Mount the shipped std bindings in the
  // real V2 renderer and use the catalogue's section control in its own panel.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([
    { lane: "1", entries: ["part-text", "part-button", "part-picture-answers", "fn-outline"], bindings, pending: [] },
  ]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([
    { TextBlock: "part-text", ContinueButton: "part-button", ImageCardAnswerGrid: "part-picture-answers" },
  ]);
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }));
  const panel = document.createElement("div");
  panel.setAttribute("data-insp-entry", "fn-outline");
  panel.hidden = true;
  panel.innerHTML = renderControl(sectionControl, sectionBinding);
  document.querySelector("[data-insp-root]")!.appendChild(panel);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  new Script(island + "\n" + inspectorClientScript()).runInNewContext({ document, window, ...globals });
  const client = window.__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  function pick(id: string, option: string) {
    field(id).querySelector(`[data-insp-option="${option}"]`)!.click();
  }
  function type(id: string, value: string) {
    const input = field(id).querySelector("[data-insp-input]")!;
    input.value = value;
    input.fire("input");
  }
  const list = () => document.querySelectorAll("[data-insp-changes] li").map(row => row.textContent);
  const saveLabel = () => document.querySelector("[data-insp-save-label]")!.textContent;
  return { client, pick, type, list, saveLabel, document };
}

function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  function ", start + 1);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end);
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("existing-funnels#A4 on the live section copy", () => {
  let sections: Section[];
  let text: Part;
  let button: Part;

  beforeAll(() => {
    sections = JSON.parse(readFileSync(copy, "utf8"));
    const section = sections.find(row => row.public_id === "lgs_01KY214MVF634HYGG32H9YG7EZ")!;
    const nodes: Part[] = JSON.parse(section.content_json).components;
    text = nodes.find(node => node.question_id === "q_mruh4230_8i4")!;
    button = nodes.find(node => node.type === "ContinueButton")!;
    expect(text.layout).toEqual({ width: "s" });
    expect(Object.keys(button.props!)).toEqual(["label"]);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("keeps Save off on every section and part before any touch, including nested and archived content", () => {
    const { client, saveLabel, list } = page();
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      client.populate("fn-outline", section);
      const content = JSON.parse(section.content_json) as { components: Part[] };
      expect(pendingChanges(load(section, { live: true }), bindings, unexpected, unexpected)).toEqual([]);
      expect(client.canSave()).toBe(false);
      for (const part of parts(content.components)) {
        client.select(part);
        expect(pendingChanges(load(part, { live: true }), bindings, unexpected, unexpected)).toEqual([]);
        expect(client.changes()).toEqual([]);
        expect(client.canSave()).toBe(false);
      }
      expect(JSON.stringify(content)).toBe(section.content_json);
    }
    expect(saveLabel()).toBe("Save 0 changes");
    expect(list()).toEqual(["Everything else unchanged"]);
  });

  it("reports the stored value and catalogue label, drops a revert and preserves the last property's parent", () => {
    const state = load(text, { live: true });
    touch(state, textWidth);
    const change = { control: textWidth, path: "layout.width", label: "Width in its row", before: "s" };
    expect(pendingChanges(state, bindings, () => "Full", unexpected)).toEqual([{ ...change, after: "full" }]);
    expect(pendingChanges(state, bindings, () => "Small", unexpected)).toEqual([]);
    expect(pendingChanges(state, bindings, () => "Auto", unexpected)).toEqual([{ ...change, after: undefined }]);
    expect(collect(state, bindings, () => "Auto", unexpected)).toEqual({
      record: { ...text, layout: {} }, changed: true, paths: [change.path],
    });
    const labelled = load(button, { live: true });
    touch(labelled, buttonLabel);
    expect(pendingChanges(labelled, bindings, () => "", unexpected)).toEqual([
      { control: buttonLabel, path: "props.label", label: "Label", before: button.props!.label, after: undefined },
    ]);
    expect(collect(labelled, bindings, () => "", unexpected).record).toEqual({ ...button, props: {} });
  });

  it("lists an explicit widget removal and filters unchanged owned paths and unowned scratch writes", () => {
    const state = load(text, { live: true });
    touch(state, raw);
    const reset = vi.fn((_id: string, scratch: unknown) => {
      const draft = scratch as Part;
      delete draft.layout;
      draft.question_id = "unowned";
    });
    expect(pendingChanges(state, bindings, unexpected, reset)).toEqual([
      { control: raw, path: "layout", label: "Raw part data", before: { width: "s" }, after: undefined },
    ]);
    expect(reset).toHaveBeenCalledOnce();
    const expected = { ...text };
    delete expected.layout;
    expect(collect(state, bindings, unexpected, reset)).toEqual({ record: expected, changed: true, paths: ["layout"] });
  });

  it("keeps a missing field absent when its empty control is touched", () => {
    const state = load(text, { live: true });
    const plain = { [buttonLabel]: { ...labelBinding, absentOption: undefined } };
    touch(state, buttonLabel);
    expect(pendingChanges(state, plain, () => "", unexpected)).toEqual([]);
    expect(collect(state, plain, () => "", unexpected)).toEqual({ record: text, changed: false, paths: [] });
  });

  it("publishes each touch across panels and returns to an empty list when both edits are undone", () => {
    const ui = page();
    const part = structuredClone(text);
    const section = { ...sections[0]! };
    const events: Change[][] = [];
    ui.client.on("changes", list => events.push(list));
    ui.client.select(part);
    ui.pick(textWidth, "Small");
    expect(events).toEqual([[]]);
    ui.pick(textWidth, "Auto");
    expect(events.at(-1)).toEqual([widthChange]);
    expect(ui.list()).toEqual(["Width in its row, Text changed", "Everything else unchanged"]);
    expect(ui.saveLabel()).toBe("Save 1 change");
    expect(ui.client.canSave()).toBe(true);
    // contract ENGINE-EXT C1, L1-X02 (adapted by L1-INT2-1)
    const write = vi.fn();
    ui.client.records("section", { label: "Section", read: () => section, write });
    ui.client.populate("fn-outline", section);
    expect(part).not.toHaveProperty("layout");
    ui.type(sectionName, section.section_name + " edited");
    expect(ui.client.changes()).toEqual([widthChange,
      { control: sectionName, path: "section_name", label: "Section name", part: null }]);
    expect(ui.list()).toEqual(["Width in its row, Text changed", "Section name changed", "Everything else unchanged"]);
    expect(ui.saveLabel()).toBe("Save 2 changes");
    ui.type(sectionName, section.section_name);
    ui.client.select(part);
    ui.pick(textWidth, "Small");
    expect(ui.client.canSave()).toBe(false);
    expect(ui.list()).toEqual(["Everything else unchanged"]);
    expect(ui.saveLabel()).toBe("Save 0 changes");
    expect(events.map(list => list.length)).toEqual([0, 1, 2, 1, 0]);
    expect(ui.client.collect(part).record).toEqual(text);
    expect(write).not.toHaveBeenCalled();
  });

  it("retains the first snapshot across an installed collect and prunes a layout introduced during editing", () => {
    const ui = page();
    const part = structuredClone(button);
    expect(part.layout).toBeUndefined();
    ui.client.select(part);
    ui.pick(buttonWidth, "Medium");
    const installed = ui.client.collect(part).record;
    expect(installed.layout).toEqual({ width: "m" });
    expect(ui.client.collect(installed).changed).toBe(false);
    expect(ui.client.changes()).toEqual([{ ...widthChange, control: buttonWidth, part: "Button" }]);
    ui.client.select(structuredClone(text));
    ui.client.select(installed);
    ui.pick(buttonWidth, "Auto");
    expect(ui.client.canSave()).toBe(false);
    expect(ui.client.collect(installed).record).toEqual(button);
    ui.client.select(null);
    expect(installed).toEqual(button);
  });

  it("restores a cleared width to its original JSON position after switching parts", () => {
    const ui = page();
    const nodes: Part[] = JSON.parse(sections.find(row => row.id === 22)!.content_json).components;
    const part = nodes.find(node => node.question_id === "q_msbrog62_jisc")!;
    expect(Object.keys(part.layout!)).toEqual(["align", "width", "nudge_x", "nudge_y"]);
    const original = JSON.stringify(part);
    ui.client.select(part);
    ui.pick(textWidth, "Auto");
    ui.client.select(null);
    ui.client.select(part);
    ui.pick(textWidth, "Small");
    expect(ui.client.canSave()).toBe(false);
    expect(JSON.stringify(ui.client.collect(part).record)).toBe(original);
    ui.client.select(null);
    expect(JSON.stringify(part)).toBe(original);
  });

  it("lists the concrete path of a moved answer and drops it when that answer's text is restored", () => {
    const ui = page(studioFunction("choiceIndexOf"));
    const nodes: Part[] = JSON.parse(sections.find(row => row.id === 22)!.content_json).components;
    const grid = nodes.find(node => node.type === "ImageCardAnswerGrid")!;
    const choices = grid.choices!;
    const original = choices[1]!.image_alt!;
    ui.client.populate("part-picture-answers", grid, { row: 1 });
    ui.type(altText, "Revised description");
    expect(ui.client.changes().map(change => change.path)).toEqual(["choices.1.image_alt"]);
    choices.push(choices.splice(1, 1)[0]!);
    const moved = choices.length - 1;
    expect(ui.client.changes().map(change => change.path)).toEqual([`choices.${moved}.image_alt`]);
    ui.client.populate("part-picture-answers", grid, { row: moved });
    expect(choices[moved]!.image_alt).toBe("Revised description");
    ui.type(altText, original);
    expect(ui.client.changes()).toEqual([]);
    ui.client.select(null);
    expect(choices[moved]!.image_alt).toBe(original);
  });

  it("tracks covered widget controls without collecting their untouched siblings", () => {
    const ui = page();
    const saveRaw = vi.fn((record: Part) => { delete record.layout; });
    ui.client.widget("advanced", { collect: saveRaw });
    ui.client.select(structuredClone(text));
    ui.pick(textWidth, "Full");
    expect(ui.client.changes()).toEqual([widthChange]);
    expect(saveRaw).not.toHaveBeenCalled();
    ui.pick(textWidth, "Small");
    const observer = vi.fn();
    ui.client.on("changes", observer);
    ui.client.onInput(raw);
    expect(observer).toHaveBeenCalledWith([{ control: raw, path: "layout", label: "Raw part data", part: "Text" }]);
    expect(ui.client.canSave()).toBe(true);
    expect(saveRaw).toHaveBeenCalledOnce();
  });

  it("publishes Undo and Redo from Studio history even when the edited parts are closed", () => {
    const model = { content: { components: [structuredClone(text), structuredClone(button)] } };
    const historyActions = {} as { undo(): boolean; redo(): boolean };
    const history = ["historyState", "historyPush", "historyUndo", "historyRedo", "restoreSnapshot", "findRef", "findRefIn"]
      .map(studioFunction).join("\n");
    const ui = page(`
      var state = model, undoStack = [], redoStack = [], UNDO_LIMIT = 50, lastPushFocus = null;
      var selectedQuestionId = null;
      function typingFocus() { return null; }
      function updateHistoryButtons() {}
      function isContainerType() { return false; }
      function typeMeta() { return {}; }
      function restoreMappings() {}
      function refreshAfterHistory() { window.__LG_INSPECTOR__.select(null); }
      ${history}
      var lastSnapshot = historyState();
      actions.undo = historyUndo;
      actions.redo = historyRedo;
    `, { model, actions: historyActions });
    const client = ui.client;
    Object.assign(client, { studio: { state: () => model } });
    const observer = vi.fn();
    client.on("changes", observer);
    client.select(model.content.components[0]!);
    ui.pick(textWidth, "Auto");
    client.select(model.content.components[1]!);
    ui.type(buttonLabel, "New label");
    client.select(null);
    expect(client.changes()).toHaveLength(2);
    expect(historyActions.undo()).toBe(true);
    expect(observer).toHaveBeenLastCalledWith([widthChange]);
    expect(historyActions.undo()).toBe(true);
    expect(client.canSave()).toBe(false);
    expect(observer).toHaveBeenLastCalledWith([]);
    expect(historyActions.redo()).toBe(true);
    expect(observer).toHaveBeenLastCalledWith([widthChange]);
    expect(ui.saveLabel()).toBe("Save 1 change");
  });
});
