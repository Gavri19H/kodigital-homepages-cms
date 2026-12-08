// Gap-fix task G2, row 2 rest (funnel-cms-plan/lanes/B/gap-fix-plan.md §3):
// with "Show header" off the walk's progress row still sticks to the top of
// the screen (live: vendor/aaron-v3/components/FunnelV3ProgressBar.tsx:76
// `sticky top-0 z-30 bg-white`). Templates › I · Progress gains a PICKED
// "Stick progress row" switch (frames.ts progress.sticky). Driven through the
// real producers: validateFrameConfig + effectiveFrame + renderQuoteFrame
// (visitor markup), computeTemplateApply (apply sentences) and
// renderTemplatesTabPanel (admin).

import { describe, expect, it } from "vitest";

import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  computeTemplateApply,
  effectiveFrame,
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
  funnelId: "lgf_0000000000000000000GAPG201",
  funnelVariantId: "lgn_0000000000000000000GAPG202",
  quoteId: "lgq_0000000000000000000GAPG203",
  contentVersion: 1,
};

function render(patch: FrameConfig | null, template: FrameTemplateId = "centered"): string {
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

const progressRegionOpen = (html: string): string => {
  const at = html.indexOf('data-frame-region="progress"');
  return html.slice(html.lastIndexOf("<div", at), at);
};

describe("G2 row 2 - Stick progress row (frame)", () => {
  it("the validator accepts true/false and refuses a non-switch value", () => {
    expect(validateFrameConfig({ progress: { sticky: true } }).problems.filter((p) => p.severity === "error")).toEqual([]);
    expect(validateFrameConfig({ progress: { sticky: false } }).problems.filter((p) => p.severity === "error")).toEqual([]);
    const bad = validateFrameConfig({ progress: { sticky: "yes" } as unknown as FrameConfig["progress"] });
    expect(bad.problems.some((p) => p.severity === "error" && p.path === "frame.progress.sticky")).toBe(true);
  });

  it("on, with the header off: the progress row carries the sticky class and the frame ships its rule", () => {
    const html = render({ header: { enabled: false }, progress: { sticky: true, position: "top" } });
    expect(html).not.toContain('data-frame-region="header"');
    expect(progressRegionOpen(html)).toContain("lg-frame-progress--sticky");
    expect(html).toContain(
      `<style>#lg-funnel-root .lg-frame-progress--sticky{position:sticky;top:0;z-index:30;background:${TOKENS.design.page.backgroundColor}}</style>`,
    );
  });

  it("the fill follows the theme's page background (no hard-coded colour)", () => {
    const themed = resolveTokens(defaultFunnelDesign, { palette: { page_background: "#EDF4FB" } });
    const { frame } = effectiveFrame("centered", { progress: { sticky: true } });
    const html = renderQuoteFrame({
      effectiveTokens: themed, frame, siteBranding: null, sectionsHtml: "",
      bannersMountHtml: LG_BANNERS_MOUNT_HTML, sectionCount: 4, root: ROOT,
    });
    expect(themed.design.page.backgroundColor).toBe("#EDF4FB");
    expect(html).toContain("background:#EDF4FB}");
  });

  it("off or absent: every template renders byte-identically to a frame without the key", () => {
    for (const template of FRAME_TEMPLATE_IDS) {
      const without = render(null, template);
      expect(render({ progress: { sticky: false } }, template)).toBe(without);
      expect(without).not.toContain("lg-frame-progress--sticky");
    }
  });

  it("no progress row shown: nothing sticky is emitted", () => {
    const html = render({ progress: { sticky: true, style: "hidden" } });
    expect(html).not.toContain("lg-frame-progress--sticky");
  });

  it("applying a template that sticks the row says so in operator words", () => {
    const sticky = effectiveFrame("centered", { progress: { sticky: true } }).frame;
    const plain = effectiveFrame("centered", null).frame;
    expect(computeTemplateApply(null, sticky, plain).confirmations).toContain(
      "The progress row stays on screen as the visitor scrolls.",
    );
    const unstick = effectiveFrame("centered", { progress: { sticky: false } }).frame;
    expect(computeTemplateApply({ version: 1, progress: { sticky: true } }, unstick, plain).confirmations).toContain(
      "The progress row scrolls away with the page.",
    );
  });
});

describe("G2 row 2 - Stick progress row (admin)", () => {
  it("Templates › I · Progress offers the switch, wired to progress.sticky", () => {
    const panel = renderTemplatesTabPanel(true, []);
    const progressCard = panel.slice(panel.indexOf('data-tplbox-panel="progress"'));
    const card = progressCard.slice(0, progressCard.indexOf('data-tplbox-panel="', 30));
    expect(card).toContain("Stick progress row");
    expect(card).toContain('data-frame-key="progress.sticky"');
    expect(card).toContain("with or without a header");
  });
});
