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
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-date")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const catalogue = leaves(entry.controls);
function idOf(label: string) {
  const matches = catalogue.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const evidence = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(evidence) ? evidence : checkedInCopy, "utf8"));

function copiedDate(sectionId: number) {
  const row = rows.find(section => section.id === sectionId)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = content.components.findIndex(part => part.type === "DateQuestion");
  expect(index).toBeGreaterThanOrEqual(0);
  const node = content.components[index]!;
  expect(entryForNode(node)).toBe(entry.id);
  return { row, content, index, node };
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

it("accounts for each of the 51 Date controls once, including widget covers and reasoned pending rows", () => {
  const ids = allControlsOf([entry.id]);
  expect(ids).toEqual(catalogue.map(control => control.id));
  expect(ids).toHaveLength(51);
  expect(ids).toContain("part-date/content/default-date-from-today");
  const claims = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/")).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(id => id.startsWith(entry.id + "/")).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(std(entry.id))) expect(spec.bindings[id], id).toEqual(shared);
});

it("matches the Date contract's part keys, paths, new-part seeds and catalogue option labels", () => {
  const paths: Record<string, string> = {
    "K5b-04": "props.dyn.messages.if_not_answered", "K5b-05": "props.dyn.input_look.text_box",
    "K5b-06": "props.dyn.live_line.live_line_under", "K5b-08": "props.dyn.live_line.live_line_appears",
    "K5b-15": "props.dyn.date_look.add_no_specific", "K5b-16": "props.dyn.date_look.no_date_label",
    "K5b-17": "props.dyn.input_look.clear_button_box", "K5b-18": "props.dyn.date_look.date_order",
    "K5b-19": "props.dyn.date_look.look", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K5a-20": "props.dyn.after_answer.message_valid", "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  for (const control of catalogue) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar") continue;
    const key = ALL_KEYS.find(key => key.id === binding.key);
    if (!binding.key.startsWith("existing:")) {
      expect(key, control.id).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (binding.seed !== undefined) {
      expect(binding.seed, control.id).toBe("drawn");
      expect(key?.drawnStart, control.id).toBeDefined();
    }
    if (control.options) {
      const labels = (binding.valueMap ?? []).map(item => item.option);
      expect(new Set(labels).size, control.id).toBe(labels.length);
      const mapped = new Set(labels);
      if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
      expect([...mapped].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
    }
  }
});

it("gives the two date pickers, required rule, values and offer mapping their own stored fields", () => {
  for (const [label, bound] of [["Earliest date", "min"], ["Latest date", "max"]] as const) {
    const id = idOf(label);
    expect(spec.bindings[id]).toMatchObject({
      kind: "widget", widget: "date", config: { use: bound, bound }, covers: [id], owns: [`props.${bound}`],
    });
  }
  expect(spec.bindings[idOf("Must be answered only when")]).toMatchObject({
    kind: "widget", widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
  expect(spec.bindings[idOf("Values from answers")]).toMatchObject({ kind: "widget", widget: "values", owns: ["props.dyn.vars"] });
  const offer = idOf("Where the answer goes");
  expect(spec.bindings[offer]).toEqual({
    kind: "widget", widget: "offer-map", owner: "section", covers: [offer], owns: ["answer_maps"], config: { use: "offer-map" },
  });
});

it.each([50, 53])("preserves the bytes of live-copy section %i and validates a single edited label", sectionId => {
  const { row, content, index, node } = copiedDate(sectionId);
  const opened = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
  expect(opened).toEqual({ changed: false, record: node, paths: [] });
  content.components[index] = opened.record as LeadgenComponentNode;
  expect(JSON.stringify(content)).toBe(row.content_json);
  const edited = edit(node, "Question label", "Which date works for you?");
  expect(edited).toEqual({
    changed: true, paths: ["props.label"], record: { ...node, props: { ...node.props, label: "Which date works for you?" } },
  });
  content.components[index] = edited.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("saves a no-date answer, date order, look and messages through the real binder and visitor projection", () => {
  const { content, index, node } = copiedDate(53);
  let saved = node;
  for (const [label, input, path] of [
    ['Add a "No specific date" answer', true, "props.dyn.date_look.add_no_specific"],
    ["Its label", "I haven’t set a date", "props.dyn.date_look.no_date_label"],
    ["Look", "Day · Month · Year boxes", "props.dyn.date_look.look"],
    ["Date order", "By the visitor’s country", "props.dyn.date_look.date_order"],
    ["Clear button", true, "props.dyn.input_look.clear_button_box"],
    ["Text alignment", "Centre", "props.dyn.input_look.text_box"],
    ["If it is not answered, say", "Choose a date or the no-date answer.", "props.dyn.messages.if_not_answered"],
  ] as const) {
    const result = edit(saved, label, input);
    expect(result.paths, label).toEqual([path]);
    saved = result.record as LeadgenComponentNode;
    content.components[index] = saved;
    expect(validateSectionContent(content).errors, label).toEqual([]);
  }
  const date_look = { add_no_specific: true, no_date_label: "I haven’t set a date", date_order: "by_country" };
  const input_look = { clear_button_box: true, text_box: "centre" };
  const messages = { if_not_answered: "Choose a date or the no-date answer." };
  const dyn = { date_look: { ...date_look, look: "day_month_year_boxes" }, input_look, messages };
  expect(saved).toEqual({ ...node, props: { ...node.props, dyn } });
  expect(projectSectionComponents([saved])[0]?.dyn).toEqual(dyn);

  const inherited = edit(saved, "Look", "One box with calendar");
  expect(inherited).toEqual({
    changed: true, paths: ["props.dyn.date_look.look"], record: { ...node, props: { ...node.props, dyn: { date_look, input_look, messages } } },
  });
  content.components[index] = inherited.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("projects each date picture and field order to its corresponding visitor setting", () => {
  const { content, index, node } = copiedDate(50);
  for (const [label, option, field, stored] of [
    ["Look", "Day · Month · Year boxes", "look", "day_month_year_boxes"],
    ["Look", "Scroll wheels", "look", "scroll_wheels"],
    ["Look", "Calendar on the page", "look", "calendar_on_page"],
    ["Look", "Year only", "look", "year_only"],
    ["Date order", "Day / Month / Year", "date_order", "day_month_year"],
    ["Date order", "Month / Day / Year", "date_order", "month_day_year"],
    ["Date order", "By the visitor’s country", "date_order", "by_country"],
  ] as const) {
    const result = edit(node, label, option);
    expect(result.paths, option).toEqual([`props.dyn.date_look.${field}`]);
    const saved = result.record as LeadgenComponentNode;
    content.components[index] = saved;
    expect(validateSectionContent(content).errors, option).toEqual([]);
    expect(projectSectionComponents([saved])[0]?.dyn, option).toEqual({ date_look: { [field]: stored } });
  }
});

it("keeps live answer and report keys locked", () => {
  const { node } = copiedDate(50);
  for (const label of ["Save the answer as", "Name in reports"]) {
    const state = load(node, { live: true });
    touch(state, idOf(label));
    expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ changed: false, record: node, paths: [] });
  }
});

it("seeds only a new Date and safely clears the saved label visibility and wildcard route in the real inspector", () => {
  const { row, content, index, node } = copiedDate(53);
  const saved = {
    ...node, design_overrides: { iconColor: "#2468ac" },
    props: { ...node.props, dyn: { choice_look: { label: "hidden" }, after_answer: { then: "go_to", go_to: { "*": row.public_id }, icon: "tick" } } },
  };
  content.components[index] = saved;
  const panel = renderInspectorV2({ sectionPublicId: row.public_id, quoteId: null, live: true }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${panel}</body></html>`);
  const groups: Record<string, unknown> = {};
  const context = {
    document, selectedNode: () => saved, state: { content, continue_mode: "button" },
    window: { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, editor: unknown) { groups[key] = editor; } } },
  };
  const scripts = dynInspectorGroups().filter(group => ["choice_look", "after_answer"].includes(group.key))
    .map(group => `(function () { ${group.script} }());`);
  const inspector = new Script([...scripts, inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n")).runInNewContext(context) as {
    select(node: LeadgenComponentNode): void;
    seedNewPart(type: string): unknown;
    collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  };
  Object.assign(inspector, { studio: { selected: () => saved, state: () => context.state, on() {} } });
  inspector.select(saved);
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext(context);
  const field = (label: string) => document.querySelector(`[data-insp-control="${idOf(label)}"]`)!;
  expect(inspector.seedNewPart(node.type)).toMatchObject({ dyn: { date_look: { add_no_specific: true, date_order: "by_country" } } });
  expect(field('Add a "No specific date" answer').querySelector("[data-insp-input]")!.checked).toBe(false);
  expect(inspector.collect(saved)).toEqual({ changed: false, record: saved });
  expect(field("Icon colour").querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  const label = field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  const after = field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(label.value).toBe("hidden");
  expect(after.value).toBe("go_to");
  label.value = "";
  label.fire("change");
  after.value = "";
  after.fire("change");
  const result = inspector.collect(saved);
  expect(result).toEqual({ changed: true, record: { ...saved, props: { ...node.props, dyn: { after_answer: { icon: "tick" } } } } });
  content.components[index] = result.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});
