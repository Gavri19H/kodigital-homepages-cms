import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { L1_CALC_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/calc-editor-script";
import { L1_IF_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l1/if-editor-script";
import { L1_TAB_SCRIPT, PRICE_LIST_TRIGGER_LABEL, registerL1VariablesTab } from "../src/admin/leadgen/dynamic/l1/variables-tab";
import { dynQuoteTabs, type DynQuoteTab } from "../src/admin/leadgen/dynamic/slots";
import { variablesArea, type L1Calc, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { PRICE_LIST_START } from "../src/public/leadgen/dynamic/l1/timer-start";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { CalcNode } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const endpoint = "/api/admin/leadgen/dyn/l1/variables";
const query = "?quote_id=17";
const weight: CalcNode = { var: "answer:weight" };
const choiceLabel = "Activity <days>";
const screenLabel = "Offer <details>";
const today = "2026-12-07";
let tab: DynQuoteTab;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerL1VariablesTab();
  tab = dynQuoteTabs()[0]!;
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

function render(quoteId = 17) {
  return tab.render({ db: {} as D1Database, quoteId });
}

function fixture(overrides: Partial<L1Settings>) {
  const settings: L1Settings = {
    v: 1,
    calcs: [{ id: "c2", label: "Weight example", tree: weight }],
    timers: [{ id: "t3", label: "Offer timer", start: "offer", seconds: 424 }],
    samples: { "answer:weight": 80, "ready:price": 0, "ready:paid": false },
    ...overrides,
  };
  return {
    settings,
    answers: [
      { id: "answer:days", label: choiceLabel, valueType: "number", defaultSample: 0, choices: [
        { value: "0", label: "No walks" }, { value: "2", label: "Two walks" },
      ] },
      { id: "answer:weight", label: "Weight", valueType: "number", unit: "kg", defaultSample: 65 },
      { id: "answer:date", label: "Start date", valueType: "date", defaultSample: "2027-03-01" },
      { id: "answer:note", label: "Note", valueType: "text", defaultSample: "Walking" },
    ],
    ready: [
      { id: "ready:today", label: "Today", valueType: "date", group: "Ready-made", defaultSample: today },
      { id: "ready:price", label: "Price", valueType: "money", group: "Payments", defaultSample: 29, sample: settings.samples["ready:price"] },
      { id: "ready:current_year", label: "Year", valueType: "number", group: "Ready-made", defaultSample: 2026 },
      { id: "ready:paid", label: "Purchased", valueType: "bool", group: "Payments", defaultSample: false, sample: settings.samples["ready:paid"] },
    ],
    screens: [{ name: "Welcome", public_id: "welcome" }, { name: screenLabel, public_id: "offer" }],
    rule_fields: [{ internal_field: "weight", label: "Weight", group: "question" }],
  };
}

type Editor = {
  mount(body: MiniNode, calc: L1Calc | null, context: { editingId: string | null }): void;
  read(body: MiniNode): CalcNode | null;
};
type Variables = {
  quoteId: number;
  data: ReturnType<typeof fixture>;
  settings: L1Settings;
  editors: Partial<Record<"arith" | "ifelse", Editor>>;
  refresh(): void;
};

async function boot(overrides: Partial<L1Settings> = {}, editors: Variables["editors"] = {}) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(today + "T12:00:00Z"));
  const document = miniDocument(await render());
  const data = fixture(overrides);
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === endpoint + query && init.method === "GET") return Response.json(data);
    if (url === endpoint + query && init.method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) });
    if (url === endpoint + "/example" + query && init.method === "POST") {
      const { settings, tree } = JSON.parse(String(init.body)) as { settings: L1Settings; tree: CalcNode };
      const value = evaluateTree(tree, ref => settings.samples[ref] ?? data.answers.find(item => item.id === ref)?.defaultSample, { now: Date.now() });
      return Response.json({ value: value ?? null, text: value == null ? "—" : String(value) });
    }
    throw new Error("Unexpected variables request " + init.method + " " + url);
  });
  const window = {} as { __L1_VARS__: Variables };
  const context = createContext({ window, document, fetch, Date, setTimeout, clearTimeout });
  runInContext(L1_TAB_SCRIPT, context);
  // Plug-ins execute in the same script tag, before the initial GET resolves.
  Object.assign(window.__L1_VARS__.editors, editors);
  await vi.advanceTimersByTimeAsync(0);
  const root = document.querySelector("[data-l1-vars]")!;
  const status = root.querySelector("[data-l1-status]")!;
  function bodies(method: string) {
    return fetch.mock.calls.filter(([, init]) => init.method === method).map(([, init]) => JSON.parse(String(init.body)));
  }
  return { root, status, fetch, bodies, vars: window.__L1_VARS__ };
}

function field(parent: MiniNode, label: string) {
  return parent.querySelectorAll("[aria-label]").find(el => el.getAttribute("aria-label") === label)!;
}

