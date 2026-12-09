import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedQuote, type SeededQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const captions = ["By Dec 14, cravings quiet down", "By Jan 11, walks feel easy", "No special gear required.", "Reach your walking goal"];
const palettes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};
const catalogue = new URL("../../../funnel-cms-plan/lanes/FINAL/catalogue/index.html#part-story", import.meta.url);

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Story text in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
      const media = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
        multipart: { file: { name: "walking.png", mimeType: "image/png", buffer } },
      }), "upload the walking photo");
      const slides = captions.map((text, i) => i === 2
        ? { text, picture: media.item.storage_key, time: 2.5 } : { text, time: 3 });
      quote = await seedQuote(request, [{ name: "Welcome" }, { name: "Your walking story", parts: [
        { type: "Story", question_id: "journey", props: {
          slides, text_comes: "fades_up_after", photo_motion: "slow_zoom", story_bars: true,
        } },
      ] }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#AB6938", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the Story theme");
      await json(await request.patch(`${LG_API}/themes/${item.id}`, {
        data: { dyn: { motion: { speed: "calm", enter: "fade_up" } } },
      }), "set the theme's slide entrance");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      const viewport = { width, height: width === 390 ? 844 : 800 };
      test.describe(`${width}px`, () => {
        test.use({ viewport, hasTouch: width === 390, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA,
          colorScheme: scheme, video: { mode: "on", size: viewport } });
        test("fades each caption up after its slide and replays it on return", async ({ page, context }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await context.route(/^https?:/, route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const host = page.locator('[data-lg-dyn-id="journey"]');
          await expect(host.locator("[data-lg-slide-track]")).toHaveCount(1);
          expect(await host.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
            .toBe(palettes[scheme].page_bg);

          // Observe painted frames on the public page. Navigation and both animation clocks stay native.
          const visits = await host.evaluateHandle(root => {
            const seen: { text: string; hidden: boolean; rose: boolean; overlap: boolean; shown: boolean; photoMoving: boolean }[] = [];
            let previous: Element | null = null;
            function sample() {
              const slide = root.closest("[hidden], [inert]") ? null : root.querySelector("[data-lg-slide-active]");
              const caption = slide?.querySelector("[data-lg-story-text]");
              if (slide && caption) {
                if (previous !== slide) seen.push({ text: caption.textContent!, hidden: false, rose: false, overlap: false,
                  shown: false, photoMoving: false });
                const visit = seen[seen.length - 1]!;
                const style = getComputedStyle(caption);
                const opacity = Number(style.opacity);
                const moving = slide.getAnimations().some(effect => effect.playState === "running");
                const photo = slide.querySelector("img");
                if (opacity === 0) {
                  visit.hidden = true;
                  if (photo?.naturalWidth && getComputedStyle(photo).animationName === "lg-dyn-picture-zoom" &&
                      getComputedStyle(photo).animationDelay === "0s" && Number(getComputedStyle(slide).opacity) > 0) {
                    visit.photoMoving = true;
                  }
                }
                if (opacity > 0 && moving) visit.overlap = true;
                if (opacity > 0 && opacity < 1 && new DOMMatrixReadOnly(style.transform).m42 > 0) visit.rose = true;
                if (opacity === 1 && style.transform === "none") visit.shown = true;
              }
              previous = slide;
              requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
            return seen;
          });
          await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
          const shown = () => visits.evaluate(rows => rows.filter(row => row.shown).map(row => row.text));
          await expect.poll(shown, { timeout: 20_000 }).toEqual(captions);
          const dots = host.locator("[data-lg-slide-dot]");
          await dots.nth(1).click();
          await expect.poll(shown).toEqual([...captions, captions[1]]);
          const readings = await visits.jsonValue();
          for (const visit of readings) expect(visit).toMatchObject({ hidden: true, rose: true, overlap: false, shown: true });
          expect(readings[2]!.photoMoving).toBe(true);

          await page.emulateMedia({ reducedMotion: "reduce" });
          await dots.first().click();
          const reduced = host.locator("[data-lg-slide-active] > [data-lg-story-text]");
          expect(await reduced.evaluate(el => ({
            text: el.textContent, opacity: getComputedStyle(el).opacity, animation: getComputedStyle(el).animationName,
          }))).toEqual({ text: captions[0], opacity: "1", animation: "none" });
          const video = page.video()!;
          await page.close();
          const recording = info.outputPath(`story-text-${scheme}-${width}.webm`);
          await video.saveAs(recording);

          const reference = await context.newPage();
          await reference.setViewportSize({ width: 1280, height: 900 });
          await reference.goto(catalogue.href);
          await expect(reference.locator("#crumb")).toContainText("Story slides");
          await reference.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          await reference.locator(width === 390 ? "#dPhone" : "#dDesk").click();
          const drawing = await reference.locator("#mid .fp").screenshot();
          await reference.close();
          const comparison = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Story text · ${scheme} · ${width}px</title>` +
            '<style>body{display:flex;align-items:flex-start;gap:1rem;font:16px system-ui}figure{margin:0;min-width:0}video,img{max-width:100%}</style>' +
            `<figure><figcaption>Story catalogue</figcaption><img alt="Story slides drawing" src="data:image/png;base64,${drawing.toString("base64")}"></figure>` +
            `<figure><figcaption>Public Story · ${width}px</figcaption><video controls src="data:video/webm;base64,${(await readFile(recording)).toString("base64")}"></video></figure></html>`;
          await info.attach(`story-text-${scheme}-${width}.html`, { body: comparison, contentType: "text/html" });
        });
      });
    }
  });
}
