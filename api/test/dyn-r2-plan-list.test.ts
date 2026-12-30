import { expect, it } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { dynamicPageCss } from "../src/public/leadgen/serve";

it.each(["place.layout", "place.layout@desktop"])("%s keeps plain plans free to wrap", key => {
  const node = { type: "Checkout", question_id: "sample", props: { plans_look: "list", show: { payment: false } },
    look: { answer_list: { [key]: "row" } } };
  const page = { sections: [{ section_public_id: "lgs_sample", components: [node] }] } as unknown as LeadgenPublicConfig;
  const css = dynamicPageCss(page, null, resolveTokens(getFunnelDesign()).roles, [], "", undefined, undefined, { parts: [node] });
  const rules = css.match(/[^{}]*\.l9-plans[^{}]*\{[^{}]*\}/g) ?? [];
  expect(rules.some(r => r.includes(":not(.l9-cards)") && r.includes("flex-direction:row"))).toBe(true);
  expect(rules.some(r => r.includes(":where(.l9-cards)") && r.includes("grid-auto-flow:column"))).toBe(true);
  expect(css).toMatch(/\.lg-answer-group[^{}]* > \*\{flex:1 1 0!important/);
  expect(rules.filter(r => /flex:1 1 0|flex-wrap:nowrap/.test(r))).toEqual([]);
});
