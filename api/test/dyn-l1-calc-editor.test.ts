import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { L1_CALC_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/calc-editor-script";
import { L1_IF_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/if-editor-script";
import { L1_TAB_SCRIPT } from "../src/admin/leadgen/dynamic/l1/variables-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import type { RuleBuilderField } from "../src/admin/leadgen/rule-fields";
import { RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { l1RuleFields, type L1Calc, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const weight = { var: "answer:weight_kg" };
const height = { var: "answer:height_cm" };
const target = { var: "calc:c1" };
const timer = { var: "timer:t1" };
const today = { var: "ready:today" };
const goals = { var: "answer:goals" };
const count: CalcNode = { op: "count_chosen", args: [goals] };
const opIds = ["add", "sub", "mul", "div", "pow", "days_between", "add_days", "add_weeks"] as const;
const opLabels = ["+", "−", "×", "÷", "power", "days between", "add days", "add weeks"];
// Steps added for calendar parts, remainders and whole parts. The unary ones take no value.
const newOps = [
  ["months_between", "months between"], ["add_months", "add months"], ["mod", "remainder"],
  ["day_of", "day of month"], ["month_of", "month number (1-12)"], ["year_of", "year"], ["trunc", "whole part"],
];
function binary(op: typeof opIds[number], left: CalcNode, right: CalcNode): CalcNode {
  return { op, args: [left, right] };
}
const bmi = binary("div", weight, binary("pow", binary("div", height, { num: 100 }), { num: 2 }));

const answers = [
  { id: weight.var, label: "Current weight · kg", valueType: "number" },
  { id: height.var, label: "Height · cm", valueType: "number" },
  { id: goals.var, label: "Your <goals>", valueType: "text", multiChoice: true, choices: [{ value: "walk", label: "Walk" }] },
  { id: "answer:activity", label: "Main activity", valueType: "text", choices: [{ value: "walk", label: "Walk" }] },
  { id: "answer:name", label: "Name", valueType: "text" },
  { id: "answer:stature", label: "Stature", valueType: "number" },
  { id: "answer:start", label: "Start date", valueType: "date" },
];
const ready = [{ id: today.var, label: "Today", valueType: "date", group: "Ready-made" }];

type Variables = {
  settings: L1Settings;
  editors: { arith: {
    mount(body: MiniNode, calc: L1Calc | null, context?: { editingId: string | null }): void;
    read(body: MiniNode): CalcNode | null;
  } };
};

async function quoteDatabase() {
  const sqlite = createDb("0084");
  onTestFinished(() => sqlite.close());
  const bindings = env(sqlite);
  await bindings.DB.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, 'Walk', 'quote_funnel', '[]')")
    .bind(17, mintPublicId("quote")).run();
  return bindings;
}

async function boot(extraCalcs: L1Calc[] = [], quoteAnswers = answers, bindings?: ReturnType<typeof env>) {
  vi.useFakeTimers();
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  const tab = dynQuoteTabs().find(entry => entry.key === "variables")!;
  const document = miniDocument(await tab.render({ db: {} as D1Database, quoteId: 17 }));
  const root = document.querySelector("[data-l1-vars]")!;
  const body = root.querySelector("[data-l1-calc-body]")!;
  // MiniNode.fire bubbles. The picker handles its own input before notifying the tab.
  function enableDispatch(node: MiniNode) {
    return Object.assign(node, { dispatchEvent(event: Event) {
      if (node === body) expect(event.bubbles).toBe(true);
      return !node.fire(event.type).defaultPrevented;
    } });
  }
  enableDispatch(body);
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    return tag === "select" ? enableDispatch(node) : node;
  };
  const settings: L1Settings = {
    v: 1,
    calcs: [{ id: "c1", label: "Weekly target", tree: { num: 3 } }, ...extraCalcs],
    timers: [{ id: "t1", label: "Offer timer", start: "offer", seconds: 45 }],
    samples: { [weight.var]: 80, [height.var]: 200, "answer:stature": 181 },
  };
  const examples: CalcNode[] = [];
  const questionFields: RuleBuilderField[] = [{ internal_field: "mass", label: "Weight", group: "question" }];
  const fetch = async (url: string, init: RequestInit) => {
    if (init.method === "GET") return Response.json({
      answers: quoteAnswers, ready, settings, screens: [], rule_fields: [...questionFields, ...l1RuleFields(settings)],
    }, { headers: { "X-L1-Revision": "r-read" } });
    if (init.method === "POST" && url.includes("/example?")) {
      const draft = JSON.parse(String(init.body)) as { settings: L1Settings; tree: CalcNode };
      examples.push(draft.tree);
      if (bindings) return admin.request(url, init, bindings);
      const value = evaluateTree(draft.tree, ref => draft.settings.samples[ref], { now: Date.now() });
      return Response.json({ text: value == null ? "—" : String(value) });
    }
    throw new Error("Unexpected variables request " + init.method + " " + url);
  };
  const window = {} as { __L1_VARS__: Variables };
  const context = createContext({ document, window, fetch, Event, setTimeout, clearTimeout });
  runInContext(RULES_BUILDER_SCRIPT + L1_TAB_SCRIPT + L1_CALC_EDITOR_SCRIPT + L1_IF_EDITOR_SCRIPT, context);
  await vi.advanceTimersByTimeAsync(0);
  examples.length = 0;
  click(root, "New calculation");
  const vars = window.__L1_VARS__;
  const editor = vars.editors.arith;
  return { root, body, vars, editor, examples, questionFields, read: () => editor.read(body) };
}

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

// Address the controls in one chain, even when it contains several nested chains.
function local(host: MiniNode, selector: string) {
  return host.querySelectorAll(selector).filter(el => el.closest("[data-l1-group]") === host.closest("[data-l1-group]"));
}

function field(host: MiniNode, label: string, index = 0) {
  return local(host, "[aria-label]").filter(el => el.getAttribute("aria-label") === label).at(index)!;
}

function click(host: MiniNode, label: string, index = 0) {
  local(host, "button").filter(el => el.textContent === label).at(index)!.click();
}

function pick(select: MiniNode, label: string) {
  const option = select.querySelectorAll("option").find(el => el.textContent === label);
  if (!option) throw new Error("Missing option " + label);
  select.value = option.value;
  select.fire("input");
  select.fire("change");
}

function step(host: MiniNode, operation: string, value: string) {
  click(host, "+ Step");
  pick(field(host, "Operation", -1), operation);
  pick(field(host, "Value", -1), value);
}

function typeNumber(host: MiniNode, value: string) {
  const number = field(host, "Number", -1);
  number.value = value;
  number.fire("input");
}

it.each([L1_CALC_EDITOR_SCRIPT, L1_IF_EDITOR_SCRIPT])("fits the ES5 and ASCII inline script contract", script => {
  expect(script).not.toMatch(/[^\x00-\x7f]|=>|\b(?:const|let|async|await)\b/);
  expect(script).not.toContain("`");
  expect(script).not.toContain("${");
});

it("offers labels for the quote's variable IDs and omits the edited calculation at every depth", async () => {
  const { root, body, vars, read } = await boot([{ id: "c2", label: "Edited", tree: target }]);
  vars.settings.timers.push({ id: "t2", label: "Draft timer", start: "offer", seconds: 10 });
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  const value = field(body, "Value");
  const groups = value.querySelectorAll("optgroup");
  expect(groups.map(group => group.getAttribute("label"))).toEqual([
    "Answers", "Ready-made", "Calculations", "Timers", "Count of choices",
  ]);
  expect(groups.slice(0, 4).map(group => group.children.map(el => [el.value, el.textContent]))).toEqual([
    answers.map(answer => [answer.id, answer.label]), ready.map(variable => [variable.id, variable.label]),
    [[target.var, "Weekly target"]], [[timer.var, "Offer timer"], ["timer:t2", "Draft timer"]],
  ]);
  expect(groups[4]!.children.map(el => [el.value, el.textContent])).toEqual([["count:" + goals.var, "Count of Your <goals>"]]);
  expect(value.querySelector("goals")).toBeNull();
  expect(read()).toEqual(target);
  step(body, "+", "( Group )");
  const group = body.querySelector("div[data-l1-group]")!;
  expect(field(group, "Value").querySelectorAll("option").map(el => el.value)).not.toContain("calc:c2");
  pick(field(group, "Value"), "Draft timer");
  expect(read()).toEqual(binary("add", target, { var: "timer:t2" }));
  expect(field(body, "Operation").querySelectorAll("option").map(el => [el.value, el.textContent]))
    .toEqual([...opIds.map((id, index) => [id, opLabels[index]]), ...newOps]);
});

it("excludes the edited row and its dependents from every picker after switching a conditional to arithmetic", async () => {
  const { root, body, vars, read } = await boot([
    { id: "c2", label: "Conditional target", tree: { op: "if", cond: { groups: [] }, args: [target, weight] } },
    { id: "c4", label: "Checks the adjusted target", tree: {
      op: "if", cond: { groups: [{ field: "dyn:l1:calc_c3", op: "gt", value: 0 }] }, args: [height, weight],
    } },
    { id: "c3", label: "Adjusted target", tree: binary("add", weight, { var: "calc:c2" }) },
    { id: "c5", label: "Double target", tree: binary("mul", target, { num: 2 }) },
  ]);
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  click(root, "Arithmetic");
  expect(read()).toBeNull();
  pick(field(body, "Value"), "Weekly target");
  step(body, "+", "( Group )");
  const group = body.querySelector("[data-l1-group]")!;
  pick(field(group, "Value"), "Double target");
  step(group, "×", "Type a number");
  typeNumber(group, "2");
  const pickers = body.querySelectorAll('select[aria-label="Value"]');
  expect(pickers).toHaveLength(4);
  for (const picker of pickers) {
    const offered = picker.querySelector('optgroup[label="Calculations"]')!.children;
    expect(offered.map(option => option.value)).toEqual(["calc:c1", "calc:c5"]);
  }
  const tree = binary("add", target, binary("mul", { var: "calc:c5" }, { num: 2 }));
  expect(read()).toEqual(tree);
  click(root, "Save calculation");
  expect(vars.settings.calcs.find(calc => calc.id === "c2")!.tree).toEqual(tree);
});

it("clears the removed selection, reserves its number and excludes the new calculation itself", async () => {
  const { root, body, vars, read } = await boot([
    { id: "c2", label: "Adjusted goal", tree: { var: "calc:c3" } },
    { id: "c3", label: "Goal", tree: weight },
  ]);
  field(root, "Calculation name").value = "Replacement";
  pick(field(body, "Value"), "Goal");
  expect(read()).toEqual({ var: "calc:c3" });
  click(root.querySelector('[data-l1-row="calc:c3"]')!, "Remove");
  const value = field(body, "Value");
  const offered = value.querySelector('optgroup[label="Calculations"]')!.children;
  expect(offered.map(option => option.value)).toEqual(["calc:c1", "calc:c2"]);
  expect(value.value).toBe("");
  expect(read()).toBeNull();
  click(root, "Save calculation");
  expect(root.querySelector("[data-l1-calc-editor]")!.hidden).toBe(false);
  expect(vars.settings.calcs.map(calc => calc.id)).toEqual(["c1", "c2"]);
  pick(field(body, "Value"), "Weekly target");
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c4", label: "Replacement", tree: target });
  click(root.querySelector('[data-l1-row="calc:c4"]')!, "Edit");
  const reopened = field(body, "Value");
  expect(reopened.value).toBe("calc:c1");
  expect(reopened.querySelector('optgroup[label="Calculations"]')!.children.map(option => option.value))
    .toEqual(["calc:c1", "calc:c2"]);
});

it("clears removed variable picks and preserves the rest of an open, partially filled group", async () => {
  const { root, body, vars, read } = await boot([{ id: "c2", label: "Adjustment", tree: { num: 1 } }]);
  field(root, "Calculation name").value = "Adjusted score";
  pick(field(body, "Value"), "Weekly target");
  step(body, "÷", "( Group )");
  const group = () => body.querySelector("[data-l1-group]")!;
  pick(field(group(), "Value"), "Offer timer");
  step(group(), "+", "Type a number");
  typeNumber(group(), "2.5");
  expect(read()).toEqual(binary("div", target, binary("add", timer, { num: 2.5 })));

  click(root.querySelector('[data-l1-row="calc:c1"]')!, "Remove");
  expect(body.querySelector('option[value="calc:c1"]')).toBeNull();
  expect(field(body, "Value").value).toBe("");
  expect(field(group(), "Value").value).toBe(timer.var);
  expect(field(group(), "Number").value).toBe("2.5");
  expect(read()).toBeNull();
  click(root, "Save calculation");
  expect(root.querySelector("[data-l1-calc-editor]")!.hidden).toBe(false);
  expect(vars.settings.calcs.map(calc => calc.id)).toEqual(["c2"]);

  pick(field(body, "Value"), "Adjustment");
  step(group(), "−", "Type a number");
  click(root.querySelector('[data-l1-row="timer:t1"]')!, "Remove");
  expect(body.querySelector('option[value="timer:t1"]')).toBeNull();
  expect(field(body, "Value").value).toBe("calc:c2");
  expect(field(group(), "Value").value).toBe("");
  expect(local(group(), 'select[aria-label="Operation"]').map(el => el.value)).toEqual(["add", "sub"]);
  expect(local(group(), 'input[aria-label="Number"]').map(el => el.value)).toEqual(["2.5", ""]);
  expect(read()).toBeNull();
  pick(field(group(), "Value"), "Height · cm");
  typeNumber(group(), "1");
  const denominator = binary("sub", binary("add", height, { num: 2.5 }), { num: 1 });
  const tree = binary("div", { var: "calc:c2" }, denominator);
  expect(read()).toEqual(tree);
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c3", label: "Adjusted score", tree });
});

it("builds BMI from the pickers, previews it, and reopens the saved calculation in the same controls", async () => {
  const { root, body, vars, examples, read } = await boot();
  pick(field(body, "Value"), "Current weight · kg");
  step(body, "÷", "( Group )");
  const group = body.querySelector("div[data-l1-group]")!;
  pick(field(group, "Value"), "Height · cm");
  step(group, "÷", "Type a number");
  typeNumber(group, "100");
  step(group, "power", "Type a number");
  typeNumber(group, "2");
  expect(read()).toEqual(bmi);
  expect(body.querySelectorAll("input").map(el => el.getAttribute("type"))).toEqual(["number", "number"]);
  await vi.advanceTimersByTimeAsync(250);
  expect(examples).toEqual([bmi]);
  expect(root.querySelector("[data-l1-calc-example]")!.textContent).toBe("20");

  field(root, "Calculation name").value = "BMI";
  pick(field(root, "Round to"), "1 decimal");
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c2", label: "BMI", tree: { op: "round", digits: 1, args: [bmi] } });
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(read()).toEqual(bmi);
  expect(body.querySelectorAll("div[data-l1-group]")).toHaveLength(1);
  const reopened = body.querySelector("div[data-l1-group]")!;
  expect([field(reopened, "Value").value, field(reopened, "Operation").value, field(reopened, "Number").value])
    .toEqual([height.var, "div", "100"]);
  expect(local(body, 'select[aria-label="Operation"]').map(el => el.value)).toEqual(["div"]);
  expect(local(reopened, 'select[aria-label="Operation"]').map(el => el.value)).toEqual(["div", "pow"]);
  expect(field(reopened, "Number", -1).value).toBe("2");
});

it("applies each picked step to the result so far and reopens a saved right operand as a group", async () => {
  const { body, editor, read } = await boot();
  pick(field(body, "Value"), "Current weight · kg");
  step(body, "+", "Height · cm");
  step(body, "×", "Weekly target");
  const tree = binary("mul", binary("add", weight, height), target);
  expect(read()).toEqual(tree);
  editor.mount(body, { id: "c2", label: "Picked order", tree });
  expect(body.querySelector("[data-l1-group]")).toBeNull();
  expect(local(body, 'select[aria-label="Value"]').map(el => el.value)).toEqual([weight.var, height.var, target.var]);
  const legacyTree = binary("add", weight, binary("mul", height, target));
  editor.mount(body, { id: "c2", label: "Existing calculation", tree: legacyTree });
  expect(body.querySelectorAll("[data-l1-group]")).toHaveLength(1);
  expect(read()).toEqual(legacyTree);
});

it("uses an explicit group to add before multiplying", async () => {
  const { body, read } = await boot();
  pick(field(body, "Value"), "( Group )");
  const group = body.querySelector("div[data-l1-group]")!;
  pick(field(group, "Value"), "Current weight · kg");
  step(group, "+", "Height · cm");
  step(body, "×", "Weekly target");
  expect(read()).toEqual(binary("mul", binary("add", weight, height), target));
});

it("shows the brackets for Stature divided by 100 then squared, with the same admin and visitor result", async () => {
  const { root, body, vars, read } = await boot([], answers, await quoteDatabase());
  pick(field(body, "Value"), "Stature");
  step(body, "÷", "Type a number");
  typeNumber(body, "100");
  step(body, "power", "Type a number");
  typeNumber(body, "2");
  const expected = binary("pow", binary("div", { var: "answer:stature" }, { num: 100 }), { num: 2 });
  expect(read()).toEqual(expected);
  expect(body.querySelector("[data-l1-expression]")?.textContent).toBe("((Stature ÷ 100) power 2)");
  await vi.advanceTimersByTimeAsync(250);
  expect(root.querySelector("[data-l1-calc-example]")!.textContent).toBe("3.2761");
  field(root, "Calculation name").value = "Stature squared";
  click(root, "Save calculation");
  const sandbox = createContext({ window: new EventTarget(), document: miniDocument(""), CustomEvent, HTMLElement: MiniNode });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
  for (const pack of ["l1", "l1-calc"]) runInContext(LG_DYN_PACKS[pack]!.js, sandbox);
  runtime.c("boot", { config: { sections: [], dyn: { quote: { variables: vars.settings } } }, answers: () => ({ stature: 181 }) });
  expect(runtime.vars("calc:c2")).toBe(3.2761);
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(body.querySelector("[data-l1-expression]")?.textContent).toBe("((Stature ÷ 100) power 2)");
  step(body, "power", "Weekly target");
  expect(read()).toEqual(binary("pow", expected, target));
  click(body, "Remove", -1);
  click(body, "Remove", -1);
  expect(body.querySelector("[data-l1-expression]")?.textContent).toBe("(Stature ÷ 100)");
  await vi.runAllTimersAsync();
  expect(root.querySelector("[data-l1-calc-example]")!.textContent).toBe("1.81");
});

it("picks a count of choices or the answer itself using their distinct labels", async () => {
  const { body, read } = await boot();
  const value = field(body, "Value");
  pick(value, "Count of Your <goals>");
  expect(read()).toEqual(count);
  pick(value, "Your <goals>");
  expect(read()).toEqual(goals);
});

it("offers counts for multi-select questions from the Variables route, including buttons configured for multiple answers", async () => {
  const bindings = await quoteDatabase();
  const db = bindings.DB;
  const choices = [{ value: "walk", label: "Walk" }, { value: "run", label: "Run" }];
  const single = { type: "ButtonAnswerGroup", question_key: "main", internal_field: "main", choices };
  const components = [single,
    { ...single, type: "MultiChoiceCardGroup", question_key: "goals", internal_field: "goals" },
    { ...single, answer_type: "array", question_key: "sports", internal_field: "sports" },
    { ...single, question_key: "activities", internal_field: "activities", props: { multiple: true } }];
  const row = await db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Goals', 'quote_funnel', 'life', 'Goals', ?)")
    .bind(mintPublicId("section"), JSON.stringify({ components })).run();
  await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)")
    .bind(17, row.meta.last_row_id, 0).run();
  const response = await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=17", { method: "GET" }, bindings);
  expect(response.status).toBe(200);
  const data = await response.json() as { answers: typeof answers };
  const { body } = await boot([], data.answers);
  const countOptions = field(body, "Value").querySelectorAll("option").filter(option => option.value.startsWith("count:"));
  expect(countOptions.map(option => option.value)).toEqual(["count:answer:goals", "count:answer:sports", "count:answer:activities"]);
});

it("reopens a previously saved scalar count without offering it for another step", async () => {
  const tree: CalcNode = { op: "count_chosen", args: [weight] };
  const { root, body, read } = await boot([{ id: "c2", label: "Saved count", tree }]);
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(read()).toEqual(tree);
  const savedPick = field(body, "Value").querySelector('option[value="count:answer:weight_kg"]')!;
  expect(savedPick.hidden).toBe(true);
  expect(savedPick.disabled).toBe(true);
  click(body, "+ Step");
  expect(field(body, "Value", 1).querySelector('option[value="count:answer:weight_kg"]')).toBeNull();
});

it("applies date operations in the same step order as arithmetic", async () => {
  const { body, read } = await boot();
  pick(field(body, "Value"), "Start date");
  step(body, "add weeks", "( Group )");
  const group = body.querySelector("[data-l1-group]")!;
  pick(field(group, "Value"), "Type a number");
  typeNumber(group, "2");
  step(group, "×", "Weekly target");
  step(body, "add days", "Type a number");
  typeNumber(body, "1");
  step(body, "days between", "Today");
  const weeks = binary("add_weeks", { var: "answer:start" }, binary("mul", { num: 2 }, target));
  const days = binary("days_between", binary("add_days", weeks, { num: 1 }), today);
  expect(read()).toEqual(days);
  step(body, "×", "Weekly target");
  expect(read()).toEqual(binary("mul", days, target));
});

it("bubbles the current tree or null for picks, number edits, and added or removed steps", async () => {
  const { root, body, read } = await boot();
  const changes: (CalcNode | null)[] = [];
  root.addEventListener("input", event => { if (event.target === body) changes.push(read()); });
  expect(read()).toBeNull();
  pick(field(body, "Value"), "Current weight · kg");
  step(body, "−", "Type a number");
  expect(read()).toBeNull();
  typeNumber(body, "0");
  typeNumber(body, "");
  pick(field(body, "Value", 1), "( Group )");
  expect(read()).toBeNull();
  const group = body.querySelector("div[data-l1-group]")!;
  // A change-only select also updates the preview.
  field(group, "Value").value = height.var;
  field(group, "Value").fire("change");
  click(group, "+ Step");
  expect(read()).toBeNull();
  click(group, "Remove");
  click(body, "Remove");
  const difference = binary("sub", weight, height);
  expect(changes).toEqual([
    weight, null, null, null, binary("sub", weight, { num: 0 }), null, null, difference, null, difference, weight,
  ]);
  expect(body.querySelector("[data-l1-group]")).toBeNull();
});

it("round-trips leaves, every ordered pair of binary operations on either side, and nested groups", async () => {
  const { body, editor, read } = await boot();
  const trees: CalcNode[] = [weight, height, target, timer, today, count, { num: 0 }, { num: -0 }, { num: -1.25 }];
  for (const outer of opIds) {
    for (const inner of opIds) {
      trees.push(binary(outer, binary(inner, weight, { num: -1.25 }), count));
      trees.push(binary(outer, target, binary(inner, timer, { num: 0 })));
    }
  }
  trees.push(binary("mul", binary("sub", weight, binary("add", height, count)), binary("div", target, binary("mul", timer, { num: 2 }))));
  expect(trees).toHaveLength(138);
  for (const tree of trees) {
    editor.mount(body, { id: "c2", label: "Generated", tree });
    expect(read(), JSON.stringify(tree)).toEqual(tree);
  }
  expect(body.querySelectorAll("div[data-l1-group]")).toHaveLength(3);
});

it("opens the condition picker with current question fields and the calculation saved in this tab's draft", async () => {
  const { root, body, questionFields } = await boot();
  pick(field(body, "Value"), "Stature");
  field(root, "Calculation name").value = "Draft Stature";
  click(root, "Save calculation");
  questionFields.push({ internal_field: "steps", label: "Steps walked", group: "question" });
  click(root, "New calculation");
  click(root, "If … then … else");
  click(body, "+ Add condition");
  pick(body.querySelector(".lg-rb-field")!, "Draft Stature (calculation)");
  const out = body.querySelector("[data-l1-if-out]")!;
  const draftCondition = out.value;
  expect(JSON.parse(draftCondition).groups[0].field).toBe("dyn:l1:calc_c2");
  await vi.advanceTimersByTimeAsync(0);
  const condition = body.querySelector(".lg-rb-field")!;
  expect(condition.querySelectorAll("option").map(el => el.textContent)).toEqual(expect.arrayContaining([
    "Steps walked", "Weekly target (calculation)", "Draft Stature (calculation)", "Offer timer has ended",
  ]));
  expect(out.value).toBe(draftCondition);
});

it("adds value-free steps for date parts and whole parts, then rebuilds them on edit", async () => {
  const { root, body, vars, read } = await boot();
  const start = { var: "answer:start" };
  pick(field(body, "Value"), "Start date");
  click(body, "+ Step");
  pick(field(body, "Operation", -1), "day of month");
  const unaryRow = local(body, "[data-l1-chain] > div").at(-1)!;
  expect(unaryRow.querySelectorAll('select[aria-label="Value"]')).toHaveLength(0);
  expect(read()).toEqual({ op: "day_of", args: [start] });
  step(body, "×", "Type a number");
  typeNumber(body, "173");
  step(body, "remainder", "Type a number");
  typeNumber(body, "5000");
  click(body, "+ Step");
  pick(field(body, "Operation", -1), "whole part");
  const people = { op: "trunc", args: [
    { op: "mod", args: [binary("mul", { op: "day_of", args: [start] }, { num: 173 }), { num: 5000 }] },
  ] };
  expect(read()).toEqual(people);
  expect(root.querySelector("[data-l1-expression]")!.textContent)
    .toBe("((((Start date: day of month) × 173) remainder 5000): whole part)");

  // Switching a value-free step to one that takes a value restores its picker before Remove.
  pick(field(unaryRow, "Operation"), "add months");
  expect(unaryRow.children.map(el => el.tagName.toLowerCase())).toEqual(["select", "div", "button"]);
  pick(field(unaryRow, "Value"), "Type a number");
  typeNumber(unaryRow, "2");
  pick(field(unaryRow, "Operation"), "day of month");
  expect(unaryRow.children.map(el => el.tagName.toLowerCase())).toEqual(["select", "button"]);
  expect(read()).toEqual(people);

  field(root, "Calculation name").value = "People like you";
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c2", label: "People like you", tree: people });
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(read()).toEqual(people);
  expect(local(body, 'select[aria-label="Operation"]').map(el => el.value)).toEqual(["day_of", "mul", "mod", "trunc"]);
  expect(local(body, 'select[aria-label="Value"]').map(el => el.value)).toEqual(["answer:start", "number", "number"]);
});

it("saves and clears the question a calculation takes its visitor unit from", async () => {
  const withUnits = answers.map(answer => answer.id === weight.var ? { ...answer, unitChoice: true } : answer);
  const { root, body, vars } = await boot([], withUnits);
  const unitFrom = field(root, "Unit follows question");
  expect(unitFrom.closest("[data-l1-unit-from]")!.hidden).toBe(false);
  expect(unitFrom.querySelectorAll("option").map(el => [el.value, el.textContent]))
    .toEqual([["", "No unit"], [weight.var, "Current weight · kg"]]);
  pick(field(body, "Value"), "Current weight · kg");
  field(root, "Calculation name").value = "Weight to lose";
  pick(unitFrom, "Current weight · kg");
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c2", label: "Weight to lose", tree: weight, unit_from: weight.var });
  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(field(root, "Unit follows question").value).toBe(weight.var);
  pick(field(root, "Unit follows question"), "No unit");
  click(root, "Save calculation");
  expect(vars.settings.calcs.at(-1)).toEqual({ id: "c2", label: "Weight to lose", tree: weight });

  const plain = await boot();
  expect(field(plain.root, "Unit follows question").closest("[data-l1-unit-from]")!.hidden).toBe(true);
});
