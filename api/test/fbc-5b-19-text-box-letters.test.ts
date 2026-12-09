import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { normalizeAnswers } from "../src/leadgen/answers";
import { buildPayload, type LeadgenPayloadNode } from "../src/leadgen/payload";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { inputLook } from "../src/public/leadgen/dynamic/l1/inputs";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { validateSection, validateValue } from "../src/public/leadgen/runtime/validation";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument, MiniNode } from "./helpers/mini-dom";

const preset = "letters_hyphen_apostrophe";
const patternError = { code: "pattern", message: "The value has an invalid format." };
const boxSize = (box_size: string) => ({ dyn: { input_look: { box_size } } });

function freeText(props: Record<string, unknown> = {}, field = "notes"): LeadgenComponentNode {
  return { type: "FreeTextQuestion", question_id: "q_" + field, question_key: "key_" + field, internal_field: field, required: true, props };
}

function namePart(props: Record<string, unknown> = {}): LeadgenComponentNode {
  return { type: "NameFieldsGroup", question_id: "name", required: true, props };
}

function pageConfig(node: LeadgenComponentNode): LgComponentConfig {
  return toPublicComponent(node) as LgComponentConfig;
}

function screen(parts: LeadgenComponentNode[]) {
  const resolved = makeResolved(["questions", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  for (const [index, row] of resolved.sections.entries()) {
    const next = { type: "ContinueButton", question_id: "continue_" + index };
    Object.assign(row.section, {
      continue_mode: "button", content_json: JSON.stringify({ components: index === 0 ? [...parts, next] : [next] }),
    });
  }
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1]);
  vi.stubGlobal("__LG_DYN__", true);
  assets = await buildDynamicRuntime();
});
afterAll(() => { vi.unstubAllGlobals(); __resetDynamicRegistryForTests(); });

async function visit(parts: LeadgenComponentNode[], prepare?: (document: MiniDocument) => void) {
  const { config, html } = screen(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  function equip(el: MiniNode) {
    Object.defineProperty(el, "attributes", { get: () => Array.from(el.attrs, ([name, value]) => ({ name, value })) });
    return Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      contains: (child: MiniNode) => el === child || el.all().includes(child),
      replaceWith(next: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el), 1, next);
        next.parentNode = parent;
        el.parentNode = null;
      },
      setSelectionRange(start: number, end: number) { Object.assign(el, { selectionStart: start, selectionEnd: end }); },
    });
  }
  document.root.all().forEach(equip);
  document.createElement = tag => equip(new MiniNode(tag));
  prepare?.(document);
  class Input {
    static [Symbol.hasInstance](el: unknown) { return el instanceof MiniNode && el.tagName === "INPUT"; }
  }
  type Engine = { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as Engine | undefined });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, crypto, location: new URL("https://preview.invalid/"), URLSearchParams,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: Input, CSS: { escape: String },
    Event, CustomEvent, console: { warn }, addEventListener: vi.fn(), dispatchEvent: vi.fn(),
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  return { document, engine: window.__LG_ENGINE__!, next: () => document.querySelector("[data-lg-continue]")!.click() };
}

it("accepts the two Free text sizes and projects Several lines alongside other input settings", () => {
  const node = freeText(boxSize("several_lines"));
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(inputLook.validate({ box_size: "one_line" }, node)).toEqual([]);
  expect(inputLook.project({ box_size: "several_lines", text_box: "centre" }, node))
    .toEqual({ box_size: "several_lines", text_box: "centre" });
  expect(packsFor(screen([node]).config)).toEqual({ first: ["l1-inputs"], later: [] });
  for (const value of [null, 2, "large"]) {
    expect(inputLook.validate({ box_size: value }, node)).toMatchObject([{ path: "box_size" }]);
    expect(inputLook.project({ box_size: value }, node)).toBeUndefined();
  }
  expect(inputLook.validate({ box_size: "several_lines" }, namePart())).toMatchObject([{ path: "box_size" }]);
  expect(inputLook.project({ box_size: "several_lines" }, namePart())).toBeUndefined();
});

it("keeps the classic markup, config and engine for one line or no setting", () => {
  const classic = screen([freeText()]);
  expect(screen([freeText(boxSize("one_line"))])).toEqual(classic);
  expect(usesDynamic(classic.config)).toBe(false);
  expect(packsFor(classic.config)).toEqual({ first: [], later: [] });
});

it("preserves the password input used by hidden typing when a stored node also requests several lines", () => {
  const dyn = { ...boxSize("several_lines").dyn, hidden_typing: {}, secret: true };
  const node = freeText({ dyn });
  expect(inputLook.project(dyn.input_look, node)).toBeUndefined();
  expect(inputLook.validate(dyn.input_look, node)).toMatchObject([{ path: "box_size" }]);
});

