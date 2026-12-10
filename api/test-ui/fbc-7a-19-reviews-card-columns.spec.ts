import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const examples = [
  { card: "plain", columns_desktop: 1, label: "Plain" },
  { card: "outline", columns_desktop: 2, label: "Outline" },
  { card: "filled", columns_desktop: 3, label: "Filled" },
] as const;
const reviews = [
  { stars: 5, text: "The first walk got me started.", name: "Sam" },
  { stars: 4.5, text: "A clear plan for every day.", name: "Jo" },
  { stars: 4, text: "Easy to follow at my own pace.", name: "Ari" },
  { stars: 5, text: "I came back the next week.", name: "Lee" },
];
const themes = {
  light: { page_bg: "#FFFFFF", card: "#F4F7FB", text: "#0F1F3D", border: "#647A99", brand_primary: "#0F1F3D" },
  dark: { page_bg: "#1C1F2F", card: "#2A2D3E", text: "#FFFFFF", border: "#A0ABBF", brand_primary: "#A00101" },
};
const catalogue = new URL("../../../funnel-cms-plan/lanes/FINAL/catalogue/index.html#part-reviews", import.meta.url);

function rgb(hex: string) {
  return "rgb(" + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ") + ")";
}

function figure(label: string, png: Buffer) {
  return `<figure><figcaption>${label}</figcaption><img alt="${label}" src="data:image/png;base64,${png.toString("base64")}"></figure>`;
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Reviews cards in the ${scheme} theme`, () => {
    const { border, ...roles } = themes[scheme];
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, examples.map(({ card, columns_desktop, label }) => ({
        name: label, parts: [{ type: "Reviews", question_id: card, props: { reviews, layout: "grid", card, columns_desktop } }],
      })));
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...roles, accent: "#CD7840", success: "#358753", error: "#B13F45" },
        extra_roles: { border }, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: scheme === "light" ? "sharp" : "pill" },
      } }), "create the Reviews theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("shows the chosen card surfaces and column counts on the public route", async ({ page, context }, info) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route(/^https?:/, route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const captures: string[] = [];
          for (const [i, { card, columns_desktop, label }] of examples.entries()) {
            const screen = page.locator(`[data-lg-section-id="${quote.screens[i]!.public_id}"]`);
            const grid = screen.locator(`[data-lg-dyn-id="${card}"] .lg-grid-container`);
            await expect(grid).toBeVisible();
            const cards = grid.locator("[data-lg-review-card]");
            await expect(cards).toHaveCount(reviews.length);
            const radius = await grid.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-radius-lg").trim());
            expect(radius).toMatch(/^\d+(?:\.\d+)?px$/);
            for (const row of await cards.all()) {
              await expect(row.locator("[data-lg-review-text]")).toHaveCSS("color", rgb(roles.text));
              await expect(row).toHaveCSS("border-radius", radius);
              await expect(row).toHaveCSS("background-color", card === "filled" ? rgb(roles.card) : "rgba(0, 0, 0, 0)");
              await expect(row).toHaveCSS("background-image", "none");
              await expect(row).toHaveCSS("border-top-width", card === "outline" ? "1px" : "0px");
              if (card === "outline") {
                await expect(row).toHaveCSS("border-top-style", "solid");
                await expect(row).toHaveCSS("border-top-color", rgb(border));
              }
            }
            const columns = width === 390 ? 1 : columns_desktop;
            const rowCounts = columns === 1 ? [1, 1, 1, 1] : columns === 2 ? [2, 2] : [3, 1];
            await expect.poll(() => cards.evaluateAll(elements => {
              const counts = new Map<number, number>();
              for (const el of elements) {
                const y = Math.round(el.getBoundingClientRect().top);
                counts.set(y, (counts.get(y) ?? 0) + 1);
              }
              return [...counts.values()];
            })).toEqual(rowCounts);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            captures.push(figure(`${label} · ${columns} ${columns === 1 ? "column" : "columns"}`, await screen.screenshot()));
            if (i + 1 < examples.length) await screen.locator("[data-lg-continue]").click();
          }
          const reference = await context.newPage();
          await reference.setViewportSize({ width: 1280, height: 900 });
          await reference.goto(catalogue.href);
          await expect(reference.locator("#crumb")).toContainText("Reviews");
          await reference.locator("#themeSel").selectOption(scheme === "dark" ? "t-wf" : "t-walk");
          await reference.locator(width === 390 ? "#dPhone" : "#dDesk").click();
          const drawing = figure("Reviews catalogue", await reference.locator("#mid .fp").screenshot());
          await reference.close();
          const body = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Reviews cards and columns</title>' +
            '<style>body{display:flex;align-items:flex-start;gap:1rem;font:16px system-ui}figure{margin:0;flex:1}img{max-width:100%}</style>' +
            `<body>${drawing}${captures.join("")}</body></html>`;
          await info.attach(`review-cards-${scheme}-${width}.html`, { body, contentType: "text/html" });
        });
      });
    }
  });
}
