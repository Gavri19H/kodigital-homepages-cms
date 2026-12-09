import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator } from "@playwright/test";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { EffectiveFunnelDesign } from "../src/public/leadgen/designs/theme";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import type { StudioNode } from "./leadgen-e-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 120_000 });

const recording = "/Users/guyhaikov/a2z-workspaces/kodigital-homepages-cms-dynfunnel-evidence/B/walkfit/check/config.json";
interface RecordedPart extends StudioNode {
  choices?: { value: string; label: string }[];
  dyn?: Record<string, unknown>;
}
type Scheme = "light" | "dark";
type Layout = "default" | "card";

function readWalkGoal() {
  const config: {
    sections: { headline: string; components: RecordedPart[] }[];
    design_tokens: EffectiveFunnelDesign;
  } = JSON.parse(readFileSync(recording, "utf8"));
  for (const section of config.sections) {
    const goal = section.components.find(part =>
      part.type === "ButtonAnswerGroup" && /\bgoal\b/i.test(String(part.props?.label)));
    if (!goal) continue;
    if (goal.choices?.length !== 4) throw new Error(`Expected four recorded choices for ${goal.question_id}`);
    // The public config projects props.dyn onto the part and derives client_validation.
    const { dyn, client_validation: _validation, ...part } = goal;
    const control = { ...part, question_id: "q_control_goal", internal_field: "control_weight_goal",
      props: { ...part.props, dyn } };
    // Subtitles is a valid pre-A23 setting. None of these four choices has one.
    // This lets the same seed reach the visitor page on a1019481.
    const question = { ...part, props: { ...part.props, dyn: { ...dyn, choice_look: { subtitles: true, look: "list_circles" } } } };
    return { headline: section.headline, question, control, choices: goal.choices, dark: config.design_tokens };
  }
  throw new Error(`Walk goal ButtonAnswerGroup missing from ${recording}`);
}

async function seed(request: APIRequestContext, layout: Layout, scheme: Scheme) {
  const walk = readWalkGoal();
  // Button-mode screens keep a pick visible while the keyboard and paint are measured.
  const quote = await seedQuote(request, [
    { name: walk.headline, parts: [
      { type: "QuestionHeadline", question_id: "q_bound_headline", bind: "section_headline" }, walk.question,
    ] },
    { name: "Weight goal control", parts: [walk.control] },
  ]);
  const { page, color } = scheme === "dark" ? walk.dark : defaultFunnelDesign;
  if (layout === "card" || scheme === "dark") {
    const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
      name: `${quote.slug} ${layout} ${scheme}`,
      roles: { brand_primary: color.primary, card: color.card, page_bg: page.backgroundColor,
        text: page.textColor, accent: color.accent, success: color.success, error: color.error },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      ...(layout === "card" && { button_style: { layout: "card", selected: "mark" } }),
    } }), "create walk goal theme");
    await useTheme(request, quote, item.id);
  }
  const brandRgb = color.primary.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ");
  return { quote, walk, brand: color.primary, fill: `rgb(${brandRgb})` };
}

function measureRow(answer: Locator, label: string) {
  return answer.evaluate((button, label) => {
    const row = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    const circle = getComputedStyle(button, "::before");
    // Measure the label's ink for both a bare text node and a card title.
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    let text = walker.nextNode();
    while (text && text.textContent?.trim() !== label) text = walker.nextNode();
    if (!text) throw new Error(`Missing answer text: ${label}`);
    const range = document.createRange();
    range.selectNodeContents(text);
    const ink = range.getBoundingClientRect();
    const titleStyle = getComputedStyle(text.parentElement!);
    const width = parseFloat(circle.width);
    return {
      content: circle.content, visibility: circle.visibility, display: circle.display, opacity: Number(circle.opacity),
      radius: circle.borderTopLeftRadius,
      border: parseFloat(circle.borderLeftWidth), borderColor: circle.borderLeftColor, fill: circle.backgroundColor,
      width, height: parseFloat(circle.height), textAlign: titleStyle.textAlign,
      // A real leading marker puts the left edge of the ink exactly one circle and one gap into the content box.
      labelOffset: ink.left - row.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft),
      expectedOffset: width + parseFloat(style.columnGap),
      lineHeight: parseFloat(titleStyle.lineHeight) || ink.height, lines: range.getClientRects().length,
      padding: style.padding, verticalPadding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
      left: row.left, right: row.right, top: row.top, bottom: row.bottom, rowHeight: row.height,
    };
  }, label);
}

