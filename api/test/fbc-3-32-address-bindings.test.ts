import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { SECTION_STUDIO_SCRIPT, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-address")!;
const addressType = "AddressAutocompleteQuestion";
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const drawn = leaves(entry.controls);
function id(label: string) {
  const matches = drawn.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const addresses = rows.flatMap(row => {
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  return content.components.flatMap((node, index) => node.type === addressType
    ? [{ section: row.id, original: row.content_json, content, index, node }] : []);
});
const composite = addresses.find(({ node }) => node.props?.maps && Array.isArray(node.props.fields) && node.props.fields.length > 1)!;
const single = addresses.find(({ node }) => Array.isArray(node.props?.fields) && node.props.fields.length === 1)!;

function sectionWith(copy: typeof composite, edited: LeadgenComponentNode) {
  return { ...copy.content, components: copy.content.components.map((node, index) => index === copy.index ? edited : node) };
}
function unexpected(control: string): never { throw new Error(`Unexpected inspector read: ${control}`); }
function edit(node: LeadgenComponentNode, label: string, value: unknown, live = true) {
  const control = id(label);
  const state = load(node, { live });
  touch(state, control);
  return collect(state, spec.bindings, requested => requested === control ? value : unexpected(requested), unexpected);
}

it("accounts for every Address control exactly once and maps every drawn scalar option", () => {
  const ids = allControlsOf([entry.id]);
  expect(ids).toHaveLength(51);
  expect(ids).toEqual(drawn.map(control => control.id));
  const bindings = Object.entries(spec.bindings).filter(([control]) => ids.includes(control));
  const claimed = bindings.flatMap(([control, binding]) => {
    if (binding.kind !== "widget") return [control];
    expect(binding.covers, control).toContain(control);
    expect(inspectorWidgets().some(widget => widget.id === binding.widget), control).toBe(true);
    return [...binding.covers];
  });
  const pending = spec.pending.filter(control => ids.includes(control));
  expect([...claimed, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(control => ids.includes(control)).sort()).toEqual([...pending].sort());
  for (const control of pending) expect(spec.pendingReasons?.[control], control).toMatch(/^NEEDS: \S/);
  for (const [control, binding] of Object.entries(std(entry.id))) expect(spec.bindings[control]).toEqual(binding);
  for (const control of drawn) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options?.length) continue;
    const mapped = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(mapped).size, control.label).toBe(mapped.length);
    const offered = new Set(mapped);
    if (binding.absentOption !== undefined) offered.add(binding.absentOption);
    expect([...offered].sort(), control.label).toEqual(control.options.map(option => option.label).sort());
  }
});

it("matches all Address contract keys and each shipped scalar to the real key registry", () => {
  const paths = {
    "K5b-26": "props.dyn.input_look.layout_boxes", "K5b-05": "props.dyn.input_look.text_box",
    "K5b-27": "props.dyn.answer_motion.lookup_fills_boxes", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [key, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(def => def.id === key), key).toMatchObject({ record: "part", path });
  }
  for (const control of drawn) {
    const binding = spec.bindings[control.id];
    if (binding?.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(def => def.id === binding.key), control.label).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
});

it("routes boxes, Maps, conditional requirements and offer mapping to their distinct Studio editors", () => {
  const fieldSet = id("Address boxes (drag to reorder)");
  const maps = id("Check with Google Maps");
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry.id] });
  const doc = miniDocument(html);
  const field = (control: string) => doc.querySelector(`[data-insp-control="${control}"]`)!;
  const uses = [
    [fieldSet, "address", "boxes", "props.fields"], [maps, "address", "maps", "props.maps"],
    [id("Must be answered only when"), "rules", "required-when", "props.requiredWhen"],
    [id("Show when"), "rules", "show-when", "conditional"],
    [id("Where the answer goes"), "offer-map", "offer-map", "answer_maps"],
  ] as const;
  for (const [control, widget, use, path] of uses) {
    const binding = spec.bindings[control];
    expect(binding).toMatchObject({ kind: "widget", widget, config: { use }, owns: [path] });
    const def = inspectorWidgets().find(def => def.id === widget)!;
    expect(def.owns).toContain(path);
    expect(def.source.kind === "legacy-dom" && def.source.uses?.[use]?.roots.length).toBeGreaterThan(0);
    expect(field(control).querySelector(`[data-insp-widget-slot="${widget}"]`)).toBeTruthy();
  }
  expect(spec.bindings[id("Where the answer goes")]).toHaveProperty("owner", "section");
  for (const [host, labels] of [
    [fieldSet, ["Boxes", "Message when a box is wrong"]],
    [maps, ["Check the address is real", "Use in the auction", "Suggest addresses while typing", "Also fill these questions from the checked address"]],
  ] as const) {
    const binding = spec.bindings[host]!;
    expect(binding.kind === "widget" && Object.keys(binding.config?.rows ?? {}).sort()).toEqual(labels.map(id).sort());
    for (const label of labels) expect(field(id(label)).getAttribute("data-insp-covered-by")).toBe(host);
  }
});

