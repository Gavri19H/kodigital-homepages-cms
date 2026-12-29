import { LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { expect, test, type Page } from "@playwright/test";
import liveSections from "../test/fixtures/fbc-8a-live-sections.json" with { type: "json" };
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { seedSimpleFunnel } from "./leadgen-rework-acceptance-helpers-b";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });

const required = "This field is required.";
const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#9AC8FF" },
] as const;

async function openFunnel(page: Page, quote: { host: string; slug: string }) {
  const url = new URL(shellUrl(quote.host, quote.slug));
  await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
  expect((await page.goto(url.href))?.ok()).toBe(true);
  await ready(page);
}

for (const { scheme, ...palette } of themes) {
  test.describe(`Walk 7 with the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const labels = ["Stubborn belly fat", "Night cravings", "Chronic stress", "Constant fatigue", "Mood swings"];
      quote = await seedQuote(request, [
        { name: "Which of these do you experience?", parts: [
          { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
          { type: "Subheadline", question_id: "subtitle", props: { text: "Select all that apply" } },
          { type: "MultiChoiceCardGroup", question_id: "q_stress", internal_field: "stress", answer_type: "array",
            required: true, props: { label: "Stress symptoms", columns: 1 },
            choices: labels.map((label, i) => ({ label, value: label, analytics_id: "symptom_" + i })) },
        ] },
        { name: "Sleep", parts: [{ type: "NumberInputQuestion", question_id: "sleep_hours", internal_field: "sleep_hours",
          required: true, props: { label: "Hours of sleep", dyn: { messages: { if_not_answered: "Enter your hours of sleep." } } } }] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the walk theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("clears the error on a valid pick and fills the viewport", async ({ page }, info) => {
          await openFunnel(page, quote);
          await expect(page.locator('head script[src^="/lg/runtime/dyn/engine."]')).toHaveCount(1);
          const screen = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          const next = screen.locator("[data-lg-continue]");
          const group = screen.locator('[data-lg-field="stress"]');
          const error = screen.locator('[data-lg-error-for="stress"]');
          const pick = group.getByRole("checkbox", { name: "Chronic stress" });
          const other = group.getByRole("checkbox", { name: "Night cravings" });
          const normalBorder = await other.evaluate(el => getComputedStyle(el).borderTopColor);
          const body = page.locator("body");
          const pageRgb = palette.page_bg.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ");
          await expect(body).toHaveCSS("margin", "0px");
          await expect(body).toHaveCSS("background-color", `rgb(${pageRgb})`);
          const overflow = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
            - document.documentElement.clientWidth);
          expect(await overflow()).toBeLessThanOrEqual(0);

          await next.click();
          await expect(error).toBeVisible();
          await expect(error).toHaveText(required);
          await expect(group).toHaveClass(/\blg-error\b/);
          await expect(other).not.toHaveCSS("border-top-color", normalBorder);
          await info.attach(`walk-07-empty-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
          await pick.click();
          await expect(pick).toBeChecked();
          await expect(error).toBeHidden();
          await expect(group).not.toHaveClass(/\blg-error\b/);
          await expect(other).toHaveCSS("border-top-color", normalBorder);
          expect(await overflow()).toBeLessThanOrEqual(0);
          await info.attach(`walk-07-picked-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });

          await pick.click();
          await expect(pick).not.toBeChecked();
          await expect(error).toBeHidden();
          await next.click();
          await expect(error).toBeVisible();
          await pick.click();
          await next.click();
          await expect(page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`)).toBeVisible();
        });
      });
    }
  });
}

test("a local copy of live section 40 keeps the classic required error and body margin", async ({ request, page }, info) => {
  const saved = liveSections.find(row => row.id === 40)!;
  const { components } = JSON.parse(saved.content_json);
  const section = await createSection(request, "Home Security Features", components, { continue_mode: "button" });
  const quote = await seedSimpleFunnel(request, "a22-classic", [section.id]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openFunnel(page, quote);
  await expect(page.locator(`head script[src="/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js"]`)).toHaveCount(1);
  await expect(page.locator("body")).toHaveCSS("margin", "8px");
  await page.locator("[data-lg-section]:visible [data-lg-continue]").click();
  const screen = page.locator(`[data-lg-section-id="${section.public_id}"]`);
  const error = screen.locator("[data-lg-error-for]");
  await screen.locator("[data-lg-continue]").click();
  await expect(error).toBeVisible();
  const pick = screen.getByRole("checkbox", { name: "Cameras", exact: true });
  await pick.click();
  await expect(pick).toBeChecked();
  await expect(error).toBeVisible();
  await expect(error).toHaveText(required);
  await expect(screen.locator('[data-lg-field="field_msyflduv_153f"]')).toHaveClass(/\blg-error\b/);
  await info.attach("classic-section-40-picked", { body: await page.screenshot(), contentType: "image/png" });
});
