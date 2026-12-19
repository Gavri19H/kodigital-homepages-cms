import { describe, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame, type RenderQuoteFrameInput } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { renderHeaderSlots } from "../src/public/leadgen/dynamic/header-area/render";
import { parseHtml } from "./helpers/mini-dom";

const input: RenderQuoteFrameInput = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  effectiveTokens: resolveTokens(defaultFunnelDesign),
  frame: effectiveFrame("minimal", { header: { sticky: true }, back: { position: "in_header" } }).frame,
  siteBranding: { site_name: "Site", logo_url: "/media/site.png", tagline: null, trust_logos: null, legal_links: [] },
  progressCounter: { place: "header", format: "step_words", hide_on: [] },
  sectionsHtml: "<section data-lg-section></section>",
  sectionCount: 1,
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
};

describe("F6 header slots", () => {
  it("places normal part HTML unchanged around the sticky header's back button, logo and counter", () => {
    const picture = renderComponent({
      type: "ImageBlock", props: { source: "auto_logo", logoUrl: "/media/mark.png" },
    }, defaultFunnelDesign);
    const button = renderComponent({ type: "ContinueButton", props: { label: "Save & continue" } }, defaultFunnelDesign);
    const progress = renderComponent({ type: "InPageProgress", props: { look: "bar" } }, defaultFunnelDesign);
    const headerSlots = renderHeaderSlots([button, picture, progress], ["right", "left", "centre"]);
    expect(headerSlots).toStrictEqual({
      left: `<div class="lg-frame-header-slot" data-lg-header-slot="left">${picture}</div>`,
      centre: `<div class="lg-frame-header-slot" data-lg-header-slot="centre">${progress}</div>`,
      right: `<div class="lg-frame-header-slot" data-lg-header-slot="right">${button}</div>`,
    });

    const page = renderQuoteFrame({ ...input, headerSlots });
    const row = parseHtml(page).querySelector(".lg-frame-header--sticky")!;
    expect(row.children.map(child => child.getAttribute("data-lg-header-slot") ??
      child.getAttribute("data-frame-region") ?? child.className.split(" ")[0]))
      .toEqual(["left", "back", "lg-header", "lg-frame-header-counter", "centre", "right"]);
    expect(page.replace(headerSlots.left!, "").replace(headerSlots.centre!, "").replace(headerSlots.right!, ""))
      .toBe(renderQuoteFrame(input));
  });

  it("keeps interleaved parts in section order inside one wrapper per occupied slot", () => {
    const parts = ["<em>First</em>", "<span>Other</span>", "", "<strong>Last</strong>"] as const;
    expect(renderHeaderSlots(parts, ["centre", "left", "right", "centre"])).toStrictEqual({
      left: '<div class="lg-frame-header-slot" data-lg-header-slot="left"><span>Other</span></div>',
      centre: '<div class="lg-frame-header-slot" data-lg-header-slot="centre"><em>First</em><strong>Last</strong></div>',
    });
  });

  it("returns no partial header when there are more slot assignments than parts", () => {
    expect(renderHeaderSlots(["<span>Only</span>"], ["left", "right"])).toStrictEqual({});
  });

  it("renders the same frame bytes for empty and absent slots", () => {
    const absent = renderQuoteFrame(input);
    for (const headerSlots of [renderHeaderSlots([], []), renderHeaderSlots(["", "", ""], ["left", "centre", "right"])]) {
      expect(headerSlots).toStrictEqual({});
      expect(renderQuoteFrame({ ...input, headerSlots })).toBe(absent);
    }
  });
});
