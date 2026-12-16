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
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-email")!;
const ids = allControlsOf([entry.id]);
const bindings = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => ids.includes(id)));
function leaves(rows: readonly CatalogueControl[]): CatalogueControl[] {
  return rows.flatMap(row => [...(row.t === "note" || row.t === "group" ? [] : [row]), ...leaves(row.items ?? [])]);
}
const controls = leaves(entry.controls);
function id(label: string) {
  const matches = controls.filter(control => !control.inline && (label === "Question label"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
// The checked-in copy contains the same four Email sections for standalone checkouts.
const fixture = existsSync(liveCopy) ? liveCopy : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const sections: { content_json: string }[] = JSON.parse(readFileSync(fixture, "utf8"));
function copiedEmail() {
  for (const row of sections) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const index = content.components.findIndex(node => node.type === "EmailInputQuestion" && !node.props?.label);
    if (index >= 0) return { content, index, node: content.components[index]! };
  }
  throw new Error("Expected a copied section with an unlabelled Email input.");
}
function unexpected(control: string): never {
  throw new Error(`Untouched Email control was read: ${control}`);
}

it("claims every Email catalogue row once and preserves the shared controls and their option labels", () => {
  expect(ids).toHaveLength(57);
  expect(ids).toContain("part-email/style/exact-box-height");
  expect(ids).toContain("part-email/style/box-fill");
  expect(controls.map(control => control.id)).toEqual(ids);
  const claimed = Object.entries(bindings).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(inspectorWidgets().some(widget => widget.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(other => other !== id)];
  });
  const pending = spec.pending.filter(control => ids.includes(control));
  expect([...claimed, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([control]) => ids.includes(control));
  expect(reasons.map(([control]) => control).sort()).toEqual([...pending].sort());
  for (const [control, reason] of reasons) expect(reason, control).toMatch(/^NEEDS: \S/);
  for (const [control, binding] of Object.entries(std(entry.id))) expect(bindings[control], control).toEqual(binding);
  for (const control of controls) {
    const binding = bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options) continue;
    const labels = (binding.valueMap ?? []).map(({ option }) => option);
    expect(new Set(labels).size, control.id).toBe(labels.length);
    const mapped = new Set(labels);
    if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
    expect([...mapped].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("resolves the contract keys to their registered part paths, including destinations and blocked domains", () => {
  const paths = {
    "K5b-20": "props.dyn.email_check.suggest_fix_common", "K5b-21": "props.dyn.email_check.blocked_domains",
    "K5b-05": "props.dyn.input_look.text_box", "K5a-21": "props.dyn.answer_motion.valid",
    "K5a-10": "props.dyn.answer_motion.wrong", "K5b-04": "props.dyn.messages.if_not_answered",
    "K5a-20": "props.dyn.after_answer.message_valid", "K5a-12": "props.dyn.after_answer.then",
    "K5a-11": "props.dyn.after_answer.go_to", "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [key, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(def => def.id === key), key).toMatchObject({ record: "part", path });
  }
  expect(ALL_KEYS.find(def => def.id === "K6a-50")).toMatchObject({ record: "part", path: "props.dyn.label_for_input" });
  expect(bindings[id("Question label")]).toMatchObject({ kind: "scalar", path: "props.label" });
  expect(ALL_KEYS.find(def => def.id === "K9a-30")).toMatchObject({
    record: "quote-area:connectors", path: "plan[].cells[op=register].messages",
  });
  for (const binding of Object.values(bindings)) {
    if (binding.kind === "scalar" && binding.key.startsWith("K")) {
      expect(ALL_KEYS.find(def => def.id === binding.key)).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
});

it("routes every copied Email to its catalogue entry and collects it byte-for-byte without touching a control", () => {
  const emails = sections.flatMap(row => {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    return flattenComponents(content.components).filter(node => node.type === "EmailInputQuestion");
  });
  expect(emails.length).toBeGreaterThan(0);
  for (const node of emails) {
    const original = JSON.stringify(node);
    expect(entryForNode(node)).toBe(entry.id);
    const result = collect(load(node, { live: true }), bindings, unexpected, unexpected);
    expect(result.changed).toBe(false);
    expect(result.paths).toEqual([]);
    expect(JSON.stringify(result.record)).toBe(original);
    expect(JSON.stringify(node)).toBe(original);
  }
});

it("saves a single label on an unlabelled live-copy input and renders it above the email box", () => {
  const { node, content, index } = copiedEmail();
  const label = "Your email address";
  const state = load(node, { live: true });
  const control = id("Question label");
  touch(state, control);
  const result = collect(state, bindings, read => read === control ? label : unexpected(read), unexpected);
  expect(result.paths).toEqual(["props.label"]);
  expect(result.changed).toBe(true);
  expect(result.record).toStrictEqual({ ...node, props: { ...node.props, label } });
  content.components[index] = result.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(renderComponent(content.components[index]!, defaultFunnelDesign)).toMatch(/class="lg-label">Your email address<.*type="email"/s);
});

it("preserves the live answer key and keeps mapping, conditions, variables and the app-account check with their owners", () => {
  const { node } = copiedEmail();
  const state = load(node, { live: true });
  touch(state, id("Save the answer as"));
  touch(state, id("Name in reports"));
  expect(collect(state, bindings, unexpected, unexpected)).toEqual({ changed: false, paths: [], record: node });
  expect(bindings[id("If this email already has an app account")]).toMatchObject({
    kind: "readonly", source: "check", owner: "quote-area:connectors",
  });
  for (const [label, widget, path] of [
    ["Show when", "rules", "conditional"], ["Must be answered only when", "rules", "props.requiredWhen"],
    ["Where the answer goes", "offer-map", "answer_maps"], ["Values from answers", "values", "props.dyn.vars"],
  ] as const) {
    const control = id(label);
    expect(bindings[control]).toMatchObject({ kind: "widget", widget, covers: [control], owns: [path] });
  }
  expect(bindings[id("Must be answered only when")]).toMatchObject({ config: { use: "required-when" } });
  expect(bindings[id("Where the answer goes")]).toMatchObject({ owner: "section", config: { use: "offer-map" } });
});

interface Inspector {
  select(record: LeadgenComponentNode): void;
  collect(record: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}
let client: Script;
beforeAll(() => {
  const groups = dynInspectorGroups().filter(group => ["choice_look", "after_answer"].includes(group.key));
  const scripts = groups.map(group => `(function () { ${group.script} }());`).join("\n");
  client = new Script(`${scripts}\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
});
function open(node: LeadgenComponentNode) {
  const html = renderInspectorV2({ sectionPublicId: null, live: true, quoteId: null }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { content: { components: [node] }, continue_mode: "button" };
  const context = {
    document, state, selectedNode: () => node,
    window: { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } },
  };
  const inspector: Inspector = client.runInNewContext(context);
  Object.assign(inspector, { studio: { selected: () => node, state: () => state, on() {} } });
  inspector.select(node);
  const field = (label: string) => document.querySelector(`[data-insp-control="${id(label)}"]`)!;
  return { inspector, field };
}

it("displays a custom box height as kept and clears only the corners when Funnel default is picked", () => {
  const { node, content, index } = copiedEmail();
  const size = { height: { custom_px: 56 } };
  const saved = { ...node, design_overrides: { size, corners: "rounded", border_color: "brand" } };
  const { inspector, field } = open(saved);
  const kept = field("Box size").querySelector('[data-inline-key="height"]')!;
  expect(kept.value).toBe("56");
  expect(kept.disabled).toBe(false);
  expect(field("Box size").querySelector("[data-exact-custom]")!.getAttribute("aria-pressed")).toBe("true");
  expect(inspector.collect(saved)).toEqual({ changed: false, record: saved });
  const corners = field("Corners").querySelectorAll("[data-insp-option]");
  corners.find(button => button.getAttribute("data-insp-option") === "Funnel default")!.click();
  const result = inspector.collect(saved);
  expect(inspector.changes().map(change => change.path)).toEqual(["design_overrides.corners"]);
  expect(result.record).toEqual({ ...node, design_overrides: { size, border_color: "brand" } });
  content.components[index] = result.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("seeds the typo suggestion on a new Email and changes only the checkbox on a copied record with saved domain endings", () => {
  const { node, content, index } = copiedEmail();
  const blocked = ["@Example.COM", "mail.example.com"];
  const saved = { ...node, props: { ...node.props, dyn: { email_check: { blocked_domains: blocked } } } };
  const { inspector, field } = open(saved);
  expect(inspector.seedNewPart(node.type)).toMatchObject({ label: "Email", dyn: { email_check: { suggest_fix_common: true } } });
  const checkbox = field("Suggest a fix for common typos (gmial.com → gmail.com)").querySelector("input")!;
  expect(checkbox.checked).toBe(false);
  expect(inspector.collect(saved)).toEqual({ changed: false, record: saved });
  checkbox.checked = true;
  checkbox.fire("change");
  const result = inspector.collect(saved);
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.email_check.suggest_fix_common"]);
  expect(result.record.props?.dyn).toEqual({ email_check: { blocked_domains: blocked, suggest_fix_common: true } });
  content.components[index] = result.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([result.record])[0]?.dyn).toEqual({
    email_check: { blocked_domains: ["example.com", "mail.example.com"], suggest_fix_common: true },
  });
});

it("restores Show, Wait for Continue and Left through a valid save, preserving the other after-answer setting", () => {
  const { node, content, index } = copiedEmail();
  const saved = { ...node, props: { ...node.props, dyn: {
    choice_look: { label: "hidden" }, after_answer: { then: "go_to", go_to: { "*": "next_screen" }, icon: "tick" },
    input_look: { text_box: "centre" },
  } } };
  const { inspector, field } = open(saved);
  expect(inspector.collect(saved)).toEqual({ changed: false, record: saved });
  const visibility = field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  expect(visibility.value).toBe("hidden");
  visibility.value = "";
  visibility.fire("change");
  const mode = field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  mode.value = "";
  mode.fire("change");
  field("Text alignment").querySelector('[data-insp-option="Left"]')!.click();
  const result = inspector.collect(saved);
  expect(result.record.props?.dyn).toEqual({ after_answer: { icon: "tick" }, input_look: {} });
  content.components[index] = result.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});
