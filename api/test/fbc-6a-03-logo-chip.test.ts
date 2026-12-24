import { describe, expect, it, vi } from "vitest";
import {
  LG_BANNERS_MOUNT_HTML,
  LOGO_FALLBACK_CHIP_TEXT,
  renderQuoteFrame,
} from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as theme from "../src/public/leadgen/designs/theme";

const design = getFunnelDesign("default-funnel");
const record: theme.ThemeRecord = {
  id: "thm_logo_chip",
  name: "Light frame",
  roles: {
    brand_primary: "#285D97", accent: "#BF6C35", page_bg: "#F5F7FA", card: "#FFFFFF",
    text: "#192836", success: "#358753", error: "#B13F45",
  },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const frameInput = {
  effectiveTokens: theme.resolveTokens(design, { theme_id: record.id }, null, record),
  frame: effectiveFrame("centered", null).frame,
  siteBranding: { site_name: "Example Site", logo_url: null, tagline: null, legal_links: [], trust_logos: null },
  sectionsHtml: '<section data-lg-section>Welcome</section>',
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  sectionCount: 1,
  root: { funnelId: "lgf_example", funnelVariantId: "lgn_example", quoteId: "lgq_example", contentVersion: 1 },
};
const siteSettingsHref = "/admin/settings?site_id=example";

describe("A5 header logo fallback", () => {
  it("leaves the visitor's logo region empty when the frame follows the theme", () => {
    expect(theme.followTheme(frameInput.effectiveTokens)).toBe(true);
    const html = renderQuoteFrame(frameInput);
    expect(html).toContain('data-frame-region="logo"></div>');
    expect(html).not.toContain(LOGO_FALLBACK_CHIP_TEXT);
    expect(html).not.toContain("lg-frame-logo-fallback");
  });

  it("shows the chip and the supplied Site settings link in admin preview", () => {
    const html = renderQuoteFrame({ ...frameInput, adminPreview: true, siteSettingsHref });
    expect(html).toContain(LOGO_FALLBACK_CHIP_TEXT);
    expect(html).toContain(`href="${siteSettingsHref}"`);
    expect(html).toContain(">Open Site settings &rarr;</a>");
  });

  it("leaves the visitor's logo region empty without a theme record too", () => {
    const input = { ...frameInput, effectiveTokens: theme.resolveTokens(design) };
    expect(theme.followTheme(input.effectiveTokens)).toBe(false);
    const html = renderQuoteFrame(input);
    expect(html).toContain('data-frame-region="logo"></div>');
    expect(html).not.toContain(LOGO_FALLBACK_CHIP_TEXT);
    expect(html).not.toContain("lg-frame-logo-fallback");
    expect(html).not.toContain("Open Site settings");
    expect(renderQuoteFrame({ ...input, adminPreview: true })).toContain(LOGO_FALLBACK_CHIP_TEXT);

    const gate = vi.spyOn(theme, "followTheme").mockReturnValue(false);
    try {
      expect(renderQuoteFrame(input)).toBe(html);
    } finally {
      gate.mockRestore();
    }
  });

  it("renders the resolved site logo for both the visitor and the admin preview", () => {
    const input = { ...frameInput, siteBranding: { ...frameInput.siteBranding, logo_url: "/media/example-logo.png" } };
    const html = renderQuoteFrame(input);
    expect(html).toContain('class="lg-logo-img"');
    expect(html).toContain('example-logo.png" alt="Example Site"');
    expect(html).toBe(renderQuoteFrame({ ...input, adminPreview: true, siteSettingsHref }));
  });
});
