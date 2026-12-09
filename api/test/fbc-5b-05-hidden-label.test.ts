import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { MiniNode, parseHtml } from "./helpers/mini-dom";

const { applyComponentVisibility, showPageSections } = await vi.importActual<{
  applyComponentVisibility(section: MiniNode, changes: { question_id: string; visible: boolean }[]): void;
  showPageSections(root: MiniNode, indices: number[]): MiniNode[];
}>("../src/public/leadgen/runtime/render");

beforeEach(() => { vi.stubGlobal("__LG_DYN__", true); });
afterEach(() => { vi.unstubAllGlobals(); });

const showIf = { when: "more", op: "eq", value: "yes" } as const;
const choices = [
  { label: "One", value: "one", analytics_id: "one" },
  { label: "Two", value: "two", analytics_id: "two" },
];
const shapes: Pick<LeadgenComponentNode, "type" | "props" | "choices">[] = [
  { type: "FreeTextQuestion", props: { icon: "map-pin" } },
  { type: "NumberInputQuestion" }, { type: "DateQuestion" }, { type: "EmailInputQuestion" },
  { type: "CurrencyInputQuestion" }, { type: "TwoButtonYesNo" },
  { type: "ButtonAnswerGroup", choices }, { type: "IconCardAnswerGrid", choices },
  { type: "MultiChoiceCardGroup", choices }, { type: "DropdownQuestion", choices },
  { type: "SearchableDropdownQuestion", choices },
];

function render(...parts: LeadgenComponentNode[]): MiniNode {
  const root = parseHtml(renderSectionComponents(parts, getFunnelDesign()));
  for (const child of root.all()) {
    child.style.display = /(?:^|;)\s*display:\s*([^;]+)/.exec(child.getAttribute("style") ?? "")?.[1] ?? "";
  }
  return root;
}

function visibleCaptions(root: MiniNode): string[] {
  return root.querySelectorAll(".lg-label,.lg-field-help").filter(caption => {
    for (let node: MiniNode | null = caption; node; node = node.parentNode) {
      // Inline display takes precedence over the theme's [hidden] display rule.
      if (node.style.display === "none" || (node.hidden && !node.style.display)) return false;
    }
    return true;
  }).map(caption => caption.textContent);
}

function setVisible(root: MiniNode, question_id: string, visible: boolean): void {
  // The mini DOM exposes child lists. Supply the browser's sibling links over the same tree.
  for (const parent of [root, ...root.all()]) {
    parent.children.forEach((child, i, siblings) => Object.assign(child, {
      previousElementSibling: siblings[i - 1] ?? null, nextElementSibling: siblings[i + 1] ?? null,
    }));
  }
  applyComponentVisibility(root, [{ question_id, visible }]);
}

it.each(shapes)("$type hides and restores its label, helper and control", shape => {
  const root = render({
    ...shape, question_id: "details", internal_field: "details", conditional: showIf,
    props: { ...shape.props, label: "Details", helper: "Tell us more" },
  });
  const control = root.querySelector('[data-lg-question="details"]')!;
  const captions = ["Details", "Tell us more"];
  expect(visibleCaptions(root)).toEqual(captions);
  setVisible(root, "details", false);
  expect(control.hidden).toBe(true);
  expect(visibleCaptions(root)).toEqual([]);
  setVisible(root, "details", true);
  expect(control.hidden).toBe(false);
  expect(visibleCaptions(root)).toEqual(captions);
  expect(root.querySelector('[data-lg-error-for="details"]')!.hidden).toBe(true);
});

it("keeps adjacent questions independent when the first or last question changes", () => {
  const root = render(
    { type: "TwoButtonYesNo", question_id: "first", conditional: showIf, props: { label: "First?", helper: "First hint" } },
    { type: "CurrencyInputQuestion", question_id: "last", conditional: showIf, props: { label: "Amount", helper: "Last hint" } },
  );
  setVisible(root, "first", false);
  expect(visibleCaptions(root)).toEqual(["Amount", "Last hint"]);
  setVisible(root, "last", false);
  setVisible(root, "first", true);
  expect(visibleCaptions(root)).toEqual(["First?", "First hint"]);
  setVisible(root, "last", true);
  expect(visibleCaptions(root)).toEqual(["First?", "First hint", "Amount", "Last hint"]);
});

