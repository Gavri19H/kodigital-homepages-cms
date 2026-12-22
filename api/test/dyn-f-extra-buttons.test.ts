import { describe, expect, it, onTestFinished } from "vitest";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import {
  renderContinueButton,
  renderSectionComponents,
  renderSectionComponentsVisible,
  type LeadgenSectionRenderCtx,
} from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { __resetDynamicRegistryForTests, registerDynOptionGroup } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const question: LeadgenComponentNode = {
  type: "TwoButtonYesNo", question_id: "ready", question_key: "ready", internal_field: "ready", answer_type: "boolean",
};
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

  it.each(["inside_unit", "below_unit"] as const)("keeps the action on auto-advance with %s placement", placement => {
    const ctx: LeadgenSectionRenderCtx = { ...inside, continue_placement: placement, continue_mode: "auto_advance" };
    const action = { ...extra, props: { ...extra.props, dyn: { button_action: { do: "skip" } } } };
    const nodes = [question, primary, action];
    const html = renderSectionComponents(nodes, design, ctx);
    const doc = parseHtml(html);
    expect(doc.querySelectorAll("button[data-lg-continue]").map(button => button.getAttribute("data-question-id")))
      .toEqual([action.question_id]);
    expect(doc.querySelector("button[data-lg-dyn-button] .lg-btn-label")?.textContent).toBe("Skip this question");
    expect(doc.querySelector(".lg-continue-slot")).toBeNull();
    expect(renderSectionComponents([question, action], design, ctx)).toBe(html);
    expect(renderSectionComponentsVisible(nodes, design, new Set(nodes.map(node => node.question_id)), ctx)).toBe(html);
    expect(renderSectionComponents([question, primary], design, ctx)).toBe(renderSectionComponents([question], design, ctx));
  });

  it("warns on save and activation only for a second plain Continue", async () => {
    registerDynOptionGroup({
      lane: "f", key: "action", forTypes: ["ContinueButton"], packs: [],
      validate: () => [], project: value => value,
    });
    onTestFinished(__resetDynamicRegistryForTests);
    const db = createDb("0084");
    onTestFinished(() => db.close());
    const api = "/api/admin/leadgen";
    async function saveSection(name: string, children: LeadgenComponentNode[]) {
      const result = await call(db, "POST", api + "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
        content_json: { components: [question, primary, { type: "Stack", question_id: "actions", children }] },
      });
      expect(result.status, JSON.stringify(result.json)).toBe(201);
      return result.json;
    }
    const actionSection = await saveSection("Continue and skip", [skip]);
    const duplicateSection = await saveSection("Two plain buttons and skip", [skip, { ...primary, question_id: "next" }]);
    expect(actionSection.problems).toEqual([]);
    expect(duplicateSection.problems).toEqual([{
      path: "components[2].children[1]", scope: "component", severity: "warning",
      message: "This Section has more than one Continue button — only the first one is shown. Remove the extra ones.",
    }]);

    const quote = await call(db, "POST", api + "/quotes", {
      quote_name: "Button actions", activity: "quote_funnel", verticals: ["life"],
    });
    expect(quote.status).toBe(201);
    const [funnel] = quote.json.funnels as [{ id: number; variants: [{ id: number }] }];
    await markNewerEngine(db, funnel.id); // CR-S2-8: a button action (the lane option group "action") is a newer-engine feature
    const frame = await call(db, "PUT", `${api}/funnels/${funnel.id}/frame`, {
      frame_config_json: { version: 1, template: "centered" },
    });
    expect(frame.status).toBe(200);
    const variant = await call(db, "PUT", `${api}/variants/${funnel.variants[0].id}`, {
      sections: [actionSection, duplicateSection].map(section => ({ section_id: section.id })),
    });
    expect(variant.status).toBe(200);
    const activation = await call(db, "GET", `${api}/quotes/${quote.json.id}/activation`);
    expect(activation.status).toBe(200);
    const { problems } = activation.json.activation_preflight as QuoteActivationPreflight;
    expect(problems.filter(problem => problem.path.endsWith(".continue"))).toMatchObject([{
      path: `section.${duplicateSection.public_id}.continue`, scope: "section", severity: "warning",
      message: "Section 2 has more than one Continue button — only the first is shown.",
    }]);
  });
});
