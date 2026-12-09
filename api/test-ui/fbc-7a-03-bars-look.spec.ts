import { expect, test } from "@playwright/test";
import { seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, contextOptions: { reducedMotion: "reduce" }, serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const themes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const directions = ["across", "up", "behind_label"] as const;
const looks = [
  { value_position: "end_row", icon: "plain", title: "End of the row" },
  { value_position: "inside_bar", icon: "circle", title: "Inside the bar" },
  { value_position: "above_bar", icon: "none", title: "Above the bar" },
] as const;
const items = [
  { label: "Rest time", value: { num: 3 }, icon: "🌙" },
  { label: "Daily activity", value: { num: 5 }, icon: "clock" },
];
const rgb = (hex: string) => "rgb(" + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ") + ")";

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Bar values and icons at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("draws the chosen value position and icon style in each direction", async ({ page, request }, info) => {
        const quote = await seedQuote(request, [{ name: "Begin" }, ...directions.map(direction => ({
          name: direction, parts: looks.map(({ title, value_position, icon }) => visual(direction + "_" + value_position, {
            kind: "bars", title, fill: { mode: "value", seconds: 1, show: "percent" },
            bars: { direction, value_position, icon, sort: "biggest_first", shares: true, items },
          })),
        }))]);
        const roles = { ...themes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" };
        const trackColor = scheme === "light" ? "#DBE3ED" : "#384857";
        const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
          name: `${quote.slug} ${scheme}`, roles, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        } }), "create the chart theme");
        await json(await request.patch(`${LG_API}/themes/${item.id}`, {
          data: { dyn: { visuals: { labels: roles.text, track: trackColor } } },
        }), "set the label and track colours");
        await useTheme(request, quote, item.id);
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);

        for (const [index, direction] of directions.entries()) {
          await page.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"] [data-lg-continue]`).click();
          const screen = page.locator(`[data-lg-section-id="${quote.screens[index + 1]!.public_id}"]`);
          for (const { title, value_position, icon } of looks) {
            const chart = screen.getByRole("img", { name: title, exact: true }).locator("[data-lg-dyn-bars]");
            const rows = chart.locator(":scope > div");
            await expect(rows).toHaveCount(2);
            await expect(chart).toHaveCSS("color", rgb(roles.text));
            for (const [i, label] of ["Daily activity", "Rest time"].entries()) {
              const row = rows.nth(i);
              await row.scrollIntoViewIfNeeded();
              await expect(row.getByText(label, { exact: true })).toBeVisible();
              const tip = row.locator("[data-lg-dyn-bar-position]");
              await expect(tip).toHaveText(i === 0 ? "62%" : "38%");
              const glyph = row.locator("[data-lg-dyn-bar-icon]");
              if (icon === "none") await expect(glyph).toHaveCount(0);
              else {
                await expect(glyph).toHaveAttribute("aria-hidden", "true");
                await expect(glyph).toHaveCSS("color", rgb(roles.text));
                if (i === 0) await expect(glyph.locator("svg path").first()).toBeVisible();
                else await expect(glyph).toHaveText("🌙");
                const besideWords = await glyph.evaluate(el => {
                  const glyph = el.getBoundingClientRect();
                  const words = el.nextElementSibling!.getBoundingClientRect();
                  return glyph.right <= words.left + 1 && glyph.top < words.bottom && glyph.bottom > words.top;
                });
                expect(besideWords).toBe(true);
                if (icon === "circle") {
                  await expect(glyph).toHaveCSS("border-radius", "50%");
                  await expect(glyph).toHaveCSS("background-color", rgb(trackColor));
                } else await expect(glyph).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
              }
              const boxes = await row.evaluate(el => {
                const track = Array.from(el.querySelectorAll("div")).find(node =>
                  node.style.backgroundColor && node.firstElementChild?.tagName === "DIV")!;
                const tip = el.querySelector("[data-lg-dyn-bar-position]")!;
                const box = (node: Element) => {
                  const { top, bottom, left, right, width, height } = node.getBoundingClientRect();
                  return { top, bottom, left, right, width, height };
                };
                return { row: box(el), tip: box(tip), track: box(track), fill: box(track.firstElementChild!),
                  gapBelowTip: parseFloat(getComputedStyle(tip).marginBlockEnd),
                  rowEndPadding: parseFloat(getComputedStyle(el).paddingInlineEnd) };
              });
              const { track, fill } = boxes;
              const value = boxes.tip;
              expect(direction === "up" ? fill.height / track.height : fill.width / track.width).toBeCloseTo(i ? 3 / 8 : 5 / 8, 2);
              expect(value.left).toBeGreaterThanOrEqual(boxes.row.left - 1);
              expect(value.right).toBeLessThanOrEqual(boxes.row.right + 1);
              if (value_position === "above_bar") {
                const top = direction === "up" ? fill.top : track.top;
                expect(Math.abs(top - value.bottom - boxes.gapBelowTip)).toBeLessThanOrEqual(1);
              } else if (value_position === "end_row") {
                expect(value.right).toBeCloseTo(boxes.row.right, 0);
                if (direction === "up") expect(value.top).toBeGreaterThanOrEqual(track.bottom - 1);
                else if (direction === "across") expect(value.bottom).toBeLessThanOrEqual(track.top + 1);
                else expect(value.left).toBeGreaterThanOrEqual(track.right - 1);
              } else {
                const inside = direction === "behind_label" ? track : fill;
                expect(value.top).toBeGreaterThanOrEqual(inside.top - 1);
                expect(value.bottom).toBeLessThanOrEqual(inside.bottom + 1);
                expect(value.left).toBeGreaterThanOrEqual(inside.left - 1);
                expect(value.right).toBeLessThanOrEqual(inside.right + 1);
                if (direction === "behind_label") expect(value.right).toBeCloseTo(track.right - boxes.rowEndPadding, 0);
              }
            }
          }
          await info.attach(`bars-${direction}-${scheme}-${width}`, { body: await screen.screenshot(), contentType: "image/png" });
        }
      });
    });
  }
}
