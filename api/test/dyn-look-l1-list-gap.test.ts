// R-k (fix1e; X32 + S0 G1 card 004): a place.above_after value on a role whose elements are the items of a row-based
// container (grid, or flex in any direction or wrap) spaces the rows and never offsets two items of one row: the items
// of a row share one top, rows (or a one-column list's items) are exactly the stored value apart, and the gap after
// another role (the headline right above the list) is drawn above the whole first row. Every container is read from
// the shipped role files (RoleElement.list); a role element that sits in one of these containers without `list` fails.
// Drawn with the shipped roles through themeLookSheet (lookCss + lookSideCss, as every place draws) and measured in
// Chromium (Playwright; skipped where no browser is installed). Block flow keeps the margin (the regression case).
// Planted: the item margin drawn back (the pre-fix drawing) must split a row again.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { ROLES, themeLookSheet, type Looks } from "../src/public/leadgen/look/index";

const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
const BP = { desktopMin: "640px" };
const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser | undefined;
afterAll(async () => { await browser?.close(); });

// One fixture per row-based container an answer card sits in (live CSS: designs/default-funnel/styles.ts .lg-card-grid
// and .lg-answer-group `display: grid`; r6-p02/multi-css.ts the stacked flex column; l9/plan-css.ts .l9-plans flex wrap).
type Fixture = { name: string; list: string; cols: number; open: string; item: string };
const FIXTURES: Fixture[] = [
  { name: "card grid, 2 columns", list: ".lg-card-grid", cols: 2,
    open: '<div class="lg-card-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">',
    item: '<button class="lg-card" data-lg-choice>x</button>' },
  { name: "answer group, 2 columns", list: ".lg-answer-group", cols: 2,
    open: '<div class="lg-answer-group" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">',
    item: '<button class="lg-btn lg-btn-answer" data-lg-choice>x</button>' },
  { name: "card grid as a one-column list", list: ".lg-card-grid", cols: 1,
    open: '<div class="lg-card-grid" data-btn-layout="list" style="display:grid;grid-template-columns:1fr;gap:8px">',
    item: '<button class="lg-card" data-lg-choice>x</button>' },
  { name: "stacked card grid (flex column)", list: ".lg-card-grid", cols: 1,
    open: '<div class="lg-card-grid" data-multi-buttons="stack" style="display:flex;flex-direction:column;gap:8px">',
    item: '<button class="lg-card" data-lg-choice>x</button>' },
  { name: "plans (flex wrap, 2 per line)", list: ".l9-plans", cols: 2,
    open: '<div class="l9-plans" style="display:flex;flex-wrap:wrap;gap:8px">',
    item: '<label data-l9-plan="p" style="display:block;width:180px">x</label>' },
];
const STYLE = "<style>body{margin:0;width:400px} h1{margin:0 0 9px;line-height:32px;font-size:20px}" +
  " .lg-card,.lg-btn-answer,[data-l9-plan]{box-sizing:border-box;height:40px;padding:6px;margin:0;border:0}</style>";
const L = (looks: Record<string, Record<string, number>>) => looks as unknown as Looks;
const sheetOf = (looks: Record<string, Record<string, number>>) => themeLookSheet(SCOPE, { saved: L(looks) }, BP);

/** The boxes (top, bottom) of the headline and the 4 items, drawn with `sheet`. */
async function boxes(fixture: Fixture, sheet: string): Promise<{ head: { top: number; bottom: number }; items: { top: number; bottom: number }[] }> {
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  try {
    const items = Array.from({ length: 4 }, () => fixture.item).join("");
    await page.setContent(`<!doctype html>${STYLE}<style>${sheet}</style><body><div id="lg-funnel-root">` +
      `<h1 class="lg-headline">Heading</h1>${fixture.open}${items}</div></div></body>`);
    return await page.evaluate(`(() => { const box = e => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
      const root = document.getElementById("lg-funnel-root");
      return { head: box(root.querySelector("h1")), items: [...root.lastElementChild.children].map(box) }; })()`) as never;
  } finally { await page.close(); }
}
/** Problems of one drawing: items of a row at different tops, a row gap other than `gap`, a first-row gap other than `head`. */
function problems(fixture: Fixture, drawn: Awaited<ReturnType<typeof boxes>>, gap: number | null, head: number | null): string[] {
  const rows: { top: number; bottom: number }[][] = [];
  drawn.items.forEach((item, i) => (rows[Math.floor(i / fixture.cols)] ??= []).push(item));
  const out: string[] = [];
  rows.forEach((row, r) => {
    if (new Set(row.map(item => item.top)).size > 1) out.push(`row ${r + 1}: item tops ${row.map(item => item.top).join(" / ")}`);
    if (r > 0 && gap !== null) {
      const between = Math.min(...row.map(item => item.top)) - Math.max(...rows[r - 1]!.map(item => item.bottom));
      if (between !== gap) out.push(`rows ${r} → ${r + 1}: ${between} px apart, stored ${gap}`);
    }
  });
  if (head !== null) {
    const above = Math.min(...rows[0]!.map(item => item.top)) - drawn.head.bottom;
    if (above !== head) out.push(`headline → first row: ${above} px, stored ${head}`);
  }
  return out;
}

