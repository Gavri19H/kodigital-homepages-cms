import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { require as requireTypeScript } from "tsx/cjs/api";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  resolveTokens, validateTheme, validateThemeTypographyExtras, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const current = { base: getFunnelDesign(), resolveTokens, funnelChromeCss };
const theme: ThemeRecord = {
  id: "thm_brand", name: "Brand",
  roles: {
    brand_primary: "#243B53", accent: "#2563EB", page_bg: "#FFFFFF", card: "#F8FAFC",
    text: "#111827", success: "#15803D", error: "#B91C1C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const assigned = { theme_id: theme.id };

function withFont(font_media: string): ThemeRecord {
  return { ...theme, typography: { ...theme.typography, font_media } };
}

describe("Your own font on a saved theme", () => {
  it.each([
    ["fonts/brand.woff2", "/media/fonts/brand.woff2", "woff2"],
    ["/media/2026/12/09/Brand_v2-1.woff", "/media/2026/12/09/Brand_v2-1.woff", "woff"],
    ["Brand.TTF", "/media/Brand.TTF", "truetype"],
    ["/media/brand.v2.otf", "/media/brand.v2.otf", "opentype"],
  ])("uses %s once for headings and body", (ref, url, format) => {
    expect(validateThemeTypographyExtras({ font_media: ref })).toEqual({ value: { font_media: ref }, errors: {} });
    const { design, typography } = resolveTokens(current.base, assigned, null, withFont(ref));
    const headline = `"lg-own-font",'Newsreader',Georgia,serif`;
    const body = `"lg-own-font",'Inter',system-ui,Arial,sans-serif`;
    for (const stack of [design.page.fontDisplay, design.headline.fontFamily, design.header.logoFontFamily,
      design.rangeQuestion.valueFontFamily, design.successState.headingFontFamily, typography.display]) {
      expect(stack).toBe(headline);
    }
    for (const stack of [design.page.fontFamily, design.primaryButton.fontFamily, typography.body]) {
      expect(stack).toBe(body);
    }
    const css = funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
    expect(css.match(/@font-face\{[^}]*\}/g)).toEqual([
      `@font-face{font-family:"lg-own-font";src:url(${url}) format("${format}");font-display:swap}`,
    ]);
    expect(css).toContain(`${DEFAULT_FUNNEL_SCOPE} .lg-headline{font-family:${headline};`);
    const rootRule = css.split("\n").find(line => line.startsWith(`${DEFAULT_FUNNEL_SCOPE}{`));
    expect(rootRule).toContain(`;font-family:${body};`);
  });

  it("keeps vendored fallback faces when a variant selects a saved theme over inline fonts", () => {
    const record = withFont("fonts/brand.woff2");
    record.roles = { ...record.roles, page_bg: "#111827", text: "#FFFFFF" };
    record.typography.headline_font = "Poppins";
    record.typography.body_font = "Manrope";
    const inline = { typography: { display: "sora", body: "system" } } as const;
    const tokens = resolveTokens(current.base, inline, null, record);
    expect(tokens.typography.display).toBe(`"lg-own-font",'Poppins',system-ui,Arial,sans-serif`);
    expect(tokens.typography.body).toBe(`"lg-own-font",'Manrope',system-ui,Arial,sans-serif`);
    expect(tokens.design.headline.fontFamily).toBe(tokens.typography.display);
    expect(tokens.design.page.fontFamily).toBe(tokens.typography.body);
    const css = funnelChromeCss(tokens.design);
    expect(css.match(/@font-face\{font-family:"lg-own-font"/g)).toHaveLength(1);
    expect(css).toContain("@font-face{font-family:'Poppins'");
    expect(css).toContain("@font-face{font-family:'Manrope'");
  });

  it.each([
    "https://x.test/f.woff2", "data:font/woff2;base64,AA", "a.woff2;}", "logo.png",
    "//x.test/f.woff2", "/fonts/f.woff2", "/media/../f.woff2", "../f.woff2",
    "a'b.woff2", 'a"b.woff2', "a[b].woff2", "a(b).woff2", "a b.woff2", "a.woff2\n", "",
  ])("rejects %j at save and ignores it on a direct record read", ref => {
    expect(validateThemeTypographyExtras({ font_media: ref })).toEqual({
      value: {}, errors: { "typography.font_media": "Choose a font file from the media library." },
    });
    const actual = resolveTokens(current.base, assigned, null, withFont(ref));
    const inherited = resolveTokens(current.base, assigned, null, theme);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(inherited));
    expect(funnelChromeCss(actual.design)).toBe(funnelChromeCss(inherited.design));
  });

  it("leaves inherited and cleared settings empty and gives a field error for a non-file value", () => {
    for (const raw of [{}, theme.typography, { font_media: null }]) {
      expect(validateThemeTypographyExtras(raw)).toEqual({ value: {}, errors: {} });
    }
    expect(validateThemeTypographyExtras({ font_media: 42 }).errors).toHaveProperty(["typography.font_media"]);
    expect(validateThemeTypographyExtras(null).errors).toHaveProperty("typography");
  });
});

// Execute the historical renderer so both stylesheet modes and the entire
// serialized token result are compared directly, including their ordering.
function rendererAt(revision: string): typeof current {
  const designs = "api/src/public/leadgen/designs";
  const scratch = mkdtempSync(join(tmpdir(), "theme-font-"));
  try {
    const archive = execFileSync("git", ["archive", revision, designs], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 4 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", scratch], { input: archive });
    const load = (file: string) => requireTypeScript(join(scratch, designs, file), import.meta.url);
    return {
      base: load("registry.ts").getFunnelDesign(),
      resolveTokens: load("theme.ts").resolveTokens,
      funnelChromeCss: load("default-funnel/styles.ts").funnelChromeCss,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function bytes(renderer: typeof current, inline: Parameters<typeof resolveTokens>[1], record?: ThemeRecord) {
  const tokens = renderer.resolveTokens(renderer.base, inline, null, record);
  return [
    JSON.stringify(tokens), renderer.funnelChromeCss(tokens.design),
    renderer.funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }),
  ];
}

describe("theme output without an uploaded font", () => {
  let original: typeof current;
  beforeAll(() => { original = rendererAt("a1019481"); });

  it.each(liveThemes)("matches a1019481 for live funnel $id", ({ theme_json }) => {
    const inline = theme_json === null ? null : JSON.parse(theme_json);
    expect(bytes(current, inline)).toEqual(bytes(original, inline));
  });

  it("preserves inline fonts byte for byte and accepts the upload setting only on a saved record", () => {
    const inline = { typography: { display: "poppins", body: "dm_sans" } } as const;
    const withInlineUpload = { typography: { ...inline.typography, font_media: "fonts/brand.woff2" } };
    const expected = bytes(original, inline);
    expect(bytes(current, inline)).toEqual(expected);
    expect(bytes(current, withInlineUpload)).toEqual(expected);
    expect(validateTheme(withInlineUpload).problems).toContainEqual(expect.objectContaining({
      path: "theme.typography.font_media", severity: "error",
    }));
  });

  it("preserves saved-theme bytes from before the upload setting", () => {
    // CR-S8-6 (CONTRACT §8 B1): Newsreader and Inter are served now, so the
    // current output adds their @font-face blocks (and the line break after
    // them); everything else is unchanged.
    const withoutServedFaces = (s: string): string => s.replace(/(?:@font-face\{font-family:'(?:Newsreader|Inter)';[^}]*\})+\n?/g, "");
    expect(bytes(current, assigned, theme).map(withoutServedFaces)).toEqual(bytes(rendererAt("4e8df9b8"), assigned, theme));
  });
});