function click(parent: MiniNode, label: string) {
  parent.querySelectorAll("button").find(button => button.textContent === label)!.click();
}

function row(root: MiniNode, id: string) {
  return root.querySelector('li[data-l1-row="' + id + '"]')!;
}

function example(root: MiniNode, id: string) {
  return row(root, id).querySelector("[data-l1-example]")!.textContent;
}

function edit(input: MiniNode, value: string, event = "input") {
  input.value = value;
  input.fire(event);
}

function mockEditor() {
  let tree: CalcNode | null;
  return {
    mount: vi.fn<Editor["mount"]>((body, calc) => {
      tree = calc?.tree ?? null;
      body.appendChild(new MiniNode("select"));
    }),
    read: vi.fn((_body: MiniNode) => tree),
    pick(value: CalcNode | null) { tree = value; },
  };
}

it("registers the Variables tab with four empty lists, named controls and hidden editors", async () => {
  expect(tab).toMatchObject({ lane: "l1", key: "variables", label: "Variables" });
  const doc = miniDocument(await render());
  const root = doc.querySelector('section[data-l1-vars][data-quote-id="17"]')!;
  expect(doc.root.children).toEqual([root]);
  const headings = root.querySelectorAll("h3");
  expect(headings.map(el => el.textContent)).toEqual(["Answers", "Ready-made", "Calculations", "Timers"]);
  for (const heading of headings) {
    const list = root.children[root.children.indexOf(heading) + 1]!;
    expect([list.tagName, list.children.length]).toEqual(["UL", 0]);
  }
  const calc = root.querySelector("[data-l1-calc-editor]")!;
  const timer = root.querySelector("[data-l1-timer-editor]")!;
  expect([calc.hidden, timer.hidden]).toEqual([true, true]);
  const buttons = (el: MiniNode) => el.querySelectorAll("button").map(button => button.textContent);
  expect(root.children.filter(el => el.tagName === "BUTTON").map(el => el.textContent))
    .toEqual(["New calculation", "New timer", "Save variables"]);
  expect(buttons(calc)).toEqual(["Arithmetic", "If … then … else", "Save calculation", "Cancel"]);
  expect(buttons(timer)).toEqual(["Save timer", "Cancel"]);
  expect(field(calc, "Calculation name").tagName).toBe("INPUT");
  expect(field(calc, "Round to").querySelectorAll("option").map(el => el.textContent))
    .toEqual(["Don't round", "Whole", "1 decimal", "2 decimals"]);
  expect(calc.querySelector("div[data-l1-calc-body]")).toBeTruthy();
  expect(calc.querySelector("p[data-l1-calc-example]")).toBeTruthy();
  expect(field(timer, "Timer name").tagName).toBe("INPUT");
  expect(field(timer, "Starts when").tagName).toBe("SELECT");
  for (const label of ["Minutes", "Seconds"]) expect(field(timer, label).getAttribute("type")).toBe("number");
  expect(root.querySelector('p[data-l1-status][role="status"]')).toBeTruthy();
  expect(tab.script).toBe(L1_TAB_SCRIPT + L1_CALC_EDITOR_SCRIPT + L1_IF_EDITOR_SCRIPT);
  expect(L1_TAB_SCRIPT).not.toMatch(/[^\x00-\x7f]|=>|\b(?:const|let|async|await)\b/);
  expect(tab.script).not.toContain("`");
  expect(tab.script).not.toContain("${");
});

it("escapes the quote identifier in the static root", async () => {
  const input = '17"><strong>A & B</strong>';
  const html = await render(input as unknown as number);
  expect(html).toContain('data-quote-id="17&quot;&gt;&lt;strong&gt;A &amp; B&lt;/strong&gt;"');
  const doc = miniDocument(html);
  expect(doc.querySelector("[data-l1-vars]")!.getAttribute("data-quote-id")).toBe(input);
  expect(doc.querySelector("strong")).toBeNull();
});

