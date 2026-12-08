import { ok } from "node:assert/strict";
import { runInNewContext, Script } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { L2_KEYS, type Units } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

ensureDynamicRegistered();
const design = getFunnelDesign("default");
const CHOICE_LOOK = "choice_look";
const option = (key: string) => {
  const group = dynOptionGroups().find(def => def.key === key);
  ok(group, `Missing option ${key}`);
  return group;
};
const inspector = (key: string) => {
  const group = dynInspectorGroups().find(def => def.key === key);
  ok(group, `Missing inspector ${key}`);
  return group;
};
type Inspector = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };

function loadInspector(key: string, globals: Record<string, unknown> = {}, helpers = ""): Inspector {
  const register = vi.fn<(key: string, impl: Inspector) => void>();
  new Script(helpers + "\n" + inspector(key).script).runInNewContext({ ...globals, window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register).toHaveBeenCalledOnce();
  return register.mock.calls[0]![1];
}

function withDomHelpers(document: ReturnType<typeof miniDocument>) {
  const append = (node: MiniNode) => Object.assign(node, {
    append(...children: Array<MiniNode | string>) {
      for (const child of children) node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    },
  });
  append(document.head!);
  document.createElement = tag => {
    const node = append(new MiniNode(tag));
    Object.defineProperty(node, "id", { set(value) { node.setAttribute("id", value); } });
    return node;
  };
}

// ---------------------------------------------------------------- 1. shared unit choice

function numberQuestion(key: string, field: string, units: Units): LeadgenComponentNode {
  return { type: "NumberInputQuestion", question_id: "q_" + key, question_key: key, internal_field: field,
    answer_type: "number", props: { label: key, dyn: { units } } };
}

interface UnitHooks {
  boot(api: { answers(): Record<string, unknown> }): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
}

function mountUnits(nodes: LeadgenComponentNode[]) {
  const components = projectSectionComponents(nodes);
  const html = nodes.map((node, i) => `<section data-index="${i}">${renderComponent(node, design)}</section>`).join("");
  const document = miniDocument(`<html><head></head><body><main>${html}</main></body></html>`);
  withDomHelpers(document);
  const inputs = document.querySelectorAll("[data-lg-input]");
  for (const input of inputs) {
    Object.assign(input, {
      after(box: MiniNode) {
        const parent = input.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(input) + 1, 0, box);
        box.parentNode = parent;
      },
      dispatchEvent(event: Event) { input.fire(event.type); },
    });
  }
  const register = vi.fn<(lane: string, hooks: UnitHooks) => void>();
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register, actions: {}, vars: () => undefined } });
  runInNewContext(LG_DYN_PACKS["l2-units"]!.js, {
    window, document, navigator: { language: "en-GB" }, Event, CustomEvent,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ answers: () => ({}) });
  components.forEach((comp, i) => hooks.decorateComponent(comp, inputs[i]!));
  const screen = (i: number) => document.querySelector(`section[data-index="${i}"]`)!;
  const pressed = (i: number) => screen(i).querySelector('button[aria-pressed="true"]')?.textContent;
  const button = (i: number, unit: "a" | "b") => screen(i).querySelector(`button[data-l2-unit="${unit}"]`)!;
  return { pressed, button, window };
}

