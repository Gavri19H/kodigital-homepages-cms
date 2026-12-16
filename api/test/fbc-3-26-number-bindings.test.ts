import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { QUESTION_TILES, spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import {
  flattenComponents, LEADGEN_THEME_ROLES, REQUIRED_FIELDS, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderNumberInputQuestion } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-number")!;
const ids = allControlsOf([entry.id]);
function leaves(rows: readonly CatalogueControl[]): CatalogueControl[] {
  return rows.flatMap(row => [...(row.t === "note" || row.t === "group" ? [] : [row]), ...leaves(row.items ?? [])]);
}
const controls = leaves(entry.controls);
function idOf(label: string) {
  const matches = controls.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

function numberFromTile(): LeadgenComponentNode {
  const tile = QUESTION_TILES.find(item => item.entryId === entry.id);
  if (tile?.defaultType !== "NumberInputQuestion") throw new Error("Expected the Number tile to create a NumberInputQuestion.");
  // Same required-field start as conformance.ts:211 for a type missing from the copy.
  return {
    type: tile.defaultType, question_id: "conformance",
    ...(REQUIRED_FIELDS[tile.defaultType].internalField && { internal_field: "field_conformance" }),
    ...(tile.defaultProps && { props: structuredClone(tile.defaultProps) }),
  };
}

function unexpected(id: string): never {
  throw new Error(`Unexpected binder callback for ${id}`);
}

function edit(node: LeadgenComponentNode, fields: Record<string, unknown>, live = false) {
  const state = load(node, { live });
  const inputs = new Map(Object.entries(fields).map(([label, value]) => [idOf(label), value]));
  for (const id of inputs.keys()) touch(state, id);
  return collect(state, spec.bindings, id => inputs.has(id) ? inputs.get(id) : unexpected(id), unexpected);
}

it("accounts for every Number catalogue row exactly once and keeps the shared and Units bindings", () => {
  expect(ids).toHaveLength(79);
  expect(ids).toContain("part-number/style/show-live-value-above-the-number-field");
  expect(ids).toContain("part-number/style/switch-order");
  for (const row of ["underline-weight", "underline-colour", "unit-label-position", "unit-label-size", "unit-label-colour"]) {
    expect(ids).toContain("part-number/style/" + row);
  }
  expect(ids).toEqual(controls.map(control => control.id));
  const claims: string[] = [];
  for (const [id, binding] of Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/"))) {
    claims.push(id);
    if (binding.kind === "widget") {
      expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
      expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
      claims.push(...binding.covers.filter(covered => covered !== id));
    }
  }
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry.id + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, binding] of Object.entries(std(entry.id))) expect(spec.bindings[id], id).toEqual(binding);
  expect(spec.bindings[idOf("Units")]).toMatchObject({
    widget: "units", owns: ["props.dyn.units"], covers: controls.filter(c => c.groupPath.includes("Units")).map(c => c.id),
  });
  expect(spec.bindings[idOf("Must be answered only when")]).toMatchObject({
    widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
  const offerMap = idOf("Where the answer goes");
  if (WIDGET_IDS.includes("offer-map")) {
    expect(spec.bindings[offerMap]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"], covers: [offerMap] });
  } else {
    expect(spec.pendingReasons?.[offerMap]).toBe("NEEDS: L3-39 integrator registration of offer-map");
  }
});

it("matches the Number keys to their registered owners and paths and maps every offered scalar choice", () => {
  const paths = {
    "K5a-03": "props.dyn.units.switch_place", "K5a-04": "props.dyn.units.switch_look",
    "K5a-10": "props.dyn.answer_motion.wrong", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5b-05": "props.dyn.input_look.text_box",
    "K5b-06": "props.dyn.live_line.live_line_under", "K5b-07": "props.dyn.live_line.live_line_look",
    "K5b-08": "props.dyn.live_line.live_line_appears", "K5b-09": "props.dyn.number_look.look",
    "K6a-01": "props.dyn.spacing.space_above_below",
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
  for (const control of controls) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar") continue;
    if (!binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), control.id).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (!control.options?.length) continue;
    const mapped = (binding.valueMap ?? []).map(item => item.option);
    expect(new Set(mapped).size, control.id).toBe(mapped.length);
    const labels = new Set(mapped);
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    // contract part-number/style/look, WC-3: options with no storage are drawn disabled (binding.unavailable).
    for (const label of binding.unavailable ?? []) labels.add(label);
    expect([...labels].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("authors a valid Number from the tile, preserves its bytes on open and changes only the edited bound", () => {
  const base = numberFromTile();
  expect(typeMap[base.type]).toBe(entry.id);
  expect(entryForNode(base)).toBe(entry.id);
  expect(validateSectionContent({ components: [base] }).errors).toEqual([]);
  const result = edit(base, {
    "Question label": "Weight", "Placeholder": "Enter kg", "Help line under the box": "Use your current weight.",
    "Lowest": "0", "Highest": "250", "Step": "0.1", "If the answer is wrong, say": "Check the range.",
    "Save the answer as": "weight_kg", "Must be answered": true, "Screen-reader label": "Weight in kilograms",
  });
  const props = { ...base.props, label: "Weight", placeholder: "Enter kg", helper: "Use your current weight.",
    min: 0, max: 250, step: 0.1, error_text: "Check the range.", ariaLabel: "Weight in kilograms" };
  expect(result.record).toEqual({ ...base, props, internal_field: "weight_kg", required: true });
  const saved = result.record as LeadgenComponentNode;
  expect(entryForNode(saved)).toBe(entry.id);
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  const before = JSON.stringify(saved);
  const opened = collect(load(saved, { live: true }), spec.bindings, unexpected, unexpected);
  expect(opened).toEqual({ changed: false, paths: [], record: saved });
  expect(JSON.stringify(opened.record)).toBe(before);
  const edited = edit(saved, { "Lowest": "-2.5" }, true);
  expect(edited).toEqual({ changed: true, paths: ["props.min"], record: { ...saved, props: { ...props, min: -2.5 } } });
  const updated = edited.record as LeadgenComponentNode;
  expect(validateSectionContent({ components: [updated] }).errors).toEqual([]);
  const html = renderNumberInputQuestion(updated, defaultFunnelDesign);
  for (const attribute of ['data-min="-2.5"', 'data-max="250"', 'data-step="0.1"', 'aria-label="Weight in kilograms"']) {
    expect(html).toContain(attribute);
  }
  expect(JSON.stringify(saved)).toBe(before);
});

it("routes both NumberRangeQuestion records in the live copy to Slider", () => {
  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  const fixture = existsSync(liveCopy) ? liveCopy : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
  const rows: { id: number; content_json: string | null }[] = JSON.parse(readFileSync(fixture, "utf8"));
  const rangeSections: number[] = [];
  for (const row of rows) {
    if (!row.content_json) continue;
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    for (const node of flattenComponents(content.components)) {
      expect(node.type).not.toBe("NumberInputQuestion");
      if (node.type !== "NumberRangeQuestion") continue;
      expect(entryForNode(node)).toBe("part-slider");
      rangeSections.push(row.id);
    }
  }
  expect(rangeSections.sort((a, b) => a - b)).toEqual([11, 49]);
});

it("projects the required message, text alignment and spacing while preserving saved units, spans and routing", () => {
  const base = numberFromTile();
  const dyn = {
    units: { pair: "kg_lbs", start: "a" },
    vars: { spans: { age: { var: "answer:age", format: "as_is" } } },
    after_answer: { then: "go_to", go_to: { "*": "screen_next" } },
  };
  const node = { ...base, props: { ...base.props, helper: "Your age: {{v:age}}", dyn } };
  const text = "Enter your weight to continue.";
  const result = edit(node, {
    "If it is not answered, say": text, "Text alignment": "Centre", "Vertical spacing": "Small",
  });
  const additions = { messages: { if_not_answered: text }, input_look: { text_box: "centre" }, spacing: { space_above_below: "s" } };
  expect(result.record).toEqual({ ...node, props: { ...node.props, dyn: { ...dyn, ...additions } } });
  const saved = result.record as LeadgenComponentNode;
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  expect(projectSectionComponents([saved])[0]?.dyn).toMatchObject(additions);
  const inherited = edit(saved, { "Text alignment": "Left" });
  expect(inherited.paths).toEqual(["props.dyn.input_look.text_box"]);
  expect(inherited.record).toEqual({ ...node, props: { ...node.props, dyn: { ...dyn, ...additions, input_look: {} } } });
  expect(validateSectionContent({ components: [inherited.record] }).errors).toEqual([]);
});

it("keeps the live answer key and reporting name locked", () => {
  const saved = { ...numberFromTile(), internal_field: "weight_kg", question_key: "current_weight" };
  const state = load(saved, { live: true });
  touch(state, idOf("Save the answer as"));
  touch(state, idOf("Name in reports"));
  expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ record: saved, changed: false, paths: [] });
});

it("shows a saved custom size, seeds only a new Number and removes only the label setting on Show", () => {
  const units = { pair: "kg_lbs", start: "a" };
  const original = { ...numberFromTile(), props: { dyn: { units } }, design_overrides: { size: { height: { custom_px: 56 } } } };
  const saved = { ...original, props: { dyn: { units, choice_look: { label: "hidden" } } } };
  const html = renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } } };
  const scripts = dynInspectorGroups().filter(group => ["units", "choice_look"].includes(group.key));
  const inspector: {
    select(node: LeadgenComponentNode): void;
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
    seedNewPart(type: string): unknown;
  } = runInNewContext([
    ...scripts.map(group => `(function () { ${group.script} }());`), inspectorClientScript(), "window.__LG_INSPECTOR__",
  ].join("\n"), { document, window, selectedNode: () => saved });
  inspector.select(saved);
  const field = (label: string) => document.querySelector(`[data-insp-control="${idOf(label)}"]`)!;
  // C-31 item 1 (X1): a new Number also starts with its catalogue Animation default (How it appears: Fade up).
  expect(inspector.seedNewPart(saved.type)).toEqual({ dyn: { input_look: { text_box: "left" }, motion: { enter: "fade_up" } } });
  expect(field("Box size").querySelector('[data-inline-key="height"]')?.value).toBe("56");
  const colours = field("Icon colour").querySelectorAll("option").map(option => option.value);
  expect(colours.sort()).toEqual([...LEADGEN_THEME_ROLES, "Theme: Muted text"].sort());
  const opened = inspector.collect(saved);
  expect(opened.changed).toBe(false);
  expect(JSON.stringify(opened.record)).toBe(JSON.stringify(saved));
  const label = field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  expect(label.value).toBe("hidden");
  label.value = "";
  label.fire("change");
  const shown = inspector.collect(saved);
  expect(shown).toEqual({ changed: true, record: original });
  expect(validateSectionContent({ components: [shown.record] }).errors).toEqual([]);

  const step = field("Step").querySelector("[data-insp-input]")!;
  step.value = "0.25";
  step.fire("input");
  const edited = inspector.collect(saved);
  expect(edited.record).toEqual({ ...original, props: { ...original.props, step: 0.25 } });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
});
