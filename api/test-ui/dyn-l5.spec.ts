import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  seedCardLook, seedMotionOptions, seedScreenTimeline, seedSelectedAnswer, seedThemeMotion,
  seedThemeOwnership, seedWalkInventory, type PartSetting, type VisitorQuote,
} from "./dyn-l5-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { canvasRender, openInspectorTab, openStudioEdit, saveStudioAwaitOk } from "./leadgen-rework-acceptance-helpers-b";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 180_000 });
// Video is worker-scoped in Playwright. Only these two cases retain it on success.
const recordedTest = test.extend({ video: "on" });

const viewports = [{ width: 375, height: 812 }, { width: 1280, height: 800 }];
const toleranceSeconds = 0.15;

async function bothViewports(admin: Page, run: () => Promise<void>) {
  for (const viewport of viewports) {
    await test.step(`${viewport.width}×${viewport.height}`, async () => {
      await admin.setViewportSize(viewport);
      await run();
    });
  }
}

async function screenshot(page: Page, info: TestInfo, name: string) {
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ path: info.outputPath(`${name}-${width}x${height}.png`) });
}

function milliseconds(time: string) {
  if (!/^[\d.]+m?s$/.test(time)) throw new Error(`Expected a CSS duration, got ${time}`);
  return Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000);
}

type PartSample = {
  entered?: number;
  done?: number;
  events: number;
  entryStyle?: { duration: string; from: string };
};
type MotionTrace = {
  shown: Record<string, number>;
  screenAnimation: Record<string, string>;
  parts: Record<string, PartSample>;
  countStates: string[];
  revealed: string[][];
};
declare global {
  interface Window { l5Observation: MotionTrace }
}

// Capture short-lived attributes in the browser. Time zero is the screen's
// hidden → visible transition, independent of when its first part animates.
async function observeMotion(page: Page) {
  await page.addInitScript(() => {
    const trace: MotionTrace = { shown: {}, screenAnimation: {}, parts: {}, countStates: [], revealed: [] };
    window.l5Observation = trace;
    function sample(el: Element) {
      const id = el.getAttribute("data-question-id");
      if (id) return trace.parts[id] ??= { events: 0 };
    }
    document.addEventListener("lg:part-enter", event => {
      if (!(event.target instanceof Element)) return;
      const part = sample(event.target);
      if (!part) return;
      part.events++;
      // Sampling in the event also catches a reduced-motion entry lasting 1 ms.
      const css = getComputedStyle(event.target);
      part.entryStyle = { duration: css.animationDuration, from: css.getPropertyValue("--lg-dyn-motion-from").trim() };
    }, true);
    new MutationObserver(records => {
      const now = performance.now();
      for (const mutation of records) {
        const el = mutation.target as HTMLElement;
        const name = mutation.attributeName!;
        const state = el.getAttribute(name);
        const sectionId = el.getAttribute("data-lg-section-id");
        if (sectionId && name === "hidden" && mutation.oldValue !== null && !el.hidden) {
          trace.shown[sectionId] ??= now;
        } else if (sectionId && name === "data-lg-screen-in" && state !== null) {
          trace.screenAnimation[sectionId] = getComputedStyle(el).animationName;
        } else if (name === "data-lg-motion") {
          const part = sample(el);
          if (part && state === "in") part.entered ??= now;
          if (part && state === "done") part.done ??= now;
        } else if (name === "data-lg-countup" && state) {
          trace.countStates.push(state);
        } else if (name === "data-lg-reveal") {
          const screen = el.closest("[data-lg-section-id]:not([hidden])");
          if (screen) trace.revealed.push(Array.from(screen.querySelectorAll('[data-lg-reveal="shown"]'), item => item.textContent!.trim()));
        }
      }
    }).observe(document, { subtree: true, attributes: true, attributeOldValue: true,
      attributeFilter: ["hidden", "data-lg-screen-in", "data-lg-motion", "data-lg-countup", "data-lg-reveal"] });
  });
}

