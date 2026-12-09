import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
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

function progressParts(id: string) {
  return [
    { type: "InPageProgress", question_id: `mapped_${id}`, props: { current_step_from: "screens" } },
    { type: "InPageProgress", question_id: `chosen_${id}`, props: {
      look: "bar", current_step_from: "value", current_step_value: "answer:chosen_step",
    } },
  ];
}

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const dividers = ["left", "centre"].map((line_draws, i) => ({
    type: "Spacer", question_id: `line_${line_draws}`, props: {
      variant: "line", dyn: { motion: { line_draws, enter: "none", start: "delay", delay_s: i === 0 ? 0.2 : 0.5 } },
    },
  }));
  const quote = await seedQuote(request, [
    { name: "Welcome" },
    { name: "Choose your current step", parts: [...dividers, {
      type: "NumberInputQuestion", question_id: "step_answer", question_key: "chosen_step", internal_field: "step_number",
      answer_type: "number", props: { label: "Step number" },
    }, ...progressParts("details")] },
    { name: "Summary", parts: progressParts("summary") },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`,
    roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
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

// Sample the painted line during the real entry. A left draw keeps its left
// edge fixed while a centre draw keeps the two unfilled margins equal.
function observeDraws(screen: Locator) {
  return screen.evaluateHandle((section, eventName) => Array.from(section.querySelectorAll(".lg-spacer-line"), host => {
    const visits: { origin: string; full: boolean }[] = [];
    host.addEventListener(eventName, () => {
      const line = host.querySelector("span")!;
      const sample = { origin: "", full: false };
      visits.push(sample);
      const animation = line.getAnimations()[0];
      if (!animation) return;
      const measure = () => {
        const track = host.getBoundingClientRect();
        const stroke = line.getBoundingClientRect();
        if (stroke.width > track.width * 0.05 && stroke.width < track.width * 0.95) {
          const left = stroke.left - track.left;
          const right = track.right - stroke.right;
          if (Math.abs(left) < 1) sample.origin = "left";
          else if (Math.abs(left - right) < 1) sample.origin = "centre";
        }
        if (animation.playState === "running") requestAnimationFrame(measure);
      };
      requestAnimationFrame(measure);
      void animation.finished.then(() => {
        const width = line.getBoundingClientRect().width;
        sample.full = width > 0 && Math.abs(width - host.getBoundingClientRect().width) < 1;
      }, () => {});
    });
    return visits;
  }), EVENT_PART_ENTER);
}

const activeLabel = (screen: Locator, look: string) => screen.locator(
  `[data-lg-inpage-progress="${look}"] [aria-current="step"] [data-lg-inpage-label]`,
);

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`Divider and current step at ${width}px in the ${scheme} theme`, () => {
      recorded.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      recorded("draws both lines and follows the visitor's answer independently of the screen", async ({ page, request }) => {
        const quote = await seed(request, scheme);
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const [first, details, summary] = quote.screens.map(screen => page.locator(`[data-lg-section-id="${screen.public_id}"]`)) as [Locator, Locator, Locator];
        const draws = await observeDraws(details);
        await first.locator("[data-lg-continue]").click();
        await expect(activeLabel(details, "numbered")).toHaveText("Details");
        await expect(activeLabel(details, "bar")).toHaveCount(0);
        expect(await details.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-brand_primary").trim().toUpperCase()))
          .toBe(palettes[scheme].brand_primary);
        await expect.poll(() => draws.jsonValue()).toEqual([[{ origin: "left", full: true }], [{ origin: "centre", full: true }]]);
        await draws.dispose();

        const input = details.getByRole("textbox", { name: "Step number" });
        await input.fill("3");
        await expect(activeLabel(details, "bar")).toHaveText("Finish");
        await input.fill("4");
        await expect(activeLabel(details, "bar")).toHaveCount(0);
        await expect(details.locator('[data-lg-inpage-progress="bar"] [data-lg-inpage-label]')).toHaveText(labels);
        await input.fill("1");
        await expect(activeLabel(details, "bar")).toHaveText("Start");
        await expect(activeLabel(details, "numbered")).toHaveText("Details");
        await details.locator("[data-lg-continue]").click();
        await expect(activeLabel(summary, "numbered")).toHaveText("Finish");
        await expect(activeLabel(summary, "bar")).toHaveText("Start");
      });
    });
  }
}
