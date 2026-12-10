import { expect, it, vi } from "vitest";
import { renderBackButton } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, followTheme, resolveTokens, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";

const base = getFunnelDesign("default-funnel");
const back = { type: "BackButton", question_id: "frame_back" } as const;
// The BackButton HTML emitted by a1019481 for the frame's default label.
const legacyBack = '<button type="button" class="lg-back" data-component-type="BackButton" data-question-id="frame_back"' +
  ' data-lg-back style="color:#718096" aria-label="Back"><span aria-hidden="true">&#8592;</span> Back</button>';

// A1-report.md, “What was built”. Light inherits the base muted text role.
const light: ThemeRecord = {
  id: "thm_a1_light", name: "A1 Light",
  roles: {
    brand_primary: "#1B5FD6", accent: "#E86A10", page_bg: "#FFFFFF", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const dark: ThemeRecord = {
  ...light, id: "thm_a1_dark", name: "A1 Dark",
  roles: {
    ...light.roles, brand_primary: "#A00101", accent: "#389150", page_bg: "#1C1F2F",
    card: "#383A4B", text: "#FFFFFF",
  },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
};

it.each([
  { record: light, muted: base.page.textSecondaryColor },
  { record: dark, muted: "#8696A6" },
])("renders $record.name Back with muted text and primary text on hover", ({ record, muted }) => {
  const tokens = resolveTokens(base, { theme_id: record.id }, null, record);
  const { design, roles } = tokens;
  expect(followTheme(tokens)).toBe(true);
  expect(design.backButton.color).toBe(muted);
  expect(design.backButton.hoverColor).toBe(record.roles.text);
  expect(contrastRatioAA(design.backButton.color, roles.page_background)?.ratio).toBeGreaterThanOrEqual(4.5);

  const html = renderBackButton(back, design);
  expect(html).toContain('class="lg-back"');
  expect(html).not.toContain(' style=');
  const css = funnelChromeCss(design);
  const resting = css.match(/\.lg-back\{([^}]+)\}/)?.[1];
  expect(resting?.split(";")).toContain(`color:${roles.text_muted}`);
  expect(css).toContain(`.lg-back:hover{color:${roles.text_primary}}`);
});

it.each([
  { page: "#1C1F2F", follows: true },
  { page: "#FFFFFF", follows: false },
])("uses the gate on $page even when both text roles match the legacy Back colours", ({ page, follows }) => {
  const tokens = resolveTokens(base, { palette: {
    page_background: page, text_muted: base.backButton.color, text_primary: base.backButton.hoverColor,
  } });
  expect(followTheme(tokens)).toBe(follows);
  expect(tokens.design.backButton).toStrictEqual(base.backButton);
  expect(renderBackButton(back, tokens.design).includes(' style="color:#718096"')).toBe(!follows);
});

// Force just the non-serialized decision during resolution, as in fbc-8a-03-roles.
function resolveWithGateOff(theme: ThemeJson | null) {
  const define = Object.defineProperty;
  const spy = vi.spyOn(Object, "defineProperty").mockImplementation((object, key, descriptor) =>
    define(object, key, typeof key === "symbol" && key.description === "lgFollowTheme"
      ? { ...descriptor, value: false } : descriptor));
  try {
    return resolveTokens(base, theme);
  } finally {
    spy.mockRestore();
  }
}

it.each(liveThemes)("preserves Back markup and serialized tokens for live funnel $id", row => {
  const theme = row.theme_json === null ? null : JSON.parse(row.theme_json);
  const tokens = resolveTokens(base, theme);
  const off = resolveWithGateOff(theme);
  expect(followTheme(tokens)).toBe(false);
  expect(tokens.design.backButton).toStrictEqual(off.design.backButton);
  expect(tokens.design.backButton).toStrictEqual(base.backButton);
  expect(JSON.stringify(tokens)).toBe(JSON.stringify(off));

  const { frame } = effectiveFrame(JSON.parse(row.frame_config_json));
  const html = renderQuoteFrame({
    frame, effectiveTokens: tokens, sectionsHtml: "", bannersMountHtml: "", sectionCount: 2,
    root: { funnelId: String(row.id), funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  expect(html).toContain(legacyBack);
});
