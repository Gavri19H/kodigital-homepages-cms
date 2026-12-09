import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const examples = [
  { look: "plain", number: 150 },
  { look: "card", number: 150 },
  { look: "soft_tint", number: -15 },
  { look: "circle", number: 78, after: "%" },
  { look: "solid_panel", number: 500, after: "K+" },
  { look: "tiles_row", number: 150, columns: 1 },
  { look: "number_and_tiles", number: 500, after: "K", columns: 3 },
];
const tiles = [
  { label: "Age", value: "42" },
  { label: "Current weight", value: "80 kg" },
  { label: "Goal weight", value: "65 kg" },
];
const parts = examples.map(({ look, number, after, columns }) => ({
  type: "BigNumber", question_id: `stat_${look}`,
  props: {
    look, number: { num: number }, ...(after && { after }),
    ...(columns && { tiles_per_row: columns, tiles_under_number: tiles }),
  },
}));

const themes = [
  { scheme: "light", page_bg: "#F4F7F7", card: "#FFFFFF", text: "#192830", brand_primary: "#7DC4AE" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101" },
] as const;

function rgb(hex: string): string {
  const channels = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${channels.join(", ")})`;
}

for (const { scheme, ...palette } of themes) {
  test.describe(`Highlight looks in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{ name: "Highlights", parts }, { name: "Finish" }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`,
        roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "save the Highlight theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test(`shows all seven looks without sideways scroll at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);
        await expect(page.locator("head style#lg-dyn-highlight-looks")).toHaveCount(1);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));

        const section = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
        const figures = section.locator('[data-lg-dyn="BigNumber"] .lg-dyn-highlight');
        await expect(figures).toHaveCount(7);
        for (const { look, number, columns } of examples) {
          const figure = figures.and(section.locator(`[data-hl-look="${look}"]`));
          await expect(figure).toBeVisible();
          const value = figure.locator("[data-hl-value]");
          await expect(value).toHaveText(String(number));
          await expect(value).toBeVisible({ visible: look !== "tiles_row" });
          await expect(value).toHaveCSS("color", rgb(palette.text));
          if (look === "solid_panel") await expect(figure).toHaveCSS("background-color", rgb(palette.brand_primary));

          if (columns) {
            const cells = figure.locator("[data-hl-tile-row] [data-hl-tile]");
            await expect(cells).toHaveCount(tiles.length);
            await expect(cells.locator("[data-hl-tile-label]")).toHaveText(tiles.map(tile => tile.label));
            await expect(cells.locator("[data-hl-tile-value]")).toHaveText(tiles.map(tile => tile.value));
            const positions = await cells.evaluateAll(nodes => nodes.map(node => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return { x, y, width, height };
            }));
            expect(positions.every(box => box.width > 0 && box.height > 0)).toBe(true);
            expect(new Set(positions.map(box => box.x)).size).toBe(columns);
            expect(new Set(positions.map(box => box.y)).size).toBe(Math.ceil(tiles.length / columns));
          }
          expect(await figure.evaluate(el => el.scrollWidth <= el.clientWidth), look).toBe(true);
        }
        const sizes = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
        expect(sizes.viewport).toBe(width);
        expect(sizes.page).toBeLessThanOrEqual(sizes.viewport);
        await testInfo.attach(`highlight-looks-${scheme}-${width}`, { body: await section.screenshot(), contentType: "image/png" });
      });
    }
  });
}
