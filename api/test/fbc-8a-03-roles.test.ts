import { describe, expect, it, vi } from "vitest";
import { renderCardPanel, renderQuestionHeadline } from "../src/public/leadgen/components/presets";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  contrastRatioAA, followTheme, resolveTokens, type EffectiveTokens, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const base = getFunnelDesign("default-funnel");
// A1-report.md, "What was built". Soft fill and border were left at their defaults.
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

function expectAA(ink: string, background: string) {
  expect(contrastRatioAA(ink, background), `${ink} on ${background}`).toMatchObject({ passes: true });
}

function frameHtml(tokens: EffectiveTokens, config: FrameConfig) {
  const { frame } = effectiveFrame(config);
  return renderQuoteFrame({
    effectiveTokens: tokens, frame, sectionsHtml: "", bannersMountHtml: "", sectionCount: 1,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
}

// Force the decision at its non-serialized stash for just this synchronous
// resolution. Palette, typography, component defaults and frame inputs stay real.
function resolveWithGateOff(...args: Parameters<typeof resolveTokens>): EffectiveTokens {
  const define = Object.defineProperty;
  const spy = vi.spyOn(Object, "defineProperty").mockImplementation((object, key, descriptor) =>
    define(object, key, typeof key === "symbol" && key.description === "lgFollowTheme"
      ? { ...descriptor, value: false } : descriptor));
  try {
    return resolveTokens(...args);
  } finally {
    spy.mockRestore();
  }
}

describe.each([light, dark])("$name generic parts", record => {
  const tokens = resolveTokens(base, { theme_id: record.id }, null, record);
  const { design, roles } = tokens;

  it("reads headings and subheadings on both the page and the question card", () => {
    expect(followTheme(tokens)).toBe(true);
    expect(design.headline.color).toBe(roles.text_primary);
    // A1 Dark muted text is 5.38:1 on the page but only 3.69:1 on the card.
    expect(design.subheadline.color).toBe(record === dark ? roles.text_primary : roles.text_muted);
    for (const background of [design.page.backgroundColor, design.questionCard.background]) {
      expectAA(design.headline.color, background);
      expectAA(design.subheadline.color, background);
    }
  });

  it("keeps picked buttons and card labels readable in resting, hover and selected states", () => {
    expect(design.iconCard.background).toBe(roles.card_background);
    expect(design.iconCard.titleColor).toBe(roles.text_primary);
    expect(design.iconCard.selectedBorderColor).toBe(roles.brand_primary);
    expect(design.iconCard.selectedBackground).toBe(record === dark ? roles.page_background : roles.surface_wash);
    for (const background of [design.iconCard.background, design.iconCard.hoverBackground, design.iconCard.selectedBackground]) {
      expectAA(design.page.textColor, background);
      expectAA(design.iconCard.titleColor, background);
    }
    expectAA(design.page.textSecondaryColor, design.iconCard.selectedBackground);
    expect(design.color.card).toBe(roles.card_background);
  });

  it("paints card panels from the theme, including wash and ghost surfaces", () => {
    const panel = design.cardPanel;
    expect(panel.backgroundCard).toBe(roles.card_background);
    for (const background of [panel.backgroundCard, panel.backgroundWash, panel.backgroundGhost]) {
      expectAA(design.page.textColor, background);
    }
    expect(renderCardPanel({ type: "CardPanel", question_id: "panel" }, design as typeof base))
      .toContain(`background:${roles.card_background}`);
  });

  it("reads footer trust, legal, disclosure and link text on the footer band", () => {
    const footer = design.footerBar;
    expect(footer.background).toBe(record === dark ? roles.page_background : roles.surface_wash);
    expect(footer.textColor).toBe(roles.text_muted);
    for (const ink of [footer.textColor, footer.trustColor, footer.linkColor, design.validation.helperColor]) {
      expectAA(ink, footer.background);
    }
  });
});

it("separates the A1 Dark progress track from the page, card and bar fill", () => {
  const { design, roles } = resolveTokens(base, null, null, dark);
  expect(design.progress.trackColor).toBe(roles.border);
  expect(design.progress.fillColor).toBe(roles.brand_primary);
  for (const background of [design.page.backgroundColor, design.questionCard.background, design.progress.fillColor]) {
    expectAA(design.progress.trackColor, background);
  }
  expectAA(design.progress.textColor, design.page.backgroundColor);
});

it("uses readable authored roles on a dark inline theme and respects a part's own colour pick", () => {
  const { design, roles } = resolveTokens(base, { palette: {
    page_background: "#112233", card_background: "#223344", text_primary: "#FFFFFF",
    text_muted: "#CCDDEE", surface_wash: "#334455", border: "#BBDDFF", brand_primary: "#FFEEAA",
  } });
  expect(design.subheadline.color).toBe(roles.text_muted);
  expect(design.iconCard.selectedBackground).toBe(roles.surface_wash);
  expect(design.footerBar.background).toBe(roles.surface_wash);
  expect(design.progress.trackColor).toBe(roles.border);
  const heading = renderQuestionHeadline({
    type: "QuestionHeadline", question_id: "heading", props: { text: "Heading" },
    design_overrides: { featureColor: "brand_primary" },
  }, design as typeof base);
  expect(heading).toContain(`color:${roles.brand_primary}`);
});

it("sets scoped footer variables on both footer forms and honours each explicit role", () => {
  const tokens = resolveTokens(base, null, null, dark);
  const blocks = [{ type: "about_paragraph", text: "About" }] as const;
  for (const footer of [{ description: "About" }, { blocks: [...blocks] }]) {
    const html = frameHtml(tokens, { template: "centered", footer });
    expect(html).toContain("--lg-footer-bg:var(--lg-role-page_background)");
    expect(html).toContain("--lg-footer-fg:var(--lg-role-text_muted)");
    expect(html).toContain("--lg-footer-link:var(--lg-role-text_muted)");
  }
  const scoped = frameHtml(tokens, { template: "centered", footer: { blocks: [...blocks],
    palette_scope: { background: "button_primary_text" } } });
  expect(scoped).toContain("--lg-footer-bg:var(--lg-role-button_primary_text)");
  expect(scoped).toContain("--lg-footer-fg:var(--lg-role-page_background)");
  expect(scoped).toContain("--lg-footer-link:var(--lg-role-brand_primary)");
  const picked = frameHtml(tokens, { template: "centered", footer: {
    palette_scope: { background: "page_background", text: "text_primary", link: "button_primary_text" },
  } });
  expect(picked).toContain("--lg-footer-fg:var(--lg-role-text_primary)");
  expect(picked).toContain("--lg-footer-link:var(--lg-role-button_primary_text)");
});

it("forcing the gate off bypasses the derived colours even for A1 Dark", () => {
  const off = resolveWithGateOff(base, null, null, dark);
  expect(followTheme(off)).toBe(false);
  expect(off.design.headline.color).toBe(base.headline.color);
  expect(off.design.iconCard.selectedBackground).toBe(base.iconCard.selectedBackground);
  expect(off.design.footerBar).toEqual(base.footerBar);
  expect(off.roles).toEqual(resolveTokens(base, null, null, dark).roles);
});

it.each(liveThemes)("matches forced-off design, roles and frame for live funnel $id", row => {
  const theme = row.theme_json === null ? null : JSON.parse(row.theme_json);
  const actual = resolveTokens(base, theme);
  const off = resolveWithGateOff(base, theme);
  expect(followTheme(actual)).toBe(false);
  expect(actual.design).toStrictEqual(off.design);
  expect(actual.roles).toStrictEqual(off.roles);
  const config = JSON.parse(row.frame_config_json);
  expect(frameHtml(actual, config)).toBe(frameHtml(off, config));
});
