// dynfunnel T8 (e): the selected part can be moved into a container on the same
// screen, or out of its container, keeping its id, settings, rules and text.
// Runs the SERVED Studio script (vm slice of the real page) on a real tree.
import { runInNewContext } from "node:vm";
import { describe, afterEach, beforeEach, expect, it } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb("0084");
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

function islandFunction(script: string, name: string): string {
  const start = script.indexOf("  function " + name + "(");
  if (start < 0) throw new Error("Missing Studio function " + name);
  const firstLine = script.slice(start, script.indexOf("\n", start));
  if (firstLine.endsWith("}")) return firstLine;
  return script.slice(start, script.indexOf("\n  }", start) + "\n  }".length);
}

const FUNCTIONS = [
  "trimStr", "cloneJson", "typeMeta", "isContainerType", "typeLabel", "walkTree", "findRefIn", "findRef",
  "isInSubtree", "subtreeMaxContainerDepth", "foldItemFor", "sayIfOpen", "moveNodeTo", "nodeRowId", "cleanupLayout", "clearNodeRow",
  "countRowMembersInList", "dissolveIfRemainder", "leaveRow",
  "moveIntoTargets", "moveIntoContainer", "moveOutOfContainer",
];

type Tree = { components: Array<Record<string, unknown>> };

async function studio(content: Tree) {
  const html = await page(db, "/admin/leadgen/sections/new");
  const document = miniDocument(html);
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const studioMeta = JSON.parse(document.getElementById("lg-studio-meta")!.textContent) as { max_depth: number };
  const sandbox = {
    state: { content: JSON.parse(JSON.stringify(content)) as Tree },
    studioMeta, MAX_DEPTH: studioMeta.max_depth, refusals: [] as string[], changes: 0,
  };
  runInNewContext([
    "function afterModelChange() { changes += 1; }",
    "function showRefusal(m) { refusals.push(m); }",
    ...FUNCTIONS.filter(name => script.includes(`  function ${name}(`)).map(name => islandFunction(script, name)),
  ].join("\n"), sandbox);
  return { html, document, sandbox, run: (expr: string) => runInNewContext(expr, sandbox) };
}

const height = {
  type: "NumberInputQuestion", question_id: "q_height", question_key: "height", internal_field: "height", answer_type: "number",
  props: { label: "Height", placeholder: "170", dyn: { choice_look: { label: "hidden" } } },
  conditional: { when: "goal", op: "eq", value: "lose" },
};
const goal = {
  type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum",
  choices: [{ label: "Lose weight", value: "lose", analytics_id: "lose" }, { label: "Keep fit", value: "keep", analytics_id: "keep" }],
};
// The save-time validator with every dynamic lane installed (the Studio page above is served without them).
function errors(content: Tree) {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  return validateSectionContent(content).errors;
}
const tree: Tree = {
  components: [
    goal,
    { type: "TextBlock", question_id: "q_title", props: { role: "heading", text: "Your body" } },
    height,
    { type: "CardPanel", question_id: "q_card", children: [
      { type: "TextBlock", question_id: "q_note", props: { role: "body", text: "We use this for your plan" } },
    ] },
    { type: "Stack", question_id: "q_stack", children: [] },
  ],
};

