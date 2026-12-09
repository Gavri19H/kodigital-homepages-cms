import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });

const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#9AC8FF" },
] as const;
const headline = { type: "QuestionHeadline", question_id: "headline", bind: "section_headline" };
// Both screens must remain scrollable. Otherwise hiding a tall screen can clamp the offset to zero by itself.
const notes = Array.from({ length: 12 }, (_, i) => ({
  type: "TextBlock", question_id: `note_${i}`, props: { role: "body",
    text: "Record your starting point and choose a date to check your progress. ".repeat(8).trim() },
}));

for (const { scheme, ...palette } of themes) {
  test.describe(`A20 small faults on the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const line = (labels: "ends" | "none", title: string) => visual("line_" + labels, {
        kind: "line", title, start: { num: 92 }, end: { num: 78 },
        line: { shape: "ease_out", points: 4, labels, gradient: false, area: false },
        fill: { mode: "value", seconds: 0.3, show: "number" },
      });
      quote = await seedQuote(request, [
        { name: "Getting started", parts: [headline, ...notes] },
        { name: "Your weight plan", parts: [
          headline,
          { type: "NumberInputQuestion", question_id: "weight", internal_field: "weight", answer_type: "number",
            props: { label: "Current weight", dyn: { units: { pair: "kg_lbs", start: "a" } } } },
          { type: "DateQuestion", question_id: "date", internal_field: "date", props: { label: "Target date" } },
          { type: "EmailInputQuestion", question_id: "email", internal_field: "email", props: { label: "Email" } },
          { type: "DropdownQuestion", question_id: "period", internal_field: "period", answer_type: "enum",
            props: { label: "Plan length" }, choices: [{ label: "One month", value: "month", analytics_id: "month" }] },
          line("ends", "Weight projection"), line("none", "End counter"), ...notes,
        ] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 12 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the small-text theme");
      await useTheme(request, quote, item.id);
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: { frame_config_json: {
        version: 1, template: "centered", header: { enabled: false },
        progress: { style: "bar", position: "top", sticky: true }, back: { position: "beside_progress" },
      } } }), "pin the progress and Back row");
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          contextOptions: { reducedMotion: width === 390 ? "reduce" : "no-preference" },
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("opens at the top, fits the fields and displays each chart value once", async ({ page }) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const root = page.locator("#lg-funnel-root");
          await expect(root).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
          const entry = root.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          const fields = root.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
          const scrollY = () => page.evaluate(() => window.scrollY);
          const next = entry.locator("[data-lg-continue]");
          await next.scrollIntoViewIfNeeded();
          await expect.poll(scrollY).toBeGreaterThan(0);
          await next.click();
          await expect(fields).toBeVisible();
          await expect.poll(scrollY).toBe(0);
          const bar = root.locator(".lg-frame-progress--sticky");
          await expect(bar.locator("[data-lg-back]")).toBeVisible();
          const heading = fields.getByText("Your weight plan", { exact: true });
          expect(await heading.evaluate(el => el.getBoundingClientRect().top))
            .toBeGreaterThanOrEqual(await bar.evaluate(el => el.getBoundingClientRect().bottom) - 1);

          const number = fields.locator('input[data-l2-proxy="value"]');
          const date = fields.locator('input[type="date"]');
          for (const field of [number, date, fields.locator('input[type="email"]'), fields.locator("select.lg-input")]) {
            await expect(field).toBeVisible();
            expect(await field.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
          }
          // Native textareas share the public .lg-input rule with the rendered controls.
          const textareaPx = await fields.evaluate(el => {
            const probe = el.appendChild(document.createElement("textarea"));
            probe.className = "lg-input";
            const px = parseFloat(getComputedStyle(probe).fontSize);
            probe.remove();
            return px;
          });
          expect(textareaPx).toBeGreaterThanOrEqual(16);
          const numberBox = (await number.boundingBox())!;
          const dateBox = (await date.boundingBox())!;
          const labelBox = (await fields.getByText("Current weight", { exact: true }).boundingBox())!;
          expect(Math.abs(numberBox.width - dateBox.width)).toBeLessThanOrEqual(1);
          expect(Math.abs(numberBox.x - dateBox.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(numberBox.x - labelBox.x)).toBeLessThanOrEqual(1);

          const chart = fields.getByRole("img", { name: "Weight projection" });
          await expect(chart.locator("svg text").filter({ hasText: /^78$/ })).toBeVisible();
          await expect(chart.locator("[data-lg-dyn-count]:visible")).toHaveCount(0);
          const counter = fields.getByRole("img", { name: "End counter" }).locator("[data-lg-dyn-count]");
          await expect(counter).toBeVisible();
          await expect(counter).toHaveText("78");
          await page.evaluate(() => window.scrollTo({ top: 400, behavior: "instant" }));
          await expect.poll(scrollY).toBeGreaterThan(0);
          await bar.locator("[data-lg-back]").click();
          await expect(entry).toBeVisible();
          await expect.poll(scrollY).toBe(0);
        });
      });
    }
  });
}
