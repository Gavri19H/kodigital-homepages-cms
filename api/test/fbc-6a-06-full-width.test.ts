import { afterEach, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as theme from "../src/public/leadgen/designs/theme";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";

const base = getFunnelDesign();
const light: theme.ThemeRecord = {
  id: "thm_layout", name: "Light layout",
  roles: { page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", brand_primary: "#1B5FD6",
    accent: "#E86A10", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

function textPart(id: string): LeadgenComponentNode {
  return { type: "TextBlock", question_id: id, props: { text: id } };
}

const content = { components: [
  textPart("intro"),
  { type: "Columns", question_id: "split", props: { ratio: "50/50", mobile: "keep" },
    children: [textPart("Left"), textPart("Right")] },
  { type: "GridContainer", question_id: "tiles", props: { columnsDesktop: 2, columnsMobile: 1 },
    children: [textPart("First"), textPart("Second")] },
] satisfies LeadgenComponentNode[] };

function render(tokens: theme.EffectiveTokens, frame = effectiveFrame("centered").frame) {
  expect(validateSectionContent(content).errors).toEqual([]);
  const { sections } = makeResolved([{ public_id: "lgs_layout", content_version: 1 }]);
  Object.assign(sections[0]!.section, { headline_text: "Layout", content_json: JSON.stringify(content) });
  const html = renderQuoteFrame({
    frame, effectiveTokens: tokens,
    sectionsHtml: renderVariantSectionsHtml(sections, tokens.design, frame, tokens.theme_controls),
    bannersMountHtml: LG_BANNERS_MOUNT_HTML, sectionCount: sections.length,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  return { html, css: funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }) };
}

afterEach(() => { vi.restoreAllMocks(); });

it.each([
  { name: "light saved theme", tokens: theme.resolveTokens(base, { theme_id: light.id }, null, light) },
  { name: "dark inline theme", tokens: theme.resolveTokens(base, { palette: { page_background: "#1C1F2F" } }) },
])("gives Columns and Grid the desktop page width inside the narrow $name frame", ({ tokens }) => {
  expect(theme.followTheme(tokens)).toBe(true);
  const { html, css } = render(tokens);
  const card = parseHtml(html).querySelector(".lg-frame-slot--w-m .lg-content .lg-question-card")!;
  expect(card.querySelector(".lg-columns")?.getAttribute("data-ratio")).toBe("50/50");
  expect(card.querySelector(".lg-grid-container")?.getAttribute("style")).toContain("--lg-gc-cols-d:2");
  expect(css).toContain(`.lg-frame-slot--w-m{max-width:${tokens.design.cardPanel.widthM}}`);

  const desktop = css.split("\n").find(line =>
    line.startsWith(`@container lg-page (min-width: ${tokens.design.breakpoints.desktopMin}){`));
  expect(desktop, "the frame supplies the available desktop width to its layout parts").toBeDefined();
  expect(desktop).toContain(".lg-columns");
  expect(desktop).toContain(".lg-grid-container");
  expect(desktop).toContain("width:100cqi");
  expect(desktop).toContain("margin-inline:calc(50% - 50cqi)");
  expect(css).toContain("container:lg-page / inline-size");
});

it.each(liveThemes)("preserves the complete frame markup and CSS for live theme $id", row => {
  const tokens = theme.resolveTokens(base, row.theme_json && JSON.parse(row.theme_json));
  const frame = effectiveFrame(JSON.parse(row.frame_config_json)).frame;
  expect(theme.followTheme(tokens)).toBe(false);
  const actual = render(tokens, frame);
  expect(actual.css).not.toContain("@container lg-page ");
  vi.spyOn(theme, "followTheme").mockReturnValue(false);
  expect(actual).toEqual(render(tokens, frame));
});
