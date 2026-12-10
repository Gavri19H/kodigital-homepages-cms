// FULL-INT ruling C-13: "Side by side with the next part" is allowed on the Button (ContinueButton). A Continue that
// sits in a row (layout.row) stays in its row even when the frame places the Continue below the content; the
// end-of-section Continue slot is then not drawn, so the page keeps exactly one Continue. A Continue without a row
// keeps today's output byte for byte.
import { describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";

const DESIGN = defaultFunnelDesign;
const controls = (html: string): number => (html.match(/data-lg-continue/g) ?? []).length;
const text: LeadgenComponentNode = { type: "TextBlock", question_id: "t1", props: { text: "Ready?" } } as LeadgenComponentNode;
const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "c1", props: { label: "Go" } } as LeadgenComponentNode;
const inRow = (node: LeadgenComponentNode): LeadgenComponentNode => ({ ...node, layout: { row: "row_c13" } }) as LeadgenComponentNode;
const ctx = (placement: "inside_unit" | "below_unit"): LeadgenSectionRenderCtx => ({
  headline_text: null, subheadline_text: null, continue_mode: "button", continue_placement: placement,
  continue_style_role: "button_primary",
});

describe("C-13 Continue in a side-by-side row", () => {
  it("below the content: the row keeps its Continue and no end slot is added (one control)", () => {
    const html = renderSectionComponents([inRow(text), inRow(button)], DESIGN, ctx("below_unit"));
    expect(controls(html)).toBe(1);
    expect(html).not.toContain("lg-continue-slot");
    const row = html.slice(html.indexOf("lg-el-row"));
    expect(row).toContain("data-lg-continue");
    expect(row).toContain(">Go<");
  });

  it("inside the content: unchanged rule, the row holds the Continue", () => {
    const html = renderSectionComponents([inRow(text), inRow(button)], DESIGN, ctx("inside_unit"));
    expect(controls(html)).toBe(1);
    expect(html).toContain("lg-el-row");
  });

  it("a Continue without a row keeps today's below-content slot byte for byte", () => {
    const html = renderSectionComponents([text, button], DESIGN, ctx("below_unit"));
    expect(controls(html)).toBe(1);
    expect(html).toContain("lg-continue-slot");
  });
});
