import { expect, test, type Locator, type Page } from "@playwright/test";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import {
  seedCollapsible, seedCompare, seedCountUp, seedImageMedia, seedLimitReveal,
  seedPrefetch, seedSlides, seedStick, seedThemeLooks,
} from "./dyn-l3-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { ready, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";
import { retryingRequest } from "./listicles-p6-seed";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const sectionSelector = (s: Created) => `[data-lg-section-id="${s.public_id}"]`;
const partSelector = (id: string) => `[data-question-id="${id}"]`;
const section = (page: Page, s: Created) => page.locator(sectionSelector(s));
const group = (panel: Locator, key: string) => panel.locator(`[data-dyn-group="${key}"]`);
const labelled = (root: Locator, name: string) => root.getByLabel(name, { exact: true });

async function edit(page: Page, s: Created) {
  await page.goto(`/admin/leadgen/sections/${s.public_id}/edit`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#lg-section-name")).toBeVisible();
}

async function selectPart(page: Page, id: string, tab = "content", container = false) {
  const canvas = page.frameLocator("#lg-studio-canvas-frame").locator("#lg-studio-canvas-render");
  await canvas.locator(container ? `[data-container-chip="${id}"]` : partSelector(id)).click();
  await page.locator(`[data-studio-inspector-tab="${tab}"]`).click();
  return page.locator(`[data-studio-panel="${tab}"]`);
}

async function save(page: Page, s: Created) {
  // A successful PATCH reloads the studio. Arm both waits before the click.
  await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === `/api/admin/leadgen/sections/${s.public_id}`
      && r.request().method() === "PATCH").then(r => {
        expect(r.ok(), `Studio save returned HTTP ${r.status()}`).toBe(true);
      }),
    page.waitForEvent("domcontentloaded"),
    page.locator("#lg-section-save").click(),
  ]);
}

async function chooseMedia(page: Page, opener: Locator, key: string) {
  await opener.click();
  const picker = page.getByRole("dialog", { name: "Choose from the Media library" });
  await picker.locator(`[data-media-pick="${key}"]`).click();
  await expect(picker).toBeHidden();
}

async function slidesOption(page: Page, id: string, nav: string, labels: string[] = []) {
  const options = group(await selectPart(page, id, "content", true), "show_as");
  await labelled(options, "Slides").check();
  await labelled(options, "Move between slides with").selectOption({ label: nav });
  for (const [i, label] of labels.entries()) {
    await labelled(options, `Tab ${i + 1} label`).fill(label);
  }
  return options;
}

async function oneByOne(options: Locator, gapSeconds: number) {
  await labelled(options, "Reveal items").selectOption({ label: "One by one" });
  await labelled(options, "Gap between items (seconds)").fill(String(gapSeconds));
}

async function visit(page: Page, quote: { host: string; slug: string }) {
  const response = await page.goto(shellUrl(quote.host, quote.slug), { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await ready(page);
}

async function advance(page: Page, from: Created, to: Created) {
  await section(page, from).locator("[data-lg-continue]").click();
  await expect(section(page, to)).toBeVisible();
}

async function bounds(el: Locator) {
  const box = await el.boundingBox();
  if (!box) throw new Error(`Cannot drag an element without a visible box: ${el}`);
  return box;
}

type Point = { x: number; y: number };

async function drag(page: Page, touch: boolean, from: Point, to: Point) {
  if (touch) {
    // Playwright's touchscreen only exposes tap. The Chromium input session
    // delivers a native contact stream to the viewport's hasTouch context.
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let step = 1; step <= 8; step++) {
        const x = from.x + (to.x - from.x) * step / 8;
        const y = from.y + (to.y - from.y) * step / 8;
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
      }
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await session.detach();
    }
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  }
}

async function activeSlide(deck: Locator, items: string[], index: number) {
  await expect(deck).toHaveAttribute("data-lg-show-as", "slides");
  const slides = deck.locator("[data-lg-slide]");
  await expect(slides).toHaveCount(items.length);
  await expect(deck.locator("[data-lg-slide-active]")).toHaveCount(1);
  await expect(deck.locator("[data-lg-slide-active]")).toContainText(items[index]!);
  await expect.poll(() => slides.evaluateAll(els => els.map(el => el.getAttribute("aria-hidden"))))
    .toEqual(items.map((_, i) => String(i !== index)));
}

