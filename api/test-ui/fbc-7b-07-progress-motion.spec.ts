import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { seedQuote, setProgress, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 90_000 });

const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const labels = ["Start", "Details", "Finish"];

async function seed(request: APIRequestContext, scheme: keyof typeof palettes, seconds: number) {
  const parts = [
    { id: "still", look: "bar", mode: "still" },
    { id: "once", look: "numbered", mode: "pulses_once" },
    { id: "loop", look: "segments", mode: "keeps_pulsing" },
    { id: "instant", look: "bar", mode: "still" },
  ].map(({ id, look, mode }) => ({
    type: "InPageProgress", question_id: id, props: {
      look, fills_current_step: id === "instant" ? "at_once" : "on_open", fill_seconds: seconds, current_step_motion: mode,
    },
  }));
  const quote = await seedQuote(request, [{ name: labels[0]! }, { name: labels[1]!, parts }, { name: labels[2]! }]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the progress theme");
  await useTheme(request, quote, item.id);
  await setProgress(request, quote, "dyn_sections", {
    segments: labels.map((label, i) => ({ label, screens: [quote.screens[i]!.public_id] })),
    hide_on: [], hide_unmapped: false,
  });
  return quote;
}

function observeEntry(screen: Locator) {
  return screen.evaluateHandle(section => {
    const fill = (id: string) => section.querySelector<HTMLElement>(`[data-lg-dyn-id="${id}"] [data-lg-inpage-fill]`);
    const share = (el: HTMLElement) => el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width;
    const samples: { time: number; filled: number; instant: number }[] = [];
    const events: { kind: string; id: string | null; current: boolean; filled: number; iterations: string }[] = [];
    function sample(time: number) {
      const bar = fill("still");
      const instant = fill("instant");
      if (!section.hasAttribute("hidden") && bar && instant) {
        const filled = share(bar);
        samples.push({ time, filled, instant: share(instant) });
        if (filled >= 2 / 3 - 0.001) return;
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    for (const kind of ["animationstart", "animationend", "animationiteration"]) {
      section.addEventListener(kind, event => {
        if (!(event instanceof AnimationEvent) || event.animationName !== "lg-dyn-pulse" || !(event.target instanceof HTMLElement)) return;
        const el = event.target;
        events.push({
          kind, id: el.closest("[data-lg-dyn-id]")?.getAttribute("data-lg-dyn-id") ?? null,
          current: !!el.closest('[aria-current="step"]'), filled: share(fill("still")!),
          iterations: getComputedStyle(el).animationIterationCount,
        });
      });
    }
    return { samples, events };
  });
}

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`In-page progress at ${width}px in the ${scheme} theme`, () => {
      recorded.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      for (const seconds of [0.6, 2]) {
        recorded(`fills to step two in ${seconds}s and plays the chosen pulse`, async ({ page, request }) => {
          const quote = await seed(request, scheme, seconds);
          expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
          await ready(page);
          const screens = quote.screens.map(screen => page.locator(`[data-lg-section-id="${screen.public_id}"]`));
          const details = screens[1]!;
          const observation = await observeEntry(details);
          await screens[0]!.locator("[data-lg-continue]").click();
          await expect(details.locator('[aria-current="step"] [data-lg-inpage-label]')).toHaveText(Array(4).fill("Details"));
          await expect.poll(() => observation.evaluate(result => result.events.some(event =>
            event.id === "loop" && event.kind === "animationiteration")), { timeout: 12_000 }).toBe(true);
          const { samples, events } = await observation.jsonValue();
          await observation.dispose();

          // Measure the painted distance between two in-flight frames, independent of click or pack-load latency.
          const moving = samples.filter(sample => sample.filled > 0.01 && sample.filled < 0.65);
          expect(moving.length).toBeGreaterThan(1);
          const first = moving[0]!;
          const last = moving[moving.length - 1]!;
          expect(first.filled).toBeLessThan(0.2);
          expect(last.filled).toBeGreaterThan(0.5);
          const duration = (last.time - first.time) * (2 / 3) / (last.filled - first.filled);
          expect(duration).toBeGreaterThan(seconds * 850);
          expect(duration).toBeLessThan(seconds * 1150);
          expect(samples[samples.length - 1]!.filled).toBeCloseTo(2 / 3, 2);
          expect(samples.every(sample => Math.abs(sample.instant - 2 / 3) < 0.005)).toBe(true);
          expect(events.every(event => event.current && event.filled > 0.65)).toBe(true);
          expect(events.filter(event => event.kind === "animationstart").map(event => [event.id, event.iterations]).sort())
            .toEqual([["loop", "infinite"], ["once", "1"]]);
          expect(events.filter(event => event.kind === "animationend").map(event => event.id)).toEqual(["once"]);

          const fill = details.locator('[data-lg-dyn-id="still"] [data-lg-inpage-fill]');
          const rgb = palettes[scheme].brand_primary.slice(1).match(/../g)!.map(hex => parseInt(hex, 16));
          await expect(fill).toHaveCSS("background-color", `rgb(${rgb.join(", ")})`);
          await page.emulateMedia({ reducedMotion: "reduce" });
          await expect(details.locator('[data-lg-dyn-id="loop"] [aria-current] [data-lg-inpage-marker]')).toHaveCSS("animation-name", "none");
          await details.locator("[data-lg-continue]").click();
          await expect(screens[2]!).toBeVisible();
        });
      }
    });
  }
}
