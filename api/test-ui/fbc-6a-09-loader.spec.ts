import { expect, test, type Locator, type Page } from "@playwright/test";
import { contrastRatioAA } from "../src/public/leadgen/designs/theme";
import { seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const themes = {
  light: {
    roles: { page_bg: "#FFFFFF", card: "#FAFAFC", text: "#192836", brand_primary: "#285D97",
      accent: "#C08044", success: "#358753", error: "#B13F45" },
    extra_roles: { surface_wash: "#E9EFF5", border: "#D2D9E5" },
  },
  dark: {
    roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
      accent: "#389150", success: "#389150", error: "#BB2931" },
    extra_roles: { surface_wash: "#2E3644", border: "#2E3644", text_muted: "#8696A6" },
  },
};

function bars(id: string, title: string, labels: string[], value: number) {
  return visual(id, {
    kind: "bars", title, fill: { mode: "time", seconds: 5, show: "percent" },
    bars: { direction: "across", shares: false, tick: true, items: labels.map(label => ({ label, value: { num: value } })) },
  });
}

function sample(rows: Locator) {
  return rows.evaluateAll(items => items.map(item => {
    const track = item.children[1]!;
    const bar = track.firstElementChild!;
    return {
      percent: 100 * bar.getBoundingClientRect().width / track.getBoundingClientRect().width,
      tick: item.querySelector("[data-lg-dyn-bar-tick]")!.getClientRects().length > 0,
      fill: getComputedStyle(bar).backgroundColor, track: getComputedStyle(track).backgroundColor,
    };
  }));
}

function hex(rgb: string) {
  const channels = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(rgb);
  if (!channels) throw new Error(`Expected an opaque sRGB colour, got ${rgb}`);
  return "#" + channels.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("");
}

async function enter(page: Page, from: Locator, to: Locator) {
  await from.locator("[data-lg-continue]").press("Enter");
  await expect.poll(async () => {
    if (!await to.isVisible()) await page.clock.runFor(16);
    return to.isVisible();
  }, { intervals: [10] }).toBe(true);
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Timed loader at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

      test("fills four stages, shows the review and honors the saved screen time", async ({ page, request }) => {
        test.setTimeout(90_000);
        const stages = ["Analyzing answers", "Assessing the plan", "Selecting exercises", "Building the plan"];
        const reviews = ["My energy is through the roof.", "The daily plan is easy to follow."];
        const quote = await seedQuote(request, [
          { name: "Begin" },
          { name: "Building your plan", parts: [
            bars("stages", "Four stages", stages, 0), bars("single", "Individual stage", [stages[0]!], 100),
            { type: "CardPanel", question_id: "reviews", props: { dyn: { show_as: { mode: "slides", nav: "swipe" } } },
              children: reviews.map((text, i) => ({ type: "TextBlock", question_id: "review_" + i, props: { role: "body", text } })) },
          ] },
          { name: "Science stat" }, { name: "Your next step" },
        ]);
        const palette = themes[scheme];
        const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
          name: quote.slug + " " + scheme, ...palette,
          typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        } }), "create loader theme");
        await useTheme(request, quote, item.id);
        const timing = { mode: "timer", seconds: 2.5, fill: true };
        const timedPath = `${LG_API}/sections/${quote.screens[2]!.public_id}`;
        await json(await request.patch(timedPath, { data: { continue_timing: timing } }), "save the screen timer");
        const saved = await json<{ continue_timing: typeof timing }>(await request.get(timedPath), "read the screen timer");
        expect(saved.continue_timing).toEqual(timing);

        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        const screen = (i: number) => page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
        const loader = screen(1);
        const rows = loader.getByRole("img", { name: "Four stages" }).locator("[data-lg-dyn-bars] > div");
        await enter(page, screen(0), loader);
        await expect(rows).toHaveCount(4);
        await expect(loader.locator("[data-lg-continue]")).toBeVisible();

        const frames = [
          { ms: 0, widths: [0, 0, 0, 0] }, { ms: 1500, widths: [75, 25, 0, 0] },
          { ms: 1000, widths: [100, 75, 25, 0] }, { ms: 1000, widths: [100, 100, 75, 25] },
          { ms: 1000, widths: [100, 100, 100, 75] }, { ms: 550, widths: [100, 100, 100, 100] },
        ];
        for (const { ms, widths } of frames) {
          if (ms) await page.clock.runFor(ms);
          const drawn = await sample(rows);
          for (const [i, row] of drawn.entries()) {
            expect(Math.abs(row.percent - widths[i]!), stages[i]).toBeLessThan(2);
            expect(row.tick, stages[i]).toBe(widths[i] === 100);
            if (!ms) expect(contrastRatioAA(hex(row.fill), hex(row.track))?.ratio, stages[i]).toBeGreaterThanOrEqual(3);
          }
        }
        const single = loader.getByRole("img", { name: "Individual stage" }).locator("[data-lg-dyn-bars] > div");
        const [stage] = await sample(single);
        expect(stage!.percent).toBeCloseTo(100, 1);
        expect([palette.extra_roles.surface_wash.toLowerCase(), palette.roles.brand_primary.toLowerCase()]).toContain(hex(stage!.fill));
        expect(contrastRatioAA(hex(stage!.fill), hex(stage!.track))?.ratio).toBeGreaterThanOrEqual(3);
        const panel = loader.locator(".lg-card-panel");
        const review = panel.locator("[data-lg-slide-active]");
        await expect(review).toBeVisible();
        await expect(review).toHaveText(reviews[0]!);
        const text = hex(await review.evaluate(el => getComputedStyle(el).color));
        const background = hex(await panel.evaluate(el => getComputedStyle(el).backgroundColor));
        expect([text, background]).toEqual([palette.roles.text.toLowerCase(), palette.roles.card.toLowerCase()]);
        expect(contrastRatioAA(text, background)?.ratio).toBeGreaterThanOrEqual(4.5);

        // "After a set time" advances the screen. Its own Continue also allows an early tap.
        const timed = screen(2);
        const nextContinue = screen(3).locator("[data-lg-continue]");
        await enter(page, loader, timed);
        await expect(timed.locator("[data-lg-continue]")).toBeVisible();
        await page.clock.runFor(saved.continue_timing.seconds * 1000 - 500);
        await expect(nextContinue).toBeHidden();
        await page.clock.runFor(1000);
        await expect(nextContinue).toBeVisible();
      });
    });
  }
}
