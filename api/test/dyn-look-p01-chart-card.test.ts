// Item 71 (REQUESTS.csv file lines 2231 and 2242) · in Chromium, on the visitor page: a chart's area colour and label colour
// reach the drawing and leave the box around it alone; a card gradient with only an end colour starts as the old setting does.
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import type { Looks } from "../src/public/leadgen/look/index";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { teardown } from "./helpers/dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const TIMEOUT = 120_000;
let browser: Browser, page: Page, html = "";
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  const js = new Map([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const]);
  await page.route("**/*", route => {
    if (/^(fetch|xhr|ping)$/.test(route.request().resourceType())) return;
    const { pathname } = new URL(route.request().url()), script = js.get(pathname.split("/").pop()!);
    return pathname === "/" ? route.fulfill({ contentType: "text/html", body: html })
      : script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
  });
}, TIMEOUT);
afterAll(async () => { await browser?.close(); await teardown(); });

async function all(part: Obj, selector: string, width: number, funnelLooks?: Looks) {
  await page.setViewportSize({ width, height: 900 });
  html = (await drawFourPlaces(lookFixture({ parts: [part], funnelLooks }), width)).page;
  await page.goto("https://item71.invalid/", { waitUntil: "load" });
  await page.waitForTimeout(500);
  const found = await page.locator(selector).evaluateAll(els => els.map(el => {
    const css = (globalThis as Obj).getComputedStyle(el), area = css.getPropertyValue("--lg-dyn-visuals-fill"), words = css.getPropertyValue("--lg-dyn-visuals-labels");
    const probe = (value: string) => {
      const span = (globalThis as Obj).document.createElement("i");
      span.style.color = value;
      el.append(span);
      const seen = (globalThis as Obj).getComputedStyle(span).color;
      span.remove();
      return seen as string;
    };
    return { own: el.closest("[data-lg-look]") !== null, box: css.backgroundColor as string, words: css.color as string, image: css.backgroundImage as string, area: probe(area), labels: probe(words) };
  }));
  expect(found.length, selector).toBeGreaterThan(0);
  return found;
}
async function styles(...args: Parameters<typeof all>) {
  const found = await all(...args);
  expect(found, args[1]).toHaveLength(1);
  return found[0]!;
}

describe.each([390, 1280])("at %i px", width => {
  it.each([["part-line-chart", "line"], ["part-bars-chart", "bars"], ["part-scale", "scale"]])("%s: the colours reach the drawing, the box stays as it was", async (entry, kind) => {
    const part = { ...makePart(entry, 1) } as Obj, host = `div.lg-dyn-visual--${kind}`;
    delete part.look;
    // The page can hold charts of other screens: the one that carries the look, and the same one without it.
    const before = await all(part, host, width), after = await all({ ...part, look: { chart_drawing: { "box.fill.colour": "#12AB34" }, chart_label: { "text.colour": "#AB1234" } } }, host, width);
    const at = after.findIndex(el => el.own), drawn = after[at]!, plain = before[at]!;
    expect(after.filter(el => el.own)).toHaveLength(1);
    expect(after).toHaveLength(before.length);
    expect([drawn.area, drawn.labels]).toEqual(["rgb(18, 171, 52)", "rgb(171, 18, 52)"]);
    expect([drawn.box, drawn.words]).toEqual([plain.box, plain.words]);
  }, TIMEOUT);

  const card = (dyn: Obj, more: Obj = {}): Obj => ({ type: "CardPanel", question_id: "c1", props: { ...more, dyn }, children: [{ type: "TextBlock", question_id: "t1", props: { role: "body", text: "Words" } }] });
  const CARD = 'div.lg-card-panel[data-question-id="c1"], [data-question-id="c1"] div.lg-card-panel';
  const GRADIENT = { info_card: { "box.fill.type": "gradient", "box.fill.angle": 180, "box.fill.colour2": "accent" } } as unknown as Looks;

  it.each([["Card", {}], ["Outline only", { background: "outline" }]])("a gradient with only an end colour, on %s: as the old setting", async (_name, props) => {
    const old = await styles(card({ card_detail: { gradient_to: "accent" } }, props), CARD, width);
    expect(old.image).toContain("linear-gradient");
    expect((await styles({ ...card({}, props), look: GRADIENT }, CARD, width)).image).toBe(old.image);
  }, TIMEOUT);

  it("a card with its own solid colour shows that colour at the start", async () => {
    const own = { card_colour: { colour: "error", strength: "solid" } };
    const drawn = await styles({ ...card(own), look: GRADIENT }, CARD, width), plain = await styles(card(own), CARD, width);
    expect(drawn.image, "the start lets the card's own colour through").toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(drawn.box).toBe(plain.box);
  }, TIMEOUT);

  it("a card colour set for the whole funnel shows at the start of one card's gradient", async () => {
    const funnel = { info_card: { "box.fill.colour": "#12AB34" } } as unknown as Looks;
    const drawn = await styles({ ...card({}), look: GRADIENT }, CARD, width, funnel);
    expect([drawn.box, /rgba\(0, 0, 0, 0\)/.test(drawn.image)]).toEqual(["rgb(18, 171, 52)", true]);
  }, TIMEOUT);

  it("a start colour that is set is the start", async () => {
    const look = { info_card: { ...(GRADIENT as Obj).info_card, "box.fill.colour": "#12AB34" } };
    expect((await styles({ ...card({}), look }, CARD, width)).image).toContain("rgb(18, 171, 52)");
  }, TIMEOUT);
});
