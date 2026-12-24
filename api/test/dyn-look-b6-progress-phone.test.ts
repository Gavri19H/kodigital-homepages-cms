// Progress, "Position on phones": the row keeps the page's full width and its bar stays in sight, at phone and computer width.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderComposedVariantPreview } from "../src/admin/leadgen/quotes-handlers";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { lookCss } from "../src/public/leadgen/look/css";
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

function draw(engine: "dyn" | undefined, position: string, phone?: string, progress: object = {}, looks?: object, back?: object) {
  const { quote, funnel, variant, sections } = makeResolved(["1", "2"].map(n => ({ public_id: "lgs_" + n.repeat(26), content_version: 1 })));
  quote.public_id = "lgq_" + "1".repeat(26);
  funnel.public_id = "lgf_" + "1".repeat(26);
  variant.public_id = "lgn_" + "1".repeat(26);
  funnel.frame_config_json = JSON.stringify({ template: "minimal", progress: { position, style: "bar", ...progress }, ...(back && { back }),
    benefit_bar: { enabled: true, items: [{ icon: "check", text: "Fast" }], placement: "below_unit" },
    disclosure: { enabled: true, location: "top_bar", text: "Ad disclosure" }, footer: { enabled: true, blocks: [{ type: "about_paragraph", text: "x" }] },
    ...(phone && { mobile: { progress_position: phone } }) });
  funnel.theme_json = JSON.stringify({ engine, ...(looks && { looks }) });
  return `<style>${funnelChromeCss(getFunnelDesign(), undefined, { frameRegions: true })}${looks ? lookCss("#lg-funnel-root", looks as never, { desktopMin: "768px" } as never, {}) : ""}</style>` + renderComposedVariantPreview({ quote, funnel, variant, mode: "frame", adminPreview: true, themeRecord: null,
    sections: sections.map(({ section }) => ({ ...section, headline_text: "Question" })) })!.html!;
}
async function regions(html: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.setContent(html, { waitUntil: "domcontentloaded" });
  return await page.evaluate<Record<string, number[]>>(`Object.fromEntries([...document.querySelectorAll("[data-frame-region]")]
    .map(el => { const b = el.getBoundingClientRect(); return [el.dataset.frameRegion, [b.x, b.y, b.width, b.height].map(Math.round)]; })
    .concat([["track", [Math.round(document.querySelector(".lg-progress-track")?.getBoundingClientRect().width ?? -1)]],
      ["overflow", [document.documentElement.scrollWidth - innerWidth]]]))`);
}
const RULE = ":where(#lg-funnel-root)>.lg-frame-progress{width:-moz-available;width:-webkit-fill-available;width:stretch}";

describe.each([["older page design", undefined], ["newer page design", "dyn"]] as const)("%s", (_name, engine) => {
  it.each([["top", "above_unit"], ["under_header", "above_unit"], ["above_unit", "under_header"], ["in_card", "under_header"]])(
    "%s on phones: the progress row has the page's width and its bar, header, Back and footer stand where they stood", async (phone, position) => {
      for (const width of [390, 1280]) {
        const plain = await regions(draw(engine, position), width), html = draw(engine, position, phone);
        expect(Object.keys(plain), "every kind of row").toEqual(expect.arrayContaining(["back", "footer", "header", "progress"]));
        expect(plain.track![0], `bar without the setting at ${width}`).toBeGreaterThan(200);
        expect(html).toContain(RULE);
        const now = await regions(html, width), before = await regions(html.replace(RULE, ""), width);
        for (const [name, what] of [["before", before], ["now", now]] as const)
          console.log(`rows ${engine ?? "older"} ${position} to ${phone} ${width} ${name}: ${["header", "back", "footer", "progress", "track"].map(k => `${k} ${what[k]!.join(",")}`).join(" | ")}`);
        expect([now.progress![2], now.track, now.overflow], `at ${width}`).toEqual([plain.progress![2], plain.track, plain.overflow]);
        for (const row of ["header", "back", "footer"]) expect([now[row]![0], now[row]![2]], `${row} at ${width}: left edge and width`).toEqual([before[row]![0], before[row]![2]]);
      }
    });
  // Whatever the row is, it stands left and right as the same row does on a page without a phone position.
  it.each([["dots", { style: "dots" }], ["numbered steps", { style: "numbered" }], ["percent", { style: "percent" }], ["aligned left", { align: "left" }], ["aligned right", { align: "right" }],
    ["pinned", { sticky: true }], ["full width", { width: "full" }], ["a side space on both sides", {}, { "place.left": 20, "place.right": 20 }], ["a side space on the left", {}, { "place.left": 20 }],
    ["aligned right with a side space", { align: "right" }, { "place.right": 20 }], ["Back beside the bar", {}, undefined, { position: "beside_progress" }],
    // Every other writer of the row's width or side margins (look/map/theme-progress.json, "Different here", a value for phones).
    ...[{ "size.width": "200px" }, { "size.width": "60%" }, { "size.width@phone": "200px" }, { "size.max_width": 200 }, { "size.max_width@phone": 240 }].flatMap(own => [{}, { align: "left" }, { align: "right" }]
      .map(align => [`${JSON.stringify(own)} ${JSON.stringify(align)}`, align, own])),
    ["a width and a side space", {}, { "size.width": "200px", "place.left": 20 }], ["Alignment as a look", {}, { "place.left": "auto", "place.right": 0 }], ["Alignment as a look with a width", {}, { "size.width": "200px", "place.left": "auto", "place.right": 0 }],
    ["a side space on phones", {}, { "place.left@phone": 20, "place.right@phone": 20 }], ["content width", { width: "content" }]] as [string, object, object?, object?][])(
    "%s: the row is where it is on a page without the setting", async (name, progress, row, back) => {
      const looks = row && { progress_row: row };
      if (row && !engine) return; // the older engine draws no look
      for (const [position, phone] of [["above_unit", "top"], ["under_header", "above_unit"]] as const) {
        const plain = await regions(draw(engine, position, undefined, progress, looks, back), 390), html = draw(engine, position, phone, progress, looks, back), now = await regions(html, 390);
        console.log(`row ${engine ?? "older"} ${name} ${position} to ${phone}: progress ${now.progress} (without: ${plain.progress}) track ${now.track} (${plain.track}) over ${now.overflow}`);
        expect([now.progress![0], now.progress![2], now.track, now.overflow]).toEqual([plain.progress![0], plain.progress![2], plain.track, plain.overflow]);
        if (row && !/^Alignment as a look$/.test(name)) expect(plain.progress![2], "the row's own look is drawn at all").toBeLessThan(374);
      }
    });
  it("a page without the setting, or with the position it already has, gets no extra rule", () => {
    expect(draw(engine, "above_unit", "above_unit")).not.toContain(RULE);
    expect(draw(engine, "above_unit")).not.toContain(RULE);
  });
});
