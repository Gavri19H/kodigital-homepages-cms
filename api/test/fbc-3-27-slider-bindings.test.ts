import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-slider")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}
const catalogue = leaves(entry.controls);

function idOf(label: string): string {
  const matches = catalogue.filter(control => control.label === label);
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const bundledCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : bundledCopy, "utf8"));

function copiedSlider(sectionId: number) {
  const row = rows.find(section => section.id === sectionId)!;
  const section: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = section.components.findIndex(node => node.type === "NumberRangeQuestion");
  expect(index).toBeGreaterThanOrEqual(0);
  const node = section.components[index]!;
  expect(entryForNode(node)).toBe(entry.id);
  function validate(record: LeadgenComponentNode) {
    section.components[index] = record;
    expect(validateSectionContent(section).errors).toEqual([]);
  }
  return { node, row, section, validate };
}

function unexpected(id: string): never {
  throw new Error(`Unexpected binder callback for ${id}`);
}

function edit(node: LeadgenComponentNode, label: string, input: unknown) {
  const id = idOf(label);
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => control === id ? input : unexpected(control), unexpected);
}

const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry.id] });
const afterAnswer = dynInspectorGroups().find(group => group.key === "after_answer")!;
const panelScript = new Script(`(function () { ${afterAnswer.script} }());\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);

function openSlider(node: LeadgenComponentNode) {
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const inspector: {
    select(record: LeadgenComponentNode): void;
    collect(record: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    seedNewPart(type: string): unknown;
  } = panelScript.runInNewContext({
    document, selectedNode: () => node, state: { continue_mode: "button" },
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } } },
  });
  inspector.select(node);
  const field = (label: string) => document.querySelector(`[data-insp-control="${idOf(label)}"]`)!;
  const chip = (label: string, option: string) => field(label).querySelectorAll("[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === option)!;
  return { inspector, field, chip };
}

it("claims the 44 catalogue controls exactly once and documents every pending control", () => {
  const ids = allControlsOf([entry.id]);
  expect(ids).toEqual(catalogue.map(control => control.id));
  expect(ids).toHaveLength(44);
  const claims: string[] = [];
  for (const [id, binding] of Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/"))) {
    claims.push(id);
    if (binding.kind === "widget") {
      expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
      expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
      claims.push(...binding.covers.filter(other => other !== id));
    }
  }
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry.id + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(std(entry.id))) expect(spec.bindings[id], id).toEqual(shared);

  const mapping = idOf("Where the answer goes");
  if (WIDGET_IDS.includes("offer-map")) {
    expect(spec.bindings[mapping]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"], covers: [mapping] });
  } else {
    expect(spec.pendingReasons?.[mapping]).toBe("NEEDS: L3-39 integrator registration of offer-map");
  }
  expect(spec.bindings[idOf("Must be answered only when")]).toMatchObject({
    widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
});

it("matches the Slider's contract keys and option labels to the real registry and catalogue", () => {
  const paths = {
    "K5b-10": "props.dyn.slider_look.number_format", "K5b-11": "props.dyn.slider_look.value_shown",
    "K5b-12": "props.dyn.slider_look.track_thickness", "K5b-13": "props.dyn.slider_look.while_dragging",
    "K5b-14": "props.dyn.slider_look.look", "K5b-04": "props.dyn.messages.if_not_answered",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K5a-20": "props.dyn.after_answer.message_valid", "K6a-01": "props.dyn.spacing.space_above_below",
    "KR7-PART-04": "props.dyn.field_appearance.number_size",
    "KR7-PART-05": "props.dyn.field_appearance.number_colour",
  };
  for (const [label, key] of [
    ["Number size", "KR7-PART-04"], ["Number colour", "KR7-PART-05"],
  ] as const) {
    const controlId = idOf(label);
    expect(spec.bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [id, path] of Object.entries(paths)) expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  for (const control of catalogue) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar") continue;
    if (!binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), control.label).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (!control.options?.length) continue;
    const mapped = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(mapped).size, control.label).toBe(mapped.length);
    const labels = new Set(mapped);
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    expect([...labels].sort(), control.label).toEqual(control.options.map(option => option.label).sort());
  }
});

it.each([11, 49])("preserves live-copy section %i byte for byte, then validates a one-path edit", sectionId => {
  const { node, row, section, validate } = copiedSlider(sectionId);
  const state = load(node, { live: true });
  const untouched = collect(state, spec.bindings, unexpected, unexpected);
  expect(untouched).toEqual({ record: node, changed: false, paths: [] });
  validate(untouched.record as LeadgenComponentNode);
  expect(JSON.stringify(section)).toBe(row.content_json);

  touch(state, idOf("Save the answer as"));
  touch(state, idOf("Name in reports"));
  expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual(untouched);
  const edited = edit(node, "Value shown", "Bubble over the handle");
  expect(edited).toEqual({
    changed: true, paths: ["props.dyn.slider_look.value_shown"],
    record: { ...node, props: { ...node.props, dyn: { slider_look: { value_shown: "bubble_over_handle" } } } },
  });
  validate(edited.record as LeadgenComponentNode);
});

it("offers the four Funnel Values formats and seeds the drawn settings only for a new Slider", () => {
  const { node, validate } = copiedSlider(49);
  const ui = openSlider(node);
  // C-31 item 1 (X1): a new Slider also starts with its catalogue Animation default (How it appears: Fade up).
  expect(ui.inspector.seedNewPart(node.type)).toEqual({
    dyn: { slider_look: { number_format: "money_whole", value_shown: "big_above", track_thickness: "medium", while_dragging: "number_counts" },
      motion: { enter: "fade_up" } },
  });
  expect(ui.field("Number format").querySelector('[aria-pressed="true"]')).toBeNull();
  expect(ui.inspector.collect(node)).toEqual({ record: node, changed: false });
  for (const [label, stored] of [
    ["12,345", "thousands"], ["Short (500K)", "compact"], ["$12.34", "money"], ["$12", "money_whole"],
  ] as const) {
    ui.chip("Number format", label).click();
    const result = ui.inspector.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { slider_look: { number_format: stored } } } } });
    validate(result.record);
    expect(projectSectionComponents([result.record])[0]?.dyn).toEqual({ slider_look: { number_format: stored } });
  }
});

it("keeps an unlisted saved format until the operator picks another", () => {
  const { node, validate } = copiedSlider(11);
  const saved = { ...node, props: { ...node.props, dyn: { slider_look: { number_format: "percent", track_thickness: "thin" } } } };
  const ui = openSlider(saved);
  expect(ui.field("Number format").querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(ui.inspector.collect(saved).record)).toBe(JSON.stringify(saved));
  ui.chip("Number format", "$12").click();
  const changed = ui.inspector.collect(saved);
  expect(changed.record.props?.dyn).toEqual({ slider_look: { number_format: "money_whole", track_thickness: "thin" } });
  validate(changed.record);
});

it("switches between Ruler and every stored Slider type while preserving the other slider settings", () => {
  const { node, validate } = copiedSlider(11);
  const style = { number_format: "money", value_shown: "bubble_over_handle" };
  // Stepper requires an authored step (content-schema.ts:2899).
  const base = { ...node, props: { ...node.props, step: 500, dyn: { slider_look: style } } };
  const ruler = { ...base, props: { ...base.props, dyn: { slider_look: { ...style, look: "ruler" } } } };
  const bothPaths = ["props.dyn.slider_look.look", "props.slider_type"];
  for (const [label, stored] of [
    ["Two handles (range)", "dual_range"], ["Stepper − 3 +", "stepper"], ["From – To boxes", "from_to"], ["Dial", "radial"],
  ] as const) {
    const legacy = { ...base, props: { ...base.props, slider_type: stored } };
    const toRuler = edit(legacy, "Look", "Ruler");
    expect(toRuler).toEqual({ changed: true, paths: bothPaths, record: ruler });
    validate(toRuler.record as LeadgenComponentNode);
    const back = edit(ruler, "Look", label);
    expect(back).toEqual({ changed: true, paths: bothPaths, record: legacy });
    validate(back.record as LeadgenComponentNode);
  }
  const ui = openSlider(ruler);
  expect(ui.chip("Look", "Ruler").getAttribute("aria-pressed")).toBe("true");
  ui.chip("Look", "One handle").click();
  expect(ui.inspector.collect(ruler)).toEqual({ changed: true, record: base });
});

it("restores inherited display, thickness and motion without deleting a sibling setting", () => {
  const { node, validate } = copiedSlider(49);
  const base = { ...node, props: { ...node.props, dyn: { slider_look: { number_format: "compact" } } } };
  for (const [control, label, field, value, inherit] of [
    ["Value shown", "Hidden", "value_shown", "hidden", "Big above"],
    ["Value shown", "Bubble over the handle", "value_shown", "bubble_over_handle", "Big above"],
    ["Track thickness", "Thin", "track_thickness", "thin", "Medium"],
    ["Track thickness", "Thick", "track_thickness", "thick", "Medium"],
    ["While dragging", "Number counts", "while_dragging", "number_counts", "None"],
    ["While dragging", "Handle grows", "while_dragging", "handle_grows", "None"],
  ] as const) {
    const selected = edit(base, control, label);
    const record = selected.record as LeadgenComponentNode;
    expect(selected.paths).toEqual([`props.dyn.slider_look.${field}`]);
    validate(record);
    expect(projectSectionComponents([record])[0]?.dyn).toEqual({ slider_look: { number_format: "compact", [field]: value } });
    expect(edit(record, control, inherit)).toEqual({ changed: true, paths: selected.paths, record: base });
  }
});

it("writes and deletes the currency flag and stores numeric limits and theme roles on their own paths", () => {
  const { node, validate } = copiedSlider(11);
  const currency = "Show a currency sign before the number";
  const on = edit(node, currency, true);
  expect(on).toEqual({ changed: true, paths: ["props.currency_affix"], record: { ...node, props: { ...node.props, currency_affix: true } } });
  const off = edit(on.record as LeadgenComponentNode, currency, false);
  expect(off).toEqual({ changed: true, paths: ["props.currency_affix"], record: node });
  for (const [label, key, value] of [["Lowest", "min", 0], ["Highest", "max", 850000], ["Step", "step", 2.5]] as const) {
    const result = edit(node, label, String(value));
    expect(result).toEqual({ changed: true, paths: ["props." + key], record: { ...node, props: { ...node.props, [key]: value } } });
    validate(result.record as LeadgenComponentNode);
  }
  const colour = edit(node, "Filled part of the track", "brand_primary");
  expect(colour.record).toEqual({ ...node, design_overrides: { rangeColor: "brand_primary" } });
  expect(colour.paths).toEqual(["design_overrides.rangeColor"]);
  validate(colour.record as LeadgenComponentNode);
});

it("uses the typed after-answer editor to clear a wildcard destination when returning to Wait", () => {
  const { node, validate } = copiedSlider(11);
  const saved = { ...node, props: { ...node.props, dyn: { after_answer: { then: "go_to", go_to: { "*": "review" }, icon: "tick" } } } };
  const ui = openSlider(saved);
  const mode = ui.field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  expect(mode.querySelectorAll("option").filter(option => !option.hidden).map(option => option.textContent))
    .toEqual(["Wait for Continue", "Go to a screen"]);
  mode.value = "";
  mode.fire("change");
  const result = ui.inspector.collect(saved);
  expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { after_answer: { icon: "tick" } } } } });
  validate(result.record);
});
