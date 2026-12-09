import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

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

const labels = ["Review your answers", "Check the details you supplied for your personal plan", "Prepare your summary", "Finish"];
const examples = [
  { look: "checklist", tick_appears: "pops" },
  { look: "bar_under_label", tick_appears: "fades" },
  { look: "ring", tick_appears: "instantly" },
] as const;
const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", success: "#287543" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", success: "#72D795" },
};

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quote = await seedQuote(request, [
    { name: "Begin" },
    { name: "Preparing your plan", parts: examples.map(example => ({
      type: "LoadingSteps", question_id: example.tick_appears,
      props: { steps: labels, steps_not_started: "hidden_until_their_turn", ...example },
    })) },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the loading steps theme");
  await useTheme(request, quote, item.id);
  return quote;
}

// Inspect the real effects in the same turn as the reveal. Seeking the row
// animation makes the layout measurements independent of runner frame rate.
function observeTurns(screen: Locator) {
  return screen.evaluateHandle(section => {
    const turns: {
      look: string; step: number; tick: string; status: string;
      sizes: { height: number; previousTop: number }[];
    }[] = [];
    new MutationObserver(records => {
      for (const { target } of records) {
        if (!(target instanceof HTMLLIElement) || target.hidden) continue;
        const list = target.parentElement!;
        const look = list.getAttribute("data-lg-loading-steps");
        const previous = target.previousElementSibling;
        if (!look || !previous) continue;
        const status = previous.querySelector("[data-lg-step-status]")!;
        const effect = status.getAnimations()[0]?.effect;
        const frames = effect instanceof KeyframeEffect ? effect.getKeyframes() : [];
        const tick = frames.some(frame => frame.transform) ? "scale" :
          frames.some(frame => frame.opacity !== undefined) ? "opacity" : effect ? "other" : "none";
        const sizes = [];
        const reveal = target.getAnimations()[0];
        if (reveal?.effect) {
          const time = reveal.currentTime ?? 0;
          const duration = Number(reveal.effect.getTiming().duration);
          for (const fraction of [0, 0.5, 1]) {
            reveal.currentTime = fraction * duration;
            const box = list.getBoundingClientRect();
            sizes.push({ height: box.height, previousTop: previous.getBoundingClientRect().top - box.top });
          }
          reveal.currentTime = time;
        }
        turns.push({ look, step: Array.from(list.children).indexOf(target) + 1, tick, status: status.textContent!, sizes });
      }
    }).observe(section, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
    return turns;
  });
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Loading steps at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("reveals four steps in order and honours each tick choice and reduced motion", async ({ page, request }, info) => {
        const quote = await seed(request, scheme);
        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const screen = page.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
        const lists = screen.locator("[data-lg-loading-steps]");
        const turns = await observeTurns(screen);
        await page.evaluate(async () => { await document.fonts.ready; });
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        await expect.poll(async () => {
          if (!await screen.isVisible()) await page.clock.runFor(16);
          return screen.isVisible();
        }).toBe(true);
        await page.clock.runFor(500);
        const startHeights = await lists.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().height));
        for (const { look } of examples) {
          const list = screen.locator(`[data-lg-loading-steps="${look}"]`);
          await expect(list.getByRole("progressbar")).toHaveCount(1);
          await expect(list.getByRole("progressbar")).toHaveAccessibleName(labels[0]!);
          expect(await list.locator("li[hidden]").evaluateAll(items => items.map(el => el.getClientRects().length))).toEqual([0, 0, 0]);
        }

        await page.clock.runFor(3800);
        const firstTurns = await turns.jsonValue();
        expect(firstTurns).toHaveLength(examples.length);
        for (const [index, { look, tick_appears }] of examples.entries()) {
          const turn = firstTurns.find(sample => sample.look === look)!;
          expect(turn).toMatchObject({ step: 2, status: "✓", tick: { pops: "scale", fades: "opacity", instantly: "none" }[tick_appears] });
          const [start, middle, end] = turn.sizes;
          expect(Math.abs(start!.height - startHeights[index]!)).toBeLessThan(1);
          expect(middle!.height).toBeGreaterThan(start!.height);
          expect(middle!.height).toBeLessThan(end!.height);
          expect(Math.abs(end!.previousTop - start!.previousTop)).toBeLessThan(1);
          const list = screen.locator(`[data-lg-loading-steps="${look}"]`);
          await expect(list.getByRole("progressbar")).toHaveCount(2);
          const rgb = palettes[scheme].success.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ");
          await expect(list.locator("[data-lg-step-status]").first()).toHaveCSS("color", `rgb(${rgb})`);
        }
        await info.attach("second-step", { body: await screen.screenshot(), contentType: "image/png" });

        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.clock.runFor(4000);
        const reducedTurns = (await turns.jsonValue()).filter(turn => turn.step === 3);
        expect(reducedTurns).toHaveLength(examples.length);
        for (const turn of reducedTurns) expect(turn).toMatchObject({ status: "✓", tick: "none", sizes: [] });
        await page.clock.runFor(8000);
        await expect(lists.getByRole("progressbar")).toHaveCount(12);
        await expect(lists.locator("[data-lg-step-status]")).toHaveText(Array(12).fill("✓"));
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await turns.dispose();
      });
    });
  }
}