it("keeps a choice's captions associated when its units switch and inline feedback are mounted", () => {
  const root = render({ type: "ButtonAnswerGroup", question_id: "weight", choices, conditional: showIf,
    props: { label: "Weight", helper: "Pick a range" } });
  const group = root.querySelector('[data-lg-question="weight"]')!;
  const helper = root.querySelector(".lg-field-help")!;
  // units.mountChoice inserts its switch before the group. after-answer.showToast inserts after it.
  const units = new MiniNode("div");
  units.setAttribute("data-l2-choice-units", "");
  const toast = new MiniNode("div");
  toast.setAttribute("data-l2-toast", "inline");
  const parent = group.parentNode!;
  for (const node of [units, group, toast, helper]) parent.appendChild(node);

  setVisible(root, "weight", false);
  expect(visibleCaptions(root)).toEqual([]);
  setVisible(root, "weight", true);
  expect(visibleCaptions(root)).toEqual(["Weight", "Pick a range"]);
});

it("hides an unlabelled dropdown's helper beside a bare select and leaves the next label alone", () => {
  const root = render(
    { type: "DropdownQuestion", question_id: "pick", internal_field: "pick", choices, conditional: showIf,
      props: { helper_text: "Choose one" } },
    { type: "TwoButtonYesNo", question_id: "next", props: { label: "Another?" } },
    { type: "ValidationError", question_id: "error", internal_field: "pick" },
  );
  expect(root.querySelector('[data-lg-question="pick"]')!.closest(".lg-field-boxed")).toBeNull();
  setVisible(root, "pick", false);
  expect(visibleCaptions(root)).toEqual(["Another?"]);
  setVisible(root, "pick", true);
  expect(visibleCaptions(root)).toEqual(["Choose one", "Another?"]);
});

it("keeps the Question grid child wrapper as the single hide target", () => {
  const root = render({ type: "QuestionGrid", question_id: "grid", children: [
    { type: "TwoButtonYesNo", question_id: "child", internal_field: "child", conditional: showIf,
      props: { label: "Child?", helper: "Child hint" } },
    { type: "FreeTextQuestion", question_id: "sibling", props: { label: "Sibling" } },
  ] });
  const wrapper = root.querySelector('[data-lg-node="child"]')!;
  setVisible(root, "child", false);
  expect(wrapper.hidden).toBe(true);
  expect(wrapper.querySelector('[data-lg-question="child"]')!.hidden).toBe(false);
  expect(wrapper.querySelector(".lg-label")!.hidden).toBe(false);
  expect(visibleCaptions(root)).toEqual(["Sibling"]);
  setVisible(root, "child", true);
  expect(visibleCaptions(root)).toEqual(["Child?", "Child hint", "Sibling"]);
});

it("preserves the section visibility callback and the hidden question across section visits", () => {
  const section = new MiniNode("section");
  section.setAttribute("data-lg-section", "");
  section.setAttribute("data-lg-index", "0");
  section.appendChild(render({ type: "FreeTextQuestion", question_id: "text", conditional: showIf,
    props: { label: "A detail", helper: "A hint" } }).firstChild!);
  const root = new MiniNode("main");
  root.appendChild(section);
  const lgShow = vi.fn();
  Object.assign(section, { lgShow });
  setVisible(section, "text", false);
  showPageSections(root, []);
  showPageSections(root, [0]);
  expect(lgShow.mock.calls).toEqual([[false], [true]]);
  expect(visibleCaptions(root)).toEqual([]);
  setVisible(section, "text", true);
  expect(visibleCaptions(root)).toEqual(["A detail", "A hint"]);
});
