import { randomUUID } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { seedL2Quote, type L2Quote } from "./dyn-l2-seed";
import type { StudioNode } from "./leadgen-e-seed";
import { json, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { retryingRequest } from "./listicles-p6-seed";

interface Picture {
  id: string;
  width: number;
  height: number;
  fileBytes?: number;
}

const pictures: Picture[] = [
  { id: "wide", width: 4000, height: 300 },
  { id: "tiny", width: 40, height: 40 },
  { id: "tall", width: 400, height: 3000 },
  { id: "large_file", width: 3296, height: 3000, fileBytes: 9_900_000 },
];
const boxWidth = 240;

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function picturePng({ width, height, fileBytes }: Picture): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // Eight-bit grayscale, one filter byte per row.
  const pixels = Buffer.alloc((width + 1) * height);
  const image = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(pixels, { level: fileBytes ? 0 : 6 })),
  ]);
  const end = pngChunk("IEND", Buffer.alloc(0));
  if (fileBytes === undefined) return Buffer.concat([image, end]);

  // The large bitmap carries 9.89 MB of uncompressed scanlines. A legal PNG
  // comment fills the remaining bytes so the uploaded file is exactly 9.9 MB.
  const comment = Buffer.alloc(fileBytes - image.length - end.length - 12, " ");
  comment.write("Comment\0");
  return Buffer.concat([image, pngChunk("tEXt", comment), end]);
}

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

let quote: L2Quote;
test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  const api = retryingRequest(request);
  const components: StudioNode[] = [];
  for (const picture of pictures) {
    const buffer = picturePng(picture);
    const name = `image-fit-${picture.id}-${randomUUID()}.png`;
    const response = await api.post("/api/admin/media/upload", {
      multipart: { file: { name, mimeType: "image/png", buffer } },
    });
    const { item } = await json<{ item: { storage_key: string; width: number; height: number; size_bytes: number } }>(
      response, `upload ${picture.id}`,
    );
    expect(item).toMatchObject({ width: picture.width, height: picture.height, size_bytes: picture.fileBytes ?? buffer.length });
    components.push({
      type: "ImageBlock", question_id: picture.id, layout: { width: { custom_px: boxWidth } },
      props: {
        source: "media", logoMediaId: item.storage_key, alt: picture.id,
        // Moving picture loads the full original and makes this a dynamic funnel.
        ...(picture.fileBytes && { dyn: { media: { kind: "moving" } } }),
      },
    });
  }
  quote = await seedL2Quote(request, components);
});

for (const width of [390, 1280]) {
  test(`published pictures fit their boxes without horizontal scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(shellUrl(quote.host, quote.slug));
    await ready(page);
    await expect(page.locator("head #lg-l3-image-fit")).toBeAttached();
    const section = page.locator(`[data-lg-section-id="${quote.first.public_id}"]`);
    await expect(section.locator('[data-question-id="large_file"] img')).toHaveAttribute("data-lg-media", "moving");

    for (const { id } of pictures) {
      const photo = section.locator(`.lg-image-block[data-question-id="${id}"] img.lg-image-block-img`);
      await photo.scrollIntoViewIfNeeded();
      const bounds = await photo.evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        return {
          image: img.getBoundingClientRect().width,
          block: img.closest(".lg-image-block")!.getBoundingClientRect().width,
          box: img.closest(".lg-el")!.getBoundingClientRect().width,
        };
      });
      expect(bounds.image, id).toBeGreaterThan(0);
      expect(bounds.image, id).toBeLessThanOrEqual(bounds.block);
      expect(bounds.block, id).toBeLessThanOrEqual(bounds.box);
      expect(bounds.box, id).toBeLessThanOrEqual(boxWidth);
    }

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    }));
    expect(innerWidth).toBe(width);
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
}
