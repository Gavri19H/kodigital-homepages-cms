import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.protocol === local.protocol && url.port === local.port;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const looks = ["plain", "boxes", "flip_cards", "bar_empties", "banner"] as const;
const themes = {
  light: { brand_primary: "#285D97", card: "#FFFFFF", page_bg: "#F5F7FA", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", card: "#253340", page_bg: "#17212B", text: "#F1F6FC" },
};
const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ")})`;
const reference = fileURLToPath(new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A2/cmp-walk/38-00.png", import.meta.url));

async function seed(request: APIRequestContext, scheme: keyof typeof themes) {
  const parts = looks.map(look => ({
    type: "Timer", question_id: look, props: { timer_id: "t1", ...(look === "plain" ? {} : { digits_look: look }) },
  }));
  const quote = await seedQuote(request, [{ name: "Begin" }, { name: "Timer looks", parts: [
    { type: "Stack", question_id: "pinned", props: { dyn: { stick: { to: "top" } } }, children: [parts[0]!] },
    ...parts.slice(1),
    { type: "Timer", question_id: "unavailable", props: { timer_id: "t9", digits_look: "banner" } },
    ...Array.from({ length: 24 }, (_, i) => ({ type: "Spacer", question_id: "space_" + i, props: { size: "xl" } })),
  ] }]);
  const screenId = quote.screens[1]!.public_id;
  await expect(await request.put(l1SettingsUrl(quote.quoteId), { data: {
    v: 1, calcs: [], timers: [{ id: "t1", label: "Countdown", start: screenId, seconds: 120 }], samples: {},
  } })).toBeOK();
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...themes[scheme], accent: "#C08044", success: "#287543", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create timer theme");
  await useTheme(request, quote, item.id);
  return { quote, screenId };
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Timer at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("shows the five looks before and after zero and keeps the group at the top", async ({ page, request }, info) => {
        const { quote, screenId } = await seed(request, scheme);
        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const screen = page.locator(`[data-lg-section-id="${screenId}"]`);
        const faces = screen.locator('[role="timer"]:not([aria-hidden="true"])');
        const faceFor = (look: typeof looks[number]) => screen.locator(`[data-lg-dyn-id="${look}"] [data-lg-timer="${look}"]`);
        await expect(faces).toHaveText(looks.map(() => "02:00"));
        await expect.poll(() => page.evaluate(() => (window as unknown as {
          __LG_ENGINE__: { getState(): { funnel_attempt_id: string } };
        }).__LG_ENGINE__.getState().funnel_attempt_id)).toBeTruthy();
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        await expect.poll(async () => {
          if (!await screen.isVisible()) await page.clock.runFor(16);
          return screen.isVisible();
        }).toBe(true);
        for (const look of looks) {
          const face = faceFor(look);
          await expect(face).toBeVisible();
          await expect(face).toHaveCSS("color", rgb(themes[scheme].text));
        }
        await expect(faceFor("boxes").locator("[data-lg-timer-digit]").first()).toHaveCSS("background-color", rgb(themes[scheme].card));
        await expect(faceFor("flip_cards").locator("[data-lg-timer-digit]").first()).toHaveCSS("background-image", /linear-gradient/);
        await expect(faceFor("banner").locator("[data-lg-timer-digits]")).toHaveCSS("border-inline-start-color", rgb(themes[scheme].brand_primary));
        const missing = screen.locator('[data-lg-dyn-id="unavailable"]');
        await expect(missing).toHaveText("");
        await expect(missing.locator("[data-lg-timer-face]")).toBeHidden();
        await page.evaluate(async () => { await document.fonts.ready; });
        const heights = () => faces.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
        const initialHeights = await heights();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (existsSync(reference)) await info.attach("walk-countdown-reference", { path: reference, contentType: "image/png" });
        await info.attach("timer-start", { body: await page.screenshot(), contentType: "image/png" });

        await page.clock.runFor(1000);
        await expect(faces).toHaveText(looks.map(() => "01:59"));
        await page.clock.fastForward(59_000);
        await expect(faces).toHaveText(looks.map(() => "01:00"));
        const fill = screen.locator("[data-lg-timer-fill]");
        await expect(fill).toHaveCSS("background-color", rgb(themes[scheme].brand_primary));
        expect(await fill.evaluate(el => el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width)).toBeCloseTo(0.5);
        const pinned = screen.locator('[data-lg-stick="top"]');
        await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
        await page.clock.runFor(32);
        expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
        await expect.poll(() => pinned.evaluate(el => Math.abs(el.getBoundingClientRect().top))).toBeLessThanOrEqual(2);
        await expect(pinned.getByRole("timer")).toHaveText("01:00");
        await info.attach("timer-pinned", { body: await page.screenshot(), contentType: "image/png" });
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        await page.clock.fastForward(60_000);
        await expect(faces).toHaveText(looks.map(() => "00:00"));
        expect(await fill.evaluate(el => el.getBoundingClientRect().width)).toBe(0);
        await page.clock.runFor(2000);
        await expect(faces).toHaveText(looks.map(() => "00:00"));
        expect(await heights()).toEqual(initialHeights);
        await info.attach("timer-zero", { body: await page.screenshot(), contentType: "image/png" });
      });
    });
  }
}
