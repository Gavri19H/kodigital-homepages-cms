import { ok } from "node:assert/strict";
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { HiddenTyping } from "../src/public/leadgen/dynamic/l2/shared/types";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Inspector = {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
});
afterEach(__resetDynamicRegistryForTests);

function group() {
  const hidden = dynInspectorGroups().find(group => group.key === "hidden_typing");
  ok(hidden, "Missing Hidden typing inspector");
  return hidden;
}

function load(globals = {}, helpers = "") {
  const register = vi.fn<(key: string, impl: Inspector) => void>();
  new Script(helpers + "\n" + group().script).runInNewContext({ ...globals, window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register).toHaveBeenCalledExactlyOnceWith("hidden_typing", { populate: expect.any(Function), collect: expect.any(Function) });
  return register.mock.calls[0]![1];
}

function question(key: string, props?: LeadgenComponentNode["props"]): LeadgenComponentNode {
  return { type: "FreeTextQuestion", question_id: "q_" + key, question_key: key, internal_field: "field_" + key,
    answer_type: "string", ...(props && { props }) };
}

function password(key: string, settings: HiddenTyping = {}) {
  return question(key, { dyn: { hidden_typing: settings, secret: true } });
}

// Use the island's own tree and label functions, including its question-group traversal.
function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  ok(start >= 0, "Missing Studio function " + name);
  const firstLine = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (firstLine.endsWith("}")) return firstLine;
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  }", start);
  ok(end >= 0, "Missing end of Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end + "\n  }".length);
}

