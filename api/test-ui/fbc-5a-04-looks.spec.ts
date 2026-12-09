import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { choiceQuestion } from "./dyn-l2-seed";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import type { StudioNode } from "./leadgen-e-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { uploadPng } from "./listicles-p6-seed";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
test.use({ baseURL: ORIGIN, launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 120_000 });

const examples = [
  ["choice_circles", "ButtonAnswerGroup", "list_circles"],
  ["choice_picture", "ButtonAnswerGroup", "picture_right"],
  ["choice_pills", "ButtonAnswerGroup", "pills"],
  ["icon_circles", "IconCardAnswerGrid", "list_circles"],
  ["icon_picture", "IconCardAnswerGrid", "picture_right"],
  ["icon_pills", "IconCardAnswerGrid", "pills"],
  ["card_circles", "ImageCardAnswerGrid", "list_circles"],
  ["card_picture", "ImageCardAnswerGrid", "picture_right"],
  ["card_pills", "ImageCardAnswerGrid", "pills"],
  ["multi_ticks", "MultiChoiceCardGroup", "list_ticks"],
  ["multi_circles", "MultiChoiceCardGroup", "list_circles"],
  ["multi_picture", "MultiChoiceCardGroup", "picture_right"],
  ["multi_pills", "MultiChoiceCardGroup", "pills"],
  ["yesno_pair", "TwoButtonYesNo", "side_by_side"],
  ["yesno_stack", "TwoButtonYesNo", "stacked"],
  ["yesno_cards", "TwoButtonYesNo", "big_cards"],
  ["yesno_pills", "TwoButtonYesNo", "pills"],
] as const;
const palettes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};

