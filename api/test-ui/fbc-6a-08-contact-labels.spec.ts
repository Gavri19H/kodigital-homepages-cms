import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#9AC8FF" },
] as const;

for (const { scheme, ...palette } of themes) {
  test.describe(`Contact labels in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const parts = ["Email", "Phone"].map(caption => ({
        type: caption + "InputQuestion", question_id: "q_" + caption.toLowerCase(),
        internal_field: caption.toLowerCase(), props: { dyn: { label_for_input: true } },
      }));
      quote = await seedQuote(request, [
        { name: "Contact", parts: [{ type: "Stack", question_id: "contact", children: parts }] },
        { name: "Next screen" },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`,
        roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the contact theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({
          viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA,
        });

        test("names both fields and focuses each one from its visible caption", async ({ page }, testInfo) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
          const screen = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          for (const [caption, type] of [["Email", "email"], ["Phone", "tel"]] as const) {
            const input = screen.locator(`input[type="${type}"]`);
            await expect(input).toBeVisible();
            await expect(input).toHaveAccessibleName(caption);
            const label = screen.getByText(caption, { exact: true });
            await expect(label).toBeVisible();
            await label.click();
            await expect(input).toBeFocused();
          }
          await testInfo.attach(`contact-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
        });
      });
    }
  });
}
