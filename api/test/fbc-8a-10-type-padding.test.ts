import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { require as requireTypeScript } from "tsx/cjs/api";
import { beforeAll, describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, validateThemeTypographyExtras, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { computedStyle, parseDom, rulesFor, type Viewport } from "./helpers/leadgen-visible-paint";

const current = { base: getFunnelDesign(), resolveTokens, funnelChromeCss, effectiveFrame, renderQuoteFrame, renderSectionComponents };
const theme: ThemeRecord = {
  id: "thm_type", name: "Type",
  roles: { brand_primary: "#243B53", accent: "#2563EB", page_bg: "#FFFFFF", card: "#F8FAFC",
    text: "#111827", success: "#15803D", error: "#B91C1C" },
  controls: { corners: "rounded", button_size: "m", field_height: "medium" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
};
const nodes: LeadgenComponentNode[] = [
  { type: "CategoryLabel", question_id: "step", props: { text: "Step one" } },
  { type: "QuestionHeadline", question_id: "headline", props: { text: "Choose a plan" } },
  { type: "Subheadline", question_id: "sub", props: { text: "Choose all that apply" } },
  { type: "TextBlock", question_id: "heading", props: { role: "heading", text: "Your goals" } },
  { type: "TextBlock", question_id: "copy", props: { role: "body", text: "Your plan adapts as you go." } },
  { type: "TextBlock", question_id: "tag", props: { role: "category_label", text: "Next step" } },
];

// CR-S8-14 (CONTRACT §8 B1): Newsreader, Inter and Roboto Mono are served when a saved theme picks them, so the
// current output adds their @font-face blocks; everything else is unchanged.
const withoutServedFaces = (s: string): string => s.replace(/(?:@font-face\{font-family:'(?:Newsreader|Inter|Roboto Mono)';[^}]*\})+\n?/g, "");
const served = (drawn: ReturnType<typeof draw>) => ({ ...drawn, baseCss: withoutServedFaces(drawn.baseCss), css: withoutServedFaces(drawn.css) });
function draw(renderer: typeof current, inline: Parameters<typeof resolveTokens>[1], frame: FrameConfig, record?: ThemeRecord) {
  const tokens = renderer.resolveTokens(renderer.base, inline, null, record);
  const parts = renderer.renderSectionComponents(nodes, tokens.design as typeof current.base);
  return {
    tokens: JSON.stringify(tokens),
    baseCss: renderer.funnelChromeCss(tokens.design),
    css: renderer.funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true }),
    html: renderer.renderQuoteFrame({
      frame: renderer.effectiveFrame(frame).frame, effectiveTokens: tokens,
      sectionsHtml: `<section data-lg-section>${parts}</section>`, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 }, sectionCount: 1,
    }),
  };
}

function saved(extras: Record<string, unknown> = {}, frame: FrameConfig = {}) {
  return draw(current, { theme_id: theme.id }, frame, { ...theme, typography: { ...theme.typography, ...extras } });
}

// Resolve the actual frame's local styles after the shared head stylesheet.
function paint(page: ReturnType<typeof draw>, viewport: Viewport) {
  const dom = parseDom(page.html);
  const rules = [...rulesFor(page.css, viewport), ...dom.filter(el => el.tag === "style").flatMap(el => rulesFor(el.text, viewport))];
  const byClass = (name: string) => dom.find(el => el.classes.has(name))!;
  const style = (name: string) => computedStyle(rules, byClass(name), dom);
  const lineHeight = (name: string) => {
    const el = byClass(name);
    for (const index of [el.index, ...el.ancestors]) {
      const height = computedStyle(rules, dom[index]!, dom).get("line-height");
      if (height) return height.value;
    }
    return "normal";
  };
  return { dom, rules, style, lineHeight };
}

describe("saved theme typography", () => {
  it.each(["tight", "normal", "airy"])("round-trips %s with either label style and an uploaded font", line_height => {
    for (const small_labels of ["as_written", "capitals_spaced"]) {
      const extras = { line_height, small_labels, font_media: "fonts/brand.woff2" };
      expect(validateThemeTypographyExtras(extras)).toEqual({ value: extras, errors: {} });
    }
  });

  it.each([
    { line_height: "loose", small_labels: "caps" }, { line_height: 1, small_labels: 2 },
  ])("rejects $line_height and $small_labels and ignores them in a stored record", extras => {
    const checked = validateThemeTypographyExtras({ ...extras, font_media: "brand.woff" });
    expect(checked.value).toEqual({ font_media: "brand.woff" });
    expect(checked.errors).toEqual({ "typography.line_height": expect.any(String), "typography.small_labels": expect.any(String) });
    expect(saved(extras)).toEqual(saved());
    expect(saved({ ...extras, small_labels: "as_written" })).toEqual(saved({ small_labels: "as_written" }));
  });

  it("keeps cleared and explicitly default choices byte-identical to inherited typography and Medium padding", () => {
    const inherited = saved();
    for (const extras of [{ line_height: null, small_labels: null }, {}]) {
      expect(validateThemeTypographyExtras(extras)).toEqual({ value: {}, errors: {} });
      expect(saved(extras)).toEqual(inherited);
    }
    for (const extras of [{ line_height: "normal" }, { small_labels: "capitals_spaced" },
      { line_height: "normal", small_labels: "capitals_spaced" }]) {
      expect(saved(extras, { section_slot: { padding: "m" } })).toEqual(inherited);
    }
    const inline = { typography: { size: "m" } } as const;
    const extraInline = { typography: { ...inline.typography, line_height: "airy", small_labels: "as_written" } };
    expect(draw(current, extraInline, {})).toEqual(draw(current, inline, {}));
  });

  it.each([{ line_height: "tight", factor: 0.9 }, { line_height: "airy", factor: 1.2 }])(
    "$line_height scales headings and inherited body leading on phones and desktops", ({ line_height, factor }) => {
      for (const viewport of ["mobile", "desktop"] as const) {
        const original = paint(saved(), viewport);
        const result = paint(saved({ line_height }), viewport);
        expect(original.lineHeight("lg-headline")).toBe("1.15");
        expect(result.lineHeight("lg-headline")).toBe(`calc(1.15 * ${factor})`);
        for (const name of ["lg-text-body", "lg-subheadline", "lg-text-heading"]) {
          expect(original.lineHeight(name)).toBe("normal");
          expect(result.lineHeight(name)).toBe(`calc(1lh / 1em * ${factor})`);
        }
      }
    },
  );

  it.each([{ small_labels: "as_written", casing: "none", tracking: "normal" },
    { small_labels: "capitals_spaced", casing: "uppercase", tracking: "2px" }])(
    "$small_labels wins on both small-label parts", ({ small_labels, casing, tracking }) => {
      const { dom, rules } = paint(saved({ small_labels }), "desktop");
      const labels = dom.filter(el => el.classes.has("lg-category"));
      expect(labels.map(el => el.text)).toEqual(["Step one", "Next step"]);
      for (const label of labels) {
        expect(label.inline.get("letter-spacing")).toBe("2px");
        const style = computedStyle(rules, label, dom);
        expect(style.get("text-transform")?.value).toBe(casing);
        expect(style.get("letter-spacing")?.value).toBe(tracking);
      }
    },
  );
});

