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

const palettes = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Behind-label bars at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("draws tracks under their labels and fills the headline from the picked count", async ({ page, request }, info) => {
        const labels = ["Less sleep during the working week", "Time for a walk"];
        const chart = visual("reasons", {
          kind: "bars", title: "Reasons", fill: { mode: "value", seconds: 1, show: "percent" },
          bars: { direction: "behind_label", shares: true, number_headline_follows: true, items: [
            { label: labels[0], value: { num: 38 } }, { label: labels[1], value: { num: 27 } },
            { label: "", value: { var: "answer:other_score" } },
          ] },
        });
        const input = { type: "NumberInputQuestion", question_id: "extra", question_key: "other_score",
          internal_field: "other_score", answer_type: "number", props: { label: "Another score" } };
        const quote = await seedQuote(request, [{ name: "Begin" }, { name: "Results", parts: [chart, input] }]);
        const { groups } = await json<{ groups: { items: { id: string; label: string }[] }[] }>(
          await request.get(`${LG_API}/dyn/variables?quote_id=${quote.quoteId}`), "load the value picker choices");
        const choice = groups.flatMap(group => group.items).find(item => item.label === "Reasons — shown total");
        expect(choice).toBeDefined();
        const headline = { type: "QuestionHeadline", question_id: "things", props: {
          text: "{{v:s1}} things to work on", dyn: { vars: { spans: { s1: { var: choice!.id } } } },
        } };
        const result = quote.screens[1]!;
        await json(await request.patch(`${LG_API}/sections/${result.public_id}`, { data: { content_json: { components: [
          headline, chart, input, { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
        ] } } }), "save the headline with the picked count");
        const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
          name: `${quote.slug} ${scheme}`, roles: { ...palettes[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
          typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        } }), "create the chart theme");
        await useTheme(request, quote, item.id);
        await page.goto(shellUrl(quote.host, quote.slug));
        await ready(page);
        await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
        const screen = page.locator(`[data-lg-section-id="${result.public_id}"]`);
        const rows = screen.locator('[data-lg-dyn-bars="behind_label"] > div');
        await expect(rows).toHaveCount(2);
        await expect(screen.getByRole("heading", { name: "2 things to work on" })).toBeVisible();
        for (const [i, row] of (await rows.all()).entries()) {
          await row.scrollIntoViewIfNeeded();
          const geometry = await row.evaluate(el => {
            const [label, track] = el.children;
            const box = el.getBoundingClientRect();
            const background = track!.getBoundingClientRect();
            const text = label!.getBoundingClientRect();
            const fill = track!.firstElementChild!.getBoundingClientRect();
            return {
              label: label!.textContent, width: background.width, height: background.height,
              rowWidth: box.width, rowHeight: box.height, fillHeight: fill.height, fraction: fill.width / background.width,
              behindText: document.elementFromPoint(text.left + 2, text.top + text.height / 2) === label,
              containsLabel: text.left >= background.left - 1 && text.right <= background.right + 1 &&
                text.top >= background.top - 1 && text.bottom <= background.bottom + 1,
            };
          });
          expect(geometry.label).toBe(labels[i]);
          expect(geometry.width).toBeCloseTo(geometry.rowWidth, 0);
          expect(geometry.height).toBeCloseTo(geometry.rowHeight, 0);
          expect(geometry.fillHeight).toBeCloseTo(geometry.rowHeight, 0);
          expect(geometry.containsLabel && geometry.behindText).toBe(true);
          expect(geometry.fraction).toBeCloseTo([38 / 65, 27 / 65][i]!, 2);
        }
        await info.attach(`part-bars-chart-${width}-${scheme}`, { body: await screen.screenshot(), contentType: "image/png" });
        await screen.locator('input[data-question-id="extra"]').fill("16");
        await expect(rows).toHaveCount(3);
        await expect(screen.getByRole("heading", { name: "3 things to work on" })).toBeVisible();
      });
    });
  }
}
