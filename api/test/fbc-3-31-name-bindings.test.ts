import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import {
  flattenComponents, LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderNameFieldsGroup } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { inputLook } from "../src/public/leadgen/dynamic/l1/inputs";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-name")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const drawn = leaves(entry.controls);
function control(label: string, group?: string) {
  const matches = drawn.filter(c => c.label === label && (group === undefined || c.groupPath.includes(group)));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; content_json: string | null }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
function copiedNames() {
  return rows.flatMap(row => {
    if (!row.content_json) return [];
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    return flattenComponents(content.components).filter(node => node.type === "NameFieldsGroup")
      .map(node => ({ id: row.id, node, content }));
  });
}
function unexpected(id: string): never {
  throw new Error(`Unexpected inspector read of ${id}`);
}

it("claims every catalogue control exactly once and records a local reason for every pending control", () => {
  const ids = allControlsOf([entry.id]);
  expect(ids).toEqual(drawn.map(c => c.id));
  expect(ids).toHaveLength(49);
  const claims = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/")).flatMap(([id, b]) => {
    if (b.kind !== "widget") return [id];
    expect(inspectorWidgets().some(def => def.id === b.widget), id).toBe(true);
    expect(new Set(b.covers).size, id).toBe(b.covers.length);
    return [id, ...b.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(id => id.startsWith(entry.id + "/")).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, binding] of Object.entries(std(entry.id))) {
    if (id === control("Raw part data") && pending.includes(id)) {
      expect(spec.pendingReasons?.[id]).toContain("props.fields");
    } else {
      expect(spec.bindings[id], id).toEqual(binding);
    }
  }

  for (const c of drawn) {
    const binding = spec.bindings[c.id];
    if (binding?.kind !== "scalar" || !c.options) continue;
    const options = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(options).size, c.id).toBe(options.length);
    const offered = new Set(options);
    if (binding.absentOption !== undefined) offered.add(binding.absentOption);
    expect([...offered].sort(), c.id).toEqual(c.options.map(item => item.label).sort());
  }
});

it("matches the Name contract and each active K binding to the real key registry", () => {
  const paths = {
    "K5a-10": "props.dyn.answer_motion.wrong", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-21": "props.dyn.answer_motion.valid", "K5b-04": "props.dyn.messages.if_not_answered",
    "K5b-05": "props.dyn.input_look.text_box", "K5b-24": "props.dyn.input_look.name_full",
    "K5b-25": "props.dyn.input_look.name_layout", "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [id, path] of Object.entries(paths)) expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  for (const c of drawn) {
    const b = spec.bindings[c.id];
    if (b?.kind === "scalar" && !b.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === b.key), c.id).toMatchObject({ record: b.owner, path: b.path });
    }
  }
});

it("routes conditions to their own rule editor and offer mappings to the section record", () => {
  for (const [label, use, path] of [
    ["Must be answered only when", "required-when", "props.requiredWhen"], ["Show when", "show-when", "conditional"],
  ] as const) {
    const id = control(label);
    expect(spec.bindings[id]).toMatchObject({ kind: "widget", widget: "rules", covers: [id], config: { use }, owns: [path] });
  }
  const id = control("Where the answer goes");
  expect(spec.bindings[id]).toMatchObject({
    kind: "widget", widget: "offer-map", owner: "section", covers: [id], owns: ["answer_maps"], config: { use: "offer-map" },
  });
});

it("loads every copied Name fields part byte-for-byte and validates a single edited path in its original section", () => {
  const copies = copiedNames();
  expect(copies.length).toBeGreaterThan(0);
  for (const { id, content, node } of copies) {
    expect(entryForNode(node), String(id)).toBe(entry.id);
    const before = JSON.stringify(node);
    const state = load(node, { live: true });
    const pristine = collect(state, spec.bindings, unexpected, unexpected);
    expect(pristine).toMatchObject({ changed: false, paths: [] });
    expect(JSON.stringify(pristine.record)).toBe(before);
    const field = control("Placeholder", "First name");
    touch(state, field);
    const saved = collect(state, spec.bindings, read => read === field ? "Given name for this form" : unexpected(read), unexpected);
    expect(saved).toEqual({
      changed: true, paths: ["props.firstPlaceholder"],
      record: { ...node, props: { ...node.props, firstPlaceholder: "Given name for this form" } },
    });
    expect(JSON.stringify(node)).toBe(before);
    Object.assign(node, saved.record);
    expect(validateSectionContent(content).errors).toEqual([]);
  }
});