describe("R-k the role files name every row-based container an answer card sits in", () => {
  const card = ROLES.find(role => role.id === "answer_card")!;
  it.each(FIXTURES.map(f => f.list).filter((list, i, all) => all.indexOf(list) === i))("%s is declared as a list", list => {
    const declared = card.elements.filter(el => (el as { list?: string }).list === list);
    expect(declared.length, `answer_card elements with list "${list}"`).toBeGreaterThan(0);
  });
  it("every answer_card element whose items sit in one of those containers declares it", () => {
    const lists = new Set(FIXTURES.map(f => f.list));
    const missing = card.elements.filter(el => [...lists].some(list => el.selector.startsWith(list + " > ") || (list === ".l9-plans" && el.selector === "[data-l9-plan]")))
      .filter(el => (el as { list?: string }).list === undefined).map(el => `${el.part} ${el.selector}`);
    expect(missing).toEqual([]);
  });
});

describe.skipIf(!hasBrowser)("R-k the gap between answer cards spaces rows, never cards within a row (Chromium)", () => {
  it.each(FIXTURES)("$name: place.above_after.answer_card = 12", async fixture => {
    expect(problems(fixture, await boxes(fixture, sheetOf({ answer_card: { "place.above_after.answer_card": 12 } })), 12, null)).toEqual([]);
  }, 60_000);
  it.each(FIXTURES)("$name: place.above_after.headline = 20 (the headline right above the list)", async fixture => {
    expect(problems(fixture, await boxes(fixture, sheetOf({ answer_card: { "place.above_after.headline": 20 } })), null, 20)).toEqual([]);
  }, 60_000);
  it.each(FIXTURES)("$name: both values stored", async fixture => {
    const looks = { answer_card: { "place.above_after.answer_card": 12, "place.above_after.headline": 20 } };
    expect(problems(fixture, await boxes(fixture, sheetOf(looks)), 12, 20)).toEqual([]);
  }, 60_000);
  // place.above (17) spaces the rows too, and each after value wins over it where it applies (check 7 saves them together).
  const WITH_ABOVE: [string, Record<string, number>, number, number][] = [
    ["place.above = 17", {}, 17, 17],
    ["place.above = 17 and place.above_after.headline = 20", { "place.above_after.headline": 20 }, 17, 20],
    ["place.above = 17 and both after values", { "place.above_after.answer_card": 12, "place.above_after.headline": 20 }, 12, 20],
  ];
  it.each(FIXTURES.flatMap(f => WITH_ABOVE.map(([what, after, gap, head]) => ({ ...f, what, after, gap, head }))))(
    "$name: $what", async ({ what: _what, after, gap, head, ...fixture }) => {
      const looks = { answer_card: { "place.above": 17, ...after } };
      expect(problems(fixture, await boxes(fixture, sheetOf(looks)), gap, head)).toEqual([]);
    }, 60_000);
  it("planted: the item margin drawn back splits a two-column row again", async () => {
    const fixture = FIXTURES[0]!;
    const planted = sheetOf({ answer_card: { "place.above_after.answer_card": 12 } }) +
      `${SCOPE} .lg-card-grid > .lg-card[data-lg-choice] + .lg-card[data-lg-choice]{margin-top:12px!important}`;
    expect(problems(fixture, await boxes(fixture, planted), 12, null).length).toBeGreaterThan(0);
  }, 60_000);
});

describe.skipIf(!hasBrowser)("R-k regression: block flow keeps the margin (Chromium)", () => {
  it("place.above_after.headline = 15 between two headlines in block flow", async () => {
    browser ??= await chromium.launch();
    const page = await browser.newPage();
    try {
      await page.setContent(`<!doctype html>${STYLE}<style>${sheetOf({ headline: { "place.above_after.headline": 15 } })}</style>` +
        `<body><div id="lg-funnel-root"><h1 class="lg-headline" id="a">A</h1><h1 class="lg-headline" id="b">B</h1></div></body>`);
      expect(await page.evaluate(`Math.round(document.getElementById("b").getBoundingClientRect().top - document.getElementById("a").getBoundingClientRect().bottom)`)).toBe(15);
    } finally { await page.close(); }
  }, 60_000);
});
