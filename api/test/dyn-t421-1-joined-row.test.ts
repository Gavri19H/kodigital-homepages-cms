// T421: the shared design check on a row of tabs. Joined tabs are one bar (7 at its two ends, 0 between); a loose tab has its own corner.
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { judge } from "./helpers/cms-design";

let browser: Browser, page: Page;
beforeAll(async () => { browser = await chromium.launch(); page = await browser.newPage({ viewport: { width: 390, height: 400 } }); }, 60000);
afterAll(async () => { await browser?.close(); });

const FIRST = "7px 0 0 7px", MIDDLE = "0", LAST = "0 7px 7px 0", OWN = "7px";
/** One tab per corner, each in its own display:contents section with a hidden body, as in the look panel. */
async function corners(radii: string[], { gap = 0, sides = "outer" }: { gap?: number; sides?: "outer" | "each" } = {}): Promise<string[]> {
  const tabs = radii.map((radius, i) => {
    const left = sides === "each" || i === 0 ? 1 : 0, right = sides === "each" || i === radii.length - 1 ? 1 : 0;
    return `<section style="display:contents"><button data-look-tab-toggle style="flex:1 1 0;margin:0;padding:6px 8px;background:#fff;color:#6b7486;font:600 11px Inter;` +
      `border:solid #e1e6ee;border-width:1px ${right}px 1px ${left}px;border-radius:${radius}">Tab${i + 1}</button><div hidden>Body</div></section>`;
  });
  await page.setContent(`<main style="width:300px"><div style="display:flex;gap:${gap}px">${tabs.join("")}</div></main>`);
  return (await judge(page, { root: "main" })).map(f => f.says).filter(s => s.startsWith("corner"));
}
const joined = (is: string, want: string, tab: number) => `corner ${is} instead of ${want} in a joined row: Tab${tab}`;

it("passes a joined row that is round at its two ends only", async () => {
  expect(await corners([FIRST, MIDDLE, LAST])).toEqual([]);
  expect(await corners([FIRST, LAST])).toEqual([]);
  expect(await corners([FIRST, MIDDLE, LAST], { gap: 1 })).toEqual([]);
});
it("finds square ends of a joined row", async () => {
  expect(await corners([MIDDLE, MIDDLE, MIDDLE])).toEqual([joined("0px 0px 0px 0px", "7 0 0 7", 1), joined("0px 0px 0px 0px", "0 7 7 0", 3)]);
  expect(await corners([FIRST, MIDDLE, MIDDLE])).toEqual([joined("0px 0px 0px 0px", "0 7 7 0", 3)]);
});
it("finds a round corner inside a joined row", async () => {
  expect(await corners([FIRST, OWN, LAST])).toEqual([joined("7px 7px 7px 7px", "0 0 0 0", 2)]);
  expect(await corners([OWN, MIDDLE, LAST])).toEqual([joined("7px 7px 7px 7px", "7 0 0 7", 1)]);
});
it("still wants its own corner on a loose tab", async () => {
  expect(await corners([MIDDLE])).toEqual(["corner 0px instead of 7: Tab1"]);
  expect(await corners([OWN])).toEqual([]);
  // Apart, or each with its own full border: not joined, so the corners of a joined row don't do.
  expect(await corners([FIRST, MIDDLE, LAST], { gap: 2 })).toEqual(["corner 0px instead of 7: Tab2", "corner 0px instead of 7: Tab3"]);
  expect(await corners([FIRST, MIDDLE, LAST], { sides: "each" })).toEqual(["corner 0px instead of 7: Tab2", "corner 0px instead of 7: Tab3"]);
  expect(await corners([OWN, OWN], { gap: 4 })).toEqual([]);
});
