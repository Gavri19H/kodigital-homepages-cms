// S8-5 (CONTRACT §8 B1): Newsreader, Inter and Roboto Mono are offered theme
// fonts. They are served same-origin, and a page loads them only when a theme
// record chooses them, so the older engine's default designs keep their bytes.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEFAULT_FUNNEL_SCOPE, displayFontPreloadPath, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LEADGEN_FONT_FILES, LEADGEN_SELF_HOSTED_FONT_FAMILIES } from "../src/public/leadgen/designs/fonts.generated";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, THEME_RECORD_FONT_STACKS, type ThemeRecord } from "../src/public/leadgen/designs/theme";

const NEW = ["Newsreader", "Inter", "Roboto Mono"] as const;
type Design = Parameters<typeof funnelChromeCss>[0];
const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const faces = (css: string) => css.match(/@font-face\{[^}]*\}/g) ?? [];
const familiesOf = (css: string) => [...new Set(faces(css).map(face => face.match(/font-family:([^;]+);/)![1]))];

function record(headline: string, body: string, font_media?: string): ThemeRecord {
  return {
    id: "thm_s8", name: "S8",
    roles: { brand_primary: "#111111", accent: "#222222", page_bg: "#ffffff", card: "#ffffff", text: "#333333", success: "#117733", error: "#bb2222" },
    typography: { headline_font: headline, body_font: body, base_px: 16, ...(font_media && { font_media }) },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } as unknown as ThemeRecord;
}
const recordDesign = (headline: string, body: string, font_media?: string) =>
  resolveTokens(defaultFunnelDesign, null, null, record(headline, body, font_media)).design;
function withSlots(design: Design, stack: string): Design {
  const d = structuredClone(design) as unknown as Record<string, Record<string, unknown>>;
  for (const [group, key] of [["page", "fontFamily"], ["page", "fontDisplay"], ["headline", "fontFamily"], ["primaryButton", "fontFamily"]] as const) {
    d[group]![key] = stack;
  }
  return d as unknown as Design;
}

describe("S8-5 the three offered fonts that never loaded", () => {
  it("Newsreader, Inter, Roboto Mono each have a served face, emitted only when a theme-record stack chooses them", () => {
    for (const family of NEW) {
      expect(LEADGEN_SELF_HOSTED_FONT_FAMILIES).toContain(family);
      const design = recordDesign(family, family);
      expect(design.headline.fontFamily).toBe(THEME_RECORD_FONT_STACKS[family]);
      const css = funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE);
      expect(familiesOf(css)).toEqual([`'${family}'`]);
      for (const face of faces(css)) {
        const path = face.match(/src:url\("([^"]+)"\)/)![1]!;
        expect(path).toMatch(/^\/lg\/runtime\/lgfonts\/[a-z-]+-\d00\.[a-f0-9]{16}\.woff2$/);
        expect(LEADGEN_FONT_FILES.has(path)).toBe(true);
      }
      const preload = displayFontPreloadPath(design);
      expect(preload && faces(css).some(face => face.includes(preload))).toBe(true);
    }
    // Headline and body pick different new fonts: both load, nothing else does.
    expect(familiesOf(funnelChromeCss(recordDesign("Newsreader", "Inter"), DEFAULT_FUNNEL_SCOPE)))
      .toEqual(["'Newsreader'", "'Inter'"]);
    // The nine families served before keep their rule: any quoted mention loads them.
    expect(familiesOf(funnelChromeCss(recordDesign("Poppins", "Roboto Mono"), DEFAULT_FUNNEL_SCOPE)))
      .toEqual(["'Poppins'", "'Roboto Mono'"]);
  });

  it("default-design funnels emit no new @font-face", () => {
    // Measured at 8f862743, before the three fonts were served.
    expect(sha16(funnelChromeCss(defaultFunnelDesign, DEFAULT_FUNNEL_SCOPE))).toBe("b89bad930fcd2eb3");
    expect(sha16(funnelChromeCss(defaultFunnelDesign, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }))).toBe("21208042436cacc5");
    expect(sha16(funnelChromeCss(getFunnelDesign(), DEFAULT_FUNNEL_SCOPE, { frameRegions: true }))).toBe("21208042436cacc5");
    expect(sha16(funnelChromeCss(resolveTokens(defaultFunnelDesign, null, null, null).design, DEFAULT_FUNNEL_SCOPE))).toBe("b89bad930fcd2eb3");
    expect(defaultFunnelDesign.headline.fontFamily).toBe("'Newsreader',serif");
    expect(faces(funnelChromeCss(defaultFunnelDesign, DEFAULT_FUNNEL_SCOPE))).toEqual([]);
    expect(displayFontPreloadPath(defaultFunnelDesign)).toBeUndefined();

    // A slot that names the family without the theme record's own stack loads nothing.
    for (const stack of ["'Newsreader',serif", "'Inter',sans-serif", "'Roboto Mono',ui-monospace,monospace", "Georgia,'Newsreader',serif"]) {
      const design = withSlots(defaultFunnelDesign, stack);
      expect(faces(funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE))).toEqual([]);
      expect(displayFontPreloadPath(design)).toBeUndefined();
    }

    // An own font in front of a record stack keeps only the own face.
    for (const family of NEW) {
      const design = recordDesign(family, family, "fonts/brand.woff2");
      expect(design.headline.fontFamily).toBe(`"lg-own-font",${THEME_RECORD_FONT_STACKS[family]}`);
      expect(familiesOf(funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE))).toEqual(['"lg-own-font"']);
      expect(displayFontPreloadPath(design)).toBeUndefined();
    }
  });
});
