import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec as button } from "../src/admin/leadgen/inspector/spec/parts-button";
import { QUESTION_TILES, spec as questions } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { VALUE_ANCHOR_SUFFIX } from "../src/admin/leadgen/inspector/value-fields";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const grid = "part-question-group";
const contact = "part-contact";
const remaining = {
  [grid]: ["questions-in-this-group", "per-question", "show-how-many-when", "saved-looks", "height", "side-by-side-with-the-next-part",
    "when-the-answer-is-wrong", "then-go-to", "message-when-the-answer-is-valid"],
  [contact]: ["group-tools", "saved-looks", "height", "side-by-side-with-the-next-part", "when-the-answer-is-wrong", "name-in-reports"],
};
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = existsSync(liveCopy) ? liveCopy : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] = JSON.parse(readFileSync(fixture, "utf8"));
const section43 = rows.find(row => row.id === 43)!;

function idFor(entry: string, leaf: string) {
  const matches = engine.allControlsOf([entry]).filter(id => id.endsWith("/" + leaf));
  expect(matches, `${entry} / ${leaf}`).toHaveLength(1);
  return matches[0]!;
}

function copiedContact() {
  const content: LeadgenSectionContent = JSON.parse(section43.content_json);
  const node = content.components.find(part => part.type === "Stack")!;
  expect(node.children?.map(child => child.type)).toEqual(QUESTION_TILES.find(tile => tile.entryId === contact)!.childTypes);
  return { content, node };
}

function starterGrid() {
  // W0 contains no QuestionGrid. Use the tile's two independent questions (insertQuestionsOnOneScreen).
  const tile = QUESTION_TILES.find(item => item.entryId === grid)!;
  expect(tile.defaultType).toBe("QuestionGrid");
  expect(tile.childTypes).toEqual(["TwoButtonYesNo", "TwoButtonYesNo"]);
  const node: LeadgenComponentNode = {
    type: "QuestionGrid", question_id: "grid",
    children: tile.childTypes!.map((type, i) => {
      if (type !== "TwoButtonYesNo") throw new Error(`Unexpected starter child ${type}`);
      return { type, question_id: "q" + i, internal_field: "answer" + (i + 1), props: { label: "Question " + (i + 1) } };
    }),
  };
  return { content: { components: [node] }, node };
}

it("accounts for every control of all 21 entries once and passes conformance on the copied sections", () => {
  const specs = [button, questions];
  const entries = specs.flatMap(spec => spec.entries);
  expect(new Set(entries).size).toBe(21);
  for (const spec of specs) {
    const claimed = Object.entries(spec.bindings).flatMap(([id, binding]) => {
      if (binding.kind !== "widget") return [id];
      expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
      return [id, ...binding.covers.filter(covered => covered !== id)];
    });
    expect([...claimed, ...spec.pending].sort()).toEqual(engine.allControlsOf(spec.entries).sort());
    expect(Object.keys(spec.pendingReasons ?? {}).sort()).toEqual([...spec.pending].sort());
  }
  const problems = checkConformance({
    catalogue: CATALOGUE.filter(entry => entries.includes(entry.id)), specs, keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: rows,
  });
  expect(problems, formatProblems(problems)).toEqual([]);
});

// X7 / ruling C-30 ("+ Value" beside every visitor text box): a part whose panel has no value store draws one hidden
// "Values from answers" store row (data-insp-values-anchor) after its Content rows. The order on the screen is locked in inspector-engine-render.
// The question group's visitor texts need that store; the contact group draws none.
function withValueStore(entry: string, ids: readonly string[]): string[] {
  const split = ids.findIndex(id => !id.startsWith(entry + "/content/"));
  return [...ids.slice(0, split), entry + VALUE_ANCHOR_SUFFIX, ...ids.slice(split)];
}
function expectHiddenValueStore(rows: readonly MiniNode[], entry: string): void {
  const stores = rows.filter(row => row.hasAttribute("data-insp-values-anchor"));
  expect(stores.map(row => row.getAttribute("data-insp-control"))).toEqual([entry + VALUE_ANCHOR_SUFFIX]);
  expect(stores[0]!.hidden).toBe(true);
  expect(stores[0]!.querySelector('[data-insp-widget-slot="values"]')).not.toBeNull();
}

