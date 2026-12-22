import { expect, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { collectKnownAnswerFields, type LeadgenComponentNode, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { evaluateComponents } from "../src/public/leadgen/runtime/dependencies";
import { REQUIRED_MSG, validateSection } from "../src/public/leadgen/runtime/validation";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { makePart, parts } from "./helpers/dyn-look-check7-inputs";

function input(id: string, serial: number): LeadgenComponentNode {
  const node = makePart(id, serial);
  parts[id]!(node);
  expect(validateSectionContent({ components: [node] }, "button").errors, id).toEqual([]);
  return node as LeadgenComponentNode;
}

it("builds valid section content for each of the 20 Studio input tiles", () => {
  const ids = [
    "button", "choice", "picture-answers", "multi-select", "yes-no", "dropdown", "number", "slider",
    "date", "email", "phone", "name", "address", "zip", "free-text", "amount", "car", "tick-box",
    "question-group", "contact",
  ].map(name => `part-${name}`);
  expect(Object.keys(parts).sort()).toEqual(ids.sort());
  const components = ids.map((id, serial) => {
    const tile = ADD_PART_TYPES[id]!;
    const node = input(id, serial);
    expect(node.type, id).toBe(tile.type);
    expect(node.children?.map(child => child.type), id).toEqual(tile.childTypes);
    if (tile.defaultProps) expect(node.props, id).toMatchObject(tile.defaultProps);
    return node;
  });
  expect(validateSectionContent({ components }, "button").errors).toEqual([]);
});

it("isolates nested children, choices and tile options and assigns stable, disjoint answer keys", () => {
  const contact = input("part-contact", 1);
  const copy = input("part-contact", 1);
  expect(copy).toEqual(contact);
  contact.children![1]!.required = true;
  expect(copy.children![1]!.required).toBe(false);
  expect(input("part-contact", 1)).toEqual(copy);

  const choice = input("part-choice", 2);
  choice.choices![0]!.label = "Changed";
  const options = choice.props!.dyn as Record<string, unknown>;
  (options.choice_look as Record<string, unknown>).look = "pills";
  expect(input("part-choice", 2).choices![0]!.label).not.toBe("Changed");
  expect(ADD_PART_TYPES["part-choice"]!.defaultProps).toEqual({ dyn: { choice_look: { look: "list_circles" } } });
  expect(makePart("part-choice", 2).props).toEqual(ADD_PART_TYPES["part-choice"]!.defaultProps);

  const ids = ["part-contact", "part-question-group", "part-name", "part-address"];
  const nodes = [...ids, ...ids].map(input);
  const questionIds = nodes.flatMap(node => [node.question_id, ...(node.children ?? []).map(child => child.question_id)]);
  expect(new Set(questionIds).size).toBe(questionIds.length);
  const keys = nodes.flatMap(node => [...collectKnownAnswerFields([node])]);
  expect(new Set(keys).size).toBe(keys.length);
  expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
  expect(makePart("part-headline", 0)).toMatchObject({ type: "QuestionHeadline", bind: "section_headline" });
  expect(makePart("part-subheadline", 1)).toMatchObject({ type: "Subheadline", bind: "section_subheadline" });
});

it("renders a movable range and projects both number and choice unit switches", () => {
  const slider = input("part-slider", 1);
  expect(slider.type).toBe("NumberRangeQuestion");
  const range = renderSectionComponents([slider], defaultFunnelDesign);
  expect(range).toContain('class="lg-range-track"');
  expect(range).toMatch(/<input [^>]*type="range"[^>]*min="0" max="100" step="1" value="50"/);

  const number = input("part-number", 2);
  expect(toPublicComponent(number)).toMatchObject({
    type: "NumberInputQuestion", dyn: { units: { base: "m", alt: "cm", factor: 100, start: "a" } },
  });
  const preview = withPlainMediaUrls(() => renderSectionComponents([number], defaultFunnelDesign));
  expect(preview).toContain("data-l2-units");
  expect(preview).toMatch(/<button [^>]*data-l2-unit="a"[^>]*>m<\/button>/);
  expect(preview).toMatch(/<button [^>]*data-l2-unit="b"[^>]*>cm<\/button>/);

  const choice = input("part-choice", 3);
  expect(choice.choices!.map(c => c.label)).toEqual(["1 m", "2 m"]);
  expect(toPublicComponent(choice).dyn?.choice_units).toEqual({
    pair: "custom", start: "a", custom: { a: "m", b: "cm" },
    labels: { [String(choice.choices![0]!.value)]: "100 cm", [String(choice.choices![1]!.value)]: "200 cm" },
  });
});

it("draws selectable marks and an enabled Continue with a field that fails real validation", () => {
  const multi = input("part-multi-select", 1);
  const answers = renderSectionComponents([multi], defaultFunnelDesign);
  expect(answers.match(/<button [^>]*role="checkbox"[^>]*data-lg-choice=/g)).toHaveLength(2);
  expect(answers.match(/class="lg-check-badge"/g)).toHaveLength(2);
  const pictures = input("part-picture-answers", 2);
  for (const choice of pictures.choices!) expect(choice.imageMediaId).toBe(MEDIA_PENDING_REF);
  expect(renderSectionComponents([pictures], defaultFunnelDesign)).toContain('class="lg-card-check"');

  const field = input("part-email", 3);
  const button = input("part-button", 4);
  const tick = input("part-tick-box", 5);
  expect(toPublicComponent(tick)).toMatchObject({
    internal_field: expect.any(String), dyn: { tick_box: { must_tick: true } },
    default_answer: { value: true, answer_source: "default_applied" },
  });
  const html = renderSectionComponents([field, button], defaultFunnelDesign);
  expect(html).toMatch(/<button [^>]*data-lg-continue[^>]*>/);
  expect(html).not.toMatch(/<button [^>]*(disabled|hidden|inert)/);
  expect(html).toContain('class="lg-btn-label">Continue</span>');
  expect(html).toContain(`data-lg-error-for="${field.internal_field}"`);
  const components = [toPublicComponent(field), toPublicComponent(button)];
  const visibility = evaluateComponents(components, {}).components;
  expect(validateSection(components, {}, visibility)).toEqual([{
    question_id: field.question_id, internal_field: field.internal_field, code: "required", message: REQUIRED_MSG,
  }]);
});