const section = (page: Page, id: string) => page.locator(`[data-lg-section-id="${id}"]`);
const part = (screen: Locator, id: string) => screen.locator(`[data-question-id="${id}"]`);
const trace = (page: Page) => page.evaluate(() => window.l5Observation);

let visitCount = 0;

async function visit<T>(admin: Page, quote: VisitorQuote, run: (page: Page) => Promise<T>, reduce = false) {
  // An independent tab starts at the shared page even after another visit
  // completed this quote. The fixture context also records these pages on video.
  const page = await admin.context().newPage();
  // The shell is public HTML (max-age=300) and the tabs share one browser cache.
  // A fresh URL makes each visit a new visitor after a theme or section save.
  const fresh = `?_cb=${Date.now()}-${++visitCount}`;
  try {
    await page.setViewportSize(admin.viewportSize()!);
    await page.emulateMedia({ reducedMotion: reduce ? "reduce" : "no-preference" });
    await observeMotion(page);
    const response = await page.goto(shellUrl(quote.host, quote.slug, fresh), { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await ready(page);
    await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", quote.quoteId);
    await expect(section(page, quote.first)).toBeVisible();
    return await run(page);
  } finally {
    await page.close();
  }
}

async function advance(page: Page, from: string, to: string) {
  const button = section(page, from).locator("[data-lg-continue]");
  if (await button.getAttribute("data-lg-loop")) {
    // A looping effect keeps the button moving, so the click's stability wait
    // never settles. A visitor still clicks the visible, enabled button.
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
    await button.click({ force: true });
  } else {
    await button.click();
  }
  await expect.poll(() => section(page, to).isVisible()).toBe(true);
}

async function themeForm(admin: Page, themeId: string, group: "motion" | "card_look") {
  await admin.goto(`/admin/leadgen/themes?theme=${themeId}`);
  await admin.getByRole("tab", { name: group === "motion" ? "Motion" : "Shapes", exact: true }).click();
  return admin.locator(`form[data-tm-dyn="${group}"][data-theme-id="${themeId}"]`);
}

async function radio(form: Locator, field: string, label: string) {
  // Both entry and screen transition offer a radio labelled “Slide”.
  const control = form.getByRole("radio", { name: label, exact: true }).and(form.locator(`input[name="${field}"]`));
  await control.check();
  return control.inputValue();
}

async function saveTheme(admin: Page, form: Locator, values: Record<string, unknown>) {
  const id = await form.getAttribute("data-theme-id");
  const group = (await form.getAttribute("data-tm-dyn"))!;
  const [response] = await Promise.all([
    admin.waitForResponse(r => new URL(r.url()).pathname === `${LG_API}/themes/${id}` && r.request().method() === "PATCH"),
    admin.waitForEvent("load"),
    form.getByRole("button", { name: "Save", exact: true }).click(),
  ]);
  expect(response.ok(), `theme PATCH returned ${response.status()}`).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ dyn: { [group]: values } });
}

async function themeTokens(page: Page) {
  return page.locator("#lg-dyn-theme").evaluate(el => {
    // Parse the emitted text. Top-level :root rules give the theme settings,
    // independent of the winning computed value under a media query.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(el.textContent ?? "");
    const declared: Record<string, string> = {};
    const colors: Record<string, string> = {};
    const probe = document.createElement("span");
    probe.hidden = true;
    document.body.append(probe);
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule) || rule.selectorText !== ":root") continue;
      for (const name of rule.style) {
        const value = rule.style.getPropertyValue(name).trim();
        declared[name] = value;
        if (name.startsWith("--lg-dyn-role-")) {
          if (!CSS.supports("color", value)) throw new Error(`Invalid theme colour for ${name}`);
          probe.style.color = value;
          colors[name] = getComputedStyle(probe).color;
        }
      }
    }
    probe.remove();
    const root = getComputedStyle(document.documentElement);
    return { declared, colors, brand: colors["--lg-dyn-role-brand_primary"], duration: declared["--lg-dyn-motion-ms"],
      rootDuration: root.getPropertyValue("--lg-dyn-motion-ms").trim(), rootFrom: root.getPropertyValue("--lg-dyn-motion-from").trim() };
  });
}

