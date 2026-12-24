import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { motionInspectorGroup } from "../src/admin/leadgen/dynamic/l5/motion-inspector";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-button";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import {
  LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynSectionFields } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-button")!;
function fields(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? fields(control.items) : control.t === "note" ? [] : [control]);
}
const drawn = fields(entry.controls);
function id(label: string): string {
  return drawn.find(control => control.label === label)!.id;
}

// The checked-in fixture carries the same section ids and content_json for CI.
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const section = rows.find(row => row.id === 10)!;
function copiedButton() {
  const content: LeadgenSectionContent = JSON.parse(section.content_json);
  const index = content.components.findIndex(node => node.type === "ContinueButton");
  return { content, index, node: content.components[index]! };
}

function unexpected(control: string): never {
  throw new Error(`Unexpected read of ${control}`);
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}

function open(node: LeadgenComponentNode) {
  const html = renderInspectorV2({ sectionPublicId: section.public_id, quoteId: null, live: true }, { entries: [entry.id] });
  const document = miniDocument(html);
  const context = { window: {}, document, selectedNode: () => node };
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", context);
  Object.assign(client, { studio: { selected: () => node, state: () => ({ public_id: section.public_id }), on() {} } });
  client.select(node);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, context);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return { client, field: (label: string) => panel.querySelector(`[data-insp-control="${id(label)}"]`)! };
}

it("accounts for all 58 catalogue controls exactly once, including every shared widget cover", () => {
  const ids = allControlsOf(spec.entries);
  expect(ids).toHaveLength(58);
  expect(ids).toContain("part-button/style/disabled-fill");
  expect(ids).toContain("part-button/animation/pulse-period");
  expect(ids).toEqual(drawn.map(control => control.id));
  const claims = Object.entries(spec.bindings).flatMap(([bound, binding]) => {
    if (binding.kind !== "widget") return [bound];
    expect(new Set(binding.covers).size).toBe(binding.covers.length);
    return [bound, ...binding.covers.filter(covered => covered !== bound)];
  });
  expect([...claims, ...spec.pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons!).sort()).toEqual([...spec.pending].sort());
  for (const pending of spec.pending) expect(spec.pendingReasons![pending]?.trim(), pending).toBeTruthy();
  // Width: Auto also takes the emptied layout away, which the save check refuses on the Continue button.
  for (const [shared, binding] of Object.entries(std(entry.id))) expect(spec.bindings[shared], shared).toEqual(
    shared === "part-button/style/more-style/width-in-its-row" ? { ...binding, pruneEmpty: true } : binding);
  for (const control of drawn) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options) continue;
    const mapped = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(mapped).size, control.label).toBe(mapped.length);
    const choices = new Set(mapped);
    if (binding.absentOption !== undefined) choices.add(binding.absentOption);
    expect([...choices].sort(), control.label).toEqual(control.options.map(option => option.label).sort());
  }
});

it("passes the engine's seven conformance checks for Button with and without the live copy", () => {
  const input = { catalogue: [entry], specs: [spec], keys: ALL_KEYS, widgets: inspectorWidgets() };
  for (const liveSections of [[], rows]) {
    const problems = checkConformance({ ...input, liveSections });
    expect(problems, formatProblems(problems)).toEqual([]);
  }
});

it("checks the five prerequisite keys against the registry and their real part or section validator", () => {
  ensureDynamicRegistered();
  const expected = [
    ["K5b-01", "part", "props.dyn.button_look.sub_line"],
    ["K5b-02", "part", "props.dyn.button_look.look"],
    ["K5b-03", "section", "continue_timing.mode"],
    ["K6a-01", "part", "props.dyn.spacing.space_above_below"],
    ["K7b-01", "part", "props.dyn.motion.turns"],
  ] as const;
  for (const [key, record, path] of expected) expect(ALL_KEYS.find(def => def.id === key)).toMatchObject({ record, path });
  for (const binding of Object.values(spec.bindings)) {
    if (binding.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), binding.key).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
  const { content, node } = copiedButton();
  for (const [label, choice, key] of [
    ["Small line under the label", "Optional detail", "K5b-01"],
    ["Look", "Text link", "K5b-02"],
    ["Space above and below (overrides the section gap)", "Extra small", "K6a-01"],
    ["When it turns on", "Pulse once", "K7b-01"],
  ] as const) {
    const control = id(label);
    expect(spec.bindings[control]).toMatchObject({ kind: "scalar", key });
    const state = load(node, { live: true });
    touch(state, control);
    const result = collect(state, spec.bindings, () => choice, unexpected);
    expect(result.paths).toEqual([ALL_KEYS.find(def => def.id === key)!.path]);
    const components = content.components.map(part => part === node ? result.record : part);
    expect(validateSectionContent({ ...content, components }).errors).toEqual([]);
  }
  const timing = dynSectionFields().find(field => field.key === "continue_timing")!;
  expect(timing.validate({ mode: "valid_answers" })).toEqual([]);
});

