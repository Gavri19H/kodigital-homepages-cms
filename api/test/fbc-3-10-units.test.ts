import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { groups as adminGroups } from "../src/admin/leadgen/dynamic/l2/units";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { groups as visitorGroups } from "../src/public/leadgen/dynamic/l2/units";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const numberControl = "part-number/content/units/units";
const choiceControl = "part-choice/content/units-for-these-answers/units";
const cases = [
  { type: "NumberInputQuestion", key: "units", control: numberControl },
  { type: "ButtonAnswerGroup", key: "choice_units", control: choiceControl },
  { type: "IconCardAnswerGrid", key: "choice_units", control: choiceControl },
  { type: "ImageCardAnswerGrid", key: "choice_units", control: "part-picture-answers/content/units-for-these-answers/units" },
  { type: "MultiChoiceCardGroup", key: "choice_units", control: "part-multi-select/content/units-for-these-answers/units" },
] as const;
type UnitsCase = typeof cases[number];
type Part = LeadgenComponentNode & { props?: { dyn?: Record<string, unknown> } };
type SavedPart = Part & { props: { dyn: Record<string, Record<string, unknown>> } };
interface Group {
  populate(node: Part, root: MiniNode): void;
  collect(node: Part, root: MiniNode): void;
}
interface Inspector {
  select(node: Part | null): void;
  populate(entry: string, node: Part): void;
  onInput(control: string): void;
  collect(node: Part): { record: Part; changed: boolean };
}

const unitsWidget = inspectorWidgets().find(def => def.id === "units")!;
let html: string;
let script: Script;
beforeAll(() => {
  // The question spec binds these slots in a later task. Use the catalogue's
  // real control IDs with the shipped renderer, group registry and client.
  const typeMap = Object.fromEntries(cases.map(({ type, control }) => [type, control.split("/")[0]!]));
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([typeMap]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: [...new Set(Object.values(typeMap))], pending: [],
    bindings: Object.fromEntries(cases.map(({ control }) => [control, {
      kind: "widget", widget: "units", covers: [control], owns: unitsWidget.owns,
    }])),
  }]);
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue(adminGroups);
  const classic = studioDynInspectorPanels().content;
  const inspector = renderInspectorV2({ live: true, quoteId: 17, sectionPublicId: "weight" });
  html = `<main id="lg-studio-inspector"><div data-insp-legacy hidden>${classic}</div>${inspector}</main>`;
  script = new Script(`${studioDynClient()!.script}\n${inspectorClientScript()}`);
});
afterAll(() => { vi.restoreAllMocks(); });

