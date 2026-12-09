import { expect, test, type APIRequestContext } from "@playwright/test";
import { activityQuestion, seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { settingsUrl } from "./dyn-l7-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const part = "walking-plan-loader";
const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quote = await seedQuote(request, [
    { name: "Begin" },
    { name: "Creating your walking plan", parts: [visual(part, {
      kind: "bars", fill: { mode: "time", seconds: 5, show: "percent", pause_for_popup: true },
      bars: { direction: "across", shares: false, value_position: "end_row",
        items: [{ label: "Building your plan", value: { num: 0 } }] },
    })] },
    { name: "Your plan" },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the walking plan theme");
  await useTheme(request, quote, item.id);
  const popup = await createSection(request, quote.slug + " activity", [activityQuestion], {
    display_mode: "popup", continue_mode: "auto_advance", continue_placement: "inside_unit",
  });
  const loader = quote.screens[1]!.public_id;
  await json(await request.put(settingsUrl(quote.quoteId), { data: { rules: [{
    id: "ask-at-40", popup: popup.public_id, where: [loader], trigger: { kind: "part_percent", part, percent: 40 },
    shape: "card", once: false,
  }] } }), "open the activity question at 40 percent");
  return { quote, loader, popup: popup.public_id };
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Pause and ask at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        hasTouch: width === 390, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

      test("holds the walking plan loader at 40% until the visitor answers", async ({ page, request }, info) => {
        const { quote, loader, popup } = await fixture(request, scheme);
        const url = shellUrl(quote.host, quote.slug);
        const local = new Set([ORIGIN, new URL(url).origin]);
        await page.route("**/*", route => local.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
        await page.clock.install();
        await page.goto(url);
        await ready(page);
        await expect.poll(() => page.evaluate(() => (window as unknown as {
          __LG_ENGINE__: { getState(): { funnel_attempt_id: string } };
        }).__LG_ENGINE__.getState().funnel_attempt_id)).toBeTruthy();
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        const log = await page.evaluateHandle(({ part, loader, popup }) => {
          const seen = { percent: 0, openedAt: [] as number[] };
          window.addEventListener("part_percent", event => {
            const detail = (event as CustomEvent).detail;
            if (detail.section === loader && detail.part === part) seen.percent = detail.percent;
          }, true);
          window.addEventListener("popup_shown", event => {
            const detail = (event as CustomEvent).detail;
            if (detail.popup === popup && detail.rule === "ask-at-40") seen.openedAt.push(seen.percent);
          });
          return seen;
        }, { part, loader, popup });

        const screen = page.locator(`[data-lg-section-id="${loader}"]`);
        const progress = screen.locator('[data-lg-dyn-bar-position="end_row"]');
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        await expect.poll(async () => {
          if (!await screen.isVisible()) await page.clock.runFor(32);
          return screen.isVisible();
        }).toBe(true);
        await page.clock.runFor(2200);
        const dialog = page.getByRole("dialog").filter({ has: page.locator(`[data-lg-section-id="${popup}"]`) });
        const walk = dialog.getByRole("radio", { name: "Walk", exact: true });
        await expect(walk).toBeVisible();
        await expect(progress).toHaveText("40%");
        await page.clock.runFor(6000);
        expect(await log.jsonValue()).toEqual({ percent: 40, openedAt: [40] });
        await expect(progress).toHaveText("40%");
        await info.attach(`paused-${width}-${scheme}`, { body: await page.screenshot(), contentType: "image/png" });

        if (width === 390) await walk.tap();
        else await walk.click();
        await page.clock.runFor(800);
        await expect(dialog).toBeHidden();
        await expect(screen).toBeVisible();
        const answer = await page.evaluate(field => (window as unknown as {
          __LG_ENGINE__: { getAnswers(): Record<string, unknown> };
        }).__LG_ENGINE__.getAnswers()[field], activityQuestion.internal_field);
        expect(answer).toBe("walk");
        const resumed = parseInt(await progress.innerText(), 10);
        expect(resumed).toBeGreaterThan(40);
        expect(resumed).toBeLessThan(100);
        await page.clock.runFor(5000);
        await expect(progress).toHaveText("100%");
        expect(await log.jsonValue()).toEqual({ percent: 100, openedAt: [40] });
      });
    });
  }
}
