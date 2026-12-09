import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { seedL2Quote } from "./dyn-l2-seed";
import { ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { uploadPng } from "./listicles-p6-seed";

test.use({
  viewport: { width: 390, height: 844 },
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

test("Fill the row shows four square photos with label bars at 390 px without sideways scroll", async ({ page, request }) => {
  test.setTimeout(120_000);
  const { storage_key } = await uploadPng(request, `photo-tiles-${randomUUID()}.png`);
  const answers = ["Coast", "Lake", "Forest", "Mountain"];
  const quote = await seedL2Quote(request, [{
    type: "ImageCardAnswerGrid", question_id: "q_place", question_key: "place", internal_field: "place", answer_type: "enum",
    props: {
      label: "Where would you go?", columns: 2,
      dyn: {
        choice_look: { phone_cols: 2 },
        answer_media: {
          tile_size: "fill_row", place: "right", size: "m", bleed: true,
          items: { Coast: { kind: "picture", media: storage_key, alt: "Waves on the shore" } },
        },
      },
    },
    choices: answers.map(label => ({
      label, value: label, analytics_id: label.toLowerCase(), imageMediaId: storage_key, image_alt: label,
    })),
  }]);
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quotePublicId);
  const grid = page.locator(`[data-lg-section-id="${quote.first.public_id}"] [data-question-id="q_place"]`);
  await expect(grid).toHaveAttribute("data-l2-tile", "fill_row");
  await expect(grid.locator("[data-lg-choice]")).toHaveCount(4);
  const columns = () => grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").map(parseFloat));
  await expect.poll(columns).toHaveLength(2);
  const [columnWidth] = await columns();

  for (const answer of answers) {
    const card = grid.locator(`[data-lg-choice="${answer}"]`);
    const photo = card.locator(answer === "Coast" ? '[data-l2-media="picture"] img' : "img.lg-card-img");
    const bar = card.locator(".lg-card-title");
    await expect(photo).toBeVisible();
    await expect(card.locator("img:visible")).toHaveCount(1);
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(photo).toHaveCSS("object-fit", "cover");
    await expect(bar).toHaveText(answer);
    await expect(bar).toBeVisible();
    const image = (await photo.boundingBox())!;
    const label = (await bar.boundingBox())!;
    const cardWidth = await card.evaluate(el => el.clientWidth);
    expect(Math.abs((await card.boundingBox())!.width - columnWidth!), answer).toBeLessThanOrEqual(1);
    expect(image.width, answer).toBeGreaterThanOrEqual(120);
    expect(Math.abs(image.width - cardWidth), answer).toBeLessThanOrEqual(1);
    expect(Math.abs(image.height - image.width), answer).toBeLessThanOrEqual(1);
    expect(Math.abs(label.y - (image.y + image.height)), answer).toBeLessThanOrEqual(1);
    expect(Math.abs(label.width - image.width), answer).toBeLessThanOrEqual(1);
  }
  const { width, scrollWidth } = await page.evaluate(() => ({
    width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(width).toBe(390);
  expect(scrollWidth).toBeLessThanOrEqual(width);
});
