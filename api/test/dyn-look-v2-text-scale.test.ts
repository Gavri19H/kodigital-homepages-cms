import { afterAll, expect, it } from "vitest";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, themeTextSize, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import {
  LOOK_SCOPE, lookAttrs, lookCss, partLookSheet, roleSelectors, themeLookSheet, type LookValues,
} from "../src/public/leadgen/look";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";

afterAll(teardown);
const base = getFunnelDesign();
const bp = base.breakpoints;
const button = roleSelectors("answer_text").find(s => s.includes(".lg-btn-answer"))!;
const headline = "h1.lg-headline";
const draw = (values: LookValues) => lookCss(".root", { headline: values }, bp);
const size = (value: string) => `font-size:${value}!important`;

it("matches the theme's winning font sizes for each element, including fixed overrides", () => {
  const { design } = resolveTokens(base, { typography: { size: "l", display_size: "xl" },
    button_defaults: { layout: "card" }, field_defaults: { label: "inside_field" } });
  const [wide, mobile] = funnelChromeCss(design, ".theme", { frameRegions: true })
    .split(`@media (max-width: ${bp.mobileMax})`);
  // Later declarations of the same selector replace the earlier token, including on phones.
  const fonts = (css: string) => new Map(Array.from(css.matchAll(/^\.theme (.+?)\{[^{}]*?font-size:([^;}]+)/gm),
    ([, selector, length]) => [selector, length] as const));
  const wideSizes = fonts(wide!), phoneSizes = fonts(mobile!);
  for (const [role, selector, chrome] of [
    ["headline", headline, ".lg-headline"], ["sub_line", "p.lg-subheadline", ".lg-subheadline"],
    ["field_label", ".lg-label"], ["field_label", "label.lg-address-field-label", ".lg-address-field-label"],
    ["helper_text", "p.lg-helper", ".lg-helper"], ["error_text", ".lg-error"], ["legal_text", ".lg-legal"],
    ["progress_label", "[data-lg-progress-label]", ".lg-progress-text"],
    ["answer_text", ".lg-card-title"], ["answer_text", ".lg-tscard-title"], ["answer_text", button, ".lg-btn"],
    ["answer_card", roleSelectors("answer_card").find(s => s.includes(".lg-btn-answer"))!, ".lg-btn"],
    ["answer_picture", ".lg-card-icon"], ["answer_picture", ".lg-card-img-placeholder"],
    ["pinned_bar", ".lg-continue[data-lg-stick]", ".lg-btn"], ["button", ".lg-btn"],
    ["button_text", ".lg-btn"], ["back_button", ".lg-back"], ["input", ".lg-input"],
  ] as const) {
    const key = chrome ?? selector;
    expect(wideSizes.has(key), key).toBe(true);
    expect(themeTextSize(design, role, selector, false), selector).toBe(wideSizes.get(key));
    expect(themeTextSize(design, role, selector, true), selector).toBe(phoneSizes.get(key) ?? wideSizes.get(key));
  }
  expect(themeTextSize(design, "headline", "h2.lg-text-heading", false)).toBe("1.5em");
  expect(themeTextSize(design, "answer_picture", ".lg-card-img", false)).toBe("1em");
  expect(themeTextSize(design, "pinned_bar", ".lg-stack[data-lg-stick]", false)).toBe("1rem");
  expect(themeTextSize(design, "page", LOOK_SCOPE, true)).toBe("1rem");
  const labels = lookCss(".root", { field_label: { "text.scale": 2 }, progress_label: { "text.scale": 2 } }, bp, { design });
  expect(labels).toMatch(/\.lg-label[^{}]*:has\(\+ \.lg-input[^{}]+\{font-size:1\.5rem!important\}/);
  expect(labels).toMatch(/\.lg-frame-progress--percent[^{}]*\{font-size:1\.5rem!important\}/);
  expect(labels).toMatch(/data-lg-dyn-progress[^{}]*\{font-size:20px!important\}/);
});

it("scales each answer family from the chosen theme and preserves the exact identity token", () => {
  const { design } = resolveTokens(base, { button_defaults: { layout: "card" } });
  design.iconCard.titleFontSize = "1.2rem";
  design.primaryButton.fontSize = "18px";
  const saved = { answer_text: { "text.scale": 1.1, "size.width": "70%" } };
  const css = themeLookSheet(".root", { saved, funnel: { answer_text: { "text.scale": 1.25 } } }, bp, { design });
  const [wide, phone] = css.split(`@container lg-page (max-width: ${bp.mobileMax})`);
  expect(wide).toContain(`.lg-card-title{width:70%!important;${size("1.5rem")}}`);
  expect(wide).toContain(`${button}{width:70%!important;${size("22.5px")}}`);
  expect(wide).toContain(".lg-tscard-title:not([hidden]){display:inline-block}");
  expect(wide).toContain(`.lg-tscard-title{width:70%!important;${size("1.5rem")}}`);
  expect(phone).toContain(`.lg-tscard-title{${size("18.125px")}}`);
  expect(lookCss(".root", { answer_text: { "text.scale": 1 } }, bp)).toContain(`${button}{${size(base.primaryButton.fontSize)}}`);
});

it("uses the desktop theme through the middle width and the mobile theme even without a phone twin", () => {
  const split = (css: string) => css.split(/@container lg-page \([^)]+\)/).map(block =>
    /h1\.lg-headline\{font-size:([^!]+)!important\}/.exec(block)?.[1]);
  const css = draw({ "text.scale": 1.2, "text.scale@desktop": 1.4 });
  expect(css).toContain(`@container lg-page (min-width: ${bp.desktopMin})`);
  expect(css).toContain(`@container lg-page (max-width: ${bp.mobileMax})`);
  expect(css).not.toContain("@media");
  expect(split(css)).toEqual(["37.2px", "43.4px", "1.65rem"]);
  expect(split(draw({ "text.scale": 1.2, "text.scale@phone": 0.8 }))).toEqual(["37.2px", "1.1rem"]);
  expect(split(draw({ "text.scale@phone": 2 }))).toEqual([undefined, "2.75rem"]);
  const custom = lookCss(".root", { headline: { "text.scale": 0.8 } }, { desktopMin: "52rem", mobileMax: "29rem" });
  expect(custom).toContain("@container lg-page (max-width: 29rem)");
  expect(split(custom)).toEqual(["24.8px", "1.1rem"]);
});

