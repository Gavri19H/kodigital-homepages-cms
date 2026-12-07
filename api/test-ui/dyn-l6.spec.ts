import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import {
  activityQuestion, currentWeight, goalWeight, lineProps, seedQuote, seedTheme, setProgress,
  useTheme, visual, weightScreen, type SeededQuote,
} from "./dyn-l6-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { LG_API, ORIGIN, REAL_CHROME_UA, ready, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";
import { canvasRender, openInspectorTab, openStudioEdit, saveStudioAwaitOk } from "./leadgen-rework-acceptance-helpers-b";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  baseURL: ORIGIN, userAgent: REAL_CHROME_UA, serviceWorkers: "block",
  contextOptions: { reducedMotion: "no-preference" },
});
test.describe.configure({ timeout: 60_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const visualHost = '[data-lg-dyn="Visual"]';
const section = (page: Page, screen: Created) => page.locator(`[data-lg-section-id="${screen.public_id}"]`);
const chart = (page: Page, screen: Created) => section(page, screen).locator(visualHost);

// The visitor page is publicly cacheable (max-age=300). Every visit after a
// save or a theme change must reach the Worker, so each visit is cache-busted.
let visits = 0;
async function openVisitor(page: Page, quote: SeededQuote) {
  const response = await page.goto(shellUrl(quote.host, quote.slug, `?_cb=${Date.now()}-${++visits}`));
  expect(response?.ok()).toBe(true);
  await ready(page);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quoteId);
  await expect(section(page, quote.screens[0]!)).toBeVisible();
}

async function nextScreen(page: Page, target: Created, pausedClock = false) {
  await page.locator("[data-lg-section]:visible [data-lg-continue]").click();
  // The screen change waits on the engine's next frame (two while its startup
  // is still settling). A paused clock must supply them, one frame at a time.
  if (pausedClock) {
    await expect.poll(async () => {
      if (!await section(page, target).isVisible()) await page.clock.runFor(16);
      return section(page, target).isVisible();
    }).toBe(true);
  }
  await expect(section(page, target)).toBeVisible();
}

async function evidence(page: Page, testInfo: TestInfo, name: string) {
  await testInfo.attach(name, { body: await page.screenshot(), contentType: "image/png" });
  const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(widths.document, `horizontal overflow in ${name}`).toBeLessThanOrEqual(widths.viewport);
}

const rgb = (hex: string) => `rgb(${hex.slice(1).match(/../g)!.map(pair => parseInt(pair, 16)).join(", ")})`;

// These fixtures have unequal endpoints. A stroked path joining them is
// distinguishable from horizontal axes, vertical ticks and closed area fills.
function plottedLine(host: Locator) {
  return host.locator("svg path[d]").evaluateAll(paths => {
    for (const path of paths) {
      if (!(path instanceof SVGPathElement) || path.closest("defs")) continue;
      const stroke = getComputedStyle(path).stroke;
      const matrix = path.getScreenCTM();
      if (stroke === "none" || !matrix || !path.getTotalLength()) continue;
      const first = path.getPointAtLength(0);
      const last = path.getPointAtLength(path.getTotalLength());
      if (first.x === last.x || first.y === last.y) continue;
      const end = last.matrixTransform(matrix);
      const dots = path.ownerSVGElement!.querySelectorAll("circle, ellipse");
      const dot = Array.from(dots, el => el.getBoundingClientRect()).find(box =>
        box.left <= end.x && end.x <= box.right && box.top <= end.y && end.y <= box.bottom);
      return { d: path.getAttribute("d"), stroke, endLeft: dot?.left ?? end.x, endRight: dot?.right ?? end.x };
    }
    return null;
  });
}

async function expectStroke(host: Locator, hex: string) {
  await expect(host).toBeVisible();
  await expect.poll(async () => (await plottedLine(host))?.stroke).toBe(rgb(hex));
}

async function expectSvgDrawing(host: Locator) {
  // The drawing viewport. A line also renders an unscaled text overlay svg
  // (no viewBox, labels only) beside its stretched plot.
  const svg = host.locator("svg[viewBox]");
  await expect(svg).toBeVisible();
  await expect.poll(() => svg.evaluate(root => Array.from(root.querySelectorAll("*")).some(el => {
    if (!(el instanceof SVGGeometryElement) || el.closest("defs") || el.getTotalLength() <= 0) return false;
    const box = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && css.visibility === "visible" && Number(css.opacity) > 0
      && (css.stroke !== "none" || css.fill !== "none");
  }))).toBe(true);
}

// Read the painted tracks and fills. A progress label or ARIA value alone
// cannot establish the number of bars or their actual rendered widths.
function barFractions(region: Locator, trackHex: string) {
  return region.evaluate((root, trackColor) => {
    const tracks = Array.from(root.querySelectorAll("*")).filter(el =>
      getComputedStyle(el).backgroundColor === trackColor && el.getBoundingClientRect().height > 0);
    return tracks.map(track => {
      const fill = Array.from(track.querySelectorAll("*")).find(el => {
        const bg = getComputedStyle(el).backgroundColor;
        return bg !== trackColor && bg !== "rgba(0, 0, 0, 0)" && el.getBoundingClientRect().height > 0;
      });
      const width = track.getBoundingClientRect().width;
      return width > 0 ? (fill?.getBoundingClientRect().width ?? 0) / width : null;
    });
  }, rgb(trackHex));
}

async function pickBound(page: Page, bound: string, answerLabel: string) {
  const inspector = page.locator("#lg-studio-inspector");
  const field = inspector.getByText(bound, { exact: true });
  const row = field.locator("xpath=ancestor-or-self::*[.//button[@data-dyn-var-target]][1]");
  await row.getByRole("button", { name: "+ Variable", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Insert a variable" });
  // The shared picker names each answer with its sample value ("Current weight · 1").
  const label = answerLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await dialog.getByRole("group", { name: "Answers" }).getByRole("button", { name: new RegExp(`^${label}(?: \u00b7 .*)?$`) }).click();
  await expect(dialog).toBeHidden();
}

const viewports = [{ width: 375, height: 812 }, { width: 1280, height: 800 }];
for (const [viewportIndex, viewport] of viewports.entries()) {
  const size = `${viewport.width}×${viewport.height}`;
  test.describe(() => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize(viewport); });
    test.afterEach(async ({ page }, testInfo) => { await evidence(page, testInfo, "result"); });

    test(`TH-03 saving a Visuals line colour changes the visitor's stroke (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [{ name: "Projection", parts: [visual("trend", lineProps)] }, { name: "Next" }]);
      const theme = await seedTheme(request, "#275493");
      await useTheme(request, quote, theme.id);
      await openVisitor(page, quote);
      const host = chart(page, quote.screens[0]!);
      await expectStroke(host, theme.visuals.line);

      const admin = await page.context().newPage();
      await admin.setViewportSize(viewport);
      await admin.goto(`/admin/leadgen/themes?theme=${theme.id}`);
      await admin.getByRole("tab", { name: "Visuals", exact: true }).click();
      const form = admin.locator('form[data-tm-dyn="visuals"]');
      await form.locator('select[name="line"]').selectOption("accent");
      await evidence(admin, testInfo, "line-colour");
      const [saved] = await Promise.all([
        admin.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === `${LG_API}/themes/${theme.id}`),
        form.getByRole("button", { name: "Save", exact: true }).click(),
      ]);
      expect(saved.ok()).toBe(true);
      await admin.close();
      await openVisitor(page, quote);
      await expectStroke(host, theme.roles.accent);
    });

    test(`VA-05 chart values picked in Studio label the visitor's endpoints (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [
        weightScreen(currentWeight), weightScreen(goalWeight), { name: "Projection", parts: [visual("projection", lineProps)] },
      ]);
      const result = quote.screens[2]!;
      await openStudioEdit(page, result.public_id);
      await page.getByRole("combobox", { name: "Quote", exact: true }).selectOption(quote.quoteId);
      await canvasRender(page).locator(visualHost).click();
      await openInspectorTab(page, "content");
      await pickBound(page, "Starts at", currentWeight.label);
      await pickBound(page, "Ends at", goalWeight.label);
      await evidence(page, testInfo, "picked-weights");
      await saveStudioAwaitOk(page, result.public_id);
      const saved = await fetchSectionDetail(request, result.public_id);
      expect(saved.content_json.components.find(n => n.type === "Visual")?.props).toMatchObject({
        start: { var: `answer:${currentWeight.key}` }, end: { var: `answer:${goalWeight.key}` },
      });

      await openVisitor(page, quote);
      await section(page, quote.screens[0]!).getByRole("textbox", { name: currentWeight.label }).fill(String(currentWeight.value));
      await nextScreen(page, quote.screens[1]!);
      await section(page, quote.screens[1]!).getByRole("textbox", { name: goalWeight.label }).fill(String(goalWeight.value));
      await nextScreen(page, result);
      const labels = chart(page, result).locator("svg text").filter({ hasText: /^\s*-?\d+(?:\.\d+)?\s*$/ });
      await expect.poll(() => labels.evaluateAll(nodes => nodes.filter(el => {
        const box = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        return box.width > 0 && box.height > 0 && css.visibility === "visible" && Number(css.opacity) > 0;
      }).sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
        .map(el => el.textContent?.trim()))).toEqual([String(currentWeight.value), String(goalWeight.value)]);
    });

    test(`VI-01 all five Visual kinds draw and the visitor's answer lights the cycle (${size})`, async ({ page, request }, testInfo) => {
      const items = [
        { label: "Time", value: { num: 30 } }, { label: "Energy", value: { num: 18 } }, { label: "Weather", value: { num: 12 } },
      ];
      const zones = [{ upto: 18.5, label: "Low" }, { upto: 25, label: "Middle" }, { upto: 40, label: "High" }];
      const scale = { you_label: "You", zones };
      const marker = { num: 28.4 };
      const nodes = [
        { label: "Start", lit: { always: true } },
        ...activityQuestion.choices.map(choice => ({
          label: choice.label, lit: { var: `answer:${activityQuestion.question_key}`, op: "eq", value: choice.value },
        })),
      ];
      const screens = [
        { name: "Line", parts: [visual("line", { ...lineProps, line: {
          ...lineProps.line, from_date: { num: Date.UTC(2026, 11, 1) }, to_date: { num: Date.UTC(2027, 2, 1) },
          area: true, gradient: true, labels: "every",
        } })] },
        { name: "Bars", parts: [visual("bars", { kind: "bars", bars: { direction: "across", items, shares: true } })] },
        { name: "Scale", parts: [visual("scale", { kind: "scale", start: marker, min: { num: 15 }, max: { num: 40 }, scale })] },
        { name: "Ring", parts: [visual("ring", { kind: "ring", end: { num: 7500 }, max: { num: 10000 } })] },
        { name: "Cycle", parts: [visual("cycle", { kind: "cycle", cycle: { nodes, reveal: "all" } })] },
      ];
      const quote = await seedQuote(request, [{ name: "Your activity", parts: [activityQuestion] }, ...screens]);
      const theme = await seedTheme(request, "#2e658a");
      await useTheme(request, quote, theme.id);
      await openVisitor(page, quote);
      // The two viewports exercise opposite answers on the same cycle.
      const answer = activityQuestion.choices[viewportIndex]!;
      await section(page, quote.screens[0]!).getByRole("radio", { name: answer.label, exact: true }).click();
      for (const screen of quote.screens.slice(1)) {
        await nextScreen(page, screen);
        const host = chart(page, screen);
        await expect(host).toBeVisible();
        if (screen.name === "Bars") {
          for (const item of items) await expect(host.getByText(item.label, { exact: true })).toBeVisible();
          const sum = items.reduce((total, item) => total + item.value.num, 0);
          await expect.poll(() => barFractions(host, theme.visuals.track)).toEqual(
            items.map(item => expect.closeTo(item.value.num / sum, 2)),
          );
        } else if (screen.name === "Scale") {
          for (const zone of zones) await expect(host.getByText(zone.label, { exact: true })).toBeVisible();
          await expect(host.getByText(`${scale.you_label} ${marker.num}`, { exact: true })).toBeVisible();
          await expect.poll(() => host.locator("*").evaluateAll(els => els.some(el => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.height > 0 && getComputedStyle(el).backgroundImage.includes("gradient");
          }))).toBe(true);
        } else {
          await expectSvgDrawing(host);
        }
        if (screen.name === "Cycle") {
          for (const node of nodes) await expect(host.getByText(node.label, { exact: true })).toBeVisible();
          const expected = nodes.filter(n => "always" in n.lit || n.lit.value === answer.value).map(n => n.label).sort();
          await expect.poll(() => host.locator("*").evaluateAll((els, highlight) => els.filter(el => {
            const css = getComputedStyle(el);
            return css.borderTopColor === highlight && parseFloat(css.borderTopWidth) > 0 && el.getBoundingClientRect().width > 0;
          }).map(el => el.textContent?.trim()).sort(), rgb(theme.visuals.highlight))).toEqual(expected);
        }
        await evidence(page, testInfo, screen.name);
      }
    });

    test(`VI-02 a timed ring counts up, rotates every message, and finishes once (${size})`, async ({ page, request }) => {
      const fill = { mode: "time", seconds: 3, show: "percent", messages: ["Reading your answers", "Building your plan", "Finishing up"] };
      const ring = visual("loading_ring", { kind: "ring", fill });
      const quote = await seedQuote(request, [{ name: "Begin" }, { name: "Loading", parts: [ring] }]);
      const loading = quote.screens[1]!;
      await page.clock.install();
      await openVisitor(page, quote);
      const host = chart(page, loading);
      await expect(host).toBeHidden();
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
      type RingEvent = { fromHost: boolean; bubbles: boolean; part: string; section: string };
      const events = await page.evaluateHandle((): RingEvent[] => []);
      await page.evaluate(({ name, id, selector, events }) => {
        const screen = document.querySelector(`[data-lg-section-id="${id}"]`)!;
        screen.addEventListener(name, event => {
          const detail = (event as CustomEvent).detail;
          events.push({
            fromHost: event.target === screen.querySelector(selector), bubbles: event.bubbles,
            part: detail?.part, section: detail?.section,
          });
        });
      }, { name: EVENT_VISUAL_FINISHED, id: loading.public_id, selector: visualHost, events });
      await nextScreen(page, loading, true);
      const count = host.locator("[data-lg-dyn-count]");
      const message = host.locator("[data-lg-dyn-message]");
      const duration = fill.seconds * 1000;
      const interval = duration / fill.messages.length;
      const fullPercent = new Intl.NumberFormat("en", { style: "percent" }).format(1);
      let previous = 0;
      // Sample the middle of each message's time slot, away from frame boundaries.
      for (const [index, text] of fill.messages.entries()) {
        await page.clock.runFor(index === 0 ? interval / 2 : interval);
        await expect(message).toBeVisible();
        await expect(message).toHaveText(text);
        await expect(count).toBeVisible();
        await expect(count).toHaveText(/^\d+%$/);
        const percentage = parseInt((await count.textContent())!, 10);
        expect(percentage).toBeGreaterThan(previous);
        expect(percentage).toBeLessThan(parseInt(fullPercent, 10));
        previous = percentage;
        expect(await events.jsonValue()).toEqual([]);
      }
      // Include one more animation frame after the duration, then a whole
      // additional duration to catch a restarted timer or a repeat dispatch.
      await page.clock.runFor(interval / 2 + 32);
      await expect(count).toHaveText(fullPercent);
      const expected = [{ fromHost: true, bubbles: true, part: ring.question_id, section: loading.public_id }];
      expect(await events.jsonValue()).toEqual(expected);
      await page.clock.runFor(duration);
      expect(await events.jsonValue()).toEqual(expected);
    });

    test(`VI-03 switching the variant theme recolours the same line path (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [{ name: "Projection", parts: [visual("forecast", lineProps)] }, { name: "Next" }]);
      const first = await seedTheme(request, "#2b5693");
      const second = await seedTheme(request, "#b34558");
      const host = chart(page, quote.screens[0]!);
      await useTheme(request, quote, first.id);
      await openVisitor(page, quote);
      await expectStroke(host, first.visuals.line);
      const before = (await plottedLine(host))!;
      await evidence(page, testInfo, "first-theme");
      await useTheme(request, quote, second.id);
      await openVisitor(page, quote);
      await expectStroke(host, second.visuals.line);
      const after = (await plottedLine(host))!;
      expect(after.stroke).not.toBe(before.stroke);
      expect(after.d).toBe(before.d);
    });

    test(`VI-04 counter and bar show the second non-popup screen's share (${size})`, async ({ page, request }) => {
      const quote = await seedQuote(request, [
        { name: "Welcome" }, { name: "About you" }, { name: "Your plan" }, { name: "Extra details", display_mode: "popup" },
      ]);
      const theme = await seedTheme(request, "#325986");
      await useTheme(request, quote, theme.id);
      const screens = quote.screens.filter(s => s.display_mode !== "popup");
      await setProgress(request, quote, "dyn_counter", {
        segments: [{ label: "Progress", screens: screens.map(s => s.public_id) }], hide_on: [], hide_unmapped: false,
      });
      await openVisitor(page, quote);
      const target = screens[1]!;
      await nextScreen(page, target);
      const current = screens.indexOf(target) + 1;
      const region = page.locator('[data-lg-dyn-progress="dyn_counter"]');
      const counter = region.locator("[data-lg-dyn-counter]");
      await expect(counter).toBeVisible();
      await expect(counter).toHaveText(`${current} / ${screens.length}`);
      await expect.poll(() => barFractions(region, theme.visuals.track)).toEqual([expect.closeTo(current / screens.length, 2)]);
    });

    test(`VI-05 labelled progress fills mapped segments and hides on the chosen screen (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [
        { name: "Welcome" }, { name: "Measurements" }, { name: "Goals" }, { name: "Schedule" },
      ]);
      const ids = quote.screens.map(s => s.public_id);
      const segments = [
        { label: "About you", screens: ids.slice(0, 1) }, { label: "Your body", screens: ids.slice(1, 3) },
        { label: "Your plan", screens: ids.slice(3) },
      ];
      const hidden = quote.screens[2]!;
      const theme = await seedTheme(request, "#285d97");
      await useTheme(request, quote, theme.id);
      await setProgress(request, quote, "dyn_sections", { segments, hide_on: [hidden.public_id], hide_unmapped: true });
      await openVisitor(page, quote);
      const header = page.locator('[data-frame-region="progress"]');
      const region = header.locator('[data-lg-dyn-progress="dyn_sections"]');
      const drawn = region.locator("[data-lg-dyn-seg]");
      async function checkOtherSegments(current: Created) {
        const completed = ids.slice(0, ids.indexOf(current.public_id));
        for (const [i, segment] of segments.entries()) {
          if (segment.screens.includes(current.public_id)) continue;
          const fraction = segment.screens.filter(id => completed.includes(id)).length / segment.screens.length;
          await expect.poll(() => barFractions(drawn.nth(i), theme.visuals.track)).toEqual([expect.closeTo(fraction, 2)]);
        }
      }
      await expect(drawn).toHaveCount(segments.length);
      for (const [i, segment] of segments.entries()) {
        await expect(drawn.nth(i).getByText(segment.label, { exact: true })).toBeVisible();
      }
      await checkOtherSegments(quote.screens[0]!);
      await nextScreen(page, quote.screens[1]!);
      await checkOtherSegments(quote.screens[1]!);
      await evidence(page, testInfo, "first-segment-complete");
      await nextScreen(page, hidden);
      await expect(header).toBeHidden();
      await evidence(page, testInfo, "chosen-screen");
      await nextScreen(page, quote.screens[3]!);
      await expect(region).toBeVisible();
      await checkOtherSegments(quote.screens[3]!);
    });

    test(`VI-06 the goal callout overlaps the line endpoint beside the maintain zone (${size})`, async ({ page, request }) => {
      const zone = { after: "end", label: "Maintain weight" };
      const callout = { point: "end", text: "Goal {{v:g}} kg" };
      const goal = { var: `answer:${goalWeight.key}` };
      const quote = await seedQuote(request, [weightScreen(goalWeight), { name: "Your projection", parts: [
        visual("goal_line", { ...lineProps, end: goal, line: { ...lineProps.line, zone, callout }, dyn: { vars: { spans: { g: goal } } } }),
      ] }]);
      await openVisitor(page, quote);
      await section(page, quote.screens[0]!).getByRole("textbox", { name: goalWeight.label }).fill(String(goalWeight.value));
      await nextScreen(page, quote.screens[1]!);
      const host = chart(page, quote.screens[1]!);
      await expect(host.getByText(zone.label, { exact: true })).toBeVisible();
      const bubble = host.getByText(callout.text.replace("{{v:g}}", String(goalWeight.value)), { exact: true });
      await expect(bubble).toBeVisible();
      await expect.poll(async () => {
        const point = await plottedLine(host);
        const box = await bubble.boundingBox();
        return point !== null && box !== null && box.x <= point.endRight && point.endLeft <= box.x + box.width;
      }).toBe(true);
    });

    test(`DR-01 L6 a Visual's design override survives a theme change beside an inherited line (${size})`, async ({ page, request }, testInfo) => {
      const override = { featureColor: "accent" } as const;
      const quote = await seedQuote(request, [{ name: "Comparisons", parts: [
        visual("inherited", lineProps), visual("overridden", lineProps, override),
      ] }, { name: "Next" }]);
      const first = await seedTheme(request, "#235480");
      const second = await seedTheme(request, "#30844a");
      const lines = chart(page, quote.screens[0]!);
      for (const theme of [first, second]) {
        await useTheme(request, quote, theme.id);
        await openVisitor(page, quote);
        await expect(lines).toHaveCount(quote.screens[0]!.parts!.length);
        await expectStroke(lines.nth(0), theme.visuals.line);
        await expectStroke(lines.nth(1), theme.roles[override.featureColor]);
        if (theme === first) await evidence(page, testInfo, "before-theme-change");
      }
    });

    test(`DR-02 L6 inserting the Visual tile from Dynamic adds a Visual part (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [{ name: "Build a chart", parts: [
        { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Your plan" } },
      ] }, { name: "Next" }]);
      const screen = quote.screens[0]!;
      await openStudioEdit(page, screen.public_id);
      const canvas = canvasRender(page).locator(visualHost);
      await expect(canvas).toHaveCount(0);
      const group = page.locator('[data-library-group="dynamic"]');
      const heading = group.locator("[data-library-group-toggle]");
      await expect(heading).toContainText("Dynamic");
      if (await heading.getAttribute("aria-expanded") === "false") await heading.click();
      const tile = group.getByRole("button", { name: "Add Visual", exact: true });
      await expect(tile).toBeVisible();
      await evidence(page, testInfo, "dynamic-library");
      await tile.click();
      await expect(canvas).toHaveCount(1);
      await expect(canvas).toBeVisible();
      await saveStudioAwaitOk(page, screen.public_id);
      const saved = await fetchSectionDetail(request, screen.public_id);
      expect(saved.content_json.components.filter(n => n.type === "Visual")).toHaveLength(1);
    });

    test(`DR-05 L6 a lead-gen answer and Visual submit the visitor's attempt (${size})`, async ({ page, request }, testInfo) => {
      const quote = await seedQuote(request, [
        { name: "Your routine", parts: [activityQuestion] },
        { name: "Your progress", parts: [visual("summary", lineProps)], continueLabel: "Submit" },
      ], { auction: true });
      const [entry] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "GET" && new URL(r.url()).pathname === "/lg/attempt"),
        openVisitor(page, quote),
      ]);
      expect(entry.ok()).toBe(true);
      const { funnel_attempt_id } = await entry.json();
      expect(funnel_attempt_id).toEqual(expect.stringMatching(/\S/));
      const answer = activityQuestion.choices[0]!;
      await section(page, quote.screens[0]!).getByRole("radio", { name: answer.label, exact: true }).click();
      const last = quote.screens[1]!;
      await nextScreen(page, last);
      await expectSvgDrawing(chart(page, last));
      await evidence(page, testInfo, "before-submit");
      const [submitted] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/auction"),
        section(page, last).getByRole("button", { name: last.continueLabel, exact: true }).click(),
      ]);
      expect(submitted.ok(), `auction HTTP ${submitted.status()}`).toBe(true);
      expect((await submitted.json()).auction_result_id).toEqual(expect.stringMatching(/\S/));
      const body = submitted.request().postDataJSON();
      expect(body.funnel_attempt_id).toBe(funnel_attempt_id);
      expect(body.funnel_variant_id).toBe(quote.variantId);
      expect(body.answers[activityQuestion.internal_field]?.value).toBe(answer.value);
      await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-lg-complete", "1");
    });
  });
}
