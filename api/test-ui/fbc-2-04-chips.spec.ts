import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createSection, json, LG_API } from "./leadgen-rework-acceptance-helpers";

const overlay = "[data-preview-overlay]";
const editor = "#lg-studio-canvas-frame";
const devices = ["mobile", "desktop"] as const;
const headline = "Which parts of your plan would you like to review before you choose the next step for your family?";
const subheadline = "Read through the choices at your own pace. You can change your answer before continuing.";
const caption = "Your plan includes a weekly check-in and a copy of the steps you chose. Keep this page for your records.";
const disclosure = "This personalised plan includes information from participating providers. Review the details with your provider before making a decision.";

async function expectChipsClear(page: Page) {
  const collisions = await page.evaluate(() => {
    // Menus and Preview cover the desk by design. Compare controls on the same surface.
    const layer = document.querySelector("[data-preview-overlay]:not([hidden]), .studio-topbar .builder-context[open] .builder-pop") ?? document;
    const visible = (el: Element) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const chips = Array.from(layer.querySelectorAll([
      "[data-studio-status]", "[data-outline-current-section] [data-outline-words]", "[data-studio-validation-chip]",
      "[data-outline-issue]", "[data-outline-badge]", "[data-outline-count]", ".studio-outline .studio-chip",
      "[data-preview-show]", "[data-canvas-switch]", "[data-preview-in]", "[data-preview-refresh]", "[data-preview-open]",
      "[data-preview-retry]", "[data-overlay-show]", "[data-overlay-replay]", "[data-overlay-close]", "[data-overlay-theme]",
      "[data-rail-tab]", ".studio-add-tabs button",
    ].join(","))).filter(visible);
    const neighbours = Array.from(layer.querySelectorAll([
      ".studio-outline h3", ".studio-outline-name", "[data-outline-general]", ".studio-parts", "[data-part-search]",
      ".studio-topbar label", "#lg-section-name", ".studio-back", "[data-studio-usage]", ".builder-context > summary",
      "[data-studio-mapping-badge]", "[data-studio-dirty-indicator]", "#lg-section-save", "#lg-section-archive",
      "[data-studio-selection-toolbar] button", "[data-overlay-name]", ".studio-pv-bar label", ".studio-pv-bar b",
      ".builder-pop label", "[data-preview-site]", "[data-preview-version]",
    ].join(","))).filter(visible);
    function intersects(a: DOMRect, b: DOMRect) {
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
    }
    const issues: string[] = [];
    for (const chip of chips) {
      const a = chip.getBoundingClientRect();
      if (!a.width || !a.height) continue;
      const name = chip.textContent!.trim() || chip.getAttribute("aria-label") || chip.tagName;
      if (a.left < -1 || a.right > document.documentElement.clientWidth + 1) issues.push(name + " is outside the page");
      for (const neighbour of [...chips, ...neighbours]) {
        if (chip.contains(neighbour) || neighbour.contains(chip)) continue;
        if (intersects(a, neighbour.getBoundingClientRect())) issues.push(name + " intersects " + neighbour.textContent!.trim().slice(0, 60));
      }
    }
    // The label box contains the select. Measure its lettering separately.
    for (const picker of chips.filter(el => el.matches("[data-preview-in], [data-overlay-theme]"))) {
      const wording = document.createTreeWalker(picker.closest("label")!, NodeFilter.SHOW_TEXT);
      for (let node = wording.nextNode(); node; node = wording.nextNode()) {
        if (picker.contains(node) || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (Array.from(range.getClientRects()).some(rect => intersects(rect, picker.getBoundingClientRect()))) issues.push("Preview in intersects its picker");
      }
    }
    return issues;
  });
  expect(collisions, JSON.stringify(collisions)).toEqual([]);
}

// Use displayed pixels for both documents, including a device preview scaled
// to fit the editor. Checking only the child document misses a clipped pane.
// The overlay sandbox does not expose frameElement to its document.
async function displayedBox(el: Locator, frame?: Locator) {
  const box = await el.evaluate(node => node.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number });
  if (!frame) return box;
  const outer = await frame.evaluate((node: HTMLElement) => {
    const r = node.getBoundingClientRect();
    return { x: r.x, y: r.y, scaleX: r.width / node.offsetWidth, scaleY: r.height / node.offsetHeight };
  });
  return { x: outer.x + box.x * outer.scaleX, y: outer.y + box.y * outer.scaleY,
    width: box.width * outer.scaleX, height: box.height * outer.scaleY };
}

async function expectInside(child: Locator, container: Locator, frame?: Locator) {
  await expect(child).toBeVisible();
  await expect.poll(async () => {
    const [a, b] = await Promise.all([displayedBox(child, frame), displayedBox(container)]);
    return Math.max(0, b.x - a.x, a.x + a.width - b.x - b.width, b.y - a.y, a.y + a.height - b.y - b.height);
  }, { message: `${child} fits in ${container}` }).toBeLessThanOrEqual(1);
}

