import { expect, it } from "vitest";
import { renderBackButton, renderHeaderBar } from "../src/public/leadgen/components/presets";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { declareElements, LOOK_SCOPE, lookCss, roleById } from "../src/public/leadgen/look";
import { parseHtml } from "./helpers/mini-dom";

it("targets only the frame layer and the frame back control, even inside the header", () => {
  const design = getFunnelDesign();
  const headerBar = renderHeaderBar({ type: "HeaderBar", question_id: "bar", props: { back: true } }, design);
  const standalone = renderBackButton({ type: "BackButton", question_id: "standalone" }, design);
  const html = renderQuoteFrame({
    frame: effectiveFrame("header-footer", {
      back: { style: "button", position: "in_header", history_fallback: true },
    }).frame,
    effectiveTokens: resolveTokens(design),
    sectionsHtml: `<section>${headerBar}${standalone}</section>`, bannersMountHtml: "", sectionCount: 2,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = parseHtml(html);
  const frame = declareElements("frame");
  const surfaces = frame.filter(el => el.role === "frame_background" || el.role === "back_button");
  expect(surfaces).toHaveLength(2);
  for (const { role, selector } of surfaces) {
    expect(roleById(role)?.elements).toEqual([{ part: "frame", selector }]);
    expect(doc.querySelectorAll(selector), role).toHaveLength(1);
  }

  for (const [site, expected] of [
    ['[data-frame-region="background"]', ["frame_background"]],
    ['.lg-frame-header [data-frame-region="back"][data-history-fallback="true"] button[data-lg-back]', ["back_button"]],
    [".lg-headerbar-back[data-lg-back]", []],
    ["section .lg-back[data-lg-back]", []],
    [".lg-frame-header", []],
    ["#lg-funnel-root", []],
  ] as const) {
    const nodes = doc.querySelectorAll(site);
    expect(nodes.length, site).toBeGreaterThan(0);
    for (const node of nodes) {
      expect(surfaces.filter(el => doc.querySelectorAll(el.selector).includes(node)).map(el => el.role), site)
        .toEqual(expected);
    }
  }
});

it("writes independent theme rules and no CSS for part scopes or empty looks", () => {
  const bp = getFunnelDesign().breakpoints;
  const layer = { frame_background: { "box.fill.colour": "#123456" } };
  const back = { back_button: { "text.colour": "#654321" } };
  const layerCss = `${LOOK_SCOPE} .lg-frame-background{background-color:#123456!important}`;
  const backCss = `${LOOK_SCOPE} .lg-frame-back .lg-back{color:#654321!important}`;
  expect(lookCss(LOOK_SCOPE, layer, bp)).toBe(layerCss);
  expect(lookCss(LOOK_SCOPE, back, bp)).toBe(backCss);
  expect(lookCss(LOOK_SCOPE, { ...layer, ...back }, bp)).toBe(layerCss + backCss);
  expect(lookCss(LOOK_SCOPE, { ...layer, ...back }, bp, { partScope: '[data-lg-look="part"]' })).toBe("");
  expect(lookCss(LOOK_SCOPE, { frame_background: {}, back_button: {} }, bp)).toBe("");
  expect(lookCss(LOOK_SCOPE, {}, bp)).toBe("");
});
