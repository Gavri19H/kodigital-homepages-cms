import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-amount")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const drawn = leaves(entry.controls);
const ids = allControlsOf([entry.id]);
const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/")));
function idFor(label: string): string {
  const matches = drawn.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const sections: LeadgenSectionContent[] = rows.map(row => JSON.parse(row.content_json));

function copiedPart() {
  for (const type of ["CurrencyInputQuestion", "ZIPInputQuestion"] as const) {
    for (const section of sections) {
      const node = flattenComponents(section.components).find(part => part.type === type &&
        (type === "CurrencyInputQuestion" || part.answer_type === undefined));
      if (node) return structuredClone({ section, node });
    }
  }
  throw new Error("Expected a stored Amount or a ZIP question without an explicit answer_type in the section copy.");
}

// W0 has no stored Amount. Its ZIP in section 54 can be changed to Amount by the
// real Studio command, with the copied identity, validation context and sibling parts intact.
function asAmount(node: LeadgenComponentNode) {
  if (node.type === "CurrencyInputQuestion") return;
  const start = SECTION_STUDIO_SCRIPT.indexOf("  var ACCEPT_FORMAT_TYPE =");
  const end = SECTION_STUDIO_SCRIPT.indexOf("  function inlineEditKeyFor(", start);
  if (start < 0 || end <= start) throw new Error("Could not locate Studio's Accept format command.");
  const swap = new Script(SECTION_STUDIO_SCRIPT.slice(start, end) + "\nsetAcceptFormat(node, 'currency');");
  expect(swap.runInNewContext({ node, afterModelChange() {} })).toBe(true);
  expect(node.type).toBe("CurrencyInputQuestion");
}

function unexpected(id: string): never {
  throw new Error(`Unexpected binder callback for ${id}`);
}

function untouched(node: LeadgenComponentNode) {
  const before = JSON.stringify(node);
  const result = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
  expect(result.changed).toBe(false);
  expect(result.paths).toEqual([]);
  expect(JSON.stringify(result.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);
}

function validateEdit(section: LeadgenSectionContent, node: LeadgenComponentNode, record: unknown) {
  expect(flattenComponents(section.components)).toContain(node);
  const saved: LeadgenSectionContent = JSON.parse(JSON.stringify(section, (_key, value) => value === node ? record : value));
  const edited = flattenComponents(saved.components).filter(part => part.question_id === node.question_id);
  expect(edited).toHaveLength(1);
  expect(JSON.stringify(edited[0])).toBe(JSON.stringify(record));
  expect(validateSectionContent(saved).errors).toEqual([]);
}

const panelHtml = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry.id] });
const afterAnswer = dynInspectorGroups().find(group => group.key === "after_answer")!;
const panelScript = new Script(`(function () { ${afterAnswer.script} }());\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
function openAmount(record: LeadgenComponentNode) {
  const document = miniDocument(`<html><body>${panelHtml}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { continue_mode: "button" };
  const setContinueMode = vi.fn((mode: string) => { state.continue_mode = mode; });
  const inspector: {
    select(record: LeadgenComponentNode): void;
    collect(record: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
    changes(): { path: string }[];
    seedNewPart(type: string): Record<string, unknown>;
  } = panelScript.runInNewContext({
    document, selectedNode: () => record, state, setContinueMode,
    window: { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, editor: unknown) { groups[key] = editor; } } },
  });
  inspector.select(record);
  function field(label: string) { return document.querySelector(`[data-insp-control="${idFor(label)}"]`)!; }
  function chip(label: string, option: string) {
    return field(label).querySelector(`[data-insp-option="${option}"]`)!;
  }
  return { inspector, field, chip, setContinueMode };
}

