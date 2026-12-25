import { ok } from "node:assert/strict";
import { Script, runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynGroupScript, dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import type { LeadgenChoice } from "../src/public/leadgen/components/content-schema";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { AfterAnswer } from "../src/public/leadgen/dynamic/l2/shared/types";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Question = {
  type: string;
  choices?: Pick<LeadgenChoice, "label" | "value">[];
  props?: { yesLabel?: string; noLabel?: string; dyn?: { after_answer?: AfterAnswer; only_this?: { values: string[] } } };
};
type Inspector = { populate(node: Question, root: MiniNode): void; collect(node: Question, root: MiniNode): void };

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
});
afterEach(__resetDynamicRegistryForTests);

function group() {
  const match = dynInspectorGroups().find(group => group.key === "after_answer");
  ok(match, "Expected the After an answer inspector");
  return match;
}

function field(root: MiniNode, name: string, value?: string) {
  const selector = `[data-l2="after-${name}"]` + (value === undefined ? "" : `[data-value="${value}"]`);
  const element = root.querySelector(selector);
  ok(element, selector);
  return element;
}

function options(select: MiniNode) {
  return select.querySelectorAll("option").map(option => [option.value, option.textContent]);
}

function choose(select: MiniNode, value: string) {
  select.value = value;
  select.fire("input");
  select.fire("change");
}