it("clears authored copy without replacing the other name or its stored answer keys", () => {
  const { node, content } = copiedNames().find(({ node }) => node.props?.fields)!;
  for (const [group, prefix] of [["First name", "first"], ["Last name", "last"]] as const) {
    for (const [label, suffix] of [["Label", "Label"], ["Placeholder", "Placeholder"], ["Help line", "Helper"]] as const) {
      const prop = prefix + suffix;
      const props = { ...node.props, [prop]: "Saved text" };
      const opened = { ...node, props };
      const state = load(opened, { live: true });
      touch(state, control(label, group));
      const saved = collect(state, spec.bindings, () => "", unexpected);
      const kept = { ...props };
      delete kept[prop];
      expect(saved).toEqual({ changed: true, paths: ["props." + prop], record: { ...node, props: kept } });
      Object.assign(node, saved.record);
      expect(validateSectionContent(content).errors).toEqual([]);
    }
  }
});

it("saves the node overrides, both messages and the two boolean fields in their respective records", () => {
  const { node, content } = copiedNames().find(({ node }) => node.props?.fields)!;
  const edits = new Map<string, string | boolean>([
    [control("Box height"), "Large"], [control("Corners"), "Pill"], [control("Border"), "Brand"],
    [control("Alignment"), "Right"], [control("Must be answered"), false],
    [control("Personal data: store it scrambled (hashed)"), true],
    [control("If a name is missing, say"), "Check the names."],
    [control("If it is not answered, say"), "Enter both names."],
  ]);
  const state = load(node, { live: false });
  for (const id of edits.keys()) touch(state, id);
  const saved = collect(state, spec.bindings, id => edits.get(id) ?? unexpected(id), unexpected);
  expect(saved.record).toEqual({
    ...node, required: false, layout: { align: "end" },
    design_overrides: { size: { height: "large" }, corners: "pill", border_color: "brand" },
    props: { ...node.props, pii: true, error_text: "Check the names.", dyn: { messages: { if_not_answered: "Enter both names." } } },
  });
  Object.assign(node, saved.record);
  expect(validateSectionContent(content).errors).toEqual([]);
});

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  seedNewPart(type: string): Record<string, unknown>;
}
function openInspector(node: LeadgenComponentNode, live = false) {
  ensureDynamicRegistered();
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { continue_mode: "button", content: { components: [node] } };
  const context = {
    document, state, selectedNode: () => node, setContinueMode: (mode: string) => { state.continue_mode = mode; },
    window: { addEventListener() {}, confirm: () => true, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } },
  };
  const afterAnswer = dynInspectorGroups().find(group => group.key === "after_answer")!;
  const client: Inspector = runInNewContext(`(function () { ${afterAnswer.script} }());\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`, context);
  Object.assign(client, { studio: { selected: () => node, state: () => state, on() {} } });
  client.select(node);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, context);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return { client, field: (label: string, group?: string) => panel.querySelector(`[data-insp-control="${control(label, group)}"]`)! };
}

it("protects a live Name part's two saved answer keys from an incomplete raw edit", () => {
  const { node } = copiedNames().find(({ node }) => node.props?.fields)!;
  const before = structuredClone(node);
  const { client, field } = openInspector(node, true);
  const raw = field("Raw part data");
  const edit = raw.querySelector("[data-raw-edit]");
  if (edit && !edit.hasAttribute("disabled") && !edit.disabled) {
    edit.click();
    const incomplete = structuredClone(node);
    delete incomplete.props!.fields;
    raw.querySelector("[data-raw-editor]")!.value = JSON.stringify(incomplete);
    raw.querySelector("[data-raw-apply]")!.click();
  } else if (raw.hasAttribute("data-insp-pending")) {
    const actions = raw.querySelectorAll("[data-insp-action]");
    expect(actions.map(button => button.textContent)).toEqual(["View", "Edit raw data…"]);
    expect(actions.every(button => button.hasAttribute("disabled"))).toBe(true);
  }
  expect(client.collect(node)).toEqual({ changed: false, record: before });
});