it("offers this screen's containers, then moves the part last into the picked one with its id, settings and rule", async () => {
  const s = await studio(tree);
  const targets = s.run("moveIntoTargets('q_height')") as Array<{ qid: string; label: string }>;
  expect(targets.map(t => t.qid)).toEqual(["q_card", "q_stack"]);
  const meta = s.sandbox.studioMeta as unknown as { types: Record<string, { label: string }> };
  expect(targets[0]!.label).toBe(`${meta.types.CardPanel!.label} 1: We use this for your plan`);
  expect(targets[1]!.label).toBe(`${meta.types.Stack!.label} 1`);

  expect(s.run("moveIntoContainer('q_height', 'q_card')")).toBe(true);
  const card = s.sandbox.state.content.components.find(n => n.question_id === "q_card")!;
  expect((card.children as unknown[]).map(n => (n as { question_id: string }).question_id)).toEqual(["q_note", "q_height"]);
  expect(JSON.stringify((card.children as unknown[])[1])).toBe(JSON.stringify(height));
  expect(s.sandbox.state.content.components.map(n => n.question_id)).toEqual(["q_goal", "q_title", "q_card", "q_stack"]);
  expect(s.sandbox.changes).toBe(1);
  expect(errors(tree)).toEqual([]);
  expect(errors(s.sandbox.state.content)).toEqual([]);

  // Already inside the card: it is not offered again, and an unoffered id is refused.
  expect((s.run("moveIntoTargets('q_height')") as Array<{ qid: string }>).map(t => t.qid)).toEqual(["q_stack"]);
  expect(s.run("moveIntoContainer('q_height', 'q_card')")).toBe(false);
  expect(s.run("moveIntoContainer('q_card', 'q_card')")).toBe(false);
  expect(s.sandbox.changes).toBe(1);
});

it("moves a part out of its container to right after it, unchanged", async () => {
  const nested: Tree = { components: [
    { type: "TextBlock", question_id: "q_title", props: { role: "heading", text: "Your body" } },
    { type: "CardPanel", question_id: "q_card", children: [
      { type: "Stack", question_id: "q_stack", children: [height] },
    ] },
    { type: "TextBlock", question_id: "q_end", props: { role: "body", text: "End" } },
  ] };
  const s = await studio(nested);
  expect(s.run("moveOutOfContainer('q_height')")).toBe(true);
  const card = s.sandbox.state.content.components[1]!;
  const kids = (card.children as Array<Record<string, unknown>>);
  expect(kids.map(n => n.question_id)).toEqual(["q_stack", "q_height"]);
  expect(JSON.stringify(kids[1])).toBe(JSON.stringify(height));
  expect(s.run("moveOutOfContainer('q_height')")).toBe(true);
  expect(s.sandbox.state.content.components.map(n => n.question_id)).toEqual(["q_title", "q_card", "q_height", "q_end"]);
  // At the top of the screen there is nothing to move out of.
  expect(s.run("moveOutOfContainer('q_height')")).toBe(false);
  expect(s.sandbox.changes).toBe(2);
});

it("never offers the part's own children or a container the depth limit refuses", async () => {
  const deep: Tree = { components: [
    { type: "Stack", question_id: "s1", children: [
      { type: "Stack", question_id: "s2", children: [
        { type: "Stack", question_id: "s3", children: [{ type: "Stack", question_id: "s4", children: [] }] },
      ] },
    ] },
    { type: "Stack", question_id: "t1", children: [{ type: "Stack", question_id: "t2", children: [] }] },
  ] };
  const s = await studio(deep);
  const ids = (expr: string) => (s.run(expr) as Array<{ qid: string }>).map(t => t.qid);
  // s2 holds two more levels: inside t1 it ends at the 4-level limit, inside t2 it would pass it.
  expect(ids("moveIntoTargets('s2')")).toEqual(["t1"]);
  expect(ids("moveIntoTargets('t1')")).toEqual(["s1", "s2"]);
  expect(s.sandbox.refusals).toEqual([]);
});

it("serves the two actions in the selected part's More menu", async () => {
  const s = await studio(tree);
  const panel = s.document.querySelector(".studio-outline-tools .builder-pop")!;
  const field = panel.querySelector("select[data-outline-move-into]")!;
  expect(field.getAttribute("aria-label")).toBe("Move into a group");
  expect(panel.querySelector('[data-outline-act="move-out"]')!.textContent).toBe("Move out of the group");
  const script = s.document.querySelectorAll("script").at(-1)!.textContent;
  expect(script).toContain("if (moveOutOfContainer(selectedQuestionId)) { selectComponent(selectedQuestionId); }");
  expect(script).toContain("if (moveIntoContainer(selectedQuestionId, into)) { selectComponent(selectedQuestionId); }");
});

