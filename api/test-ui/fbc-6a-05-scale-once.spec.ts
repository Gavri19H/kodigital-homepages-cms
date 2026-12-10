import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, weightScreen, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const zones = [
  { upto: 18.5, label: "UNDERWEIGHT", tone: "mid" }, { upto: 25, label: "NORMAL", tone: "good" },
  { upto: 30, label: "OVERWEIGHT", tone: "mid" }, { upto: 40, label: "HIGH", tone: "bad" },
];
const scales = [
  { label: "You — {{v:s1}}", show: "none", caption: "You — 27.7" },
  { label: "You", show: "number", caption: "You 27.7" },
] as const;
const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
] as const;

for (const { scheme, ...palette } of themes) {
  test.describe(`Walk 26 results scale with the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const input = { key: "bmi", field: "bmi", label: "Body Mass Index", value: 27.7 };
      const start = { var: `answer:${input.key}` };
      quote = await seedQuote(request, [weightScreen(input), ...scales.map(({ label, show }) => ({
        name: show === "none" ? "Your starting point" : "Your scale",
        parts: [visual("bmi_scale", {
          kind: "scale", title: "Body Mass Index (BMI)", start, min: { num: 15 }, max: { num: 40 },
          scale: { you_label: label, zones }, fill: { mode: "value", seconds: 1, show },
          ...(show === "none" && { dyn: { vars: { spans: { s1: start } } } }),
        })],
      }))]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the scale theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("prints the result once and keeps each zone word on one line", async ({ page }, testInfo) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
          const screens = quote.screens.map(screen => page.locator(`[data-lg-section-id="${screen.public_id}"]`));
          await screens[0]!.getByRole("textbox", { name: "Body Mass Index" }).fill("27.7");
          for (const [index, scale] of scales.entries()) {
            await screens[index]!.locator("[data-lg-continue]").click();
            const screen = screens[index + 1]!;
            const pill = screen.locator("[data-lg-dyn-scale-pill]");
            await expect(pill).toBeVisible();
            await expect(pill).toHaveText(scale.caption);
            expect((await page.locator("body").innerText()).match(/27\.7/g)).toHaveLength(1);
            const labels = screen.locator("[data-lg-dyn-scale-zone]");
            await expect(labels).toHaveText(zones.map(zone => zone.label));
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            const sizes = await labels.evaluateAll(elements => elements.map(el => {
              const label = el.textContent!.trim();
              return { label, height: el.getBoundingClientRect().height,
                maxHeight: label.split(/\s+/).length * parseFloat(getComputedStyle(el).lineHeight) };
            }));
            for (const { label, height, maxHeight } of sizes) {
              expect(height, label).toBeGreaterThan(0);
              expect(height, label).toBeLessThanOrEqual(maxHeight + 1);
            }
            if (index === 0) await testInfo.attach(`walk-26-${scheme}-${width}`, {
              body: await page.screenshot(), contentType: "image/png",
            });
          }
        });
      });
    }
  });
}
