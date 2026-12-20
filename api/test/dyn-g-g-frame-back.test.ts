// Gap-fix task G, rows 1 + 2 (funnel-cms-plan/lanes/B/gap-fix-plan.md §3):
//   row 1 - Templates "H - Back button": Style / Position / Label for the
//           frame back button the runtime already reads, plus the additive
//           style "Round icon" and position "Beside the progress bar".
//   row 2 - Templates "B - Logo": a "Show header" switch for header.enabled.
// Driven through the REAL producers: effectiveFrame + validateFrameConfig +
// renderQuoteFrame (visitor markup) and renderTemplatesTabPanel (admin).

import { describe, expect, it } from "vitest";

import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  effectiveFrame,
  FRAME_BACK_POSITIONS,
  FRAME_TEMPLATE_IDS,
  validateFrameConfig,
  type FrameConfig,
  type FrameTemplateId,
} from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";

const TOKENS = resolveTokens(defaultFunnelDesign);
const ROOT = {
  funnelId: "lgf_0000000000000000000GAPG001",
  funnelVariantId: "lgn_0000000000000000000GAPG002",
  quoteId: "lgq_0000000000000000000GAPG003",
  contentVersion: 1,
};

function render(patch: FrameConfig, template: FrameTemplateId = "centered"): string {
  const { frame, problems } = effectiveFrame(template, patch);
  expect(problems).toEqual([]);
  return renderQuoteFrame({
    effectiveTokens: TOKENS,
    frame,
    siteBranding: null,
    sectionsHtml: "",
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionCount: 4,
    root: ROOT,
  });
}

const regionIdx = (html: string, name: string): number => html.indexOf(`data-frame-region="${name}"`);
const count = (html: string, re: RegExp): number => [...html.matchAll(re)].length;
const styleBlock = (html: string): string => html.match(/<style>([^<]*)<\/style>/)?.[1] ?? "";

