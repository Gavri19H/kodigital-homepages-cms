// T6 walk-fit round, G15: a kg / lbs switch above a choice question's answers
// (walk-fit 005). Real server markup, the built l2-units pack.
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { ChoiceUnits, Units } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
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
const group = dynOptionGroups().find(item => item.key === "choice_units")!;
const answers = [
  { value: "lose_1_10", label: "Lose 1-10 kg", analytics_id: "lose_1_10" },
  { value: "lose_10_20", label: "Lose 10-20 kg", analytics_id: "lose_10_20" },
  { value: "undecided", label: "I haven't decided yet", analytics_id: "undecided" },
];
const labels = { lose_1_10: "Lose 2-20 lbs", lose_10_20: "Lose 20-45 lbs" };
const weightGoal = (units?: Partial<ChoiceUnits>, type = "ButtonAnswerGroup"): LeadgenComponentNode => ({
  type, question_id: "q_goal", question_key: "goal", internal_field: "weight_goal", answer_type: "enum",
  props: { label: "What is your weight goal?", ...(units && { dyn: { choice_units: { pair: "kg_lbs", start: "a", labels, ...units } } }) },
  choices: answers,
} as LeadgenComponentNode);
const weight = (units: Units): LeadgenComponentNode => ({
  type: "NumberInputQuestion", question_id: "q_weight", question_key: "weight", internal_field: "current_weight",
  answer_type: "number", props: { label: "Your weight", min: 30, max: 250, dyn: { units } },
});

interface Hooks {
  boot(api: { config: LeadgenPublicConfig; answers(): Record<string, unknown> }): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  screenEnter(i: number, section: { components: PublicSectionComponent[] }, el: MiniNode): void;
}

function mount(nodes: LeadgenComponentNode[]) {
  const components = projectSectionComponents(parseSectionComponents(JSON.stringify({ components: nodes })));
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const html = nodes.map(node => renderComponent(node, getFunnelDesign("default"))).join("");
  const document = miniDocument(`<html><head></head><body><main>${html}</main></body></html>`);
  const section = document.querySelector("main")!;
  const append = (el: MiniNode) => Object.assign(el, { append(...children: Array<MiniNode | string>) {
    for (const child of children) el.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  } });
  append(document.head!);
  document.createElement = tag => {
    const node = append(new MiniNode(tag));
    Object.defineProperty(node, "id", { set(value) { node.setAttribute("id", value); } });
    return node;
  };
  // Element.before / after on the small DOM.
  const place = (el: MiniNode, offset: number) => (node: MiniNode) => {
    const parent = el.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(el) + offset, 0, node);
    node.parentNode = parent;
  };
  const writes: string[] = [];
  for (const el of section.querySelectorAll("[data-question-id]")) {
    Object.assign(el, { before: place(el, 0), after: place(el, 1), dispatchEvent: (event: Event) => { writes.push(event.type); } });
  }
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: { register, actions: {}, vars: () => undefined }, [DYN_READY_GLOBAL]: undefined as Record<string, string> | undefined,
  });
  runInNewContext(LG_DYN_PACKS["l2-units"]!.js, {
    window, document, navigator: { language: "en-US" }, Event, CustomEvent, getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ config, answers: () => ({}) });
  components.forEach(comp => {
    if (comp.dyn) hooks.decorateComponent(comp, section.querySelector(`[data-question-id="${comp.question_id}"]`)!);
  });
  const enter = () => hooks.screenEnter(0, { components }, section);
  enter();
  const goal = section.querySelector('[data-question-id="q_goal"]')!;
  const switchOf = (el: MiniNode) => el.parentNode!.querySelector("[data-l2-choice-units]")!;
  return {
    section, goal, writes, enter, config,
    texts: () => goal.querySelectorAll("[data-lg-choice]").map(button => button.textContent),
    values: () => goal.querySelectorAll("[data-lg-choice]").map(button => button.getAttribute("data-lg-choice")),
    choiceButton: (unit: "a" | "b") => switchOf(goal).querySelector(`button[data-l2-unit="${unit}"]`)!,
    numberButton: (unit: "a" | "b") => section.querySelector(`.l2-number button[data-l2-unit="${unit}"]`)!,
  };
}

const pressed = (button: MiniNode) => button.getAttribute("aria-pressed");

