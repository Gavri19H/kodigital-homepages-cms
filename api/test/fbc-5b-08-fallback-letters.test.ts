import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { FORMAT_DEFS, formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

type Spans = Record<string, { var: string; format?: string; fallback?: string }>;
const ref = "answer:goal";
const question: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "goal", question_key: "goal", internal_field: "goal" };
const template = "Your plan for {{v:s1}}";
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;

beforeAll(async () => {
  registerDynamicLanes([l1, l2]);
  assets = await buildDynamicRuntime(); // exercise the current pack sources in memory
});
afterAll(__resetDynamicRegistryForTests);

function varsGroup() {
  return dynOptionGroups().find(group => group.key === "vars")!;
}

it("projects only authored span settings and trims fallback text at the 60-character boundary", () => {
  const fallback = "a".repeat(60);
  const spans = { s1: { var: ref, format: "text_caps", fallback }, s2: { var: ref }, s3: { var: ref, format: "as_is" } };
  const group = { spans: { ...spans, s1: { ...spans.s1, fallback: "  " + fallback + "  ", extra: 1 } } };
  expect(varsGroup().validate(group, {})).toEqual([]);
  expect(JSON.stringify(varsGroup().project(group, {}))).toBe(JSON.stringify({ spans }));
});

it.each(["a".repeat(61), "before {{v:s1}}", "   ", null, 0])("refuses an invalid fallback %j at its chip", fallback => {
  const group = { spans: { s1: { var: ref, fallback } } };
  expect(varsGroup().validate(group, {})).toContainEqual(expect.objectContaining({ path: "spans.s1.fallback" }));
  expect(varsGroup().project(group, {})).toBeUndefined();
});

it.each([
  ["text_lower", "lower case", "ışık planı"],
  ["text_capitalised", "Capitalised", "Işık Planı"],
  ["text_caps", "CAPITALS", "IŞIK PLANI"],
])("offers %s for text and choices and cases their displayed words using the locale", (format, label, expected) => {
  const ctx = { locale: "tr", choices: [{ value: "option_7", label: "Işık planı" }] };
  expect(FORMAT_DEFS.find(def => def.id === format)).toEqual({ id: format, label, for: ["text", "choice"] });
  expect(formatValue("Işık planı", format, ctx)).toBe(expected);
  expect(formatValue("option_7", format, ctx)).toBe(expected);
  expect(varsGroup().validate({ spans: { s1: { var: ref, format } } }, {})).toEqual([]);
  expect(varsGroup().validate({ spans: { s1: { var: ref, format: format + ":words" } } }, {}))
    .toContainEqual(expect.objectContaining({ path: "spans.s1.format" }));
});

function visit(spans: Spans, text = template, source = question, locale = "en") {
  const parts: LeadgenComponentNode[] = [source, { type: "Subheadline", question_id: "plan", props: { text, dyn: { vars: { spans } } } }];
  const components = projectSectionComponents(parts);
  const html = renderSectionComponents(parts, getFunnelDesign());
  const document = miniDocument(`<html><body><section>${html}</section></body></html>`);
  document.readyState = "loading";
  Object.assign(document.documentElement, { lang: locale });
  for (const el of document.querySelectorAll("[data-question-id]")) Object.assign(el, { dataset: {} });
  const section = document.querySelector("section")!;
  const subtitle = section.querySelector(".lg-subheadline")!;
  const warn = vi.fn();
  const runtime = runInNewContext(assets.engine.js + "\n" + assets.packs.l1!.js + "\nwindow.__LG_DYN__", {
    window: new EventTarget(), document, CustomEvent, Node: { TEXT_NODE: 3 }, Element: MiniNode,
    HTMLElement: MiniNode, CSS: { escape: String }, navigator: { language: "en" }, console: { warn },
  });
  const answers: Record<string, unknown> = {};
  runtime.c("boot", { config: { sections: [{ components }] }, answers: () => answers, current: () => 0, sectionEl: () => section });
  return {
    subtitle,
    answer(value: unknown) {
      answers.goal = value;
      runtime.c("answer", "goal", value);
    },
    shows(expected: string) {
      expect(warn.mock.calls).toEqual([]);
      expect(subtitle.textContent).toBe(expected);
      expect(runtime.c("formatText", text, components[1])).toBe(expected);
      expect(section.textContent).not.toContain("{{");
    },
  };
}

it("shows the subheadline fallback before an answer and after clearing it", () => {
  const page = visit({ s1: { var: ref, fallback: "your goal" } });
  page.shows("Your plan for your goal");
  page.answer("long walks");
  page.shows("Your plan for long walks");
  for (const value of ["0", 0, false]) {
    page.answer(value);
    page.shows("Your plan for " + value);
  }
  page.answer("");
  page.shows("Your plan for your goal");
});

it("clears two chips with the same reference and format back to their own fallback", () => {
  const page = visit({
    s1: { var: ref, format: "text_caps", fallback: "ilk hedef" },
    s2: { var: ref, format: "text_caps", fallback: "ikinci hedef" },
  }, "{{v:s1}} / {{v:s2}}", question, "tr");
  page.answer("iyi");
  page.shows("İYİ / İYİ");
  const chips = page.subtitle.querySelectorAll("[data-lg-var]");
  page.answer("");
  page.shows("İLK HEDEF / İKİNCİ HEDEF");
  expect(page.subtitle.querySelectorAll("[data-lg-var]")[0]).toBe(chips[0]);
  expect(page.subtitle.querySelectorAll("[data-lg-var]")[1]).toBe(chips[1]);
});