function editor(v2 = false) {
  const document = miniDocument(`<body><select data-frame-pick-quote>
    <option value=""></option><option value="first">First</option><option value="second">Second</option>
    </select><div id="block">${group().html()}</div></body>`);
  const root = document.getElementById("block")!;
  const create = document.createElement;
  document.createElement = tag => {
    const element = create(tag);
    if (tag === "textarea") Object.assign(element, {
      selectionStart: 0, selectionEnd: 0,
      setSelectionRange(start: number, end: number) { Object.assign(element, { selectionStart: start, selectionEnd: end }); },
    });
    return element;
  };
  const state = { continue_mode: "button" };
  const setContinueMode = vi.fn((mode: string) => { state.continue_mode = mode; });
  const fetch = vi.fn(async (_url: string) => Response.json({ screens: [] }));
  const register = vi.fn<(key: string, inspector: Inspector) => void>();
  const location = { search: "" };
  runInNewContext(dynGroupScript(group(), v2), {
    window: { __LG_STUDIO_DYN__: { group: register }, location }, document, fetch, state, setContinueMode, URLSearchParams, Event,
  });
  expect(register).toHaveBeenCalledExactlyOnceWith("after_answer", { populate: expect.any(Function), collect: expect.any(Function) });
  const inspector = register.mock.calls[0]![1];
  let owner: Question;
  function open(node: Question) {
    owner = node;
    inspector.populate(node, root);
  }
  const collect = () => inspector.collect(owner, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  return { root, document, state, setContinueMode, fetch, location, open, collect, frame: document.querySelector("[data-frame-pick-quote]")! };
}

it("registers the Content group for the five supported question types", () => {
  expect(group()).toMatchObject({
    lane: "l2", key: "after_answer", tab: "content", title: "After an answer",
    target: { kind: "component", forTypes: [
      "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "TwoButtonYesNo", "MultiChoiceCardGroup",
    ] },
  });
});

it("renders every action and delay, plus labelled message and pop-up controls", () => {
  const { root } = miniDocument(group().html());
  expect(options(root.querySelector('select[data-l2="after-then"]')!)).toEqual([
    ["", "Nothing more (today)"], ["at_once", "Move on at once"], ["move_after", "Move on after a delay"],
    ["message_move", "Show a message, then move on"], ["message_stay", "Show a message and stay"], ["popup", "Open a pop-up"],
  ]);
  expect(options(root.querySelector('select[data-l2="after-delay"]')!)).toEqual([
    ["100", "0.1 s"], ["500", "0.5 s"], ["700", "0.7 s"], ["1000", "1 s"], ["1200", "1.2 s"], ["1500", "1.5 s"],
    ["1700", "1.7 s"], ["2000", "2 s"], ["2500", "2.5 s"], ["3000", "3 s"], ["10000", "10 s"], ["custom", "Custom duration"],
  ]);
  expect(root.querySelector('input[data-l2="after-seconds"][min="0.1"][max="10"][step="0.001"]')).toBeTruthy();
  const message = field(root, "message-template").content!;
  expect(message.querySelector('textarea[data-l2="after-message"][data-value]')).toBeTruthy();
  expect(message.querySelector("label")!.textContent).toBe('Message for ""');
  expect(message.querySelector("button[data-dyn-var-target]")!.textContent).toBe("+ Variable");
  expect(root.querySelector('select[data-l2="after-popup"]')).toBeTruthy();
  expect(field(root, "popup-fields").querySelector("legend")!.textContent).toBe("Only after these answers");
  expect(field(root, "popup-template").content!.querySelector('input[type="checkbox"][data-l2="after-popup-for"][data-value]')).toBeTruthy();
  expect(field(root, "popup-note").textContent).toBe("Pick the quote in the preview bar to list its pop-ups.");
});

it("compiles and registers the inspector with exactly one copy of the shared variable picker at the end", () => {
  const script = group().script;
  expect(() => new Script(script)).not.toThrow();
  expect(script).not.toMatch(/[^\x00-\x7f]/);
  const picker = VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  expect(script.split(picker)).toHaveLength(2);
  expect(script.endsWith(picker)).toBe(true);
  expect(editor().document.getElementById("lg-dyn-var-picker")).toBeTruthy();
});

it("round-trips today's settings without writing, and changes Go to next only on an explicit choice", () => {
  const ui = editor();
  const node: Question = { type: "ButtonAnswerGroup", choices: [{ value: "walk", label: "Walk" }] };
  const then = field(ui.root, "then");
  const original = JSON.stringify(node);
  for (const [mode, action] of [["button", ""], ["auto_advance", "at_once"]] as const) {
    ui.state.continue_mode = mode;
    ui.open(node);
    expect(then.value).toBe(action);
    ui.collect();
    expect(JSON.stringify(node)).toBe(original);
  }
  expect(ui.setContinueMode).not.toHaveBeenCalled();
  choose(then, "");
  expect(ui.setContinueMode).toHaveBeenCalledExactlyOnceWith("button");
  choose(then, "move_after");
  expect(node.props?.dyn?.after_answer).toEqual({ then: "move_after", delay_ms: 700 });
  choose(then, "at_once");
  expect(ui.setContinueMode.mock.calls).toEqual([["button"], ["auto_advance"], ["auto_advance"]]);
  expect(node.props?.dyn).not.toHaveProperty("after_answer");
  ui.collect();
  expect(ui.setContinueMode).toHaveBeenCalledTimes(3);
});

it("retains delayed moves when Go to next is refused and resets the delay default when changing action", () => {
  const ui = editor();
  const node: Question = { type: "IconCardAnswerGrid" };
  ui.setContinueMode.mockImplementation(() => { ui.state.continue_mode = "button"; });
  ui.open(node);
  const then = field(ui.root, "then");
  choose(then, "at_once");
  expect(then.value).toBe("");
  expect(node.props).toBeUndefined();
  choose(then, "move_after");
  expect(field(ui.root, "delay-field").hidden).toBe(false);
  expect(node.props?.dyn?.after_answer).toEqual({ then: "move_after", delay_ms: 700 });
  choose(field(ui.root, "delay"), "1200");
  expect(node.props?.dyn?.after_answer?.delay_ms).toBe(1200);
  choose(then, "message_move");
  expect(field(ui.root, "messages").hidden).toBe(false);
  expect(node.props?.dyn?.after_answer).toEqual({ then: "message_move", delay_ms: 1700 });
  expect(ui.setContinueMode.mock.calls).toEqual([["auto_advance"], ["auto_advance"], ["auto_advance"]]);
  ui.state.continue_mode = "auto_advance";
  choose(then, "message_stay");
  expect(ui.setContinueMode).toHaveBeenLastCalledWith("button");
  expect(field(ui.root, "delay-field").hidden).toBe(true);
  expect(node.props?.dyn?.after_answer).toEqual({ then: "message_stay" });
});

it("preserves an existing valid delay between presets when opening and saving another question", () => {
  const ui = editor();
  const stored: AfterAnswer = { then: "move_after", delay_ms: 1350 };
  const node: Question = { type: "ImageCardAnswerGrid", props: { dyn: { after_answer: stored } } };
  ui.open(node);
  expect(field(ui.root, "delay").value).toBe("custom");
  expect(field(ui.root, "seconds").value).toBe("1.35");
  expect(field(ui.root, "custom-field").hidden).toBe(false);
  ui.collect();
  expect(node.props?.dyn?.after_answer).toEqual(stored);
  for (const [seconds, ms] of [["0.1", 100], ["4.015", 4015], ["10", 10000]] as const) {
    choose(field(ui.root, "seconds"), seconds);
    expect(node.props?.dyn?.after_answer?.delay_ms).toBe(ms);
    expect(dynOptionGroups().find(g => g.key === "after_answer")!.validate(node.props?.dyn?.after_answer, node)).toEqual([]);
  }
  for (const invalid of ["0.0999", "2.0001", "10.0001"]) {
    choose(field(ui.root, "seconds"), invalid);
    expect(dynOptionGroups().find(g => g.key === "after_answer")!.validate(node.props?.dyn?.after_answer, node))
      .toMatchObject([{ path: "delay_ms" }]);
  }
  choose(field(ui.root, "delay"), "700");
  expect(field(ui.root, "custom-field").hidden).toBe(true);
  expect(node.props?.dyn?.after_answer?.delay_ms).toBe(700);
  ui.open({ type: "ButtonAnswerGroup" });
  expect(field(ui.root, "delay").querySelector('[value="1350"]')).toBeNull();
  expect(field(ui.root, "seconds").value).toBe("0.7");
  expect(field(ui.root, "custom-field").hidden).toBe(true);
  expect(ui.setContinueMode).not.toHaveBeenCalled();
});

it("reopens each answer's own inline chips and keeps only live references and answers on collect", async () => {
  const ui = editor();
  const spans = { s1: { var: "answer:age", format: "number" }, s10: { var: "answer:name" } };
  const node: Question = {
    type: "MultiChoiceCardGroup",
    choices: [{ value: 0, label: "40–49" }, { value: false, label: "<Later>" }, { value: "__proto__", label: "Other" }],
    props: { dyn: { only_this: { values: ["false"] }, after_answer: {
      then: "message_stay", messages: { "0": { text: "{{v:s1}} {{v:s10}}", spans }, false: { text: "Later" } },
    } } },
  };
  ui.fetch.mockResolvedValueOnce(Response.json({ groups: [{ items: [
    { id: "answer:age", label: "Age group" }, { id: "answer:name", label: "First name" },
  ] }] }));
  ui.open(node);
  const fields = ui.root.querySelectorAll('[data-l2="after-message"]');
  expect(fields.map(f => f.getAttribute("data-value"))).toEqual(["0", "false", "__proto__"]);
  expect(new Set(fields.map(f => f.id)).size).toBe(3);
  expect(fields.map(f => {
    const row = f.parentNode!;
    const input = f.hidden ? row.querySelector(".l2-message-parts")!.querySelector("textarea")! : f;
    return row.querySelector(`label[for="${input.id}"]`)!.textContent;
  })).toEqual(['Message for "40–49"', 'Message for "<Later>"', 'Message for "Other"']);
  for (const f of fields) expect(f.parentNode!.querySelector("button[data-dyn-var-target]")!.getAttribute("data-dyn-var-target")).toBe(f.id);
  expect(fields[0]!.hidden).toBe(true);
  await vi.waitFor(() => expect(fields[0]!.parentNode!.querySelectorAll("[data-l2-ref]").map(chip => chip.textContent))
    .toEqual(["Age group", "First name"]));
  expect(fields.map(f => f.value)).toEqual(["{{v:s1}} {{v:s10}}", "Later", ""]);
  expect(JSON.parse(fields[0]!.getAttribute("data-dyn-spans")!)).toEqual(spans);
  fields[0]!.value = "Age {{v:s1}}";
  fields[2]!.value = "Plain text";
  node.choices!.splice(1, 1);
  ui.collect();
  const stored = node.props!.dyn!.after_answer!;
  expect(stored).toEqual({ then: "message_stay", messages: {
    "0": { text: "Age {{v:s1}}", spans: { s1: spans.s1 } }, ["__proto__"]: { text: "Plain text" },
  } });
  expect(dynOptionGroups().find(g => g.key === "after_answer")!.validate(stored, node)).toEqual([]);
  choose(field(ui.root, "then"), "");
  expect(node.props!.dyn).toEqual({ only_this: { values: ["false"] } });
});

it("uses the shared picker to insert a quote variable at the caret in just the chosen answer", async () => {
  const ui = editor();
  ui.location.search = "?quote_id=query-quote";
  const node: Question = { type: "TwoButtonYesNo", props: { yesLabel: "Join", noLabel: "Later" } };
  ui.open(node);
  choose(field(ui.root, "then"), "message_move");
  const message = field(ui.root, "message", "false");
  expect(message.parentNode!.querySelector("label")!.textContent).toBe('Message for "Later"');
  expect(field(ui.root, "popup-for", "true").parentNode!.textContent.trim()).toBe("Join");
  // Supply the native dialog and textarea methods outside mini-dom's subset.
  const dialog = ui.document.getElementById("lg-dyn-var-picker")!;
  Object.assign(dialog, { showModal() {}, close() {} });
  message.value = "Walk with .";
  Object.assign(message, {
    selectionStart: 10, selectionEnd: 10,
    setSelectionRange(start: number, end: number) { Object.assign(message, { selectionStart: start, selectionEnd: end }); },
    setRangeText(token: string, start: number, end: number) {
      message.value = message.value.slice(0, start) + token + message.value.slice(end);
      Object.assign(message, { selectionStart: start + token.length, selectionEnd: start + token.length });
    },
    insertAdjacentElement: (_where: string, row: MiniNode) => message.parentNode!.appendChild(row),
    dispatchEvent: (event: Event) => message.fire(event.type),
  });
  ui.fetch.mockResolvedValue(Response.json({ groups: [{ group: "Answers", items: [{ id: "answer:companion", label: "Walking companion" }] }] }));
  message.parentNode!.querySelector("button")!.click();
  await vi.waitFor(() => expect(dialog.querySelector("[data-dyn-var-list] button")?.textContent).toBe("Walking companion"));
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/variables?quote_id=query-quote");
  dialog.querySelector("[data-dyn-var-list] button")!.click();
  expect(node.props!.dyn!.after_answer).toEqual({
    then: "message_move", delay_ms: 1700,
    messages: { false: { text: "Walk with {{v:s1}}.", spans: { s1: { var: "answer:companion" } } } },
  });
  expect(field(ui.root, "message", "true").value).toBe("");
  const parts = message.parentNode!.querySelector(".l2-message-parts")!;
  expect(message.hidden).toBe(true);
  expect(parts.hidden).toBe(false);
  expect(parts.querySelector("[data-l2-ref]")!.textContent).toBe("Walking companion");
  const [before, after] = parts.querySelectorAll("textarea");
  expect([before!.value, after!.value]).toEqual(["Walk with ", "."]);
  after!.value = " tomorrow.";
  after!.fire("input");
  expect(node.props!.dyn!.after_answer!.messages!.false!.text).toBe("Walk with {{v:s1}} tomorrow.");
  after!.fire("focus");
  Object.assign(after!, { selectionStart: 1, selectionEnd: 9 });
  ui.fetch.mockResolvedValueOnce(Response.json({ groups: [{ group: "Answers", items: [
    { id: "answer:companion", label: "Walking companion" }, { id: "answer:day", label: "Walking day" },
  ] }] }));
  message.parentNode!.querySelector("button[data-dyn-var-target]")!.click();
  const choices = dialog.querySelector("[data-dyn-var-list]")!;
  await vi.waitFor(() => expect(choices.querySelectorAll("button")).toHaveLength(2));
  choices.querySelectorAll("button")[1]!.click();
  expect(node.props!.dyn!.after_answer!.messages!.false).toEqual({
    text: "Walk with {{v:s1}} {{v:s2}}.", spans: { s1: { var: "answer:companion" }, s2: { var: "answer:day" } },
  });
  expect(parts.querySelectorAll("[data-l2-ref]").map(chip => chip.textContent)).toEqual(["Walking companion", "Walking day"]);
  const dayFormat = message.parentNode!.querySelector('select[data-l2-message-format="s2"]');
  ok(dayFormat, "the picked occurrence has a format control");
  choose(dayFormat, "words");
  expect(node.props!.dyn!.after_answer!.messages!.false!.spans!.s2).toEqual({ var: "answer:day", format: "words" });
  parts.querySelector('[data-l2-ref="answer:companion"]')!.click();
  expect(node.props!.dyn!.after_answer!.messages!.false).toEqual({
    text: "Walk with  {{v:s2}}.", spans: { s2: { var: "answer:day", format: "words" } },
  });
  parts.querySelector('[data-l2-ref="answer:day"]')!.click();
  expect(message.hidden).toBe(false);
  expect(node.props!.dyn!.after_answer!.messages!.false).toEqual({ text: "Walk with  ." });
});

it("previews readable message chips and round-trips formats per occurrence and per answer", async () => {
  const ui = editor();
  ui.location.search = "?quote_id=walk";
  const items = [
    { id: "answer:goal", label: "Walking goal", valueType: "text" },
    { id: "answer:weight", label: "Weight", valueType: "number" },
  ];
  ui.fetch.mockImplementation(async () => Response.json({ groups: [{ group: "Answers", items }] }));
  const node: Question = { type: "TwoButtonYesNo", props: { dyn: { after_answer: {
    then: "message_stay", messages: {
      true: { text: "For {{v:s1}}: {{v:s2}} / {{v:s3}}.", spans: {
        s1: { var: "answer:goal" }, s2: { var: "answer:weight", format: "whole" },
        s3: { var: "answer:weight", format: "dec1" },
      } },
      false: { text: "Later {{v:s1}}", spans: { s1: { var: "answer:goal", format: "as_is" } } },
    },
  } } } };
  ui.open(node);
  const row = (value: string) => field(ui.root, "message", value).parentNode!;
  const format = (row: MiniNode, key: string) => {
    const select = row.querySelector('select[data-l2-message-format="' + key + '"]');
    ok(select, "expected a format choice for " + key);
    return select;
  };
  const yes = row("true");
  await vi.waitFor(() => expect(yes.querySelector("[data-l2-message-preview]")?.textContent)
    .toContain("Weight · Whole number / Weight · 1 decimal."));
  expect(yes.querySelector("[data-l2-message-preview]")!.textContent).toMatch(/^Shows as: For Walking goal/);
  expect(yes.querySelector("[data-l2-message-preview]")!.textContent).not.toContain("{{");
  expect(field(ui.root, "message", "true").hidden).toBe(true);
  expect(yes.querySelector(".l2-message-parts")!.querySelectorAll("textarea").map(el => el.value))
    .toEqual(["For ", ": ", " / ", "."]);
  expect(format(yes, "s2").getAttribute("aria-label")).toBe("Format for Weight");
  expect(options(format(yes, "s2")).map(([id]) => id)).toContain("kg_lbs");
  expect(options(format(yes, "s1")).map(([id]) => id)).not.toContain("kg_lbs");
  choose(format(yes, "s3"), "kg_lbs");
  choose(format(yes, "s1"), "as_is");
  const messages = node.props!.dyn!.after_answer!.messages!;
  expect(messages.true!.spans).toEqual({
    s1: { var: "answer:goal", format: "as_is" }, s2: { var: "answer:weight", format: "whole" },
    s3: { var: "answer:weight", format: "kg_lbs" },
  });
  expect(messages.false!.spans!.s1).toEqual({ var: "answer:goal", format: "as_is" });
  expect(yes.querySelector("[data-l2-message-preview]")!.textContent)
    .toBe("Shows as: For Walking goal · As is: Weight · Whole number / Weight · kg shown in lbs.");
  ui.open(node);
  expect(format(row("true"), "s3").value).toBe("kg_lbs");
  choose(format(row("true"), "s1"), "");
  expect(node.props!.dyn!.after_answer!.messages!.true!.spans!.s1).toEqual({ var: "answer:goal" });
  expect(format(row("false"), "s1").value).toBe("as_is");

  // An edit after switching preview quotes must keep the new catalogue.
  ui.fetch.mockImplementation(async () => Response.json({ groups: [{ group: "Answers",
    items: [{ id: "answer:goal", label: "New goal", valueType: "number" }] }] }));
  choose(ui.frame, "second");
  await vi.waitFor(() => expect(format(row("true"), "s1").getAttribute("aria-label")).toBe("Format for New goal"));
  const savedField = field(ui.root, "message", "true");
  Object.assign(savedField, {
    setSelectionRange(start: number, end: number) { Object.assign(savedField, { selectionStart: start, selectionEnd: end }); },
    dispatchEvent: (event: Event) => savedField.fire(event.type),
  });
  row("true").querySelector('[data-l2-ref="answer:weight"]')!.click();
  expect(node.props!.dyn!.after_answer!.messages!.true!.spans).not.toHaveProperty("s2");
  // The second quote's shared list, then its answer list (which marks multi-choice answers).
  expect(ui.fetch.mock.calls.slice(-2)).toEqual([["/api/admin/leadgen/dyn/variables?quote_id=second"],
    ["/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=second"]]);
  expect(options(format(row("true"), "s1")).map(([id]) => id)).toContain("dec1");
});

it("shows only stationary choices on multi-choice questions and restores all actions and default Yes/No labels on reuse", () => {
  const ui = editor();
  ui.state.continue_mode = "auto_advance";
  ui.open({ type: "MultiChoiceCardGroup" });
  const then = field(ui.root, "then");
  expect(then.value).toBe("");
  expect(then.querySelectorAll("option").filter(o => o.hidden && o.disabled).map(o => o.value))
    .toEqual(["at_once", "move_after", "message_move"]);
  ui.open({ type: "TwoButtonYesNo" });
  expect(then.querySelectorAll("option").every(o => !o.hidden && !o.disabled)).toBe(true);
  expect(then.value).toBe("at_once");
  expect(ui.root.querySelectorAll('[data-l2="after-popup-for"]').map(el => [el.getAttribute("data-value"), el.parentNode!.textContent.trim()]))
    .toEqual([["true", "Yes"], ["false", "No"]]);
});

it("lists only the quote's pop-ups and saves restrictions by answer value, with no restriction for an empty selection", async () => {
  const ui = editor();
  ui.frame.value = "first";
  ui.fetch.mockResolvedValue(Response.json({ screens: [
    { id: "regular", name: "Screen", popup: false }, { id: "terms", name: "Terms", popup: true },
    { id: "detail", name: "", headline: "More details", popup: true },
  ] }));
  const node: Question = { type: "TwoButtonYesNo", props: { dyn: { after_answer: { then: "popup", popup: "terms", popup_for: ["false"] } } } };
  ui.open(node);
  const popup = field(ui.root, "popup");
  await vi.waitFor(() => expect(options(popup)).toEqual([["", "Choose a pop-up"], ["terms", "Terms"], ["detail", "More details"]]));
  expect(popup.value).toBe("terms");
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/screens?quote_id=first");
  choose(popup, "detail");
  const check = field(ui.root, "popup-for", "false");
  expect(check.checked).toBe(true);
  expect(node.props!.dyn!.after_answer).toEqual({ then: "popup", popup: "detail", popup_for: ["false"] });
  check.checked = false;
  check.fire("change");
  expect(node.props!.dyn!.after_answer).toEqual({ then: "popup", popup: "detail" });
  expect(dynOptionGroups().find(g => g.key === "after_answer")!.validate(node.props!.dyn!.after_answer, node)).toEqual([]);
});

it("keeps a saved pop-up through a missing quote and a failed request, then refreshes when the preview quote changes", async () => {
  const ui = editor();
  const node: Question = { type: "TwoButtonYesNo", props: { dyn: { after_answer: { then: "popup", popup: "terms" } } } };
  ui.open(node);
  const popup = field(ui.root, "popup");
  const note = field(ui.root, "popup-note");
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(note.hidden).toBe(false);
  expect(popup.value).toBe("terms");
  expect(options(popup)).toContainEqual(["terms", "Saved pop-up"]);
  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  choose(ui.frame, "first");
  await vi.waitFor(() => expect(note.hidden).toBe(false));
  expect(note.textContent).toBe("Could not load pop-ups for this quote.");
  ui.collect();
  expect(node.props!.dyn!.after_answer).toEqual({ then: "popup", popup: "terms" });
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [{ id: "terms", name: "Terms", popup: true }] }));
  choose(ui.frame, "second");
  await vi.waitFor(() => expect(options(popup)).toContainEqual(["terms", "Terms"]));
  expect(note.hidden).toBe(true);
  expect(popup.value).toBe("terms");
  expect(ui.fetch).toHaveBeenCalledTimes(2);
});