async function expectReadable(block: Locator, pane: Locator, frame: Locator, minimumLines = 1) {
  await expectInside(block, pane, frame);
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

async function selectDevice(page: Page, editing: boolean, device: typeof devices[number]) {
  const size = device === "mobile" ? "phone" : "desktop";
  const button = page.locator(editing ? `[data-canvas-switch="${device}"]` : `[data-overlay-show="${size}"]`);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  const selector = editing ? editor : `[data-overlay-page="${size}"] iframe`;
  const frame = page.locator(selector);
  const doc = page.frameLocator(selector);
  const pane = page.locator(editing ? "#lg-studio-canvas" : `[data-overlay-page="${size}"]`);
  if (editing) {
    await expect(frame).toHaveAttribute("data-canvas-frame-viewport", device);
    await expect(page.locator(".studio-cell-canvas")).toHaveAttribute("data-device", device);
  } else {
    await expect(page.locator("[data-overlay-pages]")).toHaveAttribute("data-show", size);
  }
  await expect(frame).toBeVisible();
  const expectedWidth = device === "desktop" ? 1280 : 390;
  await expect.poll(() => doc.locator("html").evaluate(() => ({
    width: window.innerWidth, mobile: window.matchMedia("(max-width: 480px)").matches,
  }))).toEqual({ width: expectedWidth, mobile: device === "mobile" });
  // Check the layout pixels separately from the displayed width. The editable
  // frame's native-size requirement is recorded alongside the footer below.
  await expect.poll(() => frame.evaluate((el: HTMLElement) => el.offsetWidth)).toBe(expectedWidth);
  if (!editing) await expect.poll(async () => {
    const room = await pane.evaluate(el => el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight));
    return Math.abs((await displayedBox(frame)).width - Math.min(expectedWidth, room));
  }).toBeLessThanOrEqual(1);
  await doc.locator("body").evaluate(async () => { await document.fonts.ready; });
  return { frame, pane, doc, editing };
}

type Surface = Awaited<ReturnType<typeof selectDevice>>;
async function expectCardFits({ frame, pane, doc, editing }: Surface) {
  const card = doc.locator(".lg-question-card");
  if (!editing) await expectInside(frame, pane);
  await expectInside(card, frame, frame);
  await expectInside(card, pane, frame);
}

async function openPreview(page: Page) {
  await page.locator("[data-preview-show]").click();
  await expect(page.locator(overlay)).toBeVisible();
  for (const selector of ["[data-overlay-show=phone]", "[data-overlay-show=desktop]", "[data-overlay-replay]", "[data-overlay-close]"]) {
    await expect(page.locator(selector)).toBeVisible();
  }
  await expectChipsClear(page);
}

async function editCanvas(page: Page) {
  await page.locator("[data-overlay-close]").click();
  await expect(page.locator(overlay)).toBeHidden();
  await expect(page.locator(editor)).toBeVisible();
}

async function funnelPicker(page: Page, saved: boolean) {
  const menu = page.locator('.studio-topbar summary[title="More actions"]');
  await menu.click();
  await expect(page.getByRole("combobox", { name: "Preview in a funnel", exact: true })).toBeVisible();
  if (saved) await expect(page.locator("[data-preview-in] option:checked")).toContainText("suggested follow-up appointments");
  await expectChipsClear(page);
  await menu.click();
  await expect(page.locator("[data-preview-in]")).toBeHidden();
}

async function question(page: Page, key: "headline" | "subheadline", value: string) {
  await page.locator(`[data-outline-qid="q_bound_${key}"] [data-outline-row="part"]`).click();
  const part = page.locator(`[data-insp-entry="part-${key}"]:visible`);
  await part.locator('[data-insp-tab-btn="Content"]').click();
  const field = part.locator(`[data-insp-control="part-${key}/content/${key}"] textarea:visible`);
  await field.fill(value);
  await field.press("Tab");
  await expect(field).toHaveValue(value);
}

// PAGE: collect missing controls and copy so both device sizes still get measured.
async function checkEditorLayout(surface: Surface, device: typeof devices[number], missing: string[]) {
  const { doc, pane, frame } = surface;
  // PAGE: the old editing frame was displayed at native size, including its 375 px phone.
  const native = device === "mobile" ? 375 : 1280;
  const shown = (await displayedBox(frame)).width;
  if (Math.abs(shown - native) >= 0.005) missing.push(`${device} editable frame at ${native}px, saw ${shown}px`);
  const copy = doc.getByText(/Advertising disclosure.*Trusted partner network/s).filter({ visible: true });
  if (!await copy.count()) {
    missing.push(device + " editable canvas footer — Advertising disclosure and Trusted partner network");
    return;
  }
  await expect(copy).toContainText("Advertising disclosure");
  await expect(copy).toContainText("Trusted partner network");
  await expectReadable(copy, pane, frame, 2);
}

