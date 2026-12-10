import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const settings = (group_look?: unknown) => group_look === undefined ? {} : { dyn: { group_look } };
function questions(group?: unknown): LeadgenComponentNode {
  return {
    type: "QuestionGrid", question_id: "questions", props: { gap: "m", ...settings(group) }, children: [
      { type: "TwoButtonYesNo", question_id: "rent", internal_field: "renter", props: { label: "Do you rent?" } },
      { type: "DropdownQuestion", question_id: "rooms", internal_field: "rooms", props: { label: "How many rooms?" },
        choices: [{ label: "One", value: "1", analytics_id: "one" }, { label: "Two", value: "2", analytics_id: "two" }],
        conditional: { when: "renter", op: "eq", value: true } },
      { type: "FreeTextQuestion", question_id: "town", internal_field: "town", props: { label: "Your town", helper: "Enter the town name." } },
    ],
  };
}
function contact(group?: unknown): LeadgenComponentNode {
  return {
    type: "Stack", question_id: "contact", props: settings(group), children: [
      { type: "NameFieldsGroup", question_id: "name", internal_field: "name", props: { firstLabel: "Given name", lastLabel: "Family name" } },
      { type: "EmailInputQuestion", question_id: "email", internal_field: "work_email", required: true,
        props: { label: "Work email", placeholder: "you@example.com", helper: "Use your work address." } },
      { type: "PhoneInputQuestion", question_id: "phone", internal_field: "phone", props: { phone_format: { mask: { pattern: "(3) 3-4" } } } },
    ],
  };
}
const render = (nodes: LeadgenComponentNode[]) => renderSectionComponents(nodes, defaultFunnelDesign);
const config = (nodes: LeadgenComponentNode[]) => ({ sections: [{ components: projectSectionComponents(nodes) }] }) as LeadgenPublicConfig;
let pack: string, classic: string;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  classic = render([questions(), contact()]);
  registerDynamicLanes([l1]);
  pack = (await buildDynamicPacks("src/public/leadgen/dynamic"))["l1-inputs"]!.js;
});
afterAll(__resetDynamicRegistryForTests);

type Hooks = { decorateComponent(part: PublicSectionComponent, el: MiniNode): void };
function visit(nodes: LeadgenComponentNode[]) {
  const doc = miniDocument('<html><head></head><body>' + render(nodes) + '</body></html>');
  const listeners = new Map<MiniNode, () => void>();
  class Observer {
    constructor(private notify: () => void) {}
    observe(node: MiniNode, opts: { attributes?: boolean; attributeFilter?: string[] }) {
      if (opts.attributes && opts.attributeFilter?.includes("hidden")) listeners.set(node, this.notify);
    }
  }
  // Supply the two DOM tree operations used to label a previously bare Contact input.
  function element(node: MiniNode) {
    Object.defineProperty(node, "parentElement", { get: () => node.parentNode });
    return Object.assign(node, { insertBefore(child: MiniNode, before: MiniNode | null) {
      if (!before) return node.appendChild(child);
      child.parentNode?.removeChild(child);
      node.childNodes.splice(node.childNodes.indexOf(before), 0, child);
      child.parentNode = node;
      return child;
    } });
  }
  doc.root.all().forEach(element);
  doc.createElement = tag => element(new MiniNode(tag));
  const originalInputs = doc.querySelectorAll("input[data-lg-input]");
  let hooks!: Hooks;
  runInNewContext(pack, { document: doc, crypto, MutationObserver: Observer, window: {
    __LG_DYN__: { register(name: string, value: Hooks) { expect(name).toBe("l1-inputs"); hooks = value; } },
  } });
  const style = doc.getElementById("lg-dyn-l1-inputs")!;
  const initialCss = style.textContent;
  const parts = projectSectionComponents(nodes);
  function decorate() {
    for (const part of parts) {
      // The engine retains each QuestionGrid parent alongside its flattened children.
      for (const component of [part, ...(part.children ?? [])]) {
        if (component.dyn) hooks.decorateComponent(component, doc.querySelector(`[data-question-id="${component.question_id}"]`)!);
      }
    }
  }
  decorate();
  return { doc, originalInputs, parts, style, initialCss, decorate,
    hide(block: MiniNode, hidden: boolean) { block.hidden = hidden; listeners.get(block)?.(); } };
}

