import { expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { contentJsonWithOldLooks, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";

it("keeps a business loan amount at its exact TextBlock size under the shared heading theme", () => {
  const amount = { type: "TextBlock", question_id: "amount",
    props: { role: "heading", text: "$85,000", dyn: { text_look: { size_px: 57 } } } } as const;
  const intro: LeadgenComponentNode[] = [
    { type: "QuestionHeadline", question_id: "title", props: { text: "Business financing" } },
    { type: "Subheadline", question_id: "term", props: { text: "Requested loan amount" } },
    amount,
    { type: "TextBlock", question_id: "details", props: { role: "body", text: "Review your request." } },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ];
  const shared = { headline: { "text.size": 27, "text.weight": 500 } };
  const json = JSON.stringify({ components: intro }, null, 2);
  const bp = getFunnelDesign().breakpoints;
  expect(contentJsonWithOldLooks(json, {})).toBe(json);
  expect(nodesWithOldLooks(intro, { saved: { headline: { "text.weight": 500 } } })).toBe(intro);
  for (const levels of [{ saved: shared }, { funnel: shared }]) {
    const drawn = nodesWithOldLooks(intro, levels);
    expect(drawn.map(node => node.look)).toEqual([undefined, undefined, { headline: { "text.size": 57 } }, undefined, undefined]);
    expect(themeLookSheet("", levels, bp)).toContain("h1.lg-headline{font-size:27px!important");
    expect(partLookSheet("", drawn, bp)).toContain("h2.lg-text-heading{font-size:57px!important");
    const explicit = [{ ...amount, look: { headline: { "text.size": 43 } } }];
    expect(nodesWithOldLooks(explicit, levels)).toBe(explicit);
  }
  expect(JSON.stringify({ components: intro }, null, 2)).toBe(json);

  for (const [role, target] of [[undefined, "headline"], ["helper", "helper_text"], ["category_label", "chip"], ["body", "body_text"]] as const) {
    const block = { ...amount, props: { ...amount.props, role } };
    const saved = { [target]: { "text.size": 21 } };
    expect(nodesWithOldLooks([block], { saved })).toEqual([{ ...block, look: { [target]: { "text.size": 57 } } }]);
  }
});
