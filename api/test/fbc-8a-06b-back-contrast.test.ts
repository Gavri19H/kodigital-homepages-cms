import { describe, expect, it } from "vitest";
import { renderBackButton } from "../src/public/leadgen/components/presets";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, followTheme, FUNNEL_TOKEN_ROLES, resolveTokens, type EffectiveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { visiblePage } from "./helpers/leadgen-visible-paint";

const base = getFunnelDesign("default-funnel");
// A1-report.md, “What was built”. Light uses the base muted text role.
const light: ThemeRecord = {
  id: "thm_a1_light", name: "A1 Light",
  roles: { brand_primary: "#1B5FD6", accent: "#E86A10", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const dark: ThemeRecord = {
  ...light, id: "thm_a1_dark", name: "A1 Dark",
  roles: { ...light.roles, brand_primary: "#A00101", accent: "#389150", page_bg: "#1C1F2F",
    card: "#383A4B", text: "#FFFFFF" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
};

function backPaint(tokens: EffectiveTokens, config: FrameConfig, hover = false) {
  const { frame } = effectiveFrame(config);
  const html = renderQuoteFrame({
    frame, effectiveTokens: tokens, sectionsHtml: "", bannersMountHtml: "", sectionCount: 2,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const sheet = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  // The probe reads one desktop rule per line. Include the frame's inline
  // stylesheets in source order, after the shared desktop rules.
  const inlineSheets = Array.from(html.matchAll(/<style>([\s\S]*?)<\/style>/g), match => match[1]!.replaceAll("}", "}\n"));
  const css = [sheet.split("\n@media")[0], ...inlineSheets].join("\n");
  // The static cascade probe ignores state selectors. For the hover check,
  // match the rendered button at the same specificity as .lg-back:hover.
  const { visible } = visiblePage(hover ? css.replaceAll(".lg-back:hover", ".lg-back[data-lg-back]") : css, html);
  const back = visible.find(node => node.el.attrs.has("data-lg-back"))!;
  const frameBg = visible.find(node => node.classes.includes("lg-frame-background"))!;
  const ancestors = back.el.ancestors.map(index => visible.find(node => node.el.index === index)!);
  const fill = [back, ...ancestors, frameBg].map(node => node.style.get("background")?.value)
    .find(value => value && value !== "none" && value !== "transparent");
  return { ink: back.style.get("color")!.value, fill: fill! };
}

describe.each([
  { record: dark, muted: "#8696A6", cardInk: "#FFFFFF", pageRatio: 5.38, cardRatio: 11.20, buttonRatio: 11.20 },
  { record: light, muted: "#4A5568", cardInk: "#4A5568", pageRatio: 7.53, cardRatio: 7.53, buttonRatio: 16.24 },
])("$record.name", ({ record, muted, cardInk, pageRatio, cardRatio, buttonRatio }) => {
  const tokens = resolveTokens(base, { theme_id: record.id }, null, record);

  it.each(["text", "icon_text"] as const)("measures the transparent %s link on the frame's selected fill", style => {
    for (const position of ["in_card", "below_card"] as const) {
      const back = { style, position };
      const page = backPaint(tokens, { back, background: { role: "page_background" } });
      expect(page).toEqual({ ink: muted, fill: record.roles.page_bg });
      expect(contrastRatioAA(page.ink, page.fill)).toEqual({ ratio: pageRatio, passes: true });
      const card = backPaint(tokens, { back, background: { role: "card_background" } });
      expect(card).toEqual({ ink: cardInk, fill: record.roles.card });
      expect(contrastRatioAA(card.ink, card.fill)).toEqual({ ratio: cardRatio, passes: true });
    }
  });

  it.each(["button", "round_icon"] as const)("draws %s with primary text on its own card fill", style => {
    for (const role of ["page_background", "card_background"] as const) {
      const { ink, fill } = backPaint(tokens, { back: { style }, background: { role } });
      expect([ink, fill]).toEqual([record.roles.text, record.roles.card]);
      expect(contrastRatioAA(ink, fill)).toEqual({ ratio: buttonRatio, passes: true });
    }
  });

  it("keeps the primary hover ink on the page", () => {
    const { ink, fill } = backPaint(tokens, {}, true);
    expect(ink).toBe(record.roles.text);
    expect(contrastRatioAA(ink, fill)?.passes).toBe(true);
  });
});

const neutralPalette = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, "#777777"]));

it.each([
  { page: "#1C1F2F", ink: "#FFFFFF" },
  { page: "#000000", ink: base.backButton.color },
])("measures a standalone Back link on $page when the theme picks the legacy inks", ({ page, ink }) => {
  const { design } = resolveTokens(base, { palette: {
    page_background: page, text_muted: base.backButton.color, text_primary: base.backButton.hoverColor,
  } });
  const button = renderBackButton({ type: "BackButton", question_id: "back" }, design);
  const html = `<div data-funnel-design="${design.id}">${button}</div>`;
  const back = visiblePage(funnelChromeCss(design), html).visible.find(node => node.el.attrs.has("data-lg-back"))!;
  expect(back.style.get("color")!.value).toBe(ink);
  expect(contrastRatioAA(ink, page)?.passes).toBe(true);
});

it("uses the strongest palette ink when the preferred text role misses 4.5", () => {
  const tokens = resolveTokens(base, { palette: {
    ...neutralPalette, page_background: "#333333", card_background: "#444444",
    text_muted: "#555555", text_primary: "#666666", success: "#AAAAAA", accent: "#CCEEDD",
  } });
  for (const style of ["text", "button"] as const) {
    const { ink, fill } = backPaint(tokens, { back: { style } });
    expect(ink).toBe(tokens.roles.accent);
    expect(contrastRatioAA(ink, fill)?.passes).toBe(true);
  }
});

it("can use a readable palette role even when the primary button has its own text override", () => {
  const tokens = resolveTokens(base, { palette: {
    ...neutralPalette, page_background: "#222222", card_background: "#333333", button_primary_text: "#CECECE",
  }, button_defaults: { text_role: "text_muted" } });
  expect(tokens.design.primaryButton.color).toBe("#777777");
  for (const style of ["text", "button"] as const) {
    const { ink, fill } = backPaint(tokens, { back: { style } });
    expect(ink).toBe(tokens.roles.button_primary_text);
    expect(contrastRatioAA(ink, fill)?.passes).toBe(true);
  }
});

it("compares black and white per surface when all palette inks miss 4.5", () => {
  // Both black and white pass on both greys. The better ink changes between them.
  const tokens = resolveTokens(base, { palette: {
    ...neutralPalette, page_background: "#757575", card_background: "#767676",
  } });
  for (const [style, winner, other] of [["text", "#FFFFFF", "#000000"], ["button", "#000000", "#FFFFFF"]] as const) {
    const { ink, fill } = backPaint(tokens, { back: { style } });
    expect(ink).toBe(winner);
    expect(contrastRatioAA(ink, fill)!.ratio).toBeGreaterThan(contrastRatioAA(other, fill)!.ratio);
    expect(contrastRatioAA(ink, fill)?.passes).toBe(true);
  }
});

it("composites translucent inks and button fills over the selected frame background", () => {
  const tokens = resolveTokens(base, { palette: {
    ...neutralPalette, page_background: "#111111", card_background: "#FFFFFF11",
    text_muted: "#FFF0", text_primary: "#000000", accent: "#DDDDDD",
  } });
  const link = backPaint(tokens, { back: { style: "text" } });
  const button = backPaint(tokens, { back: { style: "button" } });
  expect(link).toEqual({ ink: "#DDDDDD", fill: "#111111" });
  expect(button).toEqual({ ink: "#DDDDDD", fill: "#FFFFFF11" });
  expect(contrastRatioAA(button.ink, "#212121")?.passes).toBe(true);
  const overAccent = backPaint(tokens, { back: { style: "button" }, background: { role: "accent" } });
  expect(overAccent).toEqual({ ink: "#000000", fill: "#FFFFFF11" });
  expect(contrastRatioAA(overAccent.ink, "#DFDFDF")?.passes).toBe(true);
});

it("uses the painted brand, sticky progress and scoped footer backgrounds", () => {
  const tokens = resolveTokens(base, { palette: {
    ...neutralPalette, page_background: "#111111", brand_primary: "#FFFFFF", text_muted: "#333333", text_primary: "#FFFFFF",
  } });
  const background = { role: "page_background", style: "brand" } as const;
  const back = { style: "icon_text", position: "beside_progress" } as const;
  expect(backPaint(tokens, { background, back })).toEqual({ ink: "#333333", fill: "#FFFFFF" });
  expect(backPaint(tokens, { background, back, progress: { sticky: true } })).toEqual({ ink: "#FFFFFF", fill: "#111111" });
  const footer = { palette_scope: { background: "page_background" } } as const;
  const inFooter = { ...back, position: "footer" } as const;
  expect(backPaint(tokens, { background, back: inFooter, footer })).toEqual({ ink: "#FFFFFF", fill: "#111111" });
  expect(backPaint(tokens, { background, back: inFooter, footer: { ...footer, enabled: false } }))
    .toEqual({ ink: "#333333", fill: "#FFFFFF" });
  const hovered = backPaint(tokens, { background, back }, true);
  expect(contrastRatioAA(hovered.ink, hovered.fill)?.passes).toBe(true);
});

it("rejects a role just below 4.5 before rounding", () => {
  // #6F7975 on white measures 4.49898:1.
  const tokens = resolveTokens(base, null, { palette: { text_muted: "#6F7975" } }, light);
  expect(backPaint(tokens, {})).toEqual({ ink: light.roles.text, fill: "#FFFFFF" });
});

it.each(liveThemes)("emits the original Back rules byte for byte for live funnel $id", row => {
  const { design } = resolveTokens(base, row.theme_json === null ? null : JSON.parse(row.theme_json));
  expect(followTheme(design)).toBe(false);
  const css = funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
  const baseRule = `${DEFAULT_FUNNEL_SCOPE} .lg-back`;
  const buttonRule = `${DEFAULT_FUNNEL_SCOPE} .lg-frame-back--button .lg-back`;
  expect(css.split("\n").filter(line => line.startsWith(`${baseRule}{`) || line.startsWith(`${baseRule}:hover{`) ||
    line.startsWith(`${buttonRule}{`))).toEqual([
    `${baseRule}{background:none;border:0;cursor:pointer;color:#718096;font-size:0.875rem;font-family:inherit;` +
      `padding:0;display:inline-flex;align-items:center;gap:${design.spacing.xs};min-height:44px}`,
    `${baseRule}:hover{color:#1B3A5C}`,
    `${buttonRule}{background:${design.color.card};border:${design.input.border};` +
      `border-radius:${design.primaryButton.borderRadius};padding:${design.spacing.sm} ${design.spacing.md}}`,
  ]);
});
