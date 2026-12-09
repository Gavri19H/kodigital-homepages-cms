import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createSection, json, LG_API } from "./leadgen-rework-acceptance-helpers";

const preview = ".studio-preview-canvas";
const editor = "#lg-studio-canvas-frame";
const devices = ["mobile", "desktop"] as const;
const headline = "Which parts of your plan would you like to review before you choose the next step for your family?";
const subheadline = "Read through the choices at your own pace. You can change your answer before continuing.";
const caption = "Your plan includes a weekly check-in and a copy of the steps you chose. Keep this page for your records.";
const disclosure = "This personalised plan includes information from participating providers. Review the details with your provider before making a decision.";

async function expectChipsClear(page: Page) {
  const collisions = await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll([
      ".lg-editor-pubid", "[data-studio-validation-chip]", "[data-outline-issue-chip]", "[data-outline-issue]",
      ".studio-outline .studio-chip", ".studio-preview-in", "[data-preview-in]", ".studio-preview-controls button", "[data-preview-status]",
    ].join(",")));
    const neighbours = Array.from(document.querySelectorAll([
      ".studio-outline h3", ".studio-outline-name", "[data-outline-general]", ".studio-parts", "[data-studio-library]",
      "[data-studio-question-strip]", ".studio-topbar label", "#lg-section-name", ".studio-back",
      "[data-studio-mapping-badge]", "[data-studio-dirty-indicator]", "#lg-section-save", "#lg-section-archive",
    ].join(",")));
    function intersects(a: DOMRect, b: DOMRect) {
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    }
    const issues: string[] = [];
    for (const chip of chips) {
      const a = chip.getBoundingClientRect();
      if (!a.width || !a.height) continue;
      const name = chip.textContent!.trim() || chip.tagName;
      if (a.left < -1 || a.right > document.documentElement.clientWidth + 1) issues.push(name + " is outside the page");
      for (const neighbour of [...chips, ...neighbours]) {
        if (chip.contains(neighbour) || neighbour.contains(chip)) continue;
        if (intersects(a, neighbour.getBoundingClientRect())) issues.push(name + " intersects " + neighbour.textContent!.trim().slice(0, 60));
      }
    }
    // The label box contains the select. Measure its lettering separately.
    const picker = document.querySelector("[data-preview-in]")!;
    const wording = document.createTreeWalker(picker.closest("label")!, NodeFilter.SHOW_TEXT);
    for (let node = wording.nextNode(); node; node = wording.nextNode()) {
      if (picker.contains(node) || !node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if (Array.from(range.getClientRects()).some(rect => intersects(rect, picker.getBoundingClientRect()))) issues.push("Preview in intersects its picker");
    }
    return issues;
  });
  expect(collisions).toEqual([]);
}

// Use displayed pixels for both documents, including a device preview scaled
// to fit the editor. Checking only the child document misses a clipped pane.
function displayedBox(el: Element) {
  const box = el.getBoundingClientRect();
  const frame = el.ownerDocument.defaultView?.frameElement as HTMLIFrameElement | null;
  if (!frame) return { x: box.x, y: box.y, width: box.width, height: box.height };
  const outer = frame.getBoundingClientRect();
  const scaleX = outer.width / frame.offsetWidth;
  const scaleY = outer.height / frame.offsetHeight;
  return { x: outer.x + box.x * scaleX, y: outer.y + box.y * scaleY, width: box.width * scaleX, height: box.height * scaleY };
}

async function expectInside(child: Locator, container: Locator) {
  await expect(child).toBeVisible();
  await expect.poll(async () => {
    const [a, b] = await Promise.all([child.evaluate(displayedBox), container.evaluate(displayedBox)]);
    return Math.max(0, b.x - a.x, a.x + a.width - b.x - b.width, b.y - a.y, a.y + a.height - b.y - b.height);
  }, { message: `${child} fits in ${container}` }).toBeLessThanOrEqual(1);
}

