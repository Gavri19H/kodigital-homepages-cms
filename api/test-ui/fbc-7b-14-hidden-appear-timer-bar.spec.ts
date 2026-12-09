import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, contextOptions: { reducedMotion: "no-preference" }, serviceWorkers: "block",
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

const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const total = 6;
function questionGroup(mode: string) {
  const first = mode + "_first";
  const next = mode + "_next";
  return { type: "QuestionGrid", question_id: mode, props: { dyn: { motion: { hidden_question_appears: mode } } },
    children: [
      { type: "TwoButtonYesNo", question_id: first, internal_field: first, answer_type: "boolean",
        props: { label: "Would you like a walking plan?" } },
      { type: "TwoButtonYesNo", question_id: next, internal_field: next, answer_type: "boolean",
        conditional: { when: first, op: "eq", value: true }, props: { label: "Do you prefer mornings?" } },
    ] };
}

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quote = await seedQuote(request, [
    { name: "Slide down", parts: [questionGroup("slide_down")] },
    { name: "Fade", parts: [questionGroup("fade")] },
    { name: "Bar that empties", parts: ["smoothly", "second"].flatMap(mode => [
      { type: "TextBlock", question_id: mode + "_label", props: { text: mode === "smoothly" ? "Smoothly" : "Each second" } },
      { type: "Timer", question_id: mode, props: { timer_id: "t1", digits_look: "bar_empties", bar_that_empties: mode } },
    ]) },
  ]);
  await expect(await request.put(l1SettingsUrl(quote.quoteId), { data: {
    v: 1, calcs: [], timers: [{ id: "t1", label: "Walking plan", start: quote.screens[2]!.public_id, seconds: total }], samples: {},
  } })).toBeOK();
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#287543", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the question and Timer theme");
  await useTheme(request, quote, item.id);
  return quote;
}

async function checkReveal(screen: Locator, mode: "slide_down" | "fade") {
  const child = screen.locator(`[data-lg-node="${mode}_next"]`);
  const choice = screen.locator(`[data-lg-question="${mode}_first"]`);
  await expect(child).toBeHidden();
  const measured = await child.evaluateHandle(el => {
    const result = { heights: [] as number[], final: 0 };
    const observer = new MutationObserver(() => {
      if (el.hasAttribute("hidden")) return;
      observer.disconnect();
      function sample() {
        const height = el.getBoundingClientRect().height;
        const opacity = Number(getComputedStyle(el).opacity);
        if (opacity > 0 && opacity < 0.98) result.heights.push(height);
        if (el.getAnimations().some(a => a.pending || a.playState === "running")) requestAnimationFrame(sample);
        else result.final = height;
      }
      requestAnimationFrame(sample);
    });
    observer.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    return result;
  });
  await choice.getByRole("radio", { name: "Yes" }).click();
  await expect(child.getByText("Do you prefer mornings?")).toBeVisible();
  await expect.poll(async () => (await measured.jsonValue()).final).toBeGreaterThan(0);
  const result = await measured.jsonValue();
  await measured.dispose();
  expect(result.heights.length).toBeGreaterThan(0);
  if (mode === "slide_down") expect(result.heights.some(h => h > 0 && h < result.final - 1)).toBe(true);
  else expect(result.heights.every(h => Math.abs(h - result.final) < 1)).toBe(true);
  await choice.getByRole("radio", { name: "No" }).click();
  await expect(child).toBeHidden();
  expect(await child.evaluate(el => el.getAnimations().length)).toBe(0);
  await screen.locator("[data-lg-continue]").click();
}

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`Question reveals and Timer bars at ${width}px in the ${scheme} theme`, () => {
      recorded.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      recorded("reveals the follow-up after Yes and empties both bars on the same Values clock", async ({ page, request }) => {
        const quote = await seed(request, scheme);
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const screens = quote.screens.map(s => page.locator(`[data-lg-section-id="${s.public_id}"]`));
        await checkReveal(screens[0]!, "slide_down");
        await checkReveal(screens[1]!, "fade");
        const timers = screens[2]!;
        await expect(timers).toBeVisible();
        await expect(timers.getByRole("timer")).toHaveCount(2);
        expect(await timers.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-brand_primary").trim().toUpperCase()))
          .toBe(palettes[scheme].brand_primary);
        const samples = await timers.evaluate(async (el, seconds) => {
          const [smooth, stepped] = el.querySelectorAll<HTMLElement>("[data-lg-timer-fill]");
          const clock = stepped!.closest('[role="timer"]')!;
          const ratio = (fill: HTMLElement) => fill.getBoundingClientRect().width / fill.parentElement!.getBoundingClientRect().width;
          const samples: { left: number; smooth: number; stepped: number }[] = [];
          const deadline = performance.now() + (seconds + 2) * 1000;
          do {
            await new Promise(requestAnimationFrame);
            const left = Number(clock.getAttribute("aria-label")!.split(":")[1]);
            samples.push({ left, smooth: ratio(smooth!), stepped: ratio(stepped!) });
            if (left === 0) break;
          } while (performance.now() < deadline);
          return samples;
        }, total);
        expect(samples.at(-1)).toEqual({ left: 0, smooth: 0, stepped: 0 });
        expect(samples.every(s => Math.abs(s.stepped - s.left / total) < 0.002)).toBe(true);
        const between = samples.filter(s => s.smooth < s.stepped - 0.005 && s.smooth > s.stepped - 1 / total);
        expect(new Set(between.map(s => s.left)).size).toBeGreaterThan(1);
        expect(between.some((s, i) => i > 0 && between[i - 1]!.left === s.left && between[i - 1]!.smooth !== s.smooth)).toBe(true);
        await expect(timers.getByRole("timer")).toHaveText(["00:00", "00:00"]);
        expect(await timers.locator("[data-lg-timer-fill]").evaluateAll(fills => fills.every(el => el.getAnimations().length === 0))).toBe(true);
      });
    });
  }
}
