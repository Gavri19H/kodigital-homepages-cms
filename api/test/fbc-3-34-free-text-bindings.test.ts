import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const entry = CATALOGUE.find(item => item.id === "part-free-text")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [...(control.t === "note" || control.t === "group" ? [] : [control]), ...leaves(control.items ?? [])]);
}
const catalogue = leaves(entry.controls);
function id(label: string) {
  const matches = catalogue.filter(control => !control.inline && (label === "Question label" || label === "Box size"
    ? control.tab === "Content" && control.label === label : control.label === label || control.tab + "/" + control.label === label));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const evidence = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedIn = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(evidence) ? evidence : checkedIn, "utf8"));
function copied(sectionId = 21) {
  const row = rows.find(item => item.id === sectionId)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const node = content.components.find(part => part.type === "FreeTextQuestion")!;
  expect(node?.type).toBe("FreeTextQuestion");
  return { row, content, node };
}

function unexpected(control: string): never {
  throw new Error(`Unexpected binder callback for ${control}`);
}

it("accounts for all 62 catalogue controls once, including widget covers and local pending reasons", () => {
  const ids = engine.allControlsOf([entry.id]);
  expect(ids).toHaveLength(62);
  expect(ids).toContain("part-free-text/style/exact-box-height");
  expect(ids).toContain("part-free-text/style/box-fill");
  expect(ids).toEqual(catalogue.map(control => control.id));
  const prefix = entry.id + "/";
  const claims = Object.entries(spec.bindings).filter(([key]) => key.startsWith(prefix)).flatMap(([key, binding]) => {
    if (binding.kind !== "widget") return [key];
    expect(inspectorWidgets().some(widget => widget.id === binding.widget), key).toBe(true);
    expect(new Set(binding.covers).size, key).toBe(binding.covers.length);
    return [key, ...binding.covers.filter(covered => covered !== key)];
  });
  const pending = spec.pending.filter(key => key.startsWith(prefix));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  expect(Object.keys(spec.pendingReasons ?? {}).filter(key => key.startsWith(prefix)).sort()).toEqual([...pending].sort());
  for (const key of pending) expect(spec.pendingReasons?.[key], key).toMatch(/^NEEDS: \S/);
  for (const [key, binding] of Object.entries(engine.std(entry.id))) expect(spec.bindings[key], key).toEqual(binding);
  for (const control of catalogue) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || !control.options) continue;
    const options = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(options).size, control.id).toBe(options.length);
    const labels = new Set(options);
    if (binding.absentOption !== undefined) labels.add(binding.absentOption);
    expect([...labels].sort(), control.id).toEqual(control.options.map(item => item.label).sort());
  }
});

it("checks the part record and path of every contract key, including keys awaiting a visitor implementation", () => {
  const paths = {
    "K5b-29": "props.dyn.input_look.box_size", "K5b-05": "props.dyn.input_look.text_box",
    "K5a-21": "props.dyn.answer_motion.valid", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [key, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(item => item.id === key), key).toMatchObject({ record: "part", path });
  }
  for (const control of catalogue) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(item => item.id === binding.key);
    expect(key, control.id).toMatchObject({ record: binding.owner, path: binding.path });
    if (binding.seed) {
      expect(key?.drawnStart, control.id).toBe(control.drawn);
      if (binding.seed !== "drawn") {
        expect(binding.valueMap?.find(item => item.option === control.drawn)?.stored, control.id).toBe(binding.seed.value);
      }
    }
  }
  expect(spec.bindings[id("Must be answered only when")]).toMatchObject({
    widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
  expect(spec.bindings[id("Where the answer goes")]).toMatchObject({
    widget: "offer-map", owner: "section", config: { use: "offer-map" }, owns: ["answer_maps"],
  });
});

it.each([21, 50])("round-trips the FreeTextQuestion records in W0 section %i and saves just the touched scalar", sectionId => {
  const { row, content } = copied(sectionId);
  for (const [index, node] of content.components.entries()) {
    if (node.type !== "FreeTextQuestion") continue;
    expect(engine.entryForNode(node)).toBe(entry.id);
    const state = load(node, { live: true });
    const initial = collect(state, spec.bindings, unexpected, unexpected);
    expect(initial).toEqual({ record: node, changed: false, paths: [] });
    expect(JSON.stringify(initial.record)).toBe(JSON.stringify(node));
    const label = id("Help line under the box");
    touch(state, label);
    const saved = collect(state, spec.bindings, key => key === label ? "Tell us in your own words." : unexpected(key), unexpected);
    expect(saved).toEqual({
      changed: true, paths: ["props.helper"], record: { ...node, props: { ...node.props, helper: "Tell us in your own words." } },
    });
    const updated = structuredClone(content);
    updated.components[index] = saved.record as LeadgenComponentNode;
    expect(validateSectionContent(updated).errors).toEqual([]);
  }
  expect(JSON.stringify(content)).toBe(row.content_json);
});

it("locks both live identifiers and clears only a selected node override", () => {
  const { content, node } = copied();
  node.design_overrides = { corners: "pill", border_color: "brand" };
  const state = load(node, { live: true });
  touch(state, id("Save the answer as"));
  touch(state, id("Name in reports"));
  expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });
  const corners = id("Corners");
  touch(state, corners);
  const saved = collect(state, spec.bindings, key => key === corners ? "Funnel default" : unexpected(key), unexpected);
  expect(saved).toEqual({ record: { ...node, design_overrides: { border_color: "brand" } }, changed: true, paths: ["design_overrides.corners"] });
  content.components[content.components.indexOf(node)] = saved.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
});