async function expectReadable(block: Locator, pane: Locator, minimumLines = 1) {
  await expectInside(block, pane);
  const metrics = await block.evaluate(el => {
    const doc = el.ownerDocument;
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const lines: DOMRect[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = doc.createRange();
      range.selectNodeContents(node);
      lines.push(...Array.from(range.getClientRects()).filter(r => r.width && r.height));
    }
    const clipped: string[] = [];
    for (let parent: Element | null = el; parent; parent = parent.parentElement) {
      const bounds = parent.getBoundingClientRect();
      const style = getComputedStyle(parent);
      const cropX = parent === el || /hidden|clip|scroll|auto/.test(style.overflowX);
      const cropY = parent === el || /hidden|clip/.test(style.overflowY);
      if (lines.some(r => (cropX && (r.left < bounds.left - 1 || r.right > bounds.right + 1)) ||
          (cropY && (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1)))) clipped.push(parent.tagName + "." + parent.className);
    }
    return { lines: lines.length, clipped, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
  });
  expect(metrics.lines, block.toString()).toBeGreaterThanOrEqual(minimumLines);
  expect(metrics.clipped, block.toString()).toEqual([]);
  expect(metrics.scrollHeight, block.toString()).toBeLessThanOrEqual(metrics.clientHeight);
}

async function selectDevice(page: Page, selector: string, device: typeof devices[number]) {
  const editing = selector === editor;
  const button = page.locator(editing ? `[data-canvas-viewport="${device}"]` : `[data-preview-device="${device}"]`);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const frame = page.locator(selector);
  await expect(frame).toHaveAttribute(editing ? "data-canvas-frame-viewport" : "data-device", device);
  const phoneWidth = editing ? 375 : 390;
  const expectedWidth = device === "desktop" ? 1280 : phoneWidth;
  await expect.poll(() => frame.evaluate((el: HTMLIFrameElement) => ({
    width: el.contentWindow!.innerWidth,
    mobile: el.contentWindow!.matchMedia("(max-width: 480px)").matches,
  }))).toEqual({ width: expectedWidth, mobile: device === "mobile" });
  if (editing) {
    await expect.poll(() => frame.evaluate(el => el.getBoundingClientRect().width)).toBeCloseTo(expectedWidth);
    await expect(page.frameLocator(editor).locator(".lg-preview")).toHaveAttribute("data-viewport", device);
  }
}

async function expectCardFits(page: Page, selector: string) {
  const pane = page.locator(selector === editor ? "#lg-studio-canvas" : ".studio-preview-surface");
  const frame = page.locator(selector);
  const card = page.frameLocator(selector).locator(".lg-question-card");
  // The editable frame keeps its native, unscaled viewport so drag and text-edit
  // coordinates work. Only empty iframe gutters can extend past its pane.
  if (selector === preview) await expectInside(frame, pane);
  await expectInside(card, frame);
  await expectInside(card, pane);
  return pane;
}

async function expectFooter(page: Page) {
  const copy = page.locator('[data-studio-frame-skeleton="bottom"] > div');
  await expect(copy).toContainText("Advertising disclosure");
  await expect(copy).toContainText("Trusted partner network");
  await expectReadable(copy, page.locator("#lg-studio-canvas"), 2);
}

for (const width of [1280, 390]) {
  test(`new section chips and canvas text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/leadgen/sections/new?inspector=2", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".studio-outline .lg-editor-pubid")).toHaveText("New Section");
    await expect(page.locator(".lg-editor-pubid")).toHaveCSS("position", /^(static|relative)$/);
    await expect(page.locator("[data-studio-question-strip]").getByText("The question", { exact: true })).toBeVisible();
    for (const selector of [".lg-editor-pubid", "[data-outline-issue-chip]", "[data-studio-validation-chip]", ".studio-preview-in", "[data-preview-device=mobile]",
      "[data-preview-device=desktop]", ".studio-preview-play", ".studio-preview-edit"]) {
      await expect(page.locator(selector)).toBeVisible();
    }
    await expectCardFits(page, preview);
    await expectChipsClear(page);
    await test.info().attach(`new-section-outline-${width}`, {
      body: await page.locator(".studio-outline").screenshot(), contentType: "image/png",
    });
    await page.getByRole("tab", { name: "Parts", exact: true }).scrollIntoViewIfNeeded();
    await expectChipsClear(page);

    // New sections seed a bound h1 with empty text. Type into the real strip
    // before measuring line boxes, so a blank or missing headline cannot pass.
    await page.locator("#lg-section-headline").fill(headline);
    await page.locator("#lg-section-subheadline").fill(subheadline);
    for (const selector of [preview, editor]) {
      if (selector === editor) await page.getByRole("button", { name: "Edit on canvas", exact: true }).click();
      const doc = page.frameLocator(selector);
      for (const device of devices) {
        await selectDevice(page, selector, device);
        await expect(doc.locator(".lg-preview")).toHaveAttribute("data-viewport", device);
        await expect(doc.locator("h1")).toHaveText(headline);
        await expect(doc.locator(".lg-subheadline")).toHaveText(subheadline);
        const pane = await expectCardFits(page, selector);
        await expectReadable(doc.locator("h1"), pane, 2);
        await expectReadable(doc.locator(".lg-subheadline"), pane);
        await expectChipsClear(page);
        if (selector === editor) await expectFooter(page);
      }
    }
    await test.info().attach(`new-section-canvas-${width}`, {
      body: await page.locator("#lg-studio-canvas").screenshot(), contentType: "image/png",
    });
  });
}

test.describe("saved section with a picture wider than its card", () => {
  let sectionId: string;
  test.beforeAll(async ({ request }) => {
    const file = new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url);
    const upload = await request.post("/api/admin/media/upload", {
      multipart: { file: { name: `studio-canvas-${randomUUID()}.png`, mimeType: "image/png", buffer: await readFile(file) } },
    });
    const { item } = await json<{ item: { storage_key: string; width: number } }>(upload, "upload the wide picture");
    expect(item.width).toBeGreaterThan(1280);
    const section = await createSection(request, `C13 picture ${randomUUID()}`, [
      { type: "QuestionHeadline", question_id: "plan_headline", bind: "section_headline" },
      { type: "ImageBlock", question_id: "plan_image", props: { source: "media", logoMediaId: item.storage_key, alt: "Your plan" } },
      { type: "TextBlock", question_id: "plan_caption", props: { role: "body", text: caption } },
    ], { headline_text: "Your plan is ready" });
    sectionId = section.public_id;
    // A real saved usage row supplies a long Preview in choice on the phone.
    const quote = await json<{ funnels: { public_id: string; variants: { public_id: string }[] }[] }>(await request.post(`${LG_API}/quotes`, {
      data: { quote_name: `Your personalised plan and suggested follow-up appointments ${randomUUID()}`, activity: "quote_funnel", verticals: ["life"] },
    }), "create the saved quote");
    const funnel = quote.funnels[0]!;
    await json(await request.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, {
      data: { sections: [{ section_id: section.id }] },
    }), "use the picture section in the quote");
    await json(await request.put(`${LG_API}/funnels/${funnel.public_id}/frame`, {
      data: { frame_config_json: {
        version: 1, template: "centered", footer: { enabled: true, show_on: "all" },
        disclosure: { enabled: true, location: "footer", text: disclosure },
      } },
    }), "save the disclosure in the funnel footer");
  });

  for (const width of [1280, 390]) {
    test(`saved picture and caption fit in both canvases at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/admin/leadgen/sections/${sectionId}/edit?inspector=2`, { waitUntil: "domcontentloaded" });
      await expect(page.locator("[data-preview-in] option:checked")).toContainText("suggested follow-up appointments");
      await expectChipsClear(page);
      await expect(page.frameLocator(preview).locator("#lg-funnel-root")).toBeVisible();
      for (const selector of [preview, editor]) {
        if (selector === editor) await page.getByRole("button", { name: "Edit on canvas", exact: true }).click();
        const doc = page.frameLocator(selector);
        for (const device of devices) {
          await selectDevice(page, selector, device);
          if (selector === editor) {
            // Selecting the image used to pan the canvas and cut off the footer.
            await page.locator('[data-outline-qid="plan_image"] .studio-outline-name').click();
          }
          const pane = await expectCardFits(page, selector);
          const image = doc.getByRole("img", { name: "Your plan", exact: true });
          await image.scrollIntoViewIfNeeded();
          await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
          await expectInside(image, doc.locator(".lg-image-block"));
          await expectInside(image, doc.locator(".lg-question-card"));
          await expectInside(image, pane);
          await expectReadable(doc.getByText(caption, { exact: true }), pane);
          if (selector === editor) await expectFooter(page);
          else {
            const footer = doc.locator('[data-frame-region="footer"] [data-frame-region="disclosure"]');
            await expect(footer).toHaveText(disclosure);
            await expectInside(footer, page.locator(preview));
            await expectReadable(footer, pane);
          }
        }
      }
      await test.info().attach(`selected-picture-canvas-${width}`, {
        body: await page.locator("#lg-studio-canvas").screenshot(), contentType: "image/png",
      });
    });
  }
});