describe("a number question can follow the unit chosen on another question", () => {
  const current = numberQuestion("current", "current_weight", { pair: "kg_lbs", start: "b" });
  const goal = numberQuestion("goal", "goal_weight", { pair: "kg_lbs", start: "a", follow: "current_weight" });

  it("saves and projects the picked question and refuses itself or a malformed name", () => {
    const units = option(L2_KEYS.units);
    expect(validateSectionContent({ components: [current, goal] }).errors).toEqual([]);
    expect(projectSectionComponents([goal])[0]!.dyn?.units).toMatchObject({ follow: "current_weight" });
    for (const follow of ["goal_weight", "bad name", 7, ""]) {
      expect(units.validate({ pair: "kg_lbs", start: "a", follow }, goal), String(follow))
        .toMatchObject([{ path: "follow" }]);
    }
  });

  it("starts on the followed question's unit and keeps both on the same unit when either changes", () => {
    const page = mountUnits([current, goal]);
    expect([page.pressed(0), page.pressed(1)]).toEqual(["lbs", "lbs"]);
    page.button(1, "a").click();
    expect([page.pressed(0), page.pressed(1)]).toEqual(["kg", "kg"]);
    page.button(0, "b").click();
    expect([page.pressed(0), page.pressed(1)]).toEqual(["lbs", "lbs"]);
  });

  it("leaves questions without the setting, or with a different unit pair, on their own unit", () => {
    const own = numberQuestion("own", "own_weight", { pair: "kg_lbs", start: "a" });
    const height = numberQuestion("height", "height", { pair: "cm_ftin", start: "a", follow: "current_weight" });
    const page = mountUnits([current, own, height]);
    expect([page.pressed(0), page.pressed(1), page.pressed(2)]).toEqual(["lbs", "kg", "cm"]);
    page.button(0, "a").click();
    page.button(0, "b").click();
    expect([page.pressed(1), page.pressed(2)]).toEqual(["kg", "cm"]);
  });

  it("lists the quote's other unit questions in the Studio and saves the pick", async () => {
    const doc = miniDocument(`<div data-lg-quote-id="lgq_1"><div id="group">${inspector(L2_KEYS.units).html()}</div></div>`);
    const root = doc.getElementById("group")!;
    const fetch = vi.fn(async () => Response.json({ groups: [{ group: "Ready-made", items: [
      { id: "ready:unitlabel_current_weight", label: "Current weight · unit chosen", example: "kg" },
      { id: "ready:unitlabel_goal_weight", label: "Goal weight · unit chosen", example: "kg" },
      { id: "ready:unitlabel_height", label: "Height · unit chosen", example: "cm" },
      { id: "ready:today", label: "Today" },
    ] }] }));
    const impl = loadInspector(L2_KEYS.units, { document: doc, fetch, URLSearchParams });
    const node: LeadgenComponentNode = { ...goal, props: { label: "goal", dyn: { units: { pair: "kg_lbs", start: "a" } } } };
    impl.populate(node, root);
    expect(fetch).toHaveBeenCalledWith("/api/admin/leadgen/dyn/variables?quote_id=lgq_1");
    const select = root.querySelector('[data-l2="units-follow"]')!;
    await vi.waitFor(() => expect(select.querySelectorAll("option").length).toBe(2));
    expect(select.querySelectorAll("option").map(o => [o.value, o.textContent]))
      .toEqual([["", "No other question"], ["current_weight", "Current weight"]]);
    impl.collect(node, root);
    expect((node.props?.dyn as { units?: Units } | undefined)?.units).toEqual({ pair: "kg_lbs", start: "a" });
    select.value = "current_weight";
    impl.collect(node, root);
    expect((node.props?.dyn as { units?: Units } | undefined)?.units).toEqual({ pair: "kg_lbs", start: "a", follow: "current_weight" });
  });
});

// ---------------------------------------------------------------- 2, 4, 5. answer layout

function choiceQuestion(type: string, look?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: type as LeadgenComponentNode["type"], question_id: "q_goal", question_key: "goal", internal_field: "goal",
    answer_type: "enum", props: { label: "Activity level", columns: 2, ...(look && { dyn: { [CHOICE_LOOK]: look } }) },
    choices: [
      { value: "yes", label: "Yes, I have a date in mind", analytics_id: "yes", subtitle: "An event, vacation, or personal milestone" },
      { value: "no", label: "No specific date", analytics_id: "no", subtitle: "I just want to start feeling better" },
      { value: "skip", label: "Skip", analytics_id: "skip" },
    ],
  } as LeadgenComponentNode;
}

function mountChoices(node: LeadgenComponentNode) {
  const [comp] = projectSectionComponents([node]);
  const document = miniDocument(`<html><head></head><body><main>${renderComponent(node, design)}</main></body></html>`);
  withDomHelpers(document);
  const register = vi.fn<(lane: string, hooks: { decorateComponent(c: PublicSectionComponent, el: MiniNode): void }) => void>();
  runInNewContext(LG_DYN_PACKS["l2-choice"]!.js, { window: { __LG_DYN__: { register } }, document });
  expect(register.mock.calls.map(([name]) => name)).toEqual(["l2-choice"]);
  const root = document.querySelector("[data-component-type]")!;
  register.mock.calls[0]![1].decorateComponent(comp!, root);
  return { document, root, css: document.head!.querySelector("style")!.textContent };
}

