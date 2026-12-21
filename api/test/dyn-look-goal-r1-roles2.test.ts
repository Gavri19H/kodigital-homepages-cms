import { expect, it } from "vitest";
import { lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { locatePart } from "../src/admin/leadgen/looks-copy/save-plan";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { partLookSheet, type LookChanges } from "../src/public/leadgen/look";
import { parseHtml } from "./helpers/mini-dom";

it("saves copied part looks on a course assessment, including the scale label inside its score card", () => {
  const card = { type: "CardPanel", question_id: "result", children: [
    { type: "Visual", question_id: "score", props: defaultVisualProps("scale") },
  ] };
  const section = { content_json: { components: [
    card,
    { type: "Stack", question_id: "summary", children: [
      { type: "TextBlock", question_id: "title", props: {
        role: "heading", text: "Course complete", dyn: { highlight: { words: ["complete"] } },
      } },
    ] },
    { type: "LegalNote", question_id: "terms", props: { html: "Practice scores are unofficial." } },
    { type: "ContinueButton", question_id: "review", props: { label: "Review answers" } },
  ] } };
  const design = getFunnelDesign();
  expect(partLookSheet("", section.content_json.components, design.breakpoints)).toBe("");
  expect(renderComponent(card, design)).toBe(renderComponent({ ...card, look: { chart_label: {} } }, design));

  const edits: [string, string, LookChanges][] = [
    ["Stack", "group_box", { "box.fill.colour": "#E3FAEF" }],
    ["TextBlock", "highlight", { "text.colour": "#166537" }],
    ["LegalNote", "legal_text", { "text.size": 17 }],
    ["ContinueButton", "button_text", { "motion.in.delay_ms": 375 }],
    ["ContinueButton", "button", { "box.corners.all": 13 }],
    ["CardPanel", "chart_label", { "text.size": 19 }],
  ];
  for (const [partType, role, changes] of edits) {
    const [patch] = lookSaveBuilder({ scope: "part", targetId: "assessment", role, changes },
      { section, ...locatePart(section, partType, 0) });
    expect(patch?.method).toBe("PATCH");
    Object.assign(section, patch!.body);
    expect(locatePart(section, partType, 0)?.node.look).toMatchObject({ [role]: changes });
  }

  const saved = section.content_json.components[0]!;
  const panel = parseHtml(renderComponent(saved, design)).querySelector(".lg-card-panel")!;
  expect(panel.querySelector(".lg-dyn-visual--scale")).toBeTruthy();
  const tag = panel.getAttribute("data-lg-look");
  expect(partLookSheet("", saved, design.breakpoints)).toContain(
    `:where(.lg-card-panel)[data-lg-look="${tag}"] div[data-lg-dyn-scale-pill]`);
});