it.each([
  ["data-quote-public-id", "public id"], ["data-quote-id", "numeric id"], ["data-lg-quote-id", "studio id"],
] as const)("uses the enclosing %s ahead of the preview quote and URL", (attribute, id) => {
  const ui = editor();
  ui.document.body!.setAttribute(attribute, id);
  ui.frame.value = "first";
  ui.location.search = "?quote_id=in-url";
  ui.open({ type: "TwoButtonYesNo" });
  choose(field(ui.root, "then"), "popup");
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/screens?quote_id=" + encodeURIComponent(id));
});

it("uses the URL without a preview selection and ignores a response for a previous question and quote", async () => {
  const ui = editor();
  ui.location.search = "?quote_id=url%2Fquote";
  let answerFirst!: (response: Response) => void;
  ui.fetch.mockImplementationOnce(() => new Promise(resolve => { answerFirst = resolve; }));
  ui.open({ type: "TwoButtonYesNo", props: { dyn: { after_answer: { then: "popup", popup: "old" } } } });
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/leadgen/dyn/screens?quote_id=url%2Fquote");
  ui.frame.value = "second";
  ui.fetch.mockResolvedValueOnce(Response.json({ screens: [{ id: "new", name: "New", popup: true }] }));
  ui.open({ type: "ButtonAnswerGroup", props: { dyn: { after_answer: { then: "popup", popup: "new" } } } });
  const popup = field(ui.root, "popup");
  await vi.waitFor(() => expect(options(popup)).toContainEqual(["new", "New"]));
  answerFirst(Response.json({ screens: [{ id: "old", name: "Old", popup: true }] }));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(ui.fetch).toHaveBeenLastCalledWith("/api/admin/leadgen/dyn/screens?quote_id=second");
  expect(options(popup)).toEqual([["", "Choose a pop-up"], ["new", "New"]]);
  expect(popup.value).toBe("new");
});

