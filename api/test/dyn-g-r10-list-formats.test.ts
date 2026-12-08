import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// R10 (class sweep of R9). The after-answer message picker and the Visual
// format picker read the quote's REAL variable routes: a multi-choice answer
// arrives as valueType "text" (multiChoice only on the L1 answer list), and
// both pickers must still offer the list formats for it.
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1, l2, l6]);
});
afterEach(__resetDynamicRegistryForTests);

const LIST_LABELS = ["A, B and C", "A and B and C"];
const stressChoices = [{ value: "crave", label: "Cravings" }, { value: "anx", label: "Anxiety" }, { value: "mood", label: "Low mood" }];
const stress = { type: "MultiChoiceCardGroup", question_key: "stress", internal_field: "stress",
  props: { label: "What stresses you?" }, choices: stressChoices };
const keyless = { type: "MultiChoiceCardGroup", question_id: "stress2", internal_field: "stress_two",
  props: { label: "What else?" }, choices: stressChoices };
const goal = { type: "ButtonAnswerGroup", question_key: "goal", internal_field: "goal",
  props: { label: "Your goal?" }, choices: [{ value: "lose", label: "Lose weight" }, { value: "fit", label: "Get fit" }] };
const QUESTIONS = [stress, keyless, goal];
const answerList = "/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=1";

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

// Every request goes to the real admin routes over the real D1 rows.
// `failing` makes one URL answer 500, as a dropped request would.
function realFetch(failing?: string) {
  const bindings = placedQuestions();
  return vi.fn(async (url: string) => url === failing ? new Response("{}", { status: 500 }) : admin.request(url, {}, bindings));
}

async function settle() {
  for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve));
}

const labels = (select: MiniNode) => select.querySelectorAll("option").map(option => option.textContent);

function choose(select: MiniNode, value: string) {
  select.value = value;
  select.fire("input");
  select.fire("change");
}

type Message = { text: string; spans?: Record<string, VarSpan> };
type Question = { type: string; choices: { value: string; label: string }[];
  props: { dyn?: { after_answer?: { then: string; messages?: Record<string, Message> } } } };
type Inspector = { populate(node: Question, root: MiniNode): void; collect(node: Question, root: MiniNode): void };

function afterAnswer(ref: string, failing?: string) {
  const fetch = realFetch(failing);
  const group = dynInspectorGroups().find(candidate => candidate.key === "after_answer")!;
  const document = miniDocument(`<body><main data-lg-quote-id="1"><div id="block">${group.html()}</div></main></body>`);
  const root = document.getElementById("block")!;
  const register = vi.fn<(key: string, inspector: Inspector) => void>();
  runInNewContext(group.script, {
    window: { __LG_STUDIO_DYN__: { group: register }, location: { search: "" } }, document, fetch,
    state: { continue_mode: "button" }, setContinueMode: vi.fn(), URLSearchParams, Event,
  });
  const inspector = register.mock.calls[0]![1];
  const node: Question = { type: "ButtonAnswerGroup", choices: goal.choices, props: { dyn: { after_answer: {
    then: "message_stay", messages: { lose: { text: "You picked {{v:s1}}", spans: { s1: { var: ref } } } },
  } } } };
  inspector.populate(node, root);
  const select = async () => {
    await vi.waitFor(() => expect(root.querySelector('select[data-l2-message-format="s1"]')).toBeTruthy());
    await settle();
    return root.querySelector('select[data-l2-message-format="s1"]')!;
  };
  return { fetch, node, select, collect: () => inspector.collect(node, root) };
}

type Visual = { type: "Visual"; props: VisualProps & { dyn?: { vars?: { spans: Record<string, VarSpan> } } } };
type VisualGroup = { populate(node: Visual, root: MiniNode): void; collect(node: Visual, root: MiniNode): void };

