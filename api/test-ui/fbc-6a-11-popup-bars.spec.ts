import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { contrastRatioAA } from "../src/public/leadgen/designs/theme";
import { seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { settingsUrl } from "./dyn-l7-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const palettes = {
  light: {
    roles: { brand_primary: "#1B5FD6", accent: "#E86A10", page_bg: "#FFFFFF", card: "#FFFFFF",
      text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
    extra_roles: {},
  },
  dark: {
    roles: { brand_primary: "#A00101", accent: "#389150", page_bg: "#1C1F2F", card: "#383A4B",
      text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
    extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  },
};

// Walk-fit wf-390/{18,19,20}.txt and the three Centre card rules in B/walkfit/GA/a52.cjs.
const prompts = [
  { headline: "Have you found it hard to stick to an exercise routine?", seconds: 3 },
  { headline: "Are you ready to spend 7 minutes a day on your personalized plan?", seconds: 9 },
  { headline: "Would you like to include stretching to your personalized plan?", seconds: 15 },
];

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const title = { type: "QuestionHeadline", question_id: "title", bind: "section_headline", props: {} };
  const compare = { type: "QuestionHeadline", question_id: "title", props: { text: "How you compare" } };
  const loader = visual("stages", { kind: "bars", fill: { mode: "time", seconds: 20, show: "percent", pause_for_popup: true },
    bars: { direction: "across", shares: false, tick: true, items: [
      "Analyzing your answers", "Assessing your Military Walking plan", "Selecting exercises", "Building your plan",
    ].map(label => ({ label, value: { num: 0 } })) } });
  const quote = await seedQuote(request, [
    { name: "Begin" }, { name: "Creating your personal Military Walking plan", parts: [title, loader] },
    { name: "Your weight plan", parts: [title] },
    { name: "Single bar", parts: [compare, visual("one", { kind: "bars", title: "Your progress" })] },
    { name: "Three bars", parts: [compare,
      visual("three", { kind: "bars", title: "Comparison", bars: { direction: "across", shares: false, items: [
        { label: "You", value: { num: 80 } }, { label: "Average", value: { num: 50 } },
        { label: "Top 10%", value: { num: 100 } },
      ] } }),
    ] },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: quote.slug + " " + scheme, ...palettes[scheme],
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the A1 theme");
  await useTheme(request, quote, item.id);

  const rules = [];
  for (const [i, { headline, seconds }] of [...prompts, { headline: "Wait! A gift for you", seconds: 1 }].entries()) {
    const loaderPrompt = i < prompts.length;
    const buttons = (loaderPrompt ? ["NO", "YES"] : ["Continue"]).map(label => ({
      type: "ContinueButton", question_id: label.toLowerCase(), props: {
        label, ...(loaderPrompt && { dyn: { button_action: { do: "popup_close" } } }),
      },
    }));
    const popup = await createSection(request, `${quote.slug} pop-up ${i + 1}`, [
      title, ...(loaderPrompt
        ? [{ type: "Columns", question_id: "answers", props: { ratio: "50/50", mobile: "keep" }, children: buttons }]
        : [{ type: "TextBlock", question_id: "message", props: { role: "heading", text: "New text" } }, ...buttons]),
    ], { headline_text: headline, display_mode: "popup", continue_mode: "button" });
    rules.push({ id: "prompt-" + i, popup: popup.public_id, where: [quote.screens[loaderPrompt ? 1 : 2]!.public_id],
      trigger: { kind: "time_on_screen", seconds }, once: "screen_visit", shape: "card" });
  }
  await json(await request.put(settingsUrl(quote.quoteId), { data: { rules } }), "save the timed pop-ups");
  return quote;
}

async function enter(page: Page, from: Locator, to: Locator) {
  await from.locator("[data-lg-continue]").click();
  await expect.poll(async () => {
    if (!await to.isVisible()) await page.clock.runFor(16);
    return to.isVisible();
  }).toBe(true);
}

async function checkDialog(dialog: Locator, headline: string, plainContinue = false) {
  await expect(dialog.getByRole("heading", { name: headline, exact: true })).toBeVisible();
  const card = dialog.locator(":scope > [data-lg-section]");
  await expect(card).toHaveCSS("transform", "none");
  const geometry = await card.evaluate(el => {
    const box = el.getBoundingClientRect();
    const heading = el.querySelector("h1")!;
    const close = el.querySelector("[data-lg-dyn-popup-x]")!;
    const x = close.getBoundingClientRect();
    const button = el.querySelector("[data-lg-continue]")?.getBoundingClientRect();
    const center = (r: DOMRect) => r.left + r.width / 2;
    const style = getComputedStyle(el);
    return {
      cardOffset: center(box) - document.documentElement.clientWidth / 2,
      headingOffset: center(heading.getBoundingClientRect()) - center(box), align: getComputedStyle(heading).textAlign,
      width: x.width, height: x.height, closeHit: close.contains(document.elementFromPoint(center(x), x.top + x.height / 2)),
      button: button && { width: button.width, offset: center(button) - center(box) },
      contentWidth: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
    };
  });
  expect(Math.abs(geometry.cardOffset)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.headingOffset)).toBeLessThanOrEqual(1);
  expect(geometry.align).toBe("center");
  expect(Math.min(geometry.width, geometry.height)).toBeGreaterThanOrEqual(44);
  expect(geometry.closeHit).toBe(true);
  if (plainContinue) {
    expect(geometry.button).toBeDefined();
    expect(Math.abs(geometry.button!.width - geometry.contentWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.button!.offset)).toBeLessThanOrEqual(1);
  }
}

async function bars(chart: Locator) {
  return chart.locator("[data-lg-dyn-bars] > div").evaluateAll(rows => rows.map(row => {
    const [name, track] = row.children;
    const bar = track!.firstElementChild!;
    return { label: name!.textContent, gap: track!.getBoundingClientRect().top - name!.getBoundingClientRect().bottom,
      fraction: bar.getBoundingClientRect().width / track!.getBoundingClientRect().width,
      colour: getComputedStyle(bar).backgroundColor, track: getComputedStyle(track!).backgroundColor };
  }));
}

function hex(rgb: string) {
  const channels = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(rgb);
  if (!channels) throw new Error(`Expected an opaque bar colour, got ${rgb}`);
  return "#" + channels.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("");
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`A20 at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        hasTouch: width === 390, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("Walk-fit loader pop-ups 18–20, a plain Continue, and the A1 value bars", async ({ page, request }, info) => {
        test.setTimeout(90_000);
        const quote = await fixture(request, scheme);
        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        const screen = (i: number) => page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
        const dialog = page.getByRole("dialog");
        const capture = async (name: string) => info.attach(`${name}-${width}-${scheme}`, {
          body: await page.screenshot(), contentType: "image/png",
        });
        async function dismiss(label: string) {
          const button = dialog.getByRole("button", { name: label, exact: true });
          if (width === 390) await button.tap();
          else await button.click();
          // Chrome replays a trusted Continue after one paint. Let the replay and the exit finish.
          await expect.poll(async () => {
            if (await dialog.isVisible()) await page.clock.runFor(250);
            return dialog.isVisible();
          }).toBe(false);
        }
        await enter(page, screen(0), screen(1));
        let previous = 0;
        for (const [i, { seconds, headline }] of prompts.entries()) {
          await page.clock.runFor((seconds - previous) * 1000);
          previous = seconds;
          await checkDialog(dialog, headline);
          await expect(dialog.getByRole("button", { name: "NO", exact: true })).toBeVisible();
          await capture(`${18 + i}-popup-00`);
          await dismiss("YES");
          await expect(screen(1)).toBeVisible();
          await expect(screen(2)).toBeHidden();
        }
        await enter(page, screen(1), screen(2));
        await page.clock.runFor(1000);
        await checkDialog(dialog, "Wait! A gift for you", true);
        await capture("a1-popup-continue");
        await dismiss("Continue");
        await expect(screen(2)).toBeVisible();
        await expect(screen(3)).toBeHidden();
        await enter(page, screen(2), screen(3));
        const one = screen(3).getByRole("img", { name: "Your progress" });
        await expect(one.locator("[data-lg-dyn-bars] > div")).toHaveCount(1);
        await page.clock.runFor(1000);
        const [single] = await bars(one);
        expect(single!.label).toBe("Progress");
        expect(single!.fraction).toBeCloseTo(0.5, 2);
        expect(contrastRatioAA(hex(single!.colour), hex(single!.track))?.ratio).toBeGreaterThanOrEqual(3);
        expect(single!.gap).toBeGreaterThan(0);
        await capture("a1-one-bar");
        await enter(page, screen(3), screen(4));
        const three = screen(4).getByRole("img", { name: "Comparison" });
        await expect(three.locator("[data-lg-dyn-bars] > div")).toHaveCount(3);
        await page.clock.runFor(1000);
        const positions = await bars(three);
        expect(positions.map(row => row.label)).toEqual(["You", "Average", "Top 10%"]);
        for (const [i, row] of positions.entries()) {
          expect(row.fraction).toBeCloseTo([0.8, 0.5, 1][i]!, 2);
          expect(hex(row.colour)).not.toBe(palettes[scheme].roles.error.toLowerCase());
          expect(row.gap).toBeGreaterThan(0);
        }
        await capture("a1-three-bars");
      });
    });
  }
}
