import { mkdirSync } from "node:fs";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ready } from "./helpers/page-ready";
import { EDITOR, openKit } from "./helpers/t02-nothing-lost";

const repair = "@media(max-width:900px){html[data-developer] [data-builder-studio] .studio-topbar{flex-wrap:wrap}}";
const shared = "[data-builder-studio] .studio-topbar[data-studio-topbar]";
const source = process.env.DEVHEAD_LIVE === "1" ? "live" : "candidate";
const base = "/admin/leadgen/";
let kit: Awaited<ReturnType<typeof openKit>>;
let developer: string, edit: string;

beforeAll(async () => {
  kit = await openKit({ seedOffers: false, hasTouch: true });
  const { sections } = await kit.quote("Synthetic", [{ headline: "Choose", parts: [
    { type: "ButtonAnswerGroup", question_id: "q_choice", question_key: "colour", internal_field: "colour",
      answer_type: "enum", required: false, props: { label: "Colour" },
      choices: ["Blue", "Red"].map(label => ({ label, value: label, analytics_id: label.toLowerCase() })) },
    { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
  ] }]);
  developer = base + "developer?section=" + sections[0];
  edit = base + "sections/" + sections[0] + "/edit";
});
afterAll(async () => { await kit?.close(); kit?.database.close(); });

it("serves the open settings only on Developer tools and keeps the shared header rules intact", async () => {
  for (const path of [developer, edit, edit + "?inspector=1"]) {
    const response = await kit.ask(path, { method: "GET" });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html.includes("<html data-developer")).toBe(path === developer);
    expect(html.includes("html[data-developer] .studio-topbar{flex-wrap:wrap}")).toBe(path === developer);
    if (path !== developer) expect(html.includes(repair)).toBe(false);
    expect(html.includes(shared + "{position:relative;z-index:20;flex-wrap:nowrap;font-size:12.5px}"))
      .toBe(source === "candidate" && !path.includes("inspector=1"));
  }
}, 30_000);

