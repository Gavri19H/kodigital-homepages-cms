import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import {
  agreement, agreementText, choiceQuestion, numberQuestion, passwordPair, popupText,
  seedL2Quote, termsCopy, type L2Quote,
} from "./dyn-l2-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { createRoutingRule, ready, REAL_CHROME_UA, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";
import { canvasRender, openInspectorTab, saveStudioAwaitOk } from "./leadgen-rework-acceptance-helpers-b";
import { uploadPng } from "./listicles-p6-seed";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  userAgent: REAL_CHROME_UA,
});
test.describe.configure({ timeout: 120_000 });
const secretTest = test.extend({ trace: "off", screenshot: "off", video: "off" });

function screen(page: Page, section: Created) {
  return page.locator(`[data-lg-section-id="${section.public_id}"]`);
}

async function visit(page: Page, quote: L2Quote) {
  // The visitor page is browser-cacheable (max-age=300). Each visit follows
  // a save, so a unique query keeps the browser from replaying an earlier copy.
  await page.goto(shellUrl(quote.host, quote.slug, `?_cb=${randomUUID()}`));
  await ready(page);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quotePublicId);
  await expect(screen(page, quote.first)).toBeVisible();
}

async function edit(page: Page, quote: L2Quote, section = quote.first) {
  await page.goto(`/admin/leadgen/sections/${section.public_id}/edit?quote_id=${quote.quotePublicId}`, {
    waitUntil: "domcontentloaded",
  });
}

async function pickPreviewQuote(page: Page, quote: L2Quote) {
  await page.locator('[data-studio-drawer-tab="preview"]').click();
  await page.locator("select[data-frame-pick-quote]").selectOption(quote.quotePublicId);
}

async function inspector(page: Page, key: string, option: string) {
  await canvasRender(page).locator(`[data-question-id="q_${key}"]`).click();
  // A tap over an individual choice can select that choice inside the group.
  await page.locator('[data-scope-pill="component"]:visible').first().click();
  const block = page.locator(`[data-dyn-group="${option}"]`);
  await openInspectorTab(page, (await block.getAttribute("data-dyn-tab"))!);
  await expect(block).toBeVisible();
  return block;
}

function control(block: Locator, name: string, value?: string) {
  return block.locator(`[data-l2="${name}"]${value === undefined ? "" : `[data-value="${value}"]`}`);
}

function choice(section: Locator, value: string) {
  return section.locator(`button[data-lg-choice="${value}"]`);
}

function storedAnswer(page: Page, key: string) {
  return page.evaluate(key => window.__LG_DYN__.vars(`answer:${key}`), key);
}

async function storedYesNo(page: Page, key: string) {
  const value = await storedAnswer(page, key);
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}

async function requirePopup(page: Page, quote: L2Quote) {
  await visit(page, quote);
  if (!await page.evaluate(name => typeof window.__LG_DYN__?.actions[name] === "function", ACTION_OPEN_POPUP)) {
    test.skip(true, "pop-up leg proven at integration (L7)");
  }
}

async function expectOpenedPopup(page: Page, quote: L2Quote, trigger: Locator) {
  const contents = screen(page, quote.popup!).getByText(popupText, { exact: true });
  await expect(contents).toBeHidden();
  await trigger.click();
  await expect(contents).toBeVisible();
  await expect(screen(page, quote.first)).toBeVisible();
  await expect(screen(page, quote.last)).toBeHidden();
}

const mediaGroups = ["buttons", "cards"] as const;
const mediaAnswers = [
  { value: "Walking", kind: "emoji" },
  { value: "Hiking", kind: "picture" },
] as const;
const pictureAlt = "Hiking trail";
const emoji = "🥾";