it("opens a copied ContinueButton, saves byte-identical content untouched, and renders one changed label", () => {
  const { content, index, node } = copiedButton();
  expect(entryForNode(node)).toBe(entry.id);
  const { client, field } = open(node);
  const label = field("Label").querySelector("[data-insp-input]")!;
  expect(label.value).toBe(node.props!.label);
  expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected))
    .toEqual({ record: node, paths: [], changed: false });
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  content.components[index] = untouched.record;
  expect(JSON.stringify(content)).toBe(section.content_json);
  expect(client.changes()).toEqual([]);
  // contract part-button Style › Letters and Width, L3-20b. C-31 item 1 (X1): a new Button also starts with its
  // catalogue Animation default (How it appears: Fade up) beside its own seeded motion key.
  expect(client.seedNewPart(node.type)).toEqual({
    dyn: { button_look: { look: "fill", letters: "caps_spaced", width: "full" }, motion: { enter: "fade_up", turns: "pulse_once" } },
  });

  label.value = "Review my answers";
  label.fire("input");
  const result = client.collect(node);
  expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, label: "Review my answers" } } });
  expect(client.changes().map(change => change.path)).toEqual(["props.label"]);
  content.components[index] = result.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(renderContinueButton(result.record, defaultFunnelDesign)).toContain('<span class="lg-btn-label">Review my answers</span>');
  expect(open(result.record).field("Label").querySelector("[data-insp-input]")!.value).toBe("Review my answers");
});

it("offers only theme colours and keeps a custom hex and size until the operator changes them", () => {
  const { node } = copiedButton();
  node.design_overrides = { buttonBackground: "#345678", size: { width: "m", height: { custom_px: 56 } } };
  const original = JSON.stringify(node);
  const { client, field } = open(node);
  const colour = field("Colour").querySelector("select")!;
  expect(colour.querySelectorAll("option[data-insp-colour]").filter(option => !option.hasAttribute("data-insp-absent"))
    .map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES]);
  expect(colour.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(field("Size").querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(client.collect(node).record)).toBe(original);
  field("Size").querySelector('[data-insp-option="Small"]')!.click();
  colour.value = "accent";
  colour.fire("change");
  const saved = client.collect(node).record;
  expect(saved.design_overrides).toEqual({ buttonBackground: "accent", size: { width: "m", height: "small" } });
  expect(JSON.stringify(node)).toBe(original);
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
});

it("restores inherited settings without writing defaults or clearing unrelated action or style fields", () => {
  const { node } = copiedButton();
  const action = { do: "link", links: { ios: "/ios", other: "/download" }, icon: { name: "apple", place: "right" } };
  node.props = { ...node.props, dyn: { button_action: action, stick: { to: "bottom" }, motion: { start: "scroll", turns: "glow" } } };
  node.design_overrides = { corners: "rounded", buttonText: "text_primary" };
  const state = load(node, { live: true });
  const picks = new Map([[id("Corners"), "Funnel default"], [id("Position"), "After the parts"], [id("When it turns on"), "None"]]);
  for (const control of picks.keys()) touch(state, control);
  const result = collect(state, spec.bindings, control => picks.get(control), unexpected);
  expect(result.record).toEqual({
    ...node, props: { ...node.props, dyn: { button_action: action, motion: { start: "scroll" } } },
    design_overrides: { buttonText: "text_primary" },
  });
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
});

it.each(["turns first", "timeline first"])("keeps both edits through the binder and the real motion collector (%s)", order => {
  const { node } = copiedButton();
  node.props = { ...node.props, dyn: { motion: { start: "scroll" } } };
  const original = JSON.stringify(node);
  const document = miniDocument(`<main data-dyn-group="motion">${motionInspectorGroup.html()}</main>`);
  const root = document.querySelector("main")!;
  type Group = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(scratch: unknown, root: MiniNode): void };
  const register = vi.fn<(key: string, group: Group) => void>();
  runInNewContext(motionInspectorGroup.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const motion = register.mock.calls.find(([key]) => key === "motion")![1];
  motion.populate(node, root);
  root.querySelector("#lg-l5-motion-enter")!.value = "pop";
  const state = load(node, { live: true });
  const turns = id("When it turns on");
  const appear = id("How it appears");
  for (const control of order === "turns first" ? [turns, appear] : [appear, turns]) touch(state, control);
  const result = collect(state, spec.bindings, control => control === turns ? "Glow" : unexpected(control), (widget, scratch) => {
    expect(widget).toBe("timeline");
    motion.collect(scratch, root);
  });
  expect(result.record).toEqual({ ...node, props: { ...node.props, dyn: { motion: { start: "scroll", enter: "pop", turns: "glow" } } } });
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
  expect(JSON.stringify(node)).toBe(original);
});
