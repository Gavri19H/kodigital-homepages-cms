import { expect, test, type APIRequestContext } from "@playwright/test";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { activityQuestion, seedQuote, useTheme } from "./dyn-l6-seed";
import { settingsUrl } from "./dyn-l7-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const looks = ["checklist", "bar_under_label", "ring"] as const;
const steps = ["🔍 Analyzing your answers", "📋 Assessing your Military Walking plan", "🎯 Selecting exercises", "📝 Building your personal plan"];
const themes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", success: "#287543" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", success: "#72D795" },
};
const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ")})`;

async function seed(request: APIRequestContext, scheme: keyof typeof themes) {
  const quote = await seedQuote(request, [
    { name: "Begin" },
    { name: "Creating your personal Military Walking plan", parts: looks.map(look => ({
      type: "LoadingSteps", question_id: look, props: {
        steps, pause_for_popup: true, ...(look === "bar_under_label" ? {} : { look }),
      },
    })) },
    { name: "Your plan" },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...themes[scheme], accent: "#C08044", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create loading steps theme");
  await useTheme(request, quote, item.id);
  const ask = await createSection(request, `${quote.slug} question`, [activityQuestion], {
    display_mode: "popup", continue_mode: "auto_advance", continue_placement: "inside_unit",
  });
  const main = quote.screens[1]!.public_id;
  await json(await request.put(settingsUrl(quote.quoteId), { data: { rules: [{
    id: "ask-mid-fill", popup: ask.public_id, where: [main], trigger: { kind: "time_on_screen", seconds: 2 },
    shape: "card", once: "screen_visit",
  }] } }), "open the question during the first step");
  return { quote, ask, main };
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`A24 walk plan loading at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("shows all three looks, waits for the pop-up answer and completes every labelled step", async ({ page, request }, info) => {
        const { quote, ask, main } = await seed(request, scheme);
        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        await expect.poll(() => page.evaluate(() => (window as unknown as {
          __LG_ENGINE__: { getState(): { funnel_attempt_id: string } };
        }).__LG_ENGINE__.getState().funnel_attempt_id)).toBeTruthy();
        const screen = page.locator(`[data-lg-section-id="${main}"]`);
        const lists = screen.locator("[data-lg-loading-steps]");
        const firstRows = lists.locator('li:first-child [role="progressbar"]');
        const firstValues = () => firstRows.evaluateAll(rows => rows.map(row => Number(row.getAttribute("aria-valuenow"))));
        const listHeights = () => lists.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
        const finished = await screen.evaluateHandle((el, eventName) => {
          const events: { part: string; section: string }[] = [];
          el.addEventListener(eventName, event => events.push((event as CustomEvent).detail));
          return events;
        }, EVENT_VISUAL_FINISHED);
        await page.evaluate(async () => { await document.fonts.ready; });
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        expect(await firstValues()).toEqual([0, 0, 0]);
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        await expect.poll(async () => {
          if (!await screen.isVisible()) await page.clock.runFor(16);
          return screen.isVisible();
        }).toBe(true);
        await page.clock.runFor(800);
        const heights = await listHeights();
        const bar = screen.locator('[data-lg-loading-steps="bar_under_label"]');
        const track = bar.locator("[data-lg-step-track]").first();
        await expect(track.locator("span")).toHaveCSS("background-color", rgb(themes[scheme].success));
        await expect(bar.locator("[data-lg-step-label]").first()).toHaveCSS("color", rgb(themes[scheme].text));
        for (const look of looks) {
          const list = screen.locator(`[data-lg-loading-steps="${look}"]`);
          expect(await list.getByRole("progressbar").evaluateAll(rows => rows.map(row => row.getAttribute("aria-label")))).toEqual(steps);
        }

        await page.clock.runFor(1400);
        const dialog = page.getByRole("dialog");
        await expect(dialog.locator(`[data-lg-section-id="${ask.public_id}"]`)).toBeVisible();
        const held = await firstValues();
        for (const value of held) {
          expect(value).toBeGreaterThan(45);
          expect(value).toBeLessThanOrEqual(51);
        }
        const paintedWidth = () => track.locator("span").evaluate(el => el.getBoundingClientRect().width);
        const heldWidth = await paintedWidth();
        const fullWidth = await track.evaluate(el => el.getBoundingClientRect().width);
        expect(heldWidth / fullWidth).toBeCloseTo(held[1]! / 100, 1);
        await info.attach("walk-loader-popup", { body: await page.screenshot(), contentType: "image/png" });
        await page.clock.runFor(17_000);
        expect(await firstValues()).toEqual(held);
        expect(await paintedWidth()).toBe(heldWidth);
        expect(await finished.jsonValue()).toEqual([]);

        await dialog.getByRole("radio", { name: "Walk", exact: true }).click();
        await page.clock.runFor(800);
        await expect(dialog).toBeHidden();
        const resumed = await firstValues();
        for (const [index, value] of resumed.entries()) {
          expect(value).toBeGreaterThan(held[index]!);
          expect(value).toBeLessThan(held[index]! + 25);
        }
        await page.clock.runFor(7500);
        for (const look of looks) {
          const list = screen.locator(`[data-lg-loading-steps="${look}"]`);
          await expect(list.locator("[data-lg-step-status]").nth(0)).toHaveText("✓");
          await expect(list.locator("[data-lg-step-status]").nth(1)).toHaveText("✓");
          await expect(list.locator("[data-lg-step-status]").nth(2)).toHaveText(/^[1-9]\d?%$/);
          await expect(list.locator("[data-lg-step-status]").nth(3)).toHaveText("0%");
          await info.attach(`walk-loader-${look}-mid-fill`, { body: await list.screenshot(), contentType: "image/png" });
        }
        expect(await bar.getByRole("progressbar").evaluateAll(rows => rows.every(row => {
          const status = row.querySelector("[data-lg-step-status]")!.getBoundingClientRect();
          const track = row.querySelector("[data-lg-step-track]")!.getBoundingClientRect();
          return track.top >= status.bottom;
        }))).toBe(true);
        await page.clock.runFor(8000);
        await expect(lists.locator("[data-lg-step-status]")).toHaveText(Array(12).fill("✓"));
        expect(await finished.jsonValue()).toEqual(looks.map(part => ({ part, section: main })));
        expect(await listHeights()).toEqual(heights);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        // The conductor compares this view with AUDIT/A2/cmp-wf/08-loader-done-00.png.
        await info.attach("walk-loader-done", { body: await screen.screenshot(), contentType: "image/png" });
        await finished.dispose();
      });
    });
  }
}
