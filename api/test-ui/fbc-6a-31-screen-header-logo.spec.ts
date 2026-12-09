import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { putFlow } from "./dyn-l12-seed";
import { activityQuestion, currentWeight, seedQuote, weightScreen, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });

const palettes = {
  light: { brand_primary: "#A61717", page_bg: "#F7F7FA", card: "#FFFFFF", text: "#222332" },
  dark: { brand_primary: "#F16B70", page_bg: "#1C1F30", card: "#36394A", text: "#FFFFFF" },
};
const audit = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A2/cmp-wf/", import.meta.url);
const wordmark = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="28" viewBox="0 0 100 28">' +
  '<rect width="100" height="28" rx="5" fill="#A61717"/><text x="9" y="20" font-size="17" fill="white">WALK FIT</text></svg>';

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Walk-fit screen header in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [
        { name: "Military Walking Plan" }, { name: "Your daily activity", parts: [activityQuestion] },
        weightScreen(currentWeight), { name: "Your walking plan" },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`,
        roles: { ...palettes[scheme], accent: "#C84E28", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the walking theme");
      const logo = await json<{ url: string }>(await request.post(`${LG_API}/assets/brand-logo`, {
        multipart: { file: { name: "walk-fit.svg", mimeType: "image/svg+xml", buffer: Buffer.from(wordmark) } },
      }), "upload the walking logo");
      // Use the uploaded file directly on the local tenant, which has no image resizing service.
      const logoUrl = new URL(logo.url, shellUrl(quote.host, quote.slug)).href;
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
        frame_config_json: { version: 1, template: "header-footer",
          header: { enabled: true, logo_source: "manual", logo_media_id: logoUrl, tagline: "Walking coach" },
          progress: { style: "bar", position: "under_header" }, back: { style: "text", position: "under_header_left" } },
      } }), "set the frame header, progress and Back button");
      await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
        data: { frame_overrides_json: { theme_id: item.id } },
      }), "apply the walking theme");
      await putFlow(request, quote.quoteId, { v: 1, screens: [
        { section: quote.screens[1]!.public_id, header: "hide" }, { section: quote.screens[2]!.public_id, logo: "hide" },
      ] });
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("applies each override on its screen and restores the theme on navigation", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const root = page.locator("#lg-funnel-root");
          const header = root.locator('.lg-frame-header[data-frame-region="header"]');
          const logo = header.locator("header.lg-header img");
          const tagline = header.getByText("Walking coach", { exact: true });
          const progress = root.locator('[data-frame-region="progress"]');
          const screen = (index: number) => root.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"]`);
          const next = (index: number) => screen(index).locator("[data-lg-continue]").click();
          const back = root.locator('[data-frame-region="back"] [data-lg-back]');
          await expect(root).toHaveCSS("--lg-primary", new RegExp(palettes[scheme].brand_primary, "i"));
          await expect(page.locator('script[src^="/lg/runtime/dyn/l6-progress."]')).toHaveCount(1);
          await expect.poll(() => logo.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

          async function check(index: number) {
            await expect(screen(index)).toBeVisible();
            await expect(header).toBeVisible({ visible: index !== 1 });
            await expect(tagline).toBeVisible({ visible: index !== 1 });
            await expect(logo).toBeVisible({ visible: index !== 1 && index !== 2 });
            await expect(progress).toBeVisible();
          }
          const states = ["theme", "hidden-header", "hidden-logo", "restored"];
          for (const [index, state] of states.entries()) {
            await check(index);
            await info.attach(`${state}-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
            if (index === 1) await screen(index).getByRole("radio", { name: "Walk", exact: true }).click();
            if (index === 2) await screen(index).getByRole("textbox", { name: currentWeight.label }).fill(String(currentWeight.value));
            if (index < states.length - 1) await next(index);
          }
          for (const index of [2, 1, 0]) {
            await back.click();
            await check(index);
          }
          await info.attach("Walk-fit header reference", { path: fileURLToPath(new URL("01-picked-00.png", audit)), contentType: "image/png" });
          await info.attach("Walk-fit question reference", { path: fileURLToPath(new URL("03-b-settled-00.png", audit)), contentType: "image/png" });
        });
      });
    }
  });
}
