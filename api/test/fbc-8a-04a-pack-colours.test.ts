import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  contrastRatioAA, followTheme, FUNNEL_TOKEN_ROLES, isDarkPage, resolveTokens, type EffectiveTokens, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { dynThemeCss, dynThemeCssVars } from "../src/public/leadgen/designs/theme-dyn";
import { renderRating, RATING_COLOURS } from "../src/public/leadgen/dynamic/l6/rating";
import { __resetDynamicRegistryForTests, dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const base = getFunnelDesign();
// A1-report.md, "What was built". Soft fill and border use the base design.
const dark: ThemeRecord = {
  id: "thm_a1_dark", name: "A1 Dark",
  roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
    accent: "#389150", success: "#0E7C3A", error: "#B23A2C" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const light: ThemeRecord = {
  ...dark, id: "thm_a1_light", name: "A1 Light",
  roles: { ...dark.roles, page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36",
    brand_primary: "#1B5FD6", accent: "#E86A10" },
  extra_roles: {},
};

type Vars = Record<string, string>;
const clientCore = "../src/public/leadgen/dynamic/l6/client/core";
let themeColor: (token: string, root: { getPropertyValue(key: string): string }) => string;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  // Load the real chart palette reader in Node, outside the Worker DOM types.
  ({ themeColor } = await import(/* @vite-ignore */ clientCore));
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function declarations(css: string): Vars {
  return Object.fromEntries(Array.from(css.matchAll(/(--lg-[\w-]+):([^;}]+)/g), match => [match[1]!, match[2]!]));
}

function colour(expression: string, vars: Vars): string {
  const ref = /^var\((--[\w-]+)(?:,(.*))?\)$/.exec(expression);
  if (!ref) return expression;
  const value = vars[ref[1]!] ?? ref[2];
  if (value === undefined) throw new Error(`Missing CSS colour ${ref[1]}`);
  return colour(value, vars);
}

function style(node: MiniNode, property: string): string {
  return node.getAttribute("style")!.split(";").find(rule => rule.startsWith(property + ":"))!.slice(property.length + 1);
}

function ratio(ink: string, surface: string): number {
  const result = contrastRatioAA(ink, surface);
  if (!result) throw new Error(`Expected hex colours, got ${ink} on ${surface}`);
  return result.ratio;
}

function roleBlock(roles: EffectiveTokens["roles"]): string {
  return ":root{" + FUNNEL_TOKEN_ROLES.map(role => `--lg-dyn-role-${role}:${roles[role]}`).join(";") + "}";
}

// a1019481 serialized the registered defaults, their rules, then the roles.
function legacyCss(roles: EffectiveTokens["roles"]): string {
  const vars = dynThemeCssVars(null);
  expect(vars).toMatchObject({
    "--lg-dyn-visuals-line": "primary", "--lg-dyn-visuals-fill": "primary-wash",
    "--lg-dyn-visuals-labels": "text", "--lg-dyn-visuals-track": "border",
  });
  const defaults = Object.keys(vars).sort().map(key => key + ":" + vars[key]).join(";");
  const rules = dynThemeGroups().map(group => group.css?.(group.defaults) ?? "").join("");
  return ":root{" + defaults + "}" + rules + roleBlock(roles);
}

describe.each([dark, light])("$name", record => {
  const tokens = resolveTokens(base, { theme_id: record.id }, null, record);
  const { roles } = tokens;

  it("appends a highest-contrast theme ink for every role and the wash", () => {
    expect(followTheme(tokens)).toBe(true);
    expect(isDarkPage(roles.page_background)).toBe(record === dark);
    const css = dynThemeCss(record, roles);
    expect(dynThemeCss(record)).toBe(css);
    expect(css).toContain(roleBlock(roles) + ":root{--lg-dyn-ink-");
    const vars = declarations(css);
    const wash = vars["--lg-dyn-ink-wash"]!;
    expect(wash).toBe(record === dark ? roles.card_background : roles.surface_wash);
    expect(ratio(wash, roles.page_background)).toBeLessThan(3);
    for (const [name, surface] of Object.entries({ ...roles, wash })) {
      const ink = vars[`--lg-dyn-ink-on-${name}`]!;
      expect(Object.values(roles)).toContain(ink);
      expect(ratio(ink, surface)).toBe(Math.max(...Object.values(roles).map(value => ratio(value, surface))));
    }
    const backdrop = vars["--lg-dyn-ink-backdrop"]!;
    expect(ratio(backdrop, "#000")).toBeLessThan(ratio(roles.page_background, "#000"));
    expect(ratio(roles.text_primary, backdrop)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(RATING_COLOURS)("paints readable %s stars and avatar with the original Studio fallbacks", picked => {
    const vars = declarations(dynThemeCss(record, roles));
    const doc = parseHtml(renderRating({ colour: picked, stars: 1.5, show: "stars_avatar", avatar: { letter: "A" } }));
    const star = doc.querySelector('[data-lg-rating-star="full"]')!;
    const half = doc.querySelector('[data-lg-rating-star="half"]')!;
    const ink = star.querySelector("path")!.getAttribute("fill")!;
    const halfInk = half.querySelector("path")!.getAttribute("fill")!;
    const fill = style(star, "background");
    expect(ink).toBe(`var(--lg-dyn-ink-on-${picked},var(--lg-dyn-role-card_background,var(--lg-card)))`);
    expect(halfInk).toBe(`var(--lg-dyn-ink-on-${picked}-and-border,var(--lg-dyn-role-card_background,var(--lg-card)))`);
    expect(style(half.querySelector("span")!, "background")).toBe(fill);
    expect(colour(fill, vars)).toBe(roles[picked]);
    expect(ratio(colour(ink, vars), colour(fill, vars))).toBeGreaterThanOrEqual(3);
    for (const surface of [fill, style(half, "background")]) {
      expect(ratio(colour(halfInk, vars), colour(surface, vars))).toBeGreaterThanOrEqual(3);
    }

    const avatar = doc.querySelector("[data-lg-rating-avatar]")!;
    const circle = style(avatar, "background");
    const letter = style(avatar, "color");
    expect(circle).toBe("var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))");
    expect(letter).toBe("var(--lg-dyn-ink-on-wash,var(--lg-dyn-role-text_primary,var(--lg-text)))");
    expect(ratio(colour(letter, vars), colour(circle, vars))).toBeGreaterThanOrEqual(4.5);
    const studio = { "--lg-card": base.color.card, "--lg-primary-wash": base.color.primaryWash, "--lg-text": base.page.textColor };
    expect([ink, halfInk, circle, letter].map(expression => colour(expression, studio)))
      .toEqual([base.color.card, base.color.card, base.color.primaryWash, base.page.textColor]);
  });

  it("resolves the chart defaults through the chart reader on the page and card", () => {
    const vars = declarations(dynThemeCss(record, roles));
    const root = { getPropertyValue: (key: string) => colour(vars[key] ?? "", vars) };
    const scope = { ...vars, "--lg-primary": roles.brand_primary, "--lg-border": roles.border };
    expect(themeColor("labels", root)).toBe("currentColor");
    const line = colour(themeColor("line", root), scope);
    const track = colour(themeColor("track", root), scope);
    expect(colour(themeColor("fill", root), scope)).toBe(vars["--lg-dyn-ink-wash"]);
    expect(track).toBe(record === dark ? roles.text_muted : roles.border);
    for (const background of [roles.page_background, roles.card_background]) {
      expect(ratio(tokens.design.page.textColor, background)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(line, background)).toBeGreaterThanOrEqual(3);
    }
    expect(ratio(line, track)).toBeGreaterThanOrEqual(3);
  });
});

it("preserves authored chart colours, including explicit choices equal to former defaults", () => {
  const visuals = { fill: "primary-wash", track: "border", line: "primary", labels: "#aBcDeF" };
  const vars = declarations(dynThemeCss({ ...dark, dyn: { visuals } }));
  for (const [name, value] of Object.entries(visuals)) expect(vars[`--lg-dyn-visuals-${name}`]).toBe(value);
});

it("keeps the complete default and light inline stylesheets", () => {
  expect(dynThemeCss(null)).toBe(legacyCss(resolveTokens(base).roles));
  const tokens = resolveTokens(base, { palette: { page_background: "#faf3ef", card_background: "#fcfaf9", accent: "#6935ac" } });
  expect(followTheme(tokens)).toBe(false);
  expect(dynThemeCss(null, tokens.roles)).toBe(legacyCss(tokens.roles));
});

it.each(liveThemes)("keeps the complete dynamic stylesheet for live funnel $id", row => {
  const tokens = resolveTokens(base, row.theme_json === null ? null : JSON.parse(row.theme_json));
  expect(followTheme(tokens)).toBe(false);
  expect(isDarkPage(tokens.roles.page_background)).toBe(false);
  expect(dynThemeCss(null, tokens.roles)).toBe(legacyCss(tokens.roles));
});

it("uses the resolved inline page and mixes a wash when the surface roles have no soft fill", () => {
  const tokens = resolveTokens(base, { palette: { page_background: "#fff" } }, { palette: {
    page_background: "#123", card_background: "#fff", surface_wash: "#fff", border: "#fff",
    button_secondary_bg: "#fff", text_primary: "#fff",
  } });
  expect(followTheme(tokens)).toBe(true);
  const vars = declarations(dynThemeCss(null, tokens.roles));
  // 12% white mixed into the shorthand page colour #112233.
  expect(vars["--lg-dyn-ink-wash"]).toBe("#2e3d4b");
  expect(ratio(vars["--lg-dyn-ink-on-wash"]!, vars["--lg-dyn-ink-wash"]!)).toBeGreaterThanOrEqual(4.5);
});

it.each([
  { page: "#ddd", text: "#fff" },
  { page: "#aab", text: "#222" },
])("adjusts the backdrop until $text reads on a shade darker than $page", ({ page, text }) => {
  const record = { ...light, roles: { ...light.roles, page_bg: page, text } };
  const backdrop = declarations(dynThemeCss(record))["--lg-dyn-ink-backdrop"]!;
  expect(ratio(backdrop, "#000")).toBeLessThan(ratio(page, "#000"));
  expect(ratio(text, backdrop)).toBeGreaterThanOrEqual(4.5);
});
