import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, Owner, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
type Part = { type: string; question_id: string; children?: Part[] };
type Section = { id: number; public_id: string; content_json: string; continue_mode: string };
type MapRow = { id: number; section_id: number; question_id: string; fallback_value: string | null };
type SectionRecord = Section & { answer_maps: MapRow[] };
type Theme = { button_defaults: { fill?: string }; palette: { accent: string } };
type OwnerEdit = { owner: Owner; record: object; changed: boolean; paths: string[] };
type Provider = { label: string; read(): object | null | Promise<object | null>;
  write(record: object, paths: string[]): void | Promise<void>; why?: string };
type Change = { control: string; label: string; path: string; part: string | null };
type WidgetContext = { owner: Owner; controlId: string };
interface Client {
  records(owner: Owner, provider: Provider): void;
  select(record: Part | null): void;
  populate(entry: string, record: object, target?: { owner?: Owner; row?: number }): void;
  collect<T>(record: T): { record: T; changed: boolean };
  collectOwners(): OwnerEdit[];
  saveOwners(options?: { except: Owner[] }): Promise<{ saved: Owner[]; failed: { owner: Owner; message: string }[] }>;
  changes(): Change[];
  canSave(): boolean;
  on(event: "changes", fn: (changes: Change[]) => void): void;
  onInput(id: string): void;
  widget(id: string, impl: {
    mount(slot: MiniNode, ctx: WidgetContext): void;
    populate(record: SectionRecord, slot: MiniNode, ctx: WidgetContext): void;
    collect(record: SectionRecord, slot: MiniNode, ctx: WidgetContext): void;
  }): void;
}

function fixture<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(file, copy), "utf8"));
}
const entries: Record<string, string> = {
  QuestionHeadline: "part-headline", Subheadline: "part-subheadline", ButtonAnswerGroup: "part-choice",
  TwoButtonYesNo: "part-yes-no", IconCardAnswerGrid: "part-choice", Stack: "part-group",
  FreeTextQuestion: "part-free-text", EmailInputQuestion: "part-email", PhoneInputQuestion: "part-phone",
  DateQuestion: "part-date", ContinueButton: "part-button",
};
const choice = "part-choice";
const mapsId = choice + "/action/where-the-answer-goes";
const themeId = choice + "/content/other-label";
const partId = choice + "/content/help-line-under-the-answers";
const themePath = "button_defaults.fill";
const mapWidget = "test-section-map-row";
const mapControl = (entry: string) => entry === choice ? mapsId : entry + "/content/advanced/raw-part-data";
const themeControl = (entry: string) => entry === choice ? themeId : entry + "/action/name-in-reports";

function scalar(owner: Owner, path: string): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, absentOption: "" };
}
function provider(label: string, record: object | null) {
  return { label, read: vi.fn(() => record), write: vi.fn<Provider["write"]>() };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}
function* parts(nodes: Part[]): Generator<Part> {
  for (const node of nodes) {
    yield node;
    if (node.children) yield* parts(node.children);
  }
}

