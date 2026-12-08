import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { registerL1AdminRoutes } from "../src/admin/leadgen/dynamic/l1/variables-routes";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import admin from "../src/admin/router";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { mintPublicId } from "../src/leadgen/ids";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as foundation from "../src/public/leadgen/dynamic/f";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// Round-3 MAJOR-2 / MINOR-3. The Studio reads the quote's REAL variable routes:
// a multi-choice answer arrives there as valueType "text" with multiChoice, and
// the list formats must still be offered for it.
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, { register: registerL1AdminRoutes }, { register: registerL1StudioGroups }]);
});
afterEach(__resetDynamicRegistryForTests);

type Part = { type: string; props: Record<string, unknown> };
const LIST_LABELS = ["A, B and C", "A and B and C"];
const UNIT_MESSAGE = "Could not load the unit names. Saved spellings are kept.";
const stressChoices = [{ value: "crave", label: "Cravings" }, { value: "anx", label: "Anxiety" }, { value: "mood", label: "Low mood" }];
const stress = { type: "MultiChoiceCardGroup", question_key: "stress", internal_field: "stress",
  props: { label: "What stresses you?" }, choices: stressChoices };
const keyless = { type: "MultiChoiceCardGroup", question_id: "stress2", internal_field: "stress_two",
  props: { label: "What else?" }, choices: stressChoices };
const goal = { type: "ButtonAnswerGroup", question_key: "goal", internal_field: "goal",
  props: { label: "Your goal?" }, choices: [{ value: "lose", label: "Lose weight" }, { value: "fit", label: "Get fit" }] };
const weight = { type: "NumberInputQuestion", question_key: "weight", internal_field: "weight_kg", answer_type: "number",
  props: { label: "Current weight", dyn: { units: { pair: "kg_lbs" } } } };
const QUESTIONS = [stress, keyless, goal, weight];

function placedQuestions() {
  const sql = createDb("0084");
  onTestFinished(() => sql.close());
  sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Walk', 'quote_funnel', '[]')")
    .run(mintPublicId("quote"));
  sql.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (1, ?, 'Stress', 'quote_funnel', 'life', 'Stress', ?)")
    .run(mintPublicId("section"), JSON.stringify({ components: QUESTIONS }));
  sql.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 1)").run();
  return env(sql);
}

function islandFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  if (start < 0) throw new Error("Missing Studio function " + name);
  const line = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (line.endsWith("}")) return line;
  return SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n  }", start) + 4);
}

// Every catalogue request goes to the real admin routes over the real D1 rows.
// `failing` makes one URL answer 500, as a dropped request would.
function studio(failing?: string) {
  const bindings = placedQuestions();
  const document = miniDocument(`<body><main id="editor" data-lg-quote-id="1">
    <aside id="lg-studio-inspector"><div data-studio-panel="content">
      <textarea id="part-text" data-inspector-field="text"></textarea>${studioDynInspectorPanels().content}
    </div></aside></main></body>`);
  const find = (selector: string) => document.querySelector(selector)!;
  const field = find("#part-text");
  Object.assign(field, {
    type: "textarea", selectionStart: null, selectionEnd: null, getClientRects: () => [field.getBoundingClientRect()],
    insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      sibling.parentNode = field.parentNode;
      field.parentNode!.childNodes.splice(field.parentNode!.childNodes.indexOf(field) + 1, 0, sibling);
    },
    dispatchEvent: (event: Event) => field.fire(event.type),
  });
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    Object.assign(el, { insertAdjacentElement: (field as unknown as { insertAdjacentElement: unknown }).insertAdjacentElement });
    if (tag === "dialog") Object.assign(el, { showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open") });
    return el;
  };
  const fetch = vi.fn(async (url: string) => url === failing
    ? new Response("{}", { status: 500 })
    : admin.request(url, {}, bindings));
  class MutationObserver { observe() {} disconnect() {} }
  const state = { content: { components: [] } };
  let selected: Part | null = null;
  const studioFns = ["ensureObj", "setOrDelete", "cloneJson", "cleanupEmpty", "inspectorFieldValue", "collectInspectorField",
    "walkTree", "findRef", "findRefIn"];
  const controls = runInNewContext(studioFns.map(islandFunction).join("\n") + studioDynClient()!.script +
    "\n;({ populateDynGroups, collectDynGroups, inspectorFieldValue, collectInspectorField })", {
    document, window: { location: { search: "" } }, URLSearchParams, MutationObserver, Event, fetch, state, setTimeout,
    isContainerType: () => false, typeMeta: () => ({}),
    console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
    selectedNode: () => selected, currentInspectorTab: "content", markDirty: vi.fn(), afterModelChange: vi.fn(),
    inlineEditing: false, caretToEdge: () => {},
  }) as {
    populateDynGroups(node: Part | null, tab: string): void;
    collectDynGroups(node: Part | null): Record<string, unknown>;
    inspectorFieldValue(node: Part | null, field: string): string | undefined;
    collectInspectorField(input: MiniNode): void;
  };
  for (const type of ["input", "change"]) field.addEventListener(type, () => controls.collectInspectorField(field));
  const row = (id: string) => find(`[data-dyn-group="vars"] [data-l1-span="${id}"]`);
  return {
    bindings, fetch, row,
    select(node: Part) {
      selected = node;
      controls.populateDynGroups(node, "content");
      field.value = controls.inspectorFieldValue(node, "text") ?? "";
    },
    async pick(id: string) {
      // The picker shows the label the shared catalogue gives this answer.
      const listed = await (await admin.request("/api/admin/leadgen/dyn/variables?quote_id=1", {}, bindings)).json() as
        { groups: { items: { id: string; label: string }[] }[] };
      const label = listed.groups.flatMap(group => group.items).find(item => item.id === id)?.label;
      expect(label, id).toBeDefined();
      // A picker row reads "label" or "label \u00b7 example".
      const named = (b: MiniNode) => b.textContent === label || b.textContent.startsWith(label + " \u00b7 ");
      find(`[data-dyn-var-target="${field.id}"]`).click();
      await vi.waitFor(() => expect(find("#lg-dyn-var-picker").querySelectorAll("[data-dyn-var-list] button")
        .filter(named)).toHaveLength(1));
      find("#lg-dyn-var-picker").querySelectorAll("[data-dyn-var-list] button").find(named)!.click();
    },
    async options(id: string) {
      await vi.waitFor(() => expect(row(id)?.querySelector("select")).toBeTruthy());
      // The row is redrawn once every catalogue it reads has answered.
      for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve));
      return row(id).querySelector("select")!.querySelectorAll("option").map(option => option.textContent);
    },
    save: () => controls.collectDynGroups(selected),
  };
}

