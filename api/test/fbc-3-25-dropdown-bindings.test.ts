import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets, WIDGET_IDS } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { validateToast } from "../src/public/leadgen/dynamic/l5/looks";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

const entry = CATALOGUE.find(item => item.id === "part-dropdown")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => c.items ? leaves(c.items) : c.t === "note" ? [] : [c]);
}
const drawn = leaves(entry.controls);
function control(label: string, tab?: string) {
  const matches = drawn.filter(c => c.label === label && (tab === undefined || c.tab === tab));
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const types = ["DropdownQuestion", "SearchableDropdownQuestion"] as const;

// Section 59 includes the question that the dropdown's visibility rule reads.
// W0 has native dropdowns. Run the searchable variant on the same saved choices.
function example(type: typeof types[number] = "DropdownQuestion") {
  const row = rows.find(item => item.id === 59)!;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const index = content.components.findIndex(node => node.type === "DropdownQuestion");
  expect(index).toBeGreaterThanOrEqual(0);
  const node = content.components[index]!;
  node.type = type;
  return { row, content, index, node };
}
function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }

it("accounts for the 58 drawn controls exactly once, including widget covers, and maps each catalogue choice", () => {
  const ids = engine.allControlsOf([entry.id]);
  expect(ids).toHaveLength(58); // CR-S8-12 (CONTRACT §8 F8)
  for (const row of ["box-fill", "box-text-size", "box-text-weight"]) {
    expect(ids).toContain("part-dropdown/style/" + row);
  }
  expect(ids).toEqual(drawn.map(c => c.id));
  const claims: string[] = [];
  for (const [id, binding] of Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry.id + "/"))) {
    claims.push(id);
    if (binding.kind === "widget") {
      expect(inspectorWidgets().some(def => def.id === binding.widget), id).toBe(true);
      expect(binding.covers).toEqual([...new Set(binding.covers)]);
      claims.push(...binding.covers.filter(covered => covered !== id));
    }
    if (binding.kind === "scalar" && binding.valueMap) {
      const labels = binding.valueMap.map(pair => pair.option);
      expect(new Set(labels).size, id).toBe(labels.length);
      if (binding.absentOption !== undefined) labels.push(binding.absentOption);
      expect([...new Set(labels)].sort(), id).toEqual(drawn.find(c => c.id === id)!.options!.map(o => o.label).sort());
    }
  }
  const pending = spec.pending.filter(id => id.startsWith(entry.id + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry.id + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(engine.std(entry.id))) expect(spec.bindings[id], id).toEqual(shared);
  expect(spec.bindings[control("Answers")]).toMatchObject({
    widget: "answers-table", owns: ["choices"], config: { use: "range" },
    covers: ["Answers", "From", "To", "Step", "Order"].map(label => control(label)),
  });
  expect(spec.bindings[control("Answers come from")]).toMatchObject({ widget: "vehicle", config: { use: "vehicle" } });
  expect(spec.bindings[control("Must be answered only when")]).toMatchObject({
    widget: "rules", owns: ["props.requiredWhen"], config: { use: "required-when" },
  });
  const mapping = control("Where the answer goes");
  if (WIDGET_IDS.includes("offer-map")) {
    expect(spec.bindings[mapping]).toMatchObject({
      widget: "offer-map", owner: "section", owns: ["answer_maps"], config: { use: "offer-map" },
    });
  } else {
    expect(spec.bindings[mapping]).toBeUndefined();
    expect(spec.pendingReasons?.[mapping]).toContain("offer-map");
  }
});

it("matches all eight contract keys to the real registry, including the keys awaiting an editor or validator", () => {
  const paths = {
    "K5b-05": "props.dyn.input_look.text_box", "K5b-04": "props.dyn.messages.if_not_answered",
    "K5a-18": "props.dyn.answer_motion.list_opens", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5a-19": "props.dyn.choice_look.dropdown_look", "K6a-01": "props.dyn.spacing.space_above_below",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
  };
  for (const [id, path] of Object.entries(paths)) expect(ALL_KEYS.find(key => key.id === id)).toMatchObject({ record: "part", path });
  for (const { id } of drawn) {
    const binding = spec.bindings[id];
    if (binding?.kind !== "scalar" || !binding.key.startsWith("K")) continue;
    expect(ALL_KEYS.find(key => key.id === binding.key)).toMatchObject({ record: binding.owner, path: binding.path });
  }
});

