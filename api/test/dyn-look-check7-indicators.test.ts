import { expect, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { type LeadgenComponentNode, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { renderTimer } from "../src/public/leadgen/dynamic/timer/render";
import { parts } from "./helpers/dyn-look-check7-indicators";
import { makePart } from "./helpers/dyn-look-check7-inputs";

function indicator(id: string, serial = 1): LeadgenComponentNode {
  const node = makePart(id, serial);
  parts[id]!(node);
  return node as LeadgenComponentNode;
}

it("validates all 14 Studio text and indicator tiles individually and together", () => {
  const ids = [
    "headline", "subheadline", "text", "highlight", "table", "iconlist", "trust", "legal",
    "loading-steps", "rating", "timer", "in-page-progress", "plan-stages", "story",
  ].map(name => `part-${name}`);
  expect(Object.keys(parts).sort()).toEqual(ids.sort());
  const components = ids.map((id, serial) => {
    const node = indicator(id, serial);
    const tile = ADD_PART_TYPES[id]!;
    expect(node.type, id).toBe(tile.type);
    if (tile.defaultProps) expect(node.props, id).toMatchObject(tile.defaultProps);
    expect(validateSectionContent({ components: [node] }, "button").errors, id).toEqual([]);
    return node;
  });
  expect(validateSectionContent({ components }, "button").errors).toEqual([]);
  const html = renderSectionComponents(components, defaultFunnelDesign, {
    headline_text: "Sample headline", subheadline_text: "Sample subheadline",
  });
  expect(html).toContain(">Sample headline</h1>");
  expect(html).toContain(">Sample subheadline</p>");
  expect(html).toMatch(/<td>[^<]+<\/td>/);
  expect(html).toMatch(/class="lg-trustbar-text">[^<]+<\/span>/);
});

it("draws highlighted words alongside ordinary body text, a separate icon list and theme-coloured legal copy", () => {
  const body = indicator("part-text");
  const { text, dyn } = body.props as { text: string; dyn: { highlight: { words: string[] } } };
  const phrase = dyn.highlight.words[0]!;
  expect(phrase).toMatch(/\S/);
  expect(text).toContain(phrase);
  expect(text.replace(phrase, "")).toMatch(/[a-z]/i);
  expect(body.design_overrides?.featureColor).toBeUndefined();
  const html = renderSectionComponents([body], defaultFunnelDesign);
  expect(html).toMatch(/<p class="lg-text-body"[^>]*>[^<]*[a-z][^<]*<strong class="lg-text-hl"/i);
  expect(html).toContain(`>${phrase}</strong>`);

  const list = indicator("part-iconlist");
  expect(list.props?.dyn).toHaveProperty("icon_list");
  expect(renderSectionComponents([list], defaultFunnelDesign)).toContain('role="listitem"');

  const legal = indicator("part-legal");
  expect(legal.props?.html).toMatch(/\S/);
  expect(legal.design_overrides?.featureColor).toBeUndefined();
  const { helperColor } = defaultFunnelDesign.validation;
  expect(renderSectionComponents([legal], defaultFunnelDesign)).toContain(`style="color:${helperColor}">${legal.props!.html}</div>`);
});

it("supplies drawable numbers, stars, timer digits and labelled stages", () => {
  const draw = (id: string) => renderSectionComponents([indicator(id)], defaultFunnelDesign);
  expect(draw("part-highlight")).toMatch(/<span data-hl-value>\d+<\/span>/);
  expect(draw("part-rating")).toContain('data-lg-rating-star="full"');

  // The timer stores a reference. Supply its Values definition without starting a clock.
  const timer = indicator("part-timer");
  expect(toPublicComponent(timer)).toMatchObject({ props: { timer_id: "t1" } });
  expect(renderTimer(timer, [{ id: "t1", seconds: 125 }])).toContain('aria-label="02:05"');

  expect(draw("part-loading-steps").match(/data-lg-step-label[^>]*>[^<]+<\/span>/g)).toHaveLength(2);
  expect(draw("part-plan-stages").match(/data-lg-plan-stage><h3>[^<]+<\/h3><p>[^<]+<\/p>/g)).toHaveLength(2);
  expect(draw("part-story").match(/data-lg-story-text[^>]*>[^<]+<\/p>/g)).toHaveLength(2);
  const progress = indicator("part-in-page-progress");
  expect(renderSectionComponents([progress], defaultFunnelDesign)).toContain("data-lg-inpage-progress");
  expect(toPublicComponent(progress)).toMatchObject({
    props: { current_step_from: "fixed", current: 2, step_names: Array(3).fill(expect.stringMatching(/\S/)) },
  });
});
