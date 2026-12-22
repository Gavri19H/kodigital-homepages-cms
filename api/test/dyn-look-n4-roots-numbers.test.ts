import { chromium } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { L2_CHOICE_TYPES } from "../src/public/leadgen/dynamic/l2/shared/types";
import { p03FieldTypes } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { LOOK_SCOPE, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { __parkLookExtrasForTests } from "../src/public/leadgen/look/extras";
import type { Looks } from "../src/public/leadgen/look/shape";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

ensureDynamicRegistered();
const field = (start: "a" | "b", look?: Looks): Part => ({
  type: "NumberInputQuestion", question_id: start, internal_field: start,
  props: { dyn: { units: { pair: "cm_ftin", start }, field_appearance: { look: "underline", unit_position: "beside" } } },
  design_overrides: { size: { width: "s" } }, look,
});

function draw(nodes: Part[], saved?: Looks) {
  const components = projectSectionComponents(nodes, true);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  const render = () => renderSectionComponents(nodes, design);
  return {
    visitor: render(), preview: withPlainMediaUrls(render),
    pageCss: dynamicPageCss(config, null, resolveTokens(design).roles, [], "", undefined, design, { saved }),
    canvasCss: answerMediaPreviewCss(nodes) + themeLookSheet(LOOK_SCOPE, { saved }, design.breakpoints) +
      partLookSheet(LOOK_SCOPE, nodes, design.breakpoints),
  };
}

it("U keeps no-look CSS and markup for all P03 fields, unit formats and choice switches", () => {
  const parts: Part[] = p03FieldTypes.map(type => ({
    type: type as Part["type"], question_id: type, internal_field: type,
    props: { dyn: { field_appearance: type === "NumberRangeQuestion" ? { number_size: 23 } : { look: "underline" } } },
  }));
  for (const type of L2_CHOICE_TYPES) parts.push({
    type, question_id: type, internal_field: type, choices: [{ label: "Short", value: "short", analytics_id: "short" }],
    props: { dyn: { choice_units: { pair: "cm_ftin", start: "a", labels: { short: "Small" } } } },
  });
  parts.push(field("a"), field("b"));
  for (const switch_look of ["segmented", "text_links", "hidden"]) parts.push({
    ...field("a"), question_id: switch_look, internal_field: switch_look,
    props: { dyn: { units: { pair: "kg_lbs", start: "a", switch_look }, field_appearance: { look: "underline" } } },
  });
  const current = draw(parts);
  expect(current.preview).toContain("min-width:5rem;min-height:36px");
  const restore = __parkLookExtrasForTests();
  try { expect(current).toEqual(draw(parts)); } finally { restore(); }
});

it("U draws fixed segment widths below the preset floor at theme and local scope without changing the track", async () => {
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  const theme = { unit_switch: { "size.width": "67px", "size.width@desktop": "71px" } };
  const local = { unit_switch: { "size.width": "63px", "size.width@phone": "59px" } };
  const view = draw([field("a"), field("b", local)], theme);
  // The preview renders the very same source + sibling structure the visitor pack mounts.
  for (const css of [view.pageCss, view.canvasCss]) {
    await page.setContent(`<!doctype html><style>${funnelChromeCss(design)}${css}</style><div id="lg-funnel-root">${view.preview}</div>`);
    for (const [width, first, second] of [[360, 67, 59], [540, 67, 63], [960, 71, 63]] as const) {
      await page.setViewportSize({ width, height: 900 });
      const sizes = (selector: string) => page.locator(selector).evaluateAll(els => els.map(el => el.getBoundingClientRect().width));
      expect(await sizes("[data-l2-unit]")).toEqual([first, first, second, second]);
      expect(await sizes("[data-l2-units]")).toEqual([2 * first + 8, 2 * second + 8]);
      expect(await sizes('[data-l2-unit][aria-pressed="true"]')).toEqual([first, second]);
    }
  }
}, 30_000);

it("N keeps the no-look single and split presets and all other answer screens byte-identical", () => {
  const others: Part[] = [
    ...L2_CHOICE_TYPES, "TwoButtonYesNo", "DropdownQuestion", "SearchableDropdownQuestion",
    "NumberRangeQuestion", "CurrencyInputQuestion", "NumberInputQuestion", "EmailInputQuestion",
    "FreeTextQuestion", "PhoneInputQuestion", "NameFieldsGroup", "ContinueButton", "TrustBar", "LogoStrip", "TextBlock",
  ].map(type => ({ type: type as Part["type"], question_id: type, props: {} }));
  expect(draw(others)).toEqual(draw(others.map(node => ({ ...node, look: {} })), {}));
  for (const start of ["a", "b"] as const) {
    for (const [width, px] of [["s", 84], ["m", 140], ["l", 200]] as const) {
      for (const [height, h] of [[undefined, width === "s" ? 52 : 0], ["small", 48], ["medium", 56], ["large", 64]] as const) {
        const part = { ...field(start), design_overrides: { size: { width, height } } };
        const digits = `[data-component-type="NumberInputQuestion"][data-question-id="${start}"] + .l2-number[data-unit-position=beside] .l2-digits`;
        expect(answerCardCss([part])).toBe(
          `${digits} input[data-l2-proxy=value]{flex-basis:${px}px;width:${px}px}` +
          (h ? `${digits} input.lg-input{box-sizing:border-box;height:${h}px;min-height:0;padding-block:0;line-height:1}` : ""));
        expect(draw([part])).toEqual(draw([{ ...part, look: {} }], {}));
      }
    }
  }
});

it("N applies local height and leading independently to the visible single and split inputs", async () => {
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  const theme = { input: { "size.height": "69px", "text.line_height": "38px" } };
  const view = draw([
    field("a", { input: { "size.height": "73px", "text.line_height@desktop": "44px" } }),
    field("b", { input: { "text.line_height": "41px", "size.height@phone": "73px" } }),
  ], theme);
  for (const css of [view.pageCss, view.canvasCss]) {
    await page.setContent(`<!doctype html><style>${funnelChromeCss(design)}${css}</style><div id="lg-funnel-root">${view.preview}</div>`);
    for (const width of [360, 960]) {
      await page.setViewportSize({ width, height: 900 });
      const inputs = await page.evaluate(`Array.from(document.querySelectorAll(".l2-digits .lg-input"),
        el => [el.dataset.l2Proxy, el.getBoundingClientRect().height, getComputedStyle(el).lineHeight])`);
      expect(inputs).toEqual([
        ["value", 73, width === 360 ? "38px" : "44px"],
        ["ft", width === 360 ? 73 : 69, "41px"],
        ["in", width === 360 ? 73 : 69, "41px"],
      ]);
    }
  }
}, 30_000);
