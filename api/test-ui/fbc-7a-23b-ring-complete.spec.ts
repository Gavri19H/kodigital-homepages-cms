import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 60_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const choices = [
  { title: "Nothing", pulse_tick: "nothing" },
  { title: "Tick replaces the number", pulse_tick: "tick_replaces_number" },
  { title: "Pulse once", pulse_tick: "pulse_once" },
] as const;
const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", success: "#168053" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", success: "#89D6AA" },
};

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Ring completion in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{ name: "Begin" }, ...choices.map(({ title, pulse_tick }) => ({
        name: title,
        parts: [
          { type: "QuestionHeadline", question_id: "heading", props: { text: title } },
          visual("loader", { kind: "ring", title, ring: { pulse_tick }, fill: { mode: "time", seconds: 2.5, show: "percent" } }),
        ],
      }))]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#B17340", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the ring theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      const viewport = { width, height: width === 390 ? 844 : 800 };
      test.describe(`${width}px`, () => {
        test.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA,
          video: { mode: "on", size: viewport } });
        test("records all three rings reaching 100%", async ({ page }, info) => {
          await page.goto(shellUrl(quote.host, quote.slug));
          await ready(page);
          for (const [index, { title, pulse_tick }] of choices.entries()) {
            await page.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"] [data-lg-continue]`).click();
            const ring = page.getByRole("img", { name: title, exact: true });
            const count = ring.locator("[data-lg-dyn-count]");
            const tick = ring.locator("[data-lg-ring-tick]");
            const events = await ring.evaluateHandle(el => {
              const readings: string[] = [];
              function observe(event: Event) {
                if (event instanceof AnimationEvent && event.animationName === "lg-dyn-pulse") {
                  readings.push(event.type + " " + el.querySelector("[stroke-dasharray]")?.getAttribute("stroke-dashoffset"));
                }
              }
              el.addEventListener("animationstart", observe);
              el.addEventListener("animationend", observe);
              return readings;
            });
            await expect(count).toHaveText(/^[1-9]\d?%$/);
            await expect(tick).toBeHidden();
            await expect(ring).toHaveCSS("animation-name", "none");
            await expect(ring.locator("[stroke-dasharray]")).toHaveAttribute("stroke-dashoffset", "0");
            if (pulse_tick === "tick_replaces_number") {
              await expect(count).toBeHidden();
              await expect(tick).toBeVisible();
              await expect(tick).toHaveText("✓");
              await expect(tick).toHaveAttribute("aria-hidden", "true");
              await expect(tick).toHaveCSS("color", scheme === "light" ? "rgb(22, 128, 83)" : "rgb(137, 214, 170)");
            } else {
              await expect(count).toBeVisible();
              await expect(count).toHaveText("100%");
              await expect(tick).toBeHidden();
            }
            if (pulse_tick === "pulse_once") {
              await expect(ring).toHaveCSS("animation-iteration-count", "1");
              await expect.poll(() => events.jsonValue()).toEqual(["animationstart 0", "animationend 0"]);
            } else {
              await expect(ring).toHaveCSS("animation-name", "none");
              expect(await events.jsonValue()).toEqual([]);
            }
          }
          const video = page.video()!;
          await page.close();
          await info.attach(`ring-completion-${scheme}-${width}`, { path: await video.path(), contentType: "video/webm" });
        });
      });
    }
  });
}
