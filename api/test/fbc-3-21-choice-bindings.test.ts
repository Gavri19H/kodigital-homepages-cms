import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { studioSectionBootstrap } from "../src/admin/leadgen/inspector/studio-records";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { validateToast } from "../src/public/leadgen/dynamic/l5/looks";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-choice")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}
const drawn = leaves(entry.controls);
function control(label: string, tab?: string) {
  const matches = drawn.filter(item => item.label === label && (tab === undefined || item.tab === tab));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const cases = [
  { id: 5, type: "ButtonAnswerGroup" },
  { id: 6, type: "IconCardAnswerGrid" },
] as const;
function copiedChoice({ id, type }: typeof cases[number]) {
  const row = rows.find(item => item.id === id)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = content.components.findIndex(part => part.type === type);
  expect(index).toBeGreaterThanOrEqual(0);
  return { row, content, index, node: content.components[index]! };
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  changes(): { path: string }[];
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  seedNewPart(type: string): Record<string, unknown>;
  records(owner: string, provider: { read(): unknown }): void;
  collectOwners(): { owner: string; record: { dyn: { toast: unknown } }; changed: boolean; paths: string[] }[];
}
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const groups = dynInspectorGroups().filter(group => ["after_answer", "choice_look", "choice_units"].includes(group.key));
  const groupScripts = groups.map(group => `(function () { ${group.script} }());`).join("\n");
  script = new Script(`${groupScripts}\n${engine.inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
});
function open(node: LeadgenComponentNode, sectionPublicId: string) {
  const html = engine.renderInspectorV2({ sectionPublicId, quoteId: null, live: true }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { public_id: sectionPublicId, content: { components: [node] }, continue_mode: "button" };
  const context = {
    document, selectedNode: () => node, state, setContinueMode: (mode: string) => { state.continue_mode = mode; },
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
  };
  const inspector: Inspector = script.runInNewContext(context);
  Object.assign(inspector, { studio: { selected: () => node, state: () => state, on() {} } });
  inspector.select(node);
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext(context);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return { inspector, field: (label: string, tab?: string) => panel.querySelector(`[data-insp-control="${control(label, tab)}"]`)! };
}

function unexpected(id: string): never {
  throw new Error(`Unexpected read of ${id}`);
}

it("accounts for every catalogue control once, preserves the shared bindings, and maps each offered label", () => {
  const ids = engine.allControlsOf([entry.id]);
  expect(ids).toHaveLength(89); // CR-S8-12 (CONTRACT §8 F8); +1 CRB-006: the answer type is one Content setting (S0, REQUESTS.csv line 2190); +1 B5: the approved setting content/question-label (S0, REQUESTS.csv lines 2794 and 4075)
  expect(ids).toContain("part-choice/style/minimum-answer-height");
  expect(ids).toContain("part-choice/style/corner-radius");
  expect(ids).toContain("part-choice/style/card-shadow");
  expect(ids).toContain("part-choice/style/circle-size");
  expect(ids).toEqual(drawn.map(item => item.id));
  const prefix = entry.id + "/";
  const claims = Object.entries(spec.bindings).filter(([id]) => id.startsWith(prefix)).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => id.startsWith(prefix));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(id => id.startsWith(prefix)).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(engine.std(entry.id))) expect(spec.bindings[id], id).toEqual(shared);
  for (const item of drawn) {
    const binding = spec.bindings[item.id];
    if (binding?.kind !== "scalar" || !item.options?.length) continue;
    const labels = binding.valueMap?.map(pair => pair.option) ?? [];
    labels.push(...(binding.unavailable ?? []));
    expect(new Set(labels).size, item.id).toBe(labels.length);
    const mapped = new Set(labels);
    if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
    expect([...mapped].sort(), item.id).toEqual(item.options.map(option => option.label).sort());
  }
});

it("matches the Choice contract keys to their records and paths in the real registry", () => {
  const paths = {
    "K5a-01": "props.dyn.answer_order.order", "K5a-02": "props.dyn.answer_order.keep_special_last",
    "K5a-03": "props.dyn.units.switch_place", "K5a-04": "props.dyn.units.switch_look",
    "K5a-05": "props.dyn.limit.reveal", "K5a-06": "props.dyn.limit.gap_s",
    "K5a-08": "props.dyn.answer_motion.picked", "K5a-09": "props.dyn.answer_motion.ticked",
    "K5a-10": "props.dyn.answer_motion.wrong", "K5a-11": "props.dyn.after_answer.go_to",
    "K5a-12": "props.dyn.after_answer.then", "K5a-13": "props.dyn.choice_look.look",
    "K5b-04": "props.dyn.messages.if_not_answered", "K6a-01": "props.dyn.spacing.space_above_below",
    "KR7-PART-01": "props.dyn.choice_look.card_width",
    "KR7-PART-02": "props.dyn.choice_look.card_height",
    "KR7-PART-03": "props.dyn.choice_look.card_colour",
  };
  for (const [label, key] of [
    ["Exact card width", "KR7-PART-01"], ["Exact card height", "KR7-PART-02"], ["Card colour", "KR7-PART-03"],
  ] as const) {
    const controlId = control(label);
    expect(spec.bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [id, path] of Object.entries(paths)) expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  for (const item of drawn) {
    const binding = spec.bindings[item.id];
    if (binding?.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), item.id).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
});

it("routes answers, Other, vehicle, values and rules to their part editors", () => {
  const uses = [
    ["Answers", "answers-table", "choices"],
    ['"Other" label', "answers-table", "props.other"],
    ['"Other" list (1–50 answers)', "answers-table", "props.other"],
    ["Answers come from", "vehicle", "props.choice_source"],
    ["Values from answers", "values", "props.dyn.vars"],
    ["Must be answered only when", "rules", "props.requiredWhen"],
  ] as const;
  for (const [label, widget, path] of uses) {
    const id = control(label);
    const matches = Object.entries(spec.bindings).filter(([host, binding]) =>
      binding.kind === "widget" && (host === id || binding.covers.includes(id)));
    expect(matches, label).toHaveLength(1);
    const binding = matches[0]![1];
    expect(binding).toMatchObject({ kind: "widget", widget, owns: expect.arrayContaining([path]) });
    if (binding.kind === "widget") expect(binding.owner ?? "part", label).toBe("part");
  }
});

function openStudio({ row, content, node }: ReturnType<typeof copiedChoice>) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Choice", status: "draft", activity: "", vertical: "",
    headline_text: "Choose", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const renderPanels = engine.renderInspectorV2;
  const panels = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => renderPanels(ctx, { entries: [entry.id] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { sectionPublicId: row.public_id, live: false, quoteId: null });
  } finally { panels.mockRestore(); }
  const data = JSON.stringify({ ...view, ...studioSectionBootstrap({ public_id: row.public_id }) }).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const beforePaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(beforePaint).toBeGreaterThan(0);
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({}));
  const island = new Script(SECTION_STUDIO_SCRIPT.slice(0, beforePaint) + `
    return { select: selectComponent, collect: collectSection, mountParts: function () { mountStudioModule('add-part'); } }; }());`).runInNewContext({
    document, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    fetch, window: { location: { search: "?inspector=2", href: "https://studio.test/" }, addEventListener() {} },
  }) as { select(id: string): void; collect(): { content_json: string }; mountParts(): void };
  // Classic section slots can request their columns during bootstrap (dynamic/studio-slots.ts:238).
  const requestsBeforeSelection = fetch.mock.calls.length;
  island.select(node.question_id);
  return {
    collect: () => island.collect().content_json,
    field: (label: string) => document.querySelector(`[data-insp-control="${control(label)}"]`)!,
    requestsSinceSelection: () => fetch.mock.calls.slice(requestsBeforeSelection).map(([url]) => url),
    addChoice() {
      island.mountParts();
      document.querySelector(`button[data-part-id="${entry.id}"]`)!.click();
    },
  };
}

// contract ENGINE §5.6, L3-21 (conductor round 19)
it.each(cases)("selects a copied $type without adding a section request for offer maps", example => {
  const copy = copiedChoice(example);
  const studio = openStudio(copy);
  const label = "Where the answer goes";
  expect(spec.bindings[control(label)]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"] });
  expect(studio.field(label).querySelector("[data-studio-inspector-mapping]")).toBeTruthy();
  expect(studio.collect()).toBe(copy.row.content_json);
  expect(studio.requestsSinceSelection()).not.toContain(`/api/admin/leadgen/sections/${copy.row.public_id}`);
});

it("edits Other's label from its own catalogue row and keeps the answers in both lists", () => {
  const copy = copiedChoice(cases[0]);
  const { content, index, node } = copy;
  const other = { enabled: true, label: "More", choices: [{ label: "Cooking", value: "cooking", analytics_id: "cooking" }] };
  node.props = { ...node.props, other };
  const studio = openStudio(copy);
  const label = studio.field('"Other" label').querySelector("input[data-insp-input]")!;
  expect(label.value).toBe("More");
  expect(studio.collect()).toBe(JSON.stringify(content));
  label.value = "Other activities";
  label.fire("input");
  const result: LeadgenSectionContent = JSON.parse(studio.collect());
  content.components[index] = { ...node, props: { ...node.props, other: { ...other, label: "Other activities" } } };
  expect(result).toEqual(content);
  expect(validateSectionContent(result).errors).toEqual([]);
});

it("seeds a valid first Other answer when the operator enables it for the first time", () => {
  const copy = copiedChoice(cases[0]);
  const { row, content, index, node } = copy;
  const studio = openStudio(copy);
  const toggle = studio.field('Add an "Other" answer that opens a longer list');
  const drawnToggle = toggle.querySelector("input[data-insp-input]")!;
  const list = studio.field('"Other" list (1–50 answers)');
  expect(studio.collect()).toBe(row.content_json);
  if (toggle.hasAttribute("data-insp-pending")) expect(drawnToggle.hasAttribute("disabled")).toBe(true);
  const input = toggle.hasAttribute("data-insp-pending") ? list.querySelector("[data-other-enabled]")! : drawnToggle;
  expect(input.checked).toBe(false);
  input.checked = true;
  input.fire("change");
  const saved: LeadgenSectionContent = JSON.parse(studio.collect());
  const choices = [{ label: "Other option", value: "other_option", analytics_id: "other_option" }];
  content.components[index] = { ...node, props: { ...node.props, other: { enabled: true, choices } } };
  expect(saved).toEqual(content);
  expect(validateSectionContent(saved).errors).toEqual([]);
});

it.each(cases)("opens copied $type byte-for-byte and saves only the helper the operator typed", example => {
  const { row, content, index, node } = copiedChoice(example);
  expect(engine.entryForNode(node)).toBe(entry.id);
  expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected)).toEqual({ changed: false, record: node, paths: [] });
  const { inspector, field } = open(node, row.public_id);
  const opened = inspector.collect(node);
  expect(opened.changed).toBe(false);
  content.components[index] = opened.record;
  expect(JSON.stringify(content)).toBe(row.content_json);
  expect(inspector.changes()).toEqual([]);

  const input = field("Help line under the answers").querySelector("input[data-insp-input]")!;
  input.value = "Pick the answer that describes you.";
  input.fire("input");
  const saved = inspector.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, helper: input.value } } });
  expect(inspector.changes().map(change => change.path)).toEqual(["props.helper"]);
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(renderComponent(saved.record, defaultFunnelDesign)).toContain(input.value);
  expect(open(saved.record, row.public_id).field("Help line under the answers").querySelector("input")!.value).toBe(input.value);
});

it("seeds new order as listed and saves only the order field when an existing Choice is shuffled", () => {
  const { row, content, index, node } = copiedChoice(cases[0]);
  expect(node.props?.dyn).toBeUndefined();
  const originalChoices = JSON.stringify(node.choices);
  const { inspector, field } = open(node, row.public_id);
  expect(inspector.seedNewPart(node.type)).toMatchObject({ dyn: { answer_order: { order: "as_listed" } } });
  expect(inspector.changes()).toEqual([]);
  const opened = inspector.collect(node);
  expect(opened.changed).toBe(false);
  content.components[index] = opened.record;
  expect(JSON.stringify(content)).toBe(row.content_json);

  const options = field("Answer order").querySelectorAll("[data-insp-option]");
  options.find(option => option.getAttribute("data-insp-option") === "Shuffled for each visitor")!.click();
  const saved = inspector.collect(node);
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.answer_order.order"]);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { answer_order: { order: "shuffled" } } } } });
  expect(JSON.stringify(saved.record.choices)).toBe(originalChoices);
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("keeps special answers last by default on a stored shuffled Choice and only changes that rule on request", () => {
  const { row, content, index, node } = copiedChoice(cases[0]);
  node.props = { ...node.props, dyn: { answer_order: { order: "shuffled" } } };
  const { inspector, field } = open(node, row.public_id);
  const order = field("Answer order");
  const options = order.querySelectorAll("[data-insp-option]");
  expect(options.find(option => option.getAttribute("data-insp-option") === "Shuffled for each visitor")?.getAttribute("aria-pressed")).toBe("true");
  const keep = field('Keep "Only this answer" answers and "Other" last when shuffled');
  const toggle = keep.querySelector("input[data-insp-input]")!;
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  if (keep.hasAttribute("data-insp-pending")) {
    expect(toggle.hasAttribute("disabled")).toBe(true);
    options.find(option => option.getAttribute("data-insp-option") === "As listed")!.click();
    const saved = inspector.collect(node);
    expect(saved.record).toEqual({ ...node, props: { ...node.props, dyn: { answer_order: { order: "as_listed" } } } });
    expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.answer_order.order"]);
    content.components[index] = saved.record;
  } else {
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.fire("change");
    const saved = inspector.collect(node);
    expect(saved.record).toEqual({ ...node, props: { ...node.props, dyn: { answer_order: { order: "shuffled", keep_special_last: false } } } });
    content.components[index] = saved.record;
  }
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("preserves saved unit labels, dormant custom names and an implicit country list through another edit", () => {
  const { row, content, index, node } = copiedChoice(cases[0]);
  const first = String(node.choices![0]!.value);
  const units = { pair: "kg_lbs", start: "country", custom: { a: "old a", b: "old b" }, labels: { [first]: "A", retired: "Retained" } };
  node.props = { ...node.props, dyn: { choice_units: units } };
  expect(validateSectionContent(content).errors).toEqual([]);
  const { inspector, field } = open(node, row.public_id);
  const editor = field("Units");
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  if (editor.hasAttribute("data-insp-pending")) {
    for (const label of ["Units", "Custom pair: first unit (saved), second unit", "Follow the unit picked on",
      "Start in", "Countries that start in the second unit"]) {
      expect(field(label).hasAttribute("data-insp-pending"), label).toBe(true);
      expect(spec.pendingReasons?.[control(label)]).toContain("NEEDS: Units widget must keep untouched unit settings");
    }
    expect(editor.querySelectorAll("[data-insp-option]").every(option => option.hasAttribute("disabled"))).toBe(true);
    const helper = field("Help line under the answers").querySelector("input")!;
    helper.value = "Choose a weight.";
    helper.fire("input");
    const saved = inspector.collect(node);
    expect(saved.record).toEqual({ ...node, props: { ...node.props, helper: helper.value } });
    content.components[index] = saved.record;
  } else {
    const label = editor.querySelector(`[data-l2="units-answer"][data-value="${first}"]`)!;
    expect(label.value).toBe("A");
    label.value = "New label";
    label.fire("input");
    const saved = inspector.collect(node);
    expect(saved.record).toEqual({ ...node, props: { ...node.props, dyn: { choice_units: { ...units, labels: { ...units.labels, [first]: "New label" } } } } });
    content.components[index] = saved.record;
  }
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("saves the authored validation message and spacing override at their registered paths", () => {
  const { content, index, node } = copiedChoice(cases[0]);
  const edits = [
    { label: "If it is not answered, say", key: "K5b-04", input: "Pick one answer.", dyn: { messages: { if_not_answered: "Pick one answer." } } },
    { label: "Space above and below (overrides the section gap)", key: "K6a-01", input: "Extra small", dyn: { spacing: { space_above_below: "xs" } } },
  ];
  for (const edit of edits) {
    const id = control(edit.label);
    const path = ALL_KEYS.find(key => key.id === edit.key)!.path;
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", owner: "part", key: edit.key, path });
    const state = load(node, { live: true });
    touch(state, id);
    const saved = collect(state, spec.bindings, () => edit.input, unexpected);
    expect(saved).toEqual({ changed: true, paths: [path], record: { ...node, props: { ...node.props, dyn: edit.dyn } } });
    content.components[index] = saved.record as LeadgenComponentNode;
    expect(validateSectionContent(content).errors).toEqual([]);
  }
});

it("adds a new Choice with the catalogue's circle look and leaves the existing Choice alone", () => {
  const copy = copiedChoice(cases[0]);
  const { row, node } = copy;
  const studio = openStudio(copy);
  expect(studio.collect()).toBe(row.content_json);
  studio.addChoice();
  const saved: LeadgenSectionContent = JSON.parse(studio.collect());
  const added = saved.components.find(part => part.type === node.type && part.question_id !== node.question_id)!;
  expect(added.props).toMatchObject({ dyn: { choice_look: { look: "list_circles" } } });
  expect(renderComponent(added, defaultFunnelDesign)).toContain('data-l2-look="list_circles"');
  expect(saved.components.find(part => part.question_id === node.question_id)).toEqual(node);
  expect(validateSectionContent(saved).errors).toEqual([]);
});

it("offers the fourteen theme roles and keeps a saved icon hex until a role is picked", () => {
  const { row, content, index, node } = copiedChoice(cases[1]);
  node.design_overrides = { iconColor: "#654321", gridGap: "12px" };
  const original = JSON.stringify(node);
  const { inspector, field } = open(node, row.public_id);
  const colour = field("Icon colour").querySelector("select")!;
  expect(colour.querySelectorAll("option[data-insp-colour]").filter(option => !option.hasAttribute("data-insp-absent"))
    .map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES]);
  expect(colour.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(inspector.collect(node).record)).toBe(original);
  colour.value = "accent";
  colour.fire("change");
  const saved = inspector.collect(node);
  expect(saved.record).toEqual({ ...node, design_overrides: { ...node.design_overrides, iconColor: "accent" } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("preserves sibling layout settings when choosing a phone column count or returning to the inherited count", () => {
  const { row, content, index, node } = copiedChoice(cases[1]);
  const savedLook = { look: "list_circles", label: "hidden" };
  node.props = { ...node.props, dyn: { choice_look: savedLook } };
  const { inspector, field } = open(node, row.public_id);
  // C-12: catalogue On phones chips (replaces the pre-catalogue [data-l2="look-phone-cols"] drop-down).
  field("On phones").querySelector('[data-insp-option="2 per row"]')!.click();
  const edited = inspector.collect(node);
  expect(edited.record.props?.dyn).toEqual({ choice_look: { ...savedLook, phone_cols: 2 } });
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.choice_look"]);
  content.components[index] = edited.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(renderComponent(edited.record, defaultFunnelDesign)).toContain('data-l2-look="list_circles"');
  const again = open(edited.record, row.public_id);
  // C-12: catalogue On phones chips.
  again.field("On phones").querySelector('[data-insp-option="Same as above"]')!.click();
  expect(again.inspector.collect(edited.record)).toEqual({ changed: true, record: node });
  expect(again.inspector.changes().map(change => change.path)).toEqual(["props.dyn.choice_look"]);
});

it("switches a copied Choice from per-answer routing to a timed move and saves the complete action group", () => {
  const { row, content, index, node } = copiedChoice(cases[0]);
  const first = String(node.choices![0]!.value);
  node.props = { ...node.props, dyn: { after_answer: { then: "go_to", go_to: { [first]: "inside" }, icon: "tick" } } };
  const { inspector, field } = open(node, row.public_id);
  const mode = field("After an answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  expect(mode.querySelector('option[value="go_to"]')?.textContent).toBe("Go to a screen");
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  mode.value = "move_after";
  mode.fire("change");
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual({ ...node, props: { ...node.props, dyn: { after_answer: { then: "move_after", delay_ms: 700, icon: "tick" } } } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("adds Go to a screen to a Choice without an action and reopens that mode on the saved part", () => {
  const { row, content, index, node } = copiedChoice(cases[0]);
  const { inspector, field } = open(node, row.public_id);
  const mode = field("After an answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("");
  expect(mode.querySelector('option[value="go_to"]')?.textContent).toBe("Go to a screen");
  mode.value = "go_to";
  mode.fire("change");
  const saved = inspector.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { after_answer: { then: "go_to" } } } } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  const reopened = open(saved.record, row.public_id);
  expect(reopened.field("After an answer").querySelector('[data-l2="after-then"]')!.value).toBe("go_to");
  expect(reopened.inspector.changes()).toEqual([]);
});

it("edits the theme's answer message without writing the theme value into its question", () => {
  const { row, node } = copiedChoice(cases[0]);
  const { inspector, field } = open(node, row.public_id);
  const theme = { id: "local-theme", dyn: { toast: { place: "bottom" } } };
  inspector.records("theme", { read: () => theme });
  expect(inspector.collectOwners()).toEqual([]);
  field("Message look").querySelector('[data-insp-option="Outline"]')!.click();
  expect(inspector.collect(node)).toEqual({ changed: false, record: node });
  const owners = inspector.collectOwners();
  expect(owners).toEqual([{
    owner: "theme", changed: true, paths: ["dyn.toast.style"],
    record: { ...theme, dyn: { toast: { place: "bottom", style: "outline" } } },
  }]);
  expect(validateToast(owners[0]!.record.dyn.toast)).toEqual([]);
  expect(theme.dyn.toast).toEqual({ place: "bottom" });
});

it.each(cases)("validates complete reveal, media and routing groups and rejects incomplete settings on $type", example => {
  const { content, index, node } = copiedChoice(example);
  const dynRecord = (group: string, value: Record<string, unknown>) => ({
    ...node, props: { ...node.props, dyn: { [group]: value } },
  });
  const answer = String(node.choices![0]!.value);
  const groups = [
    { key: "limit", complete: { reveal: "one_by_one", gap_s: 0.1 }, partial: [{ gap_s: 0.1 }] },
    { key: "answer_media", complete: {
      place: "left", size: "m", bleed: true, items: { [answer]: { kind: "emoji", emoji: "🌻" } },
    }, partial: [{ place: "left" }, { size: "m" }, { bleed: true }] },
    { key: "after_answer", complete: { then: "go_to", go_to: { [answer]: "next-screen" } },
      partial: [{ then: "move_after" }, { delay_ms: 700 }, { popup: "popup-screen" }, { go_to: { [answer]: "next-screen" } }] },
  ];
  for (const { key, complete, partial } of groups) {
    content.components[index] = dynRecord(key, complete);
    expect(validateSectionContent(content).errors, key).toEqual([]);
    for (const value of partial) {
      content.components[index] = dynRecord(key, value);
      expect(validateSectionContent(content).ok, `${key}: ${JSON.stringify(value)}`).toBe(false);
    }
  }
});

it("protects a live answer key and saves a field rename on a draft", () => {
  const { content, index, node } = copiedChoice(cases[1]);
  const id = control("Save the answer as");
  expect(spec.bindings[id]).toMatchObject({ kind: "scalar", path: "internal_field", lock: { fields: ["internal_field"], when: "live" } });
  const live = load(node, { live: true });
  touch(live, id);
  expect(collect(live, spec.bindings, unexpected, unexpected)).toEqual({ changed: false, record: node, paths: [] });
  const draft = load(node, { live: false });
  touch(draft, id);
  const saved = collect(draft, spec.bindings, () => "new_choice_field", unexpected);
  expect(saved).toEqual({ changed: true, record: { ...node, internal_field: "new_choice_field" }, paths: ["internal_field"] });
  content.components[index] = saved.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it.todo("answers-table rows locked on live sections — L3-42");