it.each(addresses)("round-trips the Address in copied section $section byte for byte without a touch", copy => {
  const { node } = copy;
  expect(entryForNode(node)).toBe(entry.id);
  const saved = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
  expect(saved.changed).toBe(false);
  expect(saved.paths).toEqual([]);
  const section = sectionWith(copy, saved.record as LeadgenComponentNode);
  expect(JSON.stringify(section)).toBe(copy.original);
  expect(validateSectionContent(section).errors).toEqual([]);
});

it.each([
  ["Street, then city · state · ZIP", "street_then_city_state", composite],
  ["One under another", "one_under_another", composite],
  ["One box only", "one_box_only", single],
] as const)("saves %s at one path and preserves the copied fields and Maps jobs", (option, stored, copy) => {
  const saved = edit(copy.node, "Field layout", option);
  expect(saved).toEqual({
    changed: true, paths: ["props.dyn.input_look.layout_boxes"],
    record: { ...copy.node, props: { ...copy.node.props, dyn: { input_look: { layout_boxes: stored } } } },
  });
  expect(validateSectionContent(sectionWith(copy, saved.record as LeadgenComponentNode)).errors).toEqual([]);
});

it("leaves every box intact when section validation refuses One box only on a composite", () => {
  const saved = edit(composite.node, "Field layout", "One box only");
  expect(saved.record).toHaveProperty("props.fields", composite.node.props!.fields);
  expect(validateSectionContent(sectionWith(composite, saved.record as LeadgenComponentNode)).errors)
    .toEqual(expect.arrayContaining([expect.objectContaining({ code: "invalid_input_look" })]));
});

it("keeps live answer names locked and stores a draft rename only at internal_field", () => {
  const node = composite.node;
  const state = load(node, { live: true });
  touch(state, id("Save the answer as"));
  touch(state, id("Name in reports"));
  expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ record: node, paths: [], changed: false });
  const saved = edit(node, "Save the answer as", "new_address", false);
  expect(saved).toEqual({ record: { ...node, internal_field: "new_address" }, paths: ["internal_field"], changed: true });
  expect(validateSectionContent(sectionWith(composite, saved.record as LeadgenComponentNode)).errors).toEqual([]);
});

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}
function studioCode(start: string, end: string): string {
  const first = SECTION_STUDIO_SCRIPT.indexOf(start);
  const last = SECTION_STUDIO_SCRIPT.indexOf(end, first + start.length);
  if (first === -1 || last === -1) throw new Error("Missing Address Studio code at " + start);
  return SECTION_STUDIO_SCRIPT.slice(first, last);
}

