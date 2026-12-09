import { expect, test, type Locator } from "@playwright/test";
import { contrastRatioAA } from "../src/public/leadgen/designs/theme";
import { activityQuestion, seedQuote, type SeededQuote } from "./dyn-l6-seed";
import { json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, userAgent: REAL_CHROME_UA, reducedMotion: "reduce", serviceWorkers: "block",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});

const themes = [
  { name: "A1 Light", page: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36",
    brand: "#1B5FD6", accent: "#E86A10", extra: {}, answerFill: "#E8EEF4", footerFill: "#E8EEF4" },
  { name: "A1 Dark", page: "#1C1F2F", card: "#383A4B", text: "#FFFFFF",
    brand: "#A00101", accent: "#389150", extra: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
    answerFill: "#1C1F2F", footerFill: "#1C1F2F" },
] as const;

function rgb(hex: string) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${channels.join(", ")})`;
}

async function expectTextAA(node: Locator) {
  await expect(node).toBeVisible();
  const { ink, background, label } = await node.evaluate(el => {
    // The matrix uses opaque, flat surfaces. Follow transparent text wrappers
    // up to the element that paints the background behind this specific label.
    function hex(css: string): string {
      const channels = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(css);
      if (!channels) throw new Error(`Expected an opaque sRGB colour, got ${css}`);
      return "#" + channels.slice(1).map(v => Number(v).toString(16).padStart(2, "0")).join("");
    }
    for (let surface: Element | null = el; surface; surface = surface.parentElement) {
      const css = getComputedStyle(surface);
      if (css.backgroundImage !== "none") throw new Error(`Unexpected background image on ${surface.className}`);
      if (css.backgroundColor !== "rgba(0, 0, 0, 0)" && css.backgroundColor !== "transparent") {
        return { ink: hex(getComputedStyle(el).color), background: hex(css.backgroundColor), label: el.textContent?.trim() };
      }
    }
    throw new Error(`No painted background for ${el.textContent}`);
  });
  expect(contrastRatioAA(ink, background), `${label}: ${ink} on ${background}`).toMatchObject({ passes: true });
}

for (const theme of themes) {
  test.describe(theme.name, () => {
    let quote: SeededQuote;
    test.beforeAll(async ({ request }) => {
      quote = await seedQuote(request, [
        { name: "Choose an activity", parts: [
          { type: "QuestionHeadline", question_id: "title", props: { text: "Choose an activity" } },
          { type: "Subheadline", question_id: "subtitle", props: { text: "Pick one to continue" } },
          activityQuestion,
          { type: "CardPanel", question_id: "panel", children: [
            { type: "TextBlock", question_id: "panel_title", props: { role: "heading", text: "Your options" } },
            { type: "TextBlock", question_id: "panel_body", props: { role: "body", text: "Choose what works for you." } },
          ] },
        ] },
        { name: "Choose interests", parts: [{
          type: "MultiChoiceCardGroup", question_id: "interests", internal_field: "interests", answer_type: "array",
          choices: [{ label: "Walking", value: "walk", analytics_id: "walk" },
            { label: "Cycling", value: "cycle", analytics_id: "cycle" }],
        }] },
      ]);
      const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, {
        data: {
          name: `${theme.name} ${quote.slug}`,
          roles: { brand_primary: theme.brand, accent: theme.accent, page_bg: theme.page, card: theme.card,
            text: theme.text, success: "#0E7C3A", error: "#B23A2C" },
          extra_roles: theme.extra,
          typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        },
      }), "save the A1 theme");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/theme`, {
        data: { theme_json: { theme_id: item.id } },
      }), "assign the saved theme");
      await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, {
        data: { frame_config_json: {
          version: 1, template: "centered", progress: { style: "bar", color_role: "brand_primary" },
          footer: { enabled: true, show_on: "all", description: "Activity guide", trust_text: "Member support",
            links_source: "manual", links: [{ label: "Privacy", href: "/privacy" }] },
        } },
      }), "save the frame footer and progress bar");
    });

    for (const width of [390, 1280]) {
      test(`public part contrast at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const response = await page.goto(shellUrl(quote.host, quote.slug));
        expect(response?.ok()).toBe(true);
        await ready(page);
        await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quoteId);

        const first = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
        await expectTextAA(first.locator(".lg-headline"));
        await expectTextAA(first.locator(".lg-subheadline"));
        const panel = first.locator(".lg-card-panel");
        await expect(panel).toHaveCSS("background-color", rgb(theme.card));
        await expectTextAA(panel.locator(".lg-text-heading"));
        await expectTextAA(panel.locator(".lg-text-body"));

        const answer = first.getByRole("radio", { name: "Walk", exact: true });
        await answer.click();
        await expect(answer).toHaveAttribute("aria-checked", "true");
        await expect(answer).toHaveCSS("background-color", rgb(theme.answerFill));
        await expectTextAA(answer);

        const footer = page.locator('[data-frame-region="footer"] .lg-footerbar');
        await expect(footer).toHaveCSS("background-color", rgb(theme.footerFill));
        for (const selector of [".lg-footerbar-trust-item", ".lg-footerbar-legal", ".lg-footerbar-link"]) {
          await expectTextAA(footer.locator(selector));
        }
        const progress = page.locator('[data-frame-region="progress"]');
        await expect(progress.locator(".lg-progress-track")).toHaveCSS("background-color", rgb("#D2D9E5"));
        await expect(progress.locator(".lg-progress-fill")).toHaveCSS("background-color", rgb(theme.brand));

        await first.locator("[data-lg-continue]").click();
        const card = page.getByRole("checkbox", { name: "Walking", exact: true });
        await expect(card).toHaveCSS("background-color", rgb(theme.card));
        await expectTextAA(card.locator(".lg-card-title"));
        await card.click();
        await expect(card).toHaveAttribute("aria-checked", "true");
        await expect(card).toHaveCSS("background-color", rgb(theme.answerFill));
        await expectTextAA(card.locator(".lg-card-title"));
      });
    }
  });
}
