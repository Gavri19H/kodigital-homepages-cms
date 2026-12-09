import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { expect, it } from "vitest";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  effectiveFrame, FRAME_TEMPLATE_IDS, validateFrameConfig, type FrameConfig, type FrameFooterBlock,
} from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const design = getFunnelDesign();
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  sectionCount: 1,
  sectionsHtml: "<section data-lg-section>Welcome</section>",
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  siteBranding: {
    site_name: "Walking Club", logo_url: "/media/club.png", tagline: null, trust_logos: null,
    legal_links: [{ label: "Privacy", href: "/privacy" }],
  },
};
const socials = [
  { platform: 'Walk & "Talk"', url: 'https://social.example/club?a=1&name="walk"' },
  { platform: "Photos", url: "/community/photos" },
];
const block: FrameFooterBlock = { type: "socials", align: "center", socials };
const expectedRow = '<div class="lg-frame-footer2-socials" data-align="center">' +
  '<a class="lg-frame-footer2-social" href="https://social.example/club?a=1&amp;name=&quot;walk&quot;" ' +
  'aria-label="Walk &amp; &quot;Talk&quot;">Walk &amp; &quot;Talk&quot;</a>' +
  '<a class="lg-frame-footer2-social" href="/community/photos" aria-label="Photos">Photos</a></div>';

function footer(entry: FrameFooterBlock): FrameConfig {
  return { footer: { blocks: [entry] } };
}

function render(config: FrameConfig | null, theme: Parameters<typeof resolveTokens>[1] = null): string {
  return renderQuoteFrame({ ...page, frame: effectiveFrame(config).frame, effectiveTokens: resolveTokens(design, theme) });
}

it.each(["manual", "site"] as const)(
  "stores %s and renders the block's original anchors when site branding has no social links", source => {
    const config = footer({ ...block, socials_source: source });
    const checked = validateFrameConfig(config);
    expect(checked.problems).toEqual([]);
    expect(checked.config?.footer?.blocks?.[0]).toStrictEqual({ ...block, socials_source: source });
    const html = render(checked.config);
    expect(html).toContain(expectedRow);
    expect(html).toBe(render(footer(block)));
  },
);

it("preserves an older Social links block with neither a source nor a list", () => {
  const checked = validateFrameConfig(footer({ type: "socials" }));
  expect(checked).toStrictEqual({ config: { footer: { blocks: [{ type: "socials" }] } }, problems: [] });
  expect(render(checked.config)).not.toContain("lg-frame-footer2-social");
});

it.each(["funnel", "picked", null])("refuses the social link source %s", source => {
  expect(validateFrameConfig({ footer: { blocks: [{ ...block, socials_source: source }] } })).toStrictEqual({
    config: null,
    problems: [{
      path: "frame.footer.blocks[0].socials_source", scope: "frame", severity: "error",
      message: "Choose site social links or different links for this funnel.",
    }],
  });
});

it("limits the source choice to Social links blocks", () => {
  expect(validateFrameConfig(footer({ type: "link_row", socials_source: "site" }))).toMatchObject({
    config: null, problems: [{ path: "frame.footer.blocks[0].socials_source", severity: "error" }],
  });
});

it.each([{}, { socials_source: "manual" }, { socials_source: "site" }] as const)(
  "rejects an unsafe social URL on save and filters it on render with %j", setting => {
    const config = footer({ ...block, ...setting, socials: [...socials, { platform: "Unsafe", url: "javascript:alert(1)" }] });
    expect(validateFrameConfig(config)).toMatchObject({
      config: null, problems: [{ path: "frame.footer.blocks[0].socials[2].url", severity: "error" }],
    });
    // Even a stored config that bypassed validation keeps exactly the safe anchors.
    const html = render(config);
    expect(html).toContain(expectedRow);
    expect(html).not.toContain("javascript:alert(1)");
  },
);

it("matches the complete a1019481 HTML for the old socials block, built-in templates and every live frame row", () => {
  const scratch = mkdtempSync(join(tmpdir(), "footer-socials-"));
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
      { name: "socials without a source", config: footer(block), theme: null },
      ...FRAME_TEMPLATE_IDS.map(template => ({ name: template, config: { template }, theme: null })),
      ...liveThemes.map(row => ({
        name: `live funnel ${row.id}`, config: JSON.parse(row.frame_config_json),
        theme: row.theme_json === null ? null : JSON.parse(row.theme_json),
      })),
    ];
    for (const { name, config, theme } of cases) {
      const expected = baseRender({ ...page, frame: baseFrame(config).frame, effectiveTokens: baseTokens(baseDesign, theme) });
      expect(render(config, theme), name).toBe(expected);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
