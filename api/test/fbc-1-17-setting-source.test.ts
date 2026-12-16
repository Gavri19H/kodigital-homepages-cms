import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { lazyWidgetChunkFile, lazyWidgetChunkUrl } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, inspectorClientScriptLazy, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { styleBindings } from "../src/admin/leadgen/inspector/spec/exact-style";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, Owner, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { choiceInputs, productionIds, styleRowIds } from "./helpers/catalogue-rows";
import { miniDocument } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const choice = "part-choice";
const existing = "existing-funnels";
const registeredSpecs = specs.SPEC_FILES;
const width = choice + "/style/more-style/width-in-its-row";
const gap = choice + "/style/gap-between-answers";
const colour = choice + "/style/picked-answer-colour";
const help = choice + "/content/help-line-under-the-answers";
const preference = CATALOGUE.find(entry => entry.id === existing)!.controls.find(c =>
  c.label === "Show where each setting comes from (theme, template or the part)")!;
const storageKey = "lg-inspector-show-sources";
const slotHtml = "<span data-lg-source hidden></span>";

interface Inspector {
  populate(entry: string, record: object | null, target?: { owner?: Owner; row?: number }): void;
  showSources(on: boolean): void;
  sourceOf(id: string): "part" | "section" | "theme" | "template" | "funnel" | "kept" | null;
  changes(): unknown[];
  canSave(): boolean;
  collect(record: object): { record: object; changed: boolean };
  records(owner: Owner, provider: { read(): object | null; write(): void }): void;
  collectOwners(): unknown[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  on(event: "changes", fn: () => void): void;
}

function scalar(owner: Owner, path: string, extra: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner, path, key: "existing:" + path, ...extra };
}

function page(extra: Record<string, Binding> = {}, entries = [choice], browser = {}, served = false) {
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([...registeredSpecs, { lane: "1", entries, bindings: extra, pending: [] }]);
  const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries, served });
  const document = miniDocument(html);
  const window = browser as { __LG_INSPECTOR__: Inspector };
  const fetch = vi.fn(() => { throw new Error("Unexpected request"); });
  const script = served ? lazyWidgetChunkFile() + "\n" + inspectorClientScriptLazy(lazyWidgetChunkUrl()) : inspectorClientScript();
  new Script(script).runInNewContext({ document, window, fetch });
  const client = window.__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = field(preference.id).querySelector('input[role="switch"]')!;
  function expectSource(id: string, source: ReturnType<Inspector["sourceOf"]>, label = "") {
    expect(client.sourceOf(id), id).toBe(source);
    // A widget may draw the rows it covers inside its own row (P01's units block); each row keeps its own one span.
    const slots = field(id).querySelectorAll("[data-lg-source]").filter(slot => slot.closest("[data-insp-control]") === field(id));
    expect(slots.map(slot => [slot.textContent, slot.hidden]), id).toEqual([[label, !label]]);
  }
  return { html, document, field, input, client, expectSource, window, fetch };
}

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
  };
}

afterEach(() => { vi.restoreAllMocks(); });

