import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { expect, it } from "vitest";
import type { SiteBranding } from "../src/leadgen/branding";
import {
  CMS_FALLBACK_LOGO_TEXT, LG_BANNERS_MOUNT_HTML, LOGO_FALLBACK_CHIP_TEXT, renderQuoteFrame,
  type RenderQuoteFrameInput,
} from "../src/public/leadgen/designs/frame";
import {
  effectiveFrame, FRAME_TEMPLATE_IDS, validateFrameConfig, type FrameConfig,
} from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { parseHtml } from "./helpers/mini-dom";

const branding: SiteBranding = {
  site_name: "Walking Club", logo_url: "/media/site/logo.png", tagline: null, legal_links: [], trust_logos: null,
};
const design = getFunnelDesign();
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  sectionsHtml: "<section data-lg-section>Welcome</section>",
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  sectionCount: 1,
  siteBranding: branding,
};
const dark = resolveTokens(design, {
  palette: { page_background: "#1C1F2F", text_primary: "#FFFFFF" }, typography: { display: "poppins" },
});

function draw(
  config: FrameConfig,
  options: Partial<Pick<RenderQuoteFrameInput, "siteBranding" | "effectiveTokens" | "adminPreview" | "siteSettingsHref">> = {},
) {
  const validated = validateFrameConfig(config);
  expect(validated.config).toEqual(config);
  return renderQuoteFrame({ ...page, effectiveTokens: resolveTokens(design), ...options, frame: effectiveFrame(validated.config).frame });
}

it.each([
  { stored: "WALKFIT", expected: "WALKFIT" },
  { stored: "", expected: branding.site_name },
])("renders '$stored' immediately beside the site logo on a frame with no theme record", ({ stored, expected }) => {
  const doc = parseHtml(draw({ header: { brand_name: stored, tagline: "Keep moving" } }));
  const row = doc.querySelector(".lg-frame-header .lg-header-inner")!;
  expect(row.children.map(child => child.tagName)).toEqual(["IMG", "SPAN"]);
  expect(doc.querySelectorAll(".lg-frame-brand-name")).toEqual([row.children[1]]);
  expect(row.children[1]!.textContent).toBe(expected);
  expect(doc.querySelector(".lg-frame-header-extras")!.textContent).toBe("Keep moving");
});

it("pairs a responsive manual logo with the site name and the theme's header text style", () => {
  const doc = parseHtml(draw({
    header: { logo_source: "manual", logo_media_id: "funnel/logo.png", logo_align: "right", brand_name: "" },
    mobile: { logo_size: "s" },
  }, { effectiveTokens: dark }));
  const row = doc.querySelector(".lg-header-inner")!;
  expect(row.children.map(child => child.tagName)).toEqual(["PICTURE", "SPAN"]);
  expect(row.querySelector("picture img")!.getAttribute("src")).toContain("/media/funnel/logo.png");
  expect(row.children[1]!.textContent).toBe(branding.site_name);
  const css = doc.querySelector("style")!.textContent;
  expect(css).toContain("#lg-funnel-root .lg-frame-header");
  expect(css).toContain("flex-wrap:nowrap");
  expect(css).toContain("justify-content:flex-end");
  expect(css).toContain(".lg-frame-brand-name{min-width:0;white-space:normal;overflow-wrap:anywhere");
  expect(css).toContain(`color:${dark.design.header.logoColor}`);
  expect(css).toContain(`font-family:${dark.design.header.logoFontFamily}`);
});

it("escapes both authored text and text from site settings", () => {
  const override = draw({ header: { brand_name: "<b>x</b>" } });
  expect(override).toContain('<span class="lg-frame-brand-name">&lt;b&gt;x&lt;/b&gt;</span>');
  const fromSite = draw({ header: { brand_name: "" } }, { siteBranding: { ...branding, site_name: "R&D $& <Club>" } });
  expect(fromSite).toContain('<span class="lg-frame-brand-name">R&amp;D $&amp; &lt;Club&gt;</span>');
});

it.each([42, null])("refuses the non-string brand name %s", value => {
  const { config, problems } = validateFrameConfig({ header: { brand_name: value } });
  expect(config).toBeNull();
  expect(problems).toEqual([expect.objectContaining({
    path: "frame.header.brand_name", severity: "error", message: expect.stringMatching(/plain text/i),
  })]);
});