it.each([[grid, 32, true], [contact, 25, false]] as const)("draws all %s controls and explains pending rows", (entry, count, valueStore) => {
  const ids = engine.allControlsOf([entry]);
  const html = engine.renderInspectorV2({ live: false, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const fields = miniDocument(html).querySelectorAll("[data-insp-control]");
  expect(ids).toHaveLength(count);
  // Every control once; inspector-engine-render checks their order.
  expect(fields.map(field => field.getAttribute("data-insp-control")).sort()).toEqual([...(valueStore ? withValueStore(entry, ids) : ids)].sort());
  if (valueStore) expectHiddenValueStore(fields, entry);
  else expect(fields.filter(field => field.hasAttribute("data-insp-values-anchor"))).toEqual([]);
  const pending = questions.pending.filter(id => ids.includes(id));
  for (const id of pending) expect(remaining[entry]).toContain(id.split("/").at(-1));
  expect(fields.filter(field => field.hasAttribute("data-insp-pending")).map(field => field.getAttribute("data-insp-control"))).toEqual(pending);
  for (const id of pending) {
    const reason = questions.pendingReasons?.[id];
    if (entry === contact && id === idFor(contact, "name-in-reports")) expect(reason).toContain("Contact routing");
    else expect(reason, id).toMatch(/^NEEDS: \S/);
  }
  for (const id of ids) {
    const binding = questions.bindings[id];
    if (binding?.kind === "scalar" && !binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key), id).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (binding?.kind === "scalar" && binding.valueMap) {
      const mapped = binding.valueMap.map(item => item.option);
      expect(new Set(mapped).size, id).toBe(mapped.length);
    }
  }
});

it("checks all dependency key paths, section-owned offer maps and the per-question identity contract", () => {
  const paths = {
    "K5b-32": "props.dyn.group_look.look", "K5b-33": "props.dyn.group_look.line_between_questions",
    "K7b-02": "props.dyn.motion.hidden_question_appears", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5b-04": "props.dyn.messages.if_not_answered", "K5a-20": "props.dyn.after_answer.message_valid",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then", "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  expect(questions.bindings[idFor(grid, "where-the-answer-goes")]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"] });
  expect(questions.bindings[idFor(grid, "must-be-answered-only-when")]).toMatchObject({
    widget: "rules", config: { use: "required-when" }, owns: ["props.requiredWhen"],
  });
  const { node } = starterGrid();
  const state = load(node, { live: false });
  for (const leaf of ["save-the-answer-as", "must-be-answered"]) {
    const id = idFor(grid, leaf);
    expect(questions.bindings[id]).toEqual({
      kind: "readonly", source: "computed", describe: "Each question has its own — set it in Questions in this group",
    });
    touch(state, id);
  }
  const unexpected = (id: string): never => { throw new Error(`Unexpected edit of ${id}`); };
  expect(collect(state, questions.bindings, unexpected, unexpected)).toEqual({ changed: false, record: node, paths: [] });
});

