import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { require as requireTypeScript } from "tsx/cjs/api";
import { describe, expect, it } from "vitest";
import { themePresetResolveSnippet } from "../src/admin/leadgen/quotes-tabs/theme-preset-resolve";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  FUNNEL_TOKEN_ROLES, THEME_RECORD_BUTTON_SIZES, THEME_RECORD_CORNERS, THEME_RECORD_FIELD_HEIGHTS,
  THEME_RECORD_FIELD_LABELS, THEME_RECORD_FIELD_LOOKS, readFieldDefaults, resolveTokens, validateTheme,
  type ThemeJson, type ThemeRecord, type ThemeRecordControls,
} from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

// The two functions come from the script both editor tabs actually include.
const island = createContext({});
runInContext(themePresetResolveSnippet(), island);
const { inlineThemeFromPreset, presetCopyDrops } = island as {
  inlineThemeFromPreset: (record: unknown) => ThemeJson;
  presetCopyDrops: (record: unknown) => string[];
};
const base = getFunnelDesign();
const preset: ThemeRecord = {
  id: "thm_fork", name: "Field settings",
  roles: { brand_primary: "#AECAFF", accent: "#FAC872", page_bg: "#171B21", card: "#252A34",
    text: "#FFFFFF", success: "#5ACB79", error: "#F38080" },
  extra_roles: { surface_wash: "#313947", text_muted: "#C2CAD6" },
  typography: { headline_font: "Manrope", body_font: "Roboto", base_px: 16, display_size: "m" },
  button_style: { fill: "outline", layout: "list", selected: "mark" },
  controls: { field_height: "large", button_size: "s", corners: "pill",
    field_focus_role: "accent", field_look: "filled", field_label: "inside_field" },
};
const choices = {
  field_height: THEME_RECORD_FIELD_HEIGHTS, button_size: THEME_RECORD_BUTTON_SIZES, corners: THEME_RECORD_CORNERS,
  field_focus_role: FUNNEL_TOKEN_ROLES, field_look: THEME_RECORD_FIELD_LOOKS, field_label: THEME_RECORD_FIELD_LABELS,
} satisfies { [K in keyof Required<ThemeRecordControls>]: readonly NonNullable<ThemeRecordControls[K]>[] };

function resolvePreset(rec: ThemeRecord) {
  return resolveTokens(base, { theme_id: rec.id }, null, rec);
}

function forkAndEditDisplaySize(rec: ThemeRecord) {
  const copy = inlineThemeFromPreset(rec);
  const edit = { ...copy, typography: { ...copy.typography, display_size: "xl" } };
  const { theme, problems } = validateTheme(JSON.parse(JSON.stringify(edit)));
  expect(problems.filter(problem => problem.severity === "error")).toEqual([]);
  expect(theme).toEqual(edit);
  return { copy, after: resolveTokens(base, theme, null, null) };
}

describe("first inline edit of a saved theme", () => {
  it.each(Object.entries(choices))("keeps the bytes painted by every %s choice", (key, values) => {
    for (const value of values) {
      const rec = { ...preset, controls: { ...preset.controls, [key]: value } };
      const original = JSON.stringify(rec);
      const before = resolvePreset(rec);
      const { copy, after } = forkAndEditDisplaySize(rec);
      expect(after.design.input, String(value)).toEqual(before.design.input);
      expect(readFieldDefaults(after.design)).toEqual(readFieldDefaults(before.design));
      expect(copy.field_defaults).toEqual({
        min_height: rec.controls.field_height, focus_role: rec.controls.field_focus_role,
        look: rec.controls.field_look, label: rec.controls.field_label,
      });
      expect(after.design.headline.fontSizeDesktop).not.toBe(before.design.headline.fontSizeDesktop);
      // Compare the entire sheet to the preset with just that one edit.
      const editedPreset = resolvePreset({ ...rec, typography: { ...rec.typography, display_size: "xl" } });
      const css = funnelChromeCss(after.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
      expect(css).toContain(`${DEFAULT_FUNNEL_SCOPE} .lg-input:focus{outline:2px solid ${before.design.input.focusBorderColor};outline-offset:2px}`);
      expect(css === funnelChromeCss(editedPreset.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }), String(value)).toBe(true);
      expect(JSON.stringify(rec)).toBe(original);
    }
  });

  it("preserves the inside label ink and the focus ring on a light card", () => {
    const light = { ...preset, roles: { ...preset.roles, page_bg: "#FFFFFF", card: "#F9FAFB", text: "#142032" } };
    const before = resolvePreset(light);
    const { after } = forkAndEditDisplaySize(light);
    const fieldRules = (css: string) => css.split("\n").filter(line => line.includes(".lg-label") || line.includes(".lg-input"));
    expect(before.design.subheadline.color).toBe(light.roles.text); // the chosen muted ink is too pale here
    expect(fieldRules(funnelChromeCss(after.design))).toEqual(fieldRules(funnelChromeCss(before.design)));
  });

  it("copies only the recognised controls and applies each independently of the field height", () => {
    expect(inlineThemeFromPreset({ controls: {} })).toEqual({});
    expect(inlineThemeFromPreset({ controls: { field_look: 1, field_label: "beside", field_focus_role: "#123456" } })).toEqual({});
    for (const [controls, fields, painted] of [
      [{ field_focus_role: "error", field_height: "tall" }, { focus_role: "error" }, { focusRole: "error" }],
      [{ field_look: "underline", field_label: "constructor" }, { look: "underline" }, { look: "underline" }],
      [{ field_label: "inside_field", field_focus_role: false }, { label: "inside_field" }, { label: "inside_field" }],
    ] as const) {
      const copy = inlineThemeFromPreset({ controls });
      expect(copy).toEqual({ field_defaults: fields });
      const { theme, problems } = validateTheme(copy);
      expect(problems).toEqual([]);
      expect(readFieldDefaults(resolveTokens(base, theme).design)).toEqual(painted);
    }
  });

  it("rejects off-list words, raw colours and other record-only fields in inline JSON", () => {
    const { theme, problems } = validateTheme({
      field_defaults: { look: "not-a-look", label: "beside", focus_role: "#123456", field_look: "filled" },
      dyn: { shape: { radius_px: 8 } }, typography: { headline_weight: 600 },
    });
    expect(theme).toBeNull();
    // X10 / ruling C-34: dyn is now the funnel's own optional group (its groups are checked by the funnel theme PUT).
    expect(problems.map(p => p.path).sort()).toEqual([
      "theme.field_defaults.field_look", "theme.field_defaults.focus_role",
      "theme.field_defaults.label", "theme.field_defaults.look", "theme.typography.headline_weight",
    ]);
  });
});

