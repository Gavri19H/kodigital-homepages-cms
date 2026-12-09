import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 90_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const palettes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};
const steps = ["Review your answers", "Check your details", "Prepare your plan"];

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
  const media = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
    multipart: { file: { name: `picture-zoom-${randomUUID()}.png`, mimeType: "image/png", buffer } },
  }), "upload the plan picture");
  const quote = await seedQuote(request, [
    { name: "Welcome" },
    { name: "Preparing your plan", parts: [
      { type: "LoadingSteps", question_id: "progress", props: { steps, step_seconds: [1, 2, 3] } },
      { type: "ImageBlock", question_id: "preview", layout: { width: { custom_px: 320 } }, props: {
        source: "media", logoMediaId: media.item.storage_key, alt: "Plan preview",
        dyn: { motion: { enter: "fade", picture_motion: "slow_zoom" } },
      } },
    ] },
    { name: "Your plan is ready" },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`,
    roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the plan theme");
  await useTheme(request, quote, item.id);
  return quote;
}

// Time the visitor's painted ticks from the first visible fill update. This also
// works when a later-screen pack arrives just after navigation.
function observeTicks(screen: Locator) {
  return screen.evaluateHandle(section => {
    const bars = Array.from(section.querySelectorAll('[role="progressbar"]'));
    const ticks: { label: string | null; elapsed: number }[] = [];
    let started: number | undefined;
    const observer = new MutationObserver(() => {
      const now = performance.now();
      started ??= now;
      const row = bars[ticks.length];
      if (row?.getAttribute("aria-valuenow") === "100") {
        ticks.push({ label: row.getAttribute("aria-label"), elapsed: now - started });
        if (ticks.length === bars.length) observer.disconnect();
      }
    });
    for (const row of bars) observer.observe(row, { attributes: true, attributeFilter: ["aria-valuenow"] });
    return ticks;
  });
}

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`Step times and Picture motion at ${width}px in the ${scheme} theme`, () => {
      recorded.use({ viewport, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      recorded("fills for one, two and three seconds while the picture zooms within its box", async ({ page, request }) => {
        const quote = await seed(request, scheme);
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const [first, plan, next] = quote.screens.map(s => page.locator(`[data-lg-section-id="${s.public_id}"]`)) as [Locator, Locator, Locator];
        const ticks = await observeTicks(plan);
        await first.locator("[data-lg-continue]").click();
        const picture = plan.locator('[data-component-type="ImageBlock"]');
        const img = picture.getByRole("img", { name: "Plan preview" });
        await expect(img).toBeVisible();
        await img.evaluate((el: HTMLImageElement) => el.decode());
        const box = () => picture.evaluate(el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        });
        const scale = () => img.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).a);
        await expect(picture).toHaveCSS("overflow", "clip");
        await expect(img).toHaveCSS("animation-duration", "12s");
        const initial = await box();
        expect(initial.height).toBeGreaterThan(0);
        expect(await plan.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
          .toBe(palettes[scheme].page_bg);

        await expect.poll(() => ticks.jsonValue(), { timeout: 9_000, intervals: [100] }).toHaveLength(3);
        const samples = await ticks.jsonValue();
        expect(samples.map(sample => sample.label)).toEqual(steps);
        for (const [index, boundary] of [1000, 3000, 6000].entries()) {
          expect(Math.abs(samples[index]!.elapsed - boundary)).toBeLessThan(350);
        }
        await expect(plan.locator("[data-lg-step-status]")).toHaveText(["✓", "✓", "✓"]);
        const halfway = await scale();
        expect(halfway).toBeGreaterThan(1.02);
        expect(halfway).toBeLessThan(1.06);
        await expect.poll(scale, { timeout: 9_000 }).toBeCloseTo(1.08, 4);
        expect(await box()).toEqual(initial);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await ticks.dispose();

        await page.emulateMedia({ reducedMotion: "reduce" });
        await expect(img).toHaveCSS("transform", "none");
        await expect(img).toHaveCSS("animation-name", "none");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await expect.poll(scale).toBeGreaterThan(1);
        await plan.locator("[data-lg-continue]").click();
        await expect(next).toBeVisible();
        const hiddenImg = picture.locator("img");
        await expect(hiddenImg).toHaveCSS("transform", "none");
        expect(await hiddenImg.evaluate(el => el.getAnimations().length)).toBe(0);
      });
    });
  }
}
