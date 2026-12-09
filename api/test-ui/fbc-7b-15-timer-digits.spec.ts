import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.protocol === local.protocol && url.port === local.port;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const themes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const choices = [
  { digits_change: "tick", last_minute: "nothing", label: "Tick · Nothing" },
  { digits_change: "flip", last_minute: "pulses", label: "Flip · Pulses" },
  { digits_change: "slide_down", last_minute: "turns_brand_colour", label: "Slide down · Turns brand colour" },
];
const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ")})`;

async function seed(request: APIRequestContext, scheme: keyof typeof themes) {
  const parts = choices.flatMap(({ digits_change, last_minute, label }) => [
    { type: "TextBlock", question_id: digits_change + "_label", props: { text: label } },
    { type: "Timer", question_id: digits_change, props: { timer_id: "t1", digits_look: "boxes", digits_change, last_minute } },
  ]);
  const quote = await seedQuote(request, [{ name: "Begin" }, { name: "Countdown", parts }]);
  await expect(await request.put(l1SettingsUrl(quote.quoteId), { data: {
    v: 1, calcs: [], timers: [{ id: "t1", label: "Countdown", start: quote.screens[1]!.public_id, seconds: 75 }], samples: {},
  } })).toBeOK();
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...themes[scheme], accent: "#C08044", success: "#287543", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the countdown theme");
  await useTheme(request, quote, item.id);
  return quote;
}

function observeCountdown(screen: Locator) {
  return screen.evaluateHandle(el => {
    function sample(face: Element) {
      const digits = Array.from(face.querySelectorAll("[data-lg-timer-digit]"));
      const animations = face.getAnimations({ subtree: true });
      return {
        clock: face.textContent,
        colour: getComputedStyle(digits[0]!).color,
        changes: digits.flatMap((digit, i) => digit.getAnimations().some(animation =>
          animation instanceof CSSAnimation && /^lg-dyn-timer-(flip|slide)/.test(animation.animationName)) ? [i] : []),
        pulse: animations.some(animation => animation instanceof CSSAnimation && animation.animationName === "lg-dyn-pulse"
          && animation.effect?.getTiming().duration === 1000 && animation.effect.getTiming().iterations === Infinity),
        animations: animations.length,
      };
    }
    const samples: Record<string, ReturnType<typeof sample>[]> = {};
    const observer = new MutationObserver(() => {
      const clocks = Array.from(el.querySelectorAll('[role="timer"]'));
      const time = clocks[0]?.getAttribute("aria-label");
      if (!time || !["01:01", "01:00", "00:59", "00:01", "00:00"].includes(time) || samples[time]) return;
      if (!clocks.every(clock => clock.getAttribute("aria-label") === time)) return;
      samples[time] = clocks.map(clock => sample(clock.querySelector("[data-lg-timer-digits]")!));
      if (time === "00:00") observer.disconnect();
    });
    observer.observe(el, { subtree: true, attributes: true, attributeFilter: ["aria-label"] });
    return samples;
  });
}

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`Timer digits at ${width}px in the ${scheme} theme`, () => {
      recorded.describe.configure({ timeout: 150_000 });
      recorded.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      recorded("shows all choices on a 75-second Values timer through expiry", async ({ request, page }) => {
        const quote = await seed(request, scheme);
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const screen = page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
        const faces = screen.locator("[data-lg-timer-digits]");
        await expect(faces).toHaveText(choices.map(() => "01:15"));
        const observed = await observeCountdown(screen);
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        await expect(screen).toBeVisible();
        await expect.poll(() => observed.evaluate(s => Boolean(s["00:59"])), { timeout: 30_000 }).toBe(true);

        const { text, brand_primary } = themes[scheme];
        const brand = rgb(brand_primary);
        const normal = rgb(text);
        const early = await observed.jsonValue();
        expect(early["01:01"]!.map(s => [s.colour, s.pulse])).toEqual(choices.map(() => [normal, false]));
        for (const [clock, changed] of [["01:00", [3]], ["00:59", [1, 2, 3]]] as const) {
          const states = early[clock]!;
          expect(states.map(s => s.clock)).toEqual(choices.map(() => clock));
          expect(states.map(s => s.changes)).toEqual([[], changed, changed]);
          expect(states.map(s => [s.colour, s.pulse])).toEqual([[normal, false], [normal, true], [brand, false]]);
        }

        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(faces.nth(1)).toHaveCSS("color", brand);
        await expect(faces.nth(2)).toHaveCSS("color", brand);
        expect(await faces.evaluateAll(nodes => nodes.every(face => face.getAnimations({ subtree: true }).length === 0))).toBe(true);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await expect.poll(() => observed.evaluate(s => Boolean(s["00:00"])), { timeout: 75_000 }).toBe(true);
        const final = await observed.jsonValue();
        expect(final["00:01"]!.map(s => [s.colour, s.pulse])).toEqual([[normal, false], [normal, true], [brand, false]]);
        expect(final["00:00"]!.map(s => [s.clock, s.colour, s.animations])).toEqual(choices.map(() => ["00:00", normal, 0]));
        // Keep the resting face in the video for a full tick after expiry.
        await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1100)));
        await expect(faces).toHaveText(choices.map(() => "00:00"));
        await observed.dispose();
      });
    });
  }
}