it("preserves all 80 characters and explains the limit when the name is longer", () => {
  expect(parseHtml(draw({ header: { brand_name: "A".repeat(80) } })).querySelector(".lg-frame-brand-name")!.textContent)
    .toBe("A".repeat(80));
  const result = validateFrameConfig({ header: { brand_name: "A".repeat(81) } });
  expect(result.config).toBeNull();
  expect(result.problems).toEqual([expect.objectContaining({
    path: "frame.header.brand_name", severity: "error", message: expect.stringMatching(/brand name.*at most 80 characters/i),
  })]);
});

it("keeps a matching text mark once and adds a different override beside it", () => {
  // A nonempty logo reference that resolves to no image takes the real HeaderLogo text-mark branch.
  const options = { siteBranding: { ...branding, logo_url: " " } };
  const header = parseHtml(draw({ header: { brand_name: "" } }, options)).querySelector(".lg-frame-header")!;
  expect(header.querySelector(".lg-logo")!.textContent).toBe(branding.site_name);
  expect(header.textContent).toBe(branding.site_name);
  const row = parseHtml(draw({ header: { brand_name: "WALKFIT" } }, options)).querySelector(".lg-header-inner")!;
  expect(row.children.map(child => child.textContent)).toEqual([branding.site_name, "WALKFIT"]);
});

it("shows the site name with no image and keeps the missing-logo hint in the themed admin preview", () => {
  const config = { header: { brand_name: "" } };
  const options = { siteBranding: { ...branding, logo_url: null }, effectiveTokens: dark };
  const header = parseHtml(draw(config, options)).querySelector(".lg-frame-header")!;
  expect(header.textContent).toBe(branding.site_name);
  expect(header.querySelector(".lg-frame-brand-name")!.textContent).toBe(branding.site_name);
  const preview = parseHtml(draw(config, { ...options, adminPreview: true, siteSettingsHref: "/admin/settings" }));
  expect(preview.querySelector(".lg-frame-logo-fallback")!.textContent).toBe(LOGO_FALLBACK_CHIP_TEXT);
  expect(preview.querySelector(".lg-frame-logo-fallback-link a")!.getAttribute("href")).toBe("/admin/settings");
  expect(preview.querySelector(".lg-frame-brand-name")!.textContent).toBe(branding.site_name);
  const noSite = parseHtml(draw(config, { effectiveTokens: dark, siteBranding: null }));
  expect(noSite.querySelector(".lg-frame-brand-name")!.textContent).toBe(CMS_FALLBACK_LOGO_TEXT);
});

it("omits the element and its style when the header is disabled", () => {
  const html = draw({ header: { enabled: false, brand_name: "WALKFIT" } });
  expect(html).not.toContain("lg-frame-brand-name");
  expect(html).not.toContain("WALKFIT");
});

it("matches the full a1019481 HTML for every template and live frame without brand_name", () => {
  // Run the reference renderer with its own defaults, token resolver and dependencies, as in L8a-12.
  const scratch = mkdtempSync(join(tmpdir(), "brand-name-a1019481-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const original = (file: string) => requireTypeScript(join(scratch, "api/src/public/leadgen/designs", file), import.meta.url);
    const baseFrame: typeof effectiveFrame = original("frames.ts").effectiveFrame;
    const baseRender: typeof renderQuoteFrame = original("frame.ts").renderQuoteFrame;
    const baseTokens: typeof resolveTokens = original("theme.ts").resolveTokens;
    const baseDesign = original("registry.ts").getFunnelDesign();
    const cases = [
      ...FRAME_TEMPLATE_IDS.map(template => ({ label: template, config: { template }, theme: null })),
      ...liveThemes.map(row => ({
        label: `live funnel ${row.id}`, config: JSON.parse(row.frame_config_json),
        theme: row.theme_json === null ? null : JSON.parse(row.theme_json),
      })),
    ];
    for (const { label, config, theme } of cases) {
      const { frame } = effectiveFrame(config);
      expect(frame.header, label).not.toHaveProperty("brand_name");
      for (const logo_url of [branding.logo_url, null]) {
        const input = { ...page, siteBranding: { ...branding, logo_url } };
        const html = renderQuoteFrame({ ...input, frame, effectiveTokens: resolveTokens(design, theme) });
        const expected = baseRender({ ...input, frame: baseFrame(config).frame, effectiveTokens: baseTokens(baseDesign, theme) });
        expect(html, label).toBe(logo_url === null ? withoutLogoChip(expected) : expected); // with a logo: every byte as before
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