async function selectPart(admin: Page, id: string) {
  await canvasRender(admin).locator(`[data-question-id="${id}"]`).click();
  await openInspectorTab(admin, "motion");
  return admin.locator('[data-dyn-group="motion"]');
}

async function setMotion(admin: Page, { id, motion }: PartSetting) {
  const inspector = await selectPart(admin, id);
  const enter = { theme: "Follow theme", fade: "Fade", slide: "Slide", pop: "Pop", none: "None" };
  const start = { show: "When the screen shows", delay: "After a delay",
    after_prev: "After the part before it", scroll: "When scrolled into view" };
  await inspector.getByLabel("Enter", { exact: true }).selectOption({ label: enter[motion.enter] });
  await inspector.getByLabel("Starts", { exact: true }).selectOption({ label: start[motion.start] });
  if (motion.delay_s !== undefined) {
    await inspector.getByRole("spinbutton", { name: "Delay (seconds)", exact: true }).fill(String(motion.delay_s));
  }
  if (motion.loop) {
    const loop = { pulse: "Pulse", shine: "Shine", float: "Float" };
    await inspector.getByRole("radio", { name: loop[motion.loop], exact: true }).check();
  }
}

async function selectAnswer(page: Page, screenId: string, options: Awaited<ReturnType<typeof seedSelectedAnswer>>["options"]) {
  const group = part(section(page, screenId), options.question_id);
  const [pick, other] = options.choices;
  const selected = group.getByRole("radio", { name: pick!.label, exact: true });
  const unselected = group.getByRole("radio", { name: other!.label, exact: true });
  await selected.click();
  // Compare resting paints after selection, clear of the pointer's hover state.
  await page.mouse.move(0, 0);
  await expect(selected).toHaveAttribute("aria-checked", "true");
  await expect(unselected).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => group.evaluate(el => el.getAnimations({ subtree: true }).some(a => a instanceof CSSTransition))).toBe(false);
  return { selected, unselected };
}

const background = (el: Locator) => el.evaluate(node => getComputedStyle(node).backgroundColor);

async function runningLoop(screen: Locator, setting: PartSetting) {
  const host = part(screen, setting.id);
  const loop = setting.motion.loop!;
  await expect.poll(() => host.getAttribute("data-lg-motion")).toBe("done");
  await expect.poll(() => host.getAttribute("data-lg-loop")).toBe(loop);
  await expect.poll(() => host.evaluate((el, name) =>
    el.getAnimations({ subtree: true }).some(a =>
      a instanceof CSSAnimation && a.animationName === name && a.playState === "running"),
  `lg-dyn-${loop}`)).toBe(true);
}

async function scrollToPending(page: Page, screen: Locator, id: string) {
  const host = part(screen, id);
  expect(await host.evaluate(el => el.getBoundingClientRect().top >= innerHeight), `${id} starts below the fold`).toBe(true);
  expect(await host.getAttribute("data-lg-motion")).toBe("pending");
  expect((await trace(page)).parts[id]?.entered).toBeUndefined();
  const beforeScroll = await page.evaluate(() => performance.now());
  await host.scrollIntoViewIfNeeded();
  await expect.poll(() => host.getAttribute("data-lg-motion")).toBe("done");
  expect((await trace(page)).parts[id]!.entered).toBeGreaterThanOrEqual(beforeScroll);
}