for (const layout of ["default", "card"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`A23 walk goal, ${layout} layout, ${scheme}`, () => {
      let seeded: Awaited<ReturnType<typeof seed>>;
      test.beforeAll(async ({ request }) => { seeded = await seed(request, layout, scheme); });
      for (const width of [390, 1280]) {
        test.describe(`${width}px`, () => {
          test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
            userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
          test("draws compact radio rows and fills the keyboard-selected circle", async ({ page }, info) => {
            const { quote, walk, brand, fill } = seeded;
            const url = new URL(shellUrl(quote.host, quote.slug));
            await page.route("**/*", route => [url.origin, ORIGIN].includes(new URL(route.request().url()).origin)
              ? route.continue() : route.abort());
            expect((await page.goto(url.href))?.ok()).toBe(true);
            await ready(page);
            await expect(page.locator("#lg-funnel-root")).toHaveCSS("--lg-primary", new RegExp(brand, "i"));
            await expect(page.locator("style#lg-dyn-l2-choice")).toBeAttached();

            const screen = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
            const group = screen.getByRole("radiogroup");
            await expect(group).toHaveAttribute("data-question-id", walk.question.question_id);
            const answers = group.getByRole("radio");
            await expect(answers).toHaveCount(4);
            await expect(group.locator("button.lg-tscard > .lg-tscard-title")).toHaveCount(layout === "card" ? 4 : 0);
            const area = (await group.boundingBox())!;
            let bottom = area.y;
            const paddings: string[] = [];
            for (const [i, choice] of walk.choices.entries()) {
              const answer = answers.nth(i);
              await expect(answer).toHaveAccessibleName(choice.label);
              await expect(answer).toHaveAttribute("data-lg-choice", choice.value);
              const row = await measureRow(answer, choice.label);
              expect(row.content).toBe('""');
              expect(row.visibility).toBe("visible");
              expect(row.display).not.toBe("none");
              expect(row.opacity).toBeGreaterThan(0);
              expect(row.width).toBeGreaterThan(0);
              expect(row.height).toBe(row.width);
              expect(row.radius).toBe("50%");
              expect(row.border).toBeGreaterThan(0);
              expect(row.borderColor).not.toBe("rgba(0, 0, 0, 0)");
              expect(row.fill).toBe("rgba(0, 0, 0, 0)");
              expect(["left", "start"]).toContain(row.textAlign);
              expect(Math.abs(row.labelOffset - row.expectedOffset)).toBeLessThanOrEqual(2);
              expect(row.lines).toBe(1);
              expect(row.rowHeight).toBeLessThanOrEqual(2 * row.lineHeight + row.verticalPadding);
              expect(Math.abs(row.left - area.x)).toBeLessThanOrEqual(1);
              expect(Math.abs(row.right - area.x - area.width)).toBeLessThanOrEqual(1);
              expect(row.top).toBeGreaterThanOrEqual(bottom - 1);
              bottom = row.bottom;
              paddings.push(row.padding);
            }
            await expect(group).toHaveAttribute("data-l2-look", "list_circles");
            const shot = `a23-walk-goal-${layout}-${scheme}-${width}`;
            await info.attach(`${shot}-rest`, { body: await page.screenshot(), contentType: "image/png" });
            await answers.first().focus();
            for (let i = 0; i < walk.choices.length; i++) {
              if (i > 0) await page.keyboard.press("Tab");
              const answer = answers.nth(i);
              await expect(answer).toBeFocused();
              await page.keyboard.press("Space");
              await expect(answer).toBeChecked();
              await expect(answer).toHaveClass(/\blg-selected\b/);
              if (layout === "card") await expect(answer.locator(".lg-check-badge")).toBeHidden();
              const fills = await answers.evaluateAll(rows => rows.map(row => getComputedStyle(row, "::before").backgroundColor));
              expect(fills).toEqual(walk.choices.map((_, index) => index === i ? fill : "rgba(0, 0, 0, 0)"));
            }
            await info.attach(`${shot}-picked`, { body: await page.screenshot(), contentType: "image/png" });

            await screen.locator("[data-lg-continue]").click();
            const control = page.locator(`[data-question-id="${walk.control.question_id}"]`);
            await expect(control).toBeVisible();
            await expect(control).not.toHaveAttribute("data-l2-look", /.*/);
            const ordinary = control.getByRole("radio");
            await expect(ordinary).toHaveCount(4);
            expect(await ordinary.evaluateAll(rows => rows.map(row => getComputedStyle(row).padding))).toEqual(paddings);
            for (const answer of await ordinary.all()) {
              expect(["none", "normal"]).toContain(await answer.evaluate(row => getComputedStyle(row, "::before").content));
            }
          });
        });
      }
    });
  }
}
