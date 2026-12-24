import { withoutLogoChip } from "./helpers/no-logo-chip";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseCss } from "postcss";
import { require as requireTypeScript } from "tsx/cjs/api";
import { expect, it } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import {
  computeTemplateSwitch, effectiveFrame, FRAME_TEMPLATE_IDS, validateFrameConfig, type FrameConfig,
} from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import liveThemes from "./fixtures/fbc-8a-live-themes.json";
import { computedStyle, parseDom, rulesFor, specIfMatches, type Rule, type Viewport } from "./helpers/leadgen-visible-paint";

const design = getFunnelDesign();
const tokens = resolveTokens(design);
const page = {
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  sectionsHtml: "<section data-lg-section>" + renderSectionComponents([
    { type: "QuestionHeadline", question_id: "title", props: { text: "Choose a plan" } },
  ], design) + "</section>",
  bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  sectionCount: 1,
};
const chrome = funnelChromeCss(tokens.design, DEFAULT_FUNNEL_SCOPE, { frameRegions: true });
const desktop = `(min-width: ${design.breakpoints.desktopMin})`;
const phone = `(max-width: ${design.breakpoints.mobileMax})`;
const catalogue = { section_slot: { max_width_px: 420 }, mobile: { side_margin_px: 16 } };

// Resolve the frame's style after the real head stylesheet, against the rendered section.
function layout(config: FrameConfig) {
  const checked = validateFrameConfig(config);
  expect(checked).toEqual({ config, problems: [] });
  const frame = effectiveFrame(checked.config).frame;
  const dom = parseDom(renderQuoteFrame({ ...page, frame, effectiveTokens: tokens }));
  const sheets = dom.filter(el => el.tag === "style");
  expect(sheets).toHaveLength(1);
  const byMedia = new Map<string, Rule[]>();
  parseCss(sheets[0]!.text).walkRules(rule => {
    const media = rule.parent;
    if (media?.type !== "atrule" || media.name !== "media") throw new Error("Expected a frame media query");
    for (const selector of rule.selectors) {
      expect(selector).toMatch(/^#lg-funnel-root /);
      expect(dom.filter(el => specIfMatches(selector, el, dom) !== null), selector).toHaveLength(1);
    }
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value); });
    const rules = byMedia.get(media.params) ?? [];
    rules.push({ selectors: rule.selectors, decls });
    byMedia.set(media.params, rules);
  });
  function value(viewport: Viewport, className: string, property: string) {
    const local = byMedia.get(viewport === "desktop" ? desktop : phone) ?? [];
    const el = dom.find(node => node.classes.has(className))!;
    return computedStyle([...rulesFor(chrome, viewport), ...local], el, dom).get(property)?.value;
  }
  return { queries: [...byMedia.keys()], value };
}

it("round-trips the catalogue values and inherits and overrides each through the frame layers", () => {
  expect(validateFrameConfig(catalogue)).toEqual({ config: catalogue, problems: [] });
  const saved = effectiveFrame(catalogue).frame;
  const funnel = { section_slot: { max_width_px: 720 } };
  const inherited = effectiveFrame(null, funnel, null, saved).frame;
  expect(inherited.section_slot.max_width_px).toBe(720);
  expect(inherited.mobile.side_margin_px).toBe(16);
  const variant = effectiveFrame(null, funnel, { mobile: { side_margin_px: 0 } }, saved).frame;
  expect(variant.section_slot.max_width_px).toBe(720);
  expect(variant.mobile.side_margin_px).toBe(0);
  expect(saved.section_slot.max_width_px).toBe(420);
  expect(saved.mobile.side_margin_px).toBe(16);
});

it.each([-1, 12.5, "420px", null, NaN, Infinity])("refuses %s for either field in operator language", value => {
  for (const [group, key, label, minimum] of [
    ["section_slot", "max_width_px", "Width on desktop", 1],
    ["mobile", "side_margin_px", "Side margin on phones", 0],
  ] as const) {
    expect(validateFrameConfig({ [group]: { [key]: value } })).toEqual({
      config: null,
      problems: [{ path: `frame.${group}.${key}`, scope: "frame", severity: "error",
        message: `${label} must be a whole number of pixels, ${minimum} or more.` }],
    });
  }
});