test("TH-01 theme motion controls speed, screen changes and reduced motion", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedThemeMotion(request);
    const form = await themeForm(page, seed.themeId, "motion");
    const speed = await radio(form, "speed", "Quick");
    const enter = await radio(form, "enter", "Slide");
    const screen = await radio(form, "screen", "Slide");
    const reduce = form.getByRole("checkbox", { name: 'Respect "reduce motion" on phones', exact: true });
    await reduce.check();
    await saveTheme(page, form, { speed, enter, screen, reduce: true });

    const calmMs = await visit(page, seed.calm, async visitor => {
      const tokens = await themeTokens(visitor);
      expect(tokens.rootDuration).toBe(tokens.duration);
      return milliseconds(tokens.duration!);
    });
    async function measure(reducedMedia: boolean, name: string) {
      return visit(page, seed.edited, async visitor => {
        const tokens = await themeTokens(visitor);
        expect(await section(visitor, seed.screen.public_id).getAttribute("data-lg-screen-in")).toBeNull();
        await advance(visitor, seed.edited.first, seed.screen.public_id);
        await expect.poll(async () => (await trace(visitor)).parts[seed.part]?.entryStyle).toBeTruthy();
        const entry = (await trace(visitor)).parts[seed.part]!.entryStyle!;
        if (!reducedMedia) {
          await expect.poll(async () => (await trace(visitor)).screenAnimation[seed.screen.public_id]).toBe("lg-dyn-screen");
        }
        await screenshot(visitor, info, name);
        return { tokens, entry, duration: milliseconds(entry.duration) };
      }, reducedMedia);
    }
    const normal = await measure(false, "quick-screen-slide");
    expect(normal.tokens.rootDuration).toBe(normal.tokens.duration);
    expect(normal.duration).toBe(milliseconds(normal.tokens.duration!));
    expect(normal.duration).toBeLessThan(calmMs);
    expect(normal.entry.from).toBe(normal.tokens.declared["--lg-dyn-motion-from"]);
    const reduced = await measure(true, "reduce-motion-on");
    expect(reduced.duration).toBeLessThanOrEqual(1);
    expect(reduced.entry.from).toBe("none");
    expect(reduced.tokens.rootFrom).toBe("none");

    const optOut = await themeForm(page, seed.themeId, "motion");
    await optOut.getByRole("checkbox", { name: 'Respect "reduce motion" on phones', exact: true }).uncheck();
    await saveTheme(page, optOut, { reduce: false });
    const unrestricted = await measure(true, "reduce-motion-off");
    expect(unrestricted.duration).toBeGreaterThan(1);
    expect(unrestricted.duration).toBe(normal.duration);
    expect(unrestricted.entry.from).toBe(normal.entry.from);
    expect(unrestricted.entry.from).not.toBe("none");
    expect(unrestricted.tokens.rootFrom).toBe(normal.tokens.rootFrom);
  });
});

test("TH-05 selected answer supports Filled, Outline and the existing Tick marker", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedSelectedAnswer(request);
    for (const label of ["Tick", "Filled", "Outline"] as const) {
      const form = await themeForm(page, seed.themeId, "motion");
      await saveTheme(page, form, { selected: await radio(form, "selected", label) });
      if (label !== "Outline") {
        const saved = await json<{ item: { button_style: { selected: string } } }>(
          await request.get(`${LG_API}/themes/${seed.themeId}`), "read selected style",
        );
        expect(saved.item.button_style.selected).toBe(label === "Tick" ? "mark" : "wash");
      }
      if (label === "Tick") {
        await page.getByRole("tab", { name: "Shapes", exact: true }).click();
        const styles = page.locator('[data-tm-seg][data-top="button_style"][data-group="selected"]');
        const mark = styles.filter({ hasText: /^Mark$/ });
        await expect(mark).toBeVisible();
        const weight = (el: Locator) => el.evaluate(node => Number(getComputedStyle(node).fontWeight));
        expect(await weight(mark)).toBeGreaterThan(await weight(styles.filter({ hasText: /^Wash$/ })));
      }
      await visit(page, seed.visitor, async visitor => {
        await advance(visitor, seed.visitor.first, seed.screen.public_id);
        const { selected, unselected } = await selectAnswer(visitor, seed.screen.public_id, seed.options);
        if (label === "Tick") {
          await expect.poll(() => selected.locator(".lg-check-badge").isVisible()).toBe(true);
          await expect(unselected.locator(".lg-check-badge")).toBeHidden();
        } else if (label === "Outline") {
          const { brand } = await themeTokens(visitor);
          expect(brand).toBeTruthy();
          await expect.poll(() => selected.evaluate(el => getComputedStyle(el).boxShadow)).toContain(brand!);
          await expect.poll(() => background(selected)).toBe(await background(unselected));
        } else {
          await expect.poll(() => background(selected)).not.toBe(await background(unselected));
        }
        await screenshot(visitor, info, `selected-${label}`);
      });
    }
  });
});

