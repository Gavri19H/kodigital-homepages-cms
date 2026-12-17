import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { part } from "../src/admin/leadgen/inspector/spec/questions/part-zip";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { questionRuleFields, type RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = CATALOGUE.find(item => item.id === "part-zip")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(item => item.items ? leaves(item.items) : item.t === "note" ? [] : [item]);
}
const drawn = leaves(entry.controls);
function control(label: string) {
  const matches = drawn.filter(item => item.label === label);
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const evidence = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { public_id: string; content_json: string }[] = JSON.parse(readFileSync(existsSync(evidence) ? evidence : checkedInCopy, "utf8"));
function copiedZip() {
  for (const row of rows) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    const index = content.components.findIndex(node => node.type === "ZIPInputQuestion");
    if (index !== -1) return { row, content, index, node: content.components[index]! };
  }
  throw new Error("Expected a ZIPInputQuestion in the live-section copy.");
}

it("accounts for all 48 catalogue rows once, including widget coverage and local reasons", () => {
  const ids = engine.allControlsOf([entry.id]);
  expect(ids).toHaveLength(48);
  expect(ids).toEqual(drawn.map(item => item.id));
  const claimed = Object.entries(spec.bindings).filter(([id]) => ids.includes(id)).flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    expect(binding.covers.every(covered => ids.includes(covered)), id).toBe(true);
    expect(inspectorWidgets().some(widget => widget.id === binding.widget), id).toBe(true);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => ids.includes(id));
  expect([...claimed, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(part.pendingReasons).sort()).toEqual([...pending].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  for (const [id, binding] of Object.entries(engine.std(entry.id))) expect(spec.bindings[id], id).toEqual(binding);
  for (const item of drawn) {
    const binding = spec.bindings[item.id];
    if (binding?.kind !== "scalar" || !item.options) continue;
    const labels = new Set(binding.valueMap?.map(option => option.option));
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    expect([...labels].sort(), item.label).toEqual(item.options.map(option => option.label).sort());
  }
});

it("checks all nine contracted keys and the stored path of every active ZIP key", () => {
  const paths = {
    "K5b-28": "props.dyn.zip_town.show_town_under", "K5b-05": "props.dyn.input_look.text_box",
    "K5a-21": "props.dyn.answer_motion.valid", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  for (const item of drawn) {
    const binding = spec.bindings[item.id];
    if (binding?.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), item.id).toMatchObject({ record: binding.owner, path: binding.path });
    }
  }
});

it("keeps section offer maps, conditional requirement and part visibility on their respective records", () => {
  expect(spec.bindings[control("Where the answer goes")]).toMatchObject({
    kind: "widget", owner: "section", widget: "offer-map", config: { use: "offer-map" }, owns: ["answer_maps"],
  });
  expect(spec.bindings[control("Must be answered only when")]).toMatchObject({
    kind: "widget", widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
  expect(spec.bindings[control("Show when")]).toMatchObject({
    kind: "widget", widget: "rules", config: { use: "show-when" }, owns: ["conditional"],
  });
});

function unexpectedRead(): never { throw new Error("Collected an untouched ZIP control."); }

it("round-trips the live-copy ZIP byte for byte and projects a single town-toggle edit to the visitor", () => {
  const { row, content, index, node } = copiedZip();
  expect(engine.entryForNode(node)).toBe(entry.id);
  const state = load(node, { live: true });
  const opened = collect(state, spec.bindings, unexpectedRead, unexpectedRead);
  expect(opened).toEqual({ changed: false, record: node, paths: [] });
  content.components[index] = opened.record as LeadgenComponentNode;
  expect(JSON.stringify(content)).toBe(row.content_json);
  expect(projectSectionComponents([node])[0]?.dyn?.zip_town).toBeUndefined();

  const town = control("Show the town under the box");
  touch(state, town);
  const saved = collect(state, spec.bindings, id => id === town ? true : unexpectedRead(), unexpectedRead);
  expect(saved).toEqual({
    changed: true, paths: ["props.dyn.zip_town.show_town_under"],
    record: { ...node, props: { ...node.props, dyn: { zip_town: { show_town_under: true } } } },
  });
  content.components[index] = saved.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents(content.components).find(item => item.question_id === node.question_id)?.dyn)
    .toEqual({ zip_town: { show_town_under: true } });
});

it.each([
  { label: "Text in the box", group: "input_look", key: "text_box", pick: "Centre", stored: "centre", clear: "Left" },
  { label: "If it is not answered, say", group: "messages", key: "if_not_answered", pick: "Enter your ZIP", stored: "Enter your ZIP", clear: "" },
  { label: "Space above and below (overrides the section gap)", group: "spacing", key: "space_above_below", pick: "Medium", stored: "m", clear: "Section gap" },
])("validates, projects and clears only the saved field for $label", ({ label, group, key, pick, stored, clear }) => {
  const { node, content, index } = copiedZip();
  const id = control(label);
  const state = load(node, { live: true });
  touch(state, id);
  const saved = collect(state, spec.bindings, () => pick, unexpectedRead);
  expect(saved.paths).toEqual([`props.dyn.${group}.${key}`]);
  content.components[index] = saved.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([content.components[index]!])[0]?.dyn).toEqual({ [group]: { [key]: stored } });

  const reopened = load(saved.record, { live: true });
  touch(reopened, id);
  const cleared = collect(reopened, spec.bindings, () => clear, unexpectedRead);
  expect(cleared.paths).toEqual(saved.paths);
  expect(cleared.record).not.toHaveProperty(`props.dyn.${group}.${key}`);
  content.components[index] = cleared.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(projectSectionComponents([content.components[index]!])[0]?.dyn).toBeUndefined();
});

