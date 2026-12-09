import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 120_000 });

const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const effects = [
  { turns: "pulse_once", name: "lg-dyn-pulse", property: "transform" },
  { turns: "glow", name: "lg-dyn-turn-glow", property: "boxShadow" },
] as const;
const labels = ["Your activity", "Your plan"];

async function seedScreens(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quote = await seedQuote(request, [
    { name: "Begin" }, { name: "Checking your activity" }, { name: "Preparing your plan" },
    { name: "Your results", parts: [{
      type: "Columns", question_id: "results", props: { mobile: "keep", dyn: { limit: { reveal: "one_by_one", gap_s: 1.2 } } },
      children: labels.map((text, i) => ({ type: "TextBlock", question_id: i === 0 ? "left" : "right", props: { text } })),
    }] },
  ]);
  for (const [i, { turns }] of effects.entries()) {
    const ring = visual("loader", { kind: "ring", fill: { mode: "time", seconds: 2, show: "percent" } });
    await json(await request.patch(`${LG_API}/sections/${quote.screens[i + 1]!.public_id}`, { data: {
      continue_timing: { mode: "visual", after: "unlock" },
      content_json: { components: [ring, {
        type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { motion: { turns } } },
      }] },
    } }), "save the timed ring and its Continue button");
  }
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the loader theme");
  await useTheme(request, quote, item.id);
  return quote;
}

// Listen before the visitor opens the screen so a short animation cannot fall
// between Playwright polls. The loader and CSS animation run on their own clocks.
function observeButton(button: Locator, property: "transform" | "boxShadow") {
  return button.evaluateHandle((el, args) => {
    const observed = {
      ringsFinished: 0, ends: [] as string[],
      starts: [] as { name: string; unlocked: boolean; afterRing: boolean; iterations?: number; paints: boolean }[],
    };
    el.closest("[data-lg-section]")!.addEventListener(args.finished, () => observed.ringsFinished++);
    el.addEventListener("animationstart", event => {
      if (!(event instanceof AnimationEvent) || event.target !== el) return;
      const animation = el.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === event.animationName);
      const effect = animation?.effect;
      observed.starts.push({
        name: event.animationName, unlocked: !el.hasAttribute("aria-disabled"), afterRing: observed.ringsFinished === 1,
        iterations: effect?.getTiming().iterations,
        paints: effect instanceof KeyframeEffect && effect.getKeyframes().some(frame => !!frame[args.property]),
      });
    });
    el.addEventListener("animationend", event => {
      if (event instanceof AnimationEvent && event.target === el) observed.ends.push(event.animationName);
    });
    return observed;
  }, { finished: EVENT_VISUAL_FINISHED, property });
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Button and Columns at ${width}px in the ${scheme} theme`, () => {
      const viewport = { width, height: width === 390 ? 844 : 800 };
      test.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA, video: { mode: "on", size: viewport } });

      test("pulses then glows on loader completion and reveals the left column before the right", async ({ page, request }) => {
        const quote = await seedScreens(request, scheme);
        await page.goto(shellUrl(quote.host, quote.slug), { waitUntil: "domcontentloaded" });
        await ready(page);
        const screens = quote.screens.map(screen => page.locator(`[data-lg-section-id="${screen.public_id}"]`));
        for (const [i, { name, property }] of effects.entries()) {
          const button = screens[i + 1]!.locator("[data-lg-continue]");
          const observed = await observeButton(button, property);
          await screens[i]!.locator("[data-lg-continue]").click();
          await expect(button).toHaveAttribute("aria-disabled", "true");
          await expect(screens[i + 1]!.locator('[data-lg-dyn="Visual"]')).toBeVisible();
          expect(await button.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-brand_primary").trim().toUpperCase()))
            .toBe(palettes[scheme].brand_primary);
          await expect.poll(() => observed.jsonValue()).toEqual({
            ringsFinished: 1, starts: [{ name, unlocked: true, afterRing: true, iterations: 1, paints: true }], ends: [name],
          });
          await expect(button).toBeEnabled();
          await expect(button).toHaveCSS("animation-name", "none");
          await observed.dispose();
        }

        await screens[2]!.locator("[data-lg-continue]").click();
        const columns = screens[3]!.locator(".lg-columns");
        const shown = columns.locator('[data-lg-reveal="shown"]');
        await expect(shown).toHaveText([labels[0]!]);
        await expect(columns.getByText(labels[1]!, { exact: true })).toBeHidden();
        await expect(shown).toHaveText(labels);
        const [left, right] = await shown.evaluateAll(parts => parts.map(part => part.getBoundingClientRect().left));
        expect(left!).toBeLessThan(right!);
      });
    });
  }
}
