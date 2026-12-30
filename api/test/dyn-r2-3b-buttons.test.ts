// Release 2, correction "plan buttons 12 px" (ruling S0-1129; DESIGN.md:18 and :26).
// A plan's five actions: 12 px inside left and right. Only where the row of three does not fit with 12 px it has 6 px.
// At 360 the three may take a second row (S0-1144): even with 6 px they need more than that screen has.
// At 423 the three fit with 12 px with nothing to spare (341 px on a line of the screen less 82): there and at 430 they must have it, in one row.
// At the other widths whether 12 px fits is worked out from what is measured.
import { expect, it } from "vitest";
import type { Locator } from "playwright";
import { ready } from "./helpers/page-ready";
import { more, openWorld, plans, showPlans, type Width } from "./helpers/dyn-t244-offer";

const LONG = 150_000, WIDE = 12, NARROW = 6;
const THREE = ["add-product-label", "remove-product", "open-id-lists"], TWO = ["refresh-id-lists", "type-id"];
const button = (action: string) => `[data-l8-action="${action}"]:visible`;

export interface Size {
  action: string; text: string; padLeft: number; padRight: number; left: number; right: number; top: number;
  /** The words and the two borders, without the space inside. */
  bare: number;
  cut: boolean; out: boolean;
}
export interface Row { buttons: Size[]; /** Where the line the buttons stand on ends. */ end: number }

/** The named buttons of one plan, from left to right as the page has them. */
const measure = (plan: Locator, actions: string[]) => plan.evaluate((card: any, actions) => {
  const w = card.ownerDocument.defaultView, n = (px: string) => parseFloat(px) || 0;
  const all = [...card.querySelectorAll("[data-l8-action]")].filter((e: any) => actions.includes(e.dataset.l8Action) && e.checkVisibility() && e.getBoundingClientRect().width > 0);
  const edge = card.getBoundingClientRect();
  const buttons = all.map((e: any) => {
    const c = w.getComputedStyle(e), r = e.getBoundingClientRect(), range = e.ownerDocument.createRange();
    range.selectNodeContents(e);
    const t = range.getBoundingClientRect(), borders = n(c.borderLeftWidth) + n(c.borderRightWidth);
    return { action: e.dataset.l8Action, text: e.innerText.trim(), padLeft: n(c.paddingLeft), padRight: n(c.paddingRight), left: r.left, right: r.right, top: r.top,
      bare: t.width + borders,
      cut: e.scrollWidth > e.clientWidth + 1 || t.left < r.left - 1 || t.right > r.right + 1 || t.top < r.top - 1 || t.bottom > r.bottom + 1,
      out: r.left < edge.left - 1 || r.right > edge.right + 1 || r.top < edge.top - 1 || r.bottom > edge.bottom + 1 || r.left < -1 || r.right > w.innerWidth + 1 };
  });
  // The nearest box around all of them that does not shrink to its content.
  let box = all[0]?.parentElement;
  while (box && box !== card && (!all.every((e: any) => box.contains(e)) || /^(inline|contents)/.test(w.getComputedStyle(box).display))) box = box.parentElement;
  const c = box && w.getComputedStyle(box);
  return { buttons, end: box ? box.getBoundingClientRect().right - n(c.borderRightWidth) - n(c.paddingRight) : 0 };
}, actions) as Promise<Row>;

const oneRow = (row: Row) => Math.max(...row.buttons.map(b => b.top)) - Math.min(...row.buttons.map(b => b.top)) <= 1;
/** Would the buttons share one line with this space inside? The gaps between them are the measured ones. */
export function fits(row: Row, inside: number): boolean {
  const gaps = row.buttons.slice(1).map((b, i) => Math.abs(b.top - row.buttons[i]!.top) <= 1 ? b.left - row.buttons[i]!.right : null);
  const other = Math.max(0, ...gaps.map(g => g ?? 0));
  const needed = row.buttons.reduce((sum, b) => sum + b.bare + 2 * inside, 0) + gaps.reduce<number>((sum, g) => sum + (g ?? other), 0);
  return row.buttons[0]!.left + needed <= row.end + 0.5;
}

/** What is wrong with the five buttons at this width; nothing = []. */
export function judge(width: number, three: Row, after: Row): string[] {
  const faults: string[] = [], two = after.buttons.filter(b => TWO.includes(b.action));
  if (three.buttons.map(b => b.action).join() !== THREE.join()) return ["SET-UP: not the three buttons: " + three.buttons.map(b => b.text).join(", ")];
  if (two.map(b => b.action).join() !== TWO.join()) return ["SET-UP: not Refresh and Type ID: " + after.buttons.map(b => b.text).join(", ")];
  const inside = (b: Size, want: string, good: (px: number) => boolean) => {
    if (!good(b.padLeft) || !good(b.padRight)) faults.push(`${b.text}: ${b.padLeft} and ${b.padRight} px inside, not ${want}`);
  };
  const wide = fits(three, WIDE);
  for (const b of three.buttons) {
    if (width === 390) inside(b, "6 (the ruling's own width)", px => px === NARROW);
    else if (width === 423 || width === 430) inside(b, "12 (from 423 on the three fit)", px => px === WIDE);
    else if (wide) inside(b, "12, and 12 fits here", px => px === WIDE);
    else if (fits(three, NARROW)) inside(b, "6, as 12 does not fit here", px => px === NARROW);
    else inside(b, "6 or less, as 6 does not fit here", px => px <= NARROW);
  }
  for (const b of two) inside(b, "12", px => px === WIDE);
  if (width !== 360 && !oneRow(three)) faults.push("the three are broken into a second row: tops " + three.buttons.map(b => Math.round(b.top)).join(", "));
  for (const b of [...three.buttons, ...after.buttons]) {
    if (b.cut) faults.push(b.text + ": cut");
    if (b.out) faults.push(b.text + ": outside its card or the screen");
  }
  return [...new Set(faults)];
}

for (const width of [360, 390, 423, 430, 600, 768, 1280]) it(`plan buttons at ${width} px`, async () => {
  const w = await openWorld(width as Width), p = w.page;
  try {
    expect(await p.evaluate(() => (globalThis as any).innerWidth), "SET-UP: the screen's width").toBe(width);
    await showPlans(p);
    const plan = plans(p).first();
    await more(plan).click();
    await plan.locator(button("open-id-lists")).waitFor();
    expect(await ready(p), "SET-UP: at rest after More").toBeTruthy();
    const three = await measure(plan, THREE);
    await plan.locator(button("open-id-lists")).click();
    for (const action of TWO) await plan.locator(button(action)).waitFor();
    expect(await ready(p), "SET-UP: at rest after Browse IDs").toBeTruthy();
    const after = await measure(plan, [...THREE, ...TWO]);
    process.stdout.write(`R2-3B-BUTTONS | ${width} | ${JSON.stringify({ line: await p.evaluate(() => (globalThis as any).document.documentElement.clientWidth), fits12: three.buttons.length ? fits(three, WIDE) : null, fits6: three.buttons.length ? fits(three, NARROW) : null, three, after })}\n`);
    expect(judge(width, three, after)).toEqual([]);
  } finally { await w.close(); }
}, LONG);
