// X3 (ruling 3b): a funnel that uses a saved theme edits Part defaults › Buttons on that saved theme. The record's
// optional button_defaults group carries the inline theme's keys; absent keeps every resolved token unchanged.
import { describe, expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateRecordButtonDefaults, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
// The spec registry initializes through the engine (studio-records.ts does the same).
import "../src/admin/leadgen/inspector/engine";
import { SAVED_BUTTON_DEFAULT_ROWS } from "../src/admin/leadgen/inspector/spec/screens-theme";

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

describe("saved-theme button defaults", () => {
  it("absent group resolves exactly as before", () => {
    const before = JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, navy));
    const again = JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, { ...navy }));
    expect(again).toBe(before);
  });

  it("applies the stored keys the same way the inline theme does", () => {
    const button_defaults = { background_role: "accent", casing: "upper", min_height_px: 56, padding_px: 14 } as const;
    const saved = resolveTokens(getFunnelDesign(), ref, null, { ...navy, button_defaults });
    const plain = resolveTokens(getFunnelDesign(), ref, null, navy);
    expect(saved.button_defaults.background).toBe(saved.roles.accent);
    expect(saved.button_defaults.text_transform).toBe("uppercase");
    expect(saved.design.primaryButton.minHeight).toBe("56px");
    expect(plain.button_defaults.text_transform).toBe("none");
    const inline = resolveTokens(getFunnelDesign(), { button_defaults });
    expect(inline.design.primaryButton.minHeight).toBe(saved.design.primaryButton.minHeight);
    expect(inline.design.primaryButton.paddingX).toBe(saved.design.primaryButton.paddingX);
  });

  it("ignores a stored group that fails the gate (defense in depth)", () => {
    const bad = { ...navy, button_defaults: { background_role: "nope" } } as unknown as ThemeRecord;
    expect(JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, bad).design))
      .toBe(JSON.stringify(resolveTokens(getFunnelDesign(), ref, null, navy).design));
  });

  it("the write gate stores valid keys, clears nulls and refuses unknown keys or fill/layout/selected", () => {
    expect(validateRecordButtonDefaults({ casing: "upper", gap_px: 12 })).toEqual([]);
    expect(validateRecordButtonDefaults({ fill: "soft" }).length).toBe(1);
    const { value } = validateThemeBody({ button_defaults: { casing: "upper", text_role: null } }, navy);
    expect(value?.button_defaults).toEqual({ casing: "upper" });
    const cleared = validateThemeBody({ button_defaults: { casing: null } }, { ...navy, button_defaults: { casing: "upper" } });
    expect(cleared.value?.button_defaults).toBeUndefined();
    expect(validateThemeBody({ button_defaults: { shout: 1 } }, navy).value).toBeNull();
    expect(validateThemeBody({ name: "Renamed" }, navy).value).not.toHaveProperty("button_defaults");
  });

  it("binds the ten Part defaults › Buttons rows to the saved theme on a saved-theme page", () => {
    expect(Object.keys(SAVED_BUTTON_DEFAULT_ROWS).sort()).toEqual([
      "background", "exact-sizes/border-thickness", "exact-sizes/corner-radius", "exact-sizes/height",
      "exact-sizes/padding", "exact-sizes/space-between", "height", "hover-and-pressed-colour", "letters", "text",
    ].map(id => "part-defaults/buttons/" + id));
    for (const binding of Object.values(SAVED_BUTTON_DEFAULT_ROWS)) {
      expect(binding.owner).toBe("theme");
      expect(binding.path.startsWith("button_defaults.")).toBe(true);
    }
  });
});