function page(fetch?: (url: string) => Promise<unknown>) {
  const document = miniDocument(html);
  const window = {} as { __LG_INSPECTOR__: Inspector; __LG_STUDIO_DYN__: { _groups: Record<string, Group> } };
  script.runInNewContext({ document, window, fetch });
  return {
    client: window.__LG_INSPECTOR__, groups: window.__LG_STUDIO_DYN__._groups,
    slot: (id: string) => document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot="units"]`)!,
    classic: (key: string) => document.querySelector(`[data-dyn-group="${key}"]`)!,
  };
}

function question(type: UnitsCase["type"]): SavedPart {
  const saved = { follow: "previous_weight", start: "country", pair: "kg_lbs" };
  if (type === "NumberInputQuestion") return {
    type, question_id: "q_weight", question_key: "weight", internal_field: "current_weight", answer_type: "number",
    props: { label: "Current weight", min: 30, max: 250, step: 0.1,
      dyn: { number_look: { look: "big" }, units: saved } },
  };
  return {
    type, question_id: "q_goal", question_key: "goal", internal_field: "weight_goal",
    answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    choices: [
      { value: "lose_5", label: "Lose 5 kg", analytics_id: "goal_5" },
      { value: "maintain", label: "Maintain weight", analytics_id: "goal_maintain" },
    ],
    props: { label: "Your goal", dyn: {
      choice_units: { ...saved, b_countries: ["CA", "US"], labels: { lose_5: "Lose 11 lbs" } },
      choice_look: { phone_cols: 1 },
    } },
  };
}

function field(root: MiniNode, name: string) {
  return root.querySelector(`[data-l2="units-${name}"]`)!;
}

function choose(root: MiniNode, name: "pair" | "start", value: string) {
  // mini-dom delegates native radio exclusivity to its caller.
  const radios = root.querySelectorAll(`[data-l2="units-${name}"]`);
  for (const radio of radios) radio.checked = radio.value === value;
  radios.find(radio => radio.checked)!.fire("change");
}

function fill(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
}

it("registers both stored paths and renders the two existing forms without the number Look control", () => {
  expect(unitsWidget).toMatchObject({ id: "units", lane: "3", owns: ["props.dyn.units", "props.dyn.choice_units"] });
  const markup = widgetServerHtml(unitsWidget);
  for (const key of ["units", "choice_units"]) expect(markup).toContain(adminGroups.find(g => g.key === key)!.html());
  expect(markup).not.toContain('data-l2="number-look"');
});

it.each(cases)("opens $type byte-for-byte and saves the same cm/ft-in edit as its classic $key group", ({ type, key, control }) => {
  const ui = page();
  const node = question(type);
  const original = JSON.stringify(node);
  ui.client.select(node);
  const slot = ui.slot(control);
  expect(slot.querySelector('[data-l2="units-pair"][value="kg_lbs"]')!.checked).toBe(true);
  expect(field(slot, "follow").value).toBe("previous_weight");
  expect(slot.querySelector('[data-l2="units-start"][value="country"]')!.checked).toBe(true);
  expect(field(slot, "countries").hidden).toBe(false);
  if (key === "choice_units") {
    expect(slot.querySelectorAll('[data-l2="units-answer"]').map(input => input.value)).toEqual(["Lose 11 lbs", ""]);
    expect(field(slot, "factor")).toBeNull();
  } else {
    expect(field(slot, "factor")).toBeTruthy();
    expect(field(slot, "answers")).toBeNull();
  }
  const untouched = ui.client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);

  const classic = structuredClone(node);
  const classicPanel = ui.classic(key);
  const group = ui.groups[key]!;
  group.populate(classic, classicPanel);
  expect(field(slot, "pair").getAttribute("name")).not.toBe(field(classicPanel, "pair").getAttribute("name"));
  expect(field(slot, "a").getAttribute("aria-describedby")).toBe(field(slot, "error").id);
  expect(field(slot, "error").id).not.toBe(field(classicPanel, "error").id);
  choose(classicPanel, "pair", "cm_ftin");
  group.collect(classic, classicPanel);
  choose(slot, "pair", "cm_ftin");
  const edited = ui.client.collect(node);
  const units = edited.record.props?.dyn?.[key];
  expect(edited.changed).toBe(true);
  expect(edited.record).toEqual({ ...node, props: { ...node.props, dyn: { ...node.props.dyn, [key]: {
    ...node.props.dyn[key], pair: "cm_ftin", b_countries: key === "units" ? ["US", "LR", "MM"] : ["US", "CA"],
  } } } });
  expect(JSON.stringify(edited.record)).toBe(JSON.stringify(classic));
  expect(visitorGroups.find(g => g.key === key)!.validate(units, edited.record)).toEqual([]);
  expect(JSON.stringify(node)).toBe(original);
  expect(ui.client.collect(node)).toEqual(edited);
  ui.client.select(null);
  expect(JSON.stringify(node)).toBe(JSON.stringify(classic));
});

it("opens the custom controls immediately and keeps the last valid factor through an incomplete edit", () => {
  const ui = page();
  const node = question("NumberInputQuestion");
  ui.client.select(node);
  const slot = ui.slot(numberControl);
  choose(slot, "pair", "custom");
  expect(field(slot, "custom").hidden).toBe(false);
  expect(field(slot, "error").hidden).toBe(false);
  fill(field(slot, "a"), "yards");
  fill(field(slot, "b"), "feet");
  fill(field(slot, "factor"), "3");
  choose(slot, "start", "b");
  fill(field(slot, "factor"), "");
  expect(field(slot, "error").hidden).toBe(false);
  const saved = ui.client.collect(node).record;
  const units = saved.props?.dyn?.units;
  expect(units).toEqual({ pair: "custom", custom: { a: "yards", b: "feet", factor: 3 }, start: "b", follow: "previous_weight" });
  expect(visitorGroups.find(g => g.key === "units")!.validate(units, saved)).toEqual([]);
});

it("picks a follow question from the quote and saves custom choice names and second-unit labels", async () => {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ groups: [{ items: [
    { id: "ready:unitlabel_current_weight", label: "Current weight · unit chosen", example: "kg" },
  ] }] }) }));
  const ui = page(fetch);
  const node = question("ButtonAnswerGroup");
  ui.client.select(node);
  const slot = ui.slot(choiceControl);
  const follow = field(slot, "follow");
  await vi.waitFor(() => expect(follow.querySelector('option[value="current_weight"]')?.textContent).toBe("Current weight"));
  expect(fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/variables?quote_id=17");
  follow.value = "current_weight";
  follow.fire("change");
  choose(slot, "pair", "custom");
  fill(field(slot, "a"), "stones");
  fill(field(slot, "b"), "pounds");
  fill(field(slot, "answer"), "Lose ten pounds");
  choose(slot, "start", "a");
  const saved = ui.client.collect(node).record;
  const units = saved.props?.dyn?.choice_units;
  expect(units).toEqual({ pair: "custom", custom: { a: "stones", b: "pounds" }, start: "a",
    follow: "current_weight", labels: { lose_5: "Lose ten pounds" } });
  expect(saved.choices).toEqual(node.choices);
  expect(visitorGroups.find(g => g.key === "choice_units")!.validate(units, saved)).toEqual([]);
});

it("keeps absent settings absent, clears only Units, and ignores a touched slot reused for an unsupported type", () => {
  const ui = page();
  const node = question("NumberInputQuestion");
  ui.client.select(node);
  choose(ui.slot(numberControl), "pair", "");
  expect(ui.client.collect(node).record.props).toEqual({ ...node.props, dyn: { number_look: { look: "big" } } });
  const plain: Part = { type: "NumberInputQuestion", question_id: "q_age" };
  ui.client.select(plain);
  expect(ui.client.collect(plain)).toEqual({ record: plain, changed: false });
  expect(ui.slot(numberControl).querySelector('[data-l2="units-pair"][value=""]')!.checked).toBe(true);

  const other: Part = { type: "FreeTextQuestion", question_id: "q_text" };
  ui.client.populate("part-number", other);
  expect(field(ui.slot(numberControl), "pair")).toBeNull();
  ui.client.onInput(numberControl);
  expect(ui.client.collect(other)).toEqual({ record: other, changed: false });
});

it.each([cases[0], cases[1]])("reproduces the K5a-03/04 fail-before in $key only after a units edit", ({ type, key, control }) => {
  const ui = page();
  const node = question(type);
  const futureFields = { switch_place: "under_headline", switch_look: "text_links" };
  Object.assign(node.props.dyn[key]!, futureFields);
  const original = JSON.stringify(node);
  ui.client.select(node);
  expect(JSON.stringify(ui.client.collect(node).record)).toBe(original);
  choose(ui.slot(control), "pair", "cm_ftin");
  const edited = ui.client.collect(node);
  expect(edited.changed).toBe(true);
  const units = edited.record.props?.dyn?.[key];
  expect(units).toMatchObject({ pair: "cm_ftin", follow: "previous_weight" });
  // The classic collector replaces the group at dynamic/l2/units.ts:259.
  // The follow-up there should flip both assertions to require the original values.
  expect(units).not.toHaveProperty("switch_place");
  expect(units).not.toHaveProperty("switch_look");
});
