import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LOOK_SCOPE, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { __parkLookExtrasForTests } from "../src/public/leadgen/look/extras";
import type { Looks } from "../src/public/leadgen/look/shape";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

ensureDynamicRegistered();
const tokens = resolveTokens(getFunnelDesign(), { card_defaults: { border_width_px: 0 } });
const { design } = tokens;
const { frame } = effectiveFrame("centered", { header: { enabled: false }, back: { style: "hidden" } });
const logoMediaId = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="64"><rect width="192" height="64"/></svg>');
const picture = (question_id: string, settings?: object): Part => ({
  type: "ImageBlock", question_id, props: { source: "media", logoMediaId, ...(settings && { dyn: { picture: settings } }) },
});
const edges = [
  picture("full", { edge_to_edge: true }), picture("edge", { column_width: "edge", extend_to_frame: true }),
];
const parts: Part[] = [
  ...edges, picture("inset", { column_width: "edge", column_inset: 9 }), picture("content", { column_width: "content" }),
  picture("plain"), { type: "Stack", question_id: "group", children: [picture("nested", { edge_to_edge: true })] },
];

function draw(nodes: Part[], saved?: Looks, framed = true) {
  const { sections } = makeResolved([{ public_id: "screen", content_version: 1 }]);
  sections[0]!.section.headline_text = "";
  sections[0]!.section.content_json = JSON.stringify({ components: nodes });
  const html = renderVariantSectionsHtml(sections, design, framed ? frame : null, tokens.theme_controls, null, null);
  const body = framed ? renderQuoteFrame({
    effectiveTokens: tokens, frame, sectionsHtml: html, sectionCount: 1, bannersMountHtml: "",
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  }) : `<div class="lg-preview"><main class="lg-content">${html}</main></div>`;
  const css = funnelChromeCss(design, undefined, { frameRegions: framed }) +
    themeLookSheet(LOOK_SCOPE, { saved }, design.breakpoints) + partLookSheet(LOOK_SCOPE, nodes, design.breakpoints);
  return `<!doctype html><style>${css}</style>${body}`;
}

it("EDGE preserves no-look bytes for framed and standalone screens with every picture placement", () => {
  const cases = [
    ...parts, picture("bleed", { edge_to_edge: true, extend_to_frame: true }),
    picture("desktop", { desktop_height_px: 130 }), { ...picture("exact", { extend_to_frame: true }),
      design_overrides: { size: { width: { custom_px: 160 } } } },
  ];
  const render = () => cases.flatMap(node => [draw([node]), withPlainMediaUrls(() => draw([node], undefined, false))]);
  const current = render();
  expect(current[0]).toContain("data-lg-picture-edge");
  expect(current[2]).toContain('data-lg-picture-column="edge"');
  const restore = __parkLookExtrasForTests();
  try { expect(current).toEqual(render()); } finally { restore(); }
});

const itWithBrowser = it.skipIf(!existsSync(chromium.executablePath()));

itWithBrowser("EDGE borrows the two saved gutters only on outer edge pictures and preserves inset and phone placement", async () => {
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  const column = { "size.max_width@desktop": 412, "box.pad.left@desktop": 13, "box.pad.right@desktop": 27 };
  const measure = async (html: string, width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(html);
    return page.evaluate(`(async () => {
      const wrappers = Array.from(document.querySelectorAll(".lg-image-block"));
      const images = wrappers.map(el => el.querySelector("img"));
      await Promise.all(images.map(img => img.decode()));
      const slot = document.querySelector(".lg-frame-slot").getBoundingClientRect();
      const gaps = el => {
        const box = el.getBoundingClientRect();
        return [box.left - slot.left, slot.right - box.right];
      };
      return { boxes: Object.fromEntries(wrappers.map(el => [el.dataset.questionId, gaps(el)])), images: images.map(gaps) };
    })()`) as Promise<{ boxes: Record<string, number[]>; images: number[][] }>;
  };
  const fixed = draw(edges, { column, picture: { "size.width@desktop": "412px" } });
  expect(await measure(fixed, 960)).toEqual({ boxes: { full: [0, 0], edge: [0, 0] }, images: [[0, 0], [0, 0]] });
  const full = draw(parts, { column });
  expect((await measure(full, 960)).boxes).toEqual({
    full: [0, 0], edge: [0, 0], inset: [9, 9], content: [13, 27], plain: [13, 27], nested: [13, 27],
  });
  expect(await measure(full, 360)).toEqual(await measure(draw(parts), 360));
}, 30_000);
