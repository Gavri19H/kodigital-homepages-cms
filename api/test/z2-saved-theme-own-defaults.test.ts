// Z2 (ruling C-35): on the Themes page every theme-owned row edits the THEME record itself, whether or not a funnel
// uses the theme. Part defaults › Cards (incl. Exact sizes), Shapes › Shadows / Spacing and Fonts › Body text size bind
// to the saved theme's own card_defaults / scales / typography.size; absent keeps every resolved token unchanged.
import { describe, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  resolveTokens, validateRecordCardDefaults, validateRecordScales, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
// The spec registry initializes through the engine (studio-records.ts does the same).
import "../src/admin/leadgen/inspector/engine";
import { SAVED_THEME_DEFAULT_ROWS, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";

const navy: ThemeRecord = {
  id: "thm_navy", name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const ref = { theme_id: navy.id };

describe("Themes page rows that belong to the theme edit the theme record", () => {
  it("re-owns Cards, Cards › Exact sizes, Shapes › Shadows / Spacing and Fonts › Body text size to the theme", () => {
    expect(Object.keys(SAVED_THEME_DEFAULT_ROWS).sort()).toEqual([
      "part-defaults/cards/background", "part-defaults/cards/border", "part-defaults/cards/corners",
      "part-defaults/cards/exact-sizes/border-thickness", "part-defaults/cards/exact-sizes/corner-radius",
      "part-defaults/cards/exact-sizes/margin", "part-defaults/cards/exact-sizes/padding", "part-defaults/cards/shadow",
      "part-defaults/shapes/shadows", "part-defaults/shapes/spacing", "theme-fonts/sizes/body-text-size",
    ]);
    for (const binding of Object.values(SAVED_THEME_DEFAULT_ROWS)) expect(binding.owner).toBe("theme");
    expect(SAVED_THEME_DEFAULT_ROWS["theme-fonts/sizes/body-text-size"]!.path).toBe("typography.size");
    expect(SAVED_THEME_DEFAULT_ROWS["part-defaults/shapes/spacing"]!.path).toBe("scales.spacing");
    // The saved-theme page installs them; the funnel's own (inline) theme page keeps its funnel-theme rows.
    expect(themeScreenClientScript("theme")).toContain('"part-defaults/cards/corners":{"kind":"scalar","owner":"theme"');
    expect(themeScreenClientScript("funnel-theme")).not.toContain('"part-defaults/cards/corners":{"kind":"scalar","owner":"theme"');
  });

  it("absent groups resolve exactly as before", () => {
    const before = JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, navy));
    expect(JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, { ...navy }))).toBe(before);
  });

  it("applies the stored card defaults, scales and body text size the same way the inline theme does", () => {
    const card_defaults = { radius: "sm", radius_px: 9, padding_px: 18 } as const;
    const scales = { spacing: "roomy", shadow: "high" } as const;
    const saved = resolveTokens(getFunnelDesign(), ref, null,
      { ...navy, card_defaults, scales, typography: { ...navy.typography, size: "l" } });
    const inline = resolveTokens(getFunnelDesign(), { card_defaults, scales, typography: { size: "l" } });
    const plain = resolveTokens(getFunnelDesign(), ref, null, navy);
    expect(saved.design.questionCard).toEqual(inline.design.questionCard);
    expect(saved.design.questionCard).not.toEqual(plain.design.questionCard);
    expect(saved.scales.spacing).toBe("roomy");
    expect(saved.scales.shadow).toBe("high");
    expect(saved.typography.size).toBe("l");
    expect(plain.typography.size).toBe("m");
  });

  it("ignores a stored group that fails the gate (defense in depth)", () => {
    const bad = { ...navy, card_defaults: { radius: "huge" }, scales: { spacing: "vast" } } as unknown as ThemeRecord;
    expect(JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, bad).design))
      .toBe(JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, navy).design));
  });

  it("the write gate stores valid keys, clears nulls and refuses unknown keys or values", () => {
    expect(validateRecordCardDefaults({ radius: "lg", margin_px: 12 })).toEqual([]);
    expect(validateRecordScales({ spacing: "compact", shadow: "none" })).toEqual([]);
    expect(validateRecordScales({ radius: "soft" }).length).toBe(1);
    const { value } = validateThemeBody(
      { card_defaults: { radius: "lg", shadow: null }, scales: { spacing: "roomy" }, typography: { size: "s" } }, navy);
    expect(value?.card_defaults).toEqual({ radius: "lg" });
    expect(value?.scales).toEqual({ spacing: "roomy" });
    expect(value?.typography.size).toBe("s");
    const cleared = validateThemeBody({ card_defaults: { radius: null }, scales: null, typography: { size: null } },
      { ...navy, card_defaults: { radius: "lg" }, scales: { spacing: "roomy" }, typography: { ...navy.typography, size: "s" } });
    expect(cleared.value?.card_defaults).toBeUndefined();
    expect(cleared.value?.scales).toBeUndefined();
    expect(cleared.value?.typography).not.toHaveProperty("size");
    expect(validateThemeBody({ card_defaults: { glow: 1 } }, navy).value).toBeNull();
    expect(validateThemeBody({ scales: { spacing: "vast" } }, navy).value).toBeNull();
    expect(validateThemeBody({ typography: { size: "xl" } }, navy).value).toBeNull();
    const renamed = validateThemeBody({ name: "Renamed" }, navy).value;
    expect(renamed).not.toHaveProperty("card_defaults");
    expect(renamed).not.toHaveProperty("scales");
  });
});
