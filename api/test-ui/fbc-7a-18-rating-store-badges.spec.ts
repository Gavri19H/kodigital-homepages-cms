import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const plan = new URL("../../../funnel-cms-plan/", import.meta.url);
const stores = [
  { store: "app_store", name: "App Store", score: "4.8" },
  { store: "google_play", name: "Google Play", score: "4.9" },
];
const props = {
  store_badges: stores.map(({ store, score }) => ({ store, score })), stars: 5, colour: "accent", alignment: "centre",
  score: "4.8", line_under_stars: "Over 151,000 5-star ratings from happy members 😍",
};
const themes = {
  light: { brand_primary: "#285D97", accent: "#935C17", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", accent: "#F5C364", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ")})`;

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Rating store badges in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    const theme = themes[scheme];
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [
        { name: "Begin" },
        { name: "Join people who walk with us", parts: [
          { type: "Rating", question_id: "ratings", props: { ...props, show: "big_score" } },
        ] },
        { name: "Store ratings", parts: [
          { type: "Rating", question_id: "stores", props: { ...props, show: "store_badges" } },
        ] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...theme, success: "#287543", error: "#B13F45" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the Rating theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("renders both stores on the public route beside the Walk and catalogue references", async ({ context, page }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await context.route(/^https?:/, route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const screen = (index: number) => page.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"]`);
          await screen(0).locator("[data-lg-continue]").click();
          const mixed = screen(1).locator(".lg-dyn-rating");
          const list = mixed.getByRole("list", { name: "Store ratings" });
          const cards = list.getByRole("listitem");
          await expect(cards).toHaveCount(2);
          for (const [index, { name, score }] of stores.entries()) {
            const card = cards.nth(index);
            await expect(card.getByText(name, { exact: true })).toBeVisible();
            await expect(card.getByText(score, { exact: true })).toBeVisible();
            const icon = card.locator('svg[fill="currentColor"]');
            await expect(icon).toBeVisible();
            await expect(icon).toHaveCSS("width", "20px");
            await expect(icon).toHaveCSS("fill", rgb(theme.text));
            await expect(card).toHaveCSS("background-color", rgb(theme.card));
            const stars = card.locator("[data-lg-rating-star]");
            await expect(stars).toHaveCount(5);
            await expect(stars.first()).toHaveCSS("background-color", rgb(theme.accent));
            const small = (await stars.first().boundingBox())!;
            const main = (await mixed.locator("[data-lg-rating-stars] [data-lg-rating-star]").first().boundingBox())!;
            expect(small.width).toBeLessThan(main.width);
          }
          const first = (await cards.nth(0).boundingBox())!;
          const second = (await cards.nth(1).boundingBox())!;
          const line = (await mixed.getByText(props.line_under_stars, { exact: true }).boundingBox())!;
          expect(first.y).toBeGreaterThanOrEqual(line.y + line.height - 1);
          if (width === 390) {
            expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
          } else {
            expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
            expect(second.x).toBeGreaterThanOrEqual(first.x + first.width);
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
          const rendered = await screen(1).screenshot();

          await screen(1).locator("[data-lg-continue]").click();
          const only = screen(2).locator(".lg-dyn-rating");
          await expect(only.getByRole("listitem")).toHaveCount(2);
          await expect(only.locator("[data-lg-rating-score], [data-lg-rating-stars], [data-lg-rating-line]")).toHaveCount(0);
          await expect(only.getByText("App Store", { exact: true })).toBeVisible();
          await expect(only.getByText("Google Play", { exact: true })).toBeVisible();

          const catalogue = await context.newPage();
          await catalogue.setViewportSize({ width: 1280, height: 900 });
          await catalogue.goto(new URL("lanes/FINAL/catalogue/index.html#part-rating", plan).href);
          await expect(catalogue.locator("#crumb")).toContainText("Rating");
          await catalogue.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          await catalogue.locator(width === 390 ? "#dPhone" : "#dDesk").click();
          const drawing = await catalogue.locator("#mid .fp").screenshot();
          await catalogue.close();
          const walk = await readFile(new URL("approved-renders/orig/en/43-get_app.png", plan));
          const figure = (label: string, png: Buffer) =>
            `<figure><figcaption>${label}</figcaption><img alt="${label}" src="data:image/png;base64,${png.toString("base64")}"></figure>`;
          const comparison = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Rating store badges</title>' +
            '<style>body{display:flex;gap:1rem;font:16px system-ui}figure{margin:0;flex:1}img{max-width:100%}</style>' +
            figure("Walk screen 43 · Get the app", walk) + figure("Rating catalogue", drawing) +
            figure(`Public Rating · ${scheme} · ${width}px`, rendered) + "</html>";
          await info.attach(`store-badges-${scheme}-${width}.html`, { body: comparison, contentType: "text/html" });
        });
      });
    }
  });
}
