import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { realDrag } from "./utils/real-input";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const palettes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  async function upload(filename: string) {
    const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/" + filename, import.meta.url));
    const media = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
      multipart: { file: { name: filename, mimeType: "image/png", buffer } },
    }), "upload the Story photo");
    return media.item.storage_key;
  }
  const coast = await upload("Image19.png");
  const ridge = await upload("Image18.png");
  const slides = [
    { text: "Coast", picture: coast, time: 30 }, { text: "Ridge", picture: ridge, time: 30 }, { text: "Finish", time: 30 },
  ];
  const quote = await seedQuote(request, [
    { name: "Welcome" },
    { name: "Photo story and Picture", parts: [{ type: "Columns", question_id: "comparison",
      props: { ratio: "50/50", mobile: "keep" }, children: [
        { type: "Story", question_id: "journey", props: { slides, look: "card", story_bars: true,
          photo_motion: "slow_zoom", visitor_can: ["tap_skip", "swipe"] } },
        { type: "ImageBlock", question_id: "picture", props: { source: "media", logoMediaId: coast,
          alt: "Coast", dyn: { motion: { picture_motion: "slow_zoom" } } } },
      ] }] },
    { name: "Automatic story", parts: [{ type: "Story", question_id: "automatic",
      props: { slides, photo_motion: "still", visitor_can: [] } }] },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#AB6938", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the Story theme");
  await useTheme(request, quote, item.id);
  return quote;
}

async function swipe(page: Page, slide: Locator, direction: "left" | "right", touch: boolean) {
  await slide.scrollIntoViewIfNeeded();
  const box = (await slide.boundingBox())!;
  const left = { x: box.x + box.width * 0.2, y: box.y + box.height / 2 };
  const right = { x: box.x + box.width * 0.8, y: left.y };
  const [from, to] = direction === "left" ? [right, left] as const : [left, right] as const;
  if (!touch) return realDrag(page, from, to);
  // Same native Chromium touch stream used by the Slides proof in dyn-l3.spec.ts.
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: (from.x + to.x) / 2, y: from.y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

for (const width of [390, 1280]) {
  const touch = width === 390;
  const viewport = { width, height: touch ? 844 : 800 };
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Story photo motion and gestures at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport, hasTouch: touch, colorScheme: scheme, userAgent: touch ? IPHONE_UA : REAL_CHROME_UA,
        video: { mode: "on", size: viewport } });
      test("restarts the Picture zoom on each photo and moves one slide per enabled gesture", async ({ page, request }) => {
        const quote = await seed(request, scheme);
        const url = new URL(shellUrl(quote.host, quote.slug));
        await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
        expect((await page.goto(url.href))?.ok()).toBe(true);
        await ready(page);
        const screen = (i: number) => page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
        await screen(0).locator("[data-lg-continue]").click();
        const host = screen(1).locator('[data-lg-dyn="Story"]');
        const active = host.locator("[data-lg-slide-active]");
        const bars = host.locator("[data-lg-story-bar]");
        const photo = host.locator("[data-lg-story-slide]").first().locator("img");
        const picture = screen(1).getByRole("img", { name: "Coast" });
        const tap = (target: Locator) => touch ? target.tap() : target.click();
        expect(await screen(1).evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
          .toBe(palettes[scheme].page_bg);
        for (const image of [picture, photo]) {
          await expect(image).toBeVisible();
          await image.evaluate((img: HTMLImageElement) => img.decode());
          await expect(image).toHaveCSS("animation-name", "lg-dyn-picture-zoom");
          await expect(image).toHaveCSS("animation-duration", "12s");
          await expect(image).toHaveCSS("animation-timing-function", "linear");
          await expect(image).toHaveCSS("animation-fill-mode", "forwards");
          await expect.poll(() => image.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)).toBeGreaterThan(1.005);
        }
        const storyBox = (await host.boundingBox())!;
        const pictureBox = (await screen(1).locator('[data-component-type="ImageBlock"]').boundingBox())!;
        expect(pictureBox.x).toBeGreaterThanOrEqual(storyBox.x + storyBox.width - 1);
        const original = await photo.evaluateHandle(el => el.getAnimations()[0]!);
        await expect(active).toContainText("Coast");
        await expect(bars.nth(0)).toHaveAttribute("data-lg-story-bar", "current");
        await tap(active.locator("[data-lg-story-text]"));
        await expect(active).toContainText("Ridge");
        await expect(bars.nth(1)).toHaveAttribute("data-lg-story-bar", "current");
        await expect(active.locator("img")).toHaveCSS("animation-name", "lg-dyn-picture-zoom");
        await expect(photo).toHaveCSS("animation-name", "none");
        await swipe(page, active, "left", touch);
        await expect(active).toContainText("Finish");
        await expect(bars.nth(2)).toHaveAttribute("data-lg-story-bar", "current");
        await expect(active.locator("img")).toHaveCount(0);
        await swipe(page, active, "right", touch);
        await expect(active).toContainText("Ridge");
        await swipe(page, active, "right", touch);
        await expect(active).toContainText("Coast");
        await expect.poll(() => photo.evaluate((el, previous) => {
          const [current] = el.getAnimations();
          return !!current && current !== previous && previous.playState === "idle";
        }, original)).toBe(true);
        await original.dispose();

        await page.emulateMedia({ reducedMotion: "reduce" });
        for (const image of [picture, photo]) {
          await expect(image).toHaveCSS("animation-name", "none");
          await expect(image).toHaveCSS("transform", "none");
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await screen(1).locator("[data-lg-continue]").click();
        const automatic = screen(2).locator("[data-lg-slide-active]");
        await tap(automatic.locator("[data-lg-story-text]"));
        await swipe(page, automatic, "left", touch);
        await expect(automatic).toContainText("Coast");
        await expect(automatic.locator("img")).toHaveCSS("animation-name", "none");
      });
    });
  }
}
