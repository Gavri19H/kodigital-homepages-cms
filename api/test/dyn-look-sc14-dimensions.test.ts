import { parse } from "postcss";
import { expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { followTheme, resolveTokens } from "../src/public/leadgen/designs/theme";
import { CLASSIC_SIZED_TYPES, withPartHeight } from "../src/public/leadgen/dynamic/r6-m04/height";
import { LOOK_SCOPE, lookAttrs, lookCss, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { role as headline } from "../src/public/leadgen/look/roles/headline";
import { validateLook, type Looks, type LookValues } from "../src/public/leadgen/look/shape";
import { parseHtml } from "./helpers/mini-dom";

const base = getFunnelDesign();
const plain = resolveTokens(base).design as typeof base;
const themed = resolveTokens(base, { palette: { page_background: "#111111" } }).design as typeof base;
const sites = [
  { type: "QuestionHeadline", selector: "h1.lg-headline" },
  { type: "TextBlock", selector: "h2.lg-text-heading" },
] as const;

function sheets(look: Looks, design = plain) {
  expect(validateLook(look, "part")).toEqual([]);
  const before = structuredClone(look);
  const id = lookAttrs({ look })["data-lg-look"];
  const partScope = id ? `[data-lg-look="${id}"]` : "[data-lg-look]";
  const css = lookCss(LOOK_SCOPE, look, design.breakpoints, { design, partScope });
  expect(css).not.toMatch(/\[object Object\]|NaN|undefined/);
  expect(partLookSheet(LOOK_SCOPE, [{ children: [{ look }] }, { look }], design.breakpoints, { design })).toBe(css);
  for (const where of ["theme", "funnel"] as const) {
    const level = where === "theme" ? { saved: look } : { funnel: look };
    const sheet = themeLookSheet(LOOK_SCOPE, level, design.breakpoints, { design });
    expect(sheet).toBe(lookCss(LOOK_SCOPE, look, design.breakpoints, { design }));
    if (validateLook(look, where).length) expect(sheet).toBe("");
    else expect(sheet.match(/\{[^{}]*\}/g)).toEqual(css.match(/\{[^{}]*\}/g));
  }
  expect(look).toEqual(before);
  return { css, id, partScope };
}

// Compare just the original part's sizing and alignment declarations on the two real hydration roots.
function compare(values: LookValues, old: Partial<LeadgenComponentNode>, design = plain) {
  const look = { headline: values };
  const { css, id, partScope } = sheets(look, design);
  for (const { type, selector } of sites) {
    const node = { type, question_id: "heading", props: { text: "Heading" } };
    const originalHtml = renderComponent({ ...node, ...old }, design);
    const original = parseHtml(originalHtml).querySelector(selector)!;
    const expected = (original.getAttribute("style") ?? "").split(";")
      .filter(d => /^(text-align|max-width|margin-inline|min-height|box-sizing):/.test(d));
    const html = renderComponent({ ...node, look }, design);
    if (id === undefined) expect(html).toBe(originalHtml);
    const root = parseHtml(html).querySelector(selector)!;
    expect(root.getAttribute("data-lg-look")).toBe(id ?? null);
    const actual: string[] = [];
    parse(css).walkRules(rule => {
      if (!rule.selectors.includes(`${LOOK_SCOPE} ${selector}${partScope}`)) return;
      expect(rule.selectors).toContain(`${LOOK_SCOPE} ${partScope} ${selector}`);
      rule.walkDecls(d => {
        expect(d.important).toBe(true);
        actual.push(`${d.prop}:${d.value}`);
      });
    });
    expect(actual.sort(), selector).toEqual(expected.sort());
    if (!expected.length) expect(css).toBe("");
  }
  return { css, id };
}

it("aligns both headline roots only for eligible placements on a theme-following design", () => {
  expect(headline.elements.map(e => e.selector)).toEqual(sites.map(s => s.selector));
  expect([plain, themed].map(followTheme)).toEqual([false, true]);
  for (const align of ["start", "center", "end"] as const) {
    const values = { "text.align": { follow_theme: align } };
    const off = compare(values, { layout: { align } }, plain);
    const on = compare(values, { layout: { align } }, themed);
    expect(on.id).toMatch(/^[0-9a-f]{12}$/);
    expect(off.id).toBe(on.id);
    expect(on.css).toContain("text-align:");
    expect(lookCss("", { headline: values }, base.breakpoints, { partScope: "[data-lg-look]" })).toBe("");
    const size = { width: "s", height: { custom_px: 72 } } as const;
    for (const design of [plain, themed]) {
      compare({ ...values, "size.min_height": size.height, "size.max_width": size.width },
        { layout: { align }, design_overrides: { size } }, design);
    }
  }
});

it("keeps direct alignment and scalar dimensions unconditional at every level", () => {
  for (const design of [plain, themed]) for (const align of ["left", "center", "right", "justify"]) {
    for (const [width, cap] of [[301, "301px"], ["content", base.content.maxWidth], ["none", "none"]] as const) {
      const look = { headline: { "text.align": align, "size.min_height": 51, "size.max_width": width } };
      const { css } = sheets(look, design);
      expect(css).toContain(`{text-align:${align}!important;min-height:51px!important;max-width:${cap}!important}`);
    }
  }
});

it("draws named heights as a border-box minimum and keeps classic item sizing separate", () => {
  for (const height of ["small", "medium", "large"] as const) {
    const design_overrides = { size: { height } };
    const { css } = compare({ "size.min_height": height }, { design_overrides });
    expect(css).toContain("box-sizing:border-box!important");
    const group = { type: "ButtonAnswerGroup", question_id: "choice", design_overrides,
      choices: [{ label: "First", value: "first", analytics_id: "first" }] };
    const html = renderComponent(group, plain);
    expect(CLASSIC_SIZED_TYPES.has(group.type)).toBe(true);
    expect(withPartHeight(group, html)).toBe(html);
    const item = parseHtml(html).querySelector("[data-lg-choice]")!;
    const min = item.getAttribute("style")!.match(/min-height:\d+px/)![0];
    const card = sheets({ answer_card: { "size.min_height": height } }).css;
    expect(card).toContain(`{${min}!important}`);
    expect(card).not.toContain("box-sizing:");
  }
});

it("draws custom heights on the grid and preserves the identity of equal named heights", () => {
  for (const custom_px of [4, 44, 52, 60, 128, 600]) {
    const height = { custom_px };
    const drawn = compare({ "size.min_height": height }, { design_overrides: { size: { height } } });
    expect(drawn.css).toContain(`min-height:${custom_px}px!important`);
    if (custom_px === 52) expect(drawn.id).not.toBe(lookAttrs({ look: { headline: { "size.min_height": "medium" } } })["data-lg-look"]);
  }
});

it("centres fixed named widths on the original root and leaves full width uncapped", () => {
  for (const width of ["s", "m", "l", "full"] as const) {
    const { css } = compare({ "size.max_width": width }, { design_overrides: { size: { width } } });
    if (width === "full") {
      expect(css).toBe("");
      expect(lookAttrs({ look: { headline: { "size.max_width": width } } })).toEqual({});
    } else expect(css).toContain("margin-inline:auto!important");
  }
  for (const suffix of ["@phone", "@desktop"]) {
    const { css } = sheets({ headline: { "size.max_width": "m", ["size.max_width" + suffix]: "full" } });
    expect(css.split("@container lg-page")[1]).toContain("max-width:none!important");
  }
});

it("matches custom caps including grid endpoints and equal-pixel presets", () => {
  for (const custom_px of [200, 300, 384, 416, 480, 600]) {
    const width = { custom_px };
    const drawn = compare({ "size.max_width": width }, { design_overrides: { size: { width } } });
    expect(drawn.css).toContain(`max-width:${custom_px}px!important`);
    if (custom_px === 384) expect(drawn.id).not.toBe(lookAttrs({ look: { headline: { "size.max_width": "m" } } })["data-lg-look"]);
  }
});

it("leaves absent, default and rejected forms untouched and honours responsive-only parts", () => {
  expect(compare({}, {})).toEqual({ css: "", id: undefined });
  const invalid: LookValues[] = [{ "size.min_height": { custom_px: 51 } }, { "size.max_width": { custom_px: 202 } },
    { "text.align": { follow_theme: "stretch" } }];
  for (const values of invalid) {
    const look = { headline: values };
    expect(validateLook(look, "part")).toHaveLength(1);
    expect(lookAttrs({ look })).toEqual({});
    expect(partLookSheet(LOOK_SCOPE, { look }, base.breakpoints, { design: themed })).toBe("");
  }
  for (const suffix of ["@phone", "@desktop"]) {
    const { css } = sheets({ headline: { ["text.align" + suffix]: { follow_theme: "end" } } }, themed);
    expect(css).toContain("@container lg-page");
    expect(css).toContain("text-align:right!important");
    const sizes = sheets({ headline: { ["size.min_height" + suffix]: "large", ["size.max_width" + suffix]: { custom_px: 424 } } });
    expect(sizes.css).toContain("min-height:60px!important;box-sizing:border-box!important");
    expect(sizes.css).toContain("max-width:424px!important;margin-inline:auto!important");
  }
});
