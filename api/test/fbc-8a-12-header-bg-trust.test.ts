import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { expect, it } from "vitest";
import type { SiteBranding } from "../src/leadgen/branding";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, FRAME_TEMPLATE_IDS, validateFrameConfig, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, resolveTokens } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { parseHtml } from "./helpers/mini-dom";

const siteLogos = [
  { media_id: "site-first", url: "/media/site/first.svg" },
  { media_id: "site-second", url: "/media/site/second.svg" },
];
const branding: SiteBranding = {
  site_name: "Example", logo_url: "/media/site/wordmark.svg", tagline: null, legal_links: [], trust_logos: siteLogos,
};
const manualLogos = [
  { media_id: "funnel/first.svg", alt: "First partner" },
  { media_id: "funnel/second.svg", alt: "Second partner" },
];
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  siteBranding: branding,
  sectionsHtml: '<section data-lg-section><header class="lg-header">Section logo</header></section>',
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  sectionCount: 1,
};
const design = getFunnelDesign();

function draw(config: FrameConfig, siteBranding: SiteBranding | null = branding) {
  const validated = validateFrameConfig(config);
  expect(validated).toEqual({ config, problems: [] });
  return parseHtml(renderQuoteFrame({
    ...page, siteBranding, frame: effectiveFrame(validated.config).frame, effectiveTokens: resolveTokens(design),
  }));
}

it.each(FUNNEL_TOKEN_ROLES)("paints the complete frame header with the stored %s role", role => {
  const doc = draw({ header: { background_role: role, tagline: "Compare plans" } });
  const styles = doc.querySelectorAll("style");
  expect(styles).toHaveLength(1);
  const rule = /([^{}]+)\{\s*background(?:-color)?:\s*var\(--lg-role-([a-z_]+)\);?\s*\}/.exec(styles[0]!.textContent);
  expect(rule?.[2]).toBe(role);
  const band = doc.querySelector(".lg-frame-header")!;
  const painted = doc.querySelectorAll(rule![1]!);
  expect(painted).toEqual([band, band.querySelector(".lg-header"), band.querySelector(".lg-frame-header-extras")]);
});

it.each(["#1C1F2F", "navy"])("refuses %s and names the theme colour choices", value => {
  const result = validateFrameConfig({ header: { background_role: value } });
  expect(result.config).toBeNull();
  expect(result.problems).toEqual([expect.objectContaining({
    path: "frame.header.background_role", severity: "error",
    message: expect.stringMatching(/theme colour role.*Page background/i),
  })]);
});

it("omits the background rule when the frame header is disabled", () => {
  const doc = draw({ header: { enabled: false, background_role: "page_background" } });
  expect(doc.querySelector(".lg-frame-header")).toBeNull();
  expect(doc.querySelector("style")).toBeNull();
});

it.each([
  { source: "site_logo_set", urls: siteLogos.map(logo => logo.url) },
  { source: "manual", urls: manualLogos.map(logo => "/media/" + logo.media_id) },
] as const)("renders exactly the $source logos in order when the trust strip is enabled", ({ source, urls }) => {
  const strip = { enabled: true, source, logos: manualLogos };
  const doc = draw({ trust_strip: strip });
  const images = doc.querySelectorAll('[data-frame-region="trust_strip"] img');
  // Local media URLs appear inside the responsive image service's src.
  expect(images.map(img => img.getAttribute("src"))).toEqual(urls.map(url => expect.stringContaining(url)));
  const disabled = draw({ trust_strip: { ...strip, enabled: false } });
  expect(disabled.querySelector('[data-frame-region="trust_strip"]')).toBeNull();
  expect(disabled.querySelector('[data-question-id="frame_trust"]')).toBeNull();
});

it("omits an empty trust strip even when the other source has logos", () => {
  const manual = draw({ trust_strip: { enabled: true, source: "manual", logos: [] } });
  const siteStrip = { enabled: true, source: "site_logo_set", logos: manualLogos } as const;
  const noSiteLogos = draw({ trust_strip: siteStrip }, { ...branding, trust_logos: null });
  const noBranding = draw({ trust_strip: siteStrip }, null);
  for (const doc of [manual, noSiteLogos, noBranding]) {
    expect(doc.querySelector('[data-frame-region="trust_strip"]')).toBeNull();
    expect(doc.querySelector('[data-question-id="frame_trust"]')).toBeNull();
  }
});

it("matches the complete a1019481 HTML for every built-in template and live frame without a header colour", () => {
  // Use the original renderer, defaults and token resolver together, including their dependencies.
  const scratch = mkdtempSync(join(tmpdir(), "frame-a1019481-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const originals = join(scratch, "api/src/public/leadgen/designs");
    const original = (name: string) => requireTypeScript(join(originals, name), import.meta.url);
    const baseRender: typeof renderQuoteFrame = original("frame.ts").renderQuoteFrame;
    const baseFrame: typeof effectiveFrame = original("frames.ts").effectiveFrame;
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
      expect(frame.header, label).not.toHaveProperty("background_role");
      const html = renderQuoteFrame({ ...page, frame, effectiveTokens: resolveTokens(design, theme) });
      const expected = baseRender({ ...page, frame: baseFrame(config).frame, effectiveTokens: baseTokens(baseDesign, theme) });
      expect(html, label).toBe(expected);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