async function open(width: number, path: string) {
  const page = await kit.open(width, width === 1280 ? 900 : 844);
  await page.route("**/lg/runtime/lgfonts/**", async route => {
    const res = await leadgenPublicRouter.request(new URL(route.request().url()).pathname, undefined,
      { ...kit.env, EDGE_INNER: "1" } as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  expect((await page.goto(EDITOR + path))?.status()).toBe(200);
  await page.locator("[data-studio-topbar]").waitFor();
  if (path === developer) await page.locator(".developer-settings[open] [data-preview-in]").waitFor();
  await ready(page);
  await page.evaluate(async () => { await (globalThis as any).document.fonts.ready; });
  return page;
}

// Take both readings in one task, so a late response cannot change a label between samples.
async function compare(page: Page) {
  return page.evaluate(({ repair, shared }) => {
    const win = globalThis as any, doc = win.document, bar = doc.querySelector("[data-studio-topbar]");
    const style = [...doc.querySelectorAll("style")].find(s => s.textContent.includes(repair));
    const sheet = doc.createElement("style");
    doc.head.append(sheet);
    const snapshot = () => JSON.stringify([bar, ...bar.querySelectorAll("*")].map(el => {
      const css = win.getComputedStyle(el);
      return [el.getBoundingClientRect().toJSON(), [...css].map(key => [key, css.getPropertyValue(key)])];
    }));
    const boxes = () => ({
      wrap: win.getComputedStyle(bar).flexWrap, scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth,
      boxes: Object.fromEntries(["[data-studio-topbar]", "#lg-section-name", ".developer-settings", "[data-preview-in]",
        "[data-preview-site]", "[data-preview-frame]", "[data-preview-show]", "#lg-section-save"].map(selector => {
        const el = doc.querySelector(selector);
        if (!el) return [selector, null];
        const { x, y, width, height } = el.getBoundingClientRect();
        const onScreen = x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= win.innerWidth && y + height <= win.innerHeight;
        const hit = onScreen && el.contains(doc.elementFromPoint(x + width / 2, y + height / 2));
        return [selector, { x, y, width, height, onScreen, hit }];
      })),
    });
    const actual = boxes(), before = snapshot();
    // Strip the actual line on Developer tools. Also challenge both editors with that very rule.
    const original = style?.textContent;
    if (style) style.textContent = original.replace(repair, "");
    else sheet.textContent = repair;
    const unchanged = before === snapshot();
    sheet.textContent = "";
    // Release 2 also wraps the shared bar on phones. Keep that protection in
    // the snapshot above, then isolate the original nowrap overflow control.
    const rules = [...doc.styleSheets].filter(s => !s.href).flatMap(s => [...s.cssRules]);
    const mobile = rules.filter(r => r instanceof win.CSSMediaRule && win.matchMedia(r.conditionText).matches)
      .flatMap(r => [...r.cssRules]).find(r => r.selectorText === shared && r.style.flexWrap === "wrap");
    if (mobile) mobile.style.removeProperty("flex-wrap");
    // The Developer rule must still work independently of the shared mobile rule.
    if (style) sheet.textContent = repair;
    const repairAlone = before === snapshot();
    sheet.textContent = "";
    const rule = rules.find(r => r.selectorText === shared);
    const was = rule?.style.flexWrap;
    if (!rule) sheet.textContent = shared + "{flex-wrap:nowrap}";
    const on = boxes();
    if (rule) rule.style.removeProperty("flex-wrap");
    sheet.textContent = "";
    const off = boxes();
    sheet.remove();
    if (rule) rule.style.flexWrap = was;
    if (mobile) mobile.style.flexWrap = "wrap";
    if (style) style.textContent = original;
    return { actual, unchanged, repairAlone, on, off, foundRepair: !!style, foundMobileWrap: !!mobile };
  }, { repair, shared });
}

it.each([390, 1280, 360])("Developer tools at %ipx", async width => {
  const page = await open(width, developer);
  try {
    const dir = process.env.DEVHEAD_PICTURES;
    if (dir && width !== 360) {
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: dir + "/" + source + "-" + width + ".png" });
    }
    const { actual, unchanged, repairAlone, on, off, foundRepair, foundMobileWrap } = await compare(page);
    console.log(JSON.stringify({ source, width, actual, sharedNowrapOnWithoutRepair: on, sharedNowrapOffWithoutRepair: off }));
    if (width === 1280) {
      expect(unchanged, "all header rectangles and computed properties").toBe(true);
      return;
    }
    expect(actual.scrollWidth).toBeLessThanOrEqual(actual.clientWidth);
    expect(actual.clientWidth).toBeLessThanOrEqual(width);
    expect(actual.wrap).toBe("wrap");
    if (source === "candidate") {
      expect(foundRepair).toBe(true);
      expect(foundMobileWrap).toBe(true);
      expect(unchanged, "shared mobile rule alone keeps the header identical").toBe(true);
      expect(repairAlone, "Developer rule alone keeps the header identical").toBe(true);
      expect(on.wrap).toBe("nowrap");
      expect(on.scrollWidth).toBeGreaterThan(on.clientWidth);
      expect(off.wrap).toBe("wrap");
    }
    for (const selector of ["[data-studio-topbar]", ".developer-settings", "[data-preview-in]", "[data-preview-site]",
      "[data-preview-frame]", "#lg-section-name", "[data-preview-show]", "#lg-section-save"]) {
      expect(actual.boxes[selector]?.onScreen, selector).toBe(true);
    }
    const name = page.locator("#lg-section-name");
    expect(await name.inputValue()).toBe("Synthetic 1");
    expect(await name.evaluate((el: any) => el.clientWidth >= 60 && el.scrollWidth <= el.clientWidth)).toBe(true);
    // Save is disabled for an unmodified section. Check the hit targets before Playwright can scroll them into view.
    await name.fill("Synthetic 2");
    for (const selector of ["[data-preview-show]", "#lg-section-save"]) {
      expect(actual.boxes[selector]?.hit, selector).toBe(true);
      await page.locator(selector).tap({ trial: true });
    }
  } finally { await page.context().close(); }
}, 60_000);

it.each([360, 390, 1280])("leaves both section editors unchanged at %ipx", async width => {
  for (const path of [edit, edit + "?inspector=1"]) {
    const page = await open(width, path);
    try {
      expect(await page.locator("html[data-developer]").count()).toBe(0);
      expect((await compare(page)).unchanged, path).toBe(true);
    } finally { await page.context().close(); }
  }
}, 90_000);
