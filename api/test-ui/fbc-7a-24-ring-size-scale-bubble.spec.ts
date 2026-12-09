import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 60_000 });

const sizes = { small: 132, medium: 176, large: 220 };
const thicknesses = { thin: 8, medium: 12, thick: 16 };
const scales = [
  { title: "Pops in when the marker stops", marker: "slides", bubble: "after_marker" },
  { title: "With the marker", marker: "slides", bubble: "with_marker" },
  { title: "Appears at the value", marker: "at_value", bubble: "with_marker" },
  { title: "Appears at the value with a delayed bubble", marker: "at_value", bubble: "after_marker" },
] as const;
const zones = [{ upto: 50, label: "Low" }, { upto: 100, label: "High" }];
const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Ring and scale settings in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{ name: "Begin" }, ...Object.keys(sizes).map(size => ({
        name: `${size} rings`,
        parts: Object.keys(thicknesses).map(thickness => visual(`ring_${size}_${thickness}`, {
          kind: "ring", title: `${size} ring, ${thickness} stroke`, ring: { size, thickness },
          end: { num: 75 }, max: { num: 100 }, fill: { mode: "value", seconds: 0.3, show: "percent" },
        })),
      })), {
        name: "Scale", parts: scales.map(({ title, marker, bubble }) => visual(`${marker}_${bubble}`, {
          kind: "scale", title, start: { num: 75 }, min: { num: 0 }, max: { num: 100 },
          scale: { zones, you_label: "You", marker, bubble }, fill: { mode: "value", seconds: 1, show: "none" },
        })),
      }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the ring and scale theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("draws all nine rings and shows each scale bubble at the selected moment", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          await page.clock.install();
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(palettes[scheme].brand_primary, "i"));
          const screen = (i: number) => page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
          for (const [i, [size, diameter]] of Object.entries(sizes).entries()) {
            await screen(i).locator("[data-lg-continue]").click();
            const rings = screen(i + 1);
            for (const [thickness, stroke] of Object.entries(thicknesses)) {
              const ring = rings.getByRole("img", { name: `${size} ring, ${thickness} stroke`, exact: true });
              const svg = ring.locator("svg");
              await expect(svg).toHaveCSS("width", `${diameter}px`);
              await expect(svg).toHaveCSS("height", `${diameter}px`);
              await expect(svg.locator("circle")).toHaveCount(2);
              for (const circle of await svg.locator("circle").all()) await expect(circle).toHaveAttribute("stroke-width", String(stroke));
              await expect(ring.locator("[data-lg-dyn-count]")).toHaveText("75%");
            }
            await info.attach(`${size}-rings-${scheme}-${width}`, { body: await rings.screenshot(), contentType: "image/png" });
          }

          const lastRingScreen = Object.keys(sizes).length;
          const results = screen(lastRingScreen + 1);
          await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
          await screen(lastRingScreen).locator("[data-lg-continue]").press("Enter");
          await expect.poll(async () => {
            const firstDot = results.locator("[data-lg-dyn-scale-marker]").first();
            if (!await firstDot.isVisible()) await page.clock.runFor(16);
            return firstDot.isVisible();
          }).toBe(true);
          for (const elapsed of [0, 500, 1100]) {
            if (elapsed) await page.clock.runFor(elapsed === 500 ? 500 : 600);
            for (const { title, marker, bubble } of scales) {
              const scale = results.getByRole("img", { name: title, exact: true });
              const dot = scale.locator("[data-lg-dyn-scale-marker]");
              const pill = scale.locator("[data-lg-dyn-scale-pill]");
              await expect(dot).toBeVisible();
              const left = await dot.evaluate(el => (el as HTMLElement).style.left);
              expect(await pill.evaluate(el => (el as HTMLElement).style.left)).toBe(left);
              const settled = marker === "at_value" || elapsed >= 1000;
              if (settled) expect(left).toBe("75%");
              else {
                expect(parseFloat(left)).toBeLessThan(75);
                if (elapsed > 0) expect(parseFloat(left)).toBeGreaterThan(0);
              }
              if (bubble === "after_marker" && !settled) await expect(pill).toBeHidden();
              else {
                await expect(pill).toBeVisible();
                await expect(pill).toHaveText("You 75");
              }
            }
            if (elapsed) await info.attach(`scales-${elapsed}ms-${scheme}-${width}`, {
              body: await results.screenshot(), contentType: "image/png",
            });
          }
        });
      });
    }
  });
}
