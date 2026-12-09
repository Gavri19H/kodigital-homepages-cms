import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynEngineApi, LgDynRuntime, VarScope } from "../src/public/leadgen/dynamic/client/hooks";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

type Spans = Record<string, VarSpan>;
// Browser modules are typechecked separately under tsconfig.runtime.json.
const { fillText, renderInto } = await vi.importActual<{
  fillText(text: string, spans: Spans, resolve: VarScope, config?: object): string;
  renderInto(target: MiniNode, text: string, spans: Spans, resolve: VarScope, config?: object): MiniNode;
}>("../src/public/leadgen/dynamic/l1/client/fill");

const drawnFallback = "Your plan is ready, for even less";
const drawnHeadline = "Reach {{v:weight}} by {{v:date}} for even less";
const weightRef = "answer:goal_weight";
const dateRef = "answer:goal_date";
const goalSpans = {
  weight: { var: weightRef, format: "kg_lbs", fallback: "your goal weight" },
  date: { var: dateRef, format: "date_md_long", fallback: "your goal date" },
};
const emptyHeadline = "Reach your goal weight by your goal date for even less";
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;

beforeAll(async () => {
  registerDynamicLanes([l1, l2]);
  vi.stubGlobal("Node", class extends MiniNode { static readonly TEXT_NODE = 3; });
  assets = await buildDynamicRuntime();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

async function visitExit(text = drawnHeadline, spans: Spans = goalSpans, secretWeight = false) {
  const headline: LeadgenComponentNode = { type: "QuestionHeadline", question_id: "offer", props: { text, dyn: { vars: { spans } } } };
  expect(varsOption.validate({ spans }, headline)).toEqual([]);
  const questions: LeadgenComponentNode[] = [
    { type: secretWeight ? "FreeTextQuestion" : "NumberInputQuestion", question_id: "weight", question_key: "goal_weight", internal_field: "goal_weight",
      ...(secretWeight && { props: { dyn: { hidden_typing: {}, secret: true } } }) },
    { type: "DateQuestion", question_id: "date", question_key: "goal_date", internal_field: "goal_date" },
  ];
  const parts = [questions, [headline]];
  const sections = parts.map((nodes, i) => ({
    section_public_id: i ? "exit" : "paywall", section_index: i, components: projectSectionComponents(nodes),
    ...(i === 1 && { display_mode: "popup" }),
  }));
  const component = sections[1]!.components[0]!;
  const projected = component.dyn!.vars as { spans: Spans };
  expect(projected).toEqual({ spans });
  const rule: PopupRule = { id: "exit-offer", popup: "exit", trigger: { kind: "leave" }, where: ["paywall"], once: "screen_visit" };
  const config = { sections, quote_id: "walk", dyn: { quote: { popups: { rules: [rule] } } } };
  const markup = sections.map((s, i) => `<section data-lg-section data-lg-section-id="${s.section_public_id}"${i ? " hidden" : ""}>` +
    renderSectionComponents(parts[i]!, defaultFunnelDesign) + "</section>").join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
  document.readyState = "loading";
  Object.assign(document.documentElement, { lang: "en-US" });
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  for (const el of root.querySelectorAll("[data-question-id]")) Object.assign(el, { dataset: {} });
  const screens = root.querySelectorAll("[data-lg-section]");
  const popup = screens[1]!;
  const title = popup.querySelector(".lg-headline")!;
  const window = Object.assign(new EventTarget(), {
    history: { state: null as unknown, pushState(state: unknown) { this.state = state; }, back: vi.fn() },
  });
  const warn = vi.fn();
  const context = createContext({
    window, document, CustomEvent, Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode,
    CSS: { escape: String }, navigator: { language: "en-US" }, console: { warn },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const runtime: LgDynRuntime = runInContext([assets.engine.js, ...["l1", "l7", "l7-triggers"].map(id => assets.packs[id]!.js),
    "window.__LG_DYN__"].join("\n"), context);
  const answers: Record<string, unknown> = {};
  runtime.emit = vi.fn();
  runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: (i: number) => screens[i] } as unknown as LgDynEngineApi);
  // As on the real page, install the engine's Back listener immediately after boot.
  window.addEventListener("popstate", () => runtime.c("back"));
  await Promise.resolve();
  const formatter: {
    fill(text: string, spans: Spans): string;
    format(value: unknown, format?: string, ref?: string): string;
  } = runInContext("window.__LG_DYN_TEXT__", context);
  return {
    answers, title, formatter, sharedText: () => fillSpans(text, projected.spans, runtime.vars),
    open() {
      expect(popup.hidden).toBe(true);
      window.history.state = null;
      window.dispatchEvent(new Event("popstate"));
      expect(root.querySelector("[data-lg-dyn-popup-open]")?.querySelector("[data-lg-section]")).toBe(popup);
      expect(title.closest("[hidden]")).toBeNull();
      expect(runtime.emit).toHaveBeenCalledWith("popup_shown", { popup: "exit", rule: rule.id, source: "rule:" + rule.id });
    },
    answer(field: string, value: unknown) {
      answers[field] = value;
      runtime.c("answer", field, value);
    },
    shows(expected: string) {
      expect(warn.mock.calls).toEqual([]);
      expect(title.textContent).toBe(expected);
      expect(popup.textContent).not.toContain("{{");
      expect(runtime.c("formatText", text, component)).toBe(expected);
      expect(formatter.fill(text, projected.spans)).toBe(expected);
      expect(fillText(text, projected.spans, runtime.vars, config)).toBe(expected);
      const target = Object.assign(document.createElement("p"), { ownerDocument: document });
      renderInto(target, text, projected.spans, runtime.vars, config);
      expect(target.innerHTML).toBe(title.innerHTML);
    },
  };
}

it("opens the drawn Exit offer with the operator's words inside the two empty value spans", async () => {
  const page = await visitExit();
  page.open();
  page.shows(emptyHeadline);
  const chips = page.title.querySelectorAll("[data-lg-var]");
  expect(chips.map(el => [el.getAttribute("data-lg-var"), el.textContent])).toEqual([
    [weightRef, "your goal weight"], [dateRef, "your goal date"],
  ]);
});

it("refills on opening from the latest saved answers and restores each fallback when cleared", async () => {
  const page = await visitExit();
  // A restored answer snapshot can arrive while the pop-up is hidden, without an input event.
  Object.assign(page.answers, { goal_weight: 70, goal_date: "2027-03-01" });
  expect(page.title.textContent).toBe(emptyHeadline);
  page.open();
  page.shows("Reach 154 lbs by March 1 for even less");
  page.answer("goal_weight", "");
  page.shows("Reach your goal weight by March 1 for even less");
  page.answer("goal_date", []);
  page.shows(emptyHeadline);
});

it("keeps two formats and their own fallback words for the same answer beside punctuation", async () => {
  const spans = { a: { var: weightRef, format: "whole", fallback: "your goal" },
    b: { var: weightRef, format: "dec1", fallback: "your target" } };
  const page = await visitExit("{{v:a}}, then {{v:b}}.", spans);
  page.open();
  page.shows("your goal, then your target.");
  page.answer("goal_weight", 65.5);
  page.shows("66, then 65.5.");
  page.answer("goal_weight", []);
  page.shows("your goal, then your target.");
});

it("shows only the operator's words for a secret answer before and after it is entered", async () => {
  const spans = { message: { var: weightRef, fallback: drawnFallback } };
  const page = await visitExit("{{v:message}}.", spans, true);
  page.open();
  page.shows(drawnFallback + ".");
  page.answer("goal_weight", "private answer");
  page.shows(drawnFallback + ".");
  expect(page.formatter.format("private answer", undefined, weightRef)).toBe("");
  expect(page.sharedText()).toBe(drawnFallback + ".");
  expect(page.title.querySelector("[data-lg-var]")!.textContent).toBe(drawnFallback);
});

it("leaves the existing span markup byte-identical when the operator omits a fallback", async () => {
  const page = await visitExit("Goal: {{v:weight}}.", { weight: { var: weightRef } });
  page.open();
  page.shows("Goal: .");
  expect(page.title.innerHTML).toBe('Goal: <span data-lg-var="answer:goal_weight"></span>.');
  page.answer("goal_weight", 0);
  page.shows("Goal: 0.");
});

it("validates the drawn fallback and rejects a non-string without adding a default to older spans", () => {
  expect(drawnFallback).toHaveLength(33);
  const vars = { spans: { message: { var: weightRef, fallback: drawnFallback }, old: { var: dateRef } } };
  expect(varsOption.validate(vars, {})).toEqual([]);
  expect(JSON.stringify(varsOption.project(vars, {}))).toBe(JSON.stringify(vars));
  const invalid = { spans: { message: { var: weightRef, fallback: 42 } } };
  expect(varsOption.validate(invalid, {})).toContainEqual(expect.objectContaining({ path: "spans.message.fallback" }));
  expect(varsOption.project(invalid, {})).toBeUndefined();
});

it("uses the span's own fallback in the shared fill and preserves the legacy string conversion", () => {
  const spans = { a: { var: weightRef, fallback: "your goal" }, b: { var: weightRef } };
  const text = "{{v:a}}/{{v:b}}/{{v:missing}}";
  for (const value of [undefined, null, "", []]) expect(fillSpans(text, spans, () => value)).toBe("your goal//");
  for (const [value, legacy] of [[{}, "[object Object]"], ["   ", "   "]] as const) {
    expect(fillSpans(text, spans, () => value)).toBe(`your goal/${legacy}/`);
    expect(fillText(text, spans, () => value)).toBe(`your goal/${legacy}/`);
  }
  for (const value of [0, false, ["a", "b"]]) expect(fillSpans(text, spans, () => value)).toBe(`${value}/${value}/`);
});

it("preserves a genuinely false answer and uses fallback words before formatting an empty answer", () => {
  const spans = {
    choice: { var: weightRef, format: "yesno", fallback: "your choice" },
    number: { var: weightRef, format: "whole", fallback: "your number" },
    list: { var: weightRef, format: "list", fallback: "your picks" },
    old: { var: weightRef, format: "yesno" },
  };
  const text = "{{v:choice}}/{{v:number}}/{{v:list}}/{{v:old}}";
  expect(fillText(text, spans, () => "")).toBe("your choice/your number/your picks/No");
  expect(fillText(text, spans, () => [])).toBe("your choice/your number/your picks/Yes");
  expect(fillText("{{v:choice}}/{{v:old}}", spans, () => false)).toBe("No/No");
});