// Observe in the browser so a round trip to the test runner cannot turn two
// simultaneous reveals into an apparently staggered pair.
async function observeReveals(list: Locator) {
  return list.evaluateHandle(root => {
    const history: { id: string; state: string; at: number }[] = [];
    const last = new Map<string, string>();
    function record(el: Element, state: string | null, at: number) {
      if (state !== "wait" && state !== "shown") return;
      const item = el.matches("[data-question-id]") ? el : el.querySelector("[data-question-id]");
      const id = item?.getAttribute("data-question-id");
      if (id && last.get(id) !== state) {
        history.push({ id, state, at });
        last.set(id, state);
      }
    }
    root.querySelectorAll("[data-lg-reveal]").forEach(el => record(el, el.getAttribute("data-lg-reveal"), performance.now()));
    new MutationObserver(records => {
      const at = performance.now();
      records.forEach((change, i) => {
        const el = change.target as Element;
        // The first item can enter wait and shown within one observer batch.
        const next = records.slice(i + 1).find(r => r.target === el);
        record(el, change.oldValue, at);
        record(el, next ? next.oldValue : el.getAttribute("data-lg-reveal"), at);
      });
    }).observe(root, { subtree: true, attributes: true, attributeFilter: ["data-lg-reveal"], attributeOldValue: true });
    return history;
  });
}

function milliseconds(cssTime: string) {
  return Number.parseFloat(cssTime) * (cssTime.endsWith("ms") ? 1 : 1000);
}