for (const width of [1280, 390]) {
  test(`new section chips and canvas text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/admin/leadgen/sections/new?inspector=2", { waitUntil: "domcontentloaded" });
    const identity = page.locator("[data-outline-current-section] [data-outline-words]");
    await expect(identity).toHaveText("New section");
    await expect(identity).toBeVisible();
    await expect(identity).toHaveCSS("position", /^(static|relative)$/);
    await expect(page.locator("[data-studio-status]")).toHaveText("New");
    const missing: string[] = [];
    // PAGE: the editor has one Checks button and individual Title and Subtitle settings.
    if (!await page.locator(".studio-outline").getByText(/^Checks?\b|^\d+ issues?\b/i).filter({ visible: true }).count()) {
      missing.push("issue count in Layers");
    }
    if (!await page.getByText("The question", { exact: true }).filter({ visible: true }).count()) missing.push("The question");
    for (const selector of ["[data-studio-status]", "[data-studio-validation-chip]", "[data-canvas-switch=mobile]",
      "[data-canvas-switch=desktop]", "[data-preview-show]", "[data-rail-tab=layers]"]) {
      await expect(page.locator(selector)).toBeVisible();
    }
    await expectChipsClear(page);
    await funnelPicker(page, false);
    await openPreview(page);
    await expectCardFits(await selectDevice(page, false, "mobile"));
    await editCanvas(page);
    await test.info().attach(`new-section-outline-${width}`, {
      body: await page.locator(".studio-outline").screenshot(), contentType: "image/png",
    });
    await page.locator('[data-rail-tab="add"]').click();
    await page.getByRole("tab", { name: "Parts", exact: true }).scrollIntoViewIfNeeded();
    await expectChipsClear(page);
    await page.locator('[data-rail-tab="layers"]').click();

    await question(page, "headline", headline);
    await question(page, "subheadline", subheadline);
    await openPreview(page);
    for (const editing of [false, true]) {
      if (editing) await editCanvas(page);
      for (const device of devices) {
        const surface = await selectDevice(page, editing, device);
        const { doc, pane, frame } = surface;
        await expect(doc.locator(".lg-preview")).toHaveAttribute("data-viewport", device);
        await expect(doc.locator("h1")).toHaveText(headline);
        await expect(doc.locator(".lg-subheadline")).toHaveText(subheadline);
        await expectCardFits(surface);
        await expectReadable(doc.locator("h1"), pane, frame, 2);
        await expectReadable(doc.locator(".lg-subheadline"), pane, frame);
        await expectChipsClear(page);
        if (editing) await checkEditorLayout(surface, device, missing);
      }
    }
    await test.info().attach(`new-section-canvas-${width}`, {
      body: await page.locator("#lg-studio-canvas").screenshot(), contentType: "image/png",
    });
    expect(missing, "PAGE " + JSON.stringify(missing)).toEqual([]);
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
      await funnelPicker(page, true);
      const missing: string[] = [];
      await expectChipsClear(page);
      await openPreview(page);
      for (const editing of [false, true]) {
        if (editing) await editCanvas(page);
        for (const device of devices) {
          const surface = await selectDevice(page, editing, device);
          const { doc, frame, pane } = surface;
          await expect(doc.locator("#lg-funnel-root")).toBeVisible();
          if (editing) {
            // Selecting the image used to pan the canvas and cut off the footer.
            await page.locator('[data-outline-qid="plan_image"] [data-outline-row="part"]').click();
            await expect(page.locator('[data-outline-qid="plan_image"]')).toHaveAttribute("data-outline-selected", /.*/);
          }
          await expectCardFits(surface);
          const image = doc.getByRole("img", { name: "Your plan", exact: true });
          await image.scrollIntoViewIfNeeded();
          await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
          await expectInside(image, doc.locator(".lg-image-block"));
          await expectInside(image, doc.locator(".lg-question-card"));
          await expectInside(image, pane, frame);
          await expectReadable(doc.getByText(caption, { exact: true }), pane, frame);
          const footer = doc.locator('[data-frame-region="footer"] [data-frame-region="disclosure"]');
          await expect(footer).toHaveText(disclosure);
          await expectInside(footer, frame, frame);
          await expectReadable(footer, pane, frame);
          if (editing) await checkEditorLayout(surface, device, missing);
        }
      }
      await test.info().attach(`selected-picture-canvas-${width}`, {
        body: await page.locator("#lg-studio-canvas").screenshot(), contentType: "image/png",
      });
      expect(missing, "PAGE " + JSON.stringify(missing)).toEqual([]);
    });
  }
});
