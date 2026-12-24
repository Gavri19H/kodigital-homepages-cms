// Progress, "Position on phones": the row keeps the page's full width and its bar stays in sight, at phone and computer width.
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderComposedVariantPreview } from "../src/admin/leadgen/quotes-handlers";
import { browserArgs } from "./helpers/browser-args";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); });
afterAll(async () => { await browser?.close(); });

function draw(engine: "dyn" | undefined, position: string, phone?: string, style = "bar") {
  const { quote, funnel, variant, sections } = makeResolved(["1", "2"].map(n => ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  funnel.frame_config_json = JSON.stringify({ template: "minimal", progress: { position, style },
    ...(phone && { mobile: { progress_position: phone } }) });
  funnel.theme_json = JSON.stringify({ engine });
  return renderComposedVariantPreview({ quote, funnel, variant, mode: "frame", adminPreview: true, themeRecord: null,
    sections: sections.map(({ section }) => ({ ...section, headline_text: "Question" })) })!.html!;
}
async function regions(html: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  try {
    await page.route("**/*", route => route.abort());
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    return await page.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>("[data-frame-region]")]
      .map(el => [el.dataset.frameRegion!, Math.round(el.getBoundingClientRect().width)])
      .concat([["track", Math.round(document.querySelector(".lg-progress-track")?.getBoundingClientRect().width ?? -1)],
        ["overflow", document.documentElement.scrollWidth - innerWidth]])));
  } finally { await page.close(); }
}

describe.each([["older page design", undefined], ["newer page design", "dyn"]] as const)("%s", (_name, engine) => {
  it.each([["top", "above_unit"], ["under_header", "above_unit"], ["above_unit", "under_header"], ["in_card", "under_header"]])(
    "%s on phones: every row is as wide as without the setting", async (phone, position) => {
      for (const width of [390, 1280]) {
        const plain = await regions(draw(engine, position), width);
        expect(plain.track, `bar without the setting at ${width}`).toBeGreaterThan(200);
        expect(await regions(draw(engine, position, phone), width), `at ${width}`).toEqual(plain);
      }
    });
  it("a page without the setting, or with the position it already has, gets no extra rule", () => {
    expect(draw(engine, "above_unit", "above_unit")).not.toContain("lg-frame-progress{width:100%}");
    expect(draw(engine, "above_unit")).not.toContain("lg-frame-progress{width:100%}");
  });
});
