// Only for the reader of item 71, not for the main line: one line chart with an area colour alone, as live draws it (the box painted too)
// and as item 71 does, at 390 and 1280. Each picture is printed as one line: PICTURE <name> <base64 PNG>.
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { teardown } from "./helpers/dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 120_000);
afterAll(async () => { await browser?.close(); await teardown(); });
const NOW = "{--lg-dyn-visuals-fill:#12AB34!important", LIVE = "{background-color:#12AB34!important;--lg-dyn-visuals-fill:#12AB34!important";

it.each([390, 1280])("pictures at %i", async width => {
  const part = { ...makePart("part-line-chart", 1) as object, look: { chart_drawing: { "box.fill.colour": "#12AB34" } } };
  const now = (await drawFourPlaces(lookFixture({ parts: [part], theme: { dyn: {} } }), width)).page as string;
  expect(now).toContain(NOW);
  const js = new Map([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const]);
  for (const [name, html] of [["before", now.replaceAll(NOW, LIVE)], ["after", now]] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/*", route => {
      if (/^(fetch|xhr|ping)$/.test(route.request().resourceType())) return;
      const { pathname } = new URL(route.request().url()), script = js.get(pathname.split("/").pop()!);
      return pathname === "/" ? route.fulfill({ contentType: "text/html", body: html })
        : script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
    });
    await page.goto("https://item71.invalid/", { waitUntil: "load" });
    // The chart may stand on a later screen: show that one alone.
    await page.evaluate(() => {
      const d = (globalThis as any).document, chart = d.querySelector("div.lg-dyn-visual--line[data-lg-look], [data-lg-look] div.lg-dyn-visual--line"), own = chart.closest("[data-lg-section]");
      for (const s of d.querySelectorAll("[data-lg-section]")) { s.hidden = s !== own; if (s === own) s.style.removeProperty("display"); }
    });
    await page.waitForTimeout(2_000);
    const chart = page.locator("div.lg-dyn-visual--line[data-lg-look], [data-lg-look] div.lg-dyn-visual--line").first();
    // The page itself: painted before, unpainted after.
    expect(await chart.evaluate(el => (globalThis as any).getComputedStyle(el).backgroundColor), name).toBe(name === "before" ? "rgb(18, 171, 52)" : "rgba(0, 0, 0, 0)");
    console.log(`PICTURE ${name}-${width} ${(await chart.screenshot()).toString("base64")}`);
    await page.close();
  }
}, 120_000);
