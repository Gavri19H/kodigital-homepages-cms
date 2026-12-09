import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import type { VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const loadCodes = () => vi.importActual<typeof import("../src/public/leadgen/dynamic/l1/codes")>(
  "../src/public/leadgen/dynamic/l1/codes",
);

it.each([
  { raw: "{{ minv:s1}}", findings: [{ token: "{{ minv:s1}}", index: 0 }] },
  { raw: "{{v:s1}", findings: [{ token: "{{v:s1}", index: 0 }] },
  { raw: "{{v:zz}}", findings: [{ token: "{{v:zz}}", index: 0 }] },
  { raw: "{{v:s1}}", findings: [] },
  { raw: "{{v:s1} / {{v:zz}} + {{v:s1}}", findings: [{ token: "{{v:s1}", index: 0 }, { token: "{{v:zz}}", index: 10 }] },
  { raw: "end {{", findings: [{ token: "{{", index: 4 }] },
  { raw: "{{oops {{v:zz}}", findings: [{ token: "{{oops {{v:zz}}", index: 0 }, { token: "{{v:zz}}", index: 7 }] },
])("reports every unknown or broken code at its original offset in '$raw'", async ({ raw, findings }) => {
  const { findUnknownCodes } = await loadCodes();
  expect(findUnknownCodes(raw, key => key === "s1")).toEqual(findings);
});

type Spans = Record<string, VarSpan>;
const spans: Spans = { s1: { var: "ready:screen_number" } };
function textPart(question_id: string, text: string, vars?: Spans, role = "body"): LeadgenComponentNode {
  return { type: "TextBlock", question_id, props: { role, text, ...(vars && { dyn: { vars: { spans: vars } } }) } };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  assets = await buildDynamicRuntime(); // uses current pack sources, with all outputs in memory
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

function render(components: LeadgenComponentNode[], sectionText?: { text: string; spans: Spans }) {
  const resolved = makeResolved([{ public_id: "lgs_offer", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const row = resolved.sections[0]!.section;
  Object.assign(row, {
    content_json: JSON.stringify({ components }), continue_mode: "button",
    headline_text: "", subheadline_text: sectionText?.text ?? null,
    dyn_json: sectionText && JSON.stringify({ vars_section: { spans: sectionText.spans } }),
  });
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const document = miniDocument(`<html lang="en"><head></head><body>${renderVariantSectionsHtml(resolved.sections, design, null)}</body></html>`);
  const section = document.querySelector('[data-lg-index="0"]')!;
  const part = (id: string) => section.querySelector(`[data-question-id="${id}"]`)!;
  document.readyState = "loading";
  // The after-answer dependency adds a style element to the head at registration.
  const head = document.head!;
  Object.assign(head, { append: (child: MiniNode) => head.appendChild(child) });
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = createElement(tag);
    Object.defineProperty(node, "id", { get: () => node.getAttribute("id") || "", set: (id: string) => node.setAttribute("id", id) });
    return node;
  };
  for (const el of document.root.all()) {
    Object.assign(el, {
      dataset: {},
      replaceChild(next: MiniNode, previous: MiniNode) {
        const index = el.childNodes.indexOf(previous);
        el.removeChild(previous);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
        return previous;
      },
    });
  }
  const window = new EventTarget() as EventTarget & { [GLOBAL_TEXT]: { fill(raw: string, spans: Spans): string } };
  const warn = vi.fn();
  onTestFinished(() => { expect(warn).not.toHaveBeenCalled(); });
  const sandbox = createContext({
    document, window, CustomEvent, navigator: { language: "en" }, queueMicrotask,
    CSS: { escape: String }, Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, console: { warn },
  });
  const dynamic = usesDynamic(config);
  const { first, later } = packsFor(config);
  const names = [...first, ...later];
  const runtime = runInContext((dynamic ? assets.engine.js : LEADGEN_RUNTIME_JS) + "\nwindow.__LG_DYN__", sandbox);
  for (const name of names) runInContext(assets.packs[name]!.js, sandbox);
  const answers: Record<string, unknown> = {};
  return {
    part, section, config, row, window, runtime, names, dynamic, answers,
    boot: () => runtime?.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => section }),
  };
}

it.each([true, false])("removes invalid codes from the rendered part (own spans %s)", hasSpans => {
  const raw = "offer {{ minv:s1}} / {{v:s1} / {{v:zz}} / {{v:s1}} end";
  const page = render([textPart("control", "{{v:s1}}", spans), textPart("offer", raw, hasSpans ? spans : undefined)]);
  expect(page.part("offer").textContent).toBe(raw);
  page.boot();
  const expected = "offer  /  /  / " + (hasSpans ? "1" : "") + " end";
  expect(page.part("offer").textContent).toBe(expected);
  expect(page.section.textContent).not.toMatch(/\{\{|\}\}/);
  const component = page.config.sections[0]!.components.find(part => part.question_id === "offer");
  expect(page.runtime.c("formatText", raw, component)).toBe(expected);
  expect(page.window[GLOBAL_TEXT].fill(raw, hasSpans ? spans : {})).toBe(expected);
  expect(page.window[GLOBAL_TEXT].fill("{{oops {{v:s1}} / {{v:s1}}", spans)).toBe(" / 1");
});

it("preserves formatted span markup and leaves section-bound and part-owned keys independent", () => {
  const page = render([
    { type: "Subheadline", question_id: "bound", bind: "section_subheadline" },
    { type: "FreeTextQuestion", question_id: "captioned", internal_field: "name", props: { label: "Language {{v:s1}}" } },
    textPart("own", "A & B < {{v:s1}} / {{v:s1}}", spans),
    textPart("empty", "No part span {{v:s1}}"),
  ], { text: "Language {{v:s1}}", spans: { s1: { var: "ready:language" } } });
  page.boot();
  expect(page.part("bound").innerHTML).toBe('Language <span data-lg-var="ready:language">en</span>');
  expect(page.section.querySelector(".lg-label")!.textContent).toBe("Language en");
  expect(page.part("own").innerHTML).toBe('A &amp; B &lt; <span data-lg-var="ready:screen_number">1</span> / <span data-lg-var="ready:screen_number">1</span>');
  expect(page.part("empty").textContent).toBe("No part span ");
});

it("removes a code split by a TextBlock highlight while keeping the surrounding markup", () => {
  const page = render([{
    type: "TextBlock", question_id: "highlighted", props: {
      role: "body", text: "Offer {{ minv:s1}} for {members} on screen {{v:s1}}.",
      dyn: { highlight: { words: ["Offer", "minv"] }, vars: { spans } },
    },
  }]);
  const part = page.part("highlighted");
  const offer = part.querySelector("strong")!;
  expect(part.querySelectorAll("strong").map(el => el.textContent)).toEqual(["Offer", "minv"]);
  page.boot();
  expect(part.textContent).toBe("Offer  for {members} on screen 1.");
  expect(part.querySelector("strong")).toBe(offer);
  expect(part.querySelector("[data-lg-var]")!.textContent).toBe("1");
});

it("cleans the field caption inside a Stack that has no settings of its own", () => {
  const page = render([{ type: "Stack", question_id: "layout", children: [
    { type: "FreeTextQuestion", question_id: "name", internal_field: "nickname", props: { label: "Name {{bad}}" } },
    textPart("step", "Step {{v:s1}}", spans),
  ] }]);
  const caption = page.part("layout").querySelector(".lg-label")!;
  expect(caption.textContent).toBe("Name {{bad}}");
  page.boot();
  expect(caption.textContent).toBe("Name ");
  expect(page.part("step").textContent).toBe("Step 1");
});

it("refreshes the correct picked span after an answer, keeping the visitor's own text literal", () => {
  const page = render([
    { type: "FreeTextQuestion", question_id: "name", question_key: "nickname", internal_field: "nickname" },
    textPart("message", "Step {{v:s1}} {{bad}} for {{v:s2}}.", { ...spans, s2: { var: "answer:nickname" } }),
  ]);
  page.boot();
  const message = page.part("message");
  const step = message.querySelector('[data-lg-var="ready:screen_number"]');
  expect(message.textContent).toBe("Step 1  for .");
  page.answers.nickname = "Ada {{v:s1}}";
  page.runtime.c("answer", "nickname", page.answers.nickname);
  expect(message.textContent).toBe("Step 1  for Ada {{v:s1}}.");
  expect(message.querySelector('[data-lg-var="ready:screen_number"]')).toBe(step);
});

it("retains existing formatting when after-answer alone loads l1", () => {
  const raw = "Deal {{ typo:s1}} / {{v:zz}} / {{v:s1}}";
  const page = render([
    { type: "ButtonAnswerGroup", question_id: "choice", question_key: "choice", internal_field: "choice", answer_type: "enum",
      choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }],
      props: { dyn: { after_answer: { then: "message_stay", messages: { yes: { text: "Selected" } } } } } },
    textPart("plain", raw),
  ]);
  expect(page.names).toContain("l1");
  page.boot();
  expect(page.part("plain").textContent).toBe(raw);
  expect(page.window[GLOBAL_TEXT].fill(raw, spans)).toBe("Deal {{ typo:s1}} /  / 1");
});