// Run the real Studio selector, renderer and save collector in the repository's in-memory DOM.
function studio({ row, content, node }: ReturnType<typeof copied>) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Free text", status: "draft", activity: "", vertical: "",
    headline_text: "Free text", subheadline_text: null, address_validation_enabled: false, continue_mode: "button", content,
  };
  const renderPanels = engine.renderInspectorV2;
  const panels = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => renderPanels(ctx, { entries: [entry.id] }));
  let html: string;
  try {
    html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { sectionPublicId: row.public_id, quoteId: null, live: false });
  } finally { panels.mockRestore(); }
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script type="application/json" id="lg-section-data">${data}</script></body></html>`);
  // The classic override picker reads HTMLSelectElement.options when it encounters an old hex.
  for (const select of document.querySelectorAll("select[data-inspector-override]")) {
    Object.defineProperty(select, "options", { get: () => select.querySelectorAll("option") });
  }
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const context = {
    document, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
    fetch: async () => Response.json({}),
    window: { location: { search: "?inspector=2", href: "https://studio.test/?inspector=2" }, addEventListener() {} },
  };
  const island = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, collect: collectSection, seed: inspectorApi.seedNewPart }; }());`, context
  ) as { select(id: string): void; collect(): { content_json: string }; seed(type: string): unknown };
  island.select(node.question_id);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, context);
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  expect(panel.hidden).toBe(false);
  return {
    field: (label: string) => panel.querySelector(`[data-insp-control="${id(label)}"]`)!,
    pick(label: string, option: string) {
      const field = panel.querySelector(`[data-insp-control="${id(label)}"]`)!;
      const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === option);
      expect(button, `${label} / ${option}`).toBeDefined();
      button!.click();
    },
    collect: () => island.collect().content_json,
    seed: () => island.seed(node.type),
  };
}

