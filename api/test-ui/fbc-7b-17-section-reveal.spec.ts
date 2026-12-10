import { expect, test, type APIRequestContext } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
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
const ids = ["plan", "route", "distance", "next"];

async function seed(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quote = await seedQuote(request, [
    { name: "Your walking plan", parts: [
      { type: "TextBlock", question_id: "plan", props: { text: "Morning walk" } },
      { type: "TextBlock", question_id: "route", props: { text: "Lakeside route", dyn: { motion: { start: "show" } } } },
      { type: "TextBlock", question_id: "distance", props: { text: "Two kilometres", dyn: { motion: { enter: "none" } } } },
    ] },
    { name: "Plan details" },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#287543", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the walking plan theme");
  await json(await request.patch(`${LG_API}/themes/${item.id}`, {
    data: { dyn: { motion: { enter: "slide", speed: "normal" } } },
  }), "save the theme entrance");
  await useTheme(request, quote, item.id);
  return quote;
}

type Entry = { id: string; start: number; end?: number; waiting: boolean; animation: string };
declare global { interface Window { sectionRevealEntries: Entry[] } }

for (const width of [390, 1280]) {
  const viewport = { width, height: width === 390 ? 844 : 800 };
  const recorded = test.extend({ video: { mode: "on", size: viewport } });
  for (const scheme of ["light", "dark"] as const) {
    recorded.describe(`Section reveal at ${width}px in the ${scheme} theme`, () => {
      recorded.use({ viewport, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      recorded("shows the same four parts all at once, then with 0.4 s and 1 s gaps", async ({ page, request }) => {
        const quote = await seed(request, scheme);
        const sectionId = quote.screens[0]!.public_id;
        await page.addInitScript(({ sectionId, ids }) => {
          const entries: Entry[] = window.sectionRevealEntries = [];
          const sectionSelector = `[data-lg-section-id="${sectionId}"]`;
          document.addEventListener("lg:part-enter", event => {
            const el = event.target;
            if (!(el instanceof HTMLElement)) return;
            const section = el.closest(sectionSelector);
            const id = el.getAttribute("data-question-id");
            if (!section || !id || !ids.includes(id)) return;
            const waiting = ids.slice(ids.indexOf(id) + 1).every(next => {
              const host = section.querySelector(`[data-question-id="${next}"]`)!;
              return getComputedStyle(host).opacity === "0";
            });
            entries.push({ id, start: performance.now(), waiting, animation: getComputedStyle(el).animationName });
          }, true);
          new MutationObserver(records => {
            for (const record of records) {
              const el = record.target as HTMLElement;
              if (el.getAttribute("data-lg-motion") !== "done" || !el.closest(sectionSelector)) continue;
              const entry = entries.find(e => e.id === el.getAttribute("data-question-id"));
              if (entry && entry.end === undefined) entry.end = performance.now();
            }
          }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-lg-motion"] });
        }, { sectionId, ids });

        for (const gap of [undefined, 0.4, 1]) {
          if (gap !== undefined) {
            await json(await request.patch(`${LG_API}/sections/${sectionId}`, { data: {
              dyn: { reveal: { reveal: "one_by_one", gap_s: gap } },
            } }), "save the gap between parts");
          }
          const url = shellUrl(quote.host, quote.slug, `?gap=${gap ?? "all"}`);
          expect((await page.goto(url))?.ok()).toBe(true);
          await ready(page);
          const screen = page.locator(`[data-lg-section-id="${sectionId}"]`);
          await expect(screen).toBeVisible();
          expect(await screen.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-brand_primary").trim().toUpperCase()))
            .toBe(palettes[scheme].brand_primary);
          if (gap === undefined) {
            for (const id of ids) {
              const part = screen.locator(`[data-question-id="${id}"]`);
              await expect(part).toBeVisible();
              await expect(part).toHaveCSS("opacity", "1");
            }
            await expect(screen.locator('[data-lg-motion="pending"]')).toHaveCount(0);
            continue;
          }
          await expect(screen.locator('[data-lg-motion="done"]')).toHaveCount(4, { timeout: 10_000 });
          const entries = await page.evaluate(() => window.sectionRevealEntries);
          expect(entries.map(e => e.id)).toEqual(ids);
          for (const [i, entry] of entries.entries()) {
            expect(entry.waiting).toBe(true);
            expect(entry.animation).toBe("lg-dyn-enter");
            const duration = entry.id === "distance" ? 0 : 400;
            expect(Math.abs(entry.end! - entry.start - duration)).toBeLessThan(150);
            if (i > 0) expect(Math.abs(entry.start - entries[i - 1]!.end! - 1000 * gap)).toBeLessThan(150);
          }
        }
      });
    });
  }
}
