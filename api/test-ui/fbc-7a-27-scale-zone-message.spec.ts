import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, weightScreen, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });

const title = "Body Mass Index (BMI)";
const bmi = { key: "bmi", field: "body_mass_index", label: "Enter your BMI", value: 28.4 };
const normal = "Great, you are in a healthy range";
const risk = "🤔 Risks for an unhealthy BMI";
const details = "High blood pressure, heart disease, stroke, type 2 diabetes, some types of cancer, back pain.";
const zones = [
  { upto: 25, label: "Normal", tone: "good" },
  { upto: 30, label: "Overweight", tone: "mid" },
  { upto: 40, label: "Obese", tone: "bad" },
];
const themes = [
  { scheme: "light", brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  { scheme: "dark", brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
] as const;

for (const { scheme, ...roles } of themes) {
  test.describe(`BMI zone messages in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const scale = visual("bmi_scale", {
        kind: "scale", title, start: { var: "answer:bmi" }, min: { num: 15 }, max: { num: 40 },
        dyn: { vars: { spans: { reading: { var: "answer:bmi", format: "as_is" } } } },
        scale: {
          zones, you_label: "You -", reference_mark: "Normal - 25.1", show_title_page: true, numbers_under_zone: false,
          zone_messages: [
            { zone: 0, message: normal }, { zone: 1, message: `${risk}\n${details}` },
            { zone: 2, message: `${risk}\nYour BMI is {{v:reading}}.` },
          ],
        },
      });
      quote = await seedQuote(request, [{ name: "Begin" }, {
        name: "Summary of your fitness level", parts: [...weightScreen(bmi).parts!, scale],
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

        test("updates the health-risk box as the visitor edits the answer on the same screen", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
          const result = page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
          const chart = result.getByRole("img", { name: title, exact: true });
          const input = result.getByRole("textbox", { name: bmi.label });
          const message = result.locator('[aria-live="polite"] [data-lg-dyn-scale-zone-message]');
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(roles.brand_primary, "i"));
          await expect(chart.locator("[data-lg-dyn-scale-zone]")).toHaveText(zones.map(zone => zone.label));
          await expect(message).toHaveCount(0);
          for (const [value, expected] of [
            ["25", normal], ["28.4", `${risk}\n${details}`], ["35", `${risk}\nYour BMI is 35.`], ["25", normal],
          ] as const) {
            await input.fill(value);
            await expect(message).toHaveText(expected);
            await expect(message).toBeVisible();
            await expect(message).toHaveCSS("border-top-style", "solid");
            await expect(message).toHaveCSS("border-top-width", "1px");
            await expect(message).toHaveCSS("word-break", "keep-all");
            const box = (await message.boundingBox())!;
            const scale = (await chart.boundingBox())!;
            expect(box.y).toBeGreaterThanOrEqual(scale.y + scale.height - 1);
            expect(await message.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
            if (value === "28.4") {
              await info.attach(`bmi-health-risk-${scheme}-${width}`, { body: await result.screenshot(), contentType: "image/png" });
            }
          }
          await input.fill("");
          await expect(message).toHaveCount(0);
        });
      });
    }
  });
}
