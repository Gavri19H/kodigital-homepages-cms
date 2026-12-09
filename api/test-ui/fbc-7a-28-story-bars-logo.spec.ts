import { readFile } from "node:fs/promises";
import { expect, test, type Locator } from "@playwright/test";
import { seedQuote, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 60_000 });

const catalogue = new URL("../../../funnel-cms-plan/lanes/FINAL/catalogue/index.html#part-story", import.meta.url);
const palettes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};
const wordmark = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="28" viewBox="0 0 100 28">' +
  '<rect width="100" height="28" rx="4" fill="#285D97"/><text x="7" y="20" font-size="17" fill="white">Journey</text></svg>';

function fraction(bar: Locator) {
  return bar.evaluate(el => el.firstElementChild!.getBoundingClientRect().width / el.getBoundingClientRect().width);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Story bars and photo logo in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
      const photo = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
        multipart: { file: { name: "story-photo.png", mimeType: "image/png", buffer } },
      }), "upload a slide photo");
      const picture = photo.item.storage_key;
      quote = await seedQuote(request, [{ name: "Welcome" }, { name: "Your journey", parts: [
        { type: "Story", question_id: "journey", props: { story_bars: true, logo_photo_slides: "shown", slides: [
          { text: "A fresh start", time: 2 }, { text: "Morning walk", picture, time: 8 },
          { text: "Halfway there", time: 8 }, { text: "The finish", picture, time: 8 },
        ] } },
      ] }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#AB6938", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the Story theme");
      const logo = await json<{ url: string }>(await request.post(`${LG_API}/assets/brand-logo`, {
        multipart: { file: { name: "journey.svg", mimeType: "image/svg+xml", buffer: Buffer.from(wordmark) } },
      }), "upload the funnel logo");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
        frame_config_json: { version: 1, template: "centered", header: {
          enabled: true, logo_source: "manual", logo_media_id: new URL(logo.url, shellUrl(quote.host, quote.slug)).href,
        } },
      } }), "use the logo in the funnel frame");
      await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
        data: { frame_overrides_json: { theme_id: item.id } },
      }), "apply the theme");
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("fills four bars with the deck and shows the frame logo under them on photos", async ({ page, context }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
          const host = page.locator('[data-lg-dyn="Story"]');
          const row = host.locator("[data-lg-story-bars]");
          const bars = row.locator("[data-lg-story-bar]");
          const dots = host.locator("[data-lg-slide-dot]");
          const active = host.locator("[data-lg-slide-active]");
          const caption = active.locator("[data-lg-story-text]");
          await expect(bars).toHaveCount(4);
          await expect(dots).toHaveCount(4);
          await expect(caption).toHaveText("A fresh start");
          await expect(active.locator("[data-lg-story-logo]")).toHaveCount(0);
          await expect(caption).toHaveText("Morning walk");
          await expect(bars.nth(1)).toHaveAttribute("data-lg-story-bar", "current");
          await expect(bars.first()).toHaveCSS("height", "3px");
          await expect(bars.nth(1).locator("span")).toHaveCSS("background-color",
            scheme === "light" ? "rgb(25, 40, 54)" : "rgb(241, 246, 252)");
          expect(await fraction(bars.first())).toBe(1);
          expect(await fraction(bars.nth(2))).toBe(0);
          const original = page.locator(".lg-frame-header img.lg-logo-img");
          const copy = active.locator("img.lg-logo-img");
          await expect(copy).toBeVisible();
          await expect(copy).toHaveAttribute("src", (await original.getAttribute("src"))!);
          await expect.poll(() => copy.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          const rowBox = (await row.boundingBox())!;
          expect((await copy.boundingBox())!.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
          await expect.poll(() => fraction(bars.nth(1)), { timeout: 6000 }).toBeGreaterThan(0.4);
          expect(await fraction(bars.nth(1))).toBeLessThan(0.85);
          const visitor = await page.screenshot();

          await page.emulateMedia({ reducedMotion: "reduce" });
          await dots.nth(2).click();
          await expect(caption).toHaveText("Halfway there");
          await expect(active.locator("[data-lg-story-logo]")).toHaveCount(0);
          expect(await fraction(bars.nth(2))).toBe(1);
          expect(await fraction(bars.nth(3))).toBe(0);
          await dots.last().click();
          await expect(caption).toHaveText("The finish");
          await expect(active.locator("[data-lg-story-logo]")).toBeVisible();

          const reference = await context.newPage();
          await reference.route(/^https?:/, route => route.abort());
          await reference.setViewportSize({ width: 1280, height: 900 });
          await reference.goto(catalogue.href);
          await expect(reference.locator("#crumb")).toContainText("Story slides");
          await reference.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          const drawing = await reference.locator("#mid .fp").screenshot();
          await reference.close();
          const comparison = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Story slides</title>` +
            `<body style="display:flex;align-items:flex-start;font:16px system-ui"><figure><figcaption>Catalogue</figcaption>` +
            `<img alt="Story catalogue drawing" src="data:image/png;base64,${drawing.toString("base64")}"></figure>` +
            `<figure><figcaption>Public funnel · ${scheme} · ${width}px</figcaption><img alt="Served Story" ` +
            `src="data:image/png;base64,${visitor.toString("base64")}"></figure></body></html>`;
          await info.attach(`story-${scheme}-${width}.html`, { body: comparison, contentType: "text/html" });
        });
      });
    }
  });
}
