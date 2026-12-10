import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN,
  userAgent: REAL_CHROME_UA,
  serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const themes = [
  { scheme: "light", brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  { scheme: "dark", brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
] as const;

for (const { scheme, ...palette } of themes) {
  test.describe(`Public logo fallback with a ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    let quote: SeededQuote;

    test.beforeAll(async ({ request }) => {
      // seedQuote creates a fresh site without a logo. useTheme gives it a centered logo region.
      quote = await seedQuote(request, [{ name: "Welcome" }, { name: "Details" }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, {
        data: {
          name: `${quote.slug} ${scheme}`,
          roles: { ...palette, accent: "#BF6C35", success: "#358753", error: "#B13F45" },
          typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        },
      }), "create the logo test theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test(`omits the Site settings chip at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const url = new URL(shellUrl(quote.host, quote.slug));
        await page.route("**/*", route =>
          new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
        );
        expect((await page.goto(url.href))?.ok()).toBe(true);
        await ready(page);

        const root = page.locator("#lg-funnel-root");
        await expect(root).toHaveAttribute("data-funnel-id", quote.funnelId);
        await expect(root).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
        await expect(root.locator('.lg-frame-header[data-frame-region="logo"]')).toBeEmpty();
        await expect(page.getByText(/No logo/i)).toHaveCount(0);
      });
    }
  });
}