it("keeps classic markup and pack selection for absent and empty settings", () => {
  for (const value of [undefined, {}]) {
    const nodes = [questions(value), contact(value)];
    expect(render(nodes)).toBe(classic);
    expect(usesDynamic(config(nodes))).toBe(false);
    expect(packsFor(config(nodes))).toEqual({ first: [], later: [] });
    // An unrelated setting can load this same pack in the same document.
    const unrelated: LeadgenComponentNode = { type: "DateQuestion", question_id: "date", internal_field: "date",
      props: { dyn: { messages: { if_not_answered: "Choose a date." } } } };
    const { doc, style, initialCss } = visit([...nodes, unrelated]);
    expect(style.textContent).toBe(initialCss);
    expect(style.textContent).not.toContain("data-l1-group-look");
    expect(doc.querySelector("[data-l1-group-look], [data-l1-line-before]")).toBeNull();
  }
});

it("validates and projects each Look only for its own group and preserves an explicit divider choice", () => {
  for (const look of ["label_left_right", "label_above", "two_per_row", "labels_inside", "underline"]) {
    for (const [node, valid] of [
      [questions({ look }), ["label_left_right", "label_above", "two_per_row"].includes(look)],
      [contact({ look }), ["label_above", "labels_inside", "underline"].includes(look)],
    ] as const) {
      const errors = validateSectionContent({ components: [node] }).errors;
      const projected = projectSectionComponents([node]).find(p => p.question_id === node.question_id);
      if (valid) {
        expect(errors).toEqual([]);
        expect(projected?.dyn?.group_look).toEqual({ look });
        expect(packsFor(config([node])).first).toContain("l1-inputs");
      } else {
        expect(errors).toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.group_look.look" }));
        expect(projected?.dyn).toBeUndefined();
      }
    }
  }
  for (const enabled of [true, false]) {
    const group = { line_between_questions: enabled };
    expect(validateSectionContent({ components: [questions(group)] }).errors).toEqual([]);
    expect(projectSectionComponents([questions(group)])[0]!.dyn?.group_look).toEqual(group);
    expect(validateSectionContent({ components: [contact(group)] }).errors[0]?.path).toBe("components[0].props.dyn.group_look.line_between_questions");
  }
});