function cardStyles(grid: Locator) {
  return grid.locator("[data-lg-choice]").evaluateAll(cards => {
    function shape(el: Element) {
      const { width, height } = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const radii = [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius];
      const usedRadius = (value: string, side: number) => {
        const length = Number.parseFloat(value);
        return Math.min(value.endsWith("%") ? length * side / 100 : length, side / 2);
      };
      const corners = radii.map(radius => {
        const [x, y = x] = radius.split(/\s+/);
        return { x: usedRadius(x!, width), y: usedRadius(y!, height) };
      });
      return { width, height, radii, corners, background: css.backgroundColor, color: css.color,
        aspectRatio: css.aspectRatio, fit: css.objectFit, padding: css.padding };
    }
    return cards.map(card => ({
      picture: shape(card.querySelector("img.lg-card-img")!),
      label: shape(card.querySelector(".lg-card-title")!),
    }));
  });
}

test("TH-07 card look gives round pictures and pill labels while Square and Plain preserve the default", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedCardLook(request);
    async function tiles(quote: VisitorQuote, name: string) {
      return visit(page, quote, async visitor => {
        await advance(visitor, quote.first, seed.screen.public_id);
        const grid = part(section(visitor, seed.screen.public_id), seed.grid.question_id);
        const images = grid.locator("img.lg-card-img");
        await expect.poll(() => images.count()).toBe(seed.grid.choices.length);
        await expect.poll(() => images.evaluateAll(els => els.every(el => {
          const img = el as HTMLImageElement;
          return img.naturalHeight > 0 && img.naturalWidth > img.naturalHeight;
        }))).toBe(true);
        await expect.poll(() => grid.getAttribute("data-lg-motion")).toBe("done");
        const styles = await cardStyles(grid);
        await screenshot(visitor, info, name);
        return { styles, brand: (await themeTokens(visitor)).brand };
      });
    }
    const baseline = await tiles(seed.baseline, "card-look-absent");
    const rounded = await themeForm(page, seed.themeId, "card_look");
    const picture = await radio(rounded, "picture", "Round");
    const label = await radio(rounded, "label", "Pill");
    await saveTheme(page, rounded, { picture, label });
    const round = await tiles(seed.edited, "round-picture-pill-label");
    expect(round.brand).toBeTruthy();
    for (const { picture: photo, label: pill } of round.styles) {
      expect(photo.width).toBeGreaterThan(0);
      expect(Math.abs(photo.width - photo.height)).toBeLessThanOrEqual(0.5);
      for (const corner of photo.corners) {
        expect(Math.abs(corner.x - photo.width / 2)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(corner.y - photo.height / 2)).toBeLessThanOrEqual(0.5);
      }
      expect(pill.height).toBeGreaterThan(0);
      for (const corner of pill.corners) {
        expect(Math.min(corner.x, corner.y)).toBeGreaterThanOrEqual(pill.height / 2 - 0.5);
      }
      expect(pill.background).toBe(round.brand);
    }
    const defaults = await themeForm(page, seed.themeId, "card_look");
    const square = await radio(defaults, "picture", "Square");
    const plain = await radio(defaults, "label", "Plain");
    await saveTheme(page, defaults, { picture: square, label: plain });
    const restored = await tiles(seed.edited, "square-picture-plain-label");
    expect(restored.styles).toEqual(baseline.styles);
    expect(round.styles).not.toEqual(restored.styles);
  });
});

type ScheduleSeed = Awaited<ReturnType<typeof seedMotionOptions>>;

