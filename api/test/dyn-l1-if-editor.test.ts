import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { L1_IF_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/if-editor-script";
import { registerL1VariablesTab } from "../src/admin/leadgen/dynamic/l1/variables-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { parseStoredConditions, RULES_BUILDER_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { l1RuleFields, type L1Calc, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const weight = { var: "answer:weight_kg" };
const today = { var: "ready:today" };
const percent = { var: "calc:c1" };
const timer = { var: "timer:t1" };
const ruleField = "dyn:l1:calc_c1";
const threshold = { groups: [{ field: ruleField, op: "lte", value: 15 }] };
const great = { text: "great" };
const ambitious = { text: "ambitious" };

function ifTree(thenNode: CalcNode, elseNode: CalcNode, cond: unknown = threshold) {
  return { op: "if" as const, cond, args: [thenNode, elseNode] };
}

type Variables = {
  settings: L1Settings;
  editors: { ifelse: {
    mount(body: MiniNode, calc: L1Calc | null): void;
    read(body: MiniNode): CalcNode | null;
  } };
};

// The builder uses createEvent/initEvent for its hidden output and a
// CustomEvent on its container. The Variables tab uses the Event constructor.
function createEvent() {
  return {
    type: "", bubbles: false,
    initEvent(type: string, bubbles: boolean) { this.type = type; this.bubbles = bubbles; },
    initCustomEvent(type: string, bubbles: boolean) { this.initEvent(type, bubbles); },
  };
}

function dispatchEvent(this: MiniNode, event: Event) {
  expect(event.bubbles).toBe(true);
  return !this.fire(event.type).defaultPrevented;
}

class FormNode extends MiniNode {
  dispatchEvent = dispatchEvent;

  // The builder restores selects by assigning option.selected.
  set selected(selected: boolean) {
    if (selected) this.setAttribute("selected", "");
    else this.removeAttribute("selected");
  }

  override get value() { return super.value; }
  override set value(value: string) {
    super.value = this.tagName === "INPUT" && this.getAttribute("type") === "text"
      ? value.replace(/[\r\n]/g, "") : value;
  }
}

async function boot(withBuilder = true) {
  vi.useFakeTimers();
  __resetDynamicRegistryForTests();
  registerL1VariablesTab();
  const tab = dynQuoteTabs().find(entry => entry.key === "variables")!;
  const document = Object.assign(miniDocument(await tab.render({ db: {} as D1Database, quoteId: 17 })), { createEvent });
  const root = document.querySelector("[data-l1-vars]")!;
  const body = Object.assign(root.querySelector("[data-l1-calc-body]")!, { dispatchEvent });
  document.createElement = tag => new FormNode(tag);
  const settings: L1Settings = {
    v: 1, calcs: [{ id: "c1", label: "Loss percentage", tree: { num: 15 } }],
    timers: [{ id: "t1", label: "Offer timer", start: "offer", seconds: 45 }], samples: {},
  };
  const data = {
    settings,
    answers: [{ id: weight.var, label: "Current weight", valueType: "number" }],
    ready: [{ id: today.var, label: "Today", valueType: "date", group: "Ready-made" }],
    rule_fields: [{ internal_field: "weight", label: "Current weight", group: "question" }, ...l1RuleFields(settings)],
    screens: [],
  };
  const previews: CalcNode[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    if (init.method === "GET") return Response.json(data);
    if (init.method === "POST" && url.includes("/example?")) {
      previews.push(JSON.parse(String(init.body)).tree);
      return Response.json({ text: "Sample result" });
    }
    throw new Error("Unexpected variables request " + init.method + " " + url);
  };
  const window = {} as { __L1_VARS__: Variables };
  const context = createContext({ window, document, fetch, Event, setTimeout, clearTimeout });
  if (withBuilder) runInContext(RULES_BUILDER_SCRIPT, context);
  runInContext(tab.script!, context); // The quote's Variables tab, arithmetic and If editors, in order.
  await vi.advanceTimersByTimeAsync(0);
  previews.length = 0;
  click(root, "New calculation");
  click(root, "If … then … else");
  const vars = window.__L1_VARS__;
  const editor = vars.editors.ifelse;
  return {
    root, body, document, vars, previews, read: () => editor.read(body),
    mount: (tree: CalcNode) => editor.mount(body, { id: "c2", label: "Loss size", tree }),
  };
}

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

function click(host: MiniNode, label: string) {
  host.querySelectorAll("button").find(button => (button.getAttribute("aria-label") ?? button.textContent) === label)!.click();
}

function byLabel(host: MiniNode, label: string) {
  return host.querySelectorAll("[aria-label]").find(el => el.getAttribute("aria-label") === label)!;
}

function edit(control: MiniNode, value: string, event = "input") {
  control.value = value;
  control.fire(event);
}

function pick(select: MiniNode, label: string) {
  const option = select.querySelectorAll("option").find(el => el.textContent === label);
  if (!option) throw new Error("Missing picker option " + label);
  edit(select, option.value, "change");
}

function branch(body: MiniNode, side: "then" | "else") {
  const group = body.querySelector("[data-l1-" + side + "]")!;
  return {
    picker: group.querySelector('select[aria-label="Value"]')!,
    literal: (label: "Number" | "Text") => group.querySelector('input[aria-label="' + label + '"]')!,
  };
}

it("fits the Variables tab's inline script string", () => {
  expect(L1_IF_EDITOR_SCRIPT).not.toContain("`");
  expect(L1_IF_EDITOR_SCRIPT).not.toContain("${");
});

it("authors Loss size with the rules builder, previews it, saves it and reopens the same picks", async () => {
  const { root, body, vars, previews, read } = await boot();
  const cond = body.querySelector("div[data-l1-if-cond]")!;
  const out = body.querySelector('input[type="hidden"]')!;
  expect(cond.querySelector(".lg-rb-empty")).not.toBeNull();
  expect(JSON.parse(out.value)).toEqual({ groups: [] });
  click(cond, "+ Add condition");
  const field = byLabel(cond, "Field");
  expect(field.querySelectorAll("option").map(el => [el.value, el.textContent])).toEqual(expect.arrayContaining([
    ["weight", "Current weight"], [ruleField, "Loss percentage (calculation)"],
  ]));
  pick(field, "Loss percentage (calculation)");
  pick(cond.querySelector(".lg-rb-op")!, "at most (≤)");
  edit(cond.querySelector('input[aria-label="Value"]')!, "15");
  const then = branch(body, "then");
  const otherwise = branch(body, "else");
  pick(then.picker, "Type text");
  edit(then.literal("Text"), great.text);
  pick(otherwise.picker, "Type text");
  edit(otherwise.literal("Text"), ambitious.text);

  const expected = ifTree(great, ambitious);
  expect(read()).toEqual(expected);
  expect(JSON.parse(out.value)).toEqual(threshold);
  expect(parseStoredConditions(out.value)).toMatchObject({ ok: true, rows: threshold.groups });
  await vi.advanceTimersByTimeAsync(250);
  expect(previews).toEqual([expected]);
  edit(byLabel(root, "Calculation name"), "Loss size");
  click(root, "Save calculation");
  expect(vars.settings.calcs[1]).toEqual({ id: "c2", label: "Loss size", tree: expected });

  click(root.querySelector('[data-l1-row="calc:c2"]')!, "Edit");
  expect(body.querySelector(".lg-rb-field")!.value).toBe(ruleField);
  expect(body.querySelector(".lg-rb-op")!.value).toBe("lte");
  expect(body.querySelector(".lg-rb-value")!.value).toBe("15");
  expect(branch(body, "then").literal("Text").value).toBe("great");
  expect(branch(body, "else").literal("Text").value).toBe("ambitious");
  expect(read()).toEqual(expected);
});

it("offers the quote's four variable groups on both branches and round-trips each kind of result", async () => {
  const { body, mount, read } = await boot();
  for (const side of ["then", "else"] as const) {
    const { picker } = branch(body, side);
    expect(picker.querySelectorAll("optgroup").map(group => [
      group.getAttribute("label"), group.children.map(option => [option.value, option.textContent]),
    ])).toEqual([
      ["Answers", [[weight.var, "Current weight"]]], ["Ready-made", [[today.var, "Today"]]],
      ["Calculations", [[percent.var, "Loss percentage"]]], ["Timers", [[timer.var, "Offer timer"]]],
    ]);
  }
  const results = [weight, today, percent, timer, { num: 0 }, { num: -0 }, { num: -1.25 }, { text: " <great> " }];
  for (const [index, result] of results.entries()) {
    const tree = ifTree(result, results[(index + 1) % results.length]!);
    mount(tree);
    expect(read()).toEqual(tree);
  }
});

it("retains line breaks in saved text until that branch is edited", async () => {
  const { body, mount, read } = await boot();
  const multiline = { text: "great\r\nprogress" };
  mount(ifTree(multiline, ambitious));
  const text = branch(body, "then").literal("Text");
  expect(text.value).toBe("greatprogress");
  expect(read()).toEqual(ifTree(multiline, ambitious));
  pick(branch(body, "else").picker, "Today");
  expect(read()).toEqual(ifTree(multiline, today));
  edit(text, "great progress");
  expect(read()).toEqual(ifTree({ text: "great progress" }, today));
});

it("preserves legacy condition order and same-field OR rows when only a result changes", async () => {
  const { body, mount, read } = await boot();
  const legacy = { groups: [
    { field: "weight", op: "lt", value: 80 },
    { field: ruleField, op: "range", from: 10, to: 15 },
    { field: "weight", op: "gt", value: 90 },
  ] };
  const tree = ifTree(weight, timer, legacy);
  mount(tree);
  expect(read()).toEqual(tree);
  pick(branch(body, "else").picker, "Today");
  expect(read()).toEqual(ifTree(weight, today, legacy));
});

it("requires a complete condition and two results, preserving zero and the rule builder's empty-value operator", async () => {
  const { body, read } = await boot();
  const cond = body.querySelector("[data-l1-if-cond]")!;
  const then = branch(body, "then");
  const otherwise = branch(body, "else");
  pick(then.picker, "Type a number");
  expect(then.literal("Number").getAttribute("type")).toBe("number");
  edit(then.literal("Number"), "0");
  pick(otherwise.picker, "Type text");
  edit(otherwise.literal("Text"), ambitious.text);
  expect(read()).toBeNull();
  click(cond, "+ Add condition");
  pick(cond.querySelector(".lg-rb-field")!, "Current weight");
  pick(cond.querySelector(".lg-rb-op")!, "in list");
  expect(read()).toBeNull();
  pick(cond.querySelector(".lg-rb-op")!, "is empty");
  const empty = { groups: [{ field: "weight", op: "eq", value: "" }] };
  expect(read()).toEqual(ifTree({ num: 0 }, ambitious, empty));
  edit(then.literal("Number"), "");
  expect(read()).toBeNull();
  pick(then.picker, "Current weight");
  edit(otherwise.literal("Text"), "   ");
  expect(read()).toBeNull();
  edit(otherwise.literal("Text"), " ambitious ");
  expect(read()).toEqual(ifTree(weight, { text: " ambitious " }, empty));
  pick(otherwise.picker, "Choose a value");
  expect(read()).toBeNull();
});

it("bubbles updated trees from the body for result edits, hidden output writes and condition controls", async () => {
  const { root, body, document, mount, read } = await boot();
  mount(ifTree(great, ambitious));
  const changes: (CalcNode | null)[] = [];
  root.addEventListener("input", event => { if (event.target === body) changes.push(read()); });
  const otherwise = branch(body, "else");
  pick(otherwise.picker, "Type a number");
  edit(otherwise.literal("Number"), "0", "change");
  const cond = body.querySelector("[data-l1-if-cond]")!;
  edit(cond.querySelector(".lg-rb-value")!, "10");
  // A condition's control can also bubble after a silent output write.
  const create = vi.spyOn(document, "createEvent").mockImplementation(() => { throw new Error("No legacy events"); });
  edit(cond.querySelector(".lg-rb-value")!, "5");
  create.mockRestore();
  // This button writes the hidden output without a native input/change of its own.
  click(cond, "Remove condition");
  expect(changes).toEqual([
    null, ifTree(great, { num: 0 }),
    ...[10, 5].map(value => ifTree(great, { num: 0 }, { groups: [{ field: ruleField, op: "lte", value }] })),
    null,
  ]);
});

it("clears a removed draft timer from a result while keeping the condition controls intact", async () => {
  const { root, body, mount, read } = await boot();
  mount(ifTree(percent, timer));
  click(root.querySelector('[data-l1-row="timer:t1"]')!, "Remove");
  expect(branch(body, "then").picker.value).toBe(percent.var);
  expect(branch(body, "else").picker.value).toBe("");
  expect(body.querySelector(".lg-rb-field")!.value).toBe(ruleField);
  expect(read()).toBeNull();
});

it("shows the condition-picker message and keeps a stored If incomplete when the builder is absent", async () => {
  const { body, mount, read } = await boot(false);
  mount(ifTree(great, ambitious));
  expect(body.querySelector("[data-l1-if-cond]")!.textContent).toBe("The condition picker could not load.");
  expect(read()).toBeNull();
});
