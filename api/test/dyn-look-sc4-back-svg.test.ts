import { expect, it } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type FrameBackConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { BACK_ARROW_SVG } from "../src/public/leadgen/dynamic/l6/back-arrow";

const chevron =
  '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 4L6 9L11 14" ' +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function render(style: FrameBackConfig["style"], label: string, progress = "bar") {
  const { frame, problems } = effectiveFrame("centered", {
    back: { style, label, position: "beside_progress", history_fallback: false },
    progress: { style: progress },
  });
  expect(problems).toEqual([]);
  return renderQuoteFrame({
    frame, effectiveTokens: resolveTokens(defaultFunnelDesign), sectionCount: 3,
    sectionsHtml: "", bannersMountHtml: "",
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
}

function button(html: string) {
  const buttons = html.match(/<button type="button" class="lg-back"[^>]* data-lg-back\b[^>]*>[\s\S]*?<\/button>/g);
  expect(buttons).toHaveLength(1);
  return buttons![0];
}

it("adds one decorative chevron beside progress and retains the accessible round button label", () => {
  const html = render("round_icon", "Previous & earlier");
  expect(html).toContain('lg-frame-back--round_icon lg-frame-back--pos-beside_progress" data-frame-region="back" data-history-fallback="false"');
  expect(button(html)).toContain(
    `aria-label="Previous &amp; earlier"><span aria-hidden="true">&#8592;</span> Previous &amp; earlier${chevron}</button>`,
  );
});

it("keeps the fallback name and only the chevron when the round label is cleared on dynamic progress", () => {
  expect(button(render("round_icon", "", "dyn_counter"))).toContain(`aria-label="Back">${chevron}</button>`);
});

it("preserves the label, arrow and hidden markup for all other back styles", () => {
  for (const style of ["text", "icon_text", "button"] as const) {
    expect(button(render(style, "Previous")), style).toContain(
      'aria-label="Previous"><span aria-hidden="true">&#8592;</span> Previous</button>',
    );
  }
  expect(button(render("arrow_only", "Previous"))).toContain(`aria-label="Previous">${BACK_ARROW_SVG}</button>`);
  expect(button(render("icon_text", ""))).toContain(`aria-label="Back">${BACK_ARROW_SVG}</button>`);
  const hidden = render("hidden", "Previous");
  expect(hidden).not.toContain('data-frame-region="back"');
  expect(hidden).not.toContain("data-lg-back");
});