it("keeps the JSON and untouched defaults of every copied Dropdown", () => {
  let count = 0;
  for (const row of rows) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    for (const node of content.components.filter(part => engine.entryForNode(part) === entry.id)) {
      const original = JSON.stringify(node);
      const result = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
      expect(result).toMatchObject({ changed: false, paths: [] });
      expect(JSON.stringify(result.record)).toBe(original);
      count++;
    }
  }
  expect(count).toBeGreaterThan(0);
});

it.each(types)("writes just the touched setting on %s and validates it with its real section", type => {
  const { node, content, index } = example(type);
  expect(engine.entryForNode(node)).toBe(entry.id);
  const edits = [
    { label: "Text in the box", input: "Centre", path: "props.dyn.input_look.text_box", dyn: { input_look: { text_box: "centre" } } },
    { label: "If it is not answered, say", input: "Pick your insurer.", path: "props.dyn.messages.if_not_answered",
      dyn: { messages: { if_not_answered: "Pick your insurer." } } },
    { label: "Space above and below (overrides the section gap)", input: "Small", path: "props.dyn.spacing.space_above_below",
      dyn: { spacing: { space_above_below: "s" } } },
  ];
  for (const { label, input, path, dyn } of edits) {
    const state = load(node, { live: true });
    const id = control(label);
    touch(state, id);
    const saved = collect(state, spec.bindings, key => key === id ? input : unexpected(key), unexpected);
    expect(saved).toEqual({ changed: true, paths: [path], record: { ...node, props: { ...node.props, dyn } } });
    content.components[index] = saved.record as LeadgenComponentNode;
    expect(validateSectionContent(content).errors, label).toEqual([]);
  }
  const state = load(node, { live: true });
  touch(state, control("Save the answer as"));
  touch(state, control("Name in reports"));
  expect(collect(state, spec.bindings, unexpected, unexpected)).toEqual({ record: node, changed: false, paths: [] });
});

beforeAll(() => {
  // Mount the production controls and Studio handlers for this entry only.
  const render = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry.id] }));
});
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

let studioScript: Script;
function openStudio({ row, node, content }: ReturnType<typeof example>) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Insurer", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose an insurer", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
  }, "", false, 0, false, [], { sectionPublicId: row.public_id, quoteId: null, live: true });
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' + data + '</script>');
  if (!studioScript) {
    const beforePaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
    expect(beforePaint).toBeGreaterThan(0);
    studioScript = new Script(SECTION_STUDIO_SCRIPT.slice(0, beforePaint) +
      "return { select: selectComponent, collect: collectSection, api: inspectorApi }; }());");
  }
  const ui: {
    select(id: string): void;
    collect(): { content_json: string };
    api: {
      changes(): { path: string }[];
      seedNewPart(type: string): Record<string, unknown>;
      records(owner: string, provider: { label: string; read(): unknown }): void;
      collectOwners(): { owner: string; paths: string[]; record: { dyn: { toast: unknown; popups: Record<string, unknown> } } }[];
    };
  } = studioScript.runInNewContext({
    document, URL, URLSearchParams, fetch: async () => Response.json({}), setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { location: { search: "?inspector=2", href: "https://studio.test/" }, addEventListener() {} },
  });
  ui.select(node.question_id);
  const panel = document.querySelector('[data-insp-entry="' + entry.id + '"]')!;
  expect(panel.hidden).toBe(false);
  const field = (label: string, tab?: string) => panel.querySelector('[data-insp-control="' + control(label, tab) + '"]')!;
  function pick(label: string, option: string, tab?: string) {
    const button = field(label, tab).querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === option);
    expect(button, option).toBeDefined();
    button!.click();
  }
  return { ...ui, field, pick };
}

it.each(types)("seeds only new %s parts and saves a copy edit through the Studio collector", type => {
  const copy = example(type);
  const ui = openStudio(copy);
  expect(ui.api.seedNewPart(type)).toMatchObject({ dyn: { input_look: { text_box: "left" } } });
  const before = JSON.stringify(copy.content);
  expect(ui.collect().content_json).toBe(before);
  expect(ui.api.changes()).toEqual([]);
  const input = ui.field("Placeholder").querySelector("[data-insp-input]")!;
  expect(input.value).toBe(copy.node.props?.placeholder);
  input.value = "Choose a company";
  input.fire("input");
  const saved = JSON.parse(ui.collect().content_json);
  copy.content.components[copy.index] = { ...copy.node, props: { ...copy.node.props, placeholder: "Choose a company" } };
  expect(saved).toEqual(copy.content);
  expect(ui.api.changes().map(change => change.path)).toEqual(["props.placeholder"]);
  expect(validateSectionContent(saved).errors).toEqual([]);
}, 15_000);