// R7-216 "A note shows when the answer list cannot load": without it only the list formats are missing.
it("says so when the answer list can't load, and offers the list formats once it does", async () => {
  const ui = editor(true);
  ui.location.search = "?quote_id=walk";
  const items = [{ id: "answer:goal", label: "Walking goal", valueType: "number" }];
  let answers = () => new Response(null, { status: 503 });
  ui.fetch.mockImplementation(async url => url.includes("answer_refs=1") ? answers() : Response.json({ groups: [{ group: "Answers", items }] }));
  const node: Question = { type: "TwoButtonYesNo", props: { dyn: { after_answer: {
    then: "message_stay", messages: { true: { text: "For {{v:s1}}", spans: { s1: { var: "answer:goal" } } } },
  } } } };
  const saved = JSON.stringify(node);
  const note = "Could not load the answer list, so the list formats are missing here. Open this part again to retry.";
  const row = () => field(ui.root, "message", "true").parentNode!;
  ui.open(node);
  await vi.waitFor(() => expect(row().textContent).toContain(note));
  answers = () => Response.json({ groups: [{ group: "Answers", items: [{ ...items[0], multiChoice: true }] }] });
  ui.open(node);
  await vi.waitFor(() => expect(options(row().querySelector('[data-l2-message-format="s1"]')!).map(([id]) => id)).toContain("list"));
  await vi.waitFor(() => expect(row().textContent).not.toContain(note));
  expect(JSON.stringify(node)).toBe(saved);
});