it("deletes inherited overrides and cleared messages without rewriting other settings or locked live names", () => {
  const { content, index, node } = copiedZip();
  node.design_overrides = { corners: "rounded", border_color: "accent" };
  node.props = { ...node.props, error_text: "Try again", dyn: { messages: { if_not_answered: "Enter a ZIP" } } };
  const state = load(node, { live: true });
  const edits = new Map([
    [control("Corners"), "Funnel default"], [control("If the answer is wrong, say"), ""],
    [control("Save the answer as"), "other_zip"], [control("Name in reports"), "other_report"],
  ]);
  for (const id of edits.keys()) touch(state, id);
  const saved = collect(state, spec.bindings, id => edits.get(id), unexpectedRead);
  expect(saved.paths).toEqual(["design_overrides.corners", "props.error_text"]);
  content.components[index] = saved.record as LeadgenComponentNode;
  expect(content.components[index]).toEqual({
    ...node, design_overrides: { border_color: "accent" },
    props: { placeholder: node.props.placeholder, dyn: node.props.dyn },
  });
  expect(validateSectionContent(content).errors).toEqual([]);
});

// The legacy Maps adapter mirrors its pickers with these two native DOM operations.
beforeAll(() => {
  Object.assign(MiniNode.prototype, {
    dispatchEvent(this: MiniNode, event: Event) { return this.fire(event.type); },
    replaceChild(this: MiniNode, next: MiniNode, previous: MiniNode) {
      const index = this.childNodes.indexOf(previous);
      this.removeChild(previous);
      this.childNodes.splice(index, 0, next);
      next.parentNode = this;
      return previous;
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent");
  Reflect.deleteProperty(MiniNode.prototype, "replaceChild");
});

// What the real section editor serves for a quote whose other screen holds an Address part "addr" (#14 D1).
const otherScreenQuestions = questionRuleFields([{
  id: 900, section_name: "Home",
  content_json: JSON.stringify({ components: [{
    type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "addr", props: { label: "Where do you live?" },
  }] }),
}]);

function openStudio({ row, content, node }: ReturnType<typeof copiedZip>, mapsFillFields: RuleBuilderField[] = []) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "ZIP", status: "draft", activity: "", vertical: "", headline_text: "ZIP code",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const renderPanels = engine.renderInspectorV2;
  const panels = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => renderPanels(ctx, { entries: [entry.id] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { sectionPublicId: row.public_id, live: true, quoteId: null }, undefined, mapsFillFields);
  } finally { panels.mockRestore(); }
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const query = document.querySelectorAll;
  document.querySelectorAll = selector => selector.endsWith(" > *")
    ? query(selector.slice(0, -4)).flatMap(parent => parent.children) : query(selector);
  const end = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(end).toBeGreaterThan(0);
  const studio = new Script(SECTION_STUDIO_SCRIPT.slice(0, end) + `
    return { select: selectComponent, save: collectSection, seed: inspectorApi.seedNewPart }; }());`).runInNewContext({
    document, Event, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    fetch: async () => Response.json({}), window: { location: { search: "?inspector=2" }, addEventListener() {} },
  }) as { select(id: string): void; save(): { content_json: string }; seed(type: string): unknown };
  studio.select(node.question_id);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  function field(label: string) {
    const row = panel.querySelector(`[data-insp-control="${control(label)}"]`)!;
    const tab = row.closest("[data-insp-tab]")!;
    if (tab.hidden) panel.querySelector(`[data-insp-tab-btn="${tab.getAttribute("data-insp-tab")}"]`)!.click();
    return row;
  }
  return { ...studio, field };
}

it("seeds new ZIP parts, keeps the old part sparse, and saves its four Maps controls from their catalogue rows", () => {
  const copy = copiedZip();
  const studio = openStudio(copy, otherScreenQuestions);
  // C-31 item 1 (X1): a new ZIP also starts with its catalogue Animation default (How it appears: Fade up).
  expect(studio.seed(copy.node.type)).toEqual({
    dyn: { input_look: { text_box: "left" }, zip_town: { show_town_under: true }, motion: { enter: "fade_up" } },
  });
  expect(studio.field("Show the town under the box").querySelector("input")!.checked).toBe(false);
  expect(studio.save().content_json).toBe(copy.row.content_json);
  const enabled = studio.field("Check with Google Maps").querySelector("[data-maps-enabled-toggle]")!;
  enabled.checked = true;
  enabled.fire("change");
  for (const label of ["Check the ZIP is real", "Use in the auction"]) {
    const input = studio.field(label).querySelector("[data-insp-input]")!;
    expect(input.checked, label).toBe(false);
    input.checked = true;
    input.fire("change");
  }
  // #14 D2: a ZIP has no "Suggest while typing"; Maps on alone shows the fill block (no job needed for it).
  expect(studio.field("Suggest while typing").hidden).toBe(true);
  const fills = studio.field("Also fill these questions");
  expect(fills.hidden).toBe(false);
  const shown = fills.querySelectorAll("select").filter(select => !select.closest("[hidden]")).map(select => select.getAttribute("aria-label"));
  expect(shown.sort()).toEqual(["Fill ZIP from", "Fill city from", "Fill state from"]);
  const city = fills.querySelectorAll("select").find(select => select.getAttribute("aria-label") === "Fill city from")!;
  const cityField = "addr_city";
  const options = city.querySelectorAll("option");
  expect(options.map(option => option.value)).toContain(cityField);
  expect(options.find(option => option.value === cityField)!.textContent).toBe("Where do you live? — City");
  // no "create the default field" option: no ZIP box uses that key
  expect(options.map(option => option.value)).not.toContain(copy.node.internal_field + "_city");
  city.value = cityField;
  city.fire("change");
  const expected = structuredClone(copy.content);
  // mapsJobsOf (unchanged) always writes all three job keys, so the untouched one is stored as false.
  expected.components[copy.index]!.props!.maps = {
    enabled: true, jobs: { validate: true, auction: true, autocomplete: false }, fills: { city: cityField },
  };
  const json = studio.save().content_json;
  expect(JSON.parse(json)).toEqual(expected);
  expect(validateSectionContent(JSON.parse(json)).errors).toEqual([]);
  // Maps off: no fill block.
  enabled.checked = false;
  enabled.fire("change");
  expect(studio.field("Also fill these questions").hidden).toBe(true);
}, 15_000);

it("clears a saved label override and wildcard screen through their group editors while keeping the after-answer icon", () => {
  const copy = copiedZip();
  const target = rows.find(row => row.public_id !== copy.row.public_id)!.public_id;
  copy.node.props = { ...copy.node.props, dyn: {
    choice_look: { label: "hidden" }, after_answer: { then: "go_to", go_to: { "*": target }, icon: "tick" },
  } };
  copy.node.design_overrides = { size: { height: { custom_px: 64 } } };
  const studio = openStudio(copy);
  expect(studio.field("Box height").textContent).toContain("Custom (kept)");
  expect(studio.save().content_json).toBe(JSON.stringify(copy.content));
  const label = studio.field("Question label on the page").querySelector('[data-l2="look-label"]')!;
  expect(label.value).toBe("hidden");
  label.value = "";
  label.fire("change");
  const mode = studio.field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  mode.value = "";
  mode.fire("change");
  const saved: LeadgenSectionContent = JSON.parse(studio.save().content_json);
  expect(saved.components[copy.index]).toEqual({
    ...copy.node, props: { ...copy.node.props, dyn: { after_answer: { icon: "tick" } } },
  });
  expect(validateSectionContent(saved).errors).toEqual([]);
  mode.value = "go_to";
  mode.fire("change");
  const resumed: LeadgenSectionContent = JSON.parse(studio.save().content_json);
  expect(resumed.components[copy.index]?.props?.dyn).toEqual({ after_answer: { then: "go_to", icon: "tick" } });
  expect(validateSectionContent(resumed).errors).toEqual([]);
}, 15_000);
