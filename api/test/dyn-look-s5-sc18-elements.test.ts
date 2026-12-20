import { describe, expect, it } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { declareElements, lookAttrs, lookCss, roleById } from "../src/public/leadgen/look";
import { THEME_ONLY_PARTS } from "../src/public/leadgen/look/roles";
import { parseHtml } from "./helpers/mini-dom";

function draw(blockFooter: boolean) {
  const { frame, problems } = effectiveFrame("header-footer", {
    footer: {
      enabled: true, show_on: "all", trust_text: "Footer text",
      ...(blockFooter && { blocks: [{ type: "list" as const, items: ["One", "Two"] }] }),
    },
    images: [
      { id: "first", slot: "above_section", media_id: "first.png", alt: "First" },
      { id: "second", slot: "below_section", media_id: "second.png", alt: "Second" },
    ],
    brand_logos: {
      enabled: true, layout: "row", slot: "below_footer",
      items: [{ media_id: "a.svg", alt: "A" }, { media_id: "b.svg", alt: "B" }],
    },
  });
  expect(problems).toEqual([]);
  return parseHtml(renderQuoteFrame({
    frame, effectiveTokens: resolveTokens(defaultFunnelDesign),
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    sectionCount: 1, sectionsHtml: "<section></section>", bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  }));
}

describe("SC18 frame elements", () => {
  it.each([
    { id: "footer_row", label: "Footer row", region: "footer", host: "lg-frame-footer" },
    { id: "frame_image", label: "Frame image", region: "image", host: "lg-frame-image" },
    { id: "brand_strip", label: "Brand strip", region: "brand_logos", host: "lg-frame-brand-logos" },
  ])("$id targets only its frame regions", ({ id, label, region, host }) => {
    const selector = `.lg-frame-region.${host}`;
    expect(roleById(id)).toStrictEqual({ id, label, owner: "S5", elements: [{ part: "frame", selector }] });
    expect(THEME_ONLY_PARTS.has("frame")).toBe(true);
    const declared = declareElements("frame").filter(el => el.role === id);
    expect(declared).toStrictEqual([{ role: id, selector }]);

    const scope = "#lg-funnel-root";
    const bp = { desktopMin: "768px" };
    const empty = { [id]: {} };
    expect(lookCss(scope, empty, bp)).toBe("");
    expect(lookAttrs({ look: empty })).toEqual({});
    const look = { [id]: { "box.fill.colour": "#123456" } };
    expect(lookCss(scope, look, bp)).toContain(`${scope} ${selector}{`);
    expect(lookCss(scope, look, bp, { partScope: '[data-lg-look="part"]' })).toBe("");

    for (const blockFooter of id === "footer_row" ? [false, true] : [false]) {
      const doc = draw(blockFooter);
      const regions = doc.querySelectorAll(`[data-frame-region="${region}"]`);
      expect(regions).toHaveLength(id === "frame_image" ? 2 : 1);
      const matches = () => doc.querySelectorAll(declared[0]!.selector);
      expect(matches()).toEqual(regions);
      if (id === "footer_row") {
        expect(regions[0]!.classList.contains("lg-frame-footer2")).toBe(blockFooter);
        expect(regions[0]!.querySelectorAll("li")).toHaveLength(blockFooter ? 2 : 0);
      } else if (id === "frame_image") {
        expect(regions.map(node => node.getAttribute("data-image-id"))).toEqual(["first", "second"]);
        for (const node of regions) expect(node.querySelectorAll("img")).toHaveLength(1);
      } else {
        expect(regions[0]!.querySelectorAll("img")).toHaveLength(2);
      }

      // Plant one missing host while keeping the region and its contents intact.
      regions[0]!.classList.remove(host);
      expect(matches()).toEqual(regions.slice(1));
    }
  });
});
