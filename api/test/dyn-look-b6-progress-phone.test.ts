// Progress, "Position on phones": the row keeps the page's full width and its bar stays in sight, at phone and computer width.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderComposedVariantPreview } from "../src/admin/leadgen/quotes-handlers";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { browserArgs } from "./helpers/browser-args";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

// One page for all: a single-process browser ends with its last page.
let browser: Browser, page: Page;
beforeAll(async () => {
  browser = await chromium.launch({ args: browserArgs });
  page = await browser.newPage();
  await page.route("**/*", route => route.abort());
});
afterAll(async () => { await browser?.close(); });

function draw(engine: "dyn" | undefined, position: string, phone?: string, style = "bar") {
  const { quote, funnel, variant, sections } = makeResolved(["1", "2"].map(n => ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  quote.public_id = "lgq_" + "1".repeat(26);
  funnel.public_id = "lgf_" + "1".repeat(26);
  variant.public_id = "lgn_" + "1".repeat(26);
  funnel.frame_config_json = JSON.stringify({ template: "minimal", progress: { position, style },
    benefit_bar: { enabled: true, items: [{ icon: "check", text: "Fast" }], placement: "below_unit" },
    disclosure: { enabled: true, location: "top_bar", text: "Ad disclosure" }, footer: { enabled: true, blocks: [{ type: "about_paragraph", text: "x" }] },
    ...(phone && { mobile: { progress_position: phone } }) });
  funnel.theme_json = JSON.stringify({ engine });
  return `<style>${funnelChromeCss(getFunnelDesign(), undefined, { frameRegions: true })}</style>` + renderComposedVariantPreview({ quote, funnel, variant, mode: "frame", adminPreview: true, themeRecord: null,
    sections: sections.map(({ section }) => ({ ...section, headline_text: "Question" })) })!.html!;
}
async function regions(html: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  return await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>("[data-frame-region]")]
    .map(el => { const b = el.getBoundingClientRect(); return [el.dataset.frameRegion!, [b.x, b.y, b.width, b.height].map(Math.round)]; })
    .concat([["track", [Math.round(document.querySelector(".lg-progress-track")?.getBoundingClientRect().width ?? -1)]],
      ["overflow", [document.documentElement.scrollWidth - innerWidth]]]))) as Record<string, number[]>;
}
const RULE = "#lg-funnel-root>.lg-frame-progress{width:100%;box-sizing:border-box}";

describe.each([["older page design", undefined], ["newer page design", "dyn"]] as const)("%s", (_name, engine) => {
  it.each([["top", "above_unit"], ["under_header", "above_unit"], ["above_unit", "under_header"], ["in_card", "under_header"]])(
    "%s on phones: the progress row has the page's width and its bar, header, Back and footer stand where they stood", async (phone, position) => {
      for (const width of [390, 1280]) {
        const plain = await regions(draw(engine, position), width), html = draw(engine, position, phone);
        expect(Object.keys(plain), "every kind of row").toEqual(expect.arrayContaining(["back", "footer", "header", "progress"]));
        expect(plain.track![0], `bar without the setting at ${width}`).toBeGreaterThan(200);
        expect(html).toContain(RULE);
        const now = await regions(html, width), before = await regions(html.replace(RULE, ""), width), all = await regions(html.replace(RULE, RULE.replace(".lg-frame-progress", ".lg-frame-region")), width);
        for (const [name, what] of [["before", before], ["every row widened", all], ["now", now]] as const)
          console.log(`rows ${engine ?? "older"} ${position} to ${phone} ${width} ${name}: ${["header", "back", "footer", "progress", "track"].map(k => `${k} ${what[k]!.join(",")}`).join(" | ")}`);
        expect([now.progress![2], now.track, now.overflow], `at ${width}`).toEqual([plain.progress![2], plain.track, plain.overflow]);
        for (const row of ["header", "back", "footer"]) expect([now[row]![0], now[row]![2]], `${row} at ${width}: left edge and width`).toEqual([before[row]![0], before[row]![2]]);
      }
    });
  it("a page without the setting, or with the position it already has, gets no extra rule", () => {
    expect(draw(engine, "above_unit", "above_unit")).not.toContain(RULE);
    expect(draw(engine, "above_unit")).not.toContain(RULE);
  });
});