function page(extra: Record<string, Binding> = {}) {
  const bindings: Record<string, Binding> = { [partId]: scalar("part", "props.label") };
  for (const entry of new Set(Object.values(entries))) {
    const control = mapControl(entry);
    bindings[control] = { kind: "widget", owner: "section", widget: mapWidget, covers: [control], owns: ["answer_maps"] };
    bindings[themeControl(entry)] = scalar("funnel-theme", themePath);
  }
  Object.assign(bindings, extra);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: Object.values(entries), bindings, pending: [] }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([entries]);
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: 17, live: true }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ document, window });
  const client = window.__LG_INSPECTOR__;
  const panels = new Map(document.querySelectorAll("[data-insp-entry]").map(node => [node.getAttribute("data-insp-entry"), node]));
  const field = (id: string) => panels.get(id.split("/")[0]!)!.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  function type(id: string, value: string) {
    input(id).value = value;
    input(id).fire("input");
  }
  const widget = {
    mount: vi.fn((slot: MiniNode, _ctx: WidgetContext) => {
      const editor = document.createElement("input");
      editor.setAttribute("data-map-fallback", "");
      slot.appendChild(editor);
    }),
    populate: vi.fn((record: SectionRecord, slot: MiniNode, _ctx: WidgetContext) => {
      slot.querySelector("input")!.value = record.answer_maps?.[1]?.fallback_value ?? "";
    }),
    collect: vi.fn((scratch: SectionRecord, slot: MiniNode, _ctx: WidgetContext) => {
      scratch.answer_maps[1]!.fallback_value = slot.querySelector("input")!.value;
      scratch.continue_mode = "unowned scratch write";
    }),
  };
  client.widget(mapWidget, widget);
  function setFallback(value: string) {
    const editor = field(mapsId).querySelector("[data-map-fallback]")!;
    editor.value = value;
    editor.fire("change");
  }
  return { client, document, window, field, input, type, setFallback, widget };
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("C1 record providers in the shipped inspector", () => {
  let sections: Section[], rows: MapRow[], theme: Theme;
  beforeAll(() => {
    sections = fixture("sections.json");
    rows = fixture("section_answer_maps.json");
    const funnel = fixture<{ id: number; theme_json: string }[]>("funnels.json").find(row => row.id === 12)!;
    theme = JSON.parse(funnel.theme_json);
    expect(theme.button_defaults).toEqual({ fill: "fill" });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  function section(id = 12): SectionRecord {
    return { ...sections.find(row => row.id === id)!, answer_maps: rows.filter(row => row.section_id === id) };
  }
  function nodes(record = section()): Part[] { return JSON.parse(record.content_json).components; }

  it("collects no paths or writes across every part of five live-copy sections, including nested children", async () => {
    const ui = page();
    const inline = provider("Funnel theme", theme);
    ui.client.records("funnel-theme", inline);
    for (const id of [3, 4, 6, 12, 50]) {
      const record = section(id);
      const source = provider("Section", record);
      ui.client.records("section", source);
      const components = nodes(record);
      for (const node of parts(components)) {
        const entry = entries[node.type]!;
        const original = JSON.stringify(node);
        ui.client.select(node);
        expect(ui.input(themeControl(entry)).value).toBe("fill");
        expect(ui.widget.populate).toHaveBeenLastCalledWith(record, expect.anything(),
          expect.objectContaining({ controlId: mapControl(entry), owner: "section" }));
        const primary = ui.client.collect(node);
        expect(primary.changed).toBe(false);
        expect(JSON.stringify(primary.record)).toBe(original);
        expect(ui.client.collectOwners()).toEqual([]);
        expect(ui.client.changes()).toEqual([]);
        expect(ui.client.canSave()).toBe(false);
      }
      expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
      expect(source.write).not.toHaveBeenCalled();
      expect(JSON.stringify({ components })).toBe(record.content_json);
    }
    expect(inline.write).not.toHaveBeenCalled();
    expect(ui.widget.collect).not.toHaveBeenCalled();
  });

  it("keeps a funnel-theme scalar off the selected part", () => {
    // W0 section 12, content_json.components[2]. On the pre-C1 client the
    // same input writes button_defaults.fill onto this ButtonAnswerGroup.
    const ui = page();
    const node = nodes()[2]!;
    const original = JSON.stringify(node);
    const inline = provider("Funnel theme", theme);
    ui.client.records?.("funnel-theme", inline);
    ui.client.select(node);
    const observer = vi.fn();
    ui.client.on?.("changes", observer);
    ui.type(themeId, "outline");
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(JSON.stringify(node)).toBe(original);
    expect(ui.client.collectOwners()).toEqual([{ owner: "funnel-theme", record: { ...theme, button_defaults: { fill: "outline" } },
      changed: true, paths: [themePath] }]);
    expect(observer).toHaveBeenLastCalledWith([{ control: themeId, label: '"Other" label', part: null, path: themePath }]);
    expect(ui.client.canSave()).toBe(true);
    ui.type(themeId, "");
    expect(ui.client.collectOwners()[0]).toMatchObject({ record: { button_defaults: {} }, paths: [themePath] });
    ui.type(themeId, "fill");
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.client.canSave()).toBe(false);
    expect(inline.write).not.toHaveBeenCalled();
  });

  it("keeps one edited answer-map row across part and panel switches and writes the section once", async () => {
    const record = section();
    expect(record.answer_maps.map(row => row.id)).toEqual([47, 48]);
    const components = nodes(record);
    const node = components[2]!;
    expect(node.question_id).toBe(record.answer_maps[1]!.question_id);
    const source = provider("Section", record);
    const ui = page();
    ui.client.records("section", source);
    ui.client.select(node);
    expect(ui.client.collectOwners()).toEqual([]);
    ui.setFallback("new fallback");
    const edited = structuredClone(record);
    edited.answer_maps[1]!.fallback_value = "new fallback";
    const pending = [{ owner: "section", record: edited, changed: true, paths: ["answer_maps"] }];
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(ui.client.collectOwners()).toEqual(pending);
    expect(ui.widget.collect).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ owner: "section" }));
    ui.client.select(components[0]!);
    ui.client.select(null);
    expect(ui.client.collectOwners()).toEqual(pending);
    ui.client.select(node);
    expect(ui.field(mapsId).querySelector("input")!.value).toBe("new fallback");
    expect(ui.client.changes().map(change => change.path)).toEqual(["answer_maps"]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["section"], failed: [] });
    expect(source.write.mock.calls).toEqual([[edited, ["answer_maps"]]]);
    expect(ui.widget.collect).toHaveBeenCalledTimes(1);
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.client.canSave()).toBe(false);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(source.write).toHaveBeenCalledTimes(1);
    expect(record.answer_maps[1]!.fallback_value).toBeNull();
    expect(JSON.stringify({ components })).toBe(record.content_json);
  });

  it("disables missing and null owners, including direct input notifications", async () => {
    const ui = page();
    const node = nodes()[2]!;
    ui.client.select(node);
    expect(ui.input(themeId).disabled).toBe(true);
    expect(ui.field(themeId).hasAttribute("data-insp-unavailable")).toBe(true);
    expect(ui.field(themeId).textContent).toContain("Not available on this page.");
    const inline = { ...provider("Funnel theme", null), why: "Open the section from its funnel." };
    ui.client.records("funnel-theme", inline);
    expect(ui.field(themeId).textContent).toContain(inline.why);
    expect(ui.field(mapsId).hasAttribute("data-insp-unavailable")).toBe(true);
    ui.type(themeId, "ignored");
    ui.client.onInput(themeId);
    ui.client.onInput(mapsId);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.client.changes()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(inline.write).not.toHaveBeenCalled();
    expect(ui.widget.collect).not.toHaveBeenCalled();
  });

  it("resolves row paths against the section's list and keeps its other map rows intact", () => {
    const binding = scalar("section", "answer_maps.$row.fallback_value");
    const ui = page({ [themeId]: { ...binding, absentOption: undefined } });
    const record = section();
    const node = nodes(record)[2]!;
    ui.client.records("section", provider("Section", record));
    ui.client.populate(choice, node, { row: 0 });
    expect(ui.client.collectOwners()).toEqual([]);
    ui.type(themeId, "first");
    ui.client.populate(choice, node, { row: 1 });
    expect(ui.input(themeId).value).toBe("");
    ui.type(themeId, "second");
    expect(ui.client.collectOwners()[0]?.paths).toEqual(["answer_maps.0.fallback_value", "answer_maps.1.fallback_value"]);
    ui.type(themeId, "");
    const expected = structuredClone(record);
    expected.answer_maps[0]!.fallback_value = "first";
    expect(ui.client.collectOwners()).toEqual([{ owner: "section", record: expected, changed: true, paths: ["answer_maps.0.fallback_value"] }]);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
  });

  it("keeps an owner's custom selection and absent toggle when the Studio decorates the selected part", () => {
    const select = choice + "/style/picked-answer-colour";
    const toggle = choice + "/content/add-an-other-answer-that-opens-a-longer-list";
    const ui = page({
      [select]: scalar("funnel-theme", "palette.accent"),
      [toggle]: { ...scalar("section", "required"), absentOption: "On", valueMap: [{ option: "Off", stored: false }] },
    });
    const node = nodes()[2]!;
    ui.client.records("section", provider("Section", section()));
    ui.client.records("funnel-theme", provider("Funnel theme", theme));
    ui.client.select(node);
    Object.assign(ui.client, { studio: { selected: () => node, on: vi.fn() } });
    const display = ui.document.querySelector("script[data-insp-display]")!;
    new Script(display.textContent).runInNewContext({ document: ui.document, window: ui.window });
    expect(ui.input(select).value).toBe(theme.palette.accent);
    expect(ui.input(select).querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
    expect(ui.input(toggle).checked).toBe(true);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(ui.client.collectOwners()).toEqual([]);
  });

  it("repopulates only the resolving owner and retains the selected part's pending input", async () => {
    const ui = page();
    const components = nodes();
    const loading = deferred<object | null>();
    ui.client.records("section", provider("Section", section()));
    ui.client.records("funnel-theme", { label: "Funnel theme", read: () => loading.promise, write: vi.fn() });
    ui.client.select(components[0]!);
    ui.client.select(components[2]!);
    expect(ui.input(themeId).disabled).toBe(true);
    expect(ui.field(themeId).textContent).toContain("Loading…");
    expect(ui.client.collectOwners()).toEqual([]);
    ui.type(partId, "part draft");
    const input = ui.input(partId);
    const populateCount = ui.widget.populate.mock.calls.length;
    loading.resolve(theme);
    await vi.waitFor(() => expect(ui.input(themeId).disabled).toBe(false));
    expect(ui.input(themeId).value).toBe("fill");
    expect(ui.field(themeId).hasAttribute("data-insp-unavailable")).toBe(false);
    expect(ui.input(partId)).toBe(input);
    expect(input.value).toBe("part draft");
    expect(ui.widget.populate).toHaveBeenCalledTimes(populateCount);
    expect(ui.client.collect(components[2]!)).toMatchObject({ record: { props: { label: "part draft" } }, changed: true });
    expect(ui.client.collectOwners()).toEqual([]);
  });

  it("collects a section primary through collect(record) and excludes it from provider writes", async () => {
    const ui = page();
    const record = section();
    const redundant = provider("Section", null);
    ui.client.records("section", redundant);
    ui.client.records("funnel-theme", provider("Funnel theme", theme));
    ui.client.populate(choice, record, { owner: "section" });
    expect(ui.client.collect(record)).toEqual({ record, changed: false });
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.input(partId).disabled).toBe(true);
    ui.setFallback("section primary");
    ui.type(themeId, "outline");
    expect(ui.client.collect(record)).toMatchObject({ record: { answer_maps: [record.answer_maps[0], {
      ...record.answer_maps[1], fallback_value: "section primary",
    }], continue_mode: record.continue_mode }, changed: true });
    expect(ui.client.collectOwners().map(edit => edit.owner)).toEqual(["funnel-theme"]);
    expect(await ui.client.saveOwners()).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(redundant.read).not.toHaveBeenCalled();
    expect(redundant.write).not.toHaveBeenCalled();
    expect(record.answer_maps[1]!.fallback_value).toBeNull();
  });

  it("saves owners in order, skips exceptions and retains a rejected write for retry", async () => {
    const controls: [Owner, string][] = [
      ["theme", choice + "/action/name-in-reports"], ["funnel-theme", themeId],
      ["frame", choice + "/action/save-the-answer-as"], ["quote-area:progress", choice + "/action/if-it-is-not-answered-say"],
      ["section", partId],
    ];
    const ui = page(Object.fromEntries(controls.map(([owner, id]) => [id, scalar(owner, "settings.value")])));
    const order: Owner[] = [];
    let failing = true;
    for (const [owner] of controls) {
      ui.client.records(owner, { label: owner, read: () => ({ settings: {} }), write: (record, paths) => {
        order.push(owner);
        expect(record).toEqual({ settings: { value: owner } });
        expect(paths).toEqual(["settings.value"]);
        if (owner === "frame" && failing) return Promise.reject(new Error("Frame was updated elsewhere"));
      } });
    }
    const node = nodes()[2]!;
    ui.client.select(node);
    expect(ui.client.collectOwners()).toEqual([]);
    for (const [owner, id] of controls) ui.type(id, owner);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(await ui.client.saveOwners({ except: ["section"] })).toEqual({
      saved: ["quote-area:progress", "funnel-theme", "theme"], failed: [{ owner: "frame", message: "Frame was updated elsewhere" }],
    });
    expect(order).toEqual(["quote-area:progress", "frame", "funnel-theme", "theme"]);
    expect(ui.client.collectOwners().map(edit => edit.owner).sort()).toEqual(["frame", "section"]);
    expect(ui.client.canSave()).toBe(true);
    failing = false;
    expect(await ui.client.saveOwners()).toEqual({ saved: ["section", "frame"], failed: [] });
    expect(order.slice(4)).toEqual(["section", "frame"]);
    expect(ui.client.collectOwners()).toEqual([]);
    expect(ui.client.canSave()).toBe(false);
  });

  it("keeps an edit made while a provider write is in flight, including a revert to the opened value", async () => {
    const ui = page();
    const inline = provider("Funnel theme", theme);
    const started = deferred<void>();
    const finish = deferred<void>();
    inline.write.mockImplementationOnce(() => { started.resolve(); return finish.promise; });
    ui.client.records("funnel-theme", inline);
    const components = nodes();
    ui.client.select(components[2]!);
    expect(ui.client.collectOwners()).toEqual([]);
    ui.type(themeId, "outline");
    const saving = ui.client.saveOwners();
    await started.promise;
    ui.type(themeId, "fill");
    ui.client.select(components[0]!);
    finish.resolve();
    expect(await saving).toEqual({ saved: ["funnel-theme"], failed: [] });
    expect(ui.client.collectOwners()).toEqual([{ owner: "funnel-theme", record: theme, changed: true, paths: [themePath] }]);
    const [first, second] = await Promise.all([ui.client.saveOwners(), ui.client.saveOwners()]);
    expect(first.saved).toEqual(["funnel-theme"]);
    expect(second.saved).toEqual([]);
    expect(inline.write).toHaveBeenCalledTimes(2);
    expect(ui.client.collectOwners()).toEqual([]);
    expect(JSON.stringify({ components })).toBe(section().content_json);
  });
});
