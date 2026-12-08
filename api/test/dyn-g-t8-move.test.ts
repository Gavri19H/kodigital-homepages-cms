// dynfunnel T8 (e): the selected part can be moved into a container on the same
// screen, or out of its container, keeping its id, settings, rules and text.
// Runs the SERVED Studio script (vm slice of the real page) on a real tree.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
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
  "isInSubtree", "subtreeMaxContainerDepth", "moveNodeTo", "nodeRowId", "cleanupLayout", "clearNodeRow",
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
    ...FUNCTIONS.map(name => islandFunction(script, name)),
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
  const panel = s.document.querySelector("[data-studio-more-panel]")!;
  const field = panel.querySelector("[data-studio-move-into-field]")!;
  expect(field.textContent).toContain("Move into");
  expect(field.querySelector("select[data-studio-move-into]")).not.toBeNull();
  expect(panel.querySelector('[data-studio-act="move-out"]')!.textContent).toBe("Move out of this container");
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
