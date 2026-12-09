import { randomUUID } from "node:crypto";
import { expect, test, type Locator } from "@playwright/test";
import { seedL2Quote, type L2Quote } from "./dyn-l2-seed";
import type { StudioNode } from "./leadgen-e-seed";
import { json, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { retryingRequest } from "./listicles-p6-seed";

const pictures = [
  { id: "wide", width: 4000, height: 300 },
  { id: "tiny", width: 40, height: 40 },
  { id: "tall", width: 400, height: 3000 },
];
const focus = { x: 0.2, y: 0.3 };

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

let quote: L2Quote;
const components: StudioNode[] = [];
test.beforeAll(async ({ request, browser }) => {
  test.setTimeout(120_000);
  const api = retryingRequest(request);
  const canvasPage = await browser.newPage();
  try {
    for (const { id, width, height } of pictures) {
      const png = await canvasPage.evaluate(({ width, height, focus }) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#275a75";
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "#ffd466";
        ctx.fillRect(width * focus.x, height * focus.y, width / 20, height / 20);
        return canvas.toDataURL("image/png").split(",")[1]!;
      }, { width, height, focus });
      const name = `picture-crop-${id}-${randomUUID()}.png`;
      const { item } = await json<{ item: { storage_key: string; width: number; height: number } }>(
        await api.post("/api/admin/media/upload", {
          multipart: { file: { name, mimeType: "image/png", buffer: Buffer.from(png, "base64") } },
        }), `upload ${id}`,
      );
      expect(item).toMatchObject({ width, height });
      // A 16:9 box has different normalized sides on each original.
      const w = Math.min(1, (16 * height) / (9 * width));
      const h = Math.min(1, (9 * width) / (16 * height));
      const crop = { x: (1 - w) * focus.x, y: (1 - h) * focus.y, w, h, focus };
      components.push({ type: "ImageBlock", question_id: id,
        props: { source: "media", logoMediaId: item.storage_key, alt: id, dyn: { picture: { crop, edge_to_edge: true } } } });
    }
    quote = await seedL2Quote(request, components);
  } finally {
    await canvasPage.close();
  }
});

async function expectPictures(section: Locator) {
  for (const { id } of pictures) {
    const box = section.locator(`.lg-image-block[data-question-id="${id}"]`);
    const img = box.locator("img.lg-image-block-img");
    await img.scrollIntoViewIfNeeded();
    await img.evaluate((el: HTMLImageElement) => el.decode());
    await expect(img).toHaveCSS("object-fit", "cover");
    await expect(img).toHaveCSS("object-position", "20% 30%");
    await expect.poll(() => box.evaluate(el => {
      const box = el.getBoundingClientRect();
      const img = el.querySelector("img")!.getBoundingClientRect();
      const parent = el.parentElement!;
      const column = parent.getBoundingClientRect();
      const css = getComputedStyle(parent);
      const start = column.left + parseFloat(css.borderLeftWidth) + parseFloat(css.paddingLeft);
      const end = column.right - parseFloat(css.borderRightWidth) - parseFloat(css.paddingRight);
      return Math.max(Math.abs(box.height - box.width * 9 / 16), Math.abs(box.left - start),
        Math.abs(box.right - end), Math.abs(img.width - box.width), Math.abs(img.height - box.height));
    }), id).toBeLessThanOrEqual(1);
  }
}

for (const width of [390, 1280]) {
  test(`cropped pictures fill the section column without sideways scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(shellUrl(quote.host, quote.slug));
    await ready(page);
    await expectPictures(page.locator(`[data-lg-section-id="${quote.first.public_id}"]`));
    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(dimensions.viewport).toBe(width);
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
  });
}

test("Studio draws the same boxes from the media keys with scripts disabled", async ({ page, request }) => {
  const response = await request.post("/api/admin/leadgen/sections/preview", {
    data: { content_json: { components }, viewport: "mobile" },
  });
  const { preview } = await json<{ preview: { css: string; html: string } }>(response, "Picture preview");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src 'none'">
    <base href="${new URL(response.url()).origin}/"><style>${preview.css}</style>${preview.html}`);
  await expectPictures(page.locator(".lg-preview"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
