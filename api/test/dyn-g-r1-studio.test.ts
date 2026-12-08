import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// N-4 / N-16 in the Studio: the operator picks the list or unit format for a
// picked value, then types only the joining word or the spelling of each unit.
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([{ register: registerL1StudioGroups }]);
});
afterEach(__resetDynamicRegistryForTests);

// The real routes give a multi-choice answer as text; only the answer list marks it
// multiChoice (test/dyn-g-r9-list-formats.test.ts drives both routes).
const barriers = { id: "answer:barriers", label: "Physical barriers", valueType: "text" };
const unit = { id: "ready:unitlabel_weight_kg", label: "Current weight · unit chosen", valueType: "text" };
const pageUrl = { id: "ready:page_url", label: "Page address", valueType: "text" };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
type Part = { type: string; props: Record<string, unknown> };

function islandFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  if (start < 0) throw new Error("Missing Studio function " + name);
  const line = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (line.endsWith("}")) return line;
  return SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n  }", start) + 4);
}

function studio() {
  const document = miniDocument(`<body><main id="editor" data-lg-quote-id="17">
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
  const fetch = vi.fn(async (url: string) => {
    // The quote's Variables tab catalogue lists each unit-chosen value with its unit names.
    if (url === "/api/admin/leadgen/dyn/l1/variables?quote_id=17") {
      return new Response(JSON.stringify({ ready: [{ ...unit, group: "Ready-made", choices: [
        { label: "kg", value: "kg" }, { label: "lbs", value: "lbs" },
      ] }] }));
    }
    if (url === "/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=17") {
      return new Response(JSON.stringify({ groups: [{ group: "Answers", items: [{ ...barriers, multiChoice: true }] }] }));
    }
    return new Response(JSON.stringify({ groups: [
      { group: "Answers", items: [barriers] }, { group: "Ready-made", items: [unit, pageUrl] },
    ] }));
  });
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
  return {
    field, fetch,
    select(node: Part) {
      selected = node;
      controls.populateDynGroups(node, "content");
      field.value = controls.inspectorFieldValue(node, "text") ?? "";
    },
    async pick(name: string) {
      find(`[data-dyn-var-target="${field.id}"]`).click();
      await settle();
      const choice = find("#lg-dyn-var-picker").querySelectorAll("[data-dyn-var-list] button").find(b => b.textContent === name);
      expect(choice, name).toBeDefined();
      choice!.click();
      await settle();
    },
    row: (id: string) => find(`[data-dyn-group="vars"] [data-l1-span="${id}"]`),
    save: () => controls.collectDynGroups(selected),
  };
}

function visitorText(node: Part, answers: Record<string, unknown>, ready: Record<string, unknown> = {}) {
  const window = { __LG_DYN_READY__: ready } as Record<string, unknown>;
  const runtime = runInNewContext(LG_DYN_ENGINE_JS + "\n" + LG_DYN_PACKS.l1!.js + "\nwindow.__LG_DYN__", {
    window, document: miniDocument("<html lang='en-US'><body></body></html>"), HTMLElement: MiniNode, CSS: { escape: String },
  });
  const question = { type: "MultiChoiceCardGroup", question_id: "q_barriers", question_key: "barriers", internal_field: "barriers",
    props: {}, choices: [{ value: "knee_pain", label: "knees" }, { value: "back_pain", label: "back" }, { value: "joint_pain", label: "joints" }] };
  runtime.c("boot", { config: { quote_id: "q", sections: [{ components: [question] }] }, answers: () => answers, current: () => 0, sectionEl: () => null });
  // The public projection moves the part's saved props.dyn to its dyn field.
  return runtime.c("formatText", String(node.props.text), { dyn: node.props.dyn }) as string;
}

it("saves the list style and the typed joining word, and the visitor sees the joined words", async () => {
  const ui = studio();
  const node: Part = { type: "TextBlock", props: { text: "Gentle on your " } };
  ui.select(node);
  await ui.pick(barriers.label);
  const row = ui.row("s1");
  const select = row.querySelector("select")!;
  expect(select.querySelectorAll("option").map(option => option.textContent)).toEqual(expect.arrayContaining(["A, B and C", "A and B and C"]));
  select.value = "list_each";
  select.fire("change");
  const joiner = row.querySelector("[data-l1-joiner]")!;
  expect(joiner.value).toBe(" and ");
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: barriers.id, format: "list_each" } } } });
  const answers = { barriers: ["knee_pain", "back_pain", "joint_pain"] };
  expect(visitorText(node, answers)).toBe("Gentle on your knees and back and joints");

  joiner.value = "、";
  joiner.fire("input");
  ui.save();
  const saved = { vars: { spans: { s1: { var: barriers.id, format: "list_each:、" } } } };
  expect(node.props.dyn).toEqual(saved);
  expect(varsOption.validate(saved.vars, {})).toEqual([]);
  expect(visitorText(node, answers)).toBe("Gentle on your knees、back、joints");

  // Reopening the part shows the saved word.
  ui.select(node);
  await settle();
  expect(ui.row("s1").querySelector("select")!.value).toBe("list_each");
  expect(ui.row("s1").querySelector("[data-l1-joiner]")!.value).toBe("、");
});

it("lists each unit name of the picked unit-chosen value and saves only changed spellings", async () => {
  const ui = studio();
  const node: Part = { type: "TextBlock", props: { text: "Unit: " } };
  ui.select(node);
  await ui.pick(unit.label);
  const select = ui.row("s1").querySelector("select")!;
  expect(select.querySelectorAll("option").map(option => option.value)).toContain("unit_label");
  select.value = "unit_label";
  select.fire("change");
  await settle();
  const inputs = ui.row("s1").querySelectorAll("[data-l1-unit]");
  expect(inputs.map(input => [input.getAttribute("data-l1-unit"), input.value])).toEqual([["kg", "kg"], ["lbs", "lbs"]]);
  inputs[1]!.value = "lb";
  inputs[1]!.fire("input");
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: unit.id, format: "unit_label:lbs=lb" } } } });
  expect(visitorText(node, {}, { [unit.id]: "lbs" })).toBe("Unit: lb");
  expect(visitorText(node, {}, { [unit.id]: "kg" })).toBe("Unit: kg");

  // A save while the unit names load keeps the saved spelling.
  ui.select(node);
  ui.save();
  expect(node.props.dyn).toEqual({ vars: { spans: { s1: { var: unit.id, format: "unit_label:lbs=lb" } } } });
  await settle();
  expect(ui.row("s1").querySelectorAll("[data-l1-unit]").map(input => input.value)).toEqual(["kg", "lb"]);
});

it("offers the unit spelling only for a unit-chosen value", async () => {
  const ui = studio();
  ui.select({ type: "TextBlock", props: { text: "Page " } });
  await ui.pick(pageUrl.label);
  expect(ui.row("s1").querySelector("select")!.querySelectorAll("option").map(option => option.value)).not.toContain("unit_label");
});
