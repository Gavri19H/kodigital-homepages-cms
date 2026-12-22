import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOOK_SCOPE, lookAttrs, partLookSheet, themeLookSheet } from "../src/public/leadgen/look";

const bp = { desktopMin: "760px", mobileMax: "490px" };

describe.skipIf(!existsSync(chromium.executablePath()))("element-local look properties", () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  });
  afterAll(async () => { await browser?.close(); });

  const read = (id: string, ...properties: string[]) => page.evaluate(`(() => {
    const style = getComputedStyle(document.getElementById(${JSON.stringify(id)}));
    return ${JSON.stringify(properties)}.map(name => style.getPropertyValue(name).trim());
  })()`);

  it("keeps the page pulse and the group's own entrance on their respective elements", async () => {
    const group = { look: { group_box: { "motion.in.start": "scroll" } } };
    const tag = lookAttrs(group)["data-lg-look"];
    const css = themeLookSheet(LOOK_SCOPE, { saved: { page: { "motion.loop.effect": "pulse" } } }, bp)
      + partLookSheet(LOOK_SCOPE, group, bp);
    await page.setContent(`<!doctype html><style>${css}</style>
      <main id="lg-funnel-root"><div id="group" class="lg-stack" data-component-type="Stack" data-lg-look="${tag}">
        <h1 id="title" class="lg-headline" data-question-id="title">Title</h1>
      </div></main>`);
    const properties = ["--lg-look-motion-loop-effect", "--lg-look-motion-in-start"];
    expect(await read("lg-funnel-root", ...properties)).toEqual(["pulse", ""]);
    expect(await read("group", ...properties)).toEqual(["", "scroll"]);
    expect(await read("title", ...properties)).toEqual(["", ""]);
  });

  it("leaves a pinned bar's legacy arrival intact under a column with a desktop entrance", async () => {
    const css = themeLookSheet(LOOK_SCOPE, { funnel: { column: {
      "motion.in.type@desktop": "slide", "motion.in.distance@desktop": -16, "motion.in.duration_ms@desktop": 240,
      "motion.in.delay_ms@desktop": 50, "motion.in.curve@desktop": "ease-in",
    } } }, bp);
    await page.setContent(`<!doctype html><style>${css}</style>
      <main id="lg-funnel-root"><section id="column" class="lg-frame-region" data-frame-region="section_slot">
        <button id="pin" class="lg-continue" data-lg-stick="bottom" data-lg-stick-arrive>Continue</button>
      </section></main>`);
    const properties = ["type", "distance", "duration_ms", "delay_ms", "curve"].map(key => "--lg-look-motion-in-" + key);
    expect(await read("column", ...properties)).toEqual(["slide", "-16px", "240ms", "50ms", "ease-in"]);
    expect(await read("pin", ...properties)).toEqual(["", "", "", "", ""]);
  });

  it("does not mark the progress row when its parent is hidden by a look", async () => {
    const css = themeLookSheet(LOOK_SCOPE, { saved: { page: { "box.visible": false } } }, bp);
    await page.setContent(`<!doctype html><style>${css}</style>
      <main id="lg-funnel-root">
        <div id="row" class="lg-frame-region lg-frame-progress lg-frame-progress--with-back" data-frame-region="progress">
          <div data-lg-dyn-progress="dyn_sections"></div>
        </div>
      </main>`);
    expect(await read("lg-funnel-root", "--lg-look-off", "display")).toEqual(["1", "none"]);
    expect(await read("row", "--lg-look-off")).toEqual([""]);
  });
});

it("keeps the no-look theme and part sheets byte-empty across screens", () => {
  expect(themeLookSheet(LOOK_SCOPE, undefined, bp)).toBe("");
  expect(themeLookSheet(LOOK_SCOPE, { saved: {}, funnel: {} }, bp)).toBe("");
  expect(partLookSheet(LOOK_SCOPE, [{ children: [{}] }, { children: [{ look: {} }] }], bp)).toBe("");
});
