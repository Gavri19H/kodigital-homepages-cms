// T6b: a choice question with Units (walk-fit 005) names the chosen answer later in
// the unit the visitor had on when answering: "As words" variables, lists and any
// text inserting the answer. Real server markup, the built dynamic engine, l1 and
// l2-units packs in one page.
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { ChoiceUnits } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// The small DOM writes a text node's own text the way a browser does.
const textContent = Object.getOwnPropertyDescriptor(MiniNode.prototype, "textContent")!;
beforeAll(() => {
  Object.defineProperty(MiniNode.prototype, "textContent", {
    configurable: true, get: textContent.get,
    set(this: MiniNode, value: string) {
      if (this.nodeType === 3) this.text = String(value);
      else textContent.set!.call(this, value);
    },
  });
});
afterAll(() => { Object.defineProperty(MiniNode.prototype, "textContent", textContent); });

ensureDynamicRegistered();
const answers = [
  { value: "lose_1_10", label: "Lose 1-10 kg", analytics_id: "lose_1_10" },
  { value: "lose_10_20", label: "Lose 10-20 kg", analytics_id: "lose_10_20" },
  { value: "undecided", label: "I haven't decided yet", analytics_id: "undecided" },
];
const labels = { lose_1_10: "Lose 2-20 lbs", lose_10_20: "Lose 20-45 lbs" };
const goal = (units?: Partial<ChoiceUnits>, type = "ButtonAnswerGroup"): LeadgenComponentNode => ({
  type, question_id: "q_goal", question_key: "goal", internal_field: "weight_goal",
  answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
  props: { label: "What is your weight goal?", ...(units && { dyn: { choice_units: { pair: "kg_lbs", start: "a", labels, ...units } } }) },
  choices: answers,
} as LeadgenComponentNode);

function page(node: LeadgenComponentNode) {
  const components = projectSectionComponents(parseSectionComponents(JSON.stringify({ components: [node] })));
  const section = { section_public_id: "s1", components };
  const config = { quote_id: "q", sections: [section] } as unknown as LeadgenPublicConfig;
  const document = miniDocument(`<html lang="en-US"><head></head><body><main>${renderComponent(node, getFunnelDesign("default"))}</main></body></html>`);
  const screen = document.querySelector("main")!;
  const append = (el: MiniNode) => Object.assign(el, { append(...children: Array<MiniNode | string>) {
    for (const child of children) el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  } });
  append(document.head!);
  document.createElement = tag => {
    const el = append(new MiniNode(tag));
    Object.defineProperty(el, "id", { set(value) { el.setAttribute("id", value); } });
    return el;
  };
  const question = screen.querySelector('[data-question-id="q_goal"]')!;
  Object.assign(question, {
    before(el: MiniNode) {
      const parent = question.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(question), 0, el);
      el.parentNode = parent;
    },
    dispatchEvent: () => true,
  });
  const window = new EventTarget() as EventTarget & Record<string, unknown>;
  const stored: Record<string, unknown> = {};
  const runtime = runInNewContext(`${LG_DYN_ENGINE_JS}\n${LG_DYN_PACKS.l1!.js}\n${LG_DYN_PACKS["l2-units"]!.js}\nwindow.__LG_DYN__`, {
    window, document, navigator: { language: "en-US" }, HTMLElement: MiniNode, Node: { TEXT_NODE: 3 },
    CSS: { escape: String }, Event, CustomEvent, getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  runtime.c("boot", { config, answers: () => stored, sectionEl: () => null, current: () => 0 });
  for (const comp of components) if (comp.dyn) runtime.c("decorateComponent", comp, question);
  runtime.c("screenEnter", 0, section, screen);
  const text = window[GLOBAL_TEXT] as { fill(raw: string, spans: Record<string, { var: string; format?: string }>): string };
  return {
    // The visitor taps the unit switch above the answers.
    unit(unit: "a" | "b") { screen.querySelector(`[data-l2-choice-units] button[data-l2-unit="${unit}"]`)!.click(); },
    // The visitor taps an answer; the engine stores its value and tells the packs.
    answer(value: string) {
      question.querySelector(`[data-lg-choice="${value}"]`)!.click();
      const multi = node.type === "MultiChoiceCardGroup";
      const before = (stored.weight_goal ?? []) as string[];
      stored.weight_goal = multi ? (before.includes(value) ? before.filter(item => item !== value) : [...before, value]) : value;
      runtime.c("answer", "goal", stored.weight_goal);
    },
    words: (format?: string) => text.fill("Your goal: {{v:a}}.", { a: { var: "answer:goal", ...(format && { format }) } }),
    buttons: () => question.querySelectorAll("[data-lg-choice]").map(button => button.textContent.trim()),
  };
}

describe("Choice units name the answer in the unit it was given in", () => {
  it("uses the second-unit words for an answer given while lbs was on", () => {
    const visit = page(goal({}));
    visit.unit("b");
    visit.answer("lose_1_10");
    expect(visit.words()).toBe("Your goal: Lose 2-20 lbs.");
    expect(visit.words("words")).toBe("Your goal: Lose 2-20 lbs.");
  });

  it("keeps the words of the unit active when answering after the visitor switches units", () => {
    const visit = page(goal({}));
    visit.answer("lose_10_20");
    visit.unit("b");
    expect(visit.buttons()[1]).toBe("Lose 20-45 lbs");
    expect(visit.words()).toBe("Your goal: Lose 10-20 kg.");
    visit.answer("lose_10_20");
    expect(visit.words()).toBe("Your goal: Lose 20-45 lbs.");
    visit.unit("a");
    expect(visit.words()).toBe("Your goal: Lose 20-45 lbs.");
  });

  it("uses the start unit when the visitor never switches, and the answer's own words when it has none in the second unit", () => {
    const visit = page(goal({ start: "b" }));
    visit.answer("lose_1_10");
    expect(visit.words()).toBe("Your goal: Lose 2-20 lbs.");
    visit.answer("undecided");
    expect(visit.words()).toBe("Your goal: I haven't decided yet.");
  });

  it("names every picked answer of a multi-choice list in the unit of the last tap", () => {
    const visit = page(goal({}, "MultiChoiceCardGroup"));
    visit.unit("b");
    visit.answer("lose_1_10");
    visit.answer("undecided");
    expect(visit.words("list")).toBe("Your goal: Lose 2-20 lbs and I haven't decided yet.");
  });

  it("changes nothing without Units", () => {
    const visit = page(goal());
    visit.answer("lose_1_10");
    expect(visit.words()).toBe("Your goal: Lose 1-10 kg.");
  });
});

describe("Visual texts with an Other list", () => {
  it("read the question's current answer words, not a copy taken earlier", async () => {
    const { withOtherChoices } = await import("../src/public/leadgen/dynamic/l6/client/other-choices");
    const component = { type: "MultiChoiceCardGroup", question_id: "q", choices: answers.slice(0, 1),
      props: { other: { enabled: true, choices: [{ value: "hips", label: "hips" }] } } };
    const config = { sections: [{ components: [component] }] } as unknown as Parameters<typeof withOtherChoices>[0];
    const view = withOtherChoices(config)!;
    const labelsNow = () => view.sections[0]!.components[0]!.choices!.map(choice => choice.label);
    expect(labelsNow()).toEqual(["Lose 1-10 kg", "hips"]);
    component.choices = [{ ...answers[0]!, label: "Lose 2-20 lbs" }];
    expect(labelsNow()).toEqual(["Lose 2-20 lbs", "hips"]);
  });
});