it("validates and projects the closing sweep’s scalar choices with the visitor option groups", () => {
  const cases = [
    ["part-name", "layout", "NameFieldsGroup"],
    ["part-car", "when-an-answer-is-picked", "ButtonAnswerGroup"],
    ["part-multi-select", "when-an-answer-is-picked", "MultiChoiceCardGroup"],
    ["part-number", "live-line-look", "NumberInputQuestion"],
    ["part-number", "when-the-live-line-appears", "NumberInputQuestion"],
    ["part-date", "when-the-live-line-appears", "DateQuestion"],
  ] as const;
  for (const [entry, leaf, type] of cases) {
    const id = idFor(entry, leaf);
    const binding = questions.bindings[id];
    if (binding?.kind !== "scalar" || !binding.valueMap?.length) throw new Error("Missing choices on " + id);
    const [, , groupKey, field] = binding.path.split(".");
    if (!groupKey || !field) throw new Error("Missing option group or field on " + id);
    const group = dynOptionGroups().find(item => item.key === groupKey)!;
    for (const { stored } of binding.valueMap) {
      const value = { ...(groupKey === "live_line" && { live_line_under: { line: "Feedback" } }), [field]: stored };
      const node = { type, props: { dyn: { [groupKey]: value } } };
      expect(group.validate(value, node), id).toEqual([]);
      expect(group.project(value, node), id).toMatchObject({ [field]: stored });
    }
  }
});

type Inspector = {
  studio: { select(id: string): void; selected(): LeadgenComponentNode };
  populate(entry: string, node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
};

function openPart(entry: string, content: LeadgenSectionContent, node: LeadgenComponentNode) {
  const view: StudioSectionView = {
    public_id: section43.public_id, section_name: "Questions", status: "active", activity: "quote_funnel",
    vertical: "finance", headline_text: "Questions", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const render = engine.renderInspectorV2;
  const limited = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view, {
      status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
    }, "", false, 0, false, [], { live: true, sectionPublicId: view.public_id, quoteId: null });
  } finally { limited.mockRestore(); }
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const api: Inspector = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + "\nreturn inspectorApi; }());", {
    document, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(), fetch: async () => Response.json({}),
    window: { location: { search: "?inspector=2", href: "https://studio.test/?inspector=2" }, addEventListener() {} },
  });
  api.studio.select(node.question_id);
  const selected = api.studio.selected();
  // Section 43 stores the same Stack shape that the layout tile can create. Open its Contact view explicitly.
  if (entry === contact) api.populate(contact, selected);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  const field = (leaf: string) => panel.querySelector(`[data-insp-control="${idFor(entry, leaf)}"]`)!;
  return { api, field, save: () => api.collect(selected) };
}

it.each([
  [grid, "Label left, answer right", "label_left_right"], [grid, "Label above", "label_above"], [grid, "2 per row", "two_per_row"],
  [contact, "Labels above", "label_above"], [contact, "Labels inside", "labels_inside"], [contact, "Underline", "underline"],
] as const)("round-trips %s untouched and saves only the %s look", (entry, option, stored) => {
  const { content, node } = entry === grid ? starterGrid() : copiedContact();
  // P04 H4 (integration brief step 20): a saved three-box Contact Stack reopens as Contact.
  expect(engine.entryForNode(node)).toBe(entry === grid ? grid : contact);
  expect(validateSectionContent(content).errors).toEqual([]);
  const original = entry === contact ? section43.content_json : JSON.stringify(content);
  const ui = openPart(entry, content, node);
  const untouched = ui.save();
  expect(untouched.changed).toBe(false);
  const index = content.components.indexOf(node);
  content.components[index] = untouched.record;
  expect(JSON.stringify(content)).toBe(original);
  expect(ui.api.changes()).toEqual([]);
  const seeds = ui.api.seedNewPart(node.type);
  expect(seeds).not.toHaveProperty("dyn.group_look.look");
  if (entry === grid) expect(seeds).toMatchObject({ dyn: { group_look: { line_between_questions: true }, motion: { hidden_question_appears: "slide_down" } } });
  const look = ui.field("look");
  look.querySelector(`[data-insp-option="${option}"]`)!.click();
  const saved = ui.save();
  expect(saved.changed).toBe(true);
  expect(ui.api.changes().map(change => change.path)).toEqual(["props.dyn.group_look.look"]);
  expect(saved.record).toEqual({ ...node, props: { ...node.props, dyn: { group_look: { look: stored } } } });
  content.components[index] = saved.record;
  expect(validateSectionContent(content).errors).toEqual([]);
});