function visitorText(node: Part, answers: Record<string, unknown>) {
  const window = { __LG_DYN_READY__: {} } as Record<string, unknown>;
  const runtime = runInNewContext(LG_DYN_ENGINE_JS + "\n" + LG_DYN_PACKS.l1!.js + "\nwindow.__LG_DYN__", {
    window, document: miniDocument("<html lang='en-US'><body></body></html>"), HTMLElement: MiniNode, CSS: { escape: String },
  });
  runtime.c("boot", { config: { quote_id: "q", sections: [{ components: QUESTIONS }] }, answers: () => answers,
    current: () => 0, sectionEl: () => null });
  return runtime.c("formatText", String(node.props.text), { dyn: node.props.dyn }) as string;
}

it("the real variable list gives a multi-choice answer as text with multiChoice, never a choice type", async () => {
  const bindings = placedQuestions();
  const shared = await (await admin.request("/api/admin/leadgen/dyn/variables?quote_id=1", {}, bindings)).json() as
    { groups: { items: { id: string; valueType: string }[] }[] };
  const types = shared.groups.flatMap(group => group.items).filter(item => item.id === "answer:stress").map(item => item.valueType);
  expect(types).toEqual(["text"]);
  const l1 = await (await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=1", {}, bindings)).json() as
    { answers: { id: string; valueType: string; multiChoice?: boolean }[] };
  expect(l1.answers.filter(answer => answer.id === "answer:stress").map(({ valueType, multiChoice }) => [valueType, multiChoice]))
    .toEqual([["text", true]]);
});

it.each([
  ["a keyed multi-choice answer", "answer:stress", { stress: ["crave", "anx", "mood"] }],
  ["a multi-choice answer picked by its id", "answer:q_stress2", { stress_two: ["crave", "anx", "mood"] }],
])("offers the list formats for %s and the visitor sees the joined words", async (_which, ref, answers) => {
  const ui = studio();
  const node: Part = { type: "TextBlock", props: { text: "You picked " } };
  ui.select(node);
  await ui.pick(ref);
  expect(await ui.options("s1")).toEqual(expect.arrayContaining(LIST_LABELS));
  const select = ui.row("s1").querySelector("select")!;
  select.value = "list";
  select.fire("change");
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: ref, format: "list" } } } });
  expect(visitorText(node, answers)).toBe("You picked Cravings, Anxiety and Low mood");
});

it("does not offer the list formats for a single-choice answer", async () => {
  const ui = studio();
  ui.select({ type: "TextBlock", props: { text: "Goal " } });
  await ui.pick("answer:goal");
  const offered = await ui.options("s1");
  expect(offered).toContain("As is");
  for (const label of LIST_LABELS) expect(offered).not.toContain(label);
});

it("shows the event-plan message when the unit names fail to load, and keeps the saved spelling", async () => {
  const ui = studio("/api/admin/leadgen/dyn/l1/variables?quote_id=1");
  const ref = "ready:unitlabel_weight_kg";
  const node: Part = { type: "TextBlock", props: { text: "Unit {{v:s1}}", dyn: { vars: { spans: { s1: { var: ref, format: "unit_label:lbs=lb" } } } } } };
  ui.select(node);
  await vi.waitFor(() => expect(ui.row("s1")?.querySelector("p")?.textContent).toBe(UNIT_MESSAGE));
  expect(ui.row("s1").querySelectorAll("[data-l1-unit]")).toHaveLength(0);
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: ref, format: "unit_label:lbs=lb" } } } });
});
