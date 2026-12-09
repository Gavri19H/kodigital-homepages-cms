import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedQuote, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const looks = [["big_text", "Big text"], ["full_screen_photo", "Full-screen photo"], ["card", "Card"]] as const;
const themes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};
const catalogue = new URL("../../../funnel-cms-plan/lanes/FINAL/catalogue/index.html#part-story", import.meta.url);
const photoCaption = "Welcome to\nLlanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch";
const plainCaption = "The coastal walk continues tomorrow.";
const logoSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="24" viewBox="0 0 80 24">' +
  '<rect width="80" height="24" fill="#285D97"/><text x="10" y="17" fill="white">Journey</text></svg>';
const rgb = (hex: string) => `rgb(${hex.match(/[\da-f]{2}/gi)!.map(pair => parseInt(pair, 16)).join(", ")})`;

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Story looks in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    let picture: string;
    const theme = themes[scheme];
    const border = scheme === "dark" ? "#8799A8" : "#97A8B8";

    test.beforeAll(async ({ request }) => {
      const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
      const photo = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
        multipart: { file: { name: "story-look.png", mimeType: "image/png", buffer } },
      }), "upload the slide photo");
      picture = photo.item.storage_key;
      const slides = [{ text: photoCaption, picture, time: 30 }, { text: plainCaption, time: 30 }];
      quote = await seedQuote(request, [{ name: "Welcome" }, ...looks.map(([look, name]) => ({
        name, parts: [{ type: "Story", question_id: look, props: { slides, look, story_bars: true, logo_photo_slides: "shown" } }],
      }))]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...theme, accent: "#AB6938", success: "#358753", error: "#B13F45" },
        extra_roles: { border }, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: scheme === "dark" ? "sharp" : "rounded" },
      } }), "create the Story theme");
      const logo = await json<{ url: string }>(await request.post(`${LG_API}/assets/brand-logo`, {
        multipart: { file: { name: "journey.svg", mimeType: "image/svg+xml", buffer: Buffer.from(logoSvg) } },
      }), "upload the frame logo");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
        frame_config_json: { version: 1, template: "centered", header: {
          enabled: true, logo_source: "manual", logo_media_id: new URL(logo.url, shellUrl(quote.host, quote.slug)).href,
        } },
      } }), "apply the frame logo");
      await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
        data: { frame_overrides_json: { theme_id: item.id } },
      }), "apply the Story theme");
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("draws each look with and without a photo beside the catalogue", async ({ page, context }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await context.route(/^https?:/, route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const screen = (i: number) => page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
          const figures: string[] = [];
          for (const [i, [look, label]] of looks.entries()) {
            await screen(i).locator("[data-lg-continue]").click();
            const host = screen(i + 1).locator('[data-lg-dyn="Story"]');
            const active = host.locator("[data-lg-slide-active]");
            const caption = active.locator("[data-lg-story-text]");
            const image = active.locator(":scope > img:not([data-lg-story-logo])");
            const bars = host.locator(":scope > [data-lg-story-bars]");
            await expect(bars.locator("[data-lg-story-bar]")).toHaveCount(2);
            for (const [index, expectedText] of [photoCaption, plainCaption].entries()) {
              await host.locator("[data-lg-slide-dot]").nth(index).click();
              await expect(caption).toHaveText(expectedText);
              await expect(bars.locator("[data-lg-story-bar]").nth(index)).toHaveAttribute("data-lg-story-bar", "current");
              const hasPhoto = index === 0;
              const logo = active.locator("[data-lg-story-logo]");
              if (hasPhoto) {
                await expect(image).toHaveAttribute("src", "/media/" + picture);
                await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
                await expect(logo).toBeVisible();
                const barBox = (await bars.boundingBox())!;
                expect((await logo.boundingBox())!.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1);
                await expect(logo).toHaveCSS("z-index", "1");
              } else {
                await expect(image).toHaveCount(0);
                await expect(logo).toHaveCount(0);
              }
              await expect(caption).toHaveCSS("overflow-wrap", "anywhere");
              const textFits = await caption.evaluate(el => {
                const bounds = el.parentElement!.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(el);
                return Array.from(range.getClientRects()).every(rect =>
                  rect.left >= Math.max(0, bounds.left) - 1 && rect.right <= Math.min(innerWidth, bounds.right) + 1 &&
                  rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1);
              });
              expect(textFits).toBe(true);
              if (look === "full_screen_photo" && hasPhoto) {
                await expect(image).toHaveCSS("object-fit", "cover");
                const slideBox = (await active.boundingBox())!;
                const imageBox = (await image.boundingBox())!;
                for (const side of ["x", "y", "width", "height"] as const) {
                  expect(Math.abs(slideBox[side] - imageBox[side])).toBeLessThanOrEqual(1);
                }
                await expect(caption).toHaveCSS("background-image", /linear-gradient/);
                await expect(caption).toHaveCSS("color", rgb(scheme === "dark" ? theme.text : theme.page_bg));
              } else {
                await expect(caption).toHaveCSS("color", rgb(theme.text));
                await expect(caption).toHaveCSS("background-image", "none");
                if (look === "card") {
                  await expect(active).toHaveCSS("background-color", rgb(theme.card));
                  await expect(active).toHaveCSS("border-top-color", rgb(border));
                  const radius = await active.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-radius-lg").trim());
                  await expect(active).toHaveCSS("border-top-left-radius", radius);
                  if (hasPhoto) {
                    const imageBox = (await image.boundingBox())!;
                    expect((await caption.boundingBox())!.y).toBeGreaterThanOrEqual(imageBox.y + imageBox.height - 1);
                  }
                } else {
                  await expect(active).toHaveCSS("align-content", "center");
                  await expect(caption).toHaveCSS("text-align", "center");
                  if (hasPhoto) await expect(image).toHaveCSS("object-fit", "contain");
                }
              }
              const shot = await host.screenshot();
              figures.push(`<figure><figcaption>${label} · ${hasPhoto ? "Photo" : "Text only"}</figcaption><img src="data:image/png;base64,${shot.toString("base64")}"></figure>`);
            }
          }
          const reference = await context.newPage();
          await reference.setViewportSize({ width: 1280, height: 900 });
          await reference.goto(catalogue.href);
          await expect(reference.locator("#crumb")).toContainText("Story slides");
          await reference.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          await reference.locator(width === 390 ? "#dPhone" : "#dDesk").click();
          const drawing = await reference.locator("#mid .fp").screenshot();
          await reference.close();
          const comparison = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Story looks · ${scheme} · ${width}px</title>` +
            '<style>body{display:flex;align-items:flex-start;gap:1rem;font:16px system-ui}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}figure{margin:0}img{max-width:100%;height:auto}</style>' +
            `<body><figure><figcaption>Story catalogue</figcaption><img src="data:image/png;base64,${drawing.toString("base64")}"></figure><main>${figures.join("")}</main></body></html>`;
          await info.attach(`story-looks-${scheme}-${width}.html`, { body: comparison, contentType: "text/html" });
        });
      });
    }
  });
}
