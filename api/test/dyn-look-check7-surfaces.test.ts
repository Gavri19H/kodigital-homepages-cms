import { expect, it } from "vitest";
import { ADD_PART_TYPES, ANSWER_TOAST_TYPES } from "../src/admin/leadgen/studio/add-part";
import { type LeadgenComponentNode, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { planAfterAnswer } from "../src/public/leadgen/dynamic/l2/shared/after-answer-plan";
import type { AfterAnswer } from "../src/public/leadgen/dynamic/l2/shared/types";
import type { OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, renderPricedCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { pickedProduct, shownPlans } from "../src/public/leadgen/dynamic/l9/product-picks";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { parts } from "./helpers/dyn-look-check7-surfaces";

function surface(id: string, serial = 1) {
  const node = makePart(id, serial);
  parts[id]!(node);
  return node;
}

function draw(node: Record<string, unknown>) {
  return renderSectionComponents([node as LeadgenComponentNode], defaultFunnelDesign);
}

it("validates all 16 Studio surfaces with their stored children and tile defaults", () => {
  const ids = [
    "picture", "beforeafter", "divider", "card", "group", "columns", "grid", "slides", "foldout", "sticky",
    "reviews", "scratch", "plan-cards", "checkout", "addon-offer", "get-app",
  ].map(name => `part-${name}`);
  expect(Object.keys(parts).sort()).toEqual(ids.sort());
  const components = ids.map((id, serial) => {
    const node = makePart(id, serial);
    const tile = ADD_PART_TYPES[id]!;
    expect(node.type, id).toBe(tile.type);
    if (tile.defaultProps) expect(node.props, id).toMatchObject(tile.defaultProps);
    parts[id]!(node);
    expect(node.type, id).toBe(tile.type);
    expect(validateSectionContent({ components: [node] }, "button").errors, id).toEqual([]);
    return node;
  });
  expect(validateSectionContent({ components }, "button").errors).toEqual([]);
});

it("draws container children, a heading and body inside an unshifted panel, and two review cards", () => {
  for (const id of ["card", "group", "columns", "grid", "slides", "foldout", "sticky", "scratch"]) {
    const node = surface(`part-${id}`);
    expect(node.children, id).toHaveLength(2);
    const html = draw(node);
    for (const child of node.children as LeadgenComponentNode[]) {
      expect(html, id).toContain(`data-question-id="${child.question_id}"`);
    }
  }
  const panel = surface("part-card");
  expect(panel).not.toHaveProperty("props.dyn.pull_up");
  expect(draw(panel)).toMatch(/class="lg-card-panel".*<h2 class="lg-text-heading"[^>]*>[^<]+<\/h2>.*<p class="lg-text-body"[^>]*>[^<]+<\/p>/s);
  const reviews = draw(surface("part-reviews"));
  expect(reviews.match(/<figure data-lg-review-card style=/g)).toHaveLength(2);
  expect(reviews.match(/<blockquote data-lg-review-text[^>]*>[^<]+<\/blockquote>/g)).toHaveLength(2);
  expect(reviews.match(/<figcaption data-lg-review-name[^>]*>[^<]+<\/figcaption>/g)).toHaveLength(2);
});

it("draws a line divider and projects a staying toast for every answer inside the group", () => {
  const divider = surface("part-divider");
  expect(divider).toMatchObject({ type: "Spacer", props: { variant: "line" } });
  expect(draw(divider)).toContain('class="lg-spacer lg-spacer-line"');

  const group = surface("part-group") as LeadgenComponentNode;
  expect(validateSectionContent({ components: [group] }, "button").errors).toEqual([]);
  const question = group.children!.find(child => ANSWER_TOAST_TYPES.includes(child.type))!;
  const projected = projectSectionComponents([group]).find(child => child.question_id === question.question_id)!;
  expect(projected.internal_field).toBeTruthy();
  expect(projected.choices!.length).toBeGreaterThanOrEqual(2);
  const config = projected.dyn!.after_answer as AfterAnswer;
  expect(config.then).toBe("message_stay");
  expect(question).toHaveProperty("props.dyn.after_answer", config);
  expect(Object.keys(config.messages!).sort()).toEqual(projected.choices!.map(c => String(c.value)).sort());
  const html = draw(group);
  expect(html).toContain(`data-lg-question="${question.question_id}"`);
  expect(question.question_id).toMatch(/_toast$/);
  for (const choice of projected.choices!) {
    expect(html).toContain(`data-lg-choice="${choice.value}"`);
    expect(planAfterAnswer(config, undefined, choice.value)).toEqual({ message: { text: choice.label } });
  }
});

it("selects a badged product in plans-only, buy and one-tap Checkout drawings", () => {
  for (const id of ["part-plan-cards", "part-checkout", "part-addon-offer"]) {
    const { props } = projectCheckout(surface(id));
    const addon = id === "part-addon-offer";
    expect(props.mode).toBe(addon ? "one_tap" : "buy");
    expect(props.show.plans).toBe(true);
    expect(props.show.payment).toBe(id !== "part-plan-cards");
    expect(props.source).toHaveProperty("offer");
    const products = props.products!.map((key): OfferProduct => ({
      key, id: key, name: key, addon, kind: "one_time", regular_cents: 100, interval: { unit: "once", count: 1 },
    }));
    const plans = addon ? products : shownPlans(products, props);
    expect(plans).toHaveLength(2);
    const picked = pickedProduct(plans, props, "", undefined)!;
    expect(picked.key).toBe(props.picked_first);
    expect(picked.key).not.toBe(plans[0]!.key);
    const badge = props.items![picked.key]!.badge!;
    expect(badge).toMatch(/\S/);
    const html = renderPricedCheckout(props, {
      products: plans.map(({ key, name }) => ({ key, name, total: "1", price: "1" })),
      picked: picked.key, version: "",
    });
    if (addon) {
      expect(html).toContain(`data-l9-plan="${picked.key}" data-l9-preview-plan aria-checked="true" data-picked`);
      expect(html).toContain(`<span data-l9-badge>${badge}</span>`);
    } else {
      const card = html.split('data-l9-plan="').find((part) => part.startsWith(`${picked.key}" data-l9-preview-plan data-picked`));
      expect(card).toBeTruthy();
      expect(card).toContain(`<b data-l9-name>${props.items![picked.key]!.name}</b>`);
      expect(card).toContain(`<span data-l9-badge>${badge}</span>`);
      expect(html.match(/data-l9-preview-plan data-picked/g)).toHaveLength(1);
    }
  }
});