it("accepts the minimums and large integers and rejects a zero desktop width", () => {
  for (const config of [
    { section_slot: { max_width_px: 1 }, mobile: { side_margin_px: 0 } },
    { section_slot: { max_width_px: 5000 }, mobile: { side_margin_px: 500 } },
  ]) expect(validateFrameConfig(config)).toEqual({ config, problems: [] });
  expect(validateFrameConfig({ section_slot: { max_width_px: 0 } }).config).toBeNull();
});

it("uses the chosen template's geometry on a template switch", () => {
  const switched = computeTemplateSwitch({ ...catalogue, back: { label: "Go back" } }, "minimal");
  const { frame } = effectiveFrame(switched.merged);
  expect(frame.section_slot).not.toHaveProperty("max_width_px");
  expect(frame.mobile).not.toHaveProperty("side_margin_px");
  expect(frame.back.label).toBe("Go back");
});

it("sets desktop width and phone gutters in one scoped style on the actual slot, content and card", () => {
  const { queries, value } = layout(catalogue);
  expect(queries.sort()).toEqual([phone, desktop].sort());
  expect(value("desktop", "lg-frame-slot", "max-width")).toBe("420px");
  expect(value("desktop", "lg-content", "max-width")).toBe("420px");
  expect(value("mobile", "lg-frame-slot", "max-width")).toBe("calc(100% - 2 * 16px)");
  for (const side of ["left", "right"]) {
    expect(value("mobile", "lg-content", `padding-${side}`)).toBe("16px");
    expect(value("mobile", "lg-question-card", `margin-${side}`)).toBe("-16px");
  }
  expect(value("mobile", "lg-question-card", "padding")).toBe(design.questionCard.paddingMobile);
});

it("widens desktop content past the design cap and keeps the phone size class", () => {
  const { queries, value } = layout({ section_slot: { max_width: "s", max_width_px: 820 } });
  expect(queries).toEqual([desktop]);
  expect(value("desktop", "lg-frame-slot", "max-width")).toBe("820px");
  expect(value("desktop", "lg-content", "max-width")).toBe("820px");
  expect(value("mobile", "lg-frame-slot", "max-width")).toBe(design.cardPanel.widthS);
});

it.each([0, 24])("applies a phone-only %i px margin and keeps the desktop size class", margin => {
  const { queries, value } = layout({ section_slot: { max_width: "l" }, mobile: { side_margin_px: margin } });
  expect(queries).toEqual([phone]);
  expect(value("desktop", "lg-frame-slot", "max-width")).toBe(design.cardPanel.widthL);
  expect(value("mobile", "lg-frame-slot", "max-width")).toBe(`calc(100% - 2 * ${margin}px)`);
  for (const side of ["left", "right"]) {
    expect(value("mobile", "lg-content", `padding-${side}`)).toBe(`${margin}px`);
    expect(value("mobile", "lg-question-card", `margin-${side}`)).toBe(`${-margin}px`);
  }
});

it("matches a1019481 for unconfigured frames, every built-in template and every live fixture row", () => {
  const scratch = mkdtempSync(join(tmpdir(), "frame-layout-"));
  try {
    const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src"], {
      cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
    symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
    const original = (file: string) => requireTypeScript(join(scratch, "api/src/public/leadgen/designs", file), import.meta.url);
    const originalFrame: typeof effectiveFrame = original("frames.ts").effectiveFrame;
    const originalRender: typeof renderQuoteFrame = original("frame.ts").renderQuoteFrame;
    const originalTokens: typeof resolveTokens = original("theme.ts").resolveTokens;
    const originalDesign = original("registry.ts").getFunnelDesign();
    const cases = [
      { name: "no settings", config: null, theme: null },
      { name: "legacy sizes", config: { section_slot: { max_width: "l" }, mobile: { logo_size: "s" } }, theme: null },
      ...FRAME_TEMPLATE_IDS.map(template => ({ name: template, config: { template }, theme: null })),
      ...liveThemes.map(row => ({ name: `live funnel ${row.id}`, config: JSON.parse(row.frame_config_json),
        theme: row.theme_json === null ? null : JSON.parse(row.theme_json) })),
    ];
    for (const { name, config, theme } of cases) {
      const current = effectiveFrame(config);
      const baseline = originalFrame(config);
      expect(current, name).toStrictEqual(baseline);
      const html = renderQuoteFrame({ ...page, frame: current.frame, effectiveTokens: resolveTokens(design, theme) });
      expect(html, name).toBe(withoutLogoChip(originalRender({ ...page, frame: baseline.frame, effectiveTokens: originalTokens(originalDesign, theme) })));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