it("renders every variable and live example with T4 ids, grouped ready values and typed sample controls", async () => {
  const { root, vars, fetch } = await boot();
  expect(vars.quoteId).toBe(17);
  expect(fetch).toHaveBeenCalledWith(endpoint + query, expect.objectContaining({ method: "GET" }));
  const examples = Object.fromEntries(root.querySelectorAll("li[data-l1-row]").map(el => [
    el.getAttribute("data-l1-row"), el.querySelector("[data-l1-example]")!.textContent,
  ]));
  expect(examples).toEqual({
    "answer:days": "No walks", "answer:weight": "80 kg", "answer:date": "Mar 1", "answer:note": "Walking",
    "ready:today": "Dec 7", "ready:current_year": "2026", "ready:price": "0", "ready:paid": "false",
    "calc:c2": "80", "timer:t3": "07:04",
  });
  const payments = root.querySelector('ul[aria-label="Payments"]')!;
  expect(payments.querySelectorAll("[data-l1-row]").map(el => el.getAttribute("data-l1-row")))
    .toEqual(["ready:price", "ready:paid"]);
  const choice = field(root, "Sample value for " + choiceLabel);
  expect(choice.tagName).toBe("SELECT");
  expect(choice.querySelectorAll("option").map(el => [el.value, el.textContent]))
    .toEqual([["0", "No walks"], ["2", "Two walks"]]);
  expect(choice.value).toBe("0");
  for (const [label, type, value] of [
    ["Weight", "number", "80"], ["Start date", "date", "2027-03-01"], ["Note", "text", "Walking"],
    ["Price", "number", "0"], ["Purchased", "text", "false"],
  ]) {
    const control = field(root, "Sample value for " + label);
    expect([control.getAttribute("type"), control.value]).toEqual([type, value]);
  }
  expect(root.querySelector("days")).toBeNull();
  expect(root.querySelectorAll("[data-l1-sample]").filter(el => ["INPUT", "SELECT"].includes(el.tagName))).toHaveLength(6);
  for (const id of ["calc:c2", "timer:t3"]) {
    expect(row(root, id).querySelectorAll("button").map(el => el.textContent)).toEqual(["Edit", "Remove"]);
  }
});

it("renders Today and This year as read-only examples even when older settings contain clock samples", async () => {
  const { root, vars } = await boot({ samples: { "ready:today": "2000-01-01", "ready:current_year": 2000 } });
  for (const [id, value] of [["ready:today", "Dec 7"], ["ready:current_year", "2026"]] as const) {
    expect(row(root, id).querySelector("input")).toBeNull();
    expect(row(root, id).querySelector("select")).toBeNull();
    expect(example(root, id)).toBe(value);
  }
  expect(vars.settings.samples).toEqual({ "ready:today": "2000-01-01", "ready:current_year": 2000 });
  edit(field(root, "Sample value for Start date"), "2027-01-15");
  expect(example(root, "answer:date")).toBe("Jan 15");
});

it("debounces all calculation examples, preserves zero and removes cleared samples from only the draft", async () => {
  const calcs = [{ id: "c1", label: "Weight", tree: weight }, { id: "c3", label: "Walks", tree: { var: "answer:days" } }];
  const { root, vars, bodies, fetch } = await boot({ calcs });
  const input = field(root, "Sample value for Weight");
  fetch.mockClear();
  edit(input, "88");
  edit(input, "0", "change");
  edit(field(root, "Sample value for " + choiceLabel), "2", "change");
  expect(vars.settings.samples).toMatchObject({ "answer:weight": 0, "answer:days": 2 });
  expect(vars.data.settings.samples["answer:weight"]).toBe(80);
  expect(example(root, "answer:weight")).toBe("0 kg");
  expect(example(root, "answer:days")).toBe("Two walks");
  await vi.advanceTimersByTimeAsync(249);
  expect(bodies("POST")).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(bodies("POST")).toEqual(calcs.map(calc => ({ settings: vars.settings, tree: calc.tree })));
  expect(example(root, "calc:c1")).toBe("0");
  expect(example(root, "calc:c3")).toBe("2");
  edit(input, "");
  edit(field(root, "Sample value for Price"), "");
  expect(vars.settings.samples).not.toHaveProperty("answer:weight");
  expect(example(root, "ready:price")).toBe("29");
  await vi.advanceTimersByTimeAsync(250);
  expect(example(root, "calc:c1")).toBe("65");
  expect(vars.data.settings.samples["ready:price"]).toBe(0);
});