async function measureSchedule(admin: Page, seed: ScheduleSeed, info: TestInfo) {
  return visit(admin, seed.visitor, async visitor => {
    const [welcome, cta, guide, result] = seed.schedule;
    const screen = section(visitor, seed.screen.public_id);
    for (const setting of seed.schedule) {
      await expect.poll(() => part(screen, setting.id).getAttribute("data-lg-motion")).toBe("pending");
    }
    await advance(visitor, seed.visitor.first, seed.screen.public_id);
    await expect.poll(() => part(screen, guide.id).getAttribute("data-lg-motion")).toBe("done");
    await runningLoop(screen, cta);
    await screenshot(visitor, info, "staged-entries-and-pulse");
    await scrollToPending(visitor, screen, result.id);
    // Re-enter the viewport on the same visit. The scroll part must not replay.
    await part(screen, welcome.id).scrollIntoViewIfNeeded();
    await part(screen, result.id).scrollIntoViewIfNeeded();
    await screenshot(visitor, info, "scroll-result");
    const observed = await trace(visitor);
    const shown = observed.shown[seed.screen.public_id]!;
    expect(Number.isFinite(shown)).toBe(true);
    return seed.schedule.map(({ id }) => {
      const sample = observed.parts[id]!;
      expect(sample.events, `lg:part-enter on ${id}`).toBe(1);
      expect(sample.done, `entry completed on ${id}`).toBeGreaterThanOrEqual(sample.entered!);
      return { start: (sample.entered! - shown) / 1000, end: (sample.done! - shown) / 1000, from: sample.entryStyle!.from };
    });
  });
}

recordedTest("MO-01 motion options stage four parts, start on scroll and pulse the button", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedMotionOptions(request);
    await openStudioEdit(page, seed.screen.public_id);
    for (const setting of seed.schedule) await setMotion(page, setting);
    await saveStudioAwaitOk(page, seed.screen.public_id);
    const saved = await fetchSectionDetail(request, seed.screen.public_id);
    for (const { id, motion } of seed.schedule) {
      const props = saved.content_json.components.find(c => c.question_id === id)?.props;
      const dyn = props?.dyn as { motion?: Partial<PartSetting["motion"]> } | undefined;
      expect({ enter: "theme", start: "show", ...dyn?.motion }).toMatchObject(motion);
    }
    const [welcome, delayed, chained, scrolled] = await measureSchedule(page, seed, info);
    expect(Math.abs(welcome!.start)).toBeLessThanOrEqual(toleranceSeconds);
    expect(Math.abs(delayed!.start - seed.schedule[1].motion.delay_s)).toBeLessThanOrEqual(toleranceSeconds);
    expect(chained!.start).toBeGreaterThanOrEqual(delayed!.end);
    expect(new Set([welcome!.from, delayed!.from, chained!.from]).size).toBe(3);
    expect(scrolled!.from).toBe(welcome!.from);
  });
});

async function timelineRows(timeline: Locator) {
  return timeline.locator("[data-l5-timeline-row]").evaluateAll(rows => rows.map(row => {
    const scroll = row.matches('[data-start-s="scroll"]') || !!row.querySelector('[data-start-s="scroll"]');
    if (scroll) return { start: "scroll" as const };
    const bar = row.querySelector<HTMLElement>("[data-l5-timeline-bar][data-start-s][data-end-s]");
    if (!bar) throw new Error(`Missing time bar on ${row.textContent}`);
    return { start: Number.parseFloat(bar.dataset.startS!), end: Number.parseFloat(bar.dataset.endS!),
      left: bar.getBoundingClientRect().left - row.getBoundingClientRect().left };
  }));
}

