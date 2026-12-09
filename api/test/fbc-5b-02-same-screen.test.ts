import { webcrypto } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const yes = { when: "targetDateChoice", op: "eq", value: "yes" } as const;
const dateRef = "answer:q_q_target";
const dateSet = { when: dateRef, op: "neq", value: "" } as const;
const choice: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_choice", question_key: "decision", internal_field: "targetDateChoice",
  answer_type: "enum", props: { label: "Do you have a target date?" },
  choices: [{ value: "yes", label: "Yes", analytics_id: "yes" }, { value: "no", label: "No", analytics_id: "no" }],
};
const date: LeadgenComponentNode = {
  type: "DateQuestion", question_id: "q_target", internal_field: "targetDate", props: { label: "Target date" },
  conditional: yes,
};
const proceed: LeadgenComponentNode = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const sectionSpans = { s1: { var: dateRef }, s2: { var: "ready:questions_answered" } };

function textPart(id: string, text: string, ref: string): LeadgenComponentNode {
  return { type: "TextBlock", question_id: id, props: { role: "body", text, dyn: { vars: { spans: { s1: { var: ref } } } } } };
}

type Screen = {
  components: LeadgenComponentNode[];
  continue_visible_when?: unknown;
  headline?: string;
  subheadline?: string;
  spans?: typeof sectionSpans;
};

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime(); // compile the sources in memory, including the engine
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