function editor(node: LeadgenComponentNode, components = [node]) {
  const document = miniDocument(`<input id="lg-section-headline" value="Choose a password"><div id="block">${group().html()}</div>`);
  const root = document.getElementById("block")!;
  // miniDocument's select needs the native distinction between no selection (-1)
  // and the explicitly selected empty option (0). Both read back as value "".
  const match = root.querySelector("select")! as MiniNode & { selectedIndex: number };
  match.selectedIndex = 0;
  Object.defineProperty(match, "value", {
    get: () => match.children[match.selectedIndex]?.value ?? "",
    set: (value: string) => { match.selectedIndex = match.children.findIndex(option => option.value === value); },
  });
  const helpers = ["walkTree", "isContainerType", "typeMeta", "typeLabel", "sectionFieldLabels",
    "internalFieldsOf", "trimStr", "currentHeadlineText", "appendOption"].map(studioFunction).join("\n");
  const inspector = load({
    document, state: { content: { components } },
    studioMeta: { types: { Stack: { container: true }, QuestionGrid: { question_group: true }, FreeTextQuestion: { label: "Text" } } },
  }, helpers);
  function open(next: LeadgenComponentNode) {
    node = next;
    inspector.populate(node, root);
  }
  const collect = () => inspector.collect(node, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  open(node);
  return { open, collect, field: (name: string) => root.querySelector(`[data-l2="hidden-${name}"]`)! };
}

function options(select: MiniNode) {
  return select.querySelectorAll("option").map(option => [option.value, option.textContent]);
}

it("registers Hidden typing on the text question's Content tab", () => {
  expect(group()).toMatchObject({
    lane: "l2", key: "hidden_typing", title: "Hidden typing", tab: "content",
    target: { kind: "component", forTypes: ["FreeTextQuestion"] },
  });
});

it("renders the labelled controls, bounds, messages and fixed note", () => {
  const { root } = miniDocument(group().html());
  for (const [selector, label] of [
    ['input[type="checkbox"][data-l2="hidden-on"]', "Hide what the visitor types (passwords)"],
    ['input[type="checkbox"][data-l2="hidden-reveal"]', "Show a show/hide button"],
    ['input[type="number"][data-l2="hidden-min"][min="1"][max="64"][step="1"]', "At least characters"],
    ['select[data-l2="hidden-match"]', "Must match No other field"],
    ['input[data-l2="hidden-mismatch-text"]', "Message when they don't match"],
    ['input[data-l2="hidden-short-text"]', "Message when it is too short"],
  ] as const) {
    expect(root.querySelector(selector)?.closest("label")?.textContent.trim().replace(/\s+/g, " "), selector).toBe(label);
  }
  expect(options(root.querySelector("select")!)).toEqual([["", "No other field"]]);
  expect(root.querySelector('[data-l2="hidden-mismatch-text"]')?.getAttribute("placeholder")).toBe("The passwords don't match.");
  expect(root.querySelector('[data-l2="hidden-short-text"]')?.getAttribute("placeholder")).toBe("Use at least 8 characters.");
  const note = root.querySelectorAll("p").find(p => p.textContent ===
    'What the visitor types here is never saved or sent. Only "set password" and "copy a value" on the same visit can use it.');
  ok(note);
  expect(note.closest("[hidden]")).toBeNull();
});

it("compiles and registers both handlers before the studio fills its controls", () => { load(); });

it("starts at eight characters and explains the Required conflict without changing Required", () => {
  const node = { ...question("first"), required: true };
  const { field, collect, open } = editor(node);
  collect();
  expect(node).not.toHaveProperty("props");
  expect(field("settings").hidden).toBe(true);
  expect(field("required").hidden).toBe(true);
  field("on").checked = true;
  field("on").fire("change");
  expect(field("settings").hidden).toBe(false);
  expect(field("required").hidden).toBe(false);
  expect(field("required").textContent).toBe("Turn off Required for this question — hidden typing checks its own answer.");
  expect(node.required).toBe(true);
  expect(node.props?.dyn).toEqual({ hidden_typing: { min_length: 8 }, secret: true });
  node.required = false;
  open(node);
  expect(field("on").checked).toBe(true);
  expect(field("required").hidden).toBe(true);
});

it("offers only other hidden text questions, keyless ones by question id, and refreshes their labels and eligibility on reopen", () => {
  const first = password("original");
  const current = password("confirmation", { must_match: "original" });
  const backup = password("backup");
  backup.props!.label = "Backup <field>";
  const alternate = { ...password("alternate"), label: "Alternate password" };
  const keyless = password("keyless");
  delete keyless.question_key;
  const children = [first, current, backup, alternate, keyless, question("ordinary"), question("marker", { dyn: { secret: true } }),
    { ...password("number"), type: "NumberInputQuestion" as const }];
  const { field, open, collect } = editor(current, [{ type: "Stack", question_id: "stack", children: [
    { type: "QuestionGrid", question_id: "grid", children },
  ] }]);
  const select = field("match");
  expect(options(select)).toEqual([
    ["", "No other field"], ["original", "Choose a password"], ["backup", "Backup <field>"], ["alternate", "Alternate password"],
    ["q_q_keyless", "Text (3)"],
  ]);
  expect(select.children.every(option => !option.children.length)).toBe(true);
  expect(select.value).toBe("original");
  expect(field("match-missing").hidden).toBe(true);
  delete first.props!.dyn;
  backup.props!.label = "New backup label";
  children.splice(children.indexOf(alternate), 1);
  open(current);
  expect(options(select)).toEqual([["", "No other field"], ["backup", "New backup label"], ["q_q_keyless", "Text (2)"]]);
  expect(select.value).toBe("");
  expect(field("match-missing").hidden).toBe(false);
  collect();
  expect(current.props?.dyn).toEqual({ hidden_typing: { must_match: "original" }, secret: true });
  select.value = "";
  select.fire("change");
  expect(field("match-missing").hidden).toBe(true);
  expect(current.props?.dyn).toEqual({ hidden_typing: {}, secret: true });
});

it("saves and reopens a confirmation by question key, then clears both markers without losing other settings", () => {
  const first = question("first", { label: "Your password" });
  const repeat = question("repeat", { label: "Confirm password" });
  const { field, open, collect } = editor(first, [first, repeat]);
  field("on").checked = true;
  field("on").fire("input");
  open(repeat);
  expect(options(field("match"))).toEqual([["", "No other field"], ["first", "Your password"]]);
  field("on").checked = field("reveal").checked = true;
  field("min").value = "64";
  field("match").value = "first";
  field("mismatch-text").value = "Enter the same password again.";
  field("short-text").value = "Use a longer password.";
  collect();
  const saved: HiddenTyping = { min_length: 64, show_hide: true, must_match: "first",
    mismatch_text: "Enter the same password again.", short_text: "Use a longer password." };
  expect(repeat.props?.dyn).toEqual({ hidden_typing: saved, secret: true });
  expect(validateSectionContent({ components: [first, repeat] })).toMatchObject({ ok: true, errors: [] });
  open(first);
  expect(field("reveal").checked).toBe(false);
  expect(field("mismatch-text").value).toBe("");
  open(repeat);
  expect(field("reveal").checked).toBe(true);
  expect(["min", "match", "mismatch-text", "short-text"].map(name => field(name).value))
    .toEqual(["64", "first", saved.mismatch_text, saved.short_text]);
  field("reveal").checked = false;
  for (const name of ["match", "mismatch-text", "short-text"]) field(name).value = "";
  collect();
  expect(repeat.props?.dyn).toEqual({ hidden_typing: { min_length: 64 }, secret: true });
  Object.assign(repeat.props!.dyn!, { vars: { spans: {} } });
  field("on").checked = false;
  field("on").fire("change");
  expect(repeat.props).toEqual({ label: "Confirm password", dyn: { vars: { spans: {} } } });
  expect(first.props?.dyn).toEqual({ hidden_typing: { min_length: 8 }, secret: true });
});

it("preserves an existing implicit one-character minimum and a match outside this section on an untouched save", () => {
  const node = password("existing", { short_text: "", show_hide: true, must_match: "earlier_section" });
  const original = JSON.stringify(node);
  const { field, collect } = editor(node);
  expect(field("min").value).toBe("1");
  expect(field("short-text").getAttribute("placeholder")).toBe("Use at least 1 character.");
  collect();
  expect(JSON.stringify(node)).toBe(original);
});

it("keeps the secret marker through minimum edits and lets the worker enforce the displayed bounds", () => {
  const node = password("existing", { min_length: 8 });
  const { field } = editor(node);
  for (const minimum of [0, 65, 1.5, 1, 64]) {
    field("min").value = String(minimum);
    field("min").fire("input");
    expect(field("short-text").getAttribute("placeholder")).toBe(`Use at least ${minimum} character${minimum === 1 ? "" : "s"}.`);
    expect(node.props?.dyn).toEqual({ hidden_typing: { min_length: minimum }, secret: true });
    const result = validateSectionContent({ components: [node] });
    if (minimum === 1 || minimum === 64) expect(result.errors).toEqual([]);
    else expect(result.errors.map(issue => issue.message)).toContain("Enter a whole number from 1 to 64.");
  }
});
