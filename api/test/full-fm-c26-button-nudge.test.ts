// FULL-FM ruling C-26: the Button's "Fine-tune position" works. The server accepts layout.nudge_x / nudge_y on the
// Continue button (ContinueButton), the Continue draws it wherever it lands (inline, or the end-of-section Continue
// slot the frame puts below the content), and a Button without a fine-tune position renders exactly as today.
import { describe, expect, it } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { M03_WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/r6/m03";

const DESIGN = defaultFunnelDesign;
const text = { type: "TextBlock", question_id: "t1", props: { text: "Ready?" } } as LeadgenComponentNode;
const button = { type: "ContinueButton", question_id: "c1", props: { label: "Go" } } as LeadgenComponentNode;
const nudged = (layout: Record<string, unknown>, type = "ContinueButton") =>
  ({ ...button, type, layout }) as unknown as LeadgenComponentNode;
const ctx = (placement: "inside_unit" | "below_unit"): LeadgenSectionRenderCtx => ({
  headline_text: "", subheadline_text: null, continue_mode: "button", continue_placement: placement,
  continue_style_role: "button_primary",
});
const placementErrors = (components: LeadgenComponentNode[]) =>
  validateSectionContent({ components }).errors.filter(error => error.code === "invalid_placement");
const slotOf = (html: string) => html.slice(html.indexOf('<div class="lg-continue-slot"'));

describe("C-26 server: a fine-tune position on the Continue button", () => {
  it("accepts nudge_x / nudge_y on the Button, alone or with its row width", () => {
    expect(placementErrors([text, nudged({ nudge_x: 8, nudge_y: -12 })])).toEqual([]);
    expect(placementErrors([text, nudged({ nudge_y: 4 })])).toEqual([]);
    expect(placementErrors([text, nudged({ nudge_x: -48, width: "m" })])).toEqual([]);
  });

  it("keeps the shared limits: a whole number within 48 px", () => {
    expect(placementErrors([text, nudged({ nudge_x: 52 })]).map(error => error.path)).toEqual(["components[1].layout.nudge_x"]);
    expect(placementErrors([text, nudged({ nudge_y: 2.5 })]).map(error => error.path)).toEqual(["components[1].layout.nudge_y"]);
  });

  it("other placement on the Button, and any placement on the auto-advance button, stay the Quote Builder's", () => {
    expect(placementErrors([text, nudged({ nudge_x: 4, align: "center" })]).length).toBeGreaterThan(0);
    expect(placementErrors([text, nudged({ nudge_x: 4 }, "AutoAdvanceButton")]).length).toBeGreaterThan(0);
  });
});

describe("C-26 render: the Continue draws its fine-tune position", () => {
  it("below the content: the Continue slot carries the nudge (phones neutralize .lg-el transforms)", () => {
    const html = renderSectionComponents([text, nudged({ nudge_x: 8, nudge_y: -12 })], DESIGN, ctx("below_unit"));
    const slot = slotOf(html);
    expect(slot).toMatch(/^<div class="lg-continue-slot"[^>]*><div class="lg-el" style="--lg-el-nudge:\s*translate\(8px, -12px\)">/);
    expect((html.match(/data-lg-continue/g) ?? []).length).toBe(1);
  });

  it("inside the content: the Continue is wrapped like any placed part", () => {
    const html = renderSectionComponents([text, nudged({ nudge_y: 16 })], DESIGN, ctx("inside_unit"));
    expect(html).toMatch(/<div class="lg-el" style="--lg-el-nudge:\s*translate\(0px, 16px\)"><button[^>]*data-lg-continue/);
  });

  it("absent = today: a Button without a fine-tune position renders the same bytes as a Button with no layout", () => {
    const plain = renderSectionComponents([text, button], DESIGN, ctx("below_unit"));
    expect(slotOf(plain)).not.toContain("lg-el");
    expect(renderSectionComponents([text, nudged({ nudge_x: 0, nudge_y: 0 })], DESIGN, ctx("below_unit"))).toBe(plain);
    expect(renderSectionComponents([text, button], DESIGN, ctx("inside_unit"))).not.toContain("lg-el");
  });
});

describe("C-26 editor: the Button's Fine-tune position buttons run the Studio's nudge", () => {
  const script = (() => {
    const widget = inspectorWidgets().find(item => item.id === M03_WIDGET_ID);
    const source = widget?.source as { kind: string; script?: string } | undefined;
    return source?.script ?? "";
  })();
  it("treats the Button as movable (other excluded parts keep the reason)", () => {
    expect(script).toContain("function nudgeEligible(node)");
    expect(script).toMatch(/node\.type === 'ContinueButton' \|\| placementEligible\(node\)/);
    expect(script).toContain("var movable = nudgeEligible(node);");
    expect(script).toContain("!nudgeEligible(node)) { refreshPlacement(); return; }");
  });
});