describe("row 1 - the back button's look and place are operator settings", () => {
  it("validateFrameConfig accepts the two additive values (and still rejects an unknown one, in operator words)", () => {
    const ok = validateFrameConfig({ back: { style: "round_icon", position: "beside_progress", label: "Go back" } });
    expect(ok.problems.filter((p) => p.severity === "error")).toEqual([]);
    const bad = validateFrameConfig({ back: { style: "square" } });
    const err = bad.problems.find((p) => p.path === "frame.back.style");
    expect(err?.message).toContain("Round icon");
  });

  it("Beside the progress bar: the back region opens the progress row, once, before the bar", () => {
    const html = render({ back: { style: "round_icon", position: "beside_progress", label: "Go back" }, progress: { position: "top" } });
    expect(html).toContain("lg-frame-progress--with-back");
    const progress = regionIdx(html, "progress");
    const back = regionIdx(html, "back");
    const main = html.indexOf('class="lg-frame-progress-main"');
    expect(progress).toBeGreaterThan(-1);
    expect(back).toBeGreaterThan(progress);
    expect(main).toBeGreaterThan(back);
    expect(count(html, /data-frame-region="back"/g)).toBe(1);
    expect(count(html, /data-lg-back(?![-a-z])/g)).toBe(1);
    // the label stays the accessible name
    expect(html).toContain('aria-label="Go back"');
    expect(html).toContain("lg-frame-back--round_icon lg-frame-back--pos-beside_progress");
  });

  it("Round icon + beside: the frame ships the rules for both, scoped to the frame root, theme colours only", () => {
    const style = styleBlock(render({ back: { style: "round_icon", position: "beside_progress" } }));
    expect(style).toContain("#lg-funnel-root .lg-frame-progress--with-back{display:flex");
    expect(style).toContain("#lg-funnel-root .lg-frame-back--round_icon .lg-back{width:36px;height:36px");
    expect(style).toContain("border-radius:50%");
    expect(style).toContain("border:1px solid currentColor");
    expect(style).toContain(`background:${TOKENS.design.color.card}`);
    // the arrow glyph + words give way to a single SVG chevron
    expect(style).toContain(".lg-frame-back--round_icon .lg-back span[aria-hidden]{display:none}");
    expect(style).not.toContain(".lg-frame-back--round_icon .lg-back::before");
  });

  it("draws one decorative SVG chevron in the round back button at every position", () => {
    for (const position of FRAME_BACK_POSITIONS) {
      const html = render({ back: { style: "round_icon", position, label: "Go back" } });
      const buttons = html.match(/<button\b[^>]* class="lg-back"[^>]* data-lg-back(?=[\s>])[^>]*>[\s\S]*?<\/button>/g) ?? [];
      expect(buttons, position).toHaveLength(1);
      const button = buttons[0]!;
      expect(button, position).toContain('aria-label="Go back"');
      expect(count(button, /<svg\b/g), position).toBe(1);
      expect(count(button, /<path\b/g), position).toBe(1);
      expect(button, position).toMatch(/<svg aria-hidden="true"[^>]*><path d="M11 4L6 9L11 14" stroke="currentColor"[^>]*\/><\/svg>/);
      expect(styleBlock(html), position).not.toContain(".lg-frame-back--round_icon .lg-back::before");
    }
  });

  it("Round icon in its old place: only the round-icon rules ship, no progress row", () => {
    const html = render({ back: { style: "round_icon", position: "in_card" } });
    expect(html).not.toContain("lg-frame-progress--with-back");
    const style = styleBlock(html);
    expect(style).toContain(".lg-frame-back--round_icon .lg-back{");
    expect(style).not.toContain("lg-frame-progress--with-back");
  });

  it("Beside the progress bar with the bar switched off: the button sits under the header instead (never lost)", () => {
    const html = render({ back: { style: "text", position: "beside_progress" }, progress: { style: "hidden" } });
    expect(html).not.toContain("lg-frame-progress--with-back");
    expect(regionIdx(html, "progress")).toBe(-1);
    expect(count(html, /data-frame-region="back"/g)).toBe(1);
    expect(html).not.toContain("<style>");
  });

  it("every built-in template with no back settings renders no extra rules and no progress row (existing funnels unchanged)", () => {
    for (const id of FRAME_TEMPLATE_IDS) {
      const html = render({}, id);
      expect(html, id).not.toContain("<style>");
      expect(html, id).not.toContain("lg-frame-progress--with-back");
      expect(html, id).not.toContain("lg-frame-progress-main");
    }
  });
});

describe("rows 1 + 2 - the Templates tab offers the controls", () => {
  const panel = renderTemplatesTabPanel(true, []);
  const backPanel = panel.slice(panel.indexOf('data-tplbox-panel="back"'), panel.indexOf('data-tplbox-panel="progress"'));

  it("H - Back button card exists, between G - Images and I - Progress", () => {
    expect(panel).toContain('data-tplbox-pick="back"');
    expect(panel).toContain("<h3>H &middot; Back button</h3>");
    expect(panel.indexOf('data-tplbox-pick="images"')).toBeLessThan(panel.indexOf('data-tplbox-pick="back"'));
    expect(panel.indexOf('data-tplbox-pick="back"')).toBeLessThan(panel.indexOf('data-tplbox-pick="progress"'));
  });

  it("Style, Position and Label are picked/edited through the generic frame keys, with the new words", () => {
    expect(backPanel).toContain('data-frame-key="back.style"');
    expect(backPanel).toContain('data-frame-key="back.position"');
    expect(backPanel).toContain('data-frame-key="back.label"');
    expect(backPanel).toContain('<option value="round_icon">Round icon</option>');
    expect(backPanel).toContain('<option value="beside_progress">Beside the progress bar</option>');
  });

  it("B - Logo offers Show header (header.enabled), and switching it off removes the header region", () => {
    const logoPanel = panel.slice(panel.indexOf('data-tplbox-panel="logo"'), panel.indexOf('data-tplbox-panel="cta"'));
    expect(logoPanel).toContain("Show header");
    expect(logoPanel).toContain('<input type="checkbox" data-frame-key="header.enabled"');
    expect(render({ header: { enabled: false } })).not.toContain("lg-frame-header ");
    expect(render({})).toContain("lg-frame-header ");
  });
});