describe("G15 Units on choice questions", () => {
  it("puts the kg / lbs switch between the question and its answers and relabels the answers it has words for", () => {
    const page = mount([weightGoal({})]);
    const children = page.goal.parentNode!.children;
    const at = children.indexOf(page.goal);
    expect(children[at - 1]!.hasAttribute("data-l2-choice-units")).toBe(true);
    expect(children[at - 2]!.textContent).toBe("What is your weight goal?");
    expect([page.choiceButton("a").textContent, page.choiceButton("b").textContent]).toEqual(["kg", "lbs"]);
    expect(pressed(page.choiceButton("a"))).toBe("true");
    expect(page.texts()).toEqual(["Lose 1-10 kg", "Lose 10-20 kg", "I haven't decided yet"]);
    page.choiceButton("b").click();
    expect(pressed(page.choiceButton("b"))).toBe("true");
    expect(page.texts()).toEqual(["Lose 2-20 lbs", "Lose 20-45 lbs", "I haven't decided yet"]);
    expect(page.values()).toEqual(["lose_1_10", "lose_10_20", "undecided"]);
    page.choiceButton("a").click();
    expect(page.texts()).toEqual(["Lose 1-10 kg", "Lose 10-20 kg", "I haven't decided yet"]);
    expect(page.writes).toEqual([]);
  });

  it("relabels the title of card answers", () => {
    const page = mount([weightGoal({ start: "b" }, "IconCardAnswerGrid")]);
    expect(page.goal.querySelectorAll(".lg-card-title").map(title => title.textContent))
      .toEqual(["Lose 2-20 lbs", "Lose 20-45 lbs", "I haven't decided yet"]);
    expect(page.goal.querySelectorAll(".lg-card-icon")).toHaveLength(3);
  });

  it("shares the unit with the picked number question in both directions", () => {
    const page = mount([weightGoal({ follow: "current_weight" }), weight({ pair: "kg_lbs", start: "a" })]);
    page.choiceButton("b").click();
    expect(pressed(page.numberButton("b"))).toBe("true");
    expect(page.section.querySelector("[data-l2-proxy]")!.getAttribute("aria-label")).toMatch(/\(lbs\)$/);
    page.numberButton("a").click();
    expect(pressed(page.choiceButton("a"))).toBe("true");
    expect(page.texts()[0]).toBe("Lose 1-10 kg");
  });

  it("follows a number question placed after it when its screen shows", () => {
    const page = mount([weightGoal({ follow: "current_weight" }), weight({ pair: "kg_lbs", start: "b" })]);
    expect(pressed(page.choiceButton("b"))).toBe("true");
    expect(page.texts()[0]).toBe("Lose 2-20 lbs");
  });

  it("is off unless set, and checks each saved answer label", () => {
    const plain = mount([weightGoal()]);
    expect(plain.section.querySelector("[data-l2-choice-units]")).toBeNull();
    expect(projectSectionComponents([weightGoal()])[0]).not.toHaveProperty("dyn");
    expect(packsFor(mount([weightGoal({})]).config).first).toEqual(expect.arrayContaining(["l1", "l2-units"]));
    const node = weightGoal({});
    const custom = { pair: "custom", start: "country", b_countries: ["GB"], custom: { a: "st", b: "lb" }, labels };
    expect(group.validate(custom, node)).toEqual([]);
    expect(group.project({ ...custom, custom: { ...custom.custom, factor: 14 } }, node)).toStrictEqual(custom);
    expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true });
    for (const [raw, path] of [
      [{ pair: "kg_lbs", start: "a" }, "labels"],
      [{ pair: "kg_lbs", start: "a", labels: { lose_1_10: " " } }, "labels.lose_1_10"],
      [{ pair: "custom", start: "a", labels }, "custom"],
      [{ pair: "kg_lbs", start: "a", follow: "weight_goal", labels }, "follow"],
    ] as const) {
      expect(group.validate(raw, node)).toMatchObject([{ path }]);
      expect(group.project(raw, node)).toBeUndefined();
    }
    // Words kept for an answer removed later are dropped, not an error.
    const stale = { pair: "kg_lbs", start: "a", labels: { ...labels, gone: "x" } };
    expect(group.validate(stale, node)).toEqual([]);
    expect(group.project(stale, node)).toStrictEqual({ pair: "kg_lbs", start: "a", labels });
    const number = weight({ pair: "kg_lbs", start: "a" });
    const misplaced = { ...number, props: { ...number.props, dyn: { choice_units: custom } } };
    expect(validateSectionContent({ components: [misplaced] }).errors.map(issue => issue.code)).toEqual(["unknown_dynamic_option"]);
  });
});
