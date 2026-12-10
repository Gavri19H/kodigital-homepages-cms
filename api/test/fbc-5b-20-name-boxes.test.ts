import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { inputLook } from "../src/public/leadgen/dynamic/l1/inputs";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

function namePart(look?: Record<string, unknown>, fields?: string[], required = true): LeadgenComponentNode {
  return {
    type: "NameFieldsGroup", question_id: "contact", question_key: "visitor_name", required,
    props: { ...(fields && { fields }), ...(look && { dyn: { input_look: look } }) },
  };
}

function screen(part: LeadgenComponentNode) {
  const resolved = makeResolved(["name", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const pages = [[part, { type: "ContinueButton", question_id: "next" }], [{ type: "BackButton", question_id: "back" }]];
  resolved.sections.forEach(({ section }, index) => Object.assign(section, {
    content_json: JSON.stringify({ components: pages[index] }), continue_mode: "button",
  }));
  const design = getFunnelDesign();
  return { html: renderVariantSectionsHtml(resolved.sections, design, null), config: buildPublicConfig(resolved, design) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classic: ReturnType<typeof screen>, classicFirstOnly: ReturnType<typeof screen>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  try {
    classic = screen(namePart());
    classicFirstOnly = screen(namePart(undefined, ["given"]));
  } finally { vi.unstubAllGlobals(); }
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

function typeInto(input: MiniNode, value: string, event = "input") {
  input.value = value;
  input.fire(event);
}

async function visit(part: LeadgenComponentNode, beforeLatePack?: (doc: MiniDocument) => void) {
  const { html, config } = screen(part);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config) + "</script></body></html>");
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    dataset: {}, type: el.getAttribute("type"), ownerDocument: document,
    contains: (child: MiniNode) => child === el || el.all().includes(child),
    insertBefore(child: MiniNode, before: MiniNode) {
      child.parentNode?.removeChild(child);
      el.childNodes.splice(el.childNodes.indexOf(before), 0, child);
      child.parentNode = el;
      return child;
    },
    dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      return !el.fire(event.type).defaultPrevented;
    },
  });
  type Engine = { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as Engine | undefined });
  const warn = vi.fn();
  const context = createContext({
    document, window, crypto, location: new URL("https://preview.invalid/"), URLSearchParams,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Event, CustomEvent, addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  function loadPacks() {
    for (const pack of packsFor(config).first) runInContext(assets.packs[pack]!.js, context);
  }
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, context);
  if (!beforeLatePack) loadPacks();
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  if (beforeLatePack) { beforeLatePack(document); loadPacks(); }
  expect(warn.mock.calls).toEqual([]);
  const group = document.querySelector(".lg-name-group")!;
  return {
    document, group, engine: window.__LG_ENGINE__!,
    full: group.querySelector('input[autocomplete="name"]'),
    first: group.querySelector('[data-name-field="first"]')!, last: group.querySelector('[data-name-field="last"]')!,
    error: group.querySelector('[data-lg-error-for="contact"]')!,
    next: () => document.querySelector("[data-lg-continue]")!.click(),
    back: () => document.querySelector("[data-lg-back]")!.click(),
  };
}

it("validates and projects the two Name settings independently, with the existing input pack", () => {
  for (const look of [{ name_full: true }, { name_layout: "side_by_side" }, { name_layout: "stacked" },
    { name_full: true, name_layout: "stacked", text_box: "centre" }]) {
    const part = namePart(look);
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    const { config } = screen(part);
    expect(config.sections[0]!.components[0]!.dyn).toEqual({ input_look: look });
    // contract L5b-INT4-1 (pack split), L5b-INT4-1: Name looks load l1-text; centring still loads l1-inputs.
    expect(packsFor(config)).toEqual({ first: "text_box" in look ? ["l1-inputs", "l1-text"] : ["l1-text"], later: [] });
  }
  expect(inputLook.validate({ name_full: false }, namePart())).toEqual([]);
  expect(inputLook.project({ name_full: false }, namePart())).toBeUndefined();
  for (const [key, value] of [["name_full", "true"], ["name_full", null], ["name_layout", "Side by side"],
    ["name_layout", 1]] as const) {
    expect(inputLook.validate({ [key]: value }, namePart())).toMatchObject([{ path: key }]);
    expect(inputLook.project({ [key]: value }, namePart())).toBeUndefined();
  }
  const other = { ...namePart(), type: "EmailInputQuestion" };
  for (const look of [{ name_full: true }, { name_layout: "stacked" }]) {
    expect(inputLook.validate(look, other)).toMatchObject([{ path: Object.keys(look)[0] }]);
    expect(inputLook.project(look, other)).toBeUndefined();
  }
});