it("fills the picker from the live tree and shows Move out only inside a container", async () => {
  const s = await studio(tree);
  const fill = islandFunction(s.document.querySelectorAll("script").at(-1)!.textContent, "updateMoveControls");
  const doc = s.document;
  runInNewContext(fill, Object.assign(s.sandbox, { document: doc }));
  const node = (id: string) => s.run(`findRef(${JSON.stringify(id)}).node`);
  const select = doc.querySelector("[data-studio-move-into]")!;
  (s.sandbox as unknown as { updateMoveControls(n: unknown): void }).updateMoveControls(node("q_height"));
  expect(select.querySelectorAll("option").map(o => o.getAttribute("value") ?? "")).toEqual(["", "q_card", "q_stack"]);
  expect(doc.querySelector("[data-studio-move-into-field]")!.hidden).toBe(false);
  expect(doc.querySelector('[data-studio-act="move-out"]')!.hidden).toBe(true);
  s.run("moveIntoContainer('q_height', 'q_stack')");
  (s.sandbox as unknown as { updateMoveControls(n: unknown): void }).updateMoveControls(node("q_height"));
  expect(select.querySelectorAll("option").map(o => o.getAttribute("value") ?? "")).toEqual(["", "q_card"]);
  expect(doc.querySelector('[data-studio-act="move-out"]')!.hidden).toBe(false);
});

describe("B174: a part moved into a Fold-out folds with it", () => {
  const words = (id: string, text = id) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const item = (id: string) => ({ type: "Stack", question_id: id, children: [words(id + "_title"), words(id + "_body")] });
  const fold = (...children: object[]) => ({ type: "Stack", question_id: "q_fold", props: { dyn: { show_as: { mode: "collapsible" } } }, children });
  type Node = { question_id: string; children?: Node[] };
  const ids = (nodes: Node[]): unknown[] => nodes.map(n => n.children ? [n.question_id, ...ids(n.children)] : n.question_id);
  const open = async (...components: object[]) => {
    const s = await studio({ components } as Tree);
    return { ...s, now: () => ids(s.sandbox.state.content.components as unknown as Node[]) };
  };
  const one = ["q_one", "q_one_title", "q_one_body"], two = ["q_two", "q_two_title", "q_two_body"];

  it.each([words("q_move"), { type: "QuestionHeadline", question_id: "q_move", props: { text: "Head" } },
    { type: "ImageBlock", question_id: "q_move", props: {} }, { ...height, question_id: "q_move" }])("$type: into the item above, and out again", async part => {
    const s = await open(fold(item("q_one"), item("q_two")), part, words("q_more"));
    expect(s.run("moveIntoContainer('q_move', 'q_fold') && moveIntoContainer('q_more', 'q_fold')")).toBe(true);
    expect(s.now()).toEqual([["q_fold", one, [...two, "q_move", "q_more"]]]);
    expect(s.sandbox.refusals).toEqual([]);
    expect(s.run("moveOutOfContainer('q_move')")).toBe(true);
    expect(s.now()).toEqual([["q_fold", one, [...two, "q_more"]], "q_move"]);
  });
  it("dropped between two items: the one above; before the first: the first; a whole item stays an item", async () => {
    const s = await open(fold(item("q_one"), item("q_two")), words("q_a"), words("q_b"), item("q_three"));
    s.run("moveNodeTo('q_a', 'q_fold', 1); moveNodeTo('q_b', 'q_fold', 0); moveNodeTo('q_three', 'q_fold', 1)");
    expect(s.now()).toEqual([["q_fold", [...one, "q_a", "q_b"], ["q_three", "q_three_title", "q_three_body"], two]]);
  });
  it("says why a lone text or picture stays open, and is quiet once it folds", async () => {
    const s = await open(fold(), words("q_a"), words("q_b"));
    s.run("moveIntoContainer('q_a', 'q_fold')");
    expect(s.sandbox.refusals).toEqual(["This text stays open: a Fold-out needs a title and something under it. Put another part into it."]);
    s.run("moveIntoContainer('q_b', 'q_fold')");
    expect(s.now()).toEqual([["q_fold", "q_a", "q_b"]]);
    expect(s.sandbox.refusals).toHaveLength(1);
  });
});
