import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const items = [
  { emoji: "🚶", title: "Zone 2 walking plans", line: "Daily walks at your fat-burning pace" },
  { emoji: "👥", title: "Private community", line: "Walk with people who get it" },
  { emoji: "🌙", title: "Sleep tips", line: "Walks proven to improve rest" },
  { emoji: "🏆", title: "Rewards", line: "Earn while you walk" },
];
const themes = [
  { scheme: "light", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  { scheme: "dark", page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
] as const;

for (const { scheme, ...roles } of themes) {
  test.describe(`Everything included in the ${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{
        name: "Everything included in your plan", continueLabel: "Get my plan", parts: [
          { type: "TextBlock", question_id: "heading", props: { role: "heading", text: "Everything included in your plan" } },
          { type: "TextBlock", question_id: "benefits", props: { role: "body", dyn: { icon_list: {
            items: items.map(({ emoji, title, line }) => ({ icon: { kind: "emoji", emoji }, title, line })),
            columns_phones: 2, ticks: "tick_one_one",
          } } } },
          { type: "TextBlock", question_id: "cancel", props: { role: "body", text: "Cancel anytime", dyn: { icon_list: {} } } },
        ],
      }, { name: "Finish" }]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...roles, accent: "#C08044", success: "#358753", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the benefits list theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test(`shows all four benefits and their tick sequence at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);
        await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(roles.brand_primary, "i"));
        const section = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
        const list = section.locator('[data-question-id="benefits"][role="list"]');
        const rows = list.getByRole("listitem");
        const markers = rows.locator(":scope > :first-child");
        await expect(rows.locator("strong")).toHaveText(items.map(item => item.title));
        await expect(rows.locator("br + span")).toHaveText(items.map(item => item.line));
        await expect(markers).toHaveText(items.map(item => item.emoji));
        expect(await markers.evaluateAll(nodes => nodes.map(node => {
          const style = getComputedStyle(node);
          return { animations: style.animationName, delay: parseFloat(style.animationDelay) };
        }))).toEqual([0, 0.4, 0.8, 1.2].map(delay => ({ animations: expect.stringContaining("lg-dyn-enter"), delay })));
        await expect(section.locator('[data-question-id="cancel"] svg')).toHaveCSS("animation-name", "none");

        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const layout = await rows.evaluateAll(nodes => nodes.map(row => {
          const title = row.querySelector("strong")!;
          const line = row.querySelector("br + span")!;
          return { top: row.getBoundingClientRect().top, under: line.getBoundingClientRect().top > title.getBoundingClientRect().top,
            fits: row.scrollWidth <= row.clientWidth };
        }));
        expect(new Set(layout.map(row => row.top)).size).toBe(width === 390 ? 2 : 4);
        expect(layout.every(row => row.under && row.fits)).toBe(true);
        const viewport = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
        expect(viewport.inner).toBe(width);
        expect(viewport.scroll).toBeLessThanOrEqual(viewport.inner);
        await expect(markers.last()).toBeVisible();
        await expect(markers.last()).toHaveCSS("opacity", "1");
        await testInfo.attach(`icon-list-${scheme}-${width}`, { body: await section.screenshot(), contentType: "image/png" });

        await page.emulateMedia({ reducedMotion: "reduce" });
        for (const marker of await markers.all()) {
          await expect(marker).toHaveCSS("animation-name", "none");
          await expect(marker).toBeVisible();
        }
      });
    }
  });
}