it("protects Name records that do not have separate first and last answer keys", () => {
  const look = { name_full: true };
  for (const part of [namePart(look, ["given"]), namePart(look, ["same", "same"]), { ...namePart(look), internal_field: "legacy_name" }]) {
    expect(inputLook.validate(look, part)).toMatchObject([{ path: "name_full" }]);
    expect(inputLook.project(look, part)).toBeUndefined();
  }
});

it.each([false, true])("preserves classic markup, answers and validation with absent settings (first only = %s)", async firstOnly => {
  const fields = firstOnly ? ["given"] : undefined;
  const baseline = firstOnly ? classicFirstOnly : classic;
  for (const look of [undefined, {}]) {
    expect(inputLook.validate(look, namePart(undefined, fields))).toEqual([]);
    expect(screen(namePart(look, fields))).toEqual(baseline);
  }
  expect(usesDynamic(baseline.config)).toBe(false);
  expect(packsFor(baseline.config)).toEqual({ first: [], later: [] });
  const page = await visit(namePart(undefined, fields));
  expect(page.full).toBeNull();
  typeInto(page.first, "Mary Jane");
  page.next();
  if (!firstOnly) {
    expect(page.error.textContent).toBe("This field is required.");
    typeInto(page.last, "O’Neil");
    page.next();
  }
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.engine.getAnswers()).toEqual(firstOnly ? { given: "Mary Jane" } : { first: "Mary Jane", last: "O’Neil" });
});

it("shows one labelled name input and records edits and clearing through the two original inputs", async () => {
  const page = await visit(namePart({ name_full: true, name_layout: "side_by_side" }));
  const visible = page.group.querySelectorAll("input").filter(input => !input.closest("[hidden]"));
  expect(visible.map(input => input.getAttribute("autocomplete"))).toEqual(["name"]);
  expect(visible[0]).toBe(page.full);
  expect(page.full!.closest("label")?.textContent).toBe("Full name");
  expect(page.group.querySelectorAll("label").filter(label => !label.hidden).map(label => label.textContent)).toEqual(["Full name"]);
  expect(page.full!.classList.contains("lg-input")).toBe(true);
  expect(page.first.getAttribute("autocomplete")).toBe("given-name");
  expect(page.last.getAttribute("autocomplete")).toBe("family-name");
  expect(page.engine.getAnswers()).toEqual({});
  const edits: string[] = [];
  for (const input of [page.first, page.last]) {
    for (const kind of ["input", "change"]) input.addEventListener(kind, () => edits.push(input.getAttribute("data-name-field")!));
  }
  typeInto(page.full!, "Mary Jane Smith");
  expect(edits).toEqual(["first", "last"]);
  expect(page.engine.getAnswers()).toEqual({ first: "Mary", last: "Jane Smith" });
  typeInto(page.full!, "Mary");
  expect(page.engine.getAnswers()).toEqual({ first: "Mary", last: "" });
  typeInto(page.full!, "Mary Smith");
  expect(page.last.value).toBe("Smith");
  typeInto(page.full!, "");
  expect(page.engine.getAnswers()).toEqual({ first: "", last: "" });
  expect([page.first.value, page.last.value]).toEqual(["", ""]);
});

it.each([true, false])("validates a one-word full name using the group's required flag (%s)", async required => {
  const page = await visit(namePart({ name_full: true }, undefined, required));
  expect(page.full).toBeTruthy();
  typeInto(page.full!, "Cher", "change");
  expect(page.engine.getAnswers()).toEqual({ first: "Cher" });
  page.next();
  expect(page.engine.getState().section_index).toBe(required ? 0 : 1);
  if (required) {
    expect(page.error.textContent).toBe("This field is required.");
    expect(page.error.closest("[hidden]")).toBeNull();
    expect(page.group.children.at(-1)).toBe(page.error);
  }
});

