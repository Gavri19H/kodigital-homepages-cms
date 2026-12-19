// S2-T3u (G2): a stored size.width on answer_text sets the answer title's width, on card answers (.lg-card-title, a
// span) and on card-layout button answers (.lg-tscard-title, a span), whether the card or button lays its words out as
// flex (the title is a flex item) or as block (the title is an inline span, where a width alone draws nothing).
// The plain answer button is answer_text's own element: a stored width keeps its own flex layout.
// Drawn with the shipped roles through themeLookSheet (as every place draws) and measured in Chromium (Playwright;
// skipped where no browser is installed). Planted: the same sheet plus a rule forcing the title back to display:inline
// must fail. Neutral values only.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { themeLookSheet, type Looks } from "../src/public/leadgen/look/index";

const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
const BP = { desktopMin: "640px" };
const WIDTH = 120;
const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser | undefined;
afterAll(async () => { await browser?.close(); });

// The answer markup (components/presets.ts: renderCardGrid's `.lg-card-title`, buttonInnerContent's `.lg-tscard-title`)
// in its two layouts: the card or button a flex container (the title a flex item) or a block (the title inline).
type Fixture = { name: string; html: string; title: string };
const CARD_TITLE = '<span class="lg-card-title">Option</span><span class="lg-card-desc">More words</span>';
const BUTTON_TITLE = '<span class="lg-tscard-title">Option</span><span class="lg-tscard-subtitle">More words</span>';
const FIXTURES: Fixture[] = [
  { name: "card answer, card display flex", title: ".lg-card-title",
    html: `<div class="lg-card-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">` +
      `<button class="lg-card" data-lg-choice="a" style="display:flex;flex-direction:column;align-items:center">${CARD_TITLE}</button></div>` },
  { name: "card answer, card display block", title: ".lg-card-title",
    html: `<div class="lg-card-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">` +
      `<button class="lg-card" data-lg-choice="a" style="display:block">${CARD_TITLE}</button></div>` },
  { name: "button answer, button display inline-flex", title: ".lg-tscard-title",
    html: `<div class="lg-answer-group" data-btn-layout="card" style="display:grid;grid-template-columns:1fr;gap:8px">` +
      `<button class="lg-btn lg-btn-answer lg-tscard" data-lg-choice="a" style="display:inline-flex;align-items:center">${BUTTON_TITLE}</button></div>` },
  { name: "button answer, button display block", title: ".lg-tscard-title",
    html: `<div class="lg-answer-group" data-btn-layout="card" style="display:grid;grid-template-columns:1fr;gap:8px">` +
      `<button class="lg-btn lg-btn-answer lg-tscard" data-lg-choice="a" style="display:block">${BUTTON_TITLE}</button></div>` },
];
// The design draws .lg-btn inline-flex from its own scoped sheet (designs/default-funnel/styles.ts btnBase), not inline.
const PLAIN = '<style>[data-funnel-design] .lg-btn{display:inline-flex;align-items:center;justify-content:center}</style>' +
  `<div data-funnel-design="d"><div class="lg-answer-group" style="display:grid;grid-template-columns:1fr;gap:8px">` +
  `<button class="lg-btn lg-btn-answer" data-lg-choice="a">Option</button></div></div>`;
const STYLE = "<style>body{margin:0;width:400px} button{box-sizing:border-box;padding:6px;margin:0;border:0;font:16px/20px sans-serif}</style>";
const sheetOf = (looks: Record<string, Record<string, string>>) => themeLookSheet(SCOPE, { saved: looks as unknown as Looks }, BP);

/** The width and computed display of `target` in `html`, drawn with `sheet`. */
async function measure(html: string, target: string, sheet: string): Promise<{ width: number; display: string }> {
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html>${STYLE}<style>${sheet}</style><body><div id="lg-funnel-root">${html}</div></body>`);
    return await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(target)});
      return { width: Math.round(el.getBoundingClientRect().width * 100) / 100, display: getComputedStyle(el).display }; })()`) as never;
  } finally { await page.close(); }
}

const STORED = { answer_text: { "size.width": `${WIDTH}px` } };

describe.skipIf(!hasBrowser)("S2-T3u answer_text size.width sets the title's width (Chromium)", () => {
  it.each(FIXTURES)(`$name: the title box is ${WIDTH} px wide`, async fixture => {
    const drawn = await measure(fixture.html, fixture.title, sheetOf(STORED));
    console.log(`t3u ${fixture.name}: ${fixture.title} ${JSON.stringify(drawn)}`);
    expect(drawn.width, `${fixture.title} width`).toBe(WIDTH);
  }, 60_000);

  it("with no width stored the titles draw as before (the sheet writes nothing for them)", async () => {
    expect(sheetOf({ answer_text: {} })).toBe("");
    for (const fixture of FIXTURES) {
      const drawn = await measure(fixture.html, fixture.title, "");
      expect(drawn.width, `${fixture.name}: the title keeps its own width`).not.toBe(WIDTH);
    }
  }, 60_000);

  it(`the plain answer button (answer_text's own element) is ${WIDTH} px wide and keeps its own flex layout`, async () => {
    const target = ".lg-btn-answer";
    const before = await measure(PLAIN, target, "");
    const drawn = await measure(PLAIN, target, sheetOf(STORED));
    console.log(`t3u plain button: no look ${JSON.stringify(before)} | stored ${JSON.stringify(drawn)}`);
    expect(drawn).toEqual({ width: WIDTH, display: before.display });
  }, 60_000);

  it("planted: the same sheet plus a rule forcing the title back to display:inline fails", async () => {
    const planted = sheetOf(STORED) + `${SCOPE} :is(.lg-card-title,.lg-tscard-title){display:inline!important}`;
    const failed: string[] = [];
    for (const fixture of FIXTURES) {
      const drawn = await measure(fixture.html, fixture.title, planted);
      console.log(`t3u planted ${fixture.name}: ${JSON.stringify(drawn)}`);
      if (drawn.width !== WIDTH) failed.push(fixture.name);
    }
    // A flex item's display is blockified (the inline rule is inert there); the block layouts draw the title inline again.
    expect(failed, "the planted rule is caught").toEqual(["card answer, card display block", "button answer, button display block"]);
  }, 60_000);
});