it("renders one empty, hidden span on every bound or widget-covered field, including nested controls", () => {
  const link = choice + "/content/pre-picked-answer";
  const swap = choice + "/style/look";
  const ui = page({ [link]: { kind: "link", to: "/admin/leadgen" }, [swap]: { kind: "swap", options: [] } });
  // contract existing-funnels#N1, L1-INT6-2. L3-21 registered the Choice-specific scalars and widget rows.
  const bindings = new Map([...specs.SPEC_FILES.flatMap(file => Object.entries(file.bindings)), ...Object.entries(styleBindings)]);
  for (const binding of [...bindings.values()]) {
    if (binding.kind === "widget") for (const id of binding.covers) bindings.set(id, binding);
  }
  const fields = ui.document.querySelectorAll(`[data-insp-entry="${choice}"] [data-insp-control]`);
  const bound = fields.filter(field => bindings.has(field.getAttribute("data-insp-control")!));
  expect(bound.length).toBeGreaterThan(0);
  // These four production controls are pending with the dynamic lanes off.
  const pending = [
    "part-choice/animation/when-an-answer-is-picked", "part-choice/animation/when-the-answer-is-wrong",
    "part-choice/style/more-style/pull-up-over-the-part-above",
    "part-choice/style/more-style/space-above-and-below-overrides-the-section-gap",
  ];
  expect([...bindings.keys(), ...pending].filter(id => id.startsWith(choice + "/")).sort())
    .toEqual([...productionIds("part-choice"), "part-choice/style/more-style/element"].sort());
  expect(fields.map(field => field.getAttribute("data-insp-control"))).toEqual(styleRowIds("part-choice"));
  expect(Buffer.byteLength(slotHtml)).toBe(35);
  expect(Buffer.byteLength(ui.html) - Buffer.byteLength(ui.html.replaceAll(slotHtml, ""))).toBe(35 * bound.length);
  for (const field of fields) {
    const id = field.getAttribute("data-insp-control")!;
    // A widget may draw the rows it covers inside its own row (P01's units block); each row keeps its own one span.
    const slots = field.querySelectorAll("[data-lg-source]").filter(slot => slot.closest("[data-insp-control]") === field);
    expect(field.hasAttribute("data-insp-pending"), id).toBe(!bindings.has(id));
    expect(slots.map(slot => [slot.tagName, slot.hidden, slot.textContent]), id)
      .toEqual(bindings.has(id) ? [["SPAN", true, ""]] : []);
  }
  const part = { type: "ButtonAnswerGroup", props: {} };
  const labels = { theme: "Theme", section: "This screen", funnel: "Funnel" };
  const namedDefaults: Record<string, keyof typeof labels> = {
    Theme: "theme", "Theme: Brand": "theme", "Section gap": "section", "Funnel default": "funnel",
  };
  // The Choice grid, answer text and row placement also inherit the design without an explicit Theme option.
  const themePaths = new Set([
    "design_overrides.columns", "design_overrides.size.height", "design_overrides.gridGap",
    "props.choice_text.align", "props.choice_text.emphasis", "props.choice_text.size", "layout.width", "layout.align",
  ]);
  ui.client.populate(choice, part);
  expect(choiceInputs(ui.document, choice)).toHaveLength(7);
  ui.client.showSources(true);
  for (const field of bound) {
    const id = field.getAttribute("data-insp-control")!;
    const binding = bindings.get(id)!;
    let source: keyof typeof labels | null = null;
    if (binding.kind === "scalar" && binding.owner === "part" && (!binding.forTypes || binding.forTypes.includes(part.type))) {
      // Slice P01's colour rows name their theme role ("Theme: Text", "Theme: Brand"): the theme is their source too.
      source = namedDefaults[binding.absentOption ?? ""] ?? ((binding.absentOption ?? "").startsWith("Theme: ") ? "theme" : null)
        ?? (themePaths.has(binding.path) ? "theme" : null);
    }
    ui.expectSource(id, source, source ? labels[source] : "");
  }
  expect(ui.client.sourceOf("unknown")).toBeNull();
  expect(ui.client.collect(part)).toEqual({ record: part, changed: false });
});