it("keeps the latest example when an earlier POST finishes last", async () => {
  const { root, fetch } = await boot();
  let finish!: (response: Response) => void;
  fetch.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  const input = field(root, "Sample value for Weight");
  edit(input, "81");
  await vi.advanceTimersByTimeAsync(250);
  edit(input, "82");
  await vi.advanceTimersByTimeAsync(250);
  finish(Response.json({ value: 81, text: "81" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(example(root, "calc:c2")).toBe("82");
});

it("creates t1 for the selected screen, validates duration, and edits, cancels and removes the timer", async () => {
  const { root, vars } = await boot({ timers: [] });
  const timer = root.querySelector("[data-l1-timer-editor]")!;
  click(root, "New timer");
  expect(timer.hidden).toBe(false);
  const screen = field(timer, "Starts when");
  expect(screen.querySelectorAll("option").map(el => [el.value, el.textContent]))
    .toEqual([["welcome", "Welcome first shows"], ["offer", screenLabel + " first shows"], [PRICE_LIST_START, PRICE_LIST_TRIGGER_LABEL]]);
  // R4F MINOR-4: "Starts when" + each option reads as one alternative (a screen first shows, or a button applies a price list).
  expect(PRICE_LIST_TRIGGER_LABEL).toBe("A button applies a price list (starts again on every tap)");
  expect(screen.querySelector("details")).toBeNull();
  click(timer, "Save timer");
  field(timer, "Timer name").value = " Offer timer ";
  field(timer, "Seconds").value = "1";
  click(timer, "Save timer");
  expect(vars.settings.timers).toHaveLength(0);
  screen.value = "offer";
  for (const invalid of ["0", "-1", "604801", "1.5"]) {
    field(timer, "Seconds").value = invalid;
    click(timer, "Save timer");
    expect(timer.hidden).toBe(false);
    expect(vars.settings.timers).toHaveLength(0);
  }
  field(timer, "Minutes").value = "7";
  field(timer, "Seconds").value = "4";
  click(timer, "Save timer");
  expect(vars.settings.timers).toEqual([{ id: "t1", label: "Offer timer", start: "offer", seconds: 424 }]);
  expect(timer.hidden).toBe(true);
  expect(example(root, "timer:t1")).toBe("07:04");
  click(row(root, "timer:t1"), "Edit");
  expect([screen.value, field(timer, "Minutes").value, field(timer, "Seconds").value]).toEqual(["offer", "7", "4"]);
  field(timer, "Minutes").value = "10080";
  field(timer, "Seconds").value = "0";
  screen.value = "welcome";
  click(timer, "Save timer");
  expect(vars.settings.timers).toEqual([{ id: "t1", label: "Offer timer", start: "welcome", seconds: 604800 }]);
  click(row(root, "timer:t1"), "Edit");
  field(timer, "Timer name").value = "Discard";
  click(timer, "Cancel");
  expect(vars.settings.timers[0]!.label).toBe("Offer timer");
  click(row(root, "timer:t1"), "Remove");
  expect(vars.settings.timers).toEqual([]);
  expect(row(root, "timer:t1")).toBeNull();
});

// T13 GAP-W2: a reward button can start a fresh countdown. The start is picked from the
// same list as the screens and saved as the trigger, never typed.
it("saves and reopens a timer that starts when a button applies a price list", async () => {
  const { root, vars, bodies } = await boot({ timers: [] });
  const timer = root.querySelector("[data-l1-timer-editor]")!;
  click(root, "New timer");
  const start = field(timer, "Starts when");
  field(timer, "Timer name").value = "Reward timer";
  field(timer, "Minutes").value = "10";
  start.value = PRICE_LIST_START;
  click(timer, "Save timer");
  expect(vars.settings.timers).toEqual([{ id: "t1", label: "Reward timer", start: "@price_list", seconds: 600 }]);
  expect(variablesArea.validate({ ...vars.settings, samples: {} })).toEqual([]);
  click(row(root, "timer:t1"), "Edit");
  expect(start.value).toBe(PRICE_LIST_START);
  expect(start.querySelectorAll("option").find(el => el.value === start.value)!.textContent).toBe(PRICE_LIST_TRIGGER_LABEL);
  click(timer, "Cancel");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(bodies("PUT").map(body => body.timers)).toEqual([[{ id: "t1", label: "Reward timer", start: "@price_list", seconds: 600 }]]);
});

it("hosts both picked-tree editors, restores rounding and saves a new calculation after the highest id", async () => {
  const arith = mockEditor();
  const ifelse = mockEditor();
  const conditional: CalcNode = { op: "if", cond: { groups: [] }, args: [{ num: 2 }, { num: 3 }] };
  const rounded: L1Calc = { id: "c8", label: "Rounded", tree: { op: "round", digits: 0, args: [conditional] } };
  const { root, vars, fetch, bodies } = await boot({ calcs: [rounded] }, { arith, ifelse });
  const editor = root.querySelector("[data-l1-calc-editor]")!;
  const body = editor.querySelector("[data-l1-calc-body]")!;
  const output = editor.querySelector("[data-l1-calc-example]")!;
  const name = field(editor, "Calculation name");
  const round = field(editor, "Round to");
  click(row(root, "calc:c8"), "Edit");
  expect(ifelse.mount).toHaveBeenLastCalledWith(body, { ...rounded, tree: conditional }, { editingId: "c8" });
  expect([name.value, round.value]).toEqual(["Rounded", "0"]);
  click(editor, "Arithmetic");
  expect(arith.mount).toHaveBeenLastCalledWith(body, null, { editingId: "c8" });
  click(editor, "If … then … else");
  name.value = "Renamed";
  click(editor, "Save calculation");
  expect(vars.settings.calcs).toEqual([{ ...rounded, label: "Renamed" }]);
  expect(vars.data.settings.calcs).toEqual([rounded]);

  click(root, "New calculation");
  expect(arith.mount).toHaveBeenLastCalledWith(body, null, { editingId: null });
  expect(editor.hidden).toBe(false);
  expect([name.value, round.value]).toEqual(["", ""]);
  edit(name, "Picked");
  click(editor, "Save calculation");
  expect(editor.hidden).toBe(false);
  expect(output.textContent).toBe("Example with this visitor: —");
  arith.pick({ num: 2.375 });
  body.querySelector("select")!.fire("input");
  edit(round, "2", "change");
  const tree = { op: "round", digits: 2, args: [{ num: 2.375 }] };
  fetch.mockClear();
  await vi.advanceTimersByTimeAsync(249);
  expect(bodies("POST")).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(bodies("POST")).toEqual([{ settings: vars.settings, tree }]);
  expect(output.textContent).toBe("Example with this visitor: 2.38");
  name.value = " ";
  click(editor, "Save calculation");
  expect(vars.settings.calcs).toHaveLength(1);
  name.value = "Picked";
  click(editor, "Save calculation");
  expect(editor.hidden).toBe(true);
  expect(vars.settings.calcs[1]).toEqual({ id: "c9", label: "Picked", tree });
  click(row(root, "calc:c9"), "Remove");
  expect(row(root, "calc:c9")).toBeNull();
  expect(vars.settings.calcs.map(calc => calc.id)).toEqual(["c8"]);
});

it("keeps a cyclic calculation out of the draft and lets the operator correct it", async () => {
  const ifelse = mockEditor();
  const calcs: L1Calc[] = [
    { id: "c2", label: "Weight", tree: weight },
    { id: "c3", label: "Derived weight", tree: { var: "calc:c2" } },
  ];
  const { root, vars, status } = await boot({ calcs }, { ifelse });
  const editor = root.querySelector("[data-l1-calc-editor]")!;
  click(row(root, "calc:c2"), "Edit");
  click(editor, "If … then … else");
  const cyclic: CalcNode[] = [
    { op: "if", cond: { groups: [] }, args: [weight, { var: "calc:c2" }] },
    { op: "if", cond: { groups: [{ field: "dyn:l1:calc_c3", op: "gt", value: 0 }] }, args: [weight, { num: 0 }] },
  ];
  for (const tree of cyclic) {
    const candidate = { ...vars.settings, calcs: calcs.map(calc => calc.id === "c2" ? { ...calc, tree } : calc) };
    expect(variablesArea.validate(candidate).map(issue => issue.code)).toEqual(["calculation_cycle"]);
    ifelse.pick(tree);
    click(editor, "Save calculation");
    expect(editor.hidden).toBe(false);
    expect(status.textContent).toMatch(/itself|cycl/i);
    expect(vars.settings.calcs).toEqual(calcs);
  }
  const valid: CalcNode = { op: "if", cond: { groups: [{ field: "weight", op: "gt", value: 0 }] }, args: [weight, { num: 0 }] };
  ifelse.pick(valid);
  click(editor, "Save calculation");
  expect(editor.hidden).toBe(true);
  expect(vars.settings.calcs[0]!.tree).toEqual(valid);
  expect(variablesArea.validate(vars.settings)).toEqual([]);
});

it("validates an editor's stale pick against the id a new calculation will receive at save time", async () => {
  const arith = mockEditor();
  const dependent: L1Calc = { id: "c5", label: "Derived weight", tree: { var: "calc:c6" } };
  const { root, vars, status } = await boot({
    calcs: [dependent, { id: "c6", label: "Weight", tree: weight }],
  }, { arith });
  const editor = root.querySelector("[data-l1-calc-editor]")!;
  click(root, "New calculation");
  field(editor, "Calculation name").value = "Replacement";
  arith.pick({ var: "calc:c5" });
  click(row(root, "calc:c6"), "Remove");
  click(editor, "Save calculation");
  expect(status.textContent).toMatch(/itself|cycl/i);
  expect(editor.hidden).toBe(false);
  expect(vars.settings.calcs).toEqual([dependent]);
  arith.pick(weight);
  click(editor, "Save calculation");
  expect(vars.settings.calcs).toEqual([dependent, { id: "c6", label: "Replacement", tree: weight }]);
});

it("sends the removal when a new timer takes the old timer's ID before Save variables", async () => {
  const { root, fetch, status } = await boot({ timers: [{ id: "t1", label: "Old timer", start: "welcome", seconds: 90 }] });
  click(row(root, "timer:t1"), "Remove");
  click(root, "New timer");
  const editor = root.querySelector("[data-l1-timer-editor]")!;
  field(editor, "Timer name").value = "Replacement clock";
  field(editor, "Starts when").value = "offer";
  field(editor, "Seconds").value = "45";
  click(editor, "Save timer");
  const message = "Old timer is used in: Offer screen text";
  fetch.mockResolvedValueOnce(Response.json({ issues: [{ message }] }, { status: 409 }));
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  const put = fetch.mock.calls.find(([, init]) => init.method === "PUT")![1];
  expect(new Headers(put.headers).get("X-L1-Removed-Variables")).toBe("timer:t1");
  expect(status.textContent).toBe(message);
});

it("puts refused rows back where they stood, keeps the other edits, and names why", async () => {
  const calcs = ["c1", "c2", "c3", "c4"].map(id => ({ id, label: "Row " + id, tree: weight })), timers = [{ id: "t1", label: "Clock", start: "offer", seconds: 60 }];
  const { root, vars, fetch, status } = await boot({ calcs, timers });
  for (const ref of ["calc:c2", "calc:c3", "calc:c4", "timer:t1"]) click(row(root, ref), "Remove");
  expect(vars.settings.calcs.map(({ id }) => id)).toEqual(["c1"]);
  // c4 may go; the other three are in use.
  fetch.mockResolvedValueOnce(Response.json({ issues: ["calc:c3", "calc:c2", "timer:t1"].map(path => ({ path, code: "variable_in_use", message: path + " is used" })) }, { status: 409 }));
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(vars.settings.calcs.map(({ id }) => id)).toEqual(["c1", "c2", "c3"]);
  expect(vars.settings.timers.map(({ id }) => id)).toEqual(["t1"]);
  for (const ref of ["calc:c2", "calc:c3", "timer:t1"]) expect(row(root, ref)).toBeTruthy();
  expect(status.textContent).toContain("calc:c3 is used");
  // The next save sends the one removal that is left, and no other.
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  const put = fetch.mock.calls.filter(([, init]) => init.method === "PUT").at(-1)![1];
  expect(JSON.parse(String(put.body)).calcs.map(({ id }: { id: string }) => id)).toEqual(["c1", "c2", "c3"]);
  expect(status.textContent).toBe("Saved");
});

it.each(["calcs", "timers"] as const)("a new row that took a removed one's id and is removed too never comes back in its place (%s)", async kind => {
  const calc = kind === "calcs", ref = calc ? "calc:c4" : "timer:t1";
  const old = calc ? { id: "c4", label: "Weeks", tree: weight } : { id: "t1", label: "Weeks", start: "welcome", seconds: 90 };
  const arith = { mount() {}, read: () => ({ num: 7 }) } as Editor;
  const { root, vars, fetch, status } = await boot({ calcs: [], timers: [], [kind]: [old] }, { arith });
  const add = () => {
    const editor = root.querySelector(calc ? "[data-l1-calc-editor]" : "[data-l1-timer-editor]")!;
    click(root, calc ? "New calculation" : "New timer");
    if (calc) click(editor, "Arithmetic");
    edit(field(editor, calc ? "Calculation name" : "Timer name"), "Score");
    if (!calc) { field(editor, "Starts when").value = "offer"; field(editor, "Seconds").value = "45"; }
    click(editor, calc ? "Save calculation" : "Save timer");
    // The free id is given again; that is what makes this dangerous.
    vars.settings[kind][0]!.id = old.id;
    vars.refresh();
    expect(vars.settings[kind].map(({ id, label }) => [id, label])).toEqual([[old.id, "Score"]]);
  };
  const refuse = async () => {
    fetch.mockResolvedValueOnce(Response.json({ issues: [{ path: ref, code: "variable_in_use", message: "Weeks is used in: Results screen text" }] }, { status: 409 }));
    click(root, "Save variables");
    await vi.advanceTimersByTimeAsync(0);
  };
  click(row(root, ref), "Remove");
  add();
  // While the new row holds the id, the old one can't come back, and the page says why.
  await refuse();
  expect(vars.settings[kind].map(({ label }) => label)).toEqual(["Score"]);
  expect(status.textContent).toBe("Weeks is used in: Results screen text. It can’t come back while “Score” has its place. Remove that one and save again.");
  click(row(root, ref), "Remove");
  await refuse();
  expect(vars.settings[kind]).toEqual([old]);
  expect(status.textContent).toBe("Weeks is used in: Results screen text");
});

it("a row removed while it is being saved comes back as it was saved, not as the one that had its id before", async () => {
  const { root, vars, fetch } = await boot({ calcs: [], timers: [{ id: "t1", label: "Weeks", start: "welcome", seconds: 90 }] });
  const editor = root.querySelector("[data-l1-timer-editor]")!;
  click(row(root, "timer:t1"), "Remove");
  click(root, "New timer");
  edit(field(editor, "Timer name"), "Score");
  field(editor, "Starts when").value = "offer";
  field(editor, "Seconds").value = "45";
  click(editor, "Save timer");
  const score = JSON.parse(JSON.stringify(vars.settings.timers));
  expect(score).toMatchObject([{ id: "t1", label: "Score" }]);
  let answer: (response: Response) => void = () => {};
  fetch.mockImplementationOnce(() => new Promise<Response>(done => { answer = done; }));
  click(root, "Save variables");
  click(row(root, "timer:t1"), "Remove");
  answer(Response.json({ settings: {} }));
  await vi.advanceTimersByTimeAsync(0);
  fetch.mockResolvedValueOnce(Response.json({ issues: [{ path: "timer:t1", code: "variable_in_use", message: "Score is used in: Results screen text" }] }, { status: 409 }));
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(vars.settings.timers).toEqual(score);
});

it("with nothing else changed there is nothing left to save after a refused removal", async () => {
  const { root, vars, fetch } = await boot();
  const before = JSON.stringify(vars.settings);
  click(row(root, "timer:t3"), "Remove");
  fetch.mockResolvedValueOnce(Response.json({ issues: [{ path: "timer:t3", code: "variable_in_use", message: "used" }] }, { status: 409 }));
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(JSON.stringify(vars.settings)).toBe(before);
  expect(root.querySelectorAll("button").find(button => button.textContent.trim() === "Save variables")!.disabled).toBe(true);
});

it("keeps an unavailable calculation kind incomplete and cancellable", async () => {
  const { root, vars } = await boot({ calcs: [] });
  const editor = root.querySelector("[data-l1-calc-editor]")!;
  click(root, "New calculation");
  for (const label of ["Arithmetic", "If … then … else"]) {
    click(editor, label);
    expect(editor.querySelector("[data-l1-calc-body]")!.textContent).toBe("This kind is not available yet.");
    expect(editor.querySelector("[data-l1-calc-example]")!.textContent).toBe("Example with this visitor: —");
  }
  edit(field(editor, "Calculation name"), "Incomplete");
  click(editor, "Save calculation");
  expect(vars.settings.calcs).toEqual([]);
  click(editor, "Cancel");
  expect(editor.hidden).toBe(true);
});

it("updates an open editor from the draft samples and retains a saved precision until the operator changes it", async () => {
  const rounded: CalcNode = { op: "round", digits: 4, args: [weight] };
  const { root, vars } = await boot({ calcs: [{ id: "c1", label: "Weight", tree: rounded }] }, { arith: mockEditor() });
  const editor = root.querySelector("[data-l1-calc-editor]")!;
  click(row(root, "calc:c1"), "Edit");
  const round = field(editor, "Round to");
  // MiniNode lacks the native select index. No matching option has index -1,
  // while explicitly choosing Don't round has index 0 and the same empty value.
  Object.assign(round, { selectedIndex: -1 });
  expect(round.getAttribute("title")).toBe("Rounded to 4 decimal places");
  expect(round.querySelectorAll("option")).toHaveLength(4);
  edit(field(root, "Sample value for Weight"), "81.23456");
  await vi.advanceTimersByTimeAsync(250);
  expect(editor.querySelector("[data-l1-calc-example]")!.textContent).toBe("Example with this visitor: 81.2346");
  expect(example(root, "calc:c1")).toBe("81.2346");
  click(editor, "Save calculation");
  expect(vars.settings.calcs[0]!.tree).toEqual(rounded);
  click(row(root, "calc:c1"), "Edit");
  Object.assign(round, { selectedIndex: 0 });
  edit(round, "", "change");
  click(editor, "Save calculation");
  expect(vars.settings.calcs[0]!.tree).toEqual(weight);
});

it("PUTs the complete draft, lists each validation issue as text and can retry the save", async () => {
  const { root, vars, status, bodies, fetch } = await boot();
  edit(field(root, "Sample value for Weight"), "71");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(bodies("PUT")).toEqual([vars.settings]);
  expect(status.textContent).toBe("Saved");
  const issues = [{ message: "Use a shorter label." }, { message: "Choose a screen for <Offer>." }];
  fetch.mockResolvedValueOnce(Response.json({ issues }, { status: 400 }));
  edit(field(root, "Sample value for Note"), "Keep this draft");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(status.querySelectorAll("span").map(el => el.textContent)).toEqual(issues.map(issue => issue.message));
  expect(status.querySelector("offer")).toBeNull();
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(bodies("PUT").slice(1)).toEqual([vars.settings, vars.settings]);
  expect(status.textContent).toBe("Saved");
});

it("sends back the revision it read or last saved and shows the stale-save message on 409 (row 30)", async () => {
  vi.useFakeTimers();
  const document = miniDocument(await render());
  const data = fixture({});
  const revisions = ["r-read", "r-saved"];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === endpoint + query && init.method === "GET") {
      return Response.json(data, { headers: { "X-L1-Revision": revisions[0]! } });
    }
    if (url === endpoint + query && init.method === "PUT") {
      return Response.json({ settings: JSON.parse(String(init.body)) }, { headers: { "X-L1-Revision": revisions[1]! } });
    }
    throw new Error("Unexpected variables request " + init.method + " " + url);
  });
  const window = {} as { __L1_VARS__: Variables };
  runInContext(L1_TAB_SCRIPT, createContext({ window, document, fetch, Date, setTimeout, clearTimeout }));
  await vi.advanceTimersByTimeAsync(0);
  const root = document.querySelector("[data-l1-vars]")!;
  const status = root.querySelector("[data-l1-status]")!;
  const sentRevisions = () => fetch.mock.calls.filter(([, init]) => init.method === "PUT")
    .map(([, init]) => new Headers(init.headers).get("X-L1-Revision"));

  // INT-F10 ruling: no-op save writes nothing, so each save follows a real edit.
  edit(field(root, "Sample value for Weight"), "81");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(status.textContent).toBe("Saved");
  edit(field(root, "Sample value for Weight"), "82");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(sentRevisions()).toEqual(["r-read", "r-saved"]);

  fetch.mockResolvedValueOnce(Response.json({ error: "Someone else saved this funnel. Reload to see their changes." }, { status: 409 }));
  edit(field(root, "Sample value for Weight"), "83");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  // contract C28, L10-02
  expect(status.textContent).toBe("Someone else saved this funnel. Reload to see their changes.");
  // A refused save keeps the revision it had; the operator must reload to move on.
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(sentRevisions()).toEqual(["r-read", "r-saved", "r-saved", "r-saved"]);

  // Removal conflicts (409 with issues) still list their own messages.
  fetch.mockResolvedValueOnce(Response.json({ issues: [{ message: "Used by a section." }] }, { status: 409 }));
  edit(field(root, "Sample value for Weight"), "84");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(status.textContent).toBe("Used by a section.");
});

