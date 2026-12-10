import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const layouts = ["stack", "carousel", "grid"] as const;
const themes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};
const catalogue = new URL("../../../funnel-cms-plan/lanes/FINAL/catalogue/index.html#part-reviews", import.meta.url);

async function swipeLeft(page: Page, card: Locator) {
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  const y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  try {
    // The same native touch stream used in the Slides proof.
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.8, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.5, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.2, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

function figure(label: string, image: Buffer) {
  return `<figure><figcaption>${label}</figcaption><img alt="${label}" src="data:image/png;base64,${image.toString("base64")}"></figure>`;
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Reviews in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
      const { item: photo } = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
        multipart: { file: { name: "review-photo.png", mimeType: "image/png", buffer } },
      }), "upload the reviewer photo");
      const reviews = [
        { stars: 4.5, text: "The class and notes helped me get started.", name: "Sam", photo: photo.storage_key },
        { stars: 5, text: "I would come back.", name: "Jo" },
        { stars: 4, text: "A clear first step.", name: "Ari" },
      ];
      quote = await seedQuote(request, layouts.map(layout => ({
        name: `Reader reviews · ${layout}`, parts: [{ type: "Reviews", question_id: layout, props: {
          reviews, layout, ...(layout !== "carousel" && { fields: ["stars", "text", "name", "photo_letter"] }),
          name_place: layout === "stack" ? "under_text" : "above_photo",
        } }],
      })));
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...themes[scheme], accent: "#AB6938", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the Reviews theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: width === 390, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("shows three cards in each layout on the public route beside the catalogue drawing", async ({ page, context }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await context.route(/^https?:/, route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const captures: string[] = [];
          for (const [i, layout] of layouts.entries()) {
            const screen = page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
            const host = screen.locator(`[data-lg-dyn-id="${layout}"]`);
            const cards = host.locator("[data-lg-review-card]");
            await expect(host).toBeVisible();
            await expect(cards).toHaveCount(3);
            await expect(cards.first()).toHaveCSS("background-color", scheme === "light" ? "rgb(255, 255, 255)" : "rgb(37, 51, 64)");
            await expect.poll(() => cards.first().locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
            await expect(cards.nth(1).locator("[data-lg-rating-avatar]")).toHaveText("J");
            if (layout === "carousel") await expect(host.locator('[data-lg-slide-track="peek"] > [data-lg-slide]')).toHaveCount(3);
            const first = (await cards.first().boundingBox())!;
            const second = (await cards.nth(1).boundingBox())!;
            const third = (await cards.nth(2).boundingBox())!;
            const name = (await cards.first().locator("[data-lg-review-name]").boundingBox())!;
            const text = (await cards.first().locator("[data-lg-review-text]").boundingBox())!;
            if (layout === "stack") {
              expect(name.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
            } else {
              const avatar = (await cards.first().locator("[data-lg-rating-avatar]").boundingBox())!;
              expect(name.y + name.height).toBeLessThanOrEqual(text.y + 1);
              expect(name.x).toBeGreaterThanOrEqual(avatar.x + avatar.width - 1);
              expect(Math.abs(name.y + name.height / 2 - avatar.y - avatar.height / 2)).toBeLessThanOrEqual(1);
            }
            if (layout === "carousel") {
              const track = (await host.locator("[data-lg-slide-track]").boundingBox())!;
              expect(second.x).toBeGreaterThan(first.x);
              expect(second.x).toBeLessThan(track.x + track.width - 1);
              expect(second.x + second.width).toBeGreaterThan(track.x + track.width);
              await expect(host.locator("[data-lg-slide-dot]")).toHaveCount(3);
            } else if (layout === "grid" && width === 1280) {
              expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
              expect(second.x).toBeGreaterThanOrEqual(first.x + first.width - 1);
              expect(third.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
            } else {
              expect(second.y).toBeGreaterThanOrEqual(first.y + first.height - 1);
              expect(third.y).toBeGreaterThanOrEqual(second.y + second.height - 1);
            }
            captures.push(figure(layout, await screen.screenshot()));
            if (layout === "carousel") {
              if (width === 390) await swipeLeft(page, cards.first());
              else await host.getByRole("button", { name: "Slide 2", exact: true }).click();
              await expect(host.locator("[data-lg-slide-active] [data-lg-review-name]")).toHaveText("Jo");
              await expect(host.locator("[data-lg-slide-dot]").nth(1)).toHaveAttribute("aria-current", "true");
            }
            if (i + 1 < layouts.length) await screen.locator("[data-lg-continue]").click();
          }

          const reference = await context.newPage();
          await reference.setViewportSize({ width: 1280, height: 900 });
          await reference.goto(catalogue.href);
          await expect(reference.locator("#crumb")).toContainText("Reviews");
          await reference.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          await reference.locator(width === 390 ? "#dPhone" : "#dDesk").click();
          const drawing = figure("Reviews catalogue", await reference.locator("#mid .fp").screenshot());
          await reference.close();
          const html = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Reviews layouts</title>' +
            '<style>body{display:flex;align-items:flex-start;gap:1rem;font:16px system-ui}figure{margin:0;flex:1}img{max-width:100%}</style>' +
            `<body>${drawing}${captures.join("")}</body></html>`;
          await info.attach(`reviews-${scheme}-${width}.html`, { body: html, contentType: "text/html" });
        });
      });
    }
  });
}
