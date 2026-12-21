import { expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { declareElements, THEME_ONLY_PARTS } from "../src/public/leadgen/look/roles";
import { parseHtml } from "./helpers/mini-dom";

it("the theme's frame picture selects only the header logo, with or without a picture wrapper", () => {
  const pictures = declareElements("frame").filter(el => el.role === "picture");
  expect(THEME_ONLY_PARTS.has("frame")).toBe(true);
  expect(pictures).toEqual([{ role: "picture", selector: ".lg-frame-header img.lg-logo-img" }]);

  // The section logo uses the same image writer outside the header.
  const sectionLogo = renderComponent({
    type: "ImageBlock", question_id: "logo", props: { source: "auto_logo", logoUrl: "/media/logo.png" },
  }, design);
  for (const [mobileSize, parentTag] of [["s", "DIV"], ["l", "PICTURE"]] as const) {
    const { frame } = effectiveFrame("header-footer", {
      header: { enabled: true, logo_source: "manual", logo_media_id: "logo.png", logo_size: "s" },
      mobile: { logo_size: mobileSize },
    });
    const doc = parseHtml(renderQuoteFrame({
      frame, effectiveTokens: resolveTokens(design),
      sectionsHtml: `<section data-lg-section>${sectionLogo}</section>`,
      bannersMountHtml: LG_BANNERS_MOUNT_HTML, sectionCount: 1,
      root: { funnelId: "test", funnelVariantId: "variant", quoteId: "quote", contentVersion: 1 },
    }));
    const logo = doc.querySelector(".lg-header-inner img.lg-logo-img");
    expect(logo?.parentNode?.tagName).toBe(parentTag);
    expect(doc.querySelector("section img.lg-logo-img")).not.toBeNull();
    const matches = doc.querySelectorAll(pictures[0]!.selector);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toBe(logo);
  }
});
