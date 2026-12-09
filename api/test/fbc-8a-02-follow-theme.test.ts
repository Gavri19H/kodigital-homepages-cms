import { describe, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { followTheme, resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const base = getFunnelDesign("default-funnel");

describe("followTheme", () => {
  it("covers all eight live funnels", () => {
    expect(liveThemes.map(row => row.id)).toEqual([12, 15, 18, 25, 28, 30, 37, 38]);
  });

  it.each(liveThemes)("keeps the gate off and preserves serialized tokens for live funnel $id", ({ theme_json }) => {
    const theme = theme_json === null ? null : JSON.parse(theme_json);
    const tokens = resolveTokens(base, theme);
    expect(followTheme(tokens)).toBe(false);

    // The public fields in their original serialization order for these rows.
    const { design, roles, typography, scales, button_defaults, card_defaults } = tokens;
    const publicTokens = { design, roles, typography, scales, button_defaults, card_defaults };
    expect(JSON.stringify(tokens)).toBe(JSON.stringify(publicTokens));
  });

  it("follows a supplied theme record on a light page", () => {
    const record: ThemeRecord = {
      id: "thm_light",
      name: "Light",
      roles: {
        brand_primary: base.color.primary,
        accent: base.color.accent,
        page_bg: "#FFFFFF",
        card: base.color.card,
        text: base.page.textColor,
        success: base.color.success,
        error: base.color.error,
      },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    };
    const tokens = resolveTokens(base, null, null, record);
    expect(tokens.roles.page_background).toBe("#FFFFFF");
    expect(followTheme(tokens)).toBe(true);
    expect(followTheme(JSON.parse(JSON.stringify(tokens)))).toBe(false);
  });

  it("keeps the gate off for an unresolved theme reference", () => {
    expect(followTheme(resolveTokens(base, { theme_id: "thm_missing" }, null, null))).toBe(false);
  });

  it("keeps the gate off for a light inline theme with a version field and inline controls", () => {
    const tokens = resolveTokens(base, {
      version: 1,
      palette: { page_background: "#FFFFFF" },
      field_defaults: { min_height: "medium" },
    });
    expect(followTheme(tokens)).toBe(false);
  });

  it("remembers the authored dark page decision from resolution", () => {
    const tokens = resolveTokens(base, { palette: { page_background: "#0E1726" } });
    expect(followTheme(tokens)).toBe(true);
    tokens.roles.page_background = "#FFFFFF";
    expect(followTheme(tokens)).toBe(true);
  });

  it("uses the winning frame override after resolving its role alias", () => {
    const tokens = resolveTokens(
      base,
      { palette: { page_background: "#0E1726" } },
      { palette: { page_background: "button_primary_text" } },
    );
    expect(tokens.roles.page_background).toBe("#FFFFFF");
    expect(followTheme(tokens)).toBe(false);
  });

  // These adjacent colours have relative luminances of 0.399839 and 0.400140.
  it.each([
    { background: "#9FAF8E", expected: true },
    { background: "#9FAF8F", expected: false },
  ])("uses unrounded WCAG luminance for $background", ({ background, expected }) => {
    const tokens = resolveTokens(base, { palette: { page_background: background } });
    expect(followTheme(tokens)).toBe(expected);
  });
});