it("shows the server's own reason for every refused save, not somebody else's save (B5, S0 row 2870 (2))", async () => {
  const { root, status, fetch } = await boot();
  const reason = "Variables changed during this save. Reload the Variables tab and try again.";
  fetch.mockResolvedValueOnce(Response.json({ error: reason }, { status: 409 }));
  edit(field(root, "Sample value for Weight"), "81");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(status.textContent).toBe(reason);
});

it("an older funnel in the way: the sentence, one button, and the typed timer stays in its fields (B5, S0 row 2870 (4))", async () => {
  const { root, status, fetch, bodies } = await boot({ timers: [], calcs: [] }); // no calculation: its example would ask the server first
  const timer = root.querySelector("[data-l1-timer-editor]")!;
  click(root, "New timer");
  edit(field(timer, "Timer name"), "Harbour offer");
  edit(field(timer, "Starts when"), "offer");
  edit(field(timer, "Seconds"), "45");
  const error = 'This save would switch the funnel\'s engine: "Harbour" still runs the older engine, so press Move to the new engine there first.';
  fetch.mockResolvedValueOnce(Response.json({ error, funnels: ["lgf_1"], how: "Use Move to the new engine", fix_url: "/admin/leadgen/quotes/q/edit" }, { status: 409 }));
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(status.textContent).toBe(error + "Move to the new engine");
  const ways = status.querySelectorAll("[data-engine-way]");
  expect(ways.map(way => way.getAttribute("href"))).toEqual(["/admin/leadgen/quotes/q/edit"]);
  expect([timer.hidden, field(timer, "Timer name").value, field(timer, "Starts when").value, field(timer, "Seconds").value]).toEqual([false, "Harbour offer", "offer", "45"]);
  // Moved in the other tab: the same Save goes through, with the timer once.
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(bodies("PUT").map(body => (body as L1Settings).timers.length)).toEqual([1, 1]);
  expect(status.textContent).toBe("Saved");
});

