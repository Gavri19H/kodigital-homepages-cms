// T108: how the Scale of a document is measured and judged. Every digit gets a Range of its own, in the document it is drawn in:
// the box of a number doesn't show that its digits are stacked.
import type { Frame } from "./t41-stage";
declare const document: any, NodeFilter: any, innerWidth: number; // eslint-disable-line @typescript-eslint/no-explicit-any

type Side = "left" | "centre" | "right";
interface Mark { words: string; digits: { x: number; right: number; y: number; bottom: number }[] }
export interface Drawn { wide: number; scale: number; bar: { x: number; right: number; y: number; bottom: number }; numbers: Mark[]; labels: Mark[] }
/** [number, how it stands, where on the bar in %]; null = the numbers are off. */
export type Expected = [string, Side, number][] | null;
export const TO_100: Expected = [["0", "left", 0], ["50", "centre", 50], ["100", "right", 100]];
export const TO_125: Expected = [["0", "left", 0], ["50", "centre", 40], ["100", "centre", 80], ["125", "right", 100]];
const PIXEL = 0.5; // nearest pixel

/** The Scale that shows in this document, or null while there is none. */
const measure = (f: Frame): Promise<Drawn | null> => f.evaluate(() => {
  const shows = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length > 0;
  const bar = [...document.querySelectorAll("[data-lg-dyn-scale-bar]")].find(shows);
  if (!bar) return null;
  const part = bar.closest(".lg-dyn-visual"), zones = [...part.querySelectorAll("[data-lg-dyn-scale-zone]")];
  const box = (r: any) => ({ x: r.left, right: r.right, y: r.top, bottom: r.bottom });
  const numbers: any[] = [], labels: any[] = [], walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const label = zones.some((z: any) => z.contains(node)), words = label ? node.data.trim() : node.data.trim().replace(/,/g, ""); // 1,180 = 1180
    if (!words || !shows(node.parentElement) || (!label && !/^\d+$/.test(words))) continue;
    const digits = [...node.data].flatMap((c: string, i: number) => {
      if (!c.trim()) return [];
      const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
      return [box(range.getBoundingClientRect())];
    });
    (label ? labels : numbers).push({ words, digits });
  }
  const b = bar.getBoundingClientRect();
  return { wide: innerWidth, scale: b.width / bar.offsetWidth, bar: box(b), numbers, labels };
});
/** Reads until nothing has moved for four readings in a row. */
export async function settled(where: () => Promise<Frame>): Promise<Drawn> {
  let last = "", calm = 0, why = "no Scale shows";
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 150))) {
    const now = await where().then(measure).catch(e => { why = String(e).slice(0, 200); return null; }), said = JSON.stringify(now);
    calm = now && said === last ? calm + 1 : 0; last = said;
    if (calm >= 3) return now!;
  }
  throw new Error(`SET-UP: the Scale didn't come to rest: ${why}; last: ${last.slice(0, 600)}`);
}