describe("choice buttons show each answer's subtitle under the label", () => {
  it("adds the saved subtitle under the label of each button that has one", () => {
    const { root } = mountChoices(choiceQuestion("ButtonAnswerGroup", { subtitles: true }));
    expect(root.hasAttribute("data-l2-subtitles")).toBe(true);
    const lines = root.querySelectorAll("[data-lg-choice]").map(button =>
      [button.getAttribute("data-lg-choice"), button.querySelector(".lg-l2-sub")?.textContent ?? null]);
    expect(lines).toEqual([
      ["yes", "An event, vacation, or personal milestone"], ["no", "I just want to start feeling better"], ["skip", null],
    ]);
    expect(root.querySelector("[data-lg-choice]")!.textContent).toBe("Yes, I have a date in mindAn event, vacation, or personal milestone");
  });

  it("is a picked setting for answer buttons only and leaves buttons without it unchanged", () => {
    const look = option(CHOICE_LOOK);
    expect(look.validate({ subtitles: true }, choiceQuestion("ButtonAnswerGroup"))).toEqual([]);
    expect(look.validate({ subtitles: true }, choiceQuestion("IconCardAnswerGrid"))).toMatchObject([{ path: "subtitles" }]);
    const plain = renderComponent(choiceQuestion("ButtonAnswerGroup"), design);
    expect(plain).not.toContain("data-l2-");
    expect(projectSectionComponents([choiceQuestion("ButtonAnswerGroup")])[0]).not.toHaveProperty("dyn");
  });
});

describe("the question label can be hidden above the answer cards", () => {
  it("marks the answers that follow the label and ships the rule that hides it from view only", () => {
    const node = choiceQuestion("IconCardAnswerGrid", { label: "hidden" });
    expect(option(CHOICE_LOOK).validate({ label: "hidden" }, node)).toEqual([]);
    expect(validateSectionContent({ components: [choiceQuestion("ButtonAnswerGroup", { label: "hidden", phone_cols: 1 })] }).errors).toEqual([]);
    const html = renderComponent(node, design);
    expect(html).toMatch(/^<span class="lg-label">Activity level<\/span><div class="lg-card-grid"[^>]* data-l2-label="hidden"/);
    const { css } = mountChoices(node);
    expect(css).toContain(".lg-label:has(+:is(.lg-answer-group,.lg-card-grid)[data-l2-label=hidden]){position:absolute;width:1px;height:1px;");
    expect(css).not.toMatch(/display:none/);
    expect(answerMediaPreviewCss([{ type: "Stack", children: [node] }])).toContain("[data-l2-label=hidden]");
    expect(answerMediaPreviewCss([choiceQuestion("ImageCardAnswerGrid")])).toBe("");
    expect(option(CHOICE_LOOK).validate({ label: "shown" }, node)).toMatchObject([{ path: "label" }]);
  });
});

describe("answer grids can pick their column count on phones", () => {
  it("draws the picked columns at the theme's phone width and keeps the default otherwise", () => {
    const node = choiceQuestion("ImageCardAnswerGrid", { phone_cols: 2 });
    expect(renderComponent(node, design)).toContain('data-l2-phone-cols="2"');
    const { css } = mountChoices(node);
    expect(defaultFunnelDesign.breakpoints.mobileMax).toBe("480px");
    expect(css).toContain("@media (max-width:480px){");
    expect(css).toContain('[data-l2-phone-cols="2"]{--lg-l2-phone-cols:2}');
    expect(css).toContain("[data-l2-phone-cols][data-l2-phone-cols]{grid-template-columns:repeat(var(--lg-l2-phone-cols),minmax(0,1fr))}");
    expect(renderComponent(choiceQuestion("ImageCardAnswerGrid"), design)).not.toContain("data-l2-phone-cols");
    for (const phone_cols of [0, 3, "2"]) {
      expect(option(CHOICE_LOOK).validate({ phone_cols }, node), String(phone_cols)).toMatchObject([{ path: "phone_cols" }]);
    }
  });

  it("offers the three layout settings in the Studio and saves only what is picked", () => {
    const doc = miniDocument(`<div id="group">${inspector(CHOICE_LOOK).html()}</div>`);
    const root = doc.getElementById("group")!;
    const impl = loadInspector(CHOICE_LOOK);
    const node = choiceQuestion("IconCardAnswerGrid");
    impl.populate(node, root);
    expect(root.querySelector('[data-l2="look-subtitles-field"]')!.hidden).toBe(true);
    impl.collect(node, root);
    expect(node.props).not.toHaveProperty("dyn");
    root.querySelector('[data-l2="look-label"]')!.value = "hidden";
    root.querySelector('[data-l2="look-phone-cols"]')!.value = "2";
    impl.collect(node, root);
    expect(node.props?.dyn).toEqual({ [CHOICE_LOOK]: { label: "hidden", phone_cols: 2 } });
    const buttons = choiceQuestion("ButtonAnswerGroup");
    impl.populate(buttons, root);
    expect(root.querySelector('[data-l2="look-subtitles-field"]')!.hidden).toBe(false);
    root.querySelector('[data-l2="look-subtitles"]')!.checked = true;
    impl.collect(buttons, root);
    expect(buttons.props?.dyn).toEqual({ [CHOICE_LOOK]: { subtitles: true } });
  });
});