function cases(size: string, touch: boolean) {
  test(`OP-01 count-up shows an intermediate number and restores the authored text (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedCountUp(request);
    await edit(page, f.result);
    const motion = group(await selectPart(page, "estimate", "motion"), "count_up");
    await labelled(motion, "Count up when shown").check();
    await labelled(motion, "Count up from").fill(String(f.from));
    await labelled(motion, "Count up time (seconds)").fill(String(f.seconds));
    await save(page, f.result);

    await visit(page, f.quote);
    const samples = await section(page, f.result).evaluateHandle(root => {
      const numbers: number[] = [];
      function sample() {
        const el = root.querySelector("[data-lg-countup]");
        if (!root.hasAttribute("hidden") && el) {
          if (el.getAttribute("data-lg-countup") === "running" && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
            numbers.push(...(el.textContent?.match(/\d+(?:\.\d+)?/g) ?? []).map(Number));
          }
          if (el.getAttribute("data-lg-countup") === "done") return;
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
      return numbers;
    });
    await advance(page, f.first, f.result);
    await expect.poll(() => samples.evaluate((values, { from, to }) => values.some(n => n > from && n < to),
      { from: f.from, to: f.to })).toBe(true);
    const counter = section(page, f.result).locator("[data-lg-countup]");
    await expect(counter).toHaveAttribute("data-lg-countup", "done");
    await expect(counter).toBeVisible();
    expect(await counter.textContent()).toBe(f.copy);
    await page.screenshot({ path: testInfo.outputPath("count-up.png") });
  });

  test(`OP-02 image media keeps the original moving picture and plays the chosen video (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedImageMedia(request);
    await edit(page, f.result);
    const movingPanel = await selectPart(page, "moving");
    await expect(labelled(group(movingPanel, "media"), "Picture")).toBeChecked();
    await chooseMedia(page, movingPanel.locator("[data-imageblock-media-choose]"), f.moving);
    await labelled(group(movingPanel, "media"), "Moving picture").check();
    const media = group(await selectPart(page, "movie"), "media");
    await labelled(media, "Video").check();
    await chooseMedia(page, media.getByRole("button", { name: "Choose video", exact: true }), f.video);
    await expect(labelled(media, "Video file")).toHaveValue(f.video);
    const loop = labelled(media, "Play in a loop");
    await loop.uncheck();
    await loop.check();
    await save(page, f.result);

    await visit(page, f.quote);
    const result = section(page, f.result);
    const gif = result.locator('img[data-lg-media="moving"]');
    await expect(gif).toBeVisible();
    await expect(gif).toHaveJSProperty("src", new URL(`/media/${f.moving}`, page.url()).href);
    expect(await gif.getAttribute("srcset")).toBeNull();
    await expect.poll(() => gif.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const video = result.locator('video[data-lg-media="video"]');
    await expect(video).toBeVisible();
    for (const prop of ["muted", "playsInline", "autoplay", "loop"]) await expect(video).toHaveJSProperty(prop, true);
    const posterPath = await video.evaluate(el => new URL((el as HTMLVideoElement).poster).pathname);
    expect(posterPath.endsWith(`/media/${f.poster}`)).toBe(true);
    await expect.poll(() => video.evaluate(el => {
      const v = el as HTMLVideoElement;
      return v.currentTime > 0 && !v.paused && v.currentSrc ? new URL(v.currentSrc).pathname : null;
    })).toBe(`/media/${f.video}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("image-media.png") });
  });

  test(`OP-03 compare resolves an answer label and moves by drag and keyboard (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedCompare(request);
    await edit(page, f.result);
    const compare = group(await selectPart(page, "comparison"), "compare");
    await expect(labelled(compare, "Single")).toBeChecked();
    await labelled(compare, "Compare (drag)").check();
    await chooseMedia(page, compare.getByRole("button", { name: "Choose right picture", exact: true }), f.right);
    await expect(labelled(compare, "Right picture")).toHaveValue(f.right);
    await save(page, f.result);
    await f.addLabelSpan();

    await edit(page, f.result);
    const labels = group(await selectPart(page, "comparison"), "compare");
    const left = labelled(labels, "Left label");
    await expect(left).toHaveValue(f.token);
    await left.selectText();
    await left.press("ArrowLeft");
    await page.keyboard.insertText(f.leftPrefix);
    await expect(left).toHaveValue(f.leftPrefix + f.token);
    await labelled(labels, "Left caption").fill(f.leftCaption);
    await labelled(labels, "Right label").fill(f.rightLabel);
    await labelled(labels, "Right caption").fill(f.rightCaption);
    await labelled(labels, "Handle starts at (%)").fill(String(f.start));
    await save(page, f.result);

    const images = new Set<string>();
    page.on("request", req => {
      if (req.resourceType() === "image") images.add(new URL(req.url()).pathname);
    });
    await visit(page, f.quote);
    await section(page, f.first).getByRole("radio", { name: f.answer, exact: true }).click();
    await advance(page, f.first, f.result);
    const result = section(page, f.result).locator("[data-lg-compare]");
    await expect(result.locator('[data-lg-compare-label="left"]')).toContainText(f.leftPrefix + f.answer);
    await expect(result.locator('[data-lg-compare-label="right"]')).toContainText(f.rightLabel);
    await expect(result).toContainText(f.leftCaption);
    await expect(result).toContainText(f.rightCaption);
    await expect.poll(() => [f.left, f.right].every(key => [...images].some(path => path.endsWith(`/media/${key}`)))).toBe(true);
    const handle = result.locator('[data-lg-compare-handle][role="slider"][aria-valuenow]');
    await expect(handle).toHaveAttribute("aria-valuenow", String(f.start));
    await handle.scrollIntoViewIfNeeded();
    const [track, knob] = await Promise.all([bounds(result), bounds(handle)]);
    const from = { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2 };
    await drag(page, touch, from, { x: track.x + track.width * 0.8, y: from.y });
    const value = async () => Number((await handle.getAttribute("aria-valuenow")) ?? NaN);
    await expect.poll(value).toBeGreaterThan(f.start);
    const dragged = await value();
    await handle.press("ArrowLeft");
    await expect.poll(value).toBeLessThan(dragged);
    await page.screenshot({ path: testInfo.outputPath("compare.png") });
  });

  test(`OP-10 slides support tabs, dots, arrows, swipe, peek, auto-play and Continue (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedSlides(request);
    await edit(page, f.first);
    const plain = group(await selectPart(page, "packing", "content", true), "show_as");
    await expect(labelled(plain, "List")).toBeChecked();
    await edit(page, f.tabsScreen);
    const tabsOption = await slidesOption(page, "stages", "Tabs", f.labels);
    await labelled(tabsOption, "Continue goes through the slides first").check();
    await save(page, f.tabsScreen);
    await edit(page, f.manual);
    await slidesOption(page, "routes", "Dots");
    await slidesOption(page, "exercises", "Arrows");
    const swipeOption = await slidesOption(page, "trail", "Swipe only");
    await labelled(swipeOption, "Next slide peeks in").check();
    await save(page, f.manual);
    await edit(page, f.timed);
    const timedOption = await slidesOption(page, "stories", "Dots");
    await labelled(timedOption, "Auto-play (seconds, 0 = off)").fill(String(f.autoplaySeconds));
    await save(page, f.timed);

    await visit(page, f.quote);
    const list = section(page, f.first).locator(partSelector("packing"));
    expect(await list.getAttribute("data-lg-show-as")).toBeNull();
    await expect(list.locator("[data-lg-slide], [data-lg-fold-toggle]")).toHaveCount(0);
    await expect(list.locator('[data-component-type="TextBlock"]:visible')).toHaveText(f.list);

    // Subscribe on the shared page, before the first visit to the tabs screen.
    const finished = await page.evaluateHandle(event => {
      const events: string[] = [];
      window.addEventListener(event, e => events.push((e as CustomEvent).detail.part));
      return events;
    }, EVENT_SLIDES_FINISHED);
    await advance(page, f.first, f.tabsScreen);
    const tabPage = section(page, f.tabsScreen);
    const deck = tabPage.locator(partSelector("stages"));
    const tabs = deck.getByRole("tablist").getByRole("tab");
    await expect(tabs).toHaveText(f.labels);
    await activeSlide(deck, f.stages, 0);
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await tabs.nth(1).click();
    await activeSlide(deck, f.stages, 1);
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "false");
    await tabs.nth(0).click();
    const next = tabPage.locator("[data-lg-continue]");
    for (let i = 1; i < f.stages.length; i++) {
      expect(await finished.jsonValue()).toHaveLength(0);
      await next.click();
      await expect(tabPage).toBeVisible();
      await activeSlide(deck, f.stages, i);
    }
    await expect.poll(() => finished.jsonValue()).toEqual([expect.any(String)]);
    // Visit the last slide twice on this visit. Only one finished event may bubble.
    await tabs.nth(0).click();
    await tabs.last().click();
    await activeSlide(deck, f.stages, f.stages.length - 1);
    await page.screenshot({ path: testInfo.outputPath("slide-tabs.png") });
    await advance(page, f.tabsScreen, f.manual);
    expect(await finished.jsonValue()).toHaveLength(1);

    const manual = section(page, f.manual);
    const dots = manual.locator(partSelector("routes"));
    await activeSlide(dots, f.dots, 0);
    await expect(dots.locator("[data-lg-slide-dot]")).toHaveCount(f.dots.length);
    await dots.locator("[data-lg-slide-dot]").nth(1).click();
    await activeSlide(dots, f.dots, 1);
    const arrows = manual.locator(partSelector("exercises"));
    await activeSlide(arrows, f.arrows, 0);
    await arrows.getByRole("button", { name: "Next slide", exact: true }).click();
    await activeSlide(arrows, f.arrows, 1);
    await arrows.getByRole("button", { name: "Previous slide", exact: true }).click();
    await activeSlide(arrows, f.arrows, 0);
    const swipe = manual.locator(partSelector("trail"));
    await activeSlide(swipe, f.swipe, 0);
    await expect(swipe.locator('[role="tab"]:visible,[data-lg-slide-dot]:visible,button[aria-label="Next slide"]:visible')).toHaveCount(0);
    const active = swipe.locator("[data-lg-slide-active]");
    await active.scrollIntoViewIfNeeded();
    const [first, frame] = await Promise.all([bounds(active), bounds(swipe)]);
    expect(first.width).toBeLessThan(frame.width);
    const peek = await swipe.locator("[data-lg-slide]").nth(1).boundingBox();
    expect(peek, "the next card peeks into the slide viewport").not.toBeNull();
    expect(peek!.x).toBeLessThan(frame.x + frame.width);
    expect(peek!.x + peek!.width).toBeGreaterThan(frame.x + frame.width);
    const y = first.y + first.height / 2;
    await drag(page, touch, { x: first.x + first.width * 0.8, y }, { x: first.x + first.width * 0.2, y });
    await activeSlide(swipe, f.swipe, 1);
    await page.screenshot({ path: testInfo.outputPath("slide-navigation.png") });

    const auto = section(page, f.timed).locator(partSelector("stories"));
    const automaticChanges = await auto.evaluateHandle((deck, slideCount) => {
      const seen: { text: string; at: number }[] = [];
      function frame() {
        const active = deck.querySelector('[data-lg-slide-active][aria-hidden="false"]');
        const text = active?.textContent?.trim();
        if (!deck.closest("[hidden]") && text && seen.at(-1)?.text !== text) {
          seen.push({ text, at: performance.now() });
        }
        if (seen.length < slideCount) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      return seen;
    }, f.auto.length);
    await advance(page, f.manual, f.timed);
    await expect.poll(() => automaticChanges.evaluate(seen => seen.map(entry => entry.text)),
      { intervals: [50, 100], timeout: (f.autoplaySeconds + 2) * 1000 }).toEqual(f.auto);
    const [start, advanced] = await automaticChanges.jsonValue();
    expect(advanced!.at - start!.at).toBeGreaterThanOrEqual(f.autoplaySeconds * 1000 - 100);
    await page.screenshot({ path: testInfo.outputPath("slide-autoplay.png") });
  });

  test(`OP-10 collapsible FAQ starts open and keeps one answer expanded (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedCollapsible(request);
    await edit(page, f.result);
    const options = group(await selectPart(page, "faq", "content", true), "show_as");
    await labelled(options, "Collapsible").check();
    await labelled(options, "First item starts open").check();
    await labelled(options, "Only one open at a time").check();
    await save(page, f.result);

    await visit(page, f.quote);
    const faq = section(page, f.result).locator('[data-lg-show-as="collapsible"]');
    const toggles = faq.locator("button[data-lg-fold-toggle][aria-expanded]");
    const bodies = faq.locator("[data-lg-fold-body]");
    await expect(toggles).toHaveCount(f.entries.length);
    await expect(bodies).toHaveCount(f.entries.length);
    for (const open of [0, 1]) {
      if (open > 0) await toggles.nth(open).click();
      for (const [i, [title, answer]] of f.entries.entries()) {
        await expect(toggles.nth(i)).toContainText(title);
        await expect(toggles.nth(i)).toHaveAttribute("aria-expanded", String(i === open));
        if (i === open) {
          await expect(bodies.nth(i)).toBeVisible();
          await expect(bodies.nth(i)).toContainText(answer);
        } else {
          await expect(bodies.nth(i)).toBeHidden();
        }
      }
    }
    await page.screenshot({ path: testInfo.outputPath("collapsible.png") });
  });

  test(`OP-11 at most and reveal use the first matching items and the authored gap (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedLimitReveal(request);
    await edit(page, f.result);
    const options = group(await selectPart(page, "tips", "content", true), "limit");
    await labelled(options, "Show at most (items)").fill(String(f.max));
    await oneByOne(options, f.gapSeconds);
    await save(page, f.result);

    await visit(page, f.quote);
    const result = section(page, f.result);
    const list = result.locator(partSelector("tips"));
    const history = await observeReveals(list);
    await result.getByRole("radio", { name: f.answer, exact: true }).click();
    const passing = f.items.filter(item => item.route === f.answer);
    const expected = passing.slice(0, f.max);
    const ids = expected.map(item => item.id);
    for (const item of expected) {
      await expect(list.locator('[data-lg-reveal="shown"]').filter({ hasText: item.label })).toBeVisible();
    }
    await expect(list.locator('[data-component-type="TextBlock"]:visible')).toHaveText(expected.map(item => item.label));
    for (const item of f.items.filter(item => !ids.includes(item.id))) {
      await expect(list.locator(partSelector(item.id))).toBeHidden();
    }
    for (const item of passing.slice(f.max)) {
      await expect(list.locator("[data-lg-dyn-over]").filter({ hasText: item.label })).toHaveCount(1);
    }
    const transitions = (await history.jsonValue()).filter(entry => ids.includes(entry.id));
    for (const id of ids) {
      expect(transitions.filter(entry => entry.id === id).map(entry => entry.state), id).toEqual(["wait", "shown"]);
    }
    const shown = transitions.filter(entry => entry.state === "shown");
    expect(shown.map(entry => entry.id)).toEqual(ids);
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i]!.at - shown[i - 1]!.at, "milliseconds between eligible items")
        .toBeGreaterThanOrEqual(f.gapSeconds * 1000 - 100);
    }
    await page.screenshot({ path: testInfo.outputPath("limit-reveal.png") });
  });

  test(`OP-12 stick pins both edges and leaves the last content above Continue (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedStick(request);
    await edit(page, f.result);
    await labelled(group(await selectPart(page, "journal_header", "content", true), "stick"), "Top").check();
    await labelled(group(await selectPart(page, "next"), "stick"), "Bottom").check();
    await save(page, f.result);

    await visit(page, f.quote);
    const result = section(page, f.result);
    const top = result.locator('[data-lg-stick="top"]');
    const bottom = result.locator('[data-lg-stick="bottom"]');
    await expect(top).toContainText(f.header);
    await expect(bottom).toContainText("Continue");
    await page.evaluate(px => window.scrollTo({ top: px, behavior: "instant" }), f.scrollPx);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(f.scrollPx, 0);
    const height = await page.evaluate(() => innerHeight);
    await expect.poll(() => top.evaluate(el => Math.abs(el.getBoundingClientRect().top))).toBeLessThanOrEqual(2);
    await expect.poll(() => bottom.evaluate((el, h) => Math.abs(el.getBoundingClientRect().bottom - h), height))
      .toBeLessThanOrEqual(2);
    await page.screenshot({ path: testInfo.outputPath("stick-scrolled.png") });
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)).toBeLessThanOrEqual(1);
    const last = await result.locator(partSelector("last_note")).evaluate(el => el.getBoundingClientRect().bottom);
    const buttonTop = await bottom.evaluate(el => el.getBoundingClientRect().top);
    expect(last).toBeGreaterThan(0);
    expect(last).toBeLessThanOrEqual(buttonTop);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("stick-end.png") });
  });

  test(`SP-03 next screens' pictures load ahead and the quiz changes without a spinner (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedPrefetch(request);
    await edit(page, f.second);
    const picture = await selectPart(page, "ridge");
    await chooseMedia(page, picture.locator("[data-imageblock-media-choose]"), f.ridge);
    await expect(picture.locator("#lg-imageblock-media")).toHaveValue(f.ridge);
    await save(page, f.second);

    // A default L3 option saved incidentally by the inspector would load its
    // pack and mask a broken always-pack registration.
    const api = retryingRequest(request);
    const sections = await Promise.all([f.first, f.second, f.third].map(s => fetchSectionDetail(api, s.public_id)));
    expect(sections.flatMap(s => s.content_json.components.flatMap(node => Object.keys(node.props?.dyn ?? {}))))
      .toEqual(["vars"]);
    const requests: string[] = [];
    page.on("request", req => {
      const url = new URL(req.url());
      if (url.hostname === f.quote.host && req.resourceType() === "image") requests.push(url.pathname);
    });
    await visit(page, f.quote);
    await expect(section(page, f.first)).toBeVisible();
    for (const [s, keys] of [[f.second, f.secondKeys], [f.third, f.thirdKeys]] as const) {
      const future = section(page, s);
      await expect(future).toBeHidden();
      const imgs = future.locator("img");
      await expect(imgs).toHaveCount(keys.length);
      const assets = await imgs.evaluateAll(els => els.map(el => ({
        loading: el.getAttribute("loading"), path: new URL((el as HTMLImageElement).src).pathname,
      })));
      expect(assets.map(asset => asset.loading)).toEqual(keys.map(() => "eager"));
      keys.forEach((key, i) => expect(assets[i]!.path.endsWith(`/media/${key}`)).toBe(true));
    }
    // This checkpoint precedes even the answer click. Count distinct fixture
    // assets, accepting the responsive variant chosen by this viewport.
    const ahead = [...f.secondKeys, ...f.thirdKeys];
    await expect.poll(() => ahead.filter(key => requests.some(path => path.endsWith(`/media/${key}`)))).toEqual(ahead);

    const change = await page.evaluateHandle(screen => {
      const state = { firstFrame: null as boolean[] | null, spinnerFrames: 0, stop: false };
      const second = document.querySelector<HTMLElement>(screen)!;
      function visible(el: Element) {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      }
      function frame() {
        if (Array.from(document.querySelectorAll('.lg-buffering-spinner, [aria-busy="true"]')).some(visible)) {
          state.spinnerFrames++;
        }
        if (state.firstFrame === null && visible(second)) {
          state.firstFrame = Array.from(second.querySelectorAll("img"),
            img => img.complete && img.naturalWidth > 0);
        }
        if (!state.stop) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
      return state;
    }, sectionSelector(f.second));
    await section(page, f.first).getByRole("radio", { name: f.answer, exact: true }).click();
    await advance(page, f.first, f.second);
    await expect(section(page, f.second).getByText(f.filled, { exact: true })).toBeVisible();
    await expect.poll(() => change.evaluate(s => s.firstFrame)).toEqual(f.secondKeys.map(() => true));
    await page.screenshot({ path: testInfo.outputPath("prefetched-screen.png") });
    expect(await change.evaluate(s => { s.stop = true; return s.spinnerFrames; })).toBe(0);
  });

  test(`DR-01 (L3) looks come from the theme and preserve the container's own style (${size})`, async ({ page, request }, testInfo) => {
    const f = await seedThemeLooks(request);
    await edit(page, f.result);
    const style = await selectPart(page, "plan", "style", true);
    await labelled(style.locator('[data-container-group="CardPanel"]'), "Background").selectOption(f.wash);
    await slidesOption(page, "plan", "Tabs", f.labels);
    await oneByOne(group(await selectPart(page, "preparation", "content", true), "limit"), f.gapSeconds);
    await save(page, f.result);

    const painted = [];
    for (const { quote, theme } of f.visits) {
      await visit(page, quote);
      const result = section(page, f.result);
      const durations = await result.locator(partSelector("preparation")).evaluateHandle(list => {
        const times: string[] = [];
        list.addEventListener("animationstart", e => {
          const event = e as AnimationEvent;
          const target = event.target as Element;
          if (!target.closest("[data-lg-reveal]")) return;
          const style = getComputedStyle(target);
          const index = style.animationName.split(",").map(name => name.trim()).indexOf(event.animationName);
          const durations = style.animationDuration.split(",");
          if (index >= 0) times.push(durations[index % durations.length]!.trim());
        });
        return times;
      });
      await advance(page, f.first, f.result);
      const tokens = await page.locator("#lg-dyn-theme").evaluate(el => {
        const sheet = (el as HTMLStyleElement).sheet!;
        const roots = Array.from(sheet.cssRules).filter((rule): rule is CSSStyleRule =>
          rule instanceof CSSStyleRule && document.documentElement.matches(rule.selectorText));
        function read(name: string) {
          if (!roots.some(rule => rule.style.getPropertyValue(name))) throw new Error(`Missing ${name} in #lg-dyn-theme`);
          return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        }
        return { brand: read("--lg-dyn-role-brand_primary"), duration: read("--lg-dyn-motion-ms") };
      });
      expect(tokens.brand.toLowerCase()).toBe(theme.brand.toLowerCase());
      const card = result.locator(partSelector("plan"));
      await expect(card).toHaveAttribute("data-lg-show-as", "slides");
      const tab = card.getByRole("tab", { name: f.labels[1], exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const channels = tokens.brand.slice(1).match(/../g)!.map(pair => Number.parseInt(pair, 16));
      await expect(tab).toHaveCSS("background-color", `rgb(${channels.join(", ")})`);
      const color = await tab.evaluate(el => getComputedStyle(el).backgroundColor);
      const wash = await result.locator(partSelector("wash_sample")).evaluate(el => getComputedStyle(el).backgroundColor);
      await expect(result.locator(partSelector("default_sample"))).not.toHaveCSS("background-color", wash);
      await expect(card).toHaveCSS("background-color", wash);
      const revealed = result.locator(`${partSelector("preparation")} [data-lg-reveal="shown"]`);
      await expect(revealed).toHaveCount(f.reveal.length);
      await expect.poll(() => durations.evaluate(values => values.length)).toBeGreaterThan(0);
      const times = (await durations.jsonValue()).map(milliseconds);
      const expectedMs = milliseconds(tokens.duration);
      expect(expectedMs).toBeGreaterThan(0);
      expect(times).toEqual(times.map(() => expectedMs));
      painted.push({ color, milliseconds: times[0]! });
      await page.screenshot({ path: testInfo.outputPath(`theme-${theme.speed}.png`) });
    }
    expect(painted[0]!.color).not.toBe(painted[1]!.color);
    expect(painted[0]!.milliseconds).not.toBe(painted[1]!.milliseconds);
  });
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  test.describe(() => {
    const touch = viewport.width === 375;
    test.use({ viewport, hasTouch: touch, contextOptions: { reducedMotion: "no-preference" } });
    test.describe.configure({ timeout: 120_000 });
    cases(`${viewport.width}×${viewport.height}`, touch);
  });
}
