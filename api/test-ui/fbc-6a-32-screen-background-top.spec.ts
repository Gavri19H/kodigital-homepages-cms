import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { putFlow } from "./dyn-l12-seed";
import { seedQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { uploadPng } from "./listicles-p6-seed";

test.use({
  baseURL: ORIGIN, viewport: { width: 390, height: 844 }, userAgent: IPHONE_UA,
  serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const reference = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A2/cmp-wf/03-b-settled-00.png", import.meta.url);
const palettes = {
  light: { brand_primary: "#A61717", page_bg: "#F7F7FA", card: "#FFFFFF", text: "#222332", accent: "#DBE8DD" },
  dark: { brand_primary: "#F16B70", page_bg: "#1C1F30", card: "#36394A", text: "#FFFFFF", accent: "#38475B" },
};

function rgb(hex: string) {
  return "rgb(" + hex.slice(1).match(/../g)!.map(channel => parseInt(channel, 16)).join(", ") + ")";
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Screen background and progress in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    test("pins and releases progress while scrolling and restores the frame on Back", async ({ request, page }, info) => {
      test.setTimeout(90_000);
      const quote = await seedQuote(request, ["Your walking plan", "Build your distance", "Your walking journal", "Next week"].map((name, index) => ({
        name, parts: Array.from({ length: 24 }, (_, day) => ({
          type: "TextBlock", question_id: `walk_${index}_${day}`,
          props: { role: "body", text: `Day ${day + 1}. Walk at a comfortable pace and record how you feel when you finish.` },
        })),
      })));
      const palette = palettes[scheme];
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the walking theme");
      const sticky = scheme === "dark";
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
        frame_config_json: { version: 1, template: "centered", background: { style: "brand_gradient" },
          progress: { style: "bar", position: "top", sticky }, back: { style: "text", position: "beside_progress" } },
      } }), "save the funnel background and Stays on top setting");
      await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
        data: { frame_overrides_json: { theme_id: item.id } },
      }), "apply the walking theme");
      const media = await uploadPng(request, `${quote.slug}.png`);
      await putFlow(request, quote.quoteId, { v: 1, screens: [
        { section: quote.screens[1]!.public_id, background: "role", background_role: "accent", keep_on_top: "progress" },
        { section: quote.screens[2]!.public_id, background: "image", background_media: media.storage_key, keep_on_top: "none" },
      ] });

      const url = new URL(shellUrl(quote.host, quote.slug));
      await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
      expect((await page.goto(url.href))?.ok()).toBe(true);
      await ready(page);
      const frame = page.locator("#lg-funnel-root");
      const background = frame.locator('[data-frame-region="background"]');
      const progress = frame.locator('[data-frame-region="progress"]');
      const back = progress.locator("[data-lg-back]");
      const screen = (i: number) => frame.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
      const next = (i: number) => screen(i).locator("[data-lg-continue]").click();
      await expect(page.locator('script[src^="/lg/runtime/dyn/l3-stick."]')).toHaveCount(1);
      await expect(background).toHaveCSS("background-image", /linear-gradient/);
      const themeImage = await background.evaluate(el => getComputedStyle(el).backgroundImage);

      async function checkScroll(index: number, pinned: boolean) {
        await expect(screen(index)).toBeVisible();
        await page.evaluate(() => window.scrollTo({ top: 450, behavior: "instant" }));
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(400);
        if (pinned) {
          await expect(progress).toHaveCSS("position", "sticky");
          await expect.poll(() => progress.evaluate(el => {
            const box = el.getBoundingClientRect();
            return Math.abs(box.top) <= 1 && el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
          })).toBe(true);
        } else {
          await expect.poll(() => progress.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThan(0);
        }
      }

      await checkScroll(0, sticky);
      await next(0);
      await checkScroll(1, true);
      await expect(background).toHaveCSS("background-color", rgb(palette.accent));
      await expect(background).toHaveCSS("background-image", "none");
      await expect(progress).toHaveCSS("background-color", rgb(palette.page_bg));
      const shot = await page.screenshot();
      const walkFit = await readFile(reference);
      await info.attach(`Pinned progress at 390px, ${scheme}`, { contentType: "text/html", body:
        '<meta charset="utf-8"><main style="display:flex;gap:12px"><figure style="margin:0"><figcaption>Walk-fit reference</figcaption>' +
        `<img width="390" src="data:image/png;base64,${walkFit.toString("base64")}"></figure>` +
        `<figure style="margin:0"><figcaption>CMS, ${scheme}, scrolled 450px</figcaption><img width="390" src="data:image/png;base64,${shot.toString("base64")}"></figure></main>`,
      });
      await next(1);
      await checkScroll(2, false);
      await expect(background).toHaveCSS("background-image", `url("${new URL("/media/" + media.storage_key, url).href}")`);
      await expect(background).toHaveCSS("background-size", "cover");
      await next(2);
      await checkScroll(3, sticky);
      await expect(background).toHaveCSS("background-image", themeImage);
      await back.click();
      await checkScroll(2, false);
      await back.click();
      await checkScroll(1, true);
      await expect(background).toHaveCSS("background-color", rgb(palette.accent));
      await back.click();
      await checkScroll(0, sticky);
      await expect(background).toHaveCSS("background-image", themeImage);
    });
  });
}