describe("presetCopyDrops", () => {
  it("names each stored type setting without an inline counterpart and the spacing label", () => {
    const rec: ThemeRecord = { ...preset, spacing: "cozy", typography: {
      ...preset.typography, headline_font: "Newsreader", body_font: "Inter", font_media: "fonts/brand.woff2",
      headline_px: 36, headline_weight: 700, line_height: "normal", small_labels: "as_written",
    } };
    expect(presetCopyDrops(rec).sort()).toEqual([
      "Base text size", "Body font", "Headline font", "Headline size", "Headline weight", "Line height",
      "Small labels", "Spacing label", "Uploaded font",
    ]);
    expect(inlineThemeFromPreset(rec).typography).toEqual({ display_size: "m" });
    expect(presetCopyDrops({ typography: { headline_font: "Roboto", body_font: "Inter" } })).toEqual(["Body font"]);
    expect(presetCopyDrops({ typography: { base_px: 16 } })).toEqual(["Base text size"]);
    expect(presetCopyDrops({ spacing: "cozy", future_setting: false })).toEqual(["Spacing label", "Future setting"]);
  });

  it("names every non-empty dynamic group, including shapes and groups added later", () => {
    const rec = { dyn: {
      shape: { radius_px: 0 }, links: { colour: "accent" }, motion: { enter: "none" },
      popups: { backdrop: 20 }, toast: { corner: "pill" }, checkout: { badge: "success" },
      card_look: { picture: "square" }, number_look: { look: "big" }, visuals: { line: "#123456" },
      future_group: { enabled: false }, empty_group: {},
    } };
    expect(presetCopyDrops(rec).sort()).toEqual([
      "Card look", "Checkout", "Future group", "Links", "Motion", "Number answers", "Pop-ups", "Shapes", "Short messages", "Visuals",
    ]);
    expect(inlineThemeFromPreset(rec)).toEqual({});
  });

  it("reports unrecognised saved controls and returns an empty list when all stored settings fit", () => {
    expect(presetCopyDrops({ controls: { field_label: "beside", field_focus_role: "#123456", field_look: "filled" } }))
      .toEqual(["Field label", "Focus colour"]);
    const onlyCarried = { ...preset, typography: { headline_font: "Roboto", body_font: "Manrope", display_size: "l" },
      dyn: { shape: {} } };
    expect(presetCopyDrops(onlyCarried)).toEqual([]);
    expect(presetCopyDrops(null)).toEqual([]);
  });
});

it("matches pre-change tokens and CSS byte for byte when the three inline keys are absent", () => {
  const directory = "api/src/public/leadgen/designs";
  const scratch = mkdtempSync(join(tmpdir(), "inline-preset-"));
  try {
    // Load the resolver and stylesheet together so their private design symbols agree.
    const archive = execFileSync("git", ["archive", "340161b9", directory, "api/src/public/view-models/media-url.ts"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 8 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-", "-C", scratch], { input: archive });
    const load = (file: string) => requireTypeScript(join(scratch, directory, file), import.meta.url);
    const previous = load("theme.ts").resolveTokens as typeof resolveTokens;
    const previousCss = load("default-funnel/styles.ts").funnelChromeCss as typeof funnelChromeCss;
    const themes: Array<ThemeJson | null> = [
      ...liveThemes.map(row => row.theme_json === null ? null : JSON.parse(row.theme_json)),
      {}, { field_defaults: {} }, { field_defaults: { min_height: "large" }, button_defaults: { min_height: "s" } },
      { palette: { page_background: "#171B21" }, field_defaults: { min_height: "medium" } },
    ];
    for (const theme of themes) {
      const before = previous(base, theme);
      const after = resolveTokens(base, theme);
      expect(JSON.stringify(after)).toBe(JSON.stringify(before));
      expect(funnelChromeCss(after.design)).toBe(previousCss(before.design));
      expect(funnelChromeCss(after.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }))
        .toBe(previousCss(before.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