async function measureMedia(page: Page, quote: L2Quote, place: "right" | "left", size: "l" | "s", pictureKey: string) {
  const heights: number[] = [];
  const pictureInsets: number[] = [];
  const bleedFlags: Array<string | null> = [];
  for (const key of mediaGroups) {
    const group = screen(page, quote.first).locator(`[data-question-id="q_${key}"]`);
    await expect(group).toHaveAttribute("data-l2-place", place);
    await expect(group).toHaveAttribute("data-l2-size", size);
    bleedFlags.push(await group.getAttribute("data-l2-bleed"));
    for (const { value, kind } of mediaAnswers) {
      const button = choice(group, value);
      const media = button.locator(`span.lg-l2-media[data-l2-media="${kind}"]`);
      await expect(media).toBeVisible();
      await media.scrollIntoViewIfNeeded();
      if (kind === "emoji") {
        await expect(media).toHaveText(emoji);
      } else {
        const img = media.locator("img");
        await expect(img).toHaveAttribute("alt", pictureAlt);
        expect(await img.getAttribute("src")).toContain(pictureKey);
        await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      }
      // Buttons can have a bare text node, while cards wrap their title.
      // A Range measures the printed label in either representation.
      const boxes = await media.evaluate((el, { label, place }) => {
        const button = el.closest("button")!;
        const tree = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = tree.nextNode(); node; node = tree.nextNode()) {
          if (node.textContent?.trim() !== label || el.contains(node)) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const text = range.getBoundingClientRect();
          const media = el.getBoundingClientRect();
          const card = button.getBoundingClientRect();
          const picture = el.querySelector("img")?.getBoundingClientRect();
          const inset = picture && Math.min(picture.top - card.top, card.bottom - picture.bottom,
            place === "left" ? picture.left - card.left : card.right - picture.right);
          return { leftGap: text.left - media.right, rightGap: media.left - text.right, height: media.height, inset };
        }
        throw new Error(`Missing answer label ${label}`);
      }, { label: value, place });
      expect(place === "right" ? boxes.rightGap : boxes.leftGap, `${key}: ${kind} on the ${place}`).toBeGreaterThanOrEqual(0);
      heights.push(boxes.height);
      if (boxes.inset !== undefined) pictureInsets.push(boxes.inset);
    }
  }
  return { heights, pictureInsets, bleedFlags };
}

// Timestamp the DOM transition in the visitor document. Playwright's click
// actionability wait and assertion polling do not count toward the delay.
async function expectTimedMove(page: Page, from: Created, to: Created, delay: number, message?: string) {
  // A Continue tap that led here is replayed after one painted frame. Its
  // click must not reach the one-shot listener below before the timed tap.
  await expect(screen(page, from)).toBeVisible();
  const button = choice(screen(page, from), "Birch");
  const fonts = message === undefined ? undefined : await button.evaluate(el => ({
    root: getComputedStyle(el.closest("#lg-funnel-root, [data-funnel-design]")!).fontFamily, body: getComputedStyle(document.body).fontFamily }));
  const timing = await button.evaluateHandle((el, nextId) => {
    const current = el.closest<HTMLElement>("[data-lg-section-id]")!;
    const next = document.querySelector<HTMLElement>(`[data-lg-section-id="${nextId}"]`)!;
    const visible = (node: Element) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
    const result = { elapsed: -1, leftAt: -1, sawToast: false };
    window.addEventListener("click", event => {
      if (!el.contains(event.target as Node)) return;
      const start = event.timeStamp;
      const observer = new MutationObserver(() => {
        const elapsed = performance.now() - start;
        result.sawToast ||= Array.from(document.querySelectorAll("[data-l2-toast]")).some(visible);
        if (result.leftAt < 0 && !visible(current)) result.leftAt = elapsed;
        if (visible(next)) {
          result.elapsed = elapsed;
          observer.disconnect();
        }
      });
      observer.observe(document.body, { attributes: true, childList: true, subtree: true, characterData: true });
    }, { capture: true, once: true });
    return result;
  }, to.public_id);
  await button.click();
  if (message !== undefined) {
    const toast = page.locator("[data-l2-toast]:visible");
    await expect(toast).toHaveAttribute("role", "status");
    await expect(toast).toContainText(message);
    await expect(toast).toHaveCSS("font-family", fonts!.root);
    expect(fonts!.root).not.toBe(fonts!.body);
    await expect(screen(page, from)).toBeVisible();
  }
  await expect(screen(page, to)).toBeVisible();
  const { elapsed, leftAt, sawToast } = await timing.jsonValue();
  await timing.dispose();
  expect(elapsed).toBeGreaterThanOrEqual(delay);
  expect(elapsed).toBeLessThan(delay + 1500);
  expect(leftAt < 0 ? elapsed : leftAt).toBeGreaterThanOrEqual(delay);
  await expect(screen(page, from)).toBeHidden();
  expect(sawToast).toBe(message !== undefined);
}

