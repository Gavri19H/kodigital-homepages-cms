import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { validateToast } from "../src/public/leadgen/dynamic/l5/looks";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-multi-select")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}
const controls = leaves(entry.controls);
function id(label: string, tab?: string): string {
  const matches = controls.filter(control => control.label === label && (!tab || control.tab === tab));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const w0 = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const backup = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] = JSON.parse(readFileSync(existsSync(w0) ? w0 : backup, "utf8"));
const section = rows.find(row => row.id === 40)!;
function copiedPart() {
  const content: LeadgenSectionContent = JSON.parse(section.content_json);
  const index = content.components.findIndex(node => node.type === "MultiChoiceCardGroup");
  expect(index).toBeGreaterThanOrEqual(0);
  return { content, index, node: content.components[index]! };
}

function chip(row: ReturnType<ReturnType<typeof open>["field"]>, label: string) {
  const found = row.querySelectorAll("[data-insp-option]").find(option => option.getAttribute("data-insp-option") === label);
  expect(found, label).toBeTruthy();
  return found!;
}

function unexpected(read: string): never {
  throw new Error(`Unexpected binder access to ${read}`);
}

interface Client {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
  records(owner: string, provider: { read(): unknown }): void;
  collectOwners(): { owner: string; paths: string[]; record: { dyn: { toast: Record<string, unknown> } } }[];
}

