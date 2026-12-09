import { expect, test, type Locator } from "@playwright/test";
import { seedQuote, setProgress, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, userAgent: REAL_CHROME_UA, serviceWorkers: "block",
  contextOptions: { reducedMotion: "reduce" },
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

const names = ["ABOUT YOU", "YOUR BODY", "YOUR PLAN"];
const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const progressSelector = '[data-frame-region="progress"] [data-lg-dyn-progress="dyn_sections"]';

function fillPercentages(cells: Locator) {
  return cells.evaluateAll(nodes => nodes.map(cell => {
    const track = cell.lastElementChild!;
    const fill = track.firstElementChild!;
    return Math.round(100 * fill.getBoundingClientRect().width / track.getBoundingClientRect().width);
  }));
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Named steps at ${width}px in the ${scheme} theme`, () => {
      test.use({
        viewport: { width, height: width === 390 ? 844 : 800 },
        colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA,
      });

      test("shows the saved names and advances the active step and its bar", async ({ page, request }) => {
        const screens = ["Motivation", "Activity", "Height", "Weight", "Goal", "Summary"];
        const quote = await seedQuote(request, screens.map(name => ({ name })));
        const palette = palettes[scheme];
        const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
          name: `${quote.slug} ${scheme}`,
          roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
          typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        } }), "create the progress theme");
        await useTheme(request, quote, item.id);
        const ids = quote.screens.map(screen => screen.public_id);
        const segments = names.map((label, i) => ({ label, screens: ids.slice(2 * i, 2 * i + 2) }));
        await setProgress(request, quote, "dyn_sections", { segments, hide_on: [], hide_unmapped: true });

        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const header = page.locator(progressSelector);
        const cells = header.locator("[data-lg-dyn-seg]");
        const labels = cells.locator(":scope > :first-child");
        await expect.poll(() => header.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-primary").trim().toUpperCase()))
          .toBe(palette.brand_primary);
        for (const [i, screen] of quote.screens.entries()) {
          if (i > 0) await page.locator("[data-lg-section]:visible [data-lg-continue]").click();
          await expect(page.locator(`[data-lg-section-id="${screen.public_id}"]`)).toBeVisible();
          const active = Math.floor(i / 2);
          await expect(header).toHaveAccessibleName(names[active]!);
          await expect(labels).toHaveText(names);
          for (const j of names.keys()) {
            await expect(labels.nth(j)).toBeVisible();
            await expect(labels.nth(j)).toHaveCSS("font-weight", j === active ? "700" : j < active ? "600" : "500");
          }
          const expected = segments.map((_, j) => j < active ? 100 : j === active ? (i % 2) * 50 : 0);
          await expect.poll(() => fillPercentages(cells)).toEqual(expected);
        }
      });
    });
  }
}

test("keeps the three saved names visible after their screens leave the funnel", async ({ page, request }) => {
  const quote = await seedQuote(request, ["Welcome", "Motivation", "Height", "Goal", "New screen"].map(name => ({ name })));
  const segments = names.map((label, i) => ({ label, screens: [quote.screens[i + 1]!.public_id] }));
  await setProgress(request, quote, "dyn_sections", { segments, hide_on: [], hide_unmapped: true });
  await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
    data: { sections: [{ section_id: quote.screens[4]!.id, position: 0 }] },
  }), "replace the mapped screens");

  expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
  await ready(page);
  const cells = page.locator(progressSelector).locator("[data-lg-dyn-seg]");
  await expect(cells).toHaveText(names);
  for (const cell of await cells.all()) await expect(cell).toBeVisible();
  await expect.poll(() => fillPercentages(cells)).toEqual([0, 0, 0]);
});