const mismatch = "Enter the same password in both fields.";

async function authorPasswords(page: Page, quote: L2Quote) {
  await edit(page, quote);
  for (const key of ["password", "confirmation"]) {
    const block = await inspector(page, key, "hidden_typing");
    await control(block, "hidden-on").check();
    await control(block, "hidden-reveal").check();
    await control(block, "hidden-min").fill("8");
    if (key === "confirmation") {
      await control(block, "hidden-match").selectOption("password");
      await control(block, "hidden-mismatch-text").fill(mismatch);
    }
  }
  await saveStudioAwaitOk(page, quote.first.public_id);
}

// Outside WebKit the shell paints the Continue spinner for one frame and then
// replays the tap. Let that replay reach the engine before the next edit.
async function tapContinue(button: Locator) {
  await button.click({ force: true });
  await expect(button).not.toHaveAttribute("data-loading", "true");
}

function passwordInput(section: Locator, key: string) {
  return section.locator(`input[data-question-id="q_${key}"]`);
}

async function authorTermsLinks(page: Page, quote: L2Quote, kind: "url" | "popup", destination: string) {
  await edit(page, quote);
  if (kind === "popup") {
    await pickPreviewQuote(page, quote);
    const tick = await inspector(page, "agreement", "tick_box");
    await control(tick, "tick-on").check();
  }
  for (const key of ["agreement", "terms_copy"]) {
    const block = await inspector(page, key, "linked_words");
    await control(block, "link-add").click();
    const row = control(block, "link-row");
    await control(row, "link-words").fill("Terms");
    await control(row, "link-kind").selectOption(kind);
    if (kind === "url") await control(row, "link-url").fill(destination);
    else await control(row, "link-popup").selectOption(destination);
  }
  await saveStudioAwaitOk(page, quote.first.public_id);
}

