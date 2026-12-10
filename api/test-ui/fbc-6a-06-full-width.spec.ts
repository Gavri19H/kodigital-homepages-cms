import { expect, test, type Locator } from "@playwright/test";
import type { StudioNode } from "./leadgen-e-seed";
import { seedQuote, useTheme, type SeededQuote } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, passSharedPage, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

function textPart(id: string, text: string): StudioNode {
  return { type: "TextBlock", question_id: id, props: { text } };
}

function grid(id: string, phoneColumns: number): StudioNode {
  return {
    type: "GridContainer", question_id: id,
    props: { columnsDesktop: 2, columnsMobile: phoneColumns, sizing: "equal" },
    children: [textPart(id + "_one", "Meals"), textPart(id + "_two", "Moves")],
  };
}

async function checkLayout(part: Locator, width: number, stackOnPhone: boolean) {
  await expect(part).toBeVisible();
  const { layout, frame, intro, cells, scrollWidth, clientWidth } = await part.evaluate(el => {
    function bounds(node: Element) {
      const { left, right, top, bottom, width } = node.getBoundingClientRect();
      return { left, right, top, bottom, width };
    }
    return {
      layout: bounds(el), frame: bounds(el.closest("#lg-funnel-root")!),
      intro: bounds(el.closest("[data-lg-section]")!.querySelector('[data-question-id="intro"]')!),
      cells: Array.from(el.children, bounds),
      scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  expect(cells).toHaveLength(2);
  const [first, second] = cells as [typeof layout, typeof layout];
  expect(intro.width).toBeGreaterThan(0);
  expect(intro.width).toBeLessThanOrEqual(420);
  const available = width === 1280 ? frame : intro;
  expect(Math.abs(layout.left - available.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(layout.right - available.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.width - second.width)).toBeLessThanOrEqual(1);
  if (width === 1280) {
    expect(first.width).toBeGreaterThan(326);
    expect(second.width).toBeGreaterThan(326);
  }
  if (width === 390 && stackOnPhone) {
    expect(second.top).toBeGreaterThanOrEqual(first.bottom);
    expect(Math.abs(first.width - layout.width)).toBeLessThanOrEqual(1);
  } else {
    expect(second.left).toBeGreaterThan(first.right);
    expect(second.top).toBeLessThan(first.bottom);
    expect(Math.abs(first.left - layout.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(second.right - layout.right)).toBeLessThanOrEqual(1);
  }
}

const themes = [
  { scheme: "light", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", brand_primary: "#1B5FD6" },
  { scheme: "dark", page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101" },
] as const;

for (const { scheme, ...palette } of themes) {
  test.describe(`Columns and Grid in the ${scheme} theme`, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [
        { name: "Columns", parts: [
          textPart("intro", "Your plan"),
          { type: "Columns", question_id: "stack", props: { ratio: "50/50", mobile: "stack" },
            children: [textPart("meals", "Left column: meals"), textPart("moves", "Right column: moves")] },
          { type: "Columns", question_id: "keep", props: { ratio: "50/50", mobile: "keep" },
            children: [grid("nested", 2), textPart("summary", "Your summary")] },
        ] },
        { name: "Grid", parts: [
          textPart("intro", "What you get"),
          grid("one", 1),
          { type: "Stack", question_id: "group", children: [grid("two", 2)] },
        ] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
        name: `${quote.slug} ${scheme}`, roles: { ...palette, accent: "#E86A10", success: "#0E7C3A", error: "#B23A2C" },
        typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      } }), "create the layout theme");
      await useTheme(request, quote, item.id);
    });

    for (const width of [390, 1280]) {
      test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height: 844 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

        test("sizes the layout parts and preserves the width of ordinary content", async ({ page }, testInfo) => {
          const url = new URL(shellUrl(quote.host, quote.slug));
          await page.route("**/*", route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
          expect((await page.goto(url.href))?.ok()).toBe(true);
          await ready(page);
          const frame = page.locator("#lg-funnel-root");
          await expect(frame).toHaveCSS("--lg-primary", new RegExp(palette.brand_primary, "i"));
          const slot = frame.locator(".lg-frame-slot--w-m");
          await expect(slot).toHaveCSS("max-width", "420px");

          const columns = slot.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
          await checkLayout(columns.locator('[data-question-id="stack"]'), width, true);
          await checkLayout(columns.locator('[data-question-id="keep"]'), width, false);
          await testInfo.attach(`columns-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });

          await passSharedPage(page);
          const grids = slot.locator(`[data-lg-section-id="${quote.screens[1]!.public_id}"]`);
          await checkLayout(grids.locator('[data-question-id="one"]'), width, true);
          await checkLayout(grids.locator('[data-question-id="two"]'), width, false);
          await testInfo.attach(`grid-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
        });
      });
    }
  });
}