export const round = (n: number) => Math.round(n * 100) / 100;
const edges = (m: Mark) => ({ left: Math.min(...m.digits.map(d => d.x)), right: Math.max(...m.digits.map(d => d.right)), top: Math.min(...m.digits.map(d => d.y)), bottom: Math.max(...m.digits.map(d => d.bottom)) });
/** What is wrong with a drawn Scale, in words; an empty list = as the page asks. */
export function wrong(d: Drawn, expected: Expected, wide: number): string[] {
  const out: string[] = [], room = PIXEL * d.scale, width = d.bar.right - d.bar.x;
  if (Math.abs(d.wide - wide) > 20) out.push(`the page is ${d.wide} wide, not ${wide}`);
  const names = d.labels.map(m => m.words);
  if (names.join() !== "Low,High") out.push(`labels: ${JSON.stringify(names)}`);
  const labelsTop = Math.min(...d.labels.map(m => edges(m).top));
  if (!(labelsTop >= d.bar.bottom)) out.push("the labels aren't under the bar");
  if (!expected) {
    if (d.numbers.length) out.push(`numbers show: ${JSON.stringify(d.numbers.map(m => m.words))}`);
    const line = edges(d.labels[0]!), gap = labelsTop - d.bar.bottom;
    if (!(gap < line.bottom - line.top)) out.push(`a row is kept free: ${round(gap)} px between bar and labels, a line is ${round(line.bottom - line.top)}`);
    return out;
  }
  const found = d.numbers.map(m => m.words);
  if (found.join() !== expected.map(e => e[0]).join()) return [...out, `numbers: ${JSON.stringify(found)}`];
  const middles = d.numbers.flatMap(m => m.digits.map(one => (one.y + one.bottom) / 2));
  if (Math.max(...middles) - Math.min(...middles) > room)
    out.push(`not on one line, the digits' middles under the bar: ${d.numbers.map(m => `${m.words}: ${m.digits.map(one => round((one.y + one.bottom) / 2 - d.bar.bottom)).join("/")}`).join(", ")}`);
  expected.forEach(([words, side, percent], i) => {
    const e = edges(d.numbers[i]!), want = d.bar.x + width * percent / 100, got = side === "left" ? e.left : side === "right" ? e.right : (e.left + e.right) / 2;
    if (Math.abs(got - want) > room) out.push(`${words} is ${round(got - want)} px beside its place (${side} at ${percent}%)`);
    if (e.top < d.bar.bottom - room) out.push(`${words} reaches into the bar`);
    if (e.bottom > labelsTop + room) out.push(`${words} reaches ${round(e.bottom - labelsTop)} px into the labels`);
  });
  return out;
}

/** How much of the labels each number covers, in px² of an unscaled page. */
const covers = (d: Drawn, m: Mark) => d.labels.flatMap(l => l.digits).reduce((sum, l) => sum + m.digits.reduce((all, n) =>
  all + Math.max(0, Math.min(n.right, l.right) - Math.max(n.x, l.x)) * Math.max(0, Math.min(n.bottom, l.bottom) - Math.max(n.y, l.y)), 0), 0) / d.scale ** 2;
/** Where a number stands from its own point on the bar, unscaled: its left and right edge, and its line under the bar. */
const stands = (d: Drawn, m: Mark, percent: number) => { const e = edges(m), at = d.bar.x + (d.bar.right - d.bar.x) * percent / 100; return { left: (e.left - at) / d.scale, right: (e.right - at) / d.scale, top: (e.top - d.bar.bottom) / d.scale, bottom: (e.bottom - d.bar.bottom) / d.scale }; };
/** What an editor's view draws in another way than the visitor's page. */
export function unlike(d: Drawn, theirs: Drawn, expected: NonNullable<Expected>): string[] {
  const out: string[] = [];
  expected.forEach(([words, , percent], i) => {
    const mine = d.numbers[i], other = theirs.numbers[i];
    if (!mine || !other) { out.push(`${words} is missing`); return; }
    const a = stands(d, mine, percent), b = stands(theirs, other, percent);
    for (const side of ["left", "right", "top", "bottom"] as const) if (Math.abs(a[side] - b[side]) > PIXEL) out.push(`${words}'s ${side} edge is ${round(a[side] - b[side])} px off the visitor's`);
    if (covers(d, mine) > covers(theirs, other) + 1) out.push(`${words} covers ${round(covers(d, mine))} px² of the labels, the visitor's ${round(covers(theirs, other))}`);
  });
  return out;
}
/** The space between neighbouring numbers, unscaled; below 0 they overlap. */
export const gaps = (d: Drawn) => d.numbers.slice(1).map((m, i) => `${d.numbers[i]!.words}-${m.words}: ${round((edges(m).left - edges(d.numbers[i]!).right) / d.scale)} px`).join(", ");