it("refills from the configured answer keys on Back, after extra spaces and a curly apostrophe", async () => {
  const part = namePart({ name_full: true }, ["given", "family"]);
  const page = await visit({ ...part, props: { ...part.props, pattern_preset: "letters_hyphen_apostrophe" } });
  expect(page.full).toBeTruthy();
  typeInto(page.full!, "  Mary   Jane  O’Neil  ");
  expect(page.full!.value).toBe("  Mary   Jane  O’Neil  ");
  const answers = { given: "Mary", family: "Jane O’Neil" };
  expect(page.engine.getAnswers()).toEqual(answers);
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  // Drop the DOM values while away, so only the engine store can refill the box.
  page.full!.value = page.first.value = page.last.value = "";
  page.back();
  expect(page.engine.getState().section_index).toBe(0);
  expect(page.full!.value).toBe("Mary Jane O’Neil");
  expect([page.first.value, page.last.value]).toEqual(["Mary", "Jane O’Neil"]);
  expect(page.engine.getAnswers()).toEqual(answers);
});

it("keeps an existing multi-word given name intact when the pack mounts after an edit", async () => {
  const page = await visit(namePart({ name_full: true }), doc => {
    typeInto(doc.querySelector('[data-name-field="first"]')!, "Mary Jane");
    typeInto(doc.querySelector('[data-name-field="last"]')!, "Smith");
  });
  expect(page.full?.value).toBe("Mary Jane Smith");
  page.full!.fire("change");
  expect(page.engine.getAnswers()).toEqual({ first: "Mary Jane", last: "Smith" });
});

it("includes a prefilled given name in the first full-name edit without writing answers on mount", async () => {
  const page = await visit(namePart({ name_full: true }, undefined, false), doc => {
    doc.querySelector('[data-name-field="first"]')!.value = "Mary";
    doc.querySelector('[data-name-field="last"]')!.value = "Brown";
  });
  expect(page.full?.value).toBe("Mary Brown");
  expect(page.engine.getAnswers()).toEqual({});
  typeInto(page.full!, "Mary");
  expect(page.engine.getAnswers().first).toBe("Mary");
  page.next();
  page.back();
  expect(page.full!.value).toBe("Mary");
  typeInto(page.full!, "Mary Jane Smith");
  expect(page.engine.getAnswers()).toEqual({ first: "Mary", last: "Jane Smith" });
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
});

it.each(["side_by_side", "stacked"])("marks the rendered group for %s and keeps both themed fields and the group error slot", async layout => {
  const page = await visit(namePart({ name_layout: layout }));
  expect(page.group.getAttribute("data-l1-name-layout")).toBe(layout);
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: the Name styles live in the l1-text style element.
  expect(page.document.getElementById("lg-dyn-l1-text")!.hasAttribute("data-l1-name-layout-styles")).toBe(true);
  expect(page.full).toBeNull();
  expect(page.group.querySelectorAll(".lg-field .lg-input")).toEqual([page.first, page.last]);
  expect(page.first.closest("[hidden]")).toBeNull();
  expect(page.last.closest("[hidden]")).toBeNull();
  expect(page.group.children.at(-1)).toBe(page.error);
  typeInto(page.first, "Anna");
  typeInto(page.last, "Bell");
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.engine.getAnswers()).toEqual({ first: "Anna", last: "Bell" });
});

it("keeps both original fields when the input pack only centres the text", async () => {
  const page = await visit(namePart({ text_box: "centre" }));
  expect(page.document.getElementById("lg-dyn-l1-inputs")!.hasAttribute("data-l1-name-layout-styles")).toBe(false);
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: centring alone never loads the Name pack.
  expect(page.document.getElementById("lg-dyn-l1-text")).toBeNull();
  expect(page.group.hasAttribute("data-l1-name-layout")).toBe(false);
  expect(page.group.querySelectorAll("input")).toEqual([page.first, page.last]);
  expect(page.first.closest("[hidden]")).toBeNull();
  expect(page.last.closest("[hidden]")).toBeNull();
});
