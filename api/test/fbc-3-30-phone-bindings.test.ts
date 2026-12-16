import { styleRowIds } from "./helpers/catalogue-rows";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { VALUE_ANCHOR_SUFFIX } from "../src/admin/leadgen/inspector/value-fields";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-phone")!;
const ids = allControlsOf([entry.id]);
const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/")));
const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const controls = leaves(entry.controls);
function idOf(label: string): string {
  const matches = controls.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = existsSync(liveCopy) ? liveCopy : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const sections: { id: number; content_json: string }[] = JSON.parse(readFileSync(fixture, "utf8"));
function copiedPhone() {
  const row = sections.find(section => section.id === 50)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const children = content.components.find(parent => parent.children?.some(child => child.type === "PhoneInputQuestion"))!.children!;
  const index = children.findIndex(child => child.type === "PhoneInputQuestion");
  const node = children[index]!;
  expect(entryForNode(node)).toBe(entry.id);
  return { row, content, children, index, node };
}

function unexpected(id: string): never { throw new Error(`Read untouched Phone control ${id}`); }
function edit(node: LeadgenComponentNode, label: string, value: unknown) {
  const id = idOf(label);
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, bindings, control => control === id ? value : unexpected(control), unexpected);
}
// X7 / ruling C-30 ("+ Value" beside every visitor text box): a part whose panel has no value store draws one hidden
// "Values from answers" store row (data-insp-values-anchor) after its Content rows; every catalogue row stays in order.
function withValueStore(entry: string, ids: readonly string[]): string[] {
  const split = ids.findIndex(id => !id.startsWith(entry + "/content/"));
  return [...ids.slice(0, split), entry + VALUE_ANCHOR_SUFFIX, ...ids.slice(split)];
}
function expectHiddenValueStore(rows: readonly MiniNode[], entry: string): void {
  const stores = rows.filter(row => row.hasAttribute("data-insp-values-anchor"));
  expect(stores.map(row => row.getAttribute("data-insp-control"))).toEqual([entry + VALUE_ANCHOR_SUFFIX]);
  expect(stores[0]!.hidden).toBe(true);
  expect(stores[0]!.querySelector('[data-insp-widget-slot="values"]')).not.toBeNull();
}

function phonePanel() {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry.id] });
  return miniDocument(`<html><head></head><body>${html}</body></html>`);
}

it("draws all 48 catalogue controls in order and claims each exactly once with a binding, widget or pending reason", () => {
  expect(ids).toHaveLength(48);
  expect(controls.map(control => control.id)).toEqual(ids);
  const claims = Object.entries(bindings).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry.id + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(std(entry.id))) expect(bindings[id], id).toEqual(shared);

  const rows = phonePanel().querySelector(`[data-insp-entry="${entry.id}"]`)!.querySelectorAll("[data-insp-control]");
  expect(rows.map(row => row.getAttribute("data-insp-control"))).toEqual(withValueStore(entry.id, styleRowIds(entry.id, ids)));
  expectHiddenValueStore(rows, entry.id);
  expect(rows.filter(row => row.hasAttribute("data-insp-pending")).map(row => row.getAttribute("data-insp-control"))).toEqual(pending);
});