function linkedParts(section: Locator) {
  return [
    section.locator("label:has(input[data-l2-tick])"),
    section.locator('[data-question-id="q_terms_copy"]'),
  ];
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  test.describe(() => {
    test.use({ viewport });
    const size = `(${viewport.width})`;

    test(`OP-04 answer media place, size and bleed ${size}`, async ({ page, request }) => {
      const values = mediaAnswers.map(answer => answer.value);
      const quote = await seedL2Quote(request, [
        choiceQuestion("buttons", "Choose one", values),
        choiceQuestion("cards", "Choose several", values, "MultiChoiceCardGroup"),
      ]);
      const picture = await uploadPng(request, `${quote.slug}.png`);
      await edit(page, quote);
      for (const key of mediaGroups) {
        const block = await inspector(page, key, "answer_media");
        await block.locator('input[data-l2="media-place"][value="right"]').check();
        await control(block, "media-size").selectOption("l");
        await control(block, "media-bleed").check();
        const walking = control(block, "media-row", "Walking");
        await control(walking, "media-kind").selectOption("emoji");
        await control(walking, "media-emoji").fill(emoji);
        const hiking = control(block, "media-row", "Hiking");
        await control(hiking, "media-kind").selectOption("picture");
        await control(hiking, "media-pick").click();
        await page.locator(`#lg-media-picker [data-media-pick="${picture.storage_key}"]`).click();
        await control(hiking, "media-alt").fill(pictureAlt);
      }
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const large = await measureMedia(page, quote, "right", "l", picture.storage_key);

      await edit(page, quote);
      for (const key of mediaGroups) {
        const block = await inspector(page, key, "answer_media");
        await expect(control(block, "media-bleed")).toBeChecked();
        await block.locator('input[data-l2="media-place"][value="left"]').check();
        await control(block, "media-size").selectOption("s");
        await control(block, "media-bleed").uncheck();
      }
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const small = await measureMedia(page, quote, "left", "s", picture.storage_key);
      small.heights.forEach((height, i) => expect(large.heights[i]).toBeGreaterThan(height));

      // Change only bleed, measuring the same picture on the same side at the same size.
      await edit(page, quote);
      for (const key of mediaGroups) {
        const block = await inspector(page, key, "answer_media");
        await control(block, "media-bleed").check();
      }
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const bleeding = await measureMedia(page, quote, "left", "s", picture.storage_key);
      expect(bleeding.pictureInsets).toHaveLength(mediaGroups.length);
      expect(bleeding.bleedFlags).toEqual(large.bleedFlags);
      for (const [i, inset] of bleeding.pictureInsets.entries()) {
        expect(bleeding.bleedFlags[i]).not.toBeNull();
        expect(bleeding.bleedFlags[i]).not.toBe(small.bleedFlags[i]);
        expect(inset).toBeLessThan(small.pictureInsets[i]!);
      }
    });

    test(`OP-05 only this clears the others ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, [choiceQuestion("topics", "Topics", ["A", "B", "None"], "MultiChoiceCardGroup")]);
      await edit(page, quote);
      const block = await inspector(page, "topics", "only_this");
      await control(block, "only-this", "None").check();
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const group = screen(page, quote.first).locator('[data-question-id="q_topics"]');
      async function expectSelection(values: string[]) {
        for (const selector of ['[aria-checked="true"]', ".lg-selected"]) {
          const selected = group.locator(`button[role="checkbox"]${selector}`);
          await expect.poll(() => selected.evaluateAll(
            buttons => buttons.map(button => button.getAttribute("data-lg-choice")))).toEqual(values);
        }
      }
      await choice(group, "A").click();
      await choice(group, "B").click();
      await expectSelection(["A", "B"]);
      await choice(group, "None").click();
      await expectSelection(["None"]);
      await choice(group, "A").click();
      await expectSelection(["A"]);
    });

    test(`OP-06 after an answer moves on, waits, shows a message ${size}`, async ({ page, request }) => {
      const trees = (key: string, label: string) => choiceQuestion(key, label, ["Cedar", "Birch"]);
      const quote = await seedL2Quote(request, [{
        type: "FreeTextQuestion", question_id: "q_companion", question_key: "companion",
        internal_field: "field_companion", answer_type: "string", props: { label: "Walking companion" },
      }], { following: [
        [trees("tree", "Tree preference")],
        [trees("delay", "Delay choice")], [trees("stay", "Stay choice")], [trees("instant", "Immediate choice")],
      ] });
      const [messageScreen, delay, stay, instant] = quote.following as [Created, Created, Created, Created];
      await edit(page, quote, messageScreen);
      await pickPreviewQuote(page, quote);
      const block = await inspector(page, "tree", "after_answer");
      await control(block, "after-then").selectOption("message_move");
      await control(block, "after-delay").selectOption("1700");
      const message = control(block, "after-message", "Birch");
      await message.fill("Go walking with .");
      await message.press("End");
      await message.press("ArrowLeft");
      const id = await message.getAttribute("id");
      await block.locator(`button[data-dyn-var-target="${id}"]`).click();
      const picker = page.getByRole("dialog", { name: "Insert a variable" });
      await picker.getByRole("button", { name: /^Walking companion(?: · |$)/ }).click();
      await expect(message).toHaveValue(/Go walking with \{\{v:[^}]+\}\}\./);
      await saveStudioAwaitOk(page, messageScreen.public_id);

      await edit(page, quote, delay);
      const delayed = await inspector(page, "delay", "after_answer");
      await control(delayed, "after-then").selectOption("move_after");
      await control(delayed, "after-delay").selectOption("700");
      await saveStudioAwaitOk(page, delay.public_id);
      await edit(page, quote, stay);
      const stationary = await inspector(page, "stay", "after_answer");
      await control(stationary, "after-then").selectOption("message_stay");
      await control(stationary, "after-message", "Birch").fill("Take your time.");
      await saveStudioAwaitOk(page, stay.public_id);
      await edit(page, quote, instant);
      const immediate = await inspector(page, "instant", "after_answer");
      await control(immediate, "after-then").selectOption("at_once");
      await saveStudioAwaitOk(page, instant.public_id);
      const saved = await fetchSectionDetail(request, instant.public_id);
      expect(saved.continue_mode).toBe("auto_advance");
      expect(saved.content_json.components.find(node => node.question_key === "instant")).not.toHaveProperty("props.dyn.after_answer");

      await visit(page, quote);
      const companion = "Rowan";
      const first = screen(page, quote.first);
      await first.locator('input[data-question-id="q_companion"]').fill(companion);
      await first.locator("[data-lg-continue]").click();
      await expectTimedMove(page, messageScreen, delay, 1700, `Go walking with ${companion}.`);
      await expect(page.locator("[data-l2-toast]:visible")).toHaveCount(0);
      await expectTimedMove(page, delay, stay, 700);
      await choice(screen(page, stay), "Birch").click();
      await expect(page.locator('[data-l2-toast][role="status"]:visible')).toContainText("Take your time.");
      // Let both configured move-on timers expire before the manual Continue.
      await page.waitForTimeout(1700 + 1500);
      await expect(screen(page, stay)).toBeVisible();
      await expect(screen(page, instant)).toBeHidden();
      await screen(page, stay).locator("[data-lg-continue]").click();
      await choice(screen(page, instant), "Cedar").click();
      await expect(screen(page, quote.last)).toBeVisible();
    });

    test(`OP-06 (I) pop-up leg ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, [choiceQuestion("details", "Details", ["Show terms", "Later"])], { popup: true });
      await requirePopup(page, quote);
      await edit(page, quote);
      await pickPreviewQuote(page, quote);
      const block = await inspector(page, "details", "after_answer");
      await control(block, "after-then").selectOption("popup");
      await control(block, "after-popup").selectOption(quote.popup!.public_id);
      await control(block, "after-popup-for", "Show terms").check();
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const first = screen(page, quote.first);
      await choice(first, "Later").click();
      await expect(screen(page, quote.popup!).getByText(popupText)).toBeHidden();
      await expectOpenedPopup(page, quote, choice(first, "Show terms"));
    });

    test(`OP-07 units switch and stored unit ${size}`, async ({ page, request }) => {
      const step = 0.5;
      const quote = await seedL2Quote(request, [numberQuestion("weight", step)], {
        following: [[numberQuestion("height")], [numberQuestion("length", 0.5)]],
      });
      const [height, length] = quote.following as [Created, Created];
      await edit(page, quote);
      const weightUnits = await inspector(page, "weight", "units");
      await weightUnits.locator('input[data-l2="units-pair"][value="kg_lbs"]').check();
      await weightUnits.locator('input[data-l2="units-start"][value="b"]').check();
      await saveStudioAwaitOk(page, quote.first.public_id);
      await edit(page, quote, height);
      const heightUnits = await inspector(page, "height", "units");
      await heightUnits.locator('input[data-l2="units-pair"][value="cm_ftin"]').check();
      await heightUnits.locator('input[data-l2="units-start"][value="country"]').check();
      await heightUnits.locator('input[data-l2="units-country"][value="US"]').check();
      await saveStudioAwaitOk(page, height.public_id);
      await edit(page, quote, length);
      const custom = await inspector(page, "length", "units");
      await custom.locator('input[data-l2="units-pair"][value="custom"]').check();
      await control(custom, "units-a").fill("yards");
      await control(custom, "units-b").fill("feet");
      await control(custom, "units-factor").fill("3");
      await custom.locator('input[data-l2="units-start"][value="country"]').check();
      await custom.locator('input[data-l2="units-country"][value="GB"]').check();
      await custom.locator('input[data-l2="units-country"][value="US"]').uncheck();
      await saveStudioAwaitOk(page, length.public_id);

      await page.setExtraHTTPHeaders({ "CF-IPCountry": "US" });
      await page.route("**/lg/dyn/l1/visitor", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ country: "US", region: "" }) }));
      await visit(page, quote);
      const weightScreen = screen(page, quote.first);
      const poundsButton = weightScreen.locator('[data-l2-units] button[data-l2-unit="b"]');
      await expect(poundsButton).toHaveText(/lbs/i);
      await expect(poundsButton).toHaveAttribute("aria-pressed", "true");
      const pounds = 160;
      const kilograms = Math.round((pounds / 2.205) / step) * step;
      const weight = weightScreen.locator("input[data-l2-proxy]:visible");
      await weight.fill(String(pounds));
      await weight.blur();
      await expect.poll(async () => Number(await storedAnswer(page, "weight"))).toBe(kilograms);
      const kgButton = weightScreen.locator('[data-l2-units] button[data-l2-unit="a"]');
      await expect(kgButton).toHaveText(/kg/i);
      await kgButton.click();
      await expect(weight).toHaveValue(String(kilograms));
      await expect.poll(async () => Number(await storedAnswer(page, "weight"))).toBe(kilograms);

      await weightScreen.locator("[data-lg-continue]").click();
      const heightScreen = screen(page, height);
      await expect(heightScreen.locator('[data-l2-units] button[data-l2-unit="b"]')).toHaveAttribute("aria-pressed", "true");
      await heightScreen.locator('input[data-l2-proxy="ft"]:visible').fill("5");
      const inches = heightScreen.locator('input[data-l2-proxy="in"]:visible');
      await inches.fill("7");
      await inches.blur();
      const centimetres = Math.round(5 * 30.48 + 7 * 2.54);
      await expect.poll(async () => Number(await storedAnswer(page, "height"))).toBe(centimetres);
      await heightScreen.locator("[data-lg-continue]").click();

      const lengthScreen = screen(page, length);
      const yards = lengthScreen.locator('[data-l2-units] button[data-l2-unit="a"]');
      await expect(yards).toHaveText("yards");
      await expect(yards).toHaveAttribute("aria-pressed", "true");
      await lengthScreen.locator('[data-l2-units] button[data-l2-unit="b"]').click();
      const feet = lengthScreen.locator("input[data-l2-proxy]:visible");
      await feet.fill("15");
      await feet.blur();
      await expect.poll(async () => Number(await storedAnswer(page, "length"))).toBe(15 / 3);
    });

    test(`OP-08 hidden typing, show/hide, must match ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, passwordPair());
      await authorPasswords(page, quote);
      await visit(page, quote);
      const first = screen(page, quote.first);
      const password = passwordInput(first, "password");
      const confirmation = passwordInput(first, "confirmation");
      const reveals = first.locator("button[data-l2-reveal]");
      await expect(reveals).toHaveCount(2);
      for (const [i, input] of [password, confirmation].entries()) {
        await expect(input).toHaveAttribute("type", "password");
        await expect(input).not.toHaveAttribute("data-lg-input", /.*/);
        await reveals.nth(i).click();
        await expect(input).toHaveAttribute("type", "text");
        await reveals.nth(i).click();
        await expect(input).toHaveAttribute("type", "password");
      }
      const next = first.locator("[data-lg-continue]");
      await password.fill("abcdefg");
      await confirmation.fill("abcdefg");
      // aria-disabled communicates the block. A real pointer tap must still
      // reach its validation handler to explain what needs correcting.
      await tapContinue(next);
      const tooShort = first.locator('[data-lg-error-for="field_password"]');
      await expect(tooShort).toBeVisible();
      await expect(tooShort).toHaveText("Use at least 8 characters.");
      await expect(screen(page, quote.last)).toBeHidden();
      await password.fill("abcdefgh");
      await confirmation.fill("abcdefgi");
      await tapContinue(next);
      const different = first.locator('[data-lg-error-for="field_confirmation"]');
      await expect(different).toBeVisible();
      await expect(different).toHaveText(mismatch);
      await expect(screen(page, quote.last)).toBeHidden();
      await confirmation.fill("abcdefgh");
      await next.click();
      await expect(screen(page, quote.last)).toBeVisible();
    });

    test(`OP-09 tick box ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, [agreement()]);
      await edit(page, quote);
      const block = await inspector(page, "agreement", "tick_box");
      await page.locator('[data-default-control="yesno"]').selectOption("true");
      await control(block, "tick-on").check();
      await control(block, "tick-must").check();
      const mustTick = "Please accept the Terms to continue.";
      await control(block, "tick-must-text").fill(mustTick);
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const first = screen(page, quote.first);
      const tick = first.locator('input[type="checkbox"][data-l2-tick]');
      await expect(tick).toHaveAccessibleName(agreementText);
      await expect(tick).toBeChecked();
      const labelWidthFraction = await tick.evaluate(el =>
        el.closest("label")!.getBoundingClientRect().width / el.closest(".lg-answer-group")!.getBoundingClientRect().width);
      expect(labelWidthFraction).toBeGreaterThanOrEqual(0.9);
      await expect.poll(() => storedYesNo(page, "agreement")).toBe(true);
      await tick.uncheck();
      await expect.poll(() => storedYesNo(page, "agreement")).toBe(false);
      await first.locator("[data-lg-continue]").click({ force: true });
      const error = first.locator('[data-lg-error-for="field_agreement"]');
      await expect(error).toBeVisible();
      await expect(error).toHaveText(mustTick);
      expect(await error.evaluate(el => el.getBoundingClientRect().top))
        .toBeGreaterThanOrEqual(await tick.evaluate(el => el.closest("label")!.getBoundingClientRect().bottom));
      await expect(screen(page, quote.last)).toBeHidden();
      await tick.check();
      await expect.poll(() => storedYesNo(page, "agreement")).toBe(true);
      await first.locator("[data-lg-continue]").click();
      await expect(screen(page, quote.last)).toBeVisible();
    });

    test(`OP-15 number look big ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, [numberQuestion("large"), numberQuestion("standard")]);
      await edit(page, quote);
      const block = await inspector(page, "large", "number_look");
      await control(block, "number-look").selectOption("big");
      await saveStudioAwaitOk(page, quote.first.public_id);
      await visit(page, quote);
      const first = screen(page, quote.first);
      const big = first.locator('[data-l2-look="big"] input:visible, input[data-l2-look="big"]:visible');
      const standard = first.locator('input[data-question-id="q_standard"]');
      await expect(big).toBeVisible();
      await expect(standard).toBeVisible();
      const fontSize = (input: Locator) => input.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
      expect(await fontSize(big)).toBeGreaterThan(await fontSize(standard));
    });

    test(`OP-16 linked word opens a web address ${size}`, async ({ page, request, context }) => {
      const quote = await seedL2Quote(request, [agreement(true), termsCopy]);
      const url = "https://terms.example/conditions";
      await authorTermsLinks(page, quote, "url", url);
      // Only the destination is supplied by the test. Both links must emit
      // browser navigations to the exact URL authored through the inspector.
      await context.route(url, route => route.fulfill({ contentType: "text/plain", body: "Terms of use" }));
      await visit(page, quote);
      for (const part of linkedParts(screen(page, quote.first))) {
        const link = part.locator("a[data-l2-link]");
        await expect(link).toHaveText("Terms");
        await expect(link).toHaveAttribute("href", url);
        const [destination] = await Promise.all([context.waitForEvent("page"), link.click()]);
        await expect(destination).toHaveURL(url);
        await destination.close();
      }
    });

    test(`OP-16 (I) pop-up leg ${size}`, async ({ page, request }) => {
      const quote = await seedL2Quote(request, [agreement(), termsCopy], { popup: true });
      await requirePopup(page, quote);
      await authorTermsLinks(page, quote, "popup", quote.popup!.public_id);
      for (const part of linkedParts(screen(page, quote.first))) {
        await visit(page, quote);
        const button = part.locator("button[data-l2-link]");
        await expect(button).toHaveText("Terms");
        await expectOpenedPopup(page, quote, button);
      }
    });

    secretTest(`SEC-01 a typed password never leaves the page ${size}`, async ({ page, request }) => {
      const receipt = choiceQuestion("receipt", "Confirmation method", ["Email receipt", "Paper receipt"]);
      const quote = await seedL2Quote(request, [...passwordPair(), receipt]);
      // A rule on a public answer makes the shared page issue a real /lg/ck.
      // Selecting the other answer keeps this visitor on the seeded funnel.
      await createRoutingRule(request, quote.quotePublicId, {
        rule_name: "Paper receipt", priority: 1, target_funnel_id: quote.funnelPublicId,
        conditions: { groups: [{ field: receipt.internal_field!, op: "eq", value: "Paper receipt" }] },
      });
      await authorPasswords(page, quote);
      const requests: Array<{ url: string; body: string }> = [];
      page.on("request", req => requests.push({ url: req.url(), body: req.postDataBuffer()?.toString("utf8") ?? "" }));
      const logs: string[] = [];
      page.on("console", message => logs.push(message.text()));
      page.on("pageerror", error => logs.push(error.message));
      await visit(page, quote);

      // Chromium can omit Blob payloads from its request metadata. Observe
      // their contents while forwarding the original beacon and return value.
      const beaconBodies = await page.evaluateHandle(() => {
        const bodies: Array<Promise<string>> = [];
        if (typeof navigator.sendBeacon === "function") {
          const send = navigator.sendBeacon.bind(navigator);
          navigator.sendBeacon = (url, data) => {
            if (data instanceof Blob) bodies.push(data.text());
            return send(url, data);
          };
        }
        return bodies;
      });
      const secret = randomUUID();
      const first = screen(page, quote.first);
      for (const key of ["password", "confirmation"]) {
        const input = passwordInput(first, key);
        await expect(input).toHaveAttribute("type", "password");
        await expect(input).not.toHaveAttribute("data-lg-input", /.*/);
        await input.fill(secret);
      }
      await choice(first, "Email receipt").click();
      const reader = "l2.secret";
      if (await page.evaluate(name => typeof window.__LG_DYN__.actions[name] === "function", reader)) {
        await test.step("The in-memory consumer can read the password", async () => {
          const matches = await page.evaluate(({ reader, expected }) => {
            let matched = false;
            window.__LG_DYN__.actions[reader]!({
              ref: "answer:password", use: (value: unknown) => { matched = value === expected; },
            });
            return matched;
          }, { reader, expected: secret });
          expect(matches).toBe(true);
        });
      }
      const publicAnswersExcludeSecrets = await page.evaluate(() =>
        ["answer:password", "answer:confirmation"].every(ref => window.__LG_DYN__.vars(ref) === undefined));
      expect(publicAnswersExcludeSecrets).toBe(true);

      // Report only a boolean, even when a regression puts the canary in a
      // persisted answer, cookie, log entry or request payload.
      const checkStorage = async () => {
        const leaked = await page.evaluate(expected => {
          const values = [document.cookie];
          for (const store of [sessionStorage, localStorage]) {
            for (let i = 0; i < store.length; i++) values.push(store.getItem(store.key(i)!) ?? "");
          }
          return values.some(value => value.includes(expected));
        }, secret);
        expect(leaked, "password in browser storage or cookies").toBe(false);
      };
      await checkStorage();
      await first.locator("[data-lg-continue]").click();
      const last = screen(page, quote.last);
      await expect(last).toBeVisible();
      await checkStorage(); // Completion clears the engine's saved answers.
      await last.locator("[data-lg-continue]").click();
      // Both real submissions must carry the public answer.
      for (const path of ["/lg/ck", "/lg/auction"]) {
        await expect.poll(() => requests.some(r => new URL(r.url).pathname === path && r.body.includes("Email receipt"))).toBe(true);
      }
      await expect.poll(async () =>
        requests.some(r => new URL(r.url).pathname === "/lg/track" && r.body.includes('"quote_complete"')) ||
        await beaconBodies.evaluate(async bodies => (await Promise.all(bodies)).some(body => body.includes('"quote_complete"')))
      ).toBe(true);
      await checkStorage();
      expect(requests.some(r => r.url.includes(secret) || r.body.includes(secret)), "password in a request").toBe(false);
      expect(await beaconBodies.evaluate(async (bodies, expected) =>
        (await Promise.all(bodies)).some(body => body.includes(expected)), secret), "password in a beacon").toBe(false);
      expect(logs.some(line => line.includes(secret)), "password in browser logs").toBe(false);
      await beaconBodies.dispose();
    });
  });
}
