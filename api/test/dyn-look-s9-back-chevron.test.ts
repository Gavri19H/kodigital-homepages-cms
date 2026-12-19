import { expect, it } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";

const tokens = resolveTokens(defaultFunnelDesign);
const chevron =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 4L6 9L11 14" ' +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

it.each(["beside_progress", "in_card"] as const)("draws only the SVG arrow in the round back button at %s", (position) => {
  const { frame, problems } = effectiveFrame("centered", {
    back: { style: "round_icon", position, label: "Previous" },
    progress: { style: "bar", position: "top" },
  });
  expect(problems).toEqual([]);
  const html = renderQuoteFrame({
    frame, effectiveTokens: tokens, sectionCount: 3, sectionsHtml: "", bannersMountHtml: "",
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  expect(html).toContain(`lg-frame-back--round_icon lg-frame-back--pos-${position}`);
  expect(html.includes('class="lg-frame-progress-main"')).toBe(position === "beside_progress");

  const buttons = html.match(/<button\b[^>]* data-lg-back\b[^>]*>[\s\S]*?<\/button>/g);
  expect(buttons).toHaveLength(1);
  const button = buttons![0]!;
  expect(button).toContain('class="lg-back"');
  expect(button).toContain(`style="color:${tokens.design.backButton.color}"`);
  expect(button).toContain('aria-label="Previous"');
  expect(button).toContain('<span aria-hidden="true">&#8592;</span> Previous');
  expect(button.match(/<svg\b[\s\S]*?<\/svg>/g)).toEqual([chevron]);

  const selector = "#lg-funnel-root .lg-frame-back--round_icon .lg-back";
  const box = html.split(`${selector}{`)[1]?.split("}")[0]?.split(";");
  expect(box).toEqual(expect.arrayContaining([
    "width:36px", "height:36px", "min-height:36px", "padding:0", "border-radius:50%",
    "border:1px solid currentColor", `background:${tokens.design.color.card}`,
    "justify-content:center", "font-size:0", "flex-shrink:0",
  ]));
  expect(html).toContain(`${selector} span[aria-hidden]{display:none}`);
  expect(html).not.toMatch(/\.lg-back::?(before|after)\b/);
});
