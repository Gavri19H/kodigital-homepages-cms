import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { choiceQuestion } from "./dyn-l2-seed";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { retryingRequest } from "./listicles-p6-seed";

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const assets = [
  { alt: "Gold circle on blue", width: 800, height: 450, color: "#35638c" },
  { alt: "Gold circle on green", width: 960, height: 360, color: "#37745b" },
  { alt: "Gold circle on purple", width: 360, height: 960, color: "#75578c" },
];
const ages = ["25–34", "55+"];
const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
] as const;

for (const { scheme, ...roles } of themes) {
  test.describe(`Answer pictures in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    let quote: SeededQuote;
    let media: string[];
    test.beforeAll(async ({ request, browser }) => {
      test.setTimeout(120_000);
      const api = retryingRequest(request);
      const canvasPage = await browser.newPage();
      media = [];
      try {
        for (const asset of assets) {
          const png = await canvasPage.evaluate(({ width, height, color }) => {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = "#ffd466";
            ctx.beginPath();
            ctx.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, 2 * Math.PI);
            ctx.fill();
            return canvas.toDataURL("image/png").split(",")[1]!;
          }, asset);
          const { item } = await json<{ item: { storage_key: string } }>(await api.post("/api/admin/media/upload", {
            multipart: { file: { name: `age-${randomUUID()}.png`, mimeType: "image/png", buffer: Buffer.from(png, "base64") } },
          }), "upload picture");
          media.push(item.storage_key);
        }
      } finally {
        await canvasPage.close();
      }
      const base = { source: "media", logoMediaId: media[0]!, alt: assets[0]!.alt };
      const per_answer = ages.map((value, i) => ({ answer: "answer:age", value, media: media[i + 1]!, alt: assets[i + 1]!.alt }));
      quote = await seedQuote(request, [
        { name: "Choose your age", parts: [
          { type: "ImageBlock", question_id: "original", props: base },
          choiceQuestion("age", "Age range", ages),
        ] },
        { name: "Your picture", parts: [
          ...["cover", "contain"].map(fit => ({
            type: "ImageBlock", question_id: fit, props: { ...base, image_fit: fit, dyn: { picture: {
              crop: { x: 0, y: 0, w: 1, h: 1 }, shadow: "soft", picture_changes: true, per_answer,
            } } },
          })),
          { type: "BackButton", question_id: "back", props: { label: "Back" } },
        ] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await api.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...roles, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create picture theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test(`both age answers change the picture without sideways scroll at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);
        const first = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
        const second = page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
        const reference = first.locator('[data-question-id="original"] img');
        const transforms = (await reference.getAttribute("src"))!.startsWith("/cdn-cgi/image/");
        const heights = new Map<string, number>();
        for (const [i, age] of ages.entries()) {
          await first.locator(`[data-lg-choice="${age}"]`).click();
          await first.locator("[data-lg-continue]").click();
          await expect(second).toBeVisible();
          const path = "/media/" + media[i + 1]!;
          const candidate = (w: number) => `/cdn-cgi/image/width=${w},fit=scale-down,format=auto,quality=75${path}`;
          for (const fit of ["cover", "contain"]) {
            const box = second.locator(`.lg-image-block[data-question-id="${fit}"]`);
            const img = box.locator("img.lg-image-block-img");
            await expect(img).toHaveAttribute("alt", assets[i + 1]!.alt);
            await expect(img).toHaveAttribute("src", transforms ? candidate(1280) : path);
            if (transforms) {
              await expect(img).toHaveAttribute("srcset", [640, 960, 1280].map(w => `${candidate(w)} ${w}w`).join(", "));
              await expect(img).toHaveAttribute("sizes", "100vw");
            } else {
              // Local Workers with IMAGE_TRANSFORMS=off serve a single /media/ source.
              expect(await img.getAttribute("srcset")).toBeNull();
              expect(await img.getAttribute("sizes")).toBeNull();
            }
            await img.scrollIntoViewIfNeeded();
            await img.evaluate((el: HTMLImageElement) => el.decode());
            await expect(img).toHaveCSS("object-fit", fit);
            expect(await box.evaluate(el => el.style.boxShadow.replace(/\s/g, ""))).toBe("var(--lg-shadow-sm,none)");
            await expect(img).toHaveCSS("box-shadow", "none");
            const height = (await box.boundingBox())!.height;
            expect(height).toBeGreaterThan(0);
            if (i === 0) heights.set(fit, height);
            else expect(Math.abs(height - heights.get(fit)!)).toBeLessThanOrEqual(1);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          if (i === 0) await page.locator("[data-lg-back]:visible").first().click();
        }
      });
    }
  });
}
