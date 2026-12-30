import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const requiredText = "This field is required.";
const questionTypes = [
  "ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid", "ImageCardAnswerGrid",
  "MultiChoiceCardGroup", "DropdownQuestion", "SearchableDropdownQuestion", "NumberInputQuestion",
  "NumberRangeQuestion", "DateQuestion", "EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup",
  "AddressAutocompleteQuestion", "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion", "QuestionGrid",
];
const message = (if_not_answered: string) => ({ messages: { if_not_answered } });
function question(type: LeadgenComponentNode["type"], field: string, dyn?: Record<string, unknown>): LeadgenComponentNode {
  return { type, question_id: "q_" + field, internal_field: field, required: true, props: dyn ? { dyn } : {} };
}

function screen(parts: LeadgenComponentNode[]) {
  const resolved = makeResolved([{ public_id: "lgs_questions", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const next: LeadgenComponentNode = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
  Object.assign(resolved.sections[0]!.section, {
    content_json: JSON.stringify({ components: [...parts, next] }), continue_mode: "button", headline_text: "Questions",
  });
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), markup: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classicMarkup: string;
const legacyParts = [question("TwoButtonYesNo", "choice"), question("DateQuestion", "date")];
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  classicMarkup = screen(legacyParts).markup;
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime(); // The build functions return the current sources' bundles in memory.
});
afterAll(__resetDynamicRegistryForTests);

// Boot the preview engine and its selected pack. Continue runs validateSection,
// the registry's formatText chain and the renderer that paints each field error.
async function visit(parts: LeadgenComponentNode[]) {
  const { config, markup } = screen(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + markup +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
    contains: (child: MiniNode) => child === el || el.all().includes(child),
    dispatchEvent: (event: Event) => {
      expect(event.bubbles).toBe(true);
      el.fire(event.type);
      return true;
    },
    replaceChild(next: MiniNode, old: MiniNode) {
      const index = el.childNodes.indexOf(old);
      el.removeChild(old);
      el.childNodes.splice(index, 0, next);
      next.parentNode = el;
      return old;
    },
  });
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, location: new URL("https://preview.invalid/"), CSS: { escape: String }, crypto,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, Node: { TEXT_NODE: 3 }, URLSearchParams, Event, CustomEvent,
    console: { ...console, warn }, addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(),
    queueMicrotask, // every browser has it; the shown date's Clear button waits for it (l1/client/inputs.ts)
  });
  const packs = packsFor(config).first;
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const name of packs) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.querySelector(".lg-runtime-notice")).toBeNull();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn).not.toHaveBeenCalled();
  return {
    document, packs, answers: () => window.__LG_ENGINE__!.getAnswers(),
    next: () => document.querySelector("[data-lg-continue]")!.click(),
    input: (field: string) => document.querySelector(`input[data-lg-field="${field}"],[data-lg-field="${field}"] input`)!,
    error: (field: string) => document.querySelector(`[data-lg-error-for="${field}"]`)!,
  };
}