it("returns corners to the funnel default and preserves a custom box height", () => {
  const copy = example();
  const size = { height: { custom_px: 56 } };
  copy.node.design_overrides = { size, corners: "pill", border_color: "brand" };
  const ui = openStudio(copy);
  expect(ui.field("Box height").querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(ui.collect().content_json).toBe(JSON.stringify(copy.content));
  ui.pick("Corners", "Funnel default", "Style");
  copy.content.components[copy.index] = { ...copy.node, design_overrides: { size, border_color: "brand" } };
  const saved = JSON.parse(ui.collect().content_json);
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
}, 15_000);

it("shows the question label again by removing the last choice_look field and keeps its required message", () => {
  const copy = example();
  const messages = { if_not_answered: "Choose an insurer first." };
  copy.node.props = { ...copy.node.props, dyn: { messages, choice_look: { label: "hidden" } } };
  const ui = openStudio(copy);
  const picker = ui.field("Question label on the page").querySelector('[data-l2="look-label"]')!;
  expect(picker.value).toBe("hidden");
  picker.value = "";
  picker.fire("change");
  copy.content.components[copy.index] = { ...copy.node, props: { ...copy.node.props, dyn: { messages } } };
  const saved = JSON.parse(ui.collect().content_json);
  expect(saved).toEqual(copy.content);
  expect(validateSectionContent(saved).errors).toEqual([]);
}, 15_000);

it("collects a timed move and its delay together, and validates routing only with its mode", () => {
  const copy = example();
  const ui = openStudio(copy);
  const mode = ui.field("After an answer").querySelector('[data-l2="after-then"]')!;
  mode.value = "move_after";
  mode.fire("change");
  const saved = JSON.parse(ui.collect().content_json);
  expect(saved.components[copy.index]).toEqual({ ...copy.node, props: { ...copy.node.props, dyn: {
    after_answer: { then: "move_after", delay_ms: 700 },
  } } });
  expect(validateSectionContent(saved).errors).toEqual([]);
  const go_to = { [String(copy.node.choices![0]!.value)]: "next-screen" };
  const action = saved.components[copy.index].props.dyn;
  action.after_answer = { then: "go_to", go_to };
  expect(validateSectionContent(saved).errors).toEqual([]);
  for (const incomplete of [{ go_to }, { then: "move_after" }, { delay_ms: 700 }, { popup: "screen" }]) {
    action.after_answer = incomplete;
    expect(validateSectionContent(saved).errors).toContainEqual(expect.objectContaining({ code: "invalid_after_answer" }));
  }
}, 15_000);

it("saves all four message appearance controls to the assigned theme and leaves the section byte-identical", () => {
  const copy = example();
  const ui = openStudio(copy);
  const theme = { id: "test-theme", dyn: { toast: { appear: "fade_up" }, popups: { backdrop: 60 } } };
  ui.api.records("theme", { label: "Saved theme", read: () => theme });
  expect(ui.api.collectOwners()).toEqual([]);
  ui.pick("Message look", "Outline");
  ui.pick("Corners", "Square", "Action");
  ui.pick("Where it shows", "Bottom of the screen");
  const duration = ui.field("Stays for").querySelector("[data-insp-input]")!;
  duration.value = "3.5";
  duration.fire("input");
  const edits = ui.api.collectOwners();
  expect(edits).toHaveLength(1);
  expect(edits[0]).toMatchObject({
    owner: "theme", paths: ["dyn.popups.toast_seconds", "dyn.toast.corner", "dyn.toast.place", "dyn.toast.style"],
    record: { ...theme, dyn: { toast: { appear: "fade_up", style: "outline", corner: "square", place: "bottom" },
      popups: { backdrop: 60, toast_seconds: 3.5 } } },
  });
  expect(validateToast(edits[0]!.record.dyn.toast)).toEqual([]);
  expect(popupsThemeGroup.validate(edits[0]!.record.dyn.popups)).toEqual([]);
  expect(ui.collect().content_json).toBe(copy.row.content_json);
}, 15_000);