it("edits the last-name helper through its own inspector row and renders it beside the last-name input", () => {
  const { node, content } = copiedNames().find(({ node }) => node.props?.fields)!;
  const { client, field } = openInspector(node);
  const helper = "Include both family names.";
  const input = field("Help line", "Last name").querySelector("input")!;
  input.value = helper;
  input.fire("input");

  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, lastHelper: helper } } });
  Object.assign(node, saved.record);
  expect(validateSectionContent(content).errors).toEqual([]);
  const page = miniDocument(renderNameFieldsGroup(saved.record, defaultFunnelDesign));
  expect(page.querySelector('[data-name-field="last"]')!.closest("label")!.textContent).toContain(helper);
  expect(page.querySelector('[data-name-field="first"]')!.closest("label")!.textContent).not.toContain(helper);
});

it("draws the alignment default without storing it, validates Centre, and preserves an old custom colour", () => {
  const { node, content } = copiedNames().find(({ node }) => !node.props)!;
  node.design_overrides = { iconColor: "#123456" };
  const before = structuredClone(node);
  const { client, field } = openInspector(node);
  expect(client.collect(node)).toEqual({ record: before, changed: false });
  expect(client.seedNewPart(node.type)).toMatchObject({ firstLabel: "First name", lastLabel: "Last name" });
  const colour = field("Icon colour");
  const kept = colour.querySelector('[data-insp-custom-kept]')!;
  expect(kept.textContent).toBe("Custom (kept)");
  expect(kept.disabled).toBe(true);
  expect(colour.querySelectorAll("option").filter(o => !o.disabled).map(o => o.value).sort())
    .toEqual([...LEADGEN_THEME_ROLES, "Theme: Muted text"].sort());
  const align = field("Text in the box");
  expect(align.querySelector('[aria-pressed="true"]')?.textContent).toBe("Left");
  align.querySelector('[data-insp-option="Centre"]')!.click();
  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...before, props: { dyn: { input_look: { text_box: "centre" } } } } });
  expect(inputLook.project({ text_box: "centre" }, { ...saved.record })).toEqual({ text_box: "centre" });
  align.querySelector('[data-insp-option="Left"]')!.click();
  expect(client.collect(node)).toEqual({ record: before, changed: false });
  Object.assign(node, saved.record);
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("can select Go to a screen on a copied part that has no after-answer setting", () => {
  const { node, content } = copiedNames().find(({ node }) => node.props?.fields)!;
  const { client, field } = openInspector(node);
  const mode = field("After the answer").querySelector('[data-l2="after-then"]')!;
  mode.value = "go_to";
  mode.fire("change");
  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { after_answer: { then: "go_to" } } } } });
  Object.assign(node, saved.record);
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("saves the typed-answer mode through the registered editor and drops its old destination on Wait for Continue", () => {
  const { node, content } = copiedNames().find(({ node }) => node.props?.fields)!;
  node.props = { ...node.props, dyn: { after_answer: { then: "go_to", go_to: { "*": "next-screen" }, icon: "tick" } } };
  const original = structuredClone(node);
  const { client, field } = openInspector(node);
  const mode = field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.querySelectorAll("option").filter(o => !o.disabled).map(o => o.textContent)).toEqual(["Wait for Continue", "Go to a screen"]);
  expect(mode.value).toBe("go_to");
  expect(client.collect(node)).toEqual({ changed: false, record: original });
  mode.value = "";
  mode.fire("change");
  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...original, props: { ...original.props, dyn: { after_answer: { icon: "tick" } } } } });
  Object.assign(node, saved.record);
  expect(validateSectionContent(content).errors).toEqual([]);
});