test("MO-02 screen timeline matches visitor timing and moves a bar before saving", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedScreenTimeline(request);
    const delayed = seed.schedule[1];
    await openStudioEdit(page, seed.screen.public_id);
    const inspector = await selectPart(page, delayed.id);
    const timeline = page.locator('[data-dyn-group="motion_timeline"]');
    await expect(timeline).toBeVisible();
    await expect.poll(() => timeline.locator("[data-l5-timeline-row]").count()).toBe(seed.schedule.length);
    const savedRows = await timelineRows(timeline);
    expect(savedRows[3]!.start).toBe("scroll");
    const input = inspector.getByRole("spinbutton", { name: "Delay (seconds)", exact: true });
    const savedDelay = Number(await input.inputValue());
    expect(savedDelay).toBe(delayed.motion.delay_s);
    const newDelay = savedDelay + delayed.motion.delay_s;
    await input.fill(String(newDelay));
    await input.press("Tab");
    await expect.poll(async () => (await timelineRows(timeline))[1]!.start).toBe(newDelay);
    const movedRows = await timelineRows(timeline);
    expect(movedRows[1]!.left).toBeGreaterThan(savedRows[1]!.left!);
    expect(Number(movedRows[2]!.start) - Number(savedRows[2]!.start)).toBeCloseTo(newDelay - savedDelay);
    await screenshot(page, info, "timeline-unsaved-delay");

    // The visitor opens the saved section while the unsaved edit remains in the inspector.
    const measured = await measureSchedule(page, seed, info);
    for (const [i, row] of savedRows.entries()) {
      if (seed.schedule[i]!.motion.start === "scroll") {
        expect(row.start).toBe("scroll");
      } else {
        expect(typeof row.start).toBe("number");
        expect(row.end).toBeGreaterThanOrEqual(Number(row.start));
        expect(Math.abs(Number(row.start) - measured[i]!.start), seed.schedule[i]!.id).toBeLessThanOrEqual(toleranceSeconds);
      }
    }
  });
});

recordedTest("DR-09 walk animation inventory plays the staged info, reward, pulse, scroll result and add-on shine", async ({ page, request }, info) => {
  const seed = await seedWalkInventory(request, page);
  await bothViewports(page, async () => {
    await openStudioEdit(page, seed.reward.public_id);
    await setMotion(page, seed.rewardPart);
    await saveStudioAwaitOk(page, seed.reward.public_id);
    await visit(page, seed.visitor, async visitor => {
      const infoScreen = section(visitor, seed.info.public_id);
      await advance(visitor, seed.visitor.first, seed.info.public_id);
      for (const id of seed.stagedIds) await expect.poll(() => part(infoScreen, id).getAttribute("data-lg-motion")).toBe("done");
      const staged = await trace(visitor);
      let previousEnd = staged.shown[seed.info.public_id]!;
      for (const id of seed.stagedIds) {
        const entry = staged.parts[id]!;
        expect(entry.entered).toBeGreaterThanOrEqual(previousEnd);
        expect(entry.done).toBeGreaterThan(entry.entered!);
        previousEnd = entry.done!;
      }
      await screenshot(visitor, info, "walk-staged-info");

      const reward = section(visitor, seed.reward.public_id);
      await advance(visitor, seed.info.public_id, seed.reward.public_id);
      await expect.poll(() => part(reward, seed.rewardPart.id).getAttribute("data-lg-motion")).toBe("done");
      const popped = await trace(visitor);
      const entry = popped.parts[seed.rewardPart.id]!;
      const delay = (entry.entered! - popped.shown[seed.reward.public_id]!) / 1000;
      expect(Math.abs(delay - seed.rewardPart.motion.delay_s)).toBeLessThanOrEqual(toleranceSeconds);
      expect(entry.entryStyle!.from).toMatch(/^scale\(/);
      await runningLoop(reward, seed.pulse);
      await test.step("L3 counts up to the authored step total", async step => {
        step.skip(!seed.countUp, "L3 count_up is not registered in this build");
        await expect.poll(() => reward.locator('[data-lg-countup="done"]').count()).toBe(1);
        expect((await trace(visitor)).countStates).toContain("running");
        await expect(part(reward, seed.rewardPart.id)).toHaveText(seed.rewardCopy);
      });
      await screenshot(visitor, info, "walk-reward-and-pulse");

      const results = section(visitor, seed.results.public_id);
      await advance(visitor, seed.reward.public_id, seed.results.public_id);
      await scrollToPending(visitor, results, seed.resultPart.id);
      expect((await trace(visitor)).parts[seed.resultPart.id]!.entryStyle!.from).toBe(staged.parts[seed.stagedIds[0]!]!.entryStyle!.from);
      await screenshot(visitor, info, "walk-results-on-scroll");

      const addons = section(visitor, seed.addons.public_id);
      await advance(visitor, seed.results.public_id, seed.addons.public_id);
      await expect(addons.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
      await expect(addons.getByRole("button", { name: "Add a walk", exact: true })).toBeVisible();
      await runningLoop(addons, seed.shine);
      await test.step("L3 reveals each extra walk in order", async step => {
        step.skip(!seed.reveal, "L3 one-by-one reveal is not registered in this build");
        const shown = addons.locator('[data-lg-reveal="shown"]');
        await expect.poll(() => shown.allTextContents()).toEqual(seed.extras);
        const revealed = (await trace(visitor)).revealed;
        for (let i = 1; i <= seed.extras.length; i++) expect(revealed).toContainEqual(seed.extras.slice(0, i));
      });
      await screenshot(visitor, info, "walk-add-on-shine");
    });
  });
});

function paintedColors(part: Locator) {
  return part.evaluate(host => {
    const colors = new Set<string>();
    const colorSyntax = /(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color)\([^)]*\)|#[\da-f]{3,8}\b/gi;
    for (const el of [host, ...host.querySelectorAll("*")]) {
      const css = getComputedStyle(el);
      if (css.display === "none" || css.visibility === "hidden") continue;
      const paints = [css.color, css.backgroundColor, css.backgroundImage, css.boxShadow, css.textShadow];
      if (css.outlineStyle !== "none") paints.push(css.outlineColor);
      for (const side of ["top", "right", "bottom", "left"]) {
        if (css.getPropertyValue(`border-${side}-style`) !== "none") paints.push(css.getPropertyValue(`border-${side}-color`));
      }
      for (const value of paints) {
        for (const color of value.match(colorSyntax) ?? []) {
          if (!/^rgba\([^)]*,\s*0\)$/.test(color)) colors.add(color);
        }
      }
    }
    return [...colors];
  });
}

