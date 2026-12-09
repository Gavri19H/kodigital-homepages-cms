import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { QUESTION_TILES, spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { searchParts } from "../src/admin/leadgen/studio/add-part";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { groups } from "../src/public/leadgen/dynamic/l2/tick-box";
import sections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const rangeGroup = "part-dropdown/content/fill-answers-from-a-number-range";
const row = sections.find(section => section.id === 17)!;
const savedContent = (): LeadgenSectionContent => JSON.parse(row.content_json);
const dropdown = (content: LeadgenSectionContent) => content.components.find(node => node.type === "DropdownQuestion")!;

beforeAll(() => {
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx =>
    render(ctx, { entries: ["part-dropdown", "part-car", "part-yes-no", "part-tick-box"] }));
});
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function studio(content = savedContent(), clock: new () => Date = Date) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Range and consent", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose an answer", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 1, required_fields_total: 1,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row.public_id, quoteId: null });
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script>");
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const island: {
    select(id: string): void;
    insert(type: string, target: { where: "end" }, children?: readonly string[], props?: Record<string, unknown>): LeadgenComponentNode;
    collectSection(): { content_json: string };
    changes(): { path: string }[];
  } = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, insert: inspectorApi.studio.insert, collectSection: collectSection, changes: inspectorApi.changes };
  }());`, { document, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    // Auxiliary Studio lookups have no data for this isolated section.
    fetch: async () => Response.json({}), URLSearchParams, Date: clock, setTimeout: vi.fn(), clearTimeout: vi.fn() });
  island.select(dropdown(content).question_id);
  const group = document.querySelector(`[data-insp-group="${rangeGroup}"]`)!;
  const input = (name: string) => group.querySelector(`[data-insp-control="${rangeGroup}/${name}"]`)!.querySelector("input")!;
  function set(name: string, value: string) {
    const field = input(name);
    field.value = value;
    field.fire("input");
    field.fire("change");
  }
  const order = (label: string) => group.querySelectorAll("[data-insp-option]").find(button => button.textContent === label)!;
  const fill = () => group.querySelector("[data-choice-range-fill]")!.click();
  const json = () => island.collectSection().content_json;
  const saved = (): LeadgenSectionContent => JSON.parse(json());
  const answerRows = () => document.querySelector("[data-inspector-choices]")!.querySelectorAll("[data-choice-row]");
  return { document, island, group, input, set, order, fill, json, saved, answerRows };
}

it("covers every drawn range input with the choices widget and keeps the car database separate", () => {
  const ids = ["from", "to", "step", "order"].map(key => rangeGroup + "/" + key);
  const bindings = Object.values(spec.bindings).filter(binding => binding.kind === "widget" && binding.covers.includes(ids[0]!));
  expect(bindings).toHaveLength(1);
  expect(bindings[0]).toMatchObject({ widget: "answers-table", owns: ["choices"], covers: expect.arrayContaining(ids) });
  for (const id of ids) expect(spec.pending).not.toContain(id);
  expect(engine.entryForNode({ type: "DropdownQuestion", props: { choice_source: "vehicle", vehicle_asks: "year" } })).toBe("part-car");
  expect(CATALOGUE.find(entry => entry.id === "part-car")!.controls.some(c => c.id.includes("fill-answers-from"))).toBe(false);
});

it("fills an empty dropdown newest first using the year at click time and round-trips a repeat fill", () => {
  const content = savedContent();
  delete dropdown(content).choices;
  let year = 2026;
  class StudioDate extends Date { override getFullYear() { return year; } }
  const ui = studio(content, StudioDate);
  expect(ui.group.querySelector("summary")?.textContent).toBe("Fill answers from a number range");
  expect(ui.input("from").value).toBe("1940");
  expect(ui.input("to").getAttribute("placeholder")).toBe("This year − 18");
  expect(ui.input("step").value).toBe("1");
  expect(ui.order("High to low").getAttribute("aria-pressed")).toBe("true");
  expect(ui.island.changes()).toEqual([]);
  expect(ui.json()).toBe(JSON.stringify(content));

  year = 2027;
  ui.fill();
  ui.fill();
  const years = Array.from({ length: 2009 - 1940 + 1 }, (_, index) => String(2009 - index));
  const filled = ui.saved();
  const answers = dropdown(filled).choices!;
  expect(answers.map(c => c.value)).toEqual(years);
  expect(answers.every(c => c.label === c.value && c.analytics_id === c.value)).toBe(true);
  expect(ui.answerRows().map(el => el.querySelector('[data-choice-field="value"]')!.value)).toEqual(years);
  expect(validateSectionContent(filled)).toMatchObject({ ok: true, errors: [] });
  const visitor = miniDocument(renderSectionComponents([dropdown(filled)], getFunnelDesign()));
  expect(visitor.querySelectorAll("option[data-lg-choice]").map(option => option.textContent)).toEqual(years);
  ui.fill();
  expect(ui.json()).toBe(JSON.stringify(filled));
  const reopened = studio(filled, StudioDate);
  reopened.fill();
  expect(reopened.island.changes()).toEqual([]);
  expect(reopened.json()).toBe(JSON.stringify(filled));
  year = 2028;
  reopened.fill();
  expect(dropdown(reopened.saved()).choices!.map(choice => choice.value)).toEqual([...years, "2010"]);
});

it("appends only missing values after the saved rows, including a saved numeric value and custom reporting IDs", () => {
  const content = savedContent();
  const original = dropdown(content).choices!;
  Object.assign(original[0]!, { value: 2, analytics_id: "custom_two", disabled: false, subtitle: "" });
  original[3]!.value = "4";
  const before = original.map(choice => JSON.stringify(choice));
  const ui = studio(content);
  ui.set("from", "0");
  ui.set("to", "7");
  ui.set("step", "2");
  ui.order("Low to high").click();
  expect(ui.island.changes()).toEqual([]);
  expect(ui.json()).toBe(JSON.stringify(content));
  const firstRow = ui.answerRows()[0]!;
  // A populate or an unfinished DOM edit has not committed a label to the model.
  firstRow.querySelector('[data-choice-field="label"]')!.value = "Uncommitted label";
  ui.fill();
  expect(ui.answerRows()[0] === firstRow).toBe(true);
  const filled = ui.saved();
  const choices = dropdown(filled).choices!;
  expect(choices.slice(0, original.length).map(choice => JSON.stringify(choice))).toEqual(before);
  expect(choices.slice(original.length).map(c => c.value)).toEqual(["0", "6"]);
  expect(ui.island.changes().map(change => change.path)).toEqual(["choices"]);
  expect(validateSectionContent(filled).errors).toEqual([]);
  ui.fill();
  expect(ui.json()).toBe(JSON.stringify(filled));
});

it("steps from From in either order, including negative and decimal numbers on a searchable dropdown", () => {
  const content = savedContent();
  const ui = studio(content);
  const searchable = ui.island.insert("SearchableDropdownQuestion", { where: "end" });
  const originals = searchable.choices!.map(choice => JSON.stringify(choice));
  ui.island.select(searchable.question_id);
  ui.set("from", "-0.2");
  ui.set("to", "0.35");
  ui.set("step", "0.1");
  ui.fill();
  ui.island.select(dropdown(content).question_id);
  const saved = ui.saved();
  const choices = saved.components.find(node => node.question_id === searchable.question_id)!.choices!;
  expect(choices.slice(0, originals.length).map(choice => JSON.stringify(choice))).toEqual(originals);
  expect(choices.slice(originals.length).map(c => c.value)).toEqual(["0.3", "0.2", "0.1", "0", "-0.1", "-0.2"]);
  expect(choices.slice(originals.length).every(c => c.label === c.value && c.analytics_id === c.value)).toBe(true);
  expect(dropdown(saved)).toEqual(dropdown(content));
  expect(ui.input("from").value).toBe("1940");
  expect(validateSectionContent(saved).errors).toEqual([]);
});

it("leaves the saved section untouched for incomplete, reversed, zero-step or oversized ranges", () => {
  const ui = studio();
  for (const [from, to, step] of [["", "2", "1"], ["3", "2", "1"], ["1", "2", "0"], ["0", "1000000", "1"]] as const) {
    ui.set("from", from);
    ui.set("to", to);
    ui.set("step", step);
    ui.fill();
    expect(ui.group.querySelector("output")!.textContent).toBeTruthy();
    expect(ui.island.changes()).toEqual([]);
    expect(ui.json()).toBe(row.content_json);
  }
});

it("finds the consent tile, inserts its neutral defaults and routes an optional saved tick box to the same panel", () => {
  const tile = QUESTION_TILES.find(candidate => candidate.entryId === "part-tick-box")!;
  expect(tile.find).toBe(CATALOGUE.find(entry => entry.id === tile.entryId)!.find);
  expect(tile.find.split(" ")).toContain("consent");
  expect(searchParts("consent")).toContainEqual(expect.objectContaining({ entryId: tile.entryId, name: "Tick box (consent)" }));
  const ui = studio();
  const node = ui.island.insert(tile.defaultType, { where: "end" }, tile.childTypes, tile.defaultProps);
  ui.island.select(node.question_id);
  expect(ui.document.querySelector('[data-insp-entry="part-tick-box"]')!.hidden).toBe(false);
  const saved = ui.saved();
  const tick = saved.components.find(part => part.question_id === node.question_id)!;
  expect(tick.type).toBe("TwoButtonYesNo");
  const value = (tick.props?.dyn as Record<string, unknown>).tick_box;
  expect(value).toEqual({ must_tick: true });
  expect(tick.props?.defaultValue).toBeUndefined();
  expect(groups.find(group => group.key === "tick_box")!.validate(value, tick as unknown as Record<string, unknown>)).toEqual([]);
  expect(validateSectionContent(saved).errors).toEqual([]);
  expect(engine.entryForNode(tick)).toBe(tile.entryId);
  expect(engine.entryForNode({ type: tick.type, props: { dyn: { tick_box: { must_tick: false } } } })).toBe(tile.entryId);
  expect(engine.entryForNode({ type: tick.type, props: { dyn: {} } })).toBe("part-yes-no");
});
