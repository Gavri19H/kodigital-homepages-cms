import { describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import {
  renderContinueButton,
  renderSectionComponents,
  renderSectionComponentsVisible,
  type LeadgenSectionRenderCtx,
} from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { parseHtml } from "./helpers/mini-dom";

const primary: LeadgenComponentNode = {
  type: "ContinueButton", question_id: "continue", props: { label: "Continue" },
};
const extra: LeadgenComponentNode = {
  type: "ContinueButton", question_id: "skip", props: { label: "Skip this question", loadingLabel: "Skipping…" },
};
const skip: LeadgenComponentNode = {
  ...extra, props: { ...extra.props, dyn: { action: { kind: "skip" } } },
};
const inside: LeadgenSectionRenderCtx = {
  headline_text: "", subheadline_text: null, continue_placement: "inside_unit",
  design_overrides: { palette: { button_primary_bg: "accent" } },
};

describe("additional ContinueButton actions", () => {
  it.each([
    ["absent", {}],
    ["empty", { dyn: {} }],
    ["null", { dyn: null }],
    ["a string", { dyn: "skip" }],
    ["an array", { dyn: ["skip"] }],
  ] as const)("preserves the section HTML when the extra button's options are %s", (_, options) => {
    const duplicate = { ...extra, props: { ...extra.props, ...options } };
    expect(renderSectionComponents([primary, duplicate], design, inside))
      .toBe(renderSectionComponents([primary], design, inside));
  });

  it("marks only the extra button and preserves both buttons' preset markup and order", () => {
    const html = renderSectionComponents([primary, skip], design, inside);
    const marked = parseHtml(html).querySelectorAll("button[data-lg-dyn-button]");
    expect(marked.map(button => button.getAttribute("data-question-id"))).toEqual([skip.question_id]);
    const buttons = renderContinueButton(primary, design, inside) + renderContinueButton(skip, design, inside);
    expect(html.replace(" data-lg-dyn-button", "")).toBe(`<div class="lg-question-card">${buttons}</div>`);
  });

  it("keeps the first button's markup when it has dynamic options", () => {
    expect(renderSectionComponents([skip], design, inside)).toBe(renderSectionComponents([extra], design, inside));
  });

  it("keeps a nested action in place when the primary button moves below the unit", () => {
    const stack: LeadgenComponentNode = { type: "Stack", question_id: "actions", children: [skip] };
    const nodes = [primary, stack];
    const below: LeadgenSectionRenderCtx = { ...inside, continue_placement: "below_unit" };
    const html = renderSectionComponents(nodes, design, below);
    const doc = parseHtml(html);
    expect(doc.querySelector(".lg-stack button[data-lg-dyn-button]")?.getAttribute("data-question-id")).toBe(skip.question_id);
    expect(doc.querySelector(".lg-continue-slot button")?.getAttribute("data-question-id")).toBe(primary.question_id);
    const visible = new Set([primary.question_id, skip.question_id]);
    expect(renderSectionComponentsVisible(nodes, design, visible, below)).toBe(html);
  });

  it.each(["inside_unit", "below_unit"] as const)("suppresses both buttons on auto-advance with %s placement", placement => {
    const question: LeadgenComponentNode = {
      type: "TwoButtonYesNo", question_id: "ready", internal_field: "ready", answer_type: "boolean",
    };
    const ctx: LeadgenSectionRenderCtx = { ...inside, continue_placement: placement, continue_mode: "auto_advance" };
    const html = renderSectionComponents([question, primary, skip], design, ctx);
    expect(html).toBe(renderSectionComponents([question], design, ctx));
    expect(html).not.toContain("data-lg-continue");
  });
});
