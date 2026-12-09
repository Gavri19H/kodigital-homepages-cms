import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedQuote } from "./dyn-l6-seed";
import { ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { uploadPng } from "./listicles-p6-seed";

test.use({
  viewport: { width: 1280, height: 800 }, userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const labels = ["25–35", "36–45", "46–55", "56+"];
const names = ["25-35.jpg", "36-45.jpg", "46-55.jpg", "56plus.jpg"];

async function chooseSet(page: Page, panel: Locator, trigger: string) {
  const files = await page.evaluate(labels => labels.map((label, i) => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext("2d")!;
    context.fillStyle = ["#2a6081", "#765078", "#417466", "#986233"][i]!;
    context.fillRect(0, 0, 320, 240);
    context.font = "bold 48px sans-serif";
    context.textAlign = "center";
    context.fillStyle = "white";
    context.fillText(label, 160, 136);
    return canvas.toDataURL("image/jpeg").split(",")[1]!;
  }), labels);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"), panel.getByRole("button", { name: trigger, exact: true }).click(),
  ]);
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(files.map((data, i) => ({ name: names[i]!, mimeType: "image/jpeg", buffer: Buffer.from(data, "base64") })));
  const use = panel.getByRole("button", { name: "Use these" });
  await expect(use).toBeEnabled();
  const table = panel.locator("[data-picture-matches] tbody");
  const selections = labels.map((_, i) => table.getByRole("combobox", { name: "Answer for " + names[i] }));
  const paths: string[] = [];
  for (const [i, select] of selections.entries()) {
    await expect(select.locator("option:checked")).toHaveText(labels[i]!);
    const src = await table.locator("tr").filter({ hasText: names[i]! }).locator("img").getAttribute("src");
    expect(src).toMatch(/^\/media\//);
    paths.push(src!);
  }
  expect(new Set(paths).size).toBe(4);
  await selections[0]!.selectOption({ label: labels[1]! });
  await expect(selections[1]!.locator("option:checked")).toHaveText(labels[0]!);
  return { use, byAnswer: [paths[1]!, paths[0]!, paths[2]!, paths[3]!] };
}

async function save(page: Page, section: string) {
  const reloaded = page.waitForEvent("load");
  const [reply] = await Promise.all([
    page.waitForResponse(res => res.request().method() === "PATCH" && new URL(res.url()).pathname === "/api/admin/leadgen/sections/" + section),
    page.locator("#lg-section-save").click(),
  ]);
  expect(reply.ok(), "Section save").toBe(true);
  // Studio reloads clean saves and keeps a saved section's non-blocking problems in view.
  if ((await reply.json()).problems?.length) await page.reload();
  await reloaded;
}

async function expectPicture(image: Locator, path: string) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.getAttribute("src")).toEqual(expect.stringContaining(path));
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test("reviews four uploads per dialog, saves the changed matches and shows them on the visitor page", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const { storage_key: original } = await uploadPng(request, "before-answer-pictures.png");
  const quote = await seedQuote(request, [
    { name: "Choose your age", parts: [{
      type: "ImageCardAnswerGrid", question_id: "ages", question_key: "age", internal_field: "age_bucket", answer_type: "enum",
      props: { label: "Age range", columns: 2 },
      choices: labels.map((label, i) => ({ label, value: "age_" + i, analytics_id: "age_" + i, imageMediaId: original, image_alt: label })),
    }] },
    { name: "Your picture", parts: [
      { type: "ImageBlock", question_id: "portrait", props: { source: "media", logoMediaId: original, alt: "Base picture",
        dyn: { picture: { picture_changes: true } } } },
      { type: "BackButton", question_id: "back", props: { label: "Back" } },
    ] },
  ]);
  const [first, second] = quote.screens;
  const edit = (id: string, part: string) => "/admin/leadgen/sections/" + id + "/edit?inspector=2&quote_id=" + quote.quoteId + "&q=" + part;
  await page.goto(edit(first!.public_id, "ages"));
  const canvas = page.frameLocator("#lg-studio-canvas-frame");
  const grid = canvas.locator('[data-question-id="ages"][data-component-type]');
  await grid.locator(".lg-card-img").first().click();
  const picker = page.locator("#lg-media-picker");
  await picker.getByRole("tab", { name: "Upload and library" }).click();
  const cards = await chooseSet(page, picker, "Upload");
  await info.attach("part-picture-answers", { body: await page.screenshot(), contentType: "image/png" });
  await cards.use.click();
  await save(page, first!.public_id);
  for (const [i, path] of cards.byAnswer.entries()) {
    await expectPicture(grid.locator('[data-lg-choice="age_' + i + '"] img.lg-card-img'), path);
  }

  await page.goto(edit(second!.public_id, "portrait"));
  await canvas.locator('[data-question-id="portrait"] img.lg-image-block-img').click();
  await picker.getByRole("tab", { name: "Upload and library" }).click();
  await picker.getByRole("combobox", { name: "Question", exact: true }).selectOption("answer:age");
  const portraits = await chooseSet(page, picker, "Choose pictures…");
  await info.attach("fn-ai-pictures", { body: await page.screenshot(), contentType: "image/png" });
  await portraits.use.click();
  await save(page, second!.public_id);

  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const age = page.locator('[data-lg-section-id="' + first!.public_id + '"]');
  const portrait = page.locator('[data-lg-section-id="' + second!.public_id + '"]');
  for (const [i, path] of cards.byAnswer.entries()) {
    const choice = age.locator('[data-lg-choice="age_' + i + '"]');
    await expectPicture(choice.locator(".lg-card-img"), path);
    await choice.click();
    await age.locator("[data-lg-continue]").click();
    const img = portrait.locator('[data-question-id="portrait"] img');
    await expectPicture(img, portraits.byAnswer[i]!);
    await expect(img).toHaveAttribute("alt", labels[i]!);
    if (i < labels.length - 1) await portrait.locator("[data-lg-back]").click();
  }
});