// ---------------------------------------------------------------- 3. must match a password without its own key

function keylessPassword(id: string, config: Record<string, unknown>): LeadgenComponentNode {
  return { type: "FreeTextQuestion", question_id: id, internal_field: "field_" + id, answer_type: "string",
    props: { label: id, dyn: { [L2_KEYS.hidden]: config, secret: true } } };
}

function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  ok(start >= 0, name);
  const firstLine = SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n", start));
  if (firstLine.endsWith("}")) return firstLine;
  return SECTION_STUDIO_SCRIPT.slice(start, SECTION_STUDIO_SCRIPT.indexOf("\n  }", start) + 4);
}

describe("Must match lists password fields that have no question key", () => {
  const password = keylessPassword("q_mk1a2b_3c", { min_length: 8 });
  const confirm = keylessPassword("q_mk1a2b_4d", { min_length: 8, must_match: "q_q_mk1a2b_3c" });

  it("offers the Password field when choosing what Confirm password must match", () => {
    const doc = miniDocument(`<input id="lg-section-headline" value="Create your account"><div id="group">${inspector(L2_KEYS.hidden).html()}</div>`);
    const root = doc.getElementById("group")!;
    const helpers = ["walkTree", "isContainerType", "typeMeta", "typeLabel", "sectionFieldLabels",
      "internalFieldsOf", "trimStr", "currentHeadlineText", "appendOption"].map(studioFunction).join("\n");
    const node = keylessPassword("q_mk1a2b_4d", { min_length: 8 });
    const impl = loadInspector(L2_KEYS.hidden, {
      document: doc, state: { content: { components: [password, node] } },
      studioMeta: { types: { FreeTextQuestion: { label: "Text" } } },
    }, helpers);
    impl.populate(node, root);
    const values = root.querySelector('[data-l2="hidden-match"]')!.querySelectorAll("option").map(o => o.value);
    expect(values).toEqual(["", "q_q_mk1a2b_3c"]);
  });

  it("saves the pick and refuses a field matching itself", () => {
    const hidden = option(L2_KEYS.hidden);
    expect(validateSectionContent({ components: [password, confirm] }).errors).toEqual([]);
    expect(hidden.validate({ must_match: "q_q_mk1a2b_4d" }, confirm)).toMatchObject([{ path: "must_match" }]);
  });

  it("holds Continue until the confirmation matches, without sending the value anywhere", () => {
    const nodes = [password, confirm];
    const body = renderSectionComponents(nodes, design, { headline_text: "", subheadline_text: null, continue_placement: "below_unit" });
    const document = miniDocument(`<html><head></head><body><section data-lg-section data-lg-index="0">${body}</section></body></html>`);
    withDomHelpers(document);
    for (const guard of document.querySelectorAll("[data-l2-secret-pending]")) {
      Object.assign(guard.style, { removeProperty() {} });
    }
    const register = vi.fn();
    const outbound = vi.fn();
    const window = { document, fetch: outbound, __LG_DYN__: { register, actions: {}, emit: outbound, vars: outbound } };
    runInNewContext(LG_DYN_PACKS["l2-secret"]!.js, { window, document, fetch: outbound, CSS: { escape: (v: string) => v }, queueMicrotask });
    const hooks = register.mock.calls[0]![1];
    const components = projectSectionComponents(nodes);
    hooks.boot({ config: { sections: [{ components }] } });
    const screen = document.querySelector("section")!;
    for (const comp of components) hooks.decorateComponent(comp, screen.querySelector(`[data-question-id="${comp.question_id}"]`)!);
    const type = (id: string, value: string) => {
      const input = screen.querySelector(`input[data-lg-field="field_${id}"]`)!;
      input.value = value;
      input.fire("input");
    };
    type("q_mk1a2b_3c", "Walking123");
    type("q_mk1a2b_4d", "Walking124");
    expect(hooks.beforeNext(0)).toBe(false);
    type("q_mk1a2b_4d", "Walking123");
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(outbound).not.toHaveBeenCalled();
  });
});