it("sends no revision when the read carried none (older server)", async () => {
  const { root, fetch } = await boot();
  edit(field(root, "Sample value for Weight"), "81"); // INT-F10: Save is on only after a change
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  const put = fetch.mock.calls.find(([, init]) => init.method === "PUT")![1];
  expect(new Headers(put.headers).has("X-L1-Revision")).toBe(false);
});

it.each([200, 400])("preserves edits made while a save is in flight (HTTP %i)", async responseStatus => {
  const { root, status, bodies, fetch } = await boot();
  let finish!: (response: Response) => void;
  fetch.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  edit(field(root, "Sample value for Weight"), "81"); // INT-F10: Save is on only after a change
  click(root, "Save variables");
  click(root, "Save variables");
  edit(field(root, "Sample value for Weight"), "93");
  const result = responseStatus === 200 ? { settings: bodies("PUT")[0] } : { issues: [{ message: "Previous draft issue" }] };
  finish(Response.json(result, { status: responseStatus }));
  await vi.advanceTimersByTimeAsync(0);
  expect(status.textContent).toBe("Unsaved changes");
  click(root, "Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(bodies("PUT").map(body => body.samples["answer:weight"])).toEqual([81, 93]);
  expect(status.textContent).toBe("Saved");
});

it.each([
  [500, "Internal Server Error", "Could not load variables."], [502, undefined, "Could not load variables."],
  [503, "The stored values can't be read right now.", "The stored values can't be read right now."], [409, "They can't be understood.", "They can't be understood."], [404, "Funnel not found", "Funnel not found"],
])("a failed opening (%i): the tab shows a sentence written for a person, never a bare code word", async (status, error, says) => {
  const document = miniDocument(await render());
  const fetch = async () => error === undefined ? new Response("<h1>Bad gateway</h1>", { status }) : Response.json({ error }, { status });
  runInContext(L1_TAB_SCRIPT, createContext({ window: {}, document, fetch, Date, setTimeout, clearTimeout }));
  await vi.waitFor(() => expect(document.querySelector('[role="status"]')!.textContent).toBe(says));
});