let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const groups = dynInspectorGroups().filter(group => ["choice_look", "after_answer"].includes(group.key));
  script = new Script([
    studioCode("  function cloneJson(", "  function newQuestionId("),
    studioCode("  function typeMeta(", "  // --- §6.1.3 undo/redo"),
    studioCode("  function mapsKeyIsConfigured(", "  function renderMapsJobRiskBanner("),
    studioCode("  function ensureObj(", "  function showRenameWarning("),
    studioCode("  var ADDRESS_FIELD_KINDS =", "  function collectChoices("),
    ...groups.map(group => `(function () { ${group.script} }());`),
    inspectorClientScript(), "window.__LG_INSPECTOR__",
  ].join("\n"));
});

function open(node: LeadgenComponentNode) {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry.id] });
  // The legacy widget mounts this Studio root. populateAddressFieldSet builds the actual controls and listeners.
  const document = miniDocument('<html><body>' + html +
    '<div data-address-fieldset-block><div data-address-rows></div></div></body></html>');
  // mini-dom has no :not() selector. The message row mirrors only visible custom-validation inputs.
  const boxRoot = document.querySelector("[data-address-fieldset-block]")!;
  const queryBoxes = boxRoot.querySelectorAll.bind(boxRoot);
  boxRoot.querySelectorAll = selector => selector === "[data-address-custom-validation]:not([hidden]) [data-address-field-pattern-message]"
    ? queryBoxes("[data-address-field-pattern-message]").filter(input => !input.closest("[data-address-custom-validation]")?.hidden)
    : queryBoxes(selector);
  const groups: Record<string, unknown> = {};
  const state = { content: { components: [node] }, continue_mode: "button" };
  const context = {
    document, selectedNode: () => node, state, studioMeta: { types: studioTypeMeta() }, afterModelChange() {},
    window: { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, editor: unknown) { groups[key] = editor; } } },
  };
  const inspector: Inspector = script.runInNewContext(context);
  Object.assign(inspector, { studio: { state: () => state, selected: () => node, on() {} } });
  inspector.select(node);
  const field = (label: string) => document.querySelector(`[data-insp-control="${id(label)}"]`)!;
  return { inspector, field };
}

it.each([false, true])("edits only the street label on sparse copied boxes (explicit city settings: %s)", explicitCity => {
  const copy = addresses.find(({ section }) => section === 63)!;
  expect(copy.node.props?.fields).toEqual([{ field: "street" }, { field: "city" }]);
  const city = explicitCity ? { field: "city", label: "Billing city ", required: false, validation: "none" } : { field: "city" };
  const node = { ...copy.node, props: { ...copy.node.props, fields: [{ field: "street" }, city] } };
  const expected = { ...node, props: { ...node.props, fields: [{ field: "street", label: "Street line" }, city] } };
  expect(validateSectionContent(sectionWith(copy, node)).errors).toEqual([]);
  const { inspector, field } = open(node);
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  const streetLabel = field("Address boxes (drag to reorder)").querySelector("[data-address-field-label]")!;
  streetLabel.value = "Street line";
  streetLabel.fire("input");
  const saved = inspector.collect(node);
  expect(validateSectionContent(sectionWith(copy, saved.record)).errors).toEqual([]);
  expect(saved).toEqual({ changed: true, record: expected });
});

it("seeds the drawn layout on a new Address and clears an alignment override without changing its layout", () => {
  const { inspector, field } = open(composite.node);
  expect(inspector.collect(composite.node)).toEqual({ changed: false, record: composite.node });
  expect(inspector.seedNewPart(addressType)).toMatchObject({ dyn: { input_look: { layout_boxes: "street_then_city_state", text_box: "left" } } });
  field("Text alignment").querySelector('[data-insp-option="Centre"]')!.click();
  const centred = inspector.collect(composite.node);
  expect(centred.record.props?.dyn).toEqual({ input_look: { text_box: "centre" } });
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.input_look.text_box"]);
  expect(validateSectionContent(sectionWith(composite, centred.record)).errors).toEqual([]);

  const node = { ...centred.record, props: { ...centred.record.props, dyn: { input_look: { text_box: "centre", layout_boxes: "one_under_another" } } } };
  const saved = edit(node, "Text alignment", "Left");
  expect(saved.paths).toEqual(["props.dyn.input_look.text_box"]);
  expect(saved.record).toHaveProperty("props.dyn.input_look", { layout_boxes: "one_under_another" });
  expect(validateSectionContent(sectionWith(composite, saved.record as LeadgenComponentNode)).errors).toEqual([]);
});