async function visit(screens: Screen[], options: { calculations?: boolean; hooksOnly?: boolean } = {}) {
  const resolved = makeResolved(screens.map((_, i) => ({ public_id: "lgs_screen_" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  screens.forEach(({ components, continue_visible_when, headline, subheadline, spans }, i) => {
    Object.assign(resolved.sections[i]!.section, {
      content_json: JSON.stringify({ components, continue_visible_when }), continue_mode: "button",
      headline_text: headline || "", subheadline_text: subheadline || null,
      dyn_json: spans && JSON.stringify({ vars_section: { spans } }),
    });
  });
  if (options.calculations) resolved.dyn = { quote: { variables: { calcs: [{ id: "c1", tree: { var: dateRef } }] } } };
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const markup = renderVariantSectionsHtml(resolved.sections, design, null);
  const document = miniDocument(`<html lang="en"><head></head><body>
    <main id="lg-funnel-root" data-lg-preview="1">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  const head = document.head!;
  Object.assign(head, { append: (node: MiniNode) => head.appendChild(node) });
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    Object.defineProperty(node, "id", {
      get: () => node.getAttribute("id") || "",
      set: (value: string) => node.setAttribute("id", value),
    });
    return node;
  };
  for (const el of document.root.all()) {
    Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      contains: (child: MiniNode) => el === child || el.all().includes(child),
      replaceChild(next: MiniNode, old: MiniNode) {
        const index = el.childNodes.indexOf(old);
        el.removeChild(old);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
      },
    });
  }
  const location = new URL("https://example.test/lg/target");
  const window = Object.assign(new EventTarget(), {
    location, crypto: webcrypto, history: { replaceState() {}, pushState() {} },
  });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, location, crypto: webcrypto, navigator: { userAgent: "test", language: "en" },
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    URL, URLSearchParams, TextEncoder, Event, CustomEvent, console: { ...console, warn }, queueMicrotask,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, setTimeout: vi.fn(), clearTimeout: vi.fn(), requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
  });
  const packs = packsFor(config);
  const names = [...packs.first, ...packs.later];
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const name of names) runInContext(assets.packs[name]!.js, sandbox);
  const runtime = (window as typeof window & { __LG_DYN__?: { c(name: string, ...args: unknown[]): void } }).__LG_DYN__;
  const answers: Record<string, unknown> = {};
  if (options.hooksOnly) {
    runtime!.c("boot", { config, answers: () => answers, current: () => 0,
      sectionEl: (i: number) => document.querySelector(`[data-lg-index="${i}"]`) });
  } else {
    document.root.fire("DOMContentLoaded");
  }
  await tick();
  if (!options.hooksOnly) expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls.filter(([lane]) => /^l1(?:-|$)/.test(String(lane)))).toEqual([]);
  const part = (id: string) => document.querySelector(`[data-question-id="${id}"]`)!;
  return {
    names, document, part,
    answerHook(key: string, field: string, value: string) {
      answers[field] = value;
      runtime!.c("answer", key, value);
    },
    choose: (value: string) => part("q_choice").querySelector(`[data-lg-choice="${value}"]`)!.click(),
    fill(id: string, value: string) {
      const input = document.querySelector(`input[data-question-id="${id}"]`)!;
      input.value = value;
      input.fire("input");
    },
  };
}

it.each([false, true])("rechecks show-if and Continue through the answer hook (calculations %s)", async calculations => {
  const note = textPart("note", "Target: {{v:s1}}", calculations ? "calc:c1" : dateRef);
  const page = await visit([{
    components: [choice, date,
      { type: "Stack", question_id: "feedback", conditional: yes, children: [{ ...note, conditional: dateSet }] },
      { ...proceed, conditional: yes }],
    continue_visible_when: dateSet,
  }, {
    components: [
      { type: "FreeTextQuestion", question_id: "q_goal", internal_field: "goal", props: { label: "Weight goal" } },
      { ...textPart("projection", "Goal: {{v:s1}}", "answer:q_q_goal"), conditional: { when: "answer:q_q_goal", op: "neq", value: "" } },
    ],
  }], { calculations });
  expect(page.names.includes("l1-calc")).toBe(calculations);
  const visible = () => ["q_target", "note", "next"].map(id => !page.part(id).hidden);
  expect(visible()).toEqual([false, false, false]);
  page.choose("yes");
  expect(visible()).toEqual([true, false, false]);
  page.fill("q_target", "2027-03-01");
  expect(visible()).toEqual([true, true, true]);
  expect(page.part("note").textContent).toBe("Target: 2027-03-01");
  page.fill("q_target", "");
  expect(visible()).toEqual([true, false, false]);
  expect(page.part("note").textContent).toBe("Target: ");
  page.fill("q_target", "2027-04-02");
  page.choose("no");
  expect(visible()).toEqual([false, false, false]); // the date is still stored when Yes is reversed
  page.choose("yes");
  expect(visible()).toEqual([true, true, true]);
  page.part("next").click();
  expect(page.document.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
  expect(page.part("projection").hidden).toBe(true);
  page.fill("q_goal", "65");
  expect(page.part("projection").hidden).toBe(false);
  expect(page.part("projection").textContent).toBe("Goal: 65");
  page.fill("q_goal", "");
  expect(page.part("projection").hidden).toBe(true);
});

it("rechecks raw and picked answer rules from the pack hook alone", async () => {
  const page = await visit([{
    components: [
      choice, date, { ...textPart("note", "Date {{v:s1}}", dateRef), conditional: dateSet },
      { ...proceed, conditional: { when: "answer:decision", op: "eq", value: "yes" } },
    ],
  }], { hooksOnly: true });
  page.answerHook("decision", "targetDateChoice", "no");
  expect(page.part("q_target").hidden).toBe(true);
  expect(page.part("note").hidden).toBe(true);
  expect(page.part("next").hidden).toBe(true);
  page.answerHook("decision", "targetDateChoice", "yes");
  expect(page.part("q_target").hidden).toBe(false);
  expect(page.part("next").hidden).toBe(false);
  page.answerHook("targetDate", "targetDate", "2027-04-02");
  expect(page.part("note").hidden).toBe(false);
  expect(page.part("note").textContent).toBe("Date 2027-04-02");
});

it("keeps each Continue's own show-if inside the section's Continue gate", async () => {
  const page = await visit([{
    components: [choice, date, { ...proceed, conditional: yes }, {
      type: "ContinueButton", question_id: "other", conditional: { ...yes, value: "no" },
      props: { label: "Use another date", dyn: { vars: { spans: sectionSpans } } },
    }], continue_visible_when: dateSet,
  }]);
  page.choose("yes");
  expect(page.part("next").hidden).toBe(true);
  expect(page.part("other").hidden).toBe(true);
  page.fill("q_target", "2027-04-02");
  expect(page.part("next").hidden).toBe(false);
  expect(page.part("other").hidden).toBe(true);
  page.choose("no");
  expect(page.part("next").hidden).toBe(true);
  expect(page.part("other").hidden).toBe(false);
});

it("fills bound headline and subheadline spans without repainting an unrelated part", async () => {
  const page = await visit([{
    headline: "Answered: {{v:s2}}", subheadline: "Your target: {{v:s1}}", spans: sectionSpans,
    components: [
      { type: "Stack", question_id: "layout", children: [
        { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
        { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" },
        { ...textPart("own", "Choice: {{v:s1}}", "answer:decision"), type: "Subheadline" },
      ] }, choice, date, proceed,
    ],
  }]);
  expect(page.part("subtitle").textContent).toBe("Your target: ");
  expect(page.part("title").textContent).toBe("Answered: 0");
  page.choose("yes");
  expect(page.part("own").textContent).toBe("Choice: Yes");
  const ownSpan = page.part("own").querySelector("[data-lg-var]")!;
  const ownText = ownSpan.firstChild;
  page.fill("q_target", "2027-03-01");
  expect(page.part("subtitle").textContent).toBe("Your target: 2027-03-01");
  expect(page.part("title").textContent).toBe("Answered: 2");
  expect(page.part("own").querySelector("[data-lg-var]")).toBe(ownSpan);
  expect(ownSpan.firstChild).toBe(ownText);
  page.fill("q_target", "");
  expect(page.part("subtitle").textContent).toBe("Your target: ");
  expect(page.part("title").textContent).toBe("Answered: 1");
});

it("keeps the classic funnel on its native answer and Continue rules", async () => {
  const page = await visit([{
    components: [choice, date, proceed, { type: "Subheadline", question_id: "legacy", bind: "section_subheadline" }],
    subheadline: "Literal {{v:s1}}", continue_visible_when: yes,
  }]);
  expect(page.names).toEqual([]);
  expect(page.part("next").hidden).toBe(true);
  page.choose("yes");
  expect(page.part("next").hidden).toBe(false);
  expect(page.part("legacy").textContent).toBe("Literal {{v:s1}}");
});

it("keeps classic visibility when another feature loads l1 without saved variable settings", async () => {
  const button = { ...proceed, conditional: yes };
  const classic = await visit([{ components: [choice, button] }]);
  const messageChoice = { ...choice, props: { ...choice.props, dyn: {
    after_answer: { then: "message_stay", messages: { yes: { text: "Date chosen" } } },
  } } };
  const other = await visit([{ components: [messageChoice, button] }]);
  expect(other.names).toEqual(expect.arrayContaining(["l1", "l2"]));
  expect(other.part("next").hidden).toBe(classic.part("next").hidden);
  classic.choose("no");
  other.choose("no");
  expect(other.part("next").hidden).toBe(classic.part("next").hidden);
});
