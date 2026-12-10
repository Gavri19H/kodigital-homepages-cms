import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, weightScreen, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });

const bmi = { key: "bmi", field: "bmi", label: "Body Mass Index", value: 28.4 };
const title = "Body Mass Index (BMI)";
const reference = "Normal - 25.1";
const zones = [
  { upto: 25, label: "Normal", tone: "good" },
  { upto: 30, label: "Overweight", tone: "mid" },
  { upto: 40, label: "Obese", tone: "bad" },
];
const themes = [
  { scheme: "light", brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  { scheme: "dark", brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
] as const;

function bmiScale(id: string, settings: Record<string, unknown> = {}) {
  return visual(id, {
    kind: "scale", title, start: { var: "answer:bmi" }, min: { num: 15 }, max: { num: 40 },
    scale: { zones, you_label: "You -", reference_mark: reference, ...settings },
  });
}

for (const { scheme, ...roles } of themes) {
  test.describe(`BMI scale in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [weightScreen(bmi), {
        name: "Summary of your fitness level",
        parts: [
          bmiScale("configured_bmi", { show_title_page: true, numbers_under_zone: false, your_zone_label: "same_as_others" }),
          bmiScale("existing_bmi"),
        ],
      }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...roles, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the scale theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("shows the configured and existing scales on the public results screen", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(roles.brand_primary, "i"));
          const input = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          await input.getByRole("textbox", { name: bmi.label }).fill(String(bmi.value));
          await input.locator("[data-lg-continue]").click();
          const result = page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
          const scales = result.getByRole("img", { name: title, exact: true });
          await expect(scales).toHaveCount(2);
          const configured = scales.nth(0);
          const existing = scales.nth(1);
          const heading = configured.locator("[data-lg-dyn-scale-top-row] > :first-child");
          const mark = configured.locator("[data-lg-dyn-scale-top-row] > :last-child");
          await expect(heading).toBeVisible();
          await expect(heading).toHaveText(title);
          await expect(mark).toHaveText(reference);
          await expect(configured.locator("[data-lg-dyn-scale-ticks]")).toHaveCount(0);
          await expect(existing.getByText(title, { exact: true })).toHaveCount(0);
          await expect(existing.locator("[data-lg-dyn-scale-reference-mark]")).toHaveText(reference);
          await expect(existing.locator("[data-lg-dyn-scale-ticks] > span")).toHaveText(["15", "25", "30", "40"]);

          for (const scale of [configured, existing]) {
            await expect(scale.locator("[data-lg-dyn-scale-pill]")).toHaveText("You - 28.4");
            const labels = scale.locator("[data-lg-dyn-scale-zone]");
            await expect(labels).toHaveText(zones.map(zone => zone.label));
            for (const [i, zone] of zones.entries()) {
              const bold = scale === existing && zone.label === "Overweight";
              await expect(labels.nth(i)).toHaveCSS("font-weight", bold ? "700" : "400");
              await expect(labels.nth(i)).toHaveCSS("opacity", bold ? "1" : "0.55");
            }
          }

          const bar = (await configured.locator("[data-lg-dyn-scale-bar]").boundingBox())!;
          const labels = (await configured.locator("[data-lg-dyn-scale-labels]").boundingBox())!;
          const headingBox = (await heading.boundingBox())!;
          const markBox = (await mark.boundingBox())!;
          const root = (await configured.boundingBox())!;
          expect(Math.abs(headingBox.x - bar.x)).toBeLessThan(1);
          expect(Math.abs(markBox.x + markBox.width - (bar.x + bar.width))).toBeLessThan(1);
          expect(Math.abs(labels.y - (bar.y + bar.height))).toBeLessThan(1);
          expect(Math.abs(root.y + root.height - (labels.y + labels.height))).toBeLessThan(1);
          await info.attach(`bmi-scales-${scheme}-${width}`, { body: await result.screenshot(), contentType: "image/png" });
        });
      });
    }
  });
}
