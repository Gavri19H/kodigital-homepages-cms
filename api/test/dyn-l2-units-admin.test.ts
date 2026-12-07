import { ok } from "node:assert/strict";
import { Script } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { NumberLook, Units } from "../src/public/leadgen/dynamic/l2/shared/types";
import { UNIT_COUNTRIES } from "../src/public/leadgen/dynamic/l2/shared/units-math";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Key = "units" | "number_look";
type Question = LeadgenComponentNode & { props?: { dyn?: { units?: Units; number_look?: NumberLook } } };
type Inspector = { populate(node: Question, root: MiniNode): void; collect(node: Question, root: MiniNode): void };

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l2]);
});
afterEach(__resetDynamicRegistryForTests);

function group(key: Key) {
  const result = dynInspectorGroups().find(group => group.key === key);
  ok(result, `Missing ${key} inspector`);
  return result;
}

function question(props?: Question["props"]): Question {
  return { type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight",
    internal_field: "current_weight", answer_type: "number", ...(props && { props }) };
}

function load(key: Key) {
  const register = vi.fn<(key: string, impl: Inspector) => void>();
  new Script(group(key).script).runInNewContext({ window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register).toHaveBeenCalledExactlyOnceWith(key, { populate: expect.any(Function), collect: expect.any(Function) });
  return register.mock.calls[0]![1];
}

function editor(key: Key, node: Question) {
  const nativeBounds = ["min", "max", "step"].map(name =>
    `<input id="lg-vprop-${name}" data-inspector-vprop="${name}">`).join("");
  const doc = miniDocument(`<div data-studio-panel="content">${nativeBounds}<div id="group">${group(key).html()}</div></div>`);
  const root = doc.getElementById("group")!;
  const inspector = load(key);
  const collect = () => inspector.collect(node, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  function open(next: Question) {
    node = next;
    inspector.populate(node, root);
  }
  open(node);
  return { root, doc, open, collect };
}

function field(root: MiniNode, name: string, value?: string) {
  const selector = `[data-l2="${name}"]` + (value === undefined ? "" : `[value="${value}"]`);
  const input = root.querySelector(selector);
  ok(input, selector);
  return input;
}

function choose(root: MiniNode, name: "units-pair" | "units-start", value: string) {
  // The small DOM leaves native radio exclusivity to the caller.
  root.querySelectorAll(`[data-l2="${name}"]`).forEach(input => { input.checked = input.value === value; });
  field(root, name, value).fire("change");
}

function fill(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
}

it("registers Units in Content and Look in Style for the number question", () => {
  const target = { kind: "component", forTypes: ["NumberInputQuestion"] };
  expect(group("units")).toMatchObject({ lane: "l2", key: "units", title: "Units", tab: "content", target });
  expect(group("number_look")).toMatchObject({ lane: "l2", key: "number_look", title: "Look", tab: "style", target });
});

it("renders every labelled control and one checkbox per country in the shared list", () => {
  const { root } = miniDocument(group("units").html());
  function labelledInputs(selector: string) {
    return root.querySelectorAll(selector).map(el => [el.value, el.closest("label")!.textContent.trim()]);
  }
  expect(labelledInputs('input[type="radio"][data-l2="units-pair"]')).toEqual([
    ["kg_lbs", "kg / lbs"], ["cm_ftin", "cm / ft + in"], ["custom", "Custom pair"], ["", "None"],
  ]);
  expect(root.querySelector('input[data-l2="units-a"]')!.closest("label")!.textContent.trim()).toBe("First unit, the one saved");
  expect(root.querySelector('input[data-l2="units-b"]')!.closest("label")!.textContent.trim()).toBe("Second unit");
  expect(root.querySelector('input[type="number"][data-l2="units-factor"]')).toBeTruthy();
  expect(labelledInputs('input[type="radio"][data-l2="units-start"]')).toEqual([
    ["a", "first unit"], ["b", "second unit"], ["country", "By country"],
  ]);
  const countries = 'input[type="checkbox"][data-l2="units-country"]';
  expect(labelledInputs(countries)).toEqual(UNIT_COUNTRIES.map(({ code, name }) => [code, name]));
  expect(root.querySelectorAll(countries).filter(input => input.checked).map(input => input.value)).toEqual(["US", "LR", "MM"]);
  const look = miniDocument(group("number_look").html()).querySelector('select[data-l2="number-look"]')!;
  expect(look.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
    ["", "Standard (today)"], ["big", "From theme · big number"],
  ]);
});

it.each(["units", "number_look"] as const)("compiles the %s script and registers its handlers before the DOM is available", key => {
  load(key);
});

it("leaves a plain number untouched on save and clears Units and Look independently", () => {
  const node = question();
  const units = editor("units", node);
  const look = editor("number_look", node);
  const select = field(look.root, "number-look");
  units.collect();
  look.collect();
  expect(node).not.toHaveProperty("props");
  expect(field(units.root, "units-settings").hidden).toBe(true);
  fill(select, "big");
  choose(units.root, "units-pair", "kg_lbs");
  choose(units.root, "units-start", "b");
  expect(node.props?.dyn).toEqual({ number_look: { look: "big" }, units: { pair: "kg_lbs", start: "b" } });
  look.open(question());
  expect(select.value).toBe("");
  look.open(node);
  expect(select.value).toBe("big");
  fill(select, "");
  expect(node.props?.dyn).toEqual({ units: { pair: "kg_lbs", start: "b" } });
  fill(select, "big");
  choose(units.root, "units-pair", "");
  expect(node.props?.dyn).toEqual({ number_look: { look: "big" } });
});

it("updates the unit names and reads the existing range and step without changing them", () => {
  const node = question({ min: 0, max: 300, step: 0.5 });
  const { root, doc } = editor("units", node);
  const hint = field(root, "units-hint") as MiniNode & { title: string; onmouseenter(e: { currentTarget: MiniNode }): void };
  const bounds = hint.getAttribute("for")!.split(" ").map(id => doc.getElementById(id)!);
  ["0", "300", "0.5"].forEach((value, i) => { bounds[i]!.value = value; });
  for (const [pair, a, b] of [["kg_lbs", "kg", "lbs"], ["cm_ftin", "cm", "ft + in"]] as const) {
    choose(root, "units-pair", pair);
    expect(field(root, "units-start", "a").closest("label")!.textContent.trim()).toBe(a);
    expect(field(root, "units-start", "b").closest("label")!.textContent.trim()).toBe(b);
    expect(hint.textContent).toBe(`The allowed range and step above are in ${a}.`);
    expect(hint.hidden).toBe(false);
    expect(field(root, "units-custom").hidden).toBe(true);
    expect(field(root, "units-countries").hidden).toBe(true);
    expect(node.props).toMatchObject({ min: 0, max: 300, step: 0.5, dyn: { units: { pair, start: "a" } } });
  }
  hint.onmouseenter({ currentTarget: hint });
  expect(hint.title).toBe("Minimum 0, Maximum 300, Step 0.5");
  bounds[1]!.value = "250";
  hint.onmouseenter({ currentTarget: hint });
  expect(hint.title).toBe("Minimum 0, Maximum 250, Step 0.5");
  expect(root.querySelector("[data-inspector-vprop]")).toBeNull();
});

it("reopens country choices, keeps an empty list, and resets the controls for the next question", () => {
  const node = question({ dyn: { units: { pair: "cm_ftin", start: "country" } } });
  const { root, collect, open } = editor("units", node);
  const original = JSON.stringify(node);
  collect();
  expect(JSON.stringify(node)).toBe(original);
  expect(field(root, "units-countries").hidden).toBe(false);
  const countries = root.querySelectorAll('[data-l2="units-country"]');
  for (const input of countries.filter(input => input.checked)) {
    input.checked = false;
    input.fire("change");
  }
  expect(node.props?.dyn?.units?.b_countries).toEqual([]);
  open(node);
  expect(countries.filter(input => input.checked)).toHaveLength(0);
  const gb = field(root, "units-country", "GB");
  gb.checked = true;
  gb.fire("change");
  open(node);
  expect(countries.filter(input => input.checked).map(input => input.value)).toEqual(["GB"]);
  choose(root, "units-start", "a");
  expect(field(root, "units-countries").hidden).toBe(true);
  expect(node.props?.dyn?.units).toEqual({ pair: "cm_ftin", start: "a" });
  open(question());
  expect(field(root, "units-pair", "").checked).toBe(true);
  expect(countries.filter(input => input.checked).map(input => input.value)).toEqual(["US", "LR", "MM"]);
});

it("labels a custom conversion as it is typed and publishes the saved unit as its base", () => {
  const node = question({ label: "Length", min: 0, step: 0.5 });
  const { root, open } = editor("units", node);
  choose(root, "units-pair", "custom");
  expect(field(root, "units-custom").hidden).toBe(false);
  expect(field(root, "units-error").hidden).toBe(false);
  fill(field(root, "units-a"), "yards");
  fill(field(root, "units-b"), "feet");
  const factor = field(root, "units-factor");
  expect(factor.closest("label")!.textContent.trim().replace(/\s+/g, " ")).toBe("1 yards = feet");
  expect(field(root, "units-hint").textContent).toBe("The allowed range and step above are in yards.");
  expect(field(root, "units-start", "b").closest("label")!.textContent.trim()).toBe("feet");
  expect(node.props?.dyn).toBeUndefined();
  fill(factor, "3");
  choose(root, "units-start", "b");
  const units: Units = { pair: "custom", start: "b", custom: { a: "yards", b: "feet", factor: 3 } };
  expect(node.props?.dyn?.units).toEqual(units);
  expect(field(root, "units-error").hidden).toBe(true);
  expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  expect(projectSectionComponents([node])[0]?.dyn?.units).toEqual({ ...units, base: "yards", alt: "feet", factor: 3 });
  open(node);
  expect([field(root, "units-a").value, field(root, "units-b").value, factor.value]).toEqual(["yards", "feet", "3"]);
  expect(field(root, "units-start", "b").checked).toBe(true);
});

it("keeps the last valid pair through invalid edits and accepts the same label and number boundaries as the worker", () => {
  const node = question({ dyn: { units: { pair: "kg_lbs", start: "a" } } });
  const { root, collect } = editor("units", node);
  const original = JSON.stringify(node);
  choose(root, "units-pair", "custom");
  fill(field(root, "units-a"), "123456789");
  fill(field(root, "units-b"), "cm");
  const error = field(root, "units-error");
  const factor = field(root, "units-factor");
  fill(factor, "2.54");
  expect(error.textContent).toContain("1 to 8 characters for the first unit");
  expect(JSON.stringify(node)).toBe(original);
  const label = "📏".repeat(8);
  fill(field(root, "units-a"), label);
  expect(node.props?.dyn?.units?.custom).toEqual({ a: label, b: "cm", factor: 2.54 });
  const valid = JSON.stringify(node);
  fill(field(root, "units-b"), " ");
  expect(error.textContent).toContain("1 to 8 characters for the second unit");
  expect(JSON.stringify(node)).toBe(valid);
  fill(field(root, "units-b"), "cm");
  for (const value of ["", "0", "-0.5", "1000001", "1e999"]) {
    fill(factor, value);
    collect();
    expect(error.hidden).toBe(false);
    expect(error.textContent).toContain("greater than 0");
    expect(JSON.stringify(node)).toBe(valid);
  }
  fill(factor, "1000000");
  expect(error.hidden).toBe(true);
  expect(node.props?.dyn?.units?.custom?.factor).toBe(1_000_000);
});