it("capitalises multi-select labels in order and restores the fallback for an empty selection", () => {
  const page = visit({ s1: { var: ref, format: "text_capitalised", fallback: "étape suivante" } }, template, {
    ...question, type: "MultiChoiceCardGroup", choices: [
      { value: "walk", label: "marcher dehors", analytics_id: "walk" },
      { value: "rest", label: "écouter l'oiseau", analytics_id: "rest" },
    ],
  });
  page.answer(["rest", "walk"]);
  page.shows("Your plan for Écouter L'oiseau, Marcher Dehors");
  page.answer([]);
  page.shows("Your plan for Étape Suivante");
});

it("uses the operator's Yes/No label before applying Letters to a false answer", () => {
  const page = visit({ s1: { var: ref, format: "text_lower", fallback: "Your Goal" } }, template, {
    ...question, type: "TwoButtonYesNo", props: { yesLabel: "JOIN", noLabel: "Maybe Later" },
  });
  page.answer(false);
  page.shows("Your plan for maybe later");
});

// contract part-exit-offer fallback, L5b-18 (re-pinned by L5b-INT2-1)
it("shows only the uppercase fallback for a secret answer", () => {
  const page = visit({ s1: { var: ref, format: "text_caps", fallback: "your goal" } }, template, {
    ...question, props: { dyn: { secret: true, hidden_typing: {} } },
  });
  page.shows("Your plan for YOUR GOAL");
  page.answer("private answer");
  page.shows("Your plan for YOUR GOAL");
  page.answer("");
  page.shows("Your plan for YOUR GOAL");
});

it("keeps a secret answer blank when the span has no fallback", () => {
  const page = visit({ s1: { var: ref, format: "text_caps" } }, template, {
    ...question, props: { dyn: { secret: true, hidden_typing: {} } },
  });
  page.shows("Your plan for ");
  page.answer("private answer");
  page.shows("Your plan for ");
  page.answer("");
  page.shows("Your plan for ");
});

it("renders fallback text literally even on a chip with a numeric format", () => {
  const page = visit({ s1: { var: ref, format: "whole", fallback: "<goal> & plan" } });
  page.shows("Your plan for <goal> & plan");
  expect(page.subtitle.innerHTML).toContain("&lt;goal&gt; &amp; plan");
  page.answer(0);
  page.shows("Your plan for 0");
});

it("preserves the rendered bytes for a span without either new setting", () => {
  const page = visit({ s1: { var: ref } });
  expect(page.subtitle.innerHTML).toBe('Your plan for <span data-lg-var="answer:goal"></span>');
  page.answer("Walk & rest");
  expect(page.subtitle.innerHTML).toBe('Your plan for <span data-lg-var="answer:goal">Walk &amp; rest</span>');
});

it("keeps each untouched fallback through Studio collection and a format change", () => {
  const group = dynInspectorGroups().find(entry => entry.key === "vars")!;
  const text = "{{v:s1}} / {{v:s2}}";
  const spans = {
    s1: { var: ref, format: "as_is", fallback: "your goal" },
    s2: { var: ref, fallback: "your plan", format: "text_lower" },
  };
  const node = { type: "Subheadline", props: { text, dyn: { vars: { spans } } } };
  const document = miniDocument(`<body><aside id="lg-studio-inspector"><textarea id="text" data-inspector-field="text"></textarea>
    <div data-dyn-group="vars">${group.html()}</div></aside></body>`);
  document.readyState = "loading";
  const field = document.querySelector("textarea")!;
  function insertAfter(this: MiniNode, _where: string, next: MiniNode) {
    next.parentNode = this.parentNode;
    this.parentNode!.childNodes.splice(this.parentNode!.childNodes.indexOf(this) + 1, 0, next);
  }
  Object.assign(field, { getClientRects: () => [field.getBoundingClientRect()], insertAdjacentElement: insertAfter });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement: insertAfter });
  type Binding = { populate(n: typeof node, root: MiniNode): void; collect(n: typeof node, root: MiniNode): void };
  const register = vi.fn<(key: string, binding: Binding) => void>();
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } }, MutationObserver: class { observe() {} } });
  const binding = register.mock.calls[0]![1];
  const root = document.querySelector('[data-dyn-group="vars"]')!;
  field.value = text;
  binding.populate(node, root);
  const saved = JSON.stringify(node);
  binding.collect(node, root);
  expect(JSON.stringify(node)).toBe(saved);
  const secondRow = root.querySelector('[data-l1-span="s2"]')!;
  secondRow.querySelector("select")!.value = "text_caps";
  binding.collect(node, root);
  expect(node.props.dyn.vars.spans).toEqual({ ...spans, s2: { ...spans.s2, format: "text_caps" } });

  // A newly inserted timer acquires its usual clock format during this same collect.
  node.props.text += " {{v:s3}}";
  field.value = node.props.text;
  const timer = { var: "timer:t1", fallback: "starting soon" };
  field.setAttribute("data-dyn-spans", JSON.stringify({ ...node.props.dyn.vars.spans, s3: timer }));
  binding.collect(node, root);
  expect(node.props.dyn.vars.spans).toMatchObject({ s3: { ...timer, format: "mmss" } });
});