it("prefers an effective exact size to a scale in every pass", () => {
  const exact = { "text.size": 21.5, "text.size@desktop": 26 };
  expect(draw({ ...exact, "text.scale": 2, "text.scale@desktop": 2, "text.scale@phone": 2 })).toBe(draw(exact));
  expect(draw({ "text.size": 17, "text.scale@desktop": 2, "text.scale@phone": 2 })).toBe(draw({ "text.size": 17 }));
  const css = draw({ "text.scale": 2, "text.size@phone": 12, "text.scale@phone": 1.5, "text.size@desktop": 34 });
  expect(Array.from(css.matchAll(/h1\.lg-headline\{font-size:([^!]+)/g), m => m[1])).toEqual(["62px", "34px", "12px"]);
  expect(draw({ "text.size": 201, "text.scale": 2 })).toBe(draw({ "text.scale": 2 }));
});

it("tags and deduplicates nested scale-only parts and keeps absent or invalid scales byte-identical", () => {
  const { design } = resolveTokens(base);
  design.headline.fontSizeMobile = "19px";
  const node = { look: { headline: { "text.scale@phone": 1.5 } } };
  const id = lookAttrs(node)["data-lg-look"];
  expect(id).toMatch(/^[0-9a-f]{12}$/);
  const partScope = `[data-lg-look="${id}"]`;
  const sheet = partLookSheet(".root", [{ children: [node, { children: [node] }] }], bp, { design });
  expect(sheet).toBe(lookCss(".root", node.look, bp, { partScope, design }));
  expect(sheet).toContain(`${headline}${partScope},.root ${partScope} ${headline}{${size("28.5px")}}`);
  const old = { "text.weight": 700 };
  const bad = { "text.scale": 0.49, "text.scale@phone": "1.25", "text.scale@desktop": 2.01 };
  expect(lookAttrs({ look: { headline: bad } })).toEqual({});
  expect(partLookSheet(".root", { look: { headline: bad } }, bp, { design })).toBe("");
  expect(draw({ ...old, ...bad })).toBe(draw(old));
  expect(themeLookSheet(".root", { saved: { headline: old } }, bp, { design })).toBe(
    ".root h1.lg-headline{font-weight:700!important}.root h2.lg-text-heading{font-weight:700!important}");
});

it("draws the same theme and part sizes on the page, first canvas, framed preview and Play, detecting a missing declaration", async () => {
  const h = await setup();
  const themes: Record<string, ThemeRecord> = JSON.parse(h.themesJson);
  const record = themes[h.themeId]!;
  record.typography.headline_px = 36;
  record.looks = { headline: { "text.scale": 1.25, "text.scale@phone": 0.8 } };
  h.store.set("lg-funnel-themes", JSON.stringify(themes));
  const look = { headline: { "text.scale": 0.75, "text.scale@phone": 1.1 } };
  const content: LeadgenSectionContent = { components: [
    { type: "QuestionHeadline", question_id: "first", props: { text: "First" } },
    { type: "QuestionHeadline", question_id: "second", props: { text: "Second" }, look },
  ] };
  const input = structuredClone(h.input);
  const section = input.sections[0]!.section;
  section.content_json = JSON.stringify(content);
  const design = h.today.design(input.variant.funnel_design_id);
  const page = h.today.page(input, record);
  const canvas = h.today.canvas(content, design, undefined, { ...resolveTokens(design, null, null, record),
    looks: record.looks, engine: { marker: true, framePacks: 0 } });
  const frame = { funnel_public_id: h.funnel.public_id, variant_public_id: h.variant.public_id };
  const body = { content_json: content, section_public_id: section.public_id, viewport: "mobile" };
  const { preview } = JSON.parse(await h.admin.preview(h.env.DB, h.env, { ...body, frame_context: frame, match_live: true }));
  const { preview: play } = JSON.parse(await h.admin.play(h.env.DB, h.env, { ...body, theme_from: frame, runtime: true }));
  const documents: Record<string, string> = { page, canvas, preview: `<style>${preview.css}</style>${preview.html}`, play: play.events_html };
  expect(new Set(Object.values(documents)).size).toBe(4);
  const tag = `data-lg-look="${lookAttrs({ look })["data-lg-look"]}"`;
  const themeRule = (value: string) => `${LOOK_SCOPE} ${headline}{${size(value)}}`;
  const partRule = (value: string) => `${LOOK_SCOPE} [${tag}] ${headline}{${size(value)}}`;
  const missing = (css: string) => [themeRule("45px"), themeRule("28.8px"), partRule("27px"), partRule("39.6px")]
    .filter(rule => !css.includes(rule));
  for (const [place, doc] of Object.entries(documents)) {
    expect(doc.includes('<h1 class="lg-headline"'), place).toBe(true);
    expect(new RegExp(`<h1 [^>]*${tag}`).test(doc), place).toBe(true);
    expect(missing(doc), place).toEqual([]);
  }
  // Play carries both the standalone preview sheet and the visitor sheet. Check each independently.
  expect(missing(play.css)).toEqual([]);
  const runtime = /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(play.events_html)![1]!;
  expect(missing(runtime)).toEqual([]);
  expect(missing(runtime.replaceAll(size("27px"), ""))).toEqual([partRule("27px")]);
}, 30_000);