it("claims every drawn Amount control exactly once and explains each outstanding prerequisite", () => {
  expect(ids).toEqual(drawn.map(control => control.id));
  expect(ids).toHaveLength(48);
  const claims = Object.entries(bindings).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry.id + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, binding] of Object.entries(std(entry.id))) expect(bindings[id], id).toEqual(binding);

  for (const control of drawn) {
    const binding = bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options?.length) continue;
    const labels = binding.valueMap?.map(item => item.option) ?? [];
    const mapped = new Set(labels);
    expect(mapped.size, control.id).toBe(labels.length);
    if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
    expect([...mapped].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("uses the registered Amount paths and the released copy, rule and section mapping controls", () => {
  const paths = {
    "K5b-30": "props.dyn.input_look.format", "K5b-05": "props.dyn.input_look.text_box",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5b-09": "props.dyn.number_look.look",
    "K5a-21": "props.dyn.answer_motion.valid", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5a-20": "props.dyn.after_answer.message_valid", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K6a-01": "props.dyn.spacing.space_above_below",
    "KR7-PART-04": "props.dyn.field_appearance.number_size",
    "KR7-PART-05": "props.dyn.field_appearance.number_colour",
  };
  for (const [key, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(def => def.id === key), key).toMatchObject({ record: "part", path });
  }
  for (const [id, binding] of Object.entries(bindings)) {
    if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    expect(ALL_KEYS.find(def => def.id === binding.key), id).toMatchObject({ record: binding.owner, path: binding.path });
  }
  for (const [label, key] of [
    ["Number size", "KR7-PART-04"], ["Number colour", "KR7-PART-05"],
  ] as const) {
    const controlId = idFor(label);
    expect(bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  const released = [
    ["Show thousands separators while typing", "K5b-30"], ["Text alignment", "K5b-05"],
    ["If it is not answered, say", "K5b-04"], ["Vertical spacing", "K6a-01"],
  ] as const;
  for (const [label, key] of released) {
    expect(bindings[idFor(label)]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
  }
  for (const [label, path] of [
    ["Question label", "props.label"], ["Placeholder", "props.placeholder"], ["Help line under the box", "props.helper"],
    ["If the answer is wrong, say", "props.error_text"], ["Must be answered", "required"], ["Corners", "design_overrides.corners"],
  ] as const) {
    expect(bindings[idFor(label)]).toMatchObject({ kind: "scalar", owner: "part", path });
  }
  expect(bindings[idFor("Save the answer as")]).toMatchObject({
    kind: "scalar", path: "internal_field", lock: { fields: ["internal_field"], when: "live" },
  });
  expect(bindings[idFor("Must be answered only when")]).toMatchObject({
    kind: "widget", widget: "rules", owns: ["props.requiredWhen"], config: { use: "required-when" },
  });
  expect(bindings[idFor("Where the answer goes")]).toMatchObject({
    kind: "widget", owner: "section", widget: "offer-map", owns: ["answer_maps"],
  });
});

it("round-trips the original copied node and the Amount byte for byte, then validates a one-path edit", () => {
  const { section, node } = copiedPart();
  untouched(node);
  asAmount(node);
  expect(entryForNode(node)).toBe(entry.id);
  expect(validateSectionContent(section).errors).toEqual([]);
  untouched(node);

  const state = load(node, { live: true });
  const label = idFor("Question label");
  touch(state, label);
  const caption = node.props?.label === "Estimated annual revenue" ? "Other revenue" : "Estimated annual revenue";
  const result = collect(state, bindings, id => { expect(id).toBe(label); return caption; }, unexpected);
  expect(result.paths).toEqual(["props.label"]);
  expect(result.changed).toBe(true);
  expect(result.record).toStrictEqual({ ...node, props: { ...node.props, label: caption } });
  validateEdit(section, node, result.record);

  const locked = load(node, { live: true });
  touch(locked, idFor("Save the answer as"));
  const unchanged = collect(locked, bindings, unexpected, unexpected);
  expect(unchanged.changed).toBe(false);
  expect(JSON.stringify(unchanged.record)).toBe(JSON.stringify(node));
});

it("saves and clears thousands separators in the real panel while retaining centred input text", () => {
  const { section, node } = copiedPart();
  asAmount(node);
  node.props = { ...node.props, dyn: { ...(node.props?.dyn as Record<string, unknown>), number_look: { look: "big" } } };
  expect(validateSectionContent(section).errors).toEqual([]);
  const format = "Show thousands separators while typing";
  const first = openAmount(node);
  const original = first.inspector.collect(node);
  expect(original.changed).toBe(false);
  expect(JSON.stringify(original.record)).toBe(JSON.stringify(node));
  first.chip("Text alignment", "Centre").click();
  first.chip(format, "No").click();
  const baseline = first.inspector.collect(node).record;
  expect(baseline).toHaveProperty("props.dyn.input_look.text_box", "centre");
  expect(baseline).not.toHaveProperty("props.dyn.input_look.format");
  const next = openAmount(baseline);
  expect(next.inspector.seedNewPart("CurrencyInputQuestion")).toMatchObject({
    dyn: { input_look: { format: "thousands", text_box: "left" } },
  });
  const existing = next.inspector.collect(baseline);
  expect(existing.changed).toBe(false);
  expect(existing.record).not.toHaveProperty("props.dyn.input_look.format");
  next.chip(format, "Yes").click();
  const formatted = next.inspector.collect(baseline);
  expect(formatted.changed).toBe(true);
  expect(next.inspector.changes().map(change => change.path)).toEqual(["props.dyn.input_look.format"]);
  expect(formatted.record).toHaveProperty("props.dyn.input_look.format", "thousands");
  expect(formatted.record).toHaveProperty("props.dyn.number_look.look", "big");
  validateEdit(section, node, formatted.record);

  const reopened = openAmount(formatted.record);
  expect(reopened.chip(format, "Yes").getAttribute("aria-pressed")).toBe("true");
  reopened.chip(format, "No").click();
  expect(reopened.inspector.changes().map(change => change.path)).toEqual(["props.dyn.input_look.format"]);
  const cleared = reopened.inspector.collect(formatted.record);
  expect(cleared.changed).toBe(true);
  expect(JSON.stringify(cleared.record)).toBe(JSON.stringify(baseline));
  validateEdit(section, node, cleared.record);
});

it("clears a typed answer's wildcard route on Wait and restores Go to a screen with the default destination", () => {
  const { section, node } = copiedPart();
  asAmount(node);
  const saved = { ...node, props: { ...node.props, dyn: {
    after_answer: { then: "go_to", go_to: { "*": "review" }, icon: "tick" },
  } } };
  validateEdit(section, node, saved);
  const ui = openAmount(saved);
  const mode = ui.field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.querySelectorAll("option").filter(option => !option.hidden).map(option => option.textContent))
    .toEqual(["Wait for Continue", "Go to a screen"]);
  expect(mode.value).toBe("go_to");
  expect(ui.inspector.collect(saved).changed).toBe(false);
  mode.value = "";
  mode.fire("change");
  expect(ui.inspector.changes().map(change => change.path)).toEqual(["props.dyn.after_answer"]);
  const wait = ui.inspector.collect(saved);
  expect(wait.changed).toBe(true);
  expect(wait.record.props?.dyn).toEqual({ after_answer: { icon: "tick" } });
  expect(ui.setContinueMode).not.toHaveBeenCalled();
  validateEdit(section, node, wait.record);

  const reopened = openAmount(wait.record);
  const nextMode = reopened.field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(nextMode.value).toBe("");
  nextMode.value = "go_to";
  nextMode.fire("change");
  const next = reopened.inspector.collect(wait.record);
  expect(next.changed).toBe(true);
  expect(next.record.props?.dyn).toEqual({ after_answer: { icon: "tick", then: "go_to" } });
  expect(reopened.setContinueMode).not.toHaveBeenCalled();
  validateEdit(section, node, next.record);
});

it("displays an explicitly saved Left alignment and clears only that override on a click", () => {
  const { section, node } = copiedPart();
  asAmount(node);
  const inherited = { ...node, props: { ...node.props, dyn: { input_look: { format: "thousands" } } } };
  const saved = { ...inherited, props: { ...inherited.props, dyn: {
    input_look: { ...inherited.props.dyn.input_look, text_box: "left" },
  } } };
  validateEdit(section, node, saved);
  const ui = openAmount(saved);
  const left = ui.chip("Text alignment", "Left");
  expect(left.getAttribute("aria-pressed")).toBe("true");
  const before = ui.inspector.collect(saved);
  expect(before.changed).toBe(false);
  expect(JSON.stringify(before.record)).toBe(JSON.stringify(saved));

  left.click();
  expect(ui.inspector.changes().map(change => change.path)).toEqual(["props.dyn.input_look.text_box"]);
  const cleared = ui.inspector.collect(saved);
  expect(cleared.changed).toBe(true);
  expect(JSON.stringify(cleared.record)).toBe(JSON.stringify(inherited));
  validateEdit(section, node, cleared.record);
});
