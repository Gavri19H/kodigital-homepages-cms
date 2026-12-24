import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { expect, it } from "vitest";
import { siteBrandingFromSettings, touchesLeadGenBranding, type SiteBranding } from "../src/leadgen/branding";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  effectiveFrame, FRAME_TEMPLATE_IDS, type FrameConfig, type FrameFooterBlock,
} from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const siteSettings = { site_name: "Walking Club", contact_email: "club@example.test" };
const facebook = 'https://facebook.com/club?view=events&group="hikers"';
const youtube = "https://youtube.com/@walkingclub";
const unsafe = "javascript:alert(1)";
const socialSettings = {
  ...siteSettings,
  social_youtube_url: youtube,
  social_twitter_url: unsafe,
  social_facebook_url: `  ${facebook}  `,
};
const manualBlock: FrameFooterBlock = {
  type: "socials", align: "right", socials: [{ platform: "Walk & Talk", url: "/walks?a=1&b=2" }],
};
const manualAnchor = '<a class="lg-frame-footer2-social" href="/walks?a=1&amp;b=2" aria-label="Walk &amp; Talk">Walk &amp; Talk</a>';
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  sectionCount: 1,
  sectionsHtml: "<section data-lg-section>Welcome</section>",
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
};
const design = getFunnelDesign();

function project(settings: Record<string, string>, build = siteBrandingFromSettings) {
  return build({} as D1Database, "club", settings, "club.example.test");
}

function footer(block: FrameFooterBlock): FrameConfig {
  return { footer: { blocks: [block] } };
}
const siteOnly = footer({ type: "socials", align: "right", socials_source: "site" });
const siteWithFallback = footer({ ...manualBlock, socials_source: "site" });

function render(
  config: FrameConfig | null, siteBranding: SiteBranding | null, theme: Parameters<typeof resolveTokens>[1] = null,
) {
  return renderQuoteFrame({
    ...page, siteBranding, frame: effectiveFrame(config).frame, effectiveTokens: resolveTokens(design, theme),
  });
}

function socialAnchors(html: string) {
  return html.match(/<a class="lg-frame-footer2-social"[^>]*>[^<]*<\/a>/g) ?? [];
}

it("projects exactly the safe site profiles in platform order", async () => {
  expect((await project(socialSettings)).social_links).toStrictEqual([
    { platform: "facebook", label: "Facebook", href: facebook },
    { platform: "youtube", label: "YouTube", href: youtube },
  ]);
});

it("includes edits to each Site settings social URL in the funnel branding refresh", () => {
  for (const key of ["social_twitter_url", "social_facebook_url", "social_instagram_url", "social_linkedin_url", "social_youtube_url"]) {
    expect(touchesLeadGenBranding([key]), key).toBe(true);
  }
});

it.each([
  ["site-only block", siteOnly],
  ["block with a manual list", siteWithFallback],
] as const)("renders only the site's Facebook and YouTube anchors for a %s", async (_, config) => {
  const html = render(config, await project(socialSettings));
  expect(html).toContain('<div class="lg-frame-footer2-socials" data-align="right">');
  expect(socialAnchors(html)).toEqual([
    '<a class="lg-frame-footer2-social" href="https://facebook.com/club?view=events&amp;group=&quot;hikers&quot;" aria-label="Facebook">Facebook</a>',
    '<a class="lg-frame-footer2-social" href="https://youtube.com/@walkingclub" aria-label="YouTube">YouTube</a>',
  ]);
  expect(html).not.toContain("/walks?");
  expect(html).not.toContain(unsafe);
});

it("uses the block's list when no site profiles are usable and omits the group when both lists are empty", async () => {
  const empty = await project(siteSettings);
  const rejected = { ...empty, social_links: [
    { platform: "twitter", label: "Twitter", href: unsafe },
    { platform: "facebook", label: " ", href: facebook },
    { platform: "youtube", label: "YouTube", href: " " },
  ] };
  for (const branding of [null, empty, { ...empty, social_links: [] }, rejected]) {
    expect(socialAnchors(render(siteWithFallback, branding))).toEqual([manualAnchor]);
    expect(render(siteOnly, branding)).not.toContain("lg-frame-footer2-socials");
  }
});

it.each([{}, { socials_source: "manual" }] as const)("renders the block's own anchors for %j", async setting => {
  const branding = await project(socialSettings);
  const html = render(footer({ ...manualBlock, ...setting }), branding);
  expect(socialAnchors(html)).toEqual([manualAnchor]);
  expect(html).toBe(render(footer(manualBlock), branding));
});

it("matches a1019481 branding for missing or rejected URLs and complete HTML for legacy footers and every live frame", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "site-socials-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const original = (path: string) => requireTypeScript(join(scratch, "api/src", path), import.meta.url);
    const baseProject: typeof siteBrandingFromSettings = original("leadgen/branding.ts").siteBrandingFromSettings;
    const baseFrame: typeof effectiveFrame = original("public/leadgen/designs/frames.ts").effectiveFrame;
    const baseRender: typeof renderQuoteFrame = original("public/leadgen/designs/frame.ts").renderQuoteFrame;
    const baseTokens: typeof resolveTokens = original("public/leadgen/designs/theme.ts").resolveTokens;
    const baseDesign = original("public/leadgen/designs/registry.ts").getFunnelDesign();

    for (const settings of [siteSettings, { ...siteSettings, social_twitter_url: unsafe, social_instagram_url: "  " }]) {
      const projected = await project(settings);
      expect(projected).not.toHaveProperty("social_links");
      expect(projected).toStrictEqual(await project(settings, baseProject));
    }
    const branding = await project(socialSettings);
    const { social_links, ...withoutSocials } = branding;
    const baseBranding = await project(socialSettings, baseProject);
    expect(social_links).toHaveLength(2);
    expect(withoutSocials).toStrictEqual(baseBranding);

    const cases = [
      { name: "Social links block without a source", config: footer(manualBlock), theme: null },
      ...FRAME_TEMPLATE_IDS.map(template => ({ name: template, config: { template }, theme: null })),
      ...liveThemes.map(row => ({
        name: `live funnel ${row.id}`, config: JSON.parse(row.frame_config_json),
        theme: row.theme_json === null ? null : JSON.parse(row.theme_json),
      })),
    ];
    for (const { name, config, theme } of cases) {
      const html = render(config, branding, theme);
      expect(html, name).toBe(render(config, withoutSocials, theme));
      expect(html, name).toBe(withoutLogoChip(baseRender({
        ...page, siteBranding: baseBranding, frame: baseFrame(config).frame, effectiveTokens: baseTokens(baseDesign, theme),
      })));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