function visual(ref: string, failing?: string) {
  const fetch = realFetch(failing);
  const group = dynInspectorGroups().find(candidate => candidate.key === "l6_visual")!;
  const document = miniDocument(`<body><main id="lg-section-editor" data-lg-quote-id="1">
    <div id="lg-studio-inspector">${studioDynInspectorPanels().content}</div></main></body>`);
  const root = document.querySelector('[data-dyn-group="l6_visual"]')!;
  const handlers = new Map<string, VisualGroup>();
  runInNewContext(group.script, {
    document, window: { __LG_STUDIO_DYN__: { group: (key: string, impl: VisualGroup) => handlers.set(key, impl) } }, Event, fetch,
  });
  const inspector = handlers.get("l6_visual")!;
  const base = defaultVisualProps("line");
  const node: Visual = { type: "Visual", props: { ...base, fill: { ...base.fill, messages: ["You picked {{v:s1}}"] },
    dyn: { vars: { spans: { s1: { var: ref } } } } } };
  root.hidden = false;
  inspector.populate(node, root);
  // The format choice re-dispatches input on the message field (a native method mini-dom lacks).
  const message = document.getElementById("lg-l6-message-1")!;
  Object.assign(message, { dispatchEvent: (event: Event) => !message.fire(event.type).defaultPrevented });
  const select = async () => {
    await vi.waitFor(() => expect(document.getElementById("lg-l6-message-1-format-s1")).toBeTruthy());
    await settle();
    return document.getElementById("lg-l6-message-1-format-s1")!;
  };
  return { fetch, node, select, collect: () => inspector.collect(node, root) };
}

it("the real routes give a multi-choice answer as text, and only the answer list marks it multiChoice", async () => {
  const fetch = realFetch();
  const shared = await (await fetch("/api/admin/leadgen/dyn/variables?quote_id=1")).json() as
    { groups: { items: { id: string; valueType: string; multiChoice?: boolean }[] }[] };
  const sharedItems = shared.groups.flatMap(group => group.items).filter(item => item.id.startsWith("answer:"));
  expect(sharedItems.map(({ id, valueType, multiChoice }) => [id, valueType, multiChoice])).toEqual([
    ["answer:stress", "text", undefined], ["answer:q_stress2", "text", undefined], ["answer:goal", "text", undefined],
  ]);
  const list = await (await fetch(answerList)).json() as { groups: { items: { id: string; multiChoice?: boolean }[] }[] };
  expect(Object.fromEntries(list.groups.flatMap(group => group.items).map(item => [item.id, item.multiChoice])))
    .toMatchObject({ "answer:stress": true, "answer:q_stress2": true, "answer:goal": undefined });
});

it.each([
  ["a keyed multi-choice answer", "answer:stress"],
  ["a multi-choice answer picked by its id", "answer:q_stress2"],
])("the after-answer message offers the list formats for %s and saves the pick", async (_which, ref) => {
  const ui = afterAnswer(ref);
  const select = await ui.select();
  expect(labels(select)).toEqual(expect.arrayContaining(LIST_LABELS));
  expect(ui.fetch.mock.calls.filter(([url]) => url === answerList)).toHaveLength(1);
  choose(select, "list_each");
  ui.collect();
  expect(ui.node.props.dyn!.after_answer!.messages!.lose).toEqual(
    { text: "You picked {{v:s1}}", spans: { s1: { var: ref, format: "list_each" } } });
});

it("the after-answer message does not offer the list formats for a single-choice answer", async () => {
  const offered = labels(await afterAnswer("answer:goal").select());
  expect(offered).toContain("As words");
  for (const label of LIST_LABELS) expect(offered).not.toContain(label);
});

it("the after-answer message keeps the shared formats when the answer list fails to load", async () => {
  const offered = labels(await afterAnswer("answer:stress", answerList).select());
  expect(offered).toContain("As words");
  for (const label of LIST_LABELS) expect(offered).not.toContain(label);
});

it.each([
  ["a keyed multi-choice answer", "answer:stress"],
  ["a multi-choice answer picked by its id", "answer:q_stress2"],
])("the Visual message format offers the list formats for %s and saves the pick", async (_which, ref) => {
  const ui = visual(ref);
  const select = await ui.select();
  expect(labels(select)).toEqual(expect.arrayContaining(LIST_LABELS));
  expect(ui.fetch.mock.calls.filter(([url]) => url === answerList)).toHaveLength(1);
  choose(select, "list");
  ui.collect();
  expect(ui.node.props.dyn!.vars!.spans.s1).toEqual({ var: ref, format: "list" });
});

it("the Visual message format does not offer the list formats for a single-choice answer", async () => {
  const offered = labels(await visual("answer:goal").select());
  expect(offered).toContain("As words");
  for (const label of LIST_LABELS) expect(offered).not.toContain(label);
});

it("the Visual message format keeps the shared formats when the answer list fails to load", async () => {
  const offered = labels(await visual("answer:stress", answerList).select());
  expect(offered).toContain("As words");
  for (const label of LIST_LABELS) expect(offered).not.toContain(label);
});