it("clears the source when optional help is erased and keeps the source of an inherited button look", () => {
  const button = "part-button";
  const ui = page({}, [choice, button]);
  const part = { type: "ButtonAnswerGroup", props: { helper: "Pick one answer" } };
  ui.client.populate(choice, part);
  ui.client.showSources(true);
  ui.expectSource(help, "part", "This part");
  const input = ui.field(help).querySelector("[data-insp-input]")!;
  input.value = "";
  input.fire("input");
  ui.expectSource(help, null);
  expect(ui.client.collect(part)).toEqual({ record: { type: part.type, props: {} }, changed: true });

  const buttonPart = { type: "ContinueButton", props: {} };
  ui.client.populate(button, buttonPart);
  ui.expectSource(button + "/style/look", "theme", "Theme");
  ui.expectSource(button + "/style/position", null);
  expect(ui.client.collect(buttonPart)).toEqual({ record: buttonPart, changed: false });
});

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("existing-funnels#N1 on the W0 live copy", () => {
  type Part = { type: string; question_id: string; layout?: { width?: string }; design_overrides?: { gridGap?: string } };
  function livePart(section: number, id: string): Part {
    const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
    const parts: Part[] = JSON.parse(rows.find(row => row.id === section)!.content_json).components;
    return parts.find(part => part.question_id === id)!;
  }

  it("shows the stored width, an absent width with a surviving parent, and the catalogue's kept 2rem gap", async () => {
    const localStorage = storage();
    // The copied legacy gap is a CSS length. This catalogue picker offers named sizes.
    const gapBinding = scalar("part", "design_overrides.gridGap", { valueMap: [
      { option: "Extra small", stored: "xs" }, { option: "Small", stored: "s" }, { option: "Medium", stored: "m" },
      { option: "Large", stored: "l" }, { option: "Extra large", stored: "xl" },
    ] });
    const ui = page({ [gap]: gapBinding }, [choice], { localStorage });
    const stored = livePart(12, "q_mrujgpg7_5n4f");
    const inherited = livePart(41, "q_msyff0y3_6ee3");
    const originals = [stored, inherited].map(part => JSON.stringify(part));
    expect(stored.layout?.width).toBe("m");
    expect(inherited.layout).toEqual({ align: "center" });
    expect(stored.design_overrides?.gridGap).toBe("2rem");
    const notify = vi.fn();
    ui.client.on("changes", notify);
    ui.client.populate(choice, stored);
    expect(ui.input.checked).toBe(preference.drawn);
    ui.expectSource(width, "part");
    ui.expectSource(gap, "kept");
    // Check the actual startup caption before opening Style. Once the
    // picker mounts, the original CSS length must remain available.
    const startup = page({ [gap]: gapBinding }, [choice], {}, true);
    startup.client.populate(choice, stored);
    expect(startup.field(gap).querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
    expect(startup.client.collect(stored)).toEqual({ record: stored, changed: false });
    const kept = ui.field(gap).querySelector("[data-insp-custom-kept]")!;
    expect(kept.getAttribute("title")).toBe("2rem");
    expect(kept.disabled).toBe(true);
    expect(ui.field(gap).querySelectorAll("[data-exact-custom]")).toHaveLength(1);
    expect(localStorage.setItem).not.toHaveBeenCalled();

    ui.input.checked = true;
    ui.input.fire("input");
    ui.input.fire("change");
    expect(localStorage.setItem.mock.calls).toEqual([[storageKey, "1"]]);
    ui.expectSource(width, "part", "This part");
    ui.expectSource(gap, "kept", "Kept (old value)");
    ui.client.populate(choice, inherited);
    ui.expectSource(width, "theme", "Theme");
    expect(ui.field(width).querySelector('[aria-pressed="true"]')?.textContent).toBe("Auto");
    expect(ui.field(gap).querySelector("[data-insp-custom-kept]")).toBeNull();
    ui.client.showSources(false);
    ui.expectSource(width, "theme");
    expect(ui.input.checked).toBe(false);
    expect(localStorage.setItem.mock.calls).toEqual([[storageKey, "1"], [storageKey, "0"]]);

    for (const [i, part] of [stored, inherited].entries()) {
      ui.client.populate(choice, part);
      expect(ui.client.changes()).toEqual([]);
      expect(ui.client.canSave()).toBe(false);
      const collected = ui.client.collect(part);
      expect(collected.changed).toBe(false);
      expect(JSON.stringify(collected.record)).toBe(originals[i]);
      expect(JSON.stringify(part)).toBe(originals[i]);
    }
    expect(ui.client.collectOwners()).toEqual([]);
    expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(notify).not.toHaveBeenCalled();
    expect(ui.fetch).not.toHaveBeenCalled();
  });
});

it("keeps the preference in its catalogue tab, restores it after reload and preserves pending edits", () => {
  const localStorage = storage();
  const ui = page({}, [existing, choice], { localStorage });
  const entry = ui.input.closest("[data-insp-entry]")!;
  expect(entry.getAttribute("data-insp-entry")).toBe(existing);
  expect(ui.input.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")).toBe("When it opens");
  expect(ui.input.disabled).toBe(false);
  expect(ui.field(preference.id).textContent).toBe("Show setting sources");
  const part = { type: "ButtonAnswerGroup", layout: { width: "s" } };
  ui.client.populate(existing, part);
  ui.input.checked = true;
  ui.input.fire("change");
  expect(ui.client.sourceOf(preference.id)).toBeNull();
  expect(ui.client.collect(part)).toEqual({ record: part, changed: false });
  ui.client.populate(choice, part);
  ui.expectSource(width, "part", "This part");
  ui.field(width).querySelector('[data-insp-option="Auto"]')!.click();
  ui.expectSource(width, "theme", "Theme");
  const changes = ui.client.changes();
  const collected = ui.client.collect(part);
  expect(changes).toHaveLength(1);
  expect(collected).toEqual({ record: { type: part.type, layout: {} }, changed: true });
  ui.client.showSources(false);
  ui.client.showSources(true);
  expect(ui.client.changes()).toEqual(changes);
  expect(ui.client.collect(part)).toEqual(collected);
  ui.client.populate(choice, null);
  ui.expectSource(width, null);
  const writes = localStorage.setItem.mock.calls.length;
  const reopened = page({}, [choice], { localStorage });
  expect(reopened.input.checked).toBe(true);
  reopened.client.populate(choice, { type: part.type, layout: { width: "m" } });
  reopened.expectSource(width, "part", "This part");
  expect(localStorage.setItem.mock.calls).toHaveLength(writes);
});

it("works in memory when the browser blocks access to localStorage", () => {
  const ui = page({}, [choice], { get localStorage(): never { throw new Error("Storage is blocked"); } });
  const part = { type: "ButtonAnswerGroup", layout: { width: "s" } };
  ui.client.populate(choice, part);
  expect(ui.input.checked).toBe(false);
  ui.client.showSources(true);
  expect(ui.input.checked).toBe(true);
  ui.expectSource(width, "part", "This part");
  ui.input.checked = false;
  ui.input.fire("change");
  ui.expectSource(width, "part");
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collect(part)).toEqual({ record: part, changed: false });
});

it("uses each loaded owner's leaf and labels saved and inline themes separately", async () => {
  const cases = [
    { id: help, owner: "section", source: "section", label: "This screen", fallback: "theme", inherited: "Theme" },
    { id: choice + "/action/name-in-reports", owner: "theme", source: "theme", label: "Saved theme", fallback: "theme", inherited: "Theme" },
    { id: choice + "/content/pre-picked-answer", owner: "funnel-theme", source: "theme", label: "This funnel's theme", fallback: "theme", inherited: "Theme" },
    { id: choice + "/style/answer-text-size", owner: "frame", source: "template", label: "Template", fallback: "template", inherited: "Template" },
    { id: choice + "/action/must-be-answered", owner: "quote-area:popups", source: "funnel", label: "Funnel", fallback: "funnel", inherited: "Funnel" },
    { id: choice + "/action/if-it-is-not-answered-say", owner: "offer", source: null, label: "", fallback: null, inherited: "" },
    { id: choice + "/action/save-the-answer-as", owner: "site", source: null, label: "", fallback: null, inherited: "" },
  ] as const;
  const ui = page(Object.fromEntries(cases.map(({ id, owner }) => [id, scalar(owner, "setting.value")])));
  const write = vi.fn();
  for (const { owner } of cases) ui.client.records(owner, { read: () => ({ setting: { value: false } }), write });
  const part = { type: "ButtonAnswerGroup", setting: {} };
  ui.client.populate(choice, part);
  ui.client.showSources(true);
  for (const { id, source, label } of cases) ui.expectSource(id, source, label);
  for (const { owner } of cases) ui.client.records(owner, { read: () => ({ setting: {} }), write });
  for (const { id, fallback, inherited } of cases) ui.expectSource(id, fallback, inherited);
  ui.client.records("theme", { read: () => null, write });
  ui.expectSource(cases[1].id, null);
  expect(ui.client.changes()).toEqual([]);
  expect(await ui.client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(write).not.toHaveBeenCalled();
});

it("resolves the selected row and alternate option path and clears sources when a row disappears", () => {
  const binding = scalar("part", "choices.$row.gap", { absentOption: "Section gap", valueMap: [
    { option: "Medium", stored: 0, path: "choices.$row.legacy_gap" },
  ] });
  const ui = page({ [gap]: binding });
  const part = { type: "ButtonAnswerGroup", choices: [{ legacy_gap: 0 }, { legacy_gap: "old" }, {}] };
  ui.client.showSources(true);
  for (const [row, [source, label]] of ([
    ["part", "This part"], ["kept", "Kept (old value)"], ["section", "This screen"], [null, ""],
  ] as const).entries()) {
    ui.client.populate(choice, part, { row });
    ui.expectSource(gap, source, label);
    expect(ui.client.collect(part)).toEqual({ record: part, changed: false });
  }
  expect(ui.client.changes()).toEqual([]);
});

it("recognizes the Studio's fixed colour picker's kept option and drops it on a matching record", () => {
  const ui = page({ [colour]: scalar("part", "design_overrides.buttonBackground", { colour: "theme-role" }) });
  let part = { type: "ButtonAnswerGroup", design_overrides: { buttonBackground: "#aabbcc" } };
  const select = ui.field(colour).querySelector("select")!;
  let selectListener: () => void;
  Object.assign(ui.client, { studio: {
    selected: () => part,
    state: () => ({ content: { components: [part] } }),
    on(event: string, fn: () => void) { if (event === "select") selectListener = fn; },
  } });
  ui.client.populate(choice, part);
  ui.client.showSources(true);
  new Script(ui.document.querySelector("script[data-insp-display]")!.textContent)
    .runInNewContext({ document: ui.document, window: ui.window });
  expect(select.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  ui.expectSource(colour, "kept", "Kept (old value)");
  part = { ...part, design_overrides: { buttonBackground: "brand_primary" } };
  ui.client.populate(choice, part);
  selectListener!();
  expect(select.querySelector("[data-insp-custom-kept]")).toBeNull();
  ui.expectSource(colour, "part", "This part");
  expect(ui.client.collect(part)).toEqual({ record: part, changed: false });
});