it.each([[grid, "space-between-questions"], [contact, "space-between-boxes"]] as const)(
  "restores the inherited gap on %s without changing another part property", (entry, gap) => {
    const { content, node } = entry === grid ? starterGrid() : copiedContact();
    node.props = { ...node.props, gap: "l", dyn: { group_look: { look: "label_above" } } };
    const ui = openPart(entry, content, node);
    ui.field(gap).querySelector('[data-insp-option="Medium"]')!.click();
    const saved = ui.save();
    expect(saved.record.props).toEqual({ dyn: { group_look: { look: "label_above" } } });
    expect(ui.api.changes().map(change => change.path)).toEqual(["props.gap"]);
    expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  },
);

it("preserves sibling motion and message settings when editing grid reveal, dividers and the after-answer mode", () => {
  const { content, node } = starterGrid();
  const message = { text: "Thanks {{v:s1}}", spans: { s1: { var: "answer:answer1" } } };
  node.props = { dyn: {
    motion: { loop: "pulse" }, group_look: { look: "label_above" },
    after_answer: { then: "go_to", go_to: { "*": "review" }, message_valid: message },
  } };
  expect(validateSectionContent(content).errors).toEqual([]);
  const ui = openPart(grid, content, node);
  ui.field("when-a-hidden-question-appears").querySelector('[data-insp-option="Fade"]')!.click();
  const line = ui.field("line-between-questions").querySelector("input")!;
  line.checked = true;
  line.fire("change");
  const mode = ui.field("after-the-answer").querySelector('[data-l2="after-then"]')!;
  expect(mode.value).toBe("go_to");
  mode.value = "";
  mode.fire("change");
  const saved = ui.save();
  expect(saved.record.props?.dyn).toEqual({
    motion: { loop: "pulse", hidden_question_appears: "fade" }, group_look: { look: "label_above", line_between_questions: true },
    after_answer: { message_valid: message },
  });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});

it("clears a Contact reveal and its delay together while keeping limits and each child", () => {
  const { content, node } = copiedContact();
  node.props = { dyn: { limit: { reveal: "one_by_one", gap_s: 0.8, max: 3 } } };
  const ui = openPart(contact, content, node);
  const list = ui.field("boxes-in-this-group").querySelectorAll("li");
  expect(list).toHaveLength(node.children!.length);
  const reveal = ui.field("boxes-come-in").querySelector("#lg-l3-limit-reveal")!;
  expect(reveal.value).toBe("one_by_one");
  reveal.value = "all";
  reveal.fire("change");
  const saved = ui.save();
  expect(saved.record).toEqual({ ...node, props: { dyn: { limit: { max: 3 } } } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  list[1]!.querySelector("button")!.click();
  expect(ui.api.studio.selected().question_id).toBe(node.children![1]!.question_id);
});

it("edits the Contact visibility rule through its second catalogue row with one conditional writer", () => {
  const { content, node } = copiedContact();
  const email = node.children!.find(child => child.type === "EmailInputQuestion")!;
  node.conditional = { when: email.internal_field!, op: "eq", value: "first" };
  const ui = openPart(contact, content, node);
  const primary = ui.field("show-when");
  const mirror = ui.field("show-this-group-when");
  expect(mirror.getAttribute("data-insp-covered-by")).toBe(primary.getAttribute("data-insp-control"));
  const op = mirror.querySelector('select[aria-label="Condition operator"]')!;
  expect(op.value).toBe("eq");
  op.value = "neq";
  op.fire("change");
  const saved = ui.save();
  expect(primary.querySelector('[data-inspector-cond="op"]')!.value).toBe("neq");
  expect(ui.api.changes().map(change => change.path)).toEqual(["conditional"]);
  expect(saved.record).toEqual({ ...node, conditional: { ...node.conditional, op: "neq" } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});