it("saves one-line and several-line boxes, alignment and a required message through the Studio controls", () => {
  const copy = copied();
  const ui = studio(copy);
  expect(ui.collect()).toBe(copy.row.content_json);
  expect(ui.seed()).toMatchObject({ dyn: { input_look: { box_size: "one_line", text_box: "left" } } });
  for (const [label, option] of [["Box size", "One line"], ["Text alignment", "Left"]] as const) {
    expect(ui.field(label).querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(option);
    ui.pick(label, option);
  }
  expect(ui.collect()).toBe(copy.row.content_json);
  ui.pick("Box size", "Several lines");
  copy.node.props = { ...copy.node.props, dyn: { input_look: { box_size: "several_lines" } } };
  expect(JSON.parse(ui.collect())).toEqual(copy.content);
  expect(validateSectionContent(copy.content).errors).toEqual([]);
  ui.pick("Box size", "One line");
  ui.pick("Text alignment", "Centre");
  const message = ui.field("If it is not answered, say").querySelector("input")!;
  message.value = "Enter an answer first.";
  message.fire("input");
  copy.node.props.dyn = { input_look: { text_box: "centre" }, messages: { if_not_answered: message.value } };
  const saved = JSON.parse(ui.collect());
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
  ui.pick("Text alignment", "Left");
  const reset = JSON.parse(ui.collect());
  const index = copy.content.components.indexOf(copy.node);
  expect(reset.components[index].props.dyn.input_look?.text_box).toBeUndefined();
  expect(reset.components[index].props.dyn.messages).toEqual({ if_not_answered: message.value });
  expect(validateSectionContent(reset).errors).toEqual([]);
});

it("keeps a legacy icon colour and offers the fourteen theme roles for a replacement", () => {
  const copy = copied();
  copy.node.design_overrides = { iconColor: "#345678", corners: "rounded" };
  const ui = studio(copy);
  const colour = ui.field("Icon colour").querySelector("select")!;
  expect(colour.querySelectorAll("option[data-insp-colour]").filter(option => !option.hasAttribute("data-insp-absent"))
    .map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES]);
  expect(colour.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(ui.collect()).toBe(JSON.stringify(copy.content));
  colour.value = "accent";
  colour.fire("change");
  copy.node.design_overrides.iconColor = "accent";
  const saved = JSON.parse(ui.collect());
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
});

it("keeps a stored length limit until it can be changed and cleared from the numeric control", () => {
  const copy = copied();
  copy.node.props = { ...copy.node.props, maxLen: 64 };
  const ui = studio(copy);
  const field = ui.field("Longest answer");
  expect(ui.collect()).toBe(JSON.stringify(copy.content));
  if (field.hasAttribute("data-insp-pending")) {
    expect(field.querySelector("input")!.hasAttribute("disabled")).toBe(true);
    return;
  }
  const limit = field.querySelector("input")!;
  expect(limit.value).toBe("64");
  limit.value = "80";
  limit.fire("input");
  copy.node.props.maxLen = 80;
  expect(JSON.parse(ui.collect())).toEqual(copy.content);
  limit.value = "";
  limit.fire("input");
  delete copy.node.props.maxLen;
  expect(JSON.parse(ui.collect())).toEqual(copy.content);
});

it("enables and removes password handling with the real hidden-typing editor, preserving unrelated settings", () => {
  const copy = copied();
  const other = { messages: { if_not_answered: "Enter your answer." } };
  copy.node.required = false;
  copy.node.props = { ...copy.node.props, dyn: other };
  const ui = studio(copy);
  expect(ui.collect()).toBe(JSON.stringify(copy.content));
  const editor = ui.field("Hide typing");
  const enabled = editor.querySelector('[data-l2="hidden-on"]')!;
  enabled.checked = true;
  enabled.fire("change");
  const reveal = editor.querySelector('[data-l2="hidden-reveal"]')!;
  reveal.checked = true;
  reveal.fire("change");
  const min = editor.querySelector('[data-l2="hidden-min"]')!;
  min.value = "12";
  min.fire("input");
  const saved = JSON.parse(ui.collect());
  copy.node.props.dyn = { ...other, hidden_typing: { min_length: 12, show_hide: true }, secret: true };
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
  enabled.checked = false;
  enabled.fire("change");
  copy.node.props.dyn = other;
  expect(JSON.parse(ui.collect())).toEqual(copy.content);
  expect(validateSectionContent(copy.content).errors).toEqual([]);
});

it("clears a typed answer’s saved destination when switching back to Continue and keeps its other settings", () => {
  const copy = copied();
  copy.node.props = { ...copy.node.props, dyn: {
    after_answer: { then: "go_to", go_to: { "*": "section_target" }, icon: "tick" }, choice_look: { label: "hidden" },
  } };
  const ui = studio(copy);
  expect(ui.collect()).toBe(JSON.stringify(copy.content));
  const mode = ui.field("After the answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  mode.value = "";
  mode.fire("change");
  const label = ui.field("Style/Question label").querySelector('[data-l2="look-label"]')!;
  expect(label.value).toBe("hidden");
  label.value = "";
  label.fire("change");
  const saved = JSON.parse(ui.collect());
  copy.node.props.dyn = { after_answer: { icon: "tick" } };
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
});
