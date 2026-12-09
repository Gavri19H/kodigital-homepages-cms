import { expect, test } from "@playwright/test";
import { seedQuote, type SeededQuote } from "./dyn-l6-seed";
import type { StudioNode } from "./leadgen-e-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, contextOptions: { reducedMotion: "reduce" }, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const themes = [
  { scheme: "light", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", brand_primary: "#1B5FD6" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101" },
] as const;

const parts: StudioNode[] = [
  ...Array.from({ length: 20 }, (_, i) => ({
    type: "TextBlock", question_id: "entry_" + i,
    props: { text: `Day ${i + 1}. Follow the route and record how your walk felt.` },
  })),
  { type: "GridContainer", question_id: "stats", props: { columnsDesktop: 3, columnsMobile: 1 },
    children: ["Age", "Current", "Goal"].map(label => ({
      type: "CardPanel", question_id: label.toLowerCase() + "_card",
      children: [{ type: "TextBlock", question_id: label.toLowerCase(), props: { text: label } }],
    })) },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { stick: { to: "bottom" } } } },
];

for (const { scheme, ...palette } of themes) {
  test.describe(`Sticky Continue with a ${scheme} footer`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [{ name: "Your walking journal" }, { name: "Next steps" }]);
      await json(await request.patch(`${LG_API}/sections/${quote.screens[0]!.public_id}`, {
        data: { content_json: { components: parts } },
      }), "save the bottom Continue and the last stat card");
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#E86A10", success: "#0E7C3A", error: "#B23A2C" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the journal theme");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/theme`, {
        data: { theme_json: { theme_id: item.id } },
      }), "assign the journal theme");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
        frame_config_json: { version: 1, template: "centered", footer: {
          enabled: true, show_on: "all", trust_text: "Member support", description: "Walking journal",
          links_source: "manual", links: [{ label: "Help", href: "/help" }],
        } },
      } }), "show the journal footer on every screen");
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: 844 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("keeps Continue tappable over the footer and lets the whole footer scroll above it", async ({ page }, testInfo) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const frame = page.locator("#lg-funnel-root");
          const slot = frame.locator('[data-frame-region="section_slot"]');
          const footer = frame.locator('[data-frame-region="footer"]');
          const first = slot.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          const button = first.getByRole("button", { name: "Continue", exact: true });
          await expect(frame).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
          await expect(footer).toContainText("Member support");
          await expect(button).toHaveCSS("position", "fixed");
          const footerLayer = await footer.evaluate(el => getComputedStyle(el).zIndex);
          await expect.poll(() => slot.evaluate(el => Number(getComputedStyle(el).zIndex))).toBeGreaterThan(Number(footerLayer));

          // Put the two actual boxes under the same point before testing paint order.
          await footer.evaluate(el => {
            const pin = document.querySelector("[data-lg-stick-fixed=bottom]")!.getBoundingClientRect();
            const box = el.getBoundingClientRect();
            window.scrollBy({ top: box.top + box.height / 2 - pin.top - pin.height / 2, behavior: "instant" });
          });
          await expect.poll(() => button.evaluate(el => {
            const box = el.getBoundingClientRect();
            const x = box.left + box.width / 2, y = box.top + box.height / 2;
            const footerBox = document.querySelector('[data-frame-region="footer"]')!.getBoundingClientRect();
            return {
              overFooter: x >= footerBox.left && x <= footerBox.right && y >= footerBox.top && y <= footerBox.bottom,
              hitsButton: document.elementFromPoint(x, y)?.closest("button") === el,
              clearOfEdge: innerHeight - box.bottom > 2,
            };
          })).toEqual({ overFooter: true, hitsButton: true, clearOfEdge: true });
          await testInfo.attach("footer-behind-continue", { body: await page.screenshot(), contentType: "image/png" });

          await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
          await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - scrollY - innerHeight)).toBeLessThanOrEqual(1);
          const buttonTop = await button.evaluate(el => el.getBoundingClientRect().top);
          for (const content of [first.locator('[data-question-id="goal_card"]'), footer]) {
            const box = await content.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.y).toBeGreaterThanOrEqual(0);
            expect(box!.y + box!.height).toBeLessThanOrEqual(buttonTop + 1);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          await testInfo.attach("last-card-and-footer", { body: await page.screenshot(), contentType: "image/png" });

          await button.click();
          await expect(slot.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`)).toBeVisible();
          await expect(slot).toHaveCSS("z-index", footerLayer);
          await expect(frame.locator("[data-lg-stick-fixed=bottom]")).toHaveCount(0);
        });
      });
    }
  });
}