it("registers the message on all 17 answer parts and the Question grid, and gates the date setting by type", () => {
  const messages = dynOptionGroups().find(group => group.key === "messages");
  expect(messages?.packs).toEqual(["l1-inputs"]);
  expect(new Set(messages!.forTypes)).toEqual(new Set(questionTypes));
  for (const enabled of [true, false]) {
    const date = question("DateQuestion", "date", { input_look: { clear_button_box: enabled } });
    expect(validateSectionContent({ components: [date] }).errors).toEqual([]);
  }
  for (const [type, value] of [["DateQuestion", "yes"], ["EmailInputQuestion", true]] as const) {
    const node = question(type, "field", { input_look: { clear_button_box: value } });
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.input_look.clear_button_box",
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
});

it("validates and projects plain text up to 120 characters", () => {
  const longest = "🌻".repeat(120);
  const valid = question("EmailInputQuestion", "email", message(longest));
  expect(validateSectionContent({ components: [valid] }).errors).toEqual([]);
  expect(projectSectionComponents([valid])[0]!.dyn).toEqual(message(longest));
  for (const invalid of [longest + "a", 42, { text: "Email" }]) {
    const node = question("EmailInputQuestion", "email", { messages: { if_not_answered: invalid } });
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.messages.if_not_answered",
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
  for (const text of ["", "   "]) {
    const cleared = question("EmailInputQuestion", "email", message(text));
    expect(projectSectionComponents([cleared])[0]!.dyn).toBeUndefined();
  }
});

it("keeps a screen without either setting on the classic runtime with its original markup and message", async () => {
  const { markup, config } = screen(legacyParts);
  expect(markup).toBe(classicMarkup);
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const off = screen([question("TwoButtonYesNo", "choice", { messages: {} }),
    question("DateQuestion", "date", { input_look: { clear_button_box: false } })]);
  expect(off.markup).toBe(classicMarkup);
  expect(usesDynamic(off.config)).toBe(false);
  const page = await visit(legacyParts);
  page.next();
  expect(page.error("choice").textContent).toBe(requiredText);
  expect(page.document.querySelector('button[aria-label="Clear"]')).toBeNull();
});

it("paints the unanswered part's text, then the grid fallback, and preserves the wrong-answer message", async () => {
  const literal = "Choose <b>yes & no</b>.";
  const email = question("EmailInputQuestion", "email", message("What is your email?"));
  email.props!.error_text = "Enter a valid work email.";
  const grid: LeadgenComponentNode = {
    type: "QuestionGrid", question_id: "q_grid", props: { dyn: message("Complete this group.") },
    children: [question("FreeTextQuestion", "first"), question("FreeTextQuestion", "last", message("Enter your last name."))],
  };
  const page = await visit([question("TwoButtonYesNo", "choice", message(literal)), email, grid,
    question("DateQuestion", "date", { input_look: { clear_button_box: true } })]);
  page.next();
  expect(page.error("choice").hidden).toBe(false);
  expect(page.error("choice").textContent).toBe(literal);
  expect(page.error("choice").innerHTML).toBe("Choose &lt;b&gt;yes &amp; no&lt;/b&gt;.");
  expect(page.error("email").textContent).toBe("What is your email?");
  expect(page.error("first").textContent).toBe("Complete this group.");
  expect(page.error("last").textContent).toBe("Enter your last name.");
  expect(page.error("date").textContent).toBe(requiredText);
  page.input("email").value = "not an email";
  page.input("email").fire("input");
  page.next();
  expect(page.error("email").textContent).toBe("Enter a valid work email.");
});

it("uses the address message on each unanswered box and keeps the ZIP format error", async () => {
  const address = question("AddressAutocompleteQuestion", "address", message("Complete this address box."));
  address.props!.fields = [{ field: "city", required: true }, { field: "zip", required: true, validation: "zip5" }];
  const page = await visit([address]);
  page.next();
  for (const field of ["address_city", "address_zip"]) {
    expect(page.error(field).hidden).toBe(false);
    expect(page.error(field).textContent).toBe("Complete this address box.");
  }
  page.input("address_zip").value = "12";
  page.input("address_zip").fire("change");
  page.next();
  expect(page.error("address_zip").textContent).toBe("Enter a valid 5-digit ZIP code.");
});

it("preserves an authored wrong-answer message equal to the stock required text", async () => {
  const email = question("EmailInputQuestion", "email");
  email.props!.error_text = requiredText;
  const grid: LeadgenComponentNode = {
    type: "QuestionGrid", question_id: "grid", props: { dyn: message("Supply an email address.") }, children: [email],
  };
  const address = question("AddressAutocompleteQuestion", "address", message("Fill in this address box."));
  address.props!.fields = [{ field: "city", required: true },
    { field: "zip", required: true, validation: { regex: "^[0-9]{5}$", message: requiredText } }];
  const page = await visit([grid, address]);
  page.next();
  expect(page.error("email").textContent).toBe("Supply an email address.");
  page.input("email").value = "invalid";
  page.input("email").fire("input");
  page.input("address_zip").value = "12";
  page.input("address_zip").fire("input");
  page.next();
  expect(page.error("email").textContent).toBe(requiredText);
  expect(page.error("address_zip").textContent).toBe(requiredText);
  expect(page.error("address_city").textContent).toBe("Fill in this address box.");
});

it("keeps a wrong-answer message that the variables pack formats to the stock required text", async () => {
  const email = question("EmailInputQuestion", "email", {
    vars: { spans: { s1: { var: "answer:other", fallback: requiredText } } }, ...message("Supply an email address."),
  });
  email.props!.error_text = "{{v:s1}}";
  const other = { ...question("FreeTextQuestion", "other"), question_key: "other", required: false };
  const page = await visit([email, other]);
  expect(page.packs).toEqual(["l1", "l1-inputs"]);
  page.input("email").value = "invalid";
  page.input("email").fire("input");
  page.next();
  expect(page.error("email").textContent).toBe(requiredText);
});

it("shows the name group's message and the grid's message on an unanswered two-handle slider", async () => {
  const name: LeadgenComponentNode = { type: "NameFieldsGroup", question_id: "name", required: true, props: { dyn: message("Enter both names.") } };
  const range = question("NumberRangeQuestion", "budget");
  range.props!.slider_type = "from_to";
  const grid: LeadgenComponentNode = { type: "QuestionGrid", question_id: "grid", props: { dyn: message("Choose your budget.") }, children: [range] };
  const page = await visit([grid, name]);
  page.next();
  expect(page.error("name").textContent).toBe("Enter both names.");
  const rangeError = page.document.querySelector('[data-lg-question="q_budget"] [data-lg-error-for]')!;
  expect(rangeError.hidden).toBe(false);
  expect(rangeError.textContent).toBe("Choose your budget.");
});

it.each([false, true])("clears the native date and records the empty answer (bare input %s)", async bare => {
  const date = question("DateQuestion", "date", { input_look: { clear_button_box: true } });
  const parts = [date, question("DateQuestion", "other", { input_look: { clear_button_box: false } })];
  if (bare) parts.push({ type: "ValidationError", question_id: "q_error", internal_field: "date" });
  else Object.assign(date.props!, { label: "Start date", helper: "Choose a day." });
  const page = await visit(parts);
  expect(page.packs).toContain("l1-inputs");
  const input = page.input("date");
  const buttons = page.document.querySelectorAll('button[aria-label="Clear"]');
  expect(buttons).toHaveLength(1);
  const button = buttons[0]!;
  expect(button.textContent).toBe("×");
  expect(button.getAttribute("type")).toBe("button");
  expect(button.getAttribute("tabindex")).not.toBe("-1");
  expect(button.parentNode!.all()).toContain(input);
  expect(button.hidden).toBe(true);
  const events: string[] = [];
  for (const name of ["input", "change"]) page.document.addEventListener(name, event => {
    if (event.target === input) events.push(event.type);
  });
  button.click();
  expect(events).toEqual([]);
  expect(page.answers()).not.toHaveProperty("date");
  input.value = "2027-02-18";
  input.fire(bare ? "input" : "change");
  expect(page.answers().date).toBe("2027-02-18");
  expect(button.hidden).toBe(false);
  events.length = 0;
  button.click();
  expect(events).toEqual(["input", "change"]);
  expect(input.value).toBe("");
  expect(page.answers().date).toBe("");
  expect(button.hidden).toBe(true);
  page.next();
  expect(page.error("date").textContent).toBe(requiredText);
});
