// X10 / ruling C-34: a funnel with no saved theme keeps its saved-theme style settings (message look, picture tiles…)
// in its own theme settings' dyn group. Every reader takes saved theme value > the funnel's own value > the default;
// a funnel that never sets it reads exactly as before.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateTheme, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss, effectiveThemeDyn, funnelOwnDyn, type ThemeDyn } from "../src/public/leadgen/designs/theme-dyn";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { __resetDynamicRegistryForTests, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";

const saved: ThemeRecord = {
  id: "thm_x10", name: "X10",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  dyn: { toast: { corner: "square" } },
};
const roles = () => resolveTokens(getFunnelDesign()).roles;
const solid: ThemeDyn = { toast: { style: "solid" } };
const config = { sections: [{ components: [] }] } as unknown as LeadgenPublicConfig;

function declarations(css: string): Set<string> {
  return new Set(css.split(/[{};]/).map(part => part.trim()).filter(Boolean));
}

describe("the funnel's own dyn group (C-34)", () => {
  beforeAll(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    __resetDynamicRegistryForTests();
  });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });
  it("is a recognised inline theme group; malformed groups are refused", () => {
    expect(validateTheme({ dyn: { toast: { style: "solid" } } }).theme).toEqual({ dyn: { toast: { style: "solid" } } });
    expect(validateTheme({ palette: {}, dyn: {} }).problems).toEqual([]);
    expect(validateTheme({ dyn: { toast: "solid" } }).theme).toBeNull();
    expect(validateTheme({ dyn: ["toast"] }).theme).toBeNull();
  });

  it("is read from the stored column only for a funnel without a saved theme", () => {
    expect(funnelOwnDyn(null)).toBeUndefined();
    expect(funnelOwnDyn(JSON.stringify({ palette: {} }))).toBeUndefined();
    expect(funnelOwnDyn(JSON.stringify({ dyn: solid }))).toEqual(solid);
    expect(funnelOwnDyn({ dyn: solid })).toEqual(solid);
    expect(funnelOwnDyn({ theme_id: "thm_x10", dyn: solid })).toBeUndefined();
    expect(funnelOwnDyn("{not json")).toBeUndefined();
  });

  it("orders saved theme value > funnel value > default, per setting; absent returns the saved theme's own object", () => {
    expect(effectiveThemeDyn(saved, undefined)).toBe(saved.dyn);
    expect(effectiveThemeDyn(null, undefined)).toBeUndefined();
    expect(effectiveThemeDyn(null, solid)).toEqual(solid);
    expect(effectiveThemeDyn(saved, { toast: { style: "solid", corner: "pill" }, motion: { selected: "outline" } }))
      .toEqual({ toast: { style: "solid", corner: "square" }, motion: { selected: "outline" } });
  });

  it("changes only the edited setting in the visitor theme sheet; absent is byte-identical", () => {
    expect(dynThemeCss(null, roles(), undefined)).toBe(dynThemeCss(null, roles()));
    expect(dynThemeCss(saved, roles(), undefined)).toBe(dynThemeCss(saved, roles()));
    const before = declarations(dynThemeCss(null, roles()));
    const after = declarations(dynThemeCss(null, roles(), solid));
    const removed = [...before].filter(item => !after.has(item));
    const added = [...after].filter(item => !before.has(item));
    expect(removed.length).toBeGreaterThan(0);
    expect([...removed, ...added].every(item => item.startsWith("--lg-dyn-toast-"))).toBe(true);
    // The saved theme's own value wins over the funnel's.
    const savedSoft = { ...saved, dyn: { toast: { style: "soft" } } };
    expect(dynThemeCss(savedSoft, roles(), solid)).toBe(dynThemeCss(savedSoft, roles()));
  });

  it("makes the page sheet and pack choice read it exactly as they read a saved theme's group", () => {
    expect(dynamicPageCss(config, null, roles())).toBe(dynamicPageCss(config, null, roles(), [], "", undefined));
    expect(dynamicPageCss(config, null, roles(), [], "", solid)).toBe(dynamicPageCss(config, { dyn: solid } as ThemeRecord, roles())
      .replace(dynThemeCss({ dyn: solid } as ThemeRecord, roles()), dynThemeCss(null, roles(), solid)));
    expect(usesDynamic(config, effectiveThemeDyn(null, solid))).toBe(usesDynamic(config, solid));
    expect(packsFor(config, effectiveThemeDyn(null, solid))).toEqual(packsFor(config, solid));
  });

  it("feeds the inherited part shape from the funnel's own shape group under the saved theme's", () => {
    const shape = { dyn: { shape: { radius_px: 4 } } } as never;
    const dark = { ...saved, dyn: {} } as ThemeRecord;
    const own = resolveTokens(getFunnelDesign(), shape, null, dark);
    const plain = resolveTokens(getFunnelDesign(), {}, null, dark);
    expect(JSON.stringify(resolveTokens(getFunnelDesign(), { palette: {} }, null, dark))).toBe(JSON.stringify(plain));
    expect((own.design as unknown as { funnelShape?: unknown }).funnelShape).toBeDefined();
    expect((plain.design as unknown as { funnelShape?: unknown }).funnelShape).toBeUndefined();
  });
});