describe("frame content padding", () => {
  it("round-trips None on the slot alone and keeps the logo and progress size choices closed", () => {
    const config = { section_slot: { padding: "none" } };
    expect(validateFrameConfig(config)).toEqual({ config, problems: [] });
    for (const [group, field, value] of [
      ["section_slot", "padding", "xl"], ["section_slot", "max_width", "none"],
      ["header", "logo_size", "none"], ["mobile", "logo_size", "none"], ["progress", "thickness", "none"],
    ] as const) {
      const checked = validateFrameConfig({ [group]: { [field]: value } });
      expect(checked.config).toBeNull();
      expect(checked.problems).toContainEqual(expect.objectContaining({ path: `frame.${group}.${field}`, severity: "error" }));
    }
  });

  it.each([
    { viewport: "desktop", mode: "card" }, { viewport: "mobile", mode: "card" },
    { viewport: "desktop", mode: "bare" }, { viewport: "mobile", mode: "bare" },
  ] as const)("removes only the $mode question-card inset on $viewport", ({ viewport, mode }) => {
    const { content, questionCard } = current.base;
    const inset = viewport === "mobile" ? content.paddingMobile : content.paddingDesktop;
    const cardPadding = viewport === "mobile" ? questionCard.paddingMobile : questionCard.paddingDesktop;
    for (const padding of ["none", "s", "m", "l"] as const) {
      const { config } = validateFrameConfig({ section_slot: { padding, card: mode } });
      expect(config).not.toBeNull();
      const page = saved({}, config!);
      const { style, dom } = paint(page, viewport);
      expect(style("lg-content").get("padding")?.value).toBe(inset);
      const card = style("lg-question-card");
      expect(card.get("padding")?.value).toBe(padding === "none" ? "0" : cardPadding);
      for (const side of ["margin-left", "margin-right"]) expect(card.get(side)?.value).toBe(`calc(-1 * ${inset})`);
      const slotStyles = dom.filter(el => el.tag === "style" && el.text.includes(".lg-frame-slot--pad-"));
      expect(slotStyles).toHaveLength(padding === "none" ? 1 : 0);
    }
  });
});

// Load the baseline's section renderer, frame defaults, resolver and styles together.
function rendererAt(revision: string): typeof current {
  const scratch = mkdtempSync(join(tmpdir(), "type-padding-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", revision, "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const load = (file: string) => requireTypeScript(join(scratch, "api/src/public/leadgen", file), import.meta.url);
    return {
      base: load("designs/registry.ts").getFunnelDesign(), resolveTokens: load("designs/theme.ts").resolveTokens,
      funnelChromeCss: load("designs/default-funnel/styles.ts").funnelChromeCss, effectiveFrame: load("designs/frames.ts").effectiveFrame,
      renderQuoteFrame: load("designs/frame.ts").renderQuoteFrame, renderSectionComponents: load("components/presets.ts").renderSectionComponents,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe("live frame, stylesheet and serialized token bytes", () => {
  let original: typeof current;
  beforeAll(() => { original = rendererAt("a1019481"); });
  it.each(liveThemes)("matches a1019481 for live funnel $id", ({ theme_json, frame_config_json }) => {
    const inline = theme_json === null ? null : JSON.parse(theme_json);
    const frame = JSON.parse(frame_config_json);
    const then = draw(original, inline, frame);
    expect(draw(current, inline, frame)).toEqual({ ...then, html: withoutLogoChip(then.html) });
  });

  it("matches pre-L8a-10 saved-theme bytes with inherited or explicitly default choices", () => {
    const previous = rendererAt("37b82fb5");
    const assigned = { theme_id: theme.id };
    for (const typography of [theme.typography, { ...theme.typography, font_media: "fonts/brand.woff2" }]) {
      const record = { ...theme, typography };
      const expected = draw(previous, assigned, {}, record);
      expect(served(draw(current, assigned, {}, record))).toEqual(expected);
      const defaults = { ...typography, line_height: "normal", small_labels: "capitals_spaced" } as const;
      expect(served(draw(current, assigned, { section_slot: { padding: "m" } }, { ...record, typography: defaults }))).toEqual(expected);
    }
  });
});