test("DR-01 (L5) looks come from the theme on the same section", async ({ page, request }, info) => {
  await bothViewports(page, async () => {
    const seed = await seedThemeOwnership(request);
    const durations: number[] = [];
    const brands: string[] = [];
    for (const { preset, speed, visitor: quote } of seed.themes) {
      const form = await themeForm(page, preset.id, "motion");
      const speedValue = await radio(form, "speed", speed);
      const selectedStyle = await radio(form, "selected", "Outline");
      await saveTheme(page, form, { speed: speedValue, selected: selectedStyle });
      await visit(page, quote, async visitor => {
        const tokens = await themeTokens(visitor);
        expect(tokens.declared["--lg-dyn-role-brand_primary"]?.toLowerCase()).toBe(preset.roles.brand_primary.toLowerCase());
        expect(tokens.brand).toBeTruthy();
        expect(tokens.rootDuration).toBe(tokens.duration);
        await advance(visitor, quote.first, seed.screen.public_id);
        const group = part(section(visitor, seed.screen.public_id), seed.options.question_id);
        await expect.poll(() => group.getAttribute("data-lg-motion")).toBe("done");
        const sample = (await trace(visitor)).parts[seed.options.question_id]!;
        const duration = milliseconds(sample.entryStyle!.duration);
        expect(duration).toBe(milliseconds(tokens.duration!));
        const { selected } = await selectAnswer(visitor, seed.screen.public_id, seed.options);
        await expect.poll(() => selected.evaluate(el => getComputedStyle(el).boxShadow)).toContain(tokens.brand!);
        const roles = new Set(Object.values(tokens.colors));
        await expect.poll(async () => (await paintedColors(group)).filter(color => !roles.has(color)),
          { message: "Every painted choice colour comes from this theme's role palette" }).toEqual([]);
        durations.push(duration);
        brands.push(tokens.brand!);
        await screenshot(visitor, info, `theme-${speed}`);
      });
    }
    expect(durations[0]).toBeLessThan(durations[1]!);
    expect(brands[0]).not.toBe(brands[1]);
  });
});