// Saved TextBlock props in the local evidence B/walkfit/check/config.json, lines 1983 and 2199.
const savedOffer = "⏱ This offer ends in {{ minv:s1}}";
const savedRenewal = "We’ve automatically applied the discount to your first month period. After the first month, " +
  "your subscription will be automatically renew{{v:s1} per month and will then be continuously renewed every month " +
  "until you cancel. To cancel, please navigate to the Subscription Page in your account.}ed at the full price of ";

it("finds the broken renewal in the saved walk-fit legal text before visitor fill", async () => {
  const page = render([textPart("offer", savedOffer), textPart("renewal", savedRenewal, undefined, "legal"), textPart("gate", "", spans)]);
  const savedContent = page.row.content_json;
  expect(page.part("offer").textContent).toBe(savedOffer);
  expect(page.part("renewal").textContent).toBe(savedRenewal);
  const { findUnknownCodes } = await loadCodes();
  expect(findUnknownCodes(savedOffer, () => true)).toEqual([{ token: "{{ minv:s1}}", index: 21 }]);
  expect(findUnknownCodes(savedRenewal, () => true)).toEqual([{ token: "{{v:s1}", index: 137 }]);
  page.boot();
  expect(page.part("offer").textContent).toBe("⏱ This offer ends in ");
  expect(page.part("renewal").textContent).toBe(savedRenewal.replace("{{v:s1}", "").replace(".}ed", ".ed"));
  expect(page.window[GLOBAL_TEXT].fill("{{bad {key} price {USD}}} today", {})).toBe(" price {USD} today");
  expect(page.row.content_json).toBe(savedContent);
});

it("loads the classic runtime and leaves the same text alone on a funnel with no settings", () => {
  const page = render([textPart("offer", savedOffer)]);
  const html = page.section.innerHTML;
  page.boot();
  expect(page.dynamic).toBe(false);
  expect(page.names).toEqual([]);
  expect(page.runtime).toBeUndefined();
  expect(page.section.innerHTML).toBe(html);
  expect(page.part("offer").textContent).toBe(savedOffer);
});
