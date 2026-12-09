import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, weightScreen, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 60_000 });

const tracks = { smooth: "Smooth colours", blocks: "Blocks", one_colour: "One colour" };
const markers = { dot_bubble: "Dot and bubble", pin: "Pin", line: "Line" };
const bmi = { key: "bmi", field: "bmi", label: "Body Mass Index", value: 28.4 };
const zones = [
  { upto: 25, label: "Normal", tone: "good" }, { upto: 30, label: "Overweight", tone: "mid" },
  { upto: 40, label: "Obese", tone: "bad" },
];
const themes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const rgb = (hex: string) => "rgb(" + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ") + ")";

for (const scheme of ["light", "dark"] as const) {
  test.describe(`BMI scale in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    const roles = { ...themes[scheme], success: "#358753", accent: "#C08044", error: "#B13F45" };
    const trackColour = scheme === "light" ? "#B4C3D1" : "#697C8C";
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [weightScreen(bmi), ...Object.entries(tracks).map(([track, name]) => ({
        name, parts: Object.entries(markers).map(([marker_look, title]) => visual(`bmi_${track}_${marker_look}`, {
          kind: "scale", title, start: { var: "answer:bmi" }, min: { num: 15 }, max: { num: 40 },
          scale: { zones, you_label: "You -", reference_mark: "Normal - 25.1", track, marker_look },
        })),
      }))]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the scale theme");
      await json(await request.patch(`${LG_API}/themes/${item.id}`, { data: { dyn: { visuals: {
        line: roles.brand_primary, track: trackColour, good: roles.success, mid: roles.accent, bad: roles.error, labels: roles.text,
      } } } }), "save the scale palette");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("renders the nine catalogue combinations with the BMI reference", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const screens = quote.screens.map(screen => page.locator(`[data-lg-section-id="${screen.public_id}"]`));
          await screens[0]!.getByRole("textbox", { name: bmi.label }).fill(String(bmi.value));
          for (const [i, track] of Object.keys(tracks).entries()) {
            await screens[i]!.locator("[data-lg-continue]").click();
            const screen = screens[i + 1]!;
            for (const [look, name] of Object.entries(markers)) {
              const scale = screen.getByRole("img", { name, exact: true });
              const mark = scale.locator("[data-lg-dyn-scale-reference-mark]");
              const pointer = scale.locator("[data-lg-dyn-scale-marker]");
              const bar = scale.locator("[data-lg-dyn-scale-bar]");
              await expect(mark).toHaveText("Normal - 25.1");
              await expect(mark).toHaveCSS("word-break", "keep-all");
              await expect(mark).toHaveCSS("color", rgb(roles.text));
              await expect(scale.locator("[data-lg-dyn-scale-pill]")).toHaveText("You - 28.4");
              await expect(scale.locator("[data-lg-dyn-scale-zone]")).toHaveText(zones.map(zone => zone.label));
              await expect(pointer).toHaveCSS("background-color", rgb(roles.brand_primary));
              const barBox = (await bar.boundingBox())!;
              const markerBox = (await pointer.boundingBox())!;
              const refBox = (await mark.boundingBox())!;
              expect(Math.abs(refBox.x + refBox.width - (barBox.x + barBox.width))).toBeLessThan(1);
              expect(refBox.y + refBox.height).toBeLessThanOrEqual(barBox.y);
              const target = barBox.x + barBox.width * (bmi.value - 15) / 25;
              expect(Math.abs(markerBox.x + markerBox.width / 2 - target)).toBeLessThan(1);
              if (look === "pin") {
                await expect(pointer).toHaveCSS("clip-path", /^polygon\(/);
                expect(Math.abs(markerBox.y + markerBox.height - barBox.y)).toBeLessThan(1);
              } else if (look === "line") {
                expect(markerBox.width).toBe(2);
                expect(markerBox.y).toBeLessThanOrEqual(barBox.y);
                expect(markerBox.y + markerBox.height).toBeGreaterThanOrEqual(barBox.y + barBox.height);
              } else {
                await expect(pointer).toHaveCSS("border-radius", "50%");
              }

              const blocks = bar.locator("[data-lg-dyn-scale-block]");
              if (track === "blocks") {
                await expect(bar).toHaveCSS("background-image", "none");
                const cells = await blocks.evaluateAll(els => els.map(el => {
                  const { left, right } = el.getBoundingClientRect();
                  return { left, right, colour: getComputedStyle(el).backgroundColor };
                }));
                expect(cells.map(cell => cell.colour)).toEqual([roles.success, roles.accent, roles.error].map(rgb));
                cells.forEach((cell, index) => {
                  expect(Math.abs(cell.right - (barBox.x + barBox.width * (zones[index]!.upto - 15) / 25))).toBeLessThan(1);
                  if (index) expect(cell.left - cells[index - 1]!.right).toBeCloseTo(2, 0);
                });
              } else {
                await expect(blocks).toHaveCount(0);
                if (track === "smooth") await expect(bar).toHaveCSS("background-image", /^linear-gradient\(/);
                else {
                  await expect(bar).toHaveCSS("background-image", "none");
                  await expect(bar).toHaveCSS("background-color", rgb(trackColour));
                }
              }
            }
            await info.attach(`bmi-${track}-${scheme}-${width}`, { body: await screen.screenshot(), contentType: "image/png" });
          }
        });
      });
    }
  });
}