it("matches every Phone contract key to its part path and maps all choices of each bound scalar", () => {
  const paths = {
    "K5a-10": "props.dyn.answer_motion.wrong", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-21": "props.dyn.answer_motion.valid", "K5b-04": "props.dyn.messages.if_not_answered",
    "K5b-05": "props.dyn.input_look.text_box", "K5b-22": "props.dyn.phone_country.country",
    "K6a-01": "props.dyn.spacing.space_above_below", "K6a-50": "props.dyn.label_for_input",
  };
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  expect(bindings[idOf("Question label")]).toMatchObject({ kind: "scalar", path: "props.label", seed: "drawn" });
  for (const control of controls) {
    const binding = bindings[control.id];
    if (binding?.kind !== "scalar") continue;
    if (!binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), control.id).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (!control.options) continue;
    const labels = (binding.valueMap ?? []).map(item => item.option);
    const mapped = new Set(labels);
    expect(mapped.size, control.id).toBe(labels.length);
    if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
    expect([...mapped].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("gives each conditional rule its own field and the offer map its section owner when registered", () => {
  for (const [label, use, path] of [
    ["Show when", "show-when", "conditional"], ["Must be answered only when", "required-when", "props.requiredWhen"],
  ] as const) {
    const id = idOf(label);
    expect(bindings[id]).toMatchObject({ kind: "widget", widget: "rules", config: { use }, owns: [path], covers: [id] });
  }
  const mapping = idOf("Where the answer goes");
  if (WIDGET_IDS.includes("offer-map")) {
    expect(bindings[mapping]).toMatchObject({
      kind: "widget", widget: "offer-map", owner: "section", config: { use: "offer-map" }, covers: [mapping], owns: ["answer_maps"],
    });
  } else {
    expect(pending).toContain(mapping);
    expect(spec.pendingReasons?.[mapping]).toBe("NEEDS: L3-39 integrator registration of offer-map");
  }
});

it("round-trips W0 section 50 byte for byte, then saves one placeholder while keeping the stored mask", () => {
  const { row, content, children, index, node } = copiedPhone();
  expect(node.props?.phone_format).toEqual({ mask: { pattern: "(3) 3-4" } });
  const opened = collect(load(node, { live: true }), bindings, unexpected, unexpected);
  expect(opened).toEqual({ record: node, changed: false, paths: [] });
  children[index] = opened.record as LeadgenComponentNode;
  expect(JSON.stringify(content)).toBe(row.content_json);

  const placeholder = "Your mobile number";
  const result = edit(node, "Placeholder", placeholder);
  expect(result).toEqual({ changed: true, paths: ["props.placeholder"], record: { ...node, props: { ...node.props, placeholder } } });
  children[index] = result.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  const input = miniDocument(renderComponent(children[index]!, defaultFunnelDesign)).querySelector('input[type="tel"]')!;
  expect(input.getAttribute("placeholder")).toBe(placeholder);
  expect(input.getAttribute("data-lg-mask-scaffold")).toBe("(___) ___-____");
});

it.each(["nanp", "il", "e164_intl", { custom: { regex: "^[0-9]{7}$", message: "Enter seven digits." } }])(
  "keeps the stored format %j through a help-line edit and locks both live identifiers", format => {
    const { content, children, index, node } = copiedPhone();
    node.props!.phone_format = format;
    const state = load(node, { live: true });
    touch(state, idOf("Save the answer as"));
    touch(state, idOf("Name in reports"));
    expect(collect(state, bindings, unexpected, unexpected)).toEqual({ record: node, paths: [], changed: false });
    const helper = "Include your area code.";
    const result = edit(node, "Help line under the box", helper);
    expect(result).toEqual({ record: { ...node, props: { ...node.props, helper } }, paths: ["props.helper"], changed: true });
    children[index] = result.record as LeadgenComponentNode;
    expect(validateSectionContent(content).errors).toEqual([]);
  },
);

it.each([
  { label: "Text alignment", group: "input_look", field: "text_box", pick: "Centre", stored: "centre", clear: "Left" },
  { label: "If it is not answered, say", group: "messages", field: "if_not_answered", pick: "Add a phone number.", stored: "Add a phone number.", clear: "" },
])("projects and clears $label without touching the mask", ({ label, group, field, pick, stored, clear }) => {
  const { content, children, index, node } = copiedPhone();
  const path = `props.dyn.${group}.${field}`;
  const dyn = { [group]: { [field]: stored } };
  const result = edit(node, label, pick);
  expect(result).toEqual({ changed: true, paths: [path], record: { ...node, props: { ...node.props, dyn } } });
  children[index] = result.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([children[index]!])[0]?.dyn).toEqual(dyn);

  const cleared = edit(children[index]!, label, clear);
  expect(cleared.paths).toEqual([path]);
  children[index] = cleared.record as LeadgenComponentNode;
  expect(children[index]!.props).toEqual({ ...node.props, dyn: { [group]: {} } });
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([children[index]!])[0]?.dyn?.[group]).toBeUndefined();
});

it("seeds only a new Phone, displays a saved custom height, and clears label visibility and routing with their real editors", () => {
  const { content, children, index, node } = copiedPhone();
  node.design_overrides = { size: { height: { custom_px: 56 } } };
  node.props!.dyn = { choice_look: { label: "hidden" }, after_answer: { then: "go_to", go_to: { "*": "next_screen" }, icon: "tick" } };
  const original = JSON.stringify(node);
  const document = phonePanel();
  const groups: Record<string, unknown> = {};
  const groupScripts = dynInspectorGroups().filter(group => ["choice_look", "after_answer"].includes(group.key))
    .map(group => `(function () { ${group.script} }());`).join("\n");
  const state = { content, continue_mode: "button" };
  const inspector = runInNewContext(`${groupScripts}\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`, {
    document, state, selectedNode: () => node,
    window: { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } },
  });
  inspector.studio = { selected: () => node, state: () => state, on() {} };
  inspector.select(node);
  const field = (label: string) => document.querySelector(`[data-insp-control="${idOf(label)}"]`)!;
  expect(inspector.seedNewPart(node.type)).toMatchObject({ label: "Phone", dyn: { input_look: { text_box: "left" } } });
  expect(field("Box size").querySelector('[data-inline-key="height"]')?.value).toBe("56");
  expect(field("Typing pattern").querySelector('[data-insp-widget-slot="phone"]')).toBeNull();
  const opened = inspector.collect(node);
  expect(opened.changed).toBe(false);
  expect(JSON.stringify(opened.record)).toBe(original);

  const visibility = field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  expect(visibility.value).toBe("hidden");
  visibility.value = "";
  visibility.fire("change");
  const mode = field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  mode.value = "";
  mode.fire("change");
  const saved = inspector.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { after_answer: { icon: "tick" } } } } });
  children[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});
