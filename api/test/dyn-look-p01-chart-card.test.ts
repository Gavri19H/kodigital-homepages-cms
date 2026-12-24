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
/** The test page's own theme has Charts > Labels, and with it a box stays painted: these charts stand under a theme without any. */
const NO_LABELS: Obj = {};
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

async function all(part: Obj, selector: string, width: number, funnelLooks?: Looks, saved?: Looks, place: "page" | "canvas" = "page", dyn?: Obj) {
  await page.setViewportSize({ width, height: 900 });
  html = (await drawFourPlaces(lookFixture({ parts: [part], funnelLooks, ...((saved || dyn) && { theme: { ...(saved && { looks: saved }), ...(dyn && { dyn }) } }) }), width))[place];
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
  it.each([["part-line-chart", "line"], ["part-bars-chart", "bars"], ["part-scale", "scale"]])("%s: the area colour reaches the drawing, the box stays as it was", async (entry, kind) => {
    const part = { ...makePart(entry, 1) } as Obj, host = `div.lg-dyn-visual--${kind}`;
    delete part.look;
    // The page can hold charts of other screens: the one that carries the look, and the same one without it.
    for (const place of ["page", "canvas"] as const) {
      const draw = (node: Obj) => all(node, host, width, undefined, undefined, place, NO_LABELS);
      const before = await draw(part), after = await draw({ ...part, look: { chart_drawing: { "box.fill.colour": "#12AB34" } } });
      const at = after.findIndex(el => el.own), drawn = after[at]!, plain = before[at]!;
      expect(after.filter(el => el.own)).toHaveLength(1);
      expect(after).toHaveLength(before.length);
      expect(drawn.area).toBe("rgb(18, 171, 52)");
      expect([drawn.box, drawn.words], place).toEqual([plain.box, plain.words]);
      expect(drawn.box, place).toBe("rgba(0, 0, 0, 0)");
    }
  }, TIMEOUT);

  // S0-0167: words over a chart were chosen for the colour behind them, and a gradient lets its first colour through.
  const AREA = { "box.fill.colour": "#12AB34" };
  it.each<[string, Obj, Obj?, Obj?]>([
    ["the chart's own label colour", { chart_drawing: AREA, chart_label: { "text.colour": "#FFFFFF" } }],
    ["the theme's Charts > Labels", { chart_drawing: AREA }, undefined, { visuals: { labels: "card_background" } }],
    ["the drawing's own text colour", { chart_drawing: { ...AREA, "text.colour": "#FFFFFF" } }],
    ["a gradient without a second colour", { chart_drawing: { ...AREA, "box.fill.type": "gradient" } }],
    ["a gradient with a see-through second colour", { chart_drawing: { ...AREA, "box.fill.type": "gradient", "box.fill.colour2": { colour: "accent", strength: "light" } } }],
    ["a label colour of the part over the funnel's area colour", { chart_label: { "text.colour": "#FFFFFF" } }, { chart_drawing: AREA }],
  ])("the box keeps the area colour behind it: %s", async (_name, look, funnel, dyn) => {
    for (const place of ["page", "canvas"] as const) {
      // The page this case starts from: the same area colour at the same level, alone, leaves every box unpainted.
      const start = await all({ ...makePart("part-line-chart", 1) as Obj, ...(!funnel && { look: { chart_drawing: AREA } }) }, "div.lg-dyn-visual--line", width, funnel as Looks | undefined, undefined, place, NO_LABELS);
      expect(start.filter(el => el.area === "rgb(18, 171, 52)").length, place).toBeGreaterThan(0);
      expect(start.map(el => el.box), place).toEqual(start.map(() => "rgba(0, 0, 0, 0)"));
      const drawn = (await all({ ...makePart("part-line-chart", 1) as Obj, look }, "div.lg-dyn-visual--line", width, funnel as Looks | undefined, undefined, place, dyn ?? NO_LABELS)).filter(el => el.own);
      expect(drawn.map(el => el.box), place).toEqual(["rgb(18, 171, 52)"]);
    }
  }, TIMEOUT);

  it("a label background with a label colour stays", async () => {
    const look = { chart_label: { "box.fill.colour": "#12AB34", "text.colour": "#FFFFFF" } };
    const drawn = (await all({ ...makePart("part-line-chart", 1) as Obj, look }, "div.lg-dyn-visual--line", width, undefined, undefined, "page", NO_LABELS)).filter(el => el.own);
    expect(drawn.map(el => [el.box, el.words])).toEqual([["rgb(18, 171, 52)", "rgb(255, 255, 255)"]]);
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

  const SHOWN = /rgba\(0, 0, 0, 0\)/, GREEN = "rgb(18, 171, 52)";
  // The start of the gradient follows the colour the card has at that width, whatever level and width it is stored for.
  type Level = "own" | "funnel" | "saved theme";
  const levels: Level[] = ["own", "funnel", "saved theme"], widths = [["", true], ["@desktop", width === 1280], ["@phone", width === 390]] as const;
  it.each(levels.flatMap(gradient => levels.flatMap(colour => gradient === colour ? [] : widths.map(([at, here]) => [gradient, colour, at, here] as const))))(
    "gradient: %s, colour: %s%s", async (gradient, colour, at, here) => {
      const looks: Partial<Record<Level, Obj>> = { [gradient]: GRADIENT, [colour]: { info_card: { [`box.fill.colour${at}`]: "#12AB34" } } };
      const funnel = looks.funnel as unknown as Looks | undefined, saved = looks["saved theme"] as unknown as Looks | undefined;
      // The saved theme and the funnel are merged before they are drawn (mergeThemeLooks): their colour is the start itself.
      const merged = gradient !== "own" && colour !== "own";
      for (const place of ["page", "canvas"] as const) {
        const [drawn] = await all({ ...card({}), ...(looks.own && { look: looks.own }) }, CARD, width, funnel, saved, place);
        expect(drawn!.image, place).toContain("linear-gradient");
        expect(drawn!.box === GREEN, place).toBe(here);
        expect(merged ? drawn!.image.includes(GREEN) : SHOWN.test(drawn!.image), place).toBe(here);
      }
    }, TIMEOUT);

  it("an end colour for one width keeps the funnel's colour at the start", async () => {
    const look = { info_card: { ...(GRADIENT as Obj).info_card, "box.fill.colour2@desktop": "error", "box.fill.colour2@phone": "success" } };
    const drawn = await styles({ ...card({}), look }, CARD, width, { info_card: { "box.fill.colour": "#12AB34" } } as unknown as Looks);
    expect([drawn.box, SHOWN.test(drawn.image)]).toEqual(["rgb(18, 171, 52)", true]);
  }, TIMEOUT);

  it("a card inside a card with a colour of its own keeps the funnel's gradient start", async () => {
    const outer = { ...card({}), question_id: "c0", look: { info_card: { "box.fill.colour": "#12AB34" } }, children: [card({})] };
    const inner = 'div.lg-card-panel[data-question-id="c1"], [data-question-id="c1"] div.lg-card-panel';
    const [drawn, plain] = [await styles(outer, inner, width, GRADIENT), await styles({ ...outer, look: undefined }, inner, width, GRADIENT)];
    expect(drawn.image).toBe(plain.image);
    expect(SHOWN.test(drawn.image)).toBe(false);
  }, TIMEOUT);

  it("a start colour that is set is the start", async () => {
    const look = { info_card: { ...(GRADIENT as Obj).info_card, "box.fill.colour": "#12AB34" } };
    expect((await styles({ ...card({}), look }, CARD, width)).image).toContain("rgb(18, 171, 52)");
  }, TIMEOUT);
});