it("rejects malformed settings and refuses the group on an individual question", () => {
  for (const [value, suffix] of [[null, ""], ["underline", ""], [{ look: "sideways" }, ".look"],
    [{ line_between_questions: 1 }, ".line_between_questions"], [{ colour: "red" }, ".colour"]] as const) {
    const node = questions(value);
    expect(validateSectionContent({ components: [node] }).errors[0]?.path).toBe("components[0].props.dyn.group_look" + suffix);
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
  const leaf = { ...contact().children![1]!, props: settings({ look: "underline" }) };
  expect(validateSectionContent({ components: [leaf] }).errors[0]?.code).toBe("unknown_dynamic_option");
});

it.each(["label_left_right", "label_above", "two_per_row"])("lays out the rendered question blocks for %s", look => {
  const { doc, style } = visit([questions({ look })]);
  const grid = doc.querySelector(".lg-qgrid")!;
  const blocks = grid.querySelectorAll(".lg-qgrid-q");
  expect(grid.getAttribute("data-l1-group-look")).toBe(look);
  expect(blocks).toHaveLength(3);
  expect(blocks[1]!.getAttribute("data-lg-node")).toBe("rooms");
  expect(grid.querySelector("[data-l1-line-before]")).toBeNull();
  const labels = blocks.map(block => block.querySelector(".lg-label")!);
  expect(labels.map(label => label.textContent)).toEqual(["Do you rent?", "How many rooms?", "Your town"]);
  expect(labels[2]!.parentNode!.classList.contains("lg-field-boxed")).toBe(true);
  for (const label of labels) expect(label.parentNode!.classList.contains("l1-question-fields")).toBe(look === "label_left_right");
  if (look === "label_left_right") {
    expect(style.textContent).toMatch(/@media\s*\(min-width:\s*390px\)\s*\{\s*\.l1-question-fields:not\(\[hidden\]\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,/);
  } else if (look === "two_per_row") {
    expect(style.textContent).toMatch(/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(style.textContent).toMatch(/@container l1-questions\s*\(min-width:[^)]+\)\s*\{[^}]*grid-column:\s*auto/);
  }
});

it.each([false, true])("draws one border between visible questions as show-when toggles, placed rows %s", placed => {
  const node = questions({ look: placed ? "two_per_row" : "label_above", line_between_questions: true });
  if (placed) for (const child of node.children!.slice(0, 2)) child.layout = { row: "pair" };
  const { doc, hide, style } = visit([node]);
  const blocks = doc.querySelectorAll(".lg-qgrid-q");
  const lines = () => blocks.map(q => q.getAttribute("data-l1-line-before"));
  const next = placed ? "column" : "row";
  expect(lines()).toEqual([null, next, "row"]);
  hide(blocks[1]!, true);
  expect(lines()).toEqual([null, null, next]);
  hide(blocks[0]!, true);
  expect(lines()).toEqual([null, null, null]);
  hide(blocks[1]!, false);
  expect(lines()).toEqual([null, null, next]);
  expect(blocks[1]!.hasAttribute("hidden")).toBe(false);
  expect(style.textContent).toMatch(/border-block-start:\s*1px solid var\(--lg-dyn-role-border/);
  expect(visit([questions({ line_between_questions: false })]).doc.querySelector("[data-l1-line-before]")).toBeNull();
});

it.each(["label_above", "labels_inside", "underline"])("applies Contact %s to the original name, email and phone inputs", look => {
  const { doc, originalInputs, parts, style, decorate } = visit([contact({ look })]);
  const stack = doc.querySelector(".lg-stack")!;
  expect(stack.getAttribute("data-l1-group-look")).toBe(look);
  const sheet = style.textContent;
  decorate();
  expect(doc.querySelectorAll("style")).toHaveLength(1);
  expect(style.textContent).toBe(sheet);
  expect(stack.querySelectorAll("input[data-lg-input]")).toEqual(originalInputs);
  expect(originalInputs).toHaveLength(4);
  const email = originalInputs[2]!, phone = originalInputs[3]!;
  expect(email.getAttribute("placeholder")).toBe("you@example.com");
  expect(phone.getAttribute("placeholder")).toBe("(___) ___-____");
  expect(email.hasAttribute("required")).toBe(true);
  if (look === "underline") {
    for (const input of originalInputs) expect(input.classList.contains("l1-contact-underline")).toBe(true);
    expect(sheet).toMatch(/\.lg-input\.l1-contact-underline\s*\{[^}]*border-width:\s*0 0 1px/);
  } else {
    const labels = stack.querySelectorAll(".lg-label");
    expect(labels.map(label => label.textContent)).toEqual(["Given name", "Family name", "Work email", "Phone"]);
    expect(labels[3]!.getAttribute("for")).toBe(phone.id);
    for (const label of labels) expect(label.parentNode!.classList.contains("l1-contact-inside")).toBe(look === "labels_inside");
    if (look === "labels_inside") {
      expect(originalInputs[0]!.hasAttribute("placeholder")).toBe(true);
      expect(sheet).toMatch(/\.l1-contact-inside\s*>\s*\.lg-label\s*\{[^}]*font-size:\s*\.75em/);
      expect(sheet).toMatch(/:has\(input:placeholder-shown:not\(:focus\)\)\s*>\s*\.lg-label/);
    }
  }
  const emailPart = parts.find(p => p.question_id === "email")!;
  const deliveries: string[] = [];
  doc.addEventListener("input", e => deliveries.push(e.target.getAttribute("data-lg-field") + "=" + e.target.value));
  expect(validateValue(emailPart, email.value, true)[0]?.code).toBe("required");
  email.value = "invalid";
  email.fire("input");
  expect(validateValue(emailPart, email.value, true)[0]?.code).toBe("email_format");
  email.value = "a@example.com";
  email.fire("input");
  expect(validateValue(emailPart, email.value, true)).toEqual([]);
  expect(deliveries).toEqual(["work_email=invalid", "work_email=a@example.com"]);
  expect(stack.querySelectorAll(".lg-label").map(l => l.textContent)).toContain("Work email");
});

it("limits a Contact look to the keyed Stack's own fields", () => {
  const nested = contact();
  nested.question_id = "plain";
  const outer: LeadgenComponentNode = { type: "Stack", question_id: "styled", props: settings({ look: "underline" }),
    children: [{ type: "EmailInputQuestion", question_id: "other", internal_field: "other" }, nested, questions()] };
  const { doc } = visit([outer]);
  expect(doc.querySelectorAll(".l1-contact-underline").map(input => input.getAttribute("data-lg-field"))).toEqual(["other"]);
  expect(doc.querySelector('[data-question-id="plain"]')!.getAttribute("data-l1-group-look")).toBeNull();
  expect(doc.querySelector(".lg-qgrid")!.getAttribute("data-l1-group-look")).toBeNull();
});