it("swaps the rendered input in place, keeps its attributes and draft, and records line breaks under the same key", async () => {
  let original!: MiniNode;
  let attrs!: Map<string, string>;
  const node = freeText({ ...boxSize("several_lines"), label: "Your notes", placeholder: "Type here", maxLen: 64 });
  const plain = { ...freeText({}, "other_notes"), required: false };
  const page = await visit([node, plain], doc => {
    original = doc.querySelector('input[data-lg-field="notes"]')!;
    original.setAttribute("aria-label", "Your notes");
    original.setAttribute("aria-describedby", "help");
    original.value = "Draft";
    Object.assign(doc, { activeElement: original });
    Object.assign(original, { selectionStart: 1, selectionEnd: 4 });
    attrs = new Map(original.attrs);
  });
  const box = page.document.querySelector('textarea[data-lg-field="notes"]')!;
  expect(box).toBeTruthy();
  expect(original.parentNode).toBeNull();
  for (const [name, value] of attrs) expect(box.getAttribute(name), name).toBe(value);
  expect(box.getAttribute("maxlength")).toBe("64");
  expect(box.hasAttribute("required")).toBe(true);
  expect(box.hasAttribute("data-lg-input")).toBe(true);
  expect(box.getAttribute("data-question-key")).toBe("key_notes");
  expect(box.value).toBe("Draft");
  expect(box.focused).toBe(true);
  expect(box).toMatchObject({ selectionStart: 1, selectionEnd: 4 });
  expect(page.document.querySelectorAll('[data-lg-field="notes"]')).toEqual([box]);
  expect(page.document.querySelector('input[data-lg-field="other_notes"]')).toBeTruthy();
  box.value = "First";
  box.fire("input");
  // The mini DOM dispatches key events but leaves native text editing to the test.
  expect(box.fire("keydown", { key: "Enter" }).defaultPrevented).toBe(false);
  box.value += "\nSecond";
  box.fire("input");
  expect(page.engine.getAnswers()).toEqual({ notes: "First\nSecond" });
  expect(page.engine.getState().section_index).toBe(0);
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
});

it.each([
  ["Name", namePart], ["Free text", freeText],
] as const)("uses the same widened preset and scalar validation on %s", (_label, makePart) => {
  const component = pageConfig(makePart({ pattern_preset: preset, maxLength: 64 }));
  // contract C05, L5b-33
  expect(component.client_validation?.pattern).toBe("^(?!.*['’-]{2})[A-Za-z '’-]+$");
  for (const value of ["O'Brien-Smith", "Mary-Jane", "O’Neil", "Mary Jane", "Anne-Marie O'Neil", "a".repeat(64)]) {
    expect(validateValue(component, value, false)).toEqual([]);
  }
  for (const value of ["Mary2", "--", "''"]) {
    expect(validateValue(component, value, false)).toEqual([patternError]);
  }
  expect(validateValue(component, "", false)).toEqual([{ code: "required", message: "This field is required." }]);
  expect(validateValue(component, "a".repeat(65), false)).toMatchObject([{ code: "max_length" }]);
});

it("checks both configured Name answer keys and reports the first failure in the group's error slot", () => {
  const name = pageConfig(namePart({ fields: ["given", "family"], pattern_preset: preset, maxLength: 64 }));
  const check = (given: string, family: string, visible = true) => validateSection([name], { given, family },
    [{ question_id: "name", required_now: false, visible }]);
  const slot = { internal_field: "name", question_id: "name" };
  expect(check("Mary-Jane", "O’Neil")).toEqual([]);
  expect(check("O'Brien-Smith", "a".repeat(64))).toEqual([]);
  expect(check("Ada2", "Smith")).toEqual([{ ...patternError, ...slot }]);
  expect(check("Ada", "Smith2")).toEqual([{ ...patternError, ...slot }]);
  expect(check("", "Smith2")).toEqual([{ code: "required", message: "This field is required.", ...slot }]);
  expect(check("Ada", "a".repeat(65))).toMatchObject([{ code: "max_length", ...slot }]);
  expect(check("Ada2", "", false)).toEqual([]);
});

it("selects a working engine when the Name preset is the only new setting", async () => {
  const node = namePart({ pattern_preset: preset });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const page = await visit([node]);
  const first = page.document.querySelector('[data-name-field="first"]')!;
  const last = page.document.querySelector('[data-name-field="last"]')!;
  first.value = "Mary-Jane";
  first.fire("input");
  last.value = "Smith2";
  last.fire("input");
  page.next();
  expect(page.engine.getState().section_index).toBe(0);
  expect(page.document.querySelector('[data-lg-error-for="name"]')?.textContent).toBe(patternError.message);
  last.value = "O'Brien-Smith";
  last.fire("input");
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.engine.getAnswers()).toEqual({ first: "Mary-Jane", last: "O'Brien-Smith" });
});

it("preserves the live Free text preset, authored pattern precedence and Name without the new value", () => {
  const live = pageConfig(freeText({ pattern_preset: "letters" }));
  expect(live.client_validation).toEqual({ required: true, pattern: "^[A-Za-z ]+$" });
  expect(validateValue(live, "Mary Jane", false)).toEqual([]);
  expect(validateValue(live, "O'Brien-Smith", false)).toEqual([patternError]);
  const custom = pageConfig(freeText({ pattern_preset: preset, pattern: "^J$" }));
  expect(custom.client_validation?.pattern).toBe("^J$");
  const plain = pageConfig(namePart());
  expect(plain.client_validation).toEqual({ required: true });
  expect(validateSection([plain], { first: "Jane2", last: "Smith" },
    [{ question_id: "name", required_now: true, visible: true }])).toEqual([]);
  expect(usesDynamic(screen([freeText({ pattern_preset: "letters" }), namePart()]).config)).toBe(false);
});

it("traces Name through server normalization and the Offer field's existing letters constraint", () => {
  const { answers } = normalizeAnswers({ components: [namePart()] }, { first: "Mary-Jane", last: "O'Brien-Smith" });
  expect(answers.last).toBe("O'Brien-Smith");
  const field: LeadgenPayloadNode = { path: "surname", name: "Surname", type: "string", source: "answer", required: false };
  const build = (node: LeadgenPayloadNode) => buildPayload({ version: 1, root: { type: "object", children: [node] } },
    { answers, answer_bindings: { surname: [{ internal_field: "last" }] } });
  expect(build(field)).toEqual({ surname: "O'Brien-Smith" });
  expect(build({ ...field, free_text_pattern: "letters" })).toEqual({});
});
