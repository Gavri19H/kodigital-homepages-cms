import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const titles = ["Zone 2 walking plans", "Private community", "Sleep tips", "Rewards", "WeeklyWalkingRecommendations", "Daily stretches"];
const lists = [
  { id: "one_column", columns: 1 },
  { id: "two_columns", columns: 2 },
  { id: "classic_list", columns: undefined },
];
const parts = lists.map(({ id, columns }) => ({
  type: "TextBlock", question_id: id, props: {
    role: "body", text: titles.join("\n"),
    dyn: { icon_list: columns === undefined ? { colour: "accent" } : { columns_phones: columns } },
  },
}));
const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
] as const;

for (const { scheme, ...palette } of themes) {
  test.describe(`Icon lists in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{ name: "Benefits", parts }, { name: "Finish" }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "save the icon list theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test(`lays out six items per list without sideways scroll at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);
        await expect(page.locator("head style#lg-dyn-iconlist")).toHaveCount(1);
        await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
        await page.evaluate(() => document.fonts.ready.then(() => undefined));

        const section = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
        for (const { id, columns } of lists) {
          const list = section.locator(`[role="list"][data-question-id="${id}"]`);
          await expect(list).toBeVisible();
          expect(await list.getAttribute("data-l3-icon-columns-phones")).toBe(columns?.toString() ?? null);
          const items = list.getByRole("listitem");
          await expect(items).toHaveText(titles);
          const positions = await items.evaluateAll(nodes => nodes.map(node => {
            const { left, top } = node.getBoundingClientRect();
            return { left, top, fits: node.scrollWidth <= node.clientWidth };
          }));
          const perRow = new Map<number, number>();
          for (const { top } of positions) perRow.set(top, (perRow.get(top) ?? 0) + 1);
          const expected = width === 390 ? columns ?? 1 : 1;
          expect([...perRow.values()], id).toEqual(expected === 2 ? [2, 2, 2] : [1, 1, 1, 1, 1, 1]);
          expect(new Set(positions.map(item => item.left)).size, id).toBe(expected);
          expect(positions.every(item => item.fits), id).toBe(true);
          expect(await list.evaluate(el => el.scrollWidth <= el.clientWidth), id).toBe(true);
        }
        const viewport = await page.evaluate(() => ({ pageWidth: document.documentElement.scrollWidth, innerWidth }));
        expect(viewport.innerWidth).toBe(width);
        expect(viewport.pageWidth).toBeLessThanOrEqual(viewport.innerWidth);
        await testInfo.attach(`icon-list-${scheme}-${width}`, { body: await section.screenshot(), contentType: "image/png" });
      });
    }
  });
}
