import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerL2Admin } from "../src/admin/leadgen/dynamic/l2";
import { groups as buttonGroups } from "../src/admin/leadgen/dynamic/l4/button-inspector";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { part as address } from "../src/admin/leadgen/inspector/spec/questions/part-address";
import { part as table } from "../src/admin/leadgen/inspector/spec/questions/part-answers-table";
import { part as choice } from "../src/admin/leadgen/inspector/spec/questions/part-choice";
import type { Binding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const entry = "part-choice";
const answers = entry + "/content/answers";
const other = entry + "/content/other-list-1-50-answers";
const source = entry + "/content/answers-come-from";
const rule = entry + "/action/show-when";
const units = entry + "/content/units-for-these-answers/units";
const choicesWidget = "test-choice-uses";
const formsWidget = "test-form-uses";
const contextWidget = "test-widget-context";
const lookPath = "props.dyn.choice_look";
const unitsPath = "props.dyn.choice_units";

type Part = {
  type: string; question_id: string; props?: Record<string, unknown>;
  choices?: { label: string; value: string; analytics_id: string; title?: string }[];
};
type Client = {
  select(node: Part): void;
  populate(entryId: string, node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { control: string; path: string }[];
};
type Group = { populate(node: Part, slot: MiniNode): void; collect(node: Part, slot: MiniNode): void };

function binding(widget: string, control: string, owns: string[], config?: WidgetBinding["config"]): WidgetBinding {
  return { kind: "widget", widget, covers: [control], owns, config };
}

function page(bindings: Record<string, Binding>, legacy = "", island: Record<string, unknown> = {},
  groupKeys = ["choice_look", "choice_units"]) {
  const entries = [...new Set(Object.keys(bindings).map(control => control.split("/")[0]!))];
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries, bindings, pending: [] }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{
    ButtonAnswerGroup: entries.includes(table.entry) ? table.entry : entry, AddressAutocompleteQuestion: "part-address", ContinueButton: "part-button",
  }]);
  const groups = slots.dynInspectorGroups().filter(group => groupKeys.includes(group.key));
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue(groups);
  const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries });
  const document = miniDocument(`<body><main id="lg-studio-inspector"><div data-insp-legacy hidden>${legacy}</div>${html}</main></body>`);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client; __LG_STUDIO_DYN__: { _groups: Record<string, Group> } };
  let selected: Part;
  new Script(`${studioDynClient()!.script}\n${inspectorClientScript()}`).runInNewContext({
    window, document, selectedNode: () => selected, ...island,
  });
  const client = window.__LG_INSPECTOR__;
  function select(node: Part) { selected = node; client.select(node); }
  const slot = (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot]`)!;
  return { client, document, window, select, slot, groups: window.__LG_STUDIO_DYN__._groups };
}

function expectUntouched(client: Client, node: Part, opened: string) {
  const result = client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(opened);
  expect(JSON.stringify(node)).toBe(opened);
  expect(client.changes()).toEqual([]);
}

describe("legacy mirrors after Save installs a draft", () => {
  beforeAll(() => {
    if (!slots.dynInspectorGroups().some(group => group.key === "choice_look")) registerL2Admin();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  function otherEditor() {
    const id = entry + "/content/other-label";
    let node: Part = { type: "ButtonAnswerGroup", question_id: "q", props: { other: { label: "Original" } } };
    let src: MiniNode;
    const ui = page({
      [other]: choice.bindings[other]!,
    }, '<div data-other-editor-block><input data-other-label></div>', {
      selectedNode: () => node,
      populateOtherEditor() { src.value = "Original"; },
      collectOther() { node.props = { other: { label: src.value } }; },
    });
    src = ui.document.querySelector("[data-other-label]")!;
    ui.select(node);
    const box = ui.document.querySelector(`[data-insp-control="${id}"] input`)!;
    function edit(value: string) {
      box.value = value;
      for (const event of ["input", "change", "blur"]) box.fire(event);
    }
    return { edit, src, collect: () => ui.client.collect(node), install(next: Part) { node = next; } };
  }

  it("keeps the Other label correction after refusal without an intervening draft read", () => {
    const { edit, collect, install } = otherEditor();
    edit("Try again");
    install(collect().record);
    edit("Corrected answer");
    expect(collect().record.props?.other).toMatchObject({ label: "Corrected answer" });
  });

  it("ignores events from the old mirror when a different question is selected", () => {
    const { edit, collect, install, src } = otherEditor();
    edit("Try again");
    const next = { ...collect().record, question_id: "different" };
    install(next);
    edit("Stale edit");
    expect(src.value).toBe("Try again");
    expect(next.props?.other).toEqual({ label: "Try again" });
  });

  it("keeps a corrected Answers table title after refusal", () => {
    const owner = "part-answers-table/content/answers";
    const title = "part-answers-table/content/answer-details-open-a-row/title";
    const row = { label: "A", value: "a", analytics_id: "a", title: "Original" };
    let node: Part = { type: "ButtonAnswerGroup", question_id: "q", choices: [row] };
    let src: MiniNode;
    const ui = page({ [owner]: table.bindings[owner]! },
      '<div data-inspector-choices><div class="studio-choice-row-current"><input data-choice-field="title"></div></div>', {
        selectedNode: () => node,
        renderChoiceEditor() { src.value = row.title; },
        collectChoices() { node.choices = [{ ...row, title: src.value }]; },
      });
    src = ui.document.querySelector("[data-choice-field]")!;
    ui.select(node);
    const box = ui.document.querySelector(`[data-insp-control="${title}"] input`)!;
    box.value = "Rejected";
    box.fire("input");
    node = ui.client.collect(node).record;
    expect(node.choices?.[0]).toMatchObject({ title: "Rejected" });
    box.value = "Fixed";
    box.fire("change");
    expect(ui.client.collect(node).record.choices?.[0]).toMatchObject({ title: "Fixed" });
  });

  it("still forwards the Address box buttons to the installed draft after refusal", () => {
    const owner = "part-address/content/address-boxes-drag-to-reorder";
    let node: Part = { type: "AddressAutocompleteQuestion", question_id: "q", props: { fields: [] } };
    const ui = page({ [owner]: address.bindings[owner]! },
      '<div data-address-fieldset-block><button data-address-preset-plain>Plain</button><button data-address-add>Add</button></div>',
      { selectedNode: () => node, populateAddressFieldSet() {} });
    const plain = ui.document.querySelector("[data-address-preset-plain]")!;
    plain.addEventListener("click", () => { node.props!.fields = [{ kind: "text" }]; });
    const add = vi.fn();
    ui.document.querySelector("[data-address-add]")!.addEventListener("click", add);
    ui.select(node);
    const buttons = ui.document.querySelectorAll('[data-insp-control="part-address/content/boxes"] button');
    buttons[0]!.click();
    const draft = ui.client.collect(node).record;
    expect(draft).not.toBe(node);
    node = draft;
    buttons[1]!.click();
    expect(add).toHaveBeenCalledOnce();
  });
});

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("per-use Studio editors on live-copy questions", () => {
  let sections: { id: number; content_json: string }[];
  function question(sectionId: 56 | 59 = 59): Part {
    const row = sections.find(section => section.id === sectionId)!;
    const node = JSON.parse(row.content_json).components[1] as Part;
    expect([node.type, node.question_id]).toEqual(["ButtonAnswerGroup", sectionId === 59 ? "q_ins" : "q_year"]);
    return node;
  }

  beforeAll(() => {
    sections = JSON.parse(readFileSync(copy, "utf8"));
    if (!slots.dynInspectorGroups().some(group => group.key === "choice_look")) registerL2Admin();
    registerInspectorWidget({
      id: choicesWidget, lane: "1", owns: ["choices", "props.other"],
      source: {
        kind: "legacy-dom", selector: "[data-inspector-choices]", populate: "renderChoiceEditor", collect: "collectChoices",
        uses: {
          answers: { roots: ["[data-inspector-choices]"], populate: "renderChoiceEditor", collect: "collectChoices" },
          other: { roots: ["[data-other-editor-block]"], populate: "populateOtherEditor", collect: "collectOther" },
        },
      },
    });
    registerInspectorWidget({
      id: formsWidget, lane: "1", owns: [],
      source: {
        kind: "legacy-dom", selector: "[data-rules-always-row]", populate: "", collect: "",
        uses: {
          rule: {
            roots: ["[data-rules-condition-fields]", "[data-rules-always-row]"],
            populate: "populateConditional", fill: ["record", { config: "key" }, "slot", "changed", { value: 0 }],
            collect: "collectConditional", save: ["changed", "slot", "record", { value: false }, { config: "key" }],
          },
          direct: { roots: ["[data-vehicle-source-wrap]"], populate: "populateVehicleSource", collect: "", direct: true },
          maps: { roots: ["[data-maps-jobs-block]"], populate: "", collect: "collectMapsJob", save: ["changed"] },
        },
      },
    });
    registerInspectorWidget({
      id: contextWidget, lane: "1", owns: ["props.label"],
      source: { kind: "script", html: () => "<input><select></select><button></button>", script: `
        window.__LG_INSPECTOR__.widget('test-widget-context', {
          populate: function (record, slot, ctx) { recordPopulateTarget(ctx.changed); },
          collect: function (scratch, slot, ctx) { recordCollectTarget(ctx.changed); }
        });` },
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("dispatches answer rows and Other to their own island functions on the same question", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const fills: string[] = [];
    const collectChoices = vi.fn(() => { node.choices![0]!.label = "Changed answer"; delete node.props!.label; });
    const collectOther = vi.fn(() => { node.props!.other = { label: "More" }; delete node.choices; });
    const ui = page({
      [answers]: binding(choicesWidget, answers, ["choices"], { use: "answers" }),
      [other]: binding(choicesWidget, other, ["props.other"], { use: "other" }),
    }, '<div data-inspector-choices><input></div><div data-other-editor-block><input></div>', {
      renderChoiceEditor: () => fills.push("renderChoiceEditor"), collectChoices,
      populateOtherEditor: () => fills.push("populateOtherEditor"), collectOther,
    });
    ui.select(node);
    // The base calls renderChoiceEditor for both bindings.
    expect(fills).toEqual(["renderChoiceEditor", "populateOtherEditor"]);
    expectUntouched(ui.client, node, opened);
    expect(collectChoices).not.toHaveBeenCalled();
    expect(collectOther).not.toHaveBeenCalled();

    ui.slot(other).querySelector("input")!.fire("change");
    const expected = structuredClone(node);
    expected.props!.other = { label: "More" };
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(collectOther).toHaveBeenCalledWith();
    expect(collectChoices).not.toHaveBeenCalled();
    expect(ui.client.changes().map(item => item.path)).toEqual(["props.other"]);

    ui.slot(answers).querySelector("input")!.fire("input");
    expected.choices![0]!.label = "Changed answer";
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(collectChoices).toHaveBeenCalledWith();
    expect(JSON.stringify(node)).toBe(opened);
  });

  it("retains the first-match, fill(record), save() convention when a binding omits use", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const fill = vi.fn(), save = vi.fn();
    const ui = page({ [answers]: binding(choicesWidget, answers, ["choices"]) },
      '<div data-inspector-choices id="first"><input></div><div data-inspector-choices id="second"></div>',
      { renderChoiceEditor: fill, collectChoices: save });
    ui.select(node);
    expect(ui.slot(answers).children.map(el => el.id)).toEqual(["first"]);
    expect(ui.document.getElementById("second")!.parentNode!.hasAttribute("data-insp-legacy")).toBe(true);
    expect(fill.mock.calls).toEqual([[node]]);
    expectUntouched(ui.client, node, opened);
    ui.slot(answers).querySelector("input")!.fire("input");
    expectUntouched(ui.client, node, opened);
    expect(save).toHaveBeenCalledWith();
  });

  it("moves every matching root once in document order and resolves the last target for each call", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const fill = vi.fn(), save = vi.fn();
    const ui = page({ [rule]: binding(formsWidget, rule, ["conditional"], { use: "rule", key: "condition" }) },
      '<div id="one" data-rules-always-row><input></div><fieldset id="two" data-rules-condition-fields><input></fieldset>' +
      '<div id="both" data-rules-always-row data-rules-condition-fields><button></button></div>' +
      '<div id="four" data-rules-condition-fields></div>', { populateConditional: fill, collectConditional: save });
    ui.select(node);
    const slot = ui.slot(rule);
    expect(slot.children.map(el => el.id)).toEqual(["one", "two", "both", "four"]);
    expect(fill).toHaveBeenLastCalledWith(node, "condition", slot, null, 0);
    expectUntouched(ui.client, node, opened);
    for (const [selector, event] of [["#one input", "input"], ["#two input", "change"], ["#both button", "click"]] as const) {
      const target = slot.querySelector(selector)!;
      target.fire(event);
      ui.client.collect(node);
      expect(save).toHaveBeenLastCalledWith(target, slot, node, false, "condition");
    }
    ui.client.populate(entry, node);
    expect(fill).toHaveBeenLastCalledWith(node, "condition", slot, null, 0);
    expect(slot.children.map(el => el.id)).toEqual(["one", "two", "both", "four"]);
    expectUntouched(ui.client, node, opened);
  });

  it("attributes the vehicle editor's direct click and input to its owned live value", () => {
    const node = question(56);
    const opened = JSON.stringify(node);
    const fill = vi.fn();
    const ui = page({ [source]: binding(formsWidget, source, ["props.vehicle_asks"], { use: "direct" }) },
      '<div data-vehicle-source-wrap><button data-set-vehicle-asks="model"></button><input></div>', { populateVehicleSource: fill });
    const button = ui.document.querySelector("[data-set-vehicle-asks]")!;
    const input = ui.document.querySelector("[data-vehicle-source-wrap] input")!;
    button.addEventListener("click", () => { node.props!.vehicle_asks = button.getAttribute("data-set-vehicle-asks"); });
    input.addEventListener("input", () => { node.props!.vehicle_asks = input.value; });
    ui.select(node);
    expect(ui.slot(source).hasAttribute("data-insp-direct")).toBe(true);
    expect(fill).toHaveBeenCalledWith(node);
    expectUntouched(ui.client, node, opened);
    const expected: Part = JSON.parse(opened);
    for (const value of ["model", "make"]) {
      if (value === "model") button.click();
      else { input.value = value; input.fire("input"); }
      expected.props!.vehicle_asks = value;
      expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
      expect(ui.client.changes().map(({ control, path }) => [control, path])).toEqual([[source, "props.vehicle_asks"]]);
    }
  });

  it("keeps a typed choice byte-identical when the Studio source button creates an empty props object", () => {
    const row = sections.find(section => section.id === 3)!;
    const node = JSON.parse(row.content_json).components[2] as Part;
    expect([node.type, node.question_id, node.props]).toEqual(["ButtonAnswerGroup", "q_mrrvvr8x_c580", undefined]);
    const opened = JSON.stringify(node);
    // Exercise the actual early return after ensureObj(node, 'props') in setChoiceSource('typed').
    const settings = SECTION_STUDIO_SCRIPT.match(/  var VEHICLE_SOURCE_KINDS = .*;\n  var VEHICLE_SETTING_KEYS = .*;/)![0];
    const functions = ["ensureObj", "vehicleKindOf", "setChoiceSource"].map(name =>
      SECTION_STUDIO_SCRIPT.match(new RegExp("  function " + name + "\\([\\s\\S]*?\\n  }"))![0]);
    const editor = new Script([settings, ...functions,
      "({ setChoiceSource: setChoiceSource, keys: ['choice_source'].concat(VEHICLE_SETTING_KEYS) })",
    ].join("\n")).runInNewContext({ selectedNode: () => node }) as { setChoiceSource(value: string): void; keys: string[] };
    const ui = page({ [source]: binding(formsWidget, source, editor.keys.map(key => "props." + key), { use: "direct" }) },
      '<div data-vehicle-source-wrap><button data-set-choice-source="typed">Typed choices</button></div>');
    const button = ui.document.querySelector("[data-set-choice-source]")!;
    button.addEventListener("click", () => {
      editor.setChoiceSource(button.getAttribute("data-set-choice-source")!);
      expect(node.props).toEqual({});
    });
    ui.select(node);
    expectUntouched(ui.client, node, opened);
    button.click();
    expectUntouched(ui.client, node, opened);
  });

  it("exposes the latest event target and its populate reset in a script widget's public context", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const recordPopulateTarget = vi.fn(), recordCollectTarget = vi.fn();
    const ui = page({ [answers]: binding(contextWidget, answers, ["props.label"]) }, "", { recordPopulateTarget, recordCollectTarget });
    ui.select(node);
    expect(recordPopulateTarget).toHaveBeenLastCalledWith(null);
    expectUntouched(ui.client, node, opened);
    const slot = ui.slot(answers);
    for (const [selector, event] of [["input", "input"], ["select", "change"], ["button", "click"]] as const) {
      const target = slot.querySelector(selector)!;
      target.fire(event);
      ui.client.collect(node);
      expect(recordCollectTarget).toHaveBeenLastCalledWith(target);
    }
    ui.client.populate(entry, node);
    expect(recordPopulateTarget).toHaveBeenLastCalledWith(null);
    expectUntouched(ui.client, node, opened);
    expect(recordCollectTarget).toHaveBeenLastCalledWith(null);
  });

  it("retains successive changes when an island collector only reads the last checkbox", () => {
    const mapsControl = "part-address/action/google-maps/check-the-address-is-real";
    const path = "props.maps.jobs";
    const row = sections.find(section => section.id === 25)!;
    const node = JSON.parse(row.content_json).components[3] as Part & { props: { maps: { jobs: Record<string, boolean> } } };
    expect([node.type, node.question_id]).toEqual(["AddressAutocompleteQuestion", "q_mslll307_b3an"]);
    const opened = JSON.stringify(node);
    // Like collectMapsJob in Studio, each call reads one checkbox and retains the other jobs.
    const collectMapsJob = vi.fn((input: MiniNode) => { node.props.maps.jobs[input.getAttribute("data-maps-job")!] = input.checked; });
    const ui = page({ [mapsControl]: binding(formsWidget, mapsControl, [path], { use: "maps" }) },
      '<div data-maps-jobs-block><input type="checkbox" data-maps-job="validate"><input type="checkbox" data-maps-job="autocomplete"></div>',
      { collectMapsJob });
    ui.select(node);
    expectUntouched(ui.client, node, opened);
    expect(collectMapsJob).not.toHaveBeenCalled();
    const expected = structuredClone(node);
    for (const key of ["validate", "autocomplete"]) {
      const checkbox = ui.slot(mapsControl).querySelector(`[data-maps-job="${key}"]`)!;
      checkbox.checked = true;
      checkbox.fire("change");
      expected.props.maps.jobs[key] = true;
      expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
      expect(collectMapsJob).toHaveBeenLastCalledWith(checkbox);
    }
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    ui.client.populate("part-address", node);
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(collectMapsJob).not.toHaveBeenCalledWith(null);
    expect(ui.client.changes().map(item => item.path)).toEqual([path]);
    expect(JSON.stringify(node)).toBe(opened);
  });

  it.each(["stored label", "initially empty"] as const)("keeps the loaded parent when a direct editor clears its last setting (%s)", initial => {
    const node = question();
    if (initial === "initially empty") delete node.props!.label;
    const opened = JSON.stringify(node);
    const ui = page({ [other]: binding(formsWidget, other, ["props.label"], { use: "direct" }) },
      '<div data-vehicle-source-wrap><button data-add>Add</button><button data-clear>Clear</button></div>');
    const add = ui.document.querySelector("[data-add]")!, clear = ui.document.querySelector("[data-clear]")!;
    add.addEventListener("click", () => { node.props!.label = "Temporary"; });
    clear.addEventListener("click", () => {
      delete node.props!.label;
      if (!Object.keys(node.props!).length) delete node.props;
    });
    ui.select(node);
    expectUntouched(ui.client, node, opened);
    if (initial === "initially empty") {
      add.click();
      expect(ui.client.collect(node).record.props).toEqual({ label: "Temporary" });
      expect(ui.client.changes().map(item => item.path)).toEqual(["props.label"]);
    }
    clear.click();
    if (initial === "initially empty") {
      expectUntouched(ui.client, node, opened);
      return;
    }
    const expected: Part = JSON.parse(opened);
    expected.props = {};
    const result = ui.client.collect(node);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    expect(ui.client.changes().map(item => item.path)).toEqual(["props.label"]);
  });

  it("renders each configured Studio group in its slot and preserves its scratch across collections", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const ui = page({
      [answers]: binding("dyn-group", answers, [lookPath], { groupKey: "choice_look" }),
      [units]: binding("dyn-group", units, [unitsPath], { groupKey: "choice_units" }),
    });
    const look = ui.groups.choice_look!, unit = ui.groups.choice_units!;
    const fillLook = vi.spyOn(look, "populate"), saveLook = vi.spyOn(look, "collect");
    const fillUnits = vi.spyOn(unit, "populate"), saveUnits = vi.spyOn(unit, "collect");
    const columns = ui.slot(answers).querySelector('[data-l2="look-phone-cols"]');
    const radios = ui.slot(units).querySelectorAll('[data-l2="units-pair"]');
    expect(columns).toBeTruthy();
    expect(radios.map(el => el.value)).toContain("kg_lbs");
    expect(ui.slot(answers).querySelector('[data-l2="units-pair"]')).toBeNull();
    ui.select(node);
    expect(ui.slot(units).querySelectorAll('[data-l2="units-answer"]').map(el => el.getAttribute("data-value")))
      .toEqual(node.choices!.map(choice => choice.value));
    const lookDraft = fillLook.mock.calls[0]![0], unitDraft = fillUnits.mock.calls[0]![0];
    expect(lookDraft).not.toBe(node);
    expect(unitDraft).not.toBe(lookDraft);
    expectUntouched(ui.client, node, opened);
    expect(saveLook).not.toHaveBeenCalled();
    expect(saveUnits).not.toHaveBeenCalled();

    columns!.value = "2";
    columns!.fire("change");
    expect(ui.client.collect(node).record.props).toEqual({ ...node.props, dyn: { choice_look: { phone_cols: 2 } } });
    expect(saveUnits).not.toHaveBeenCalled();
    for (const radio of radios) radio.checked = radio.value === "kg_lbs";
    radios.find(el => el.checked)!.fire("change");
    const expected: Part = {
      ...node, props: { ...node.props, dyn: { choice_look: { phone_cols: 2 }, choice_units: { pair: "kg_lbs", start: "a", labels: {} } } },
    };
    // The real choice_units collector skips a displayed state it already saved.
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(saveLook.mock.lastCall![0]).toBe(lookDraft);
    expect(saveUnits.mock.lastCall![0]).toBe(unitDraft);
    ui.client.populate(entry, node);
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(ui.client.changes().map(item => item.path).sort()).toEqual([lookPath, unitsPath]);
    expect(JSON.stringify(node)).toBe(opened);
  });

  it("resolves each after_answer variable picker to its own message in two configured slots", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const controls = [entry + "/action/after-an-answer", entry + "/action/message-after-an-answer/message-per-answer"];
    const groupKey = "after_answer";
    const fetch = vi.fn(() => { throw new Error("Unexpected variable load"); });
    const ui = page(Object.fromEntries(controls.map(control =>
      [control, binding("dyn-group", control, ["props.dyn.after_answer"], { groupKey })])),
    "", { state: sections.find(section => section.id === 59)!, fetch }, [groupKey]);
    ui.select(node);
    for (const control of controls) {
      const buttons = ui.slot(control).querySelectorAll("[data-dyn-var-target]");
      expect(buttons).toHaveLength(node.choices!.length);
      for (const [index, button] of buttons.entries()) {
        const field = button.closest(".l2-message-row")!.querySelector('[data-l2="after-message"]')!;
        expect(field.getAttribute("data-value")).toBe(node.choices![index]!.value);
        expect(ui.document.getElementById(button.getAttribute("data-dyn-var-target")!) === field).toBe(true);
      }
    }
    expectUntouched(ui.client, node, opened);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("opens the real variable picker on the configured Copy field when its static ID also exists in classic Studio", async () => {
    const group = buttonGroups[0]!;
    if (!slots.dynInspectorGroups().some(def => def.key === group.key)) slots.registerDynInspectorGroup(group);
    const row = sections.find(section => section.id === 59)!;
    const content = JSON.parse(row.content_json) as { components: Part[] };
    const node = content.components[5]!;
    expect([node.type, node.question_id]).toEqual(["ContinueButton", "q_go"]);
    const opened = JSON.stringify(node);
    const control = "part-button/action/on-tap";
    const fetch = vi.fn(async (_url: string) => Response.json({
      groups: [{ group: "Answers", items: [{ id: "answer:car_insured", label: "Has insurance" }] }],
    }));
    const ui = page({ [control]: binding("dyn-group", control, ["props.dyn.button_action"], { groupKey: group.key }) },
      group.html(), { state: { content }, walkTree: (list: Part[], _depth: number, visit: (part: Part) => void) => list.forEach(visit),
        fetch, URLSearchParams, Event }, [group.key]);
    Object.assign(ui.window, { location: { search: "" } });
    const slot = ui.slot(control);
    const classic = ui.document.querySelector("[data-insp-legacy] #l4-copy-text")!;
    const copy = slot.querySelector("#l4-copy-text")!;
    // Supply the native field and dialog methods the Studio picker uses in a browser.
    for (const field of [classic, copy]) {
      Object.assign(field, {
        selectionStart: null, selectionEnd: null,
        insertAdjacentElement: (_where: string, el: MiniNode) => field.parentNode!.appendChild(el),
        dispatchEvent: (event: Event) => { if (event.bubbles) field.fire(event.type); },
      });
    }
    const dialog = ui.document.querySelector("dialog")!;
    const lookup = vi.spyOn(ui.document, "getElementById");
    let openedFor: MiniNode | null | undefined;
    Object.assign(dialog, { showModal: () => { openedFor = lookup.mock.results.at(-1)?.value; }, close: () => {} });
    ui.select(node);
    expectUntouched(ui.client, node, opened);
    const action = slot.querySelector('[data-l4="action"]')!;
    action.value = "copy";
    action.fire("change");
    const picker = slot.querySelector('[data-dyn-var-target="l4-copy-text"]')!;
    picker.click();
    // The document-level activation handler resolves the input immediately before opening the dialog.
    expect(openedFor === copy).toBe(true);
    await vi.waitFor(() => expect(dialog.querySelector("[data-dyn-var-list] button")?.textContent).toBe("Has insurance"));
    dialog.querySelector("[data-dyn-var-list] button")!.click();
    expect(classic.value).toBe("");
    expect(fetch.mock.calls).toEqual([["/api/admin/leadgen/dyn/variables"]]);
    expect(ui.client.collect(node)).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: {
      button_action: { do: "copy", copy: { text: "{{v:s1}}", spans: { s1: { var: "answer:car_insured" } } }, hide_when_empty: true },
    } } } });
    expect(slot.querySelector("#l4-copy-text") === copy).toBe(true);
    expect(slot.querySelector('[data-dyn-var-target="l4-copy-text"]') === picker).toBe(true);
    expect(JSON.stringify(node)).toBe(opened);
  });

  it("assigns distinct form owners to same-name radios in two configured group slots", () => {
    const node = question();
    const opened = JSON.stringify(node);
    const classic = slots.dynInspectorGroups().find(group => group.key === "choice_units")!;
    const ui = page({
      [answers]: binding("dyn-group", answers, [unitsPath], { groupKey: classic.key }),
      [units]: binding("dyn-group", units, [unitsPath], { groupKey: classic.key }),
    }, classic.html());
    ui.select(node);
    const selector = '[data-l2="units-pair"]';
    const classicRadio = ui.document.querySelector("[data-insp-legacy]")!.querySelector(selector)!;
    const name = classicRadio.getAttribute("name");
    const owners = [answers, units].map(id => {
      const slot = ui.slot(id);
      const radios = slot.querySelectorAll(selector);
      const form = ui.document.getElementById(radios[0]!.getAttribute("form") ?? "");
      expect(form?.tagName).toBe("FORM");
      expect(form!.closest("[data-insp-widget-slot]") === slot).toBe(true);
      for (const radio of radios) {
        expect(radio.getAttribute("name")).toBe(name);
        expect(radio.getAttribute("form")).toBe(form!.id);
      }
      return form!.id;
    });
    expect(new Set(owners).size).toBe(2);
    expect(owners).not.toContain(classicRadio.getAttribute("form"));
    expectUntouched(ui.client, node, opened);
  });

  it("retains a scalar edit inside the configured group's owned object when another group field changes", () => {
    const labelId = entry + "/content/other-label";
    const labelPath = lookPath + ".label";
    const node = question();
    const opened = JSON.stringify(node);
    const ui = page({
      [answers]: binding("dyn-group", answers, [lookPath], { groupKey: "choice_look" }),
      [labelId]: { kind: "scalar", owner: "part", path: labelPath, key: "existing:" + labelPath },
    });
    ui.select(node);
    expectUntouched(ui.client, node, opened);
    const columns = ui.slot(answers).querySelector('[data-l2="look-phone-cols"]')!;
    const label = ui.document.querySelector(`[data-insp-control="${labelId}"] [data-insp-input]`)!;
    columns.value = "2";
    columns.fire("change");
    expect(ui.client.collect(node).record.props!.dyn).toEqual({ choice_look: { phone_cols: 2 } });
    label.value = "hidden";
    label.fire("input");
    expect(ui.client.collect(node).record.props!.dyn).toEqual({ choice_look: { phone_cols: 2, label: "hidden" } });
    columns.value = "1";
    columns.fire("change");
    const expected = { ...node, props: { ...node.props, dyn: { choice_look: { phone_cols: 1, label: "hidden" } } } };
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(ui.client.changes().map(item => item.path).sort()).toEqual([lookPath, labelPath]);
    expect(JSON.stringify(node)).toBe(opened);
  });
});
