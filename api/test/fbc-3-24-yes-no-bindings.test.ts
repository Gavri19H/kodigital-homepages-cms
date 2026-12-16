import { styleMembers } from "../src/admin/leadgen/inspector/spec/exact-style";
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
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { validateToast } from "../src/public/leadgen/dynamic/l5/looks";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-yes-no")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const drawn = leaves(entry.controls);
function id(label: string, group?: string) {
  const matches = drawn.filter(control => !control.inline && control.label === label &&
    (group === undefined || control.groupPath.join("/") === group));
  expect(matches, [group, label].filter(Boolean).join("/")).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const copies = rows.flatMap(row => {
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  return content.components.flatMap((node, index) => node.type === "TwoButtonYesNo" && entryForNode(node) === entry.id
    ? [{ section: row.id, publicId: row.public_id, content, index, node }] : []);
});
if (!copies.length) throw new Error("The section copy must contain a Yes / No question.");
const example = copies[0]!;

function sectionWith(copy: typeof example, edited: LeadgenComponentNode) {
  return { ...copy.content, components: copy.content.components.map((node, index) => index === copy.index ? edited : node) };
}
function unexpected(name: string): never {
  throw new Error(`Unexpected binder callback for ${name}`);
}
function pick(node: LeadgenComponentNode, control: string, value: unknown, live = false) {
  const state = load(node, { live });
  touch(state, control);
  return collect(state, spec.bindings, key => key === control ? value : unexpected(key), unexpected);
}

it("claims all 58 catalogue controls once, including shared widget covers and a dependency for each pending row", () => {
  const ids = allControlsOf([entry.id]);
  expect(ids).toHaveLength(58);
  expect(ids).toEqual(drawn.map(control => control.id));
  const claims: string[] = [];
  for (const [host, binding] of Object.entries(spec.bindings)) {
    if (!host.startsWith(entry.id + "/")) continue;
    claims.push(host);
    if (binding.kind === "widget") {
      expect(inspectorWidgets().some(def => def.id === binding.widget), host).toBe(true);
      expect(new Set(binding.covers).size, host).toBe(binding.covers.length);
      claims.push(...binding.covers.filter(covered => covered !== host));
    }
  }
  const pending = spec.pending.filter(key => key.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([key]) => key.startsWith(entry.id + "/"));
  expect(reasons.map(([key]) => key).sort()).toEqual([...pending].sort());
  for (const [key, reason] of reasons) expect(reason, key).toMatch(/^NEEDS: \S/);
  for (const [key, binding] of Object.entries(std(entry.id))) expect(spec.bindings[key], key).toEqual(binding);
  expect(spec.bindings[id("Must be answered only when")]).toMatchObject({
    kind: "widget", widget: "rules", owns: ["props.requiredWhen"], config: { use: "required-when" },
  });
  expect(spec.bindings[id("Values from answers")]).toMatchObject({ kind: "widget", widget: "values", owns: ["props.dyn.vars"] });
  for (const control of drawn) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options) continue;
    const mapped = binding.valueMap?.map(pair => pair.option) ?? [];
    expect(new Set(mapped).size, control.id).toBe(mapped.length);
    const labels = new Set(mapped);
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    expect([...labels].sort(), control.id).toEqual(control.options.map(option => option.label).sort());
  }
});