function part([key, type, look]: typeof examples[number], photo: string): StudioNode {
  const choice_look = { look };
  const corners = look === "pills" ? { design_overrides: { corners: "pill" } } : {};
  if (type === "TwoButtonYesNo") return {
    ...corners, type, question_id: `q_${key}`, question_key: key, internal_field: key, answer_type: "boolean",
    props: { label: "Do you ride regularly?", dyn: { choice_look } },
  };
  const multi = type === "MultiChoiceCardGroup";
  const node = choiceQuestion(key, multi ? "How do you get around?" : "How do you usually travel?",
    ["bike", "walk"], multi ? type : "ButtonAnswerGroup");
  const addedMedia = (look === "picture_right" && (multi || type === "ButtonAnswerGroup")) ||
    (multi && (look === "list_ticks" || look === "list_circles"));
  return {
    ...node, ...corners, type,
    props: { ...node.props, dyn: {
      choice_look,
      ...(addedMedia && { answer_media: {
        place: multi ? "top" : "left", size: "m", items: {
          bike: { kind: "icon", icon: "bike" }, walk: { kind: "picture", media: photo, alt: "Footpath" },
        },
      } }),
    } },
    choices: node.choices!.map((choice, i) => ({
      ...choice, label: i === 0 ? "By bicycle" : "On foot",
      ...(type === "IconCardAnswerGrid" && { icon: i === 0 ? "bike" : "route" }),
      // An absolute local media URL serves the original in dev without a CDN resize.
      ...(type === "ImageCardAnswerGrid" && { imageMediaId: `${ORIGIN}/media/${photo}`, image_alt: "Trail" }),
    })),
  };
}

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const { storage_key } = await uploadPng(request, `travel-${randomUUID()}.png`);
  const quote = await seedQuote(request, examples.map(example => ({
    name: "Travel preferences", parts: [part(example, storage_key)],
  })));
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`,
    roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the answer theme");
  await useTheme(request, quote, item.id);
  return quote;
}

function marker(button: Locator) {
  return button.evaluate(el => {
    const style = getComputedStyle(el, "::before");
    return { content: style.content, fill: style.backgroundColor, radius: style.borderTopLeftRadius,
      width: parseFloat(style.width), height: parseFloat(style.height) };
  });
}

async function expectPictureRight(button: Locator, label: string) {
  const media = button.locator(".lg-l2-media, .lg-card-img, .lg-card-icon");
  await expect(media).toBeVisible();
  const image = button.locator("img");
  if (await image.count()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  const box = await media.evaluate((el, label) => {
    const row = el.closest("button")!;
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.textContent?.trim() !== label) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const ink = range.getBoundingClientRect();
      const picture = el.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      return { gap: picture.left - ink.right, leftInset: ink.left - bounds.left,
        rightInset: bounds.right - picture.right, height: bounds.height };
    }
    throw new Error(`Missing answer text ${label}`);
  }, label);
  expect(box.gap).toBeGreaterThan(0);
  expect(box.leftInset).toBeGreaterThanOrEqual(0);
  expect(box.leftInset).toBeLessThan(32);
  expect(box.rightInset).toBeGreaterThanOrEqual(0);
  expect(box.rightInset).toBeLessThan(32);
  expect(box.height).toBeLessThan(80);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Answer looks in the ${scheme} theme`, () => {
    let quote: Awaited<ReturnType<typeof seed>>;
    test.beforeAll(async ({ request }) => { quote = await seed(request, scheme); });
    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("draws each saved look and keeps the answers keyboard-selectable", async ({ page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => [url.origin, ORIGIN].includes(new URL(route.request().url()).origin)
            ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(palettes[scheme].brand_primary, "i"));
          await expect(page.locator("style#lg-dyn-l2-choice")).toBeAttached();

          for (const [index, [key, type, look]] of examples.entries()) {
            const screen = page.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"]`);
            const group = screen.locator(`[data-question-id="q_${key}"]`);
            await expect(group).toBeVisible();
            const existing = look === "pills" || look === "side_by_side";
            if (existing) await expect(group).not.toHaveAttribute("data-l2-look", /.*/);
            else await expect(group).toHaveAttribute("data-l2-look", look);
            const multi = type === "MultiChoiceCardGroup";
            const answers = group.getByRole(multi ? "checkbox" : "radio");
            await expect(answers).toHaveCount(2);
            const first = answers.first();
            const second = answers.last();
            const a = (await first.boundingBox())!;
            const b = (await second.boundingBox())!;
            if (look === "big_cards") {
              expect(Math.min(a.height, b.height)).toBeGreaterThanOrEqual(100);
            } else if (look === "side_by_side") {
              expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
              expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
            } else if (look === "pills") {
              // presets.ts NODE_CORNERS_RADIUS_PX supplies the existing Pill corners.
              await expect(first).toHaveCSS("border-top-left-radius", "20px");
            } else {
              const bounds = (await group.boundingBox())!;
              expect(Math.abs(a.width - bounds.width)).toBeLessThanOrEqual(1);
              expect(Math.abs(b.width - bounds.width)).toBeLessThanOrEqual(1);
              expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
            }
            const list = look === "list_circles" || look === "list_ticks";
            if (list) {
              const shape = await marker(first);
              expect(shape.content).toBe('""');
              expect(shape.radius).toBe(look === "list_ticks" ? "0px" : "50%");
              expect(shape.width).toBeGreaterThan(0);
              expect(shape.width).toBe(shape.height);
              expect(shape.fill).toBe("rgba(0, 0, 0, 0)");
              expect(a.height).toBeLessThan(80);
              if (multi) {
                const media = first.locator(".lg-l2-media");
                await expect(media).toBeVisible();
                await expect(first).toHaveCSS("flex-direction", "row");
                expect(await media.evaluate(el => Number(getComputedStyle(el.parentElement!, "::before").order) <
                  Number(getComputedStyle(el).order))).toBe(true);
              }
            }
            if (look === "picture_right") {
              await expectPictureRight(first, "By bicycle");
              await expectPictureRight(second, "On foot");
            }
            await first.press("Space");
            await expect(first).toBeChecked();
            await expect(second).not.toBeChecked();
            if (list) expect((await marker(first)).fill).not.toBe((await marker(second)).fill);
            await info.attach(`${key}-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
            if (multi) {
              await second.press("Enter");
              await expect(first).toBeChecked();
              await expect(second).toBeChecked();
            }
            const saved = await page.evaluate(key => window.__LG_DYN__.vars(`answer:${key}`), key);
            if (multi) expect(saved).toEqual(["bike", "walk"]);
            else expect(String(saved)).toBe(type === "TwoButtonYesNo" ? "true" : "bike");
            if (index + 1 < examples.length) await screen.locator("[data-lg-continue]").click();
          }
        });
      });
    }
  });
}