it("clears only the required message and preserves unrelated Address settings", () => {
  const node = { ...composite.node, props: { ...composite.node.props, dyn: {
    input_look: { text_box: "centre" }, messages: { if_not_answered: "Enter your address" },
  } } };
  const saved = edit(node, "If it is not answered, say", "");
  expect(saved.paths).toEqual(["props.dyn.messages.if_not_answered"]);
  expect(saved.record).not.toHaveProperty("props.dyn.messages.if_not_answered");
  expect(saved.record).toHaveProperty("props.dyn.input_look", { text_box: "centre" });
  expect(validateSectionContent(sectionWith(composite, saved.record as LeadgenComponentNode)).errors).toEqual([]);
});

it("reopens the saved typed-answer action and clears its destination when switching back to Continue", () => {
  const node = { ...single.node, props: { ...single.node.props, dyn: {
    after_answer: { then: "go_to", go_to: { "*": "next_screen" }, icon: "tick" },
  } } };
  const { inspector, field } = open(node);
  const mode = field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  expect(mode.querySelector('option[value="go_to"]')?.textContent).toBe("Go to a screen");
  expect(inspector.collect(node)).toEqual({ record: node, changed: false });
  mode.value = "";
  mode.fire("change");
  const saved = inspector.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { after_answer: { icon: "tick" } } } } });
  expect(validateSectionContent(sectionWith(single, saved.record)).errors).toEqual([]);
});

it("shows a hidden question label again without leaving an invalid empty choice_look", () => {
  const node = { ...single.node, props: { ...single.node.props, dyn: {
    choice_look: { label: "hidden" }, input_look: { text_box: "centre" },
  } } };
  const { inspector, field } = open(node);
  const picker = field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  expect(picker.value).toBe("hidden");
  picker.value = "";
  picker.fire("change");
  const saved = inspector.collect(node);
  expect(saved.record.props?.dyn).toEqual({ input_look: { text_box: "centre" } });
  expect(validateSectionContent(sectionWith(single, saved.record)).errors).toEqual([]);
});

it("offers motion only when the real Address group accepts and projects it", () => {
  const motion = dynOptionGroups().find(group => group.key === "answer_motion");
  for (const [label, option, field, stored, key] of [
    ["When the lookup fills the boxes", "Fade", "lookup_fills_boxes", "fade", "K5b-27"],
    ["When the answer is wrong", "Shake", "wrong", "shake", "K5a-10"],
  ] as const) {
    const control = id(label);
    const value = { [field]: stored };
    const node = { ...composite.node, props: { ...composite.node.props, dyn: { answer_motion: value } } };
    const binding = spec.bindings[control];
    if (!binding) {
      expect(spec.pendingReasons?.[control]).toContain(key);
      const projection = motion?.project(value, node);
      const hasVisitor = field !== "lookup_fills_boxes" || [...motion?.packs ?? [], ...motion?.valuePacks?.(value) ?? []].includes("l1-inputs");
      expect(hasVisitor && validateSectionContent(sectionWith(composite, node)).ok &&
        projection && typeof projection === "object" && Reflect.get(projection, field) === stored).toBeFalsy();
    } else {
      expect(binding).toMatchObject({ kind: "scalar", key, path: "props.dyn.answer_motion." + field });
      const saved = edit(composite.node, label, option);
      expect(saved.record).toEqual(node);
      expect(validateSectionContent(sectionWith(composite, node)).errors).toEqual([]);
      expect(motion?.project(value, node)).toMatchObject(value);
    }
  }
});