it("matches the contract keys and every bound K scalar to the registered owner and path", () => {
  const paths = {
    "K5a-08": "props.dyn.answer_motion.picked", "K5a-09": "props.dyn.answer_motion.ticked",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K5a-13": "props.dyn.choice_look.look", "K5a-17": "props.dyn.choice_look.order",
    "K5b-04": "props.dyn.messages.if_not_answered", "K6a-01": "props.dyn.spacing.space_above_below",
    "KR7-PART-01": "props.dyn.choice_look.card_width",
    "KR7-PART-02": "props.dyn.choice_look.card_height",
    "KR7-PART-03": "props.dyn.choice_look.card_colour",
  };
  for (const [label, key] of [
    ["width", "KR7-PART-01"], ["height", "KR7-PART-02"], ["Card colour", "KR7-PART-03"],
  ] as const) {
    const controlId = label === "Card colour" ? id(label) : styleMembers[entry.id + "/style/more-style/height"]![label]!;
    expect(spec.bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [key, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(def => def.id === key), key).toMatchObject({ record: "part", path });
  }
  for (const { id } of drawn) {
    const binding = spec.bindings[id];
    if (binding?.kind === "scalar" && binding.key.startsWith("K")) {
      expect(ALL_KEYS.find(def => def.id === binding.key), id).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
});

it.each(copies)("keeps section $section byte-identical until its Yes label is edited", copy => {
  const original = JSON.stringify(copy.node);
  const untouched = collect(load(copy.node, { live: true }), spec.bindings, unexpected, unexpected);
  expect(untouched).toMatchObject({ changed: false, paths: [] });
  expect(JSON.stringify(untouched.record)).toBe(original);
  const saved = pick(copy.node, id("Yes label"), "Count me in", true);
  expect(saved).toEqual({
    changed: true, paths: ["props.yesLabel"], record: { ...copy.node, props: { ...copy.node.props, yesLabel: "Count me in" } },
  });
  expect(validateSectionContent(sectionWith(copy, saved.record as LeadgenComponentNode)).errors).toEqual([]);
  expect(JSON.stringify(copy.node)).toBe(original);
});

it.each([
  ["No label", "No thanks", "props.noLabel"],
  ["Help line", "Choose one answer", "props.helper"],
  ["Width", "Medium", "design_overrides.size.width"],
  ["Alignment", "Right", "layout.align"],
  ["If it is not answered, say", "Choose Yes or No to continue.", "props.dyn.messages.if_not_answered"],
  ["Vertical spacing", "Small", "props.dyn.spacing.space_above_below"],
])("saves %s at its own validated path on a copied question", (label, value, path) => {
  const saved = pick(example.node, id(label), value);
  expect(saved.paths).toEqual([path]);
  expect(validateSectionContent(sectionWith(example, saved.record as LeadgenComponentNode)).errors).toEqual([]);
});

it("deletes just the corner override on reset and keeps both live identifiers locked", () => {
  const node = { ...example.node, design_overrides: { corners: "pill", size: { width: "m" } } } as const;
  const saved = pick(node, id("Corners", ""), "Funnel default");
  expect(saved).toEqual({ changed: true, paths: ["design_overrides.corners"],
    record: { ...node, design_overrides: { size: { width: "m" } } } });
  expect(validateSectionContent(sectionWith(example, saved.record as LeadgenComponentNode)).errors).toEqual([]);
  for (const label of ["Save the answer as", "Name in reports"]) {
    expect(pick(node, id(label), "new_name", true)).toEqual({ changed: false, paths: [], record: node });
  }
});

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  records(owner: string, provider: { read(): unknown }): void;
  collectOwners(): { owner: string; record: { dyn: { toast: Record<string, unknown>; popups: Record<string, unknown> } }; paths: string[] }[];
}
let client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const editor = dynInspectorGroups().find(group => group.key === "after_answer")!;
  client = new Script(`(function () { ${editor.script} }());\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
});
function open(node: LeadgenComponentNode) {
  const html = renderInspectorV2({ live: true, sectionPublicId: example.publicId, quoteId: null }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { continue_mode: "button" };
  const inspector: Inspector = client.runInNewContext({
    document, state, selectedNode: () => node, setContinueMode: (mode: string) => { state.continue_mode = mode; },
    window: { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
  });
  inspector.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return { inspector, field: (label: string, group?: string) => panel.querySelector(`[data-insp-control="${id(label, group)}"]`)! };
}

it("opens a custom Yes size as inline pixels and changes only that button's size on a pick", () => {
  const props = { ...example.node.props, yesStyle: { size: { custom_px: 56 }, color_hex: "#345678" }, noStyle: { size: "s" } };
  const node = { ...example.node, props };
  const { inspector, field } = open(node);
  const size = field("Size", "Yes button");
  expect(size.querySelector("[data-insp-custom-kept]")).toBeNull();
  expect(size.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(size.querySelector("[data-exact-custom]")?.getAttribute("aria-pressed")).toBe("true");
  expect(size.querySelector('[data-inline-key="height"]')?.value).toBe("56");
  expect(JSON.stringify(inspector.collect(node).record)).toBe(JSON.stringify(node));
  size.querySelector('[data-insp-option="Large"]')!.click();
  const saved = inspector.collect(node);
  expect(inspector.changes().map(change => change.path)).toEqual(["props.yesStyle.size"]);
  expect(saved.record).toEqual({ ...node, props: { ...props, yesStyle: { ...props.yesStyle, size: "l" } } });
  expect(validateSectionContent(sectionWith(example, saved.record)).errors).toEqual([]);
});

it("reopens boolean answer destinations and changes to a timed move with the real After an answer editor", () => {
  const props = { ...example.node.props, dyn: { after_answer: { then: "go_to", go_to: { true: "watch", false: "next" }, icon: "tick" } } };
  const node = { ...example.node, props };
  expect(validateSectionContent(sectionWith(example, node)).errors).toEqual([]);
  const { inspector, field } = open(node);
  const mode = field("After an answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  expect(mode.querySelector('option[value="go_to"]')?.textContent).toBe("Go to a screen");
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  mode.value = "move_after";
  mode.fire("change");
  const saved = inspector.collect(node);
  expect(saved.record).toEqual({ ...node, props: { ...props, dyn: { after_answer: { then: "move_after", delay_ms: 700, icon: "tick" } } } });
  expect(validateSectionContent(sectionWith(example, saved.record)).errors).toEqual([]);
  const incomplete = { ...node, props: { ...props, dyn: { after_answer: { delay_ms: 700 } } } };
  expect(validateSectionContent(sectionWith(example, incomplete)).ok).toBe(false);
});

it("collects all four message appearance controls on the saved theme without changing the question", () => {
  const { node } = example;
  const { inspector, field } = open(node);
  const theme = { id: "saved-theme", dyn: { toast: { appear: "pop" }, popups: { backdrop: 50 } } };
  inspector.records("theme", { read: () => theme });
  expect(inspector.collectOwners()).toEqual([]);
  field("Message look").querySelector('[data-insp-option="Solid"]')!.click();
  field("Corners", "Message after an answer").querySelector('[data-insp-option="Square"]')!.click();
  // mini-dom splits selectors on spaces, so find the multi-word option by its attribute.
  field("Where it shows").querySelectorAll("[data-insp-option]")
    .find(option => option.getAttribute("data-insp-option") === "Top of the screen")!.click();
  const duration = field("Stays for").querySelector("input")!;
  duration.value = "3.5";
  duration.fire("input");
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  const owners = inspector.collectOwners();
  expect(owners).toHaveLength(1);
  const [edit] = owners;
  expect(edit).toMatchObject({ owner: "theme", changed: true, record: { ...theme, dyn: {
    toast: { appear: "pop", style: "solid", corner: "square", place: "top" }, popups: { backdrop: 50, toast_seconds: 3.5 },
  } } });
  expect(edit!.paths.slice().sort()).toEqual(["dyn.popups.toast_seconds", "dyn.toast.corner", "dyn.toast.place", "dyn.toast.style"]);
  expect(validateToast(edit!.record.dyn.toast)).toEqual([]);
  expect(popupsThemeGroup.validate(edit!.record.dyn.popups)).toEqual([]);
});

it.each([
  { label: "Order", key: "K5a-17", group: "choice_look", field: "order", options: { "No first": "no_first", "Yes first": "yes_first" } },
  { label: "When an answer is picked", key: "K5a-08", group: "answer_motion", field: "picked", options: { None: "none", Pop: "pop", Glow: "glow" } },
])("offers $label when the real section validator accepts its choices in isolation", ({ label, key, group, field, options }) => {
  const control = id(label);
  const supported = Object.values(options).every(stored => {
    const node = { ...example.node, props: { ...example.node.props, dyn: { [group]: { [field]: stored } } } };
    return validateSectionContent(sectionWith(example, node)).ok;
  });
  if (supported) {
    expect(spec.bindings[control]).toMatchObject({ kind: "scalar", key, path: `props.dyn.${group}.${field}`, seed: "drawn" });
    for (const [option, stored] of Object.entries(options)) {
      expect(pick(example.node, control, option).record).toHaveProperty(`props.dyn.${group}.${field}`, stored);
    }
  } else {
    expect(spec.pendingReasons?.[control]).toContain(key);
    expect(spec.bindings[control]).toBeUndefined();
  }
});