let clientScript: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const groups = dynInspectorGroups().filter(group => ["after_answer", "choice_look", "choice_units"].includes(group.key));
  const editors = groups.map(group => `(function () { ${group.script} }());`).join("\n");
  clientScript = new Script(`${editors}\n${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
});

function open(node: LeadgenComponentNode) {
  const html = renderInspectorV2({ sectionPublicId: section.public_id, live: true, quoteId: null }, { entries: [entry.id] });
  const document = miniDocument(`<html><body>${html}</body></html>`);
  const groups: Record<string, unknown> = {};
  const state = { public_id: section.public_id, content: { components: [node] }, continue_mode: "button" };
  const context = {
    document, state, selectedNode: () => node, setContinueMode: (mode: string) => { state.continue_mode = mode; },
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, editor: unknown) => { groups[key] = editor; } } },
  };
  const client: Client = clientScript.runInNewContext(context);
  Object.assign(client, { studio: { selected: () => node, state: () => state, on() {} } });
  client.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return { client, panel, field: (label: string, tab?: string) => panel.querySelector(`[data-insp-control="${id(label, tab)}"]`)! };
}

it("accounts for the 85 catalogue controls exactly once, including shared widget rows and explained dependencies", () => {
  const ids = allControlsOf([entry.id]);
  const prefix = entry.id + "/";
  expect(ids).toEqual(controls.map(control => control.id));
  expect(ids).toHaveLength(85); // CR-S8-12 (CONTRACT §8 F8); +1 B5: the approved setting content/question-label (S0, REQUESTS.csv lines 2794 and 4075)
  expect(ids).toContain("part-multi-select/style/minimum-answer-height");
  expect(ids).toContain("part-multi-select/style/corner-radius");
  expect(ids).toContain("part-multi-select/style/card-shadow");
  expect(ids).toContain("part-multi-select/style/circle-size");
  const claims: string[] = [];
  for (const [host, binding] of Object.entries(spec.bindings).filter(([key]) => key.startsWith(prefix))) {
    claims.push(host);
    if (binding.kind === "widget") {
      expect(inspectorWidgets().some(def => def.id === binding.widget), host).toBe(true);
      expect(new Set(binding.covers).size, host).toBe(binding.covers.length);
      claims.push(...binding.covers.filter(covered => covered !== host));
    }
  }
  const pending = spec.pending.filter(key => key.startsWith(prefix));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(key => key.startsWith(prefix)).sort()).toEqual([...pending].sort());
  for (const key of pending) expect(spec.pendingReasons?.[key], key).toMatch(/^NEEDS: .+/);
  for (const [key, binding] of Object.entries(std(entry.id))) expect(spec.bindings[key], key).toEqual(binding);
  for (const control of controls) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options?.length) continue;
    const mapped = binding.valueMap?.map(item => item.option) ?? [];
    const labels = new Set(mapped);
    expect(labels.size, control.id).toBe(mapped.length);
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    expect([...labels].sort(), control.id).toEqual(control.options.map(item => item.label).sort());
  }
});

it("matches each contract key to its actual owner and stored path", () => {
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
    const controlId = id(label);
    expect(spec.bindings[controlId]).toMatchObject({ kind: "scalar", owner: "part", key, path: paths[key] });
    expect(ALL_KEYS.find(def => def.id === key), controlId).toMatchObject({ owner: "3", backs: expect.arrayContaining([controlId]) });
  }
  for (const [key, path] of Object.entries(paths)) expect(ALL_KEYS.find(item => item.id === key), key).toMatchObject({ record: "part", path });
  for (const control of controls) {
    const b = spec.bindings[control.id];
    if (b?.kind !== "scalar" || b.key.startsWith("existing:")) continue;
    expect(ALL_KEYS.find(key => key.id === b.key), control.id).toMatchObject({ record: b.owner, path: b.path, backs: expect.arrayContaining([control.id]) });
  }
});

it("opens copied section 40 byte-for-byte and saves a single validated edit without changing the answers", () => {
  const { content, index, node } = copiedPart();
  expect(typeMap[node.type]).toBe(entry.id);
  expect(entryForNode(node)).toBe(entry.id);
  expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected)).toEqual({ changed: false, record: node, paths: [] });
  const { client, field, panel } = open(node);
  // Every control once; inspector-engine-render checks their order.
  expect(panel.querySelectorAll("[data-insp-control]").map(row => row.getAttribute("data-insp-control")).sort()).toEqual(controls.map(control => control.id).sort());
  const opened = client.collect(node);
  expect(opened.changed).toBe(false);
  content.components[index] = opened.record;
  expect(JSON.stringify(content)).toBe(section.content_json);
  expect(client.seedNewPart(node.type)).toMatchObject({ dyn: { answer_order: { order: "as_listed" } } });

  chip(field("Answer order"), "Shuffled for each visitor").click();
  expect(client.changes().map(change => change.path)).toEqual(["props.dyn.answer_order.order"]);
  const saved = client.collect(node);
  expect(saved).toEqual({
    changed: true, record: { ...node, props: { ...node.props, dyn: { answer_order: { order: "shuffled" } } } },
  });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([saved.record])[0]?.dyn?.answer_order).toEqual({ order: "shuffled" });
});

it("carries authored bounds and both messages from the inspector into the visitor's multi-answer validation", () => {
  const { node, index, content } = copiedPart();
  const { client, field } = open(node);
  const wrong = "Choose two or three answers.";
  const required = "Pick your answers to continue.";
  const inputs = [
    ["Least picks", "2"], ["Most picks", "3"],
    ["If the answer is wrong (too few picked), say", wrong], ["If it is not answered, say", required],
  ] as const;
  for (const [label, value] of inputs) {
    const input = field(label).querySelector("input")!;
    input.value = value;
    input.fire("input");
  }
  const saved = client.collect(node);
  expect(saved.record).toEqual({ ...node, props: {
    ...node.props, min: 2, max: 3, error_text: wrong, dyn: { messages: { if_not_answered: required } },
  } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  const visitor = projectSectionComponents([saved.record])[0]!;
  const values = node.choices!.map(choice => choice.value);
  expect(visitor.dyn?.messages).toEqual({ if_not_answered: required });
  expect(validateValue(visitor, [], true).map(error => error.code)).toEqual(["required"]);
  expect(validateValue(visitor, values.slice(0, 1), true)).toEqual([{ code: "min_count", message: wrong }]);
  expect(validateValue(visitor, values.slice(0, 2), true)).toEqual([]);
  expect(validateValue(visitor, values.slice(0, 3), true)).toEqual([]);
  expect(validateValue(visitor, values, true)).toEqual([{ code: "max_count", message: wrong }]);
});

it("clears the node-level corner override, preserves a custom grid gap and locks both live identifiers", () => {
  const { node, index, content } = copiedPart();
  node.design_overrides = { ...node.design_overrides, gridGap: "1.875rem" };
  const { client, field } = open(node);
  const gap = field("Gap between answers", "Style");
  expect(gap.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  for (const label of ["Save the answer as", "Name in reports"]) {
    expect(field(label).querySelector("input")!.disabled).toBe(true);
    const state = load(node, { live: true });
    touch(state, id(label));
    expect(collect(state, spec.bindings, unexpected, unexpected).changed).toBe(false);
  }
  chip(field("Corners", "Style"), "Funnel default").click();
  const saved = client.collect(node);
  const overrides = { ...node.design_overrides };
  delete overrides.corners;
  expect(saved.record).toEqual({ ...node, design_overrides: overrides });
  expect(client.changes().map(change => change.path)).toEqual(["design_overrides.corners"]);
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("keeps answer layout siblings when editing phone columns, and removes the group when its last setting is cleared", () => {
  const { node, content, index } = copiedPart();
  for (const settings of [{ phone_cols: 1, label: "hidden", look: "list_ticks" }, { phone_cols: 1 }]) {
    const stored = { ...node, props: { ...node.props, dyn: { choice_look: settings } } };
    const { client, field } = open(stored);
    // C-12: catalogue On phones chips (replaces the pre-catalogue look-phone-cols drop-down).
    const row = field("On phones");
    expect(row.querySelector('[data-l2="look-phone-cols"]')).toBeNull();
    expect(row.querySelectorAll("[data-insp-option]").map(option => option.getAttribute("data-insp-option")))
      .toEqual(["Same as above", "1 per row", "2 per row"]);
    expect(row.querySelectorAll('[aria-pressed="true"]').map(option => option.getAttribute("data-insp-option"))).toEqual(["1 per row"]);
    chip(row, "1 per row").click();
    expect(client.collect(stored).changed).toBe(false);
    chip(row, "Same as above").click();
    const edited = client.collect(stored);
    // W3 / FULL-INT2: a dyn object the edit leaves empty is removed with the group, never saved as {}.
    expect(edited.record.props?.dyn).toEqual(settings.look ? { choice_look: { label: "hidden", look: "list_ticks" } } : undefined);
    content.components[index] = edited.record;
    expect(validateSectionContent(content).errors).toEqual([]);
  }
});

it("C-12: catalogue On phones chips read Same as above when absent, write only choice_look.phone_cols, and re-picking writes nothing", () => {
  const { node, content, index } = copiedPart();
  const { client, field } = open(node);
  const row = field("On phones");
  expect(row.querySelector("[data-insp-pending-note]")).toBeNull();
  expect(row.querySelectorAll('[aria-pressed="true"]').map(option => option.getAttribute("data-insp-option"))).toEqual(["Same as above"]);
  chip(row, "Same as above").click();
  expect(client.collect(node).changed).toBe(false);
  chip(row, "2 per row").click();
  const edited = client.collect(node);
  expect(edited.record).toEqual({ ...node, props: { ...node.props, dyn: { ...(node.props?.dyn as Record<string, unknown> | undefined), choice_look: { phone_cols: 2 } } } });
  content.components[index] = edited.record;
  expect(validateSectionContent(content).errors).toEqual([]);
  const again = open(edited.record);
  expect(again.field("On phones").querySelectorAll('[aria-pressed="true"]').map(option => option.getAttribute("data-insp-option")))
    .toEqual(["2 per row"]);
  expect(again.client.collect(edited.record).changed).toBe(false);
});

it("uses the multi-select After an answer editor for messages keyed by the part's real answer values", () => {
  const { node, content, index } = copiedPart();
  const { field, client } = open(node);
  const editor = field("After an answer");
  const mode = editor.querySelector('[data-l2="after-then"]')!;
  expect(mode.querySelector('option[value="move_after"]')!.disabled).toBe(true);
  mode.value = "message_stay";
  mode.fire("change");
  const message = editor.querySelector('[data-l2="after-message"]')!;
  const answer = String(node.choices![0]!.value);
  expect(message.getAttribute("data-value")).toBe(answer);
  message.value = "Thanks for choosing.";
  message.fire("input");
  const saved = client.collect(node);
  expect(saved.record.props?.dyn).toEqual({ after_answer: { then: "message_stay", messages: { [answer]: { text: message.value } } } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it("writes a toast edit only on the saved theme", () => {
  const { node } = copiedPart();
  const { client, field } = open(node);
  const theme = { dyn: { toast: { place: "bottom" }, popups: { toast_seconds: 4 } } };
  client.records("theme", { read: () => theme });
  expect(client.collectOwners()).toEqual([]);
  field("Message look").querySelector('[data-insp-option="Outline"]')!.click();
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  const owners = client.collectOwners();
  expect(owners).toEqual([{
    owner: "theme", changed: true, paths: ["dyn.toast.style"],
    record: { dyn: { ...theme.dyn, toast: { place: "bottom", style: "outline" } } },
  }]);
  expect(validateToast(owners[0]!.record.dyn.toast)).toEqual([]);
});

it("checks dependent settings against the real section validator on a part without the group", () => {
  const { node, content, index } = copiedPart();
  const answer = String(node.choices![0]!.value);
  const groups = [
    { key: "answer_media", valid: { place: "top", size: "l", items: { [answer]: { kind: "emoji", emoji: "☀" } } },
      partial: [{ place: "top" }, { size: "l" }, { bleed: true }] },
    { key: "limit", valid: { reveal: "one_by_one", gap_s: 0.1 }, partial: [{ gap_s: 0.1 }, {}, { reveal: "one_by_one", gap_s: 0.08 }] },
    { key: "after_answer", valid: { then: "go_to", go_to: { "*": "next-screen" } },
      partial: [{ popup: "popup-screen" }, { go_to: { "*": "next-screen" } }, { then: "go_to", go_to: { [answer]: "next-screen" } }] },
  ];
  for (const { key, valid, partial } of groups) {
    const withGroup = (value: unknown) => ({ ...node, props: { ...node.props, dyn: { [key]: value } } });
    content.components[index] = withGroup(valid);
    expect(validateSectionContent(content).errors, key).toEqual([]);
    for (const value of partial) {
      content.components[index] = withGroup(value);
      expect(validateSectionContent(content).errors.some(error => error.path.includes("props.dyn." + key)), JSON.stringify(value)).toBe(true);
    }
  }
});
