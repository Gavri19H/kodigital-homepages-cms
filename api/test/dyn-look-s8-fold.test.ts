import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const { collapsibleHooks } = await vi.importActual<{
  collapsibleHooks: { decorateComponent(part: object, element: MiniNode): void };
}>("../src/public/leadgen/dynamic/l3/client/collapsible");

beforeAll(() => registerDynamicLanes([l3]));
afterAll(__resetDynamicRegistryForTests);

function text(id: string, words: string, props: Record<string, unknown> = {}): Part {
  return { type: "TextBlock", question_id: id, props: { role: "body", text: words, ...props } };
}

// Render a stored part with the real renderer, then run the visitor fold on it.
function draw(part: Part) {
  const document = miniDocument("<html><head></head><body>" + renderComponent(part, getFunnelDesign(null)) + "</body></html>");
  Object.assign(document, { createElementNS: (_ns: string, tag: string) => document.createElement(tag) });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", {
    __LG_DYN__: { emit() {} }, matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const root = document.querySelector(`[data-question-id="${part.question_id}"]`)!;
  collapsibleHooks.decorateComponent(toPublicComponent(part), root);
  return { root };
}

// Hidden means the answer sits inside a closed fold body.
function answerHidden(root: MiniNode, words: string): boolean {
  const answer = root.querySelectorAll("[data-component-type]").find(node => node.textContent === words)!;
  return answer.closest("[hidden]") !== null;
}

describe("a collapsible Stack whose direct children are a question part and an answer part", () => {
  afterAll(() => vi.unstubAllGlobals());
  const faq = (id: string, q: string, a: string): Part => ({
    type: "Stack", question_id: id, props: { dyn: { show_as: { mode: "collapsible" } } } as Part["props"],
    children: [text(id + "_q", q, { text_look: { weight: "bold" } }), text(id + "_a", a)],
  });

  it("starts closed and toggles on tap", () => {
    const { root } = draw(faq("q_faq_one", "How long is each session?", "About twenty minutes a day."));
    const button = root.querySelector("[data-lg-fold-toggle]");
    expect(button).not.toBeNull();
    expect(button!.textContent).toContain("How long is each session?");
    expect(answerHidden(root, "About twenty minutes a day.")).toBe(true);
    button!.click();
    expect(button!.getAttribute("aria-expanded")).toBe("true");
    expect(answerHidden(root, "About twenty minutes a day.")).toBe(false);
    button!.click();
    expect(button!.getAttribute("aria-expanded")).toBe("false");
    expect(answerHidden(root, "About twenty minutes a day.")).toBe(true);
  });

  it("builds exactly one fold for the pair", () => {
    const { root } = draw(faq("q_faq_two", "Do I need equipment?", "No, a small space is enough."));
    expect(root.querySelectorAll("[data-lg-fold-toggle]")).toHaveLength(1);
    expect(root.querySelectorAll("[data-lg-fold-body]")).toHaveLength(1);
  });
});

describe("the existing shape is unchanged", () => {
  afterAll(() => vi.unstubAllGlobals());
  it("a collapsible Card of question/answer Stacks still gives one fold per Stack", () => {
    const item = (id: string, q: string, a: string): Part => ({ type: "Stack", question_id: id, children: [text(id + "_q", q), text(id + "_a", a)] });
    const card: Part = {
      type: "CardPanel", question_id: "q_faq_card", props: { dyn: { show_as: { mode: "collapsible" } } } as Part["props"],
      children: [item("q_i1", "First?", "One."), item("q_i2", "Second?", "Two.")],
    };
    const { root } = draw(card);
    expect(root.children).toHaveLength(2);
    expect(root.querySelectorAll("[data-lg-fold-toggle]")).toHaveLength(2);
    root.children.forEach(row => expect(row.querySelector("[data-lg-fold-body]")!.hidden).toBe(true));
    expect(answerHidden(root, "One.")).toBe(true);
    root.children[0]!.querySelector("[data-lg-fold-toggle]")!.click();
    expect(answerHidden(root, "One.")).toBe(false);
    expect(answerHidden(root, "Two.")).toBe(true);
  });
});
