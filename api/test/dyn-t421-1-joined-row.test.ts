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

/** Everything the check says about one hand-made piece (but that this empty page loads no Inter). */
async function says(html: string, width = 300): Promise<string[]> {
  await page.setContent(`<main style="width:${width}px;font-family:Inter">${html}</main>`);
  return (await judge(page, { root: "main" })).map(f => f.says).filter(s => !s.startsWith("Inter is named and not loaded"));
}
const KNOB = "radial-gradient(circle at 7.5px 50%,white 5.5px,transparent 6px) #CFD6E1", KNOB_ON = "radial-gradient(circle at 18.5px 50%,white 5.5px,transparent 6px) #1B3A5C";
const RUNS = {
  "two colours": "radial-gradient(circle at 7.5px 50%,white 5.5px,#1B3A5C 6px)",
  "a soft edge": "radial-gradient(circle at 7.5px 50%,white 1px,transparent 7px)",
  "a spot of another colour": "radial-gradient(circle at 7.5px 50%,#c0392b 5.5px,transparent 6px)",
  "a spot larger than the switch": "radial-gradient(circle at 7.5px 50%,white 12px,transparent 12.5px)",
  "a straight run": "linear-gradient(90deg,#CFD6E1,#1B3A5C)",
  "a run under the knob": "radial-gradient(circle at 7.5px 50%,white 5.5px,transparent 6px),linear-gradient(90deg,#CFD6E1,#1B3A5C)",
};
const SWITCH = "appearance:none;display:block;box-sizing:border-box;width:26px;height:15px;margin:0;padding:0;border:0;border-radius:999px";
const checkbox = (ground: string) => `<input type="checkbox" aria-label="Visible" style="${SWITCH};background:${ground}">`;
const role = (ground: string) => `<span role="switch" aria-label="Visible" style="${SWITCH};background:${ground}"></span>`;

it("passes the round knob of a switch", async () => {
  for (const ground of [KNOB, KNOB_ON]) for (const make of [checkbox, role]) expect(await says(make(ground))).toEqual([]);
});
it.each(Object.entries(RUNS))("finds a colour run on a switch: %s", async (_, ground) => {
  for (const make of [checkbox, role]) expect(await says(make(ground))).toEqual(["a colour run: Visible"]);
});
it("finds the knob's gradient on anything but a switch", async () => {
  expect(await says(`<button style="padding:5px 12px;border:1px solid #1B3A5C;border-radius:7px;color:#1B3A5C;font:600 11.5px Inter;background:${KNOB}">Save</button>`)).toEqual(["a colour run: Save"]);
  expect(await says(`<div aria-label="Panel" style="width:200px;height:40px;background:${KNOB}"></div>`)).toEqual(["a colour run: Panel"]);
});

/** The look panel's row as the page draws it: the word in a label inside the tab. */
const bar = (words: string[], { tab = "", label = "", size = 10.5 } = {}) => `<div style="display:flex;flex-wrap:wrap">${words.map((word, i) => {
  const l = i === 0, r = i === words.length - 1;
  return `<section style="display:contents"><button data-look-tab-toggle style="flex:1 1 0;margin:0;padding:5px 2px;background:#fff;color:#6b7486;font:600 ${size}px Inter;border:solid #e1e6ee;` +
    `border-width:1px ${+r}px 1px ${+l}px;border-radius:${l ? 7 : 0}px ${r ? "7px 7px" : "0 0"} ${l ? 7 : 0}px;${tab}"><span data-look-tab-label style="${label}">${word}</span></button></section>`;
}).join("")}</div>`;
const LONG = ["Size", "Incomprehensibilities", "Motion"];

it("judges a joined row as tabs, not as input boxes", async () => {
  expect(await says(bar(["Size", "Text", "Motion"]))).toEqual([]);
});
it("wants 10.5 / 600 in a joined row, 11 or 12 in a loose tab", async () => {
  expect(await says(bar(["Size", "Text"], { size: 10.5 }))).toEqual([]);
  expect(await says(bar(["Size", "Text"], { size: 11 }))).toEqual(["tab in 11 px instead of 10.5: Size", "tab in 11 px instead of 10.5: Text"]);
  expect(await says(bar(["Size", "Text"], { label: "font-weight:700" }))).toEqual(["tab at 700 instead of 600: Size", "tab at 700 instead of 600: Text"]);
  for (const size of [11, 12]) expect(await says(bar(["Size"], { size, tab: "padding:3px 8px" }))).toEqual([]);
  expect(await says(bar(["Size"], { size: 10.5, tab: "padding:3px 8px" }))).toEqual(["tab in 10.5 px instead of 11 or 12: Size"]);
});
it("finds a cut word in a joined row, and names the padding", async () => {
  const cut = ["cut off: Incomprehensibilities", "tab padding 5x2"];
  // Cut by the tab, by its label (with … too), or running over the next tab.
  for (const o of [{ tab: "min-width:0;overflow:hidden" }, { tab: "min-width:0", label: "display:block;overflow:hidden" },
    { tab: "min-width:0", label: "display:block;overflow:hidden;text-overflow:ellipsis" }, { tab: "min-width:0" }])
    expect(await says(bar(LONG, o), 180)).toEqual(expect.arrayContaining(cut));
});
it("finds a joined row on two lines, and names the padding", async () => {
  const found = await says(bar(["Size", "Text", "States", "Motion"], { tab: "min-width:90px" }));
  expect(found).toEqual(expect.arrayContaining(["tabs in 2 rows", "tab padding 5x2"]));
  expect(found.filter(s => /^tab (inside|in|at) /.test(s))).toEqual([]);
});
it("finds tabs of different heights", async () => {
  expect(await says(bar(["Size", "Text"]).replace("padding:5px 2px", "align-self:flex-start;padding:1px 2px"))).toContain("tabs of different heights: Size, Text");
});
it("wants 3 x 8 inside a loose tab", async () => {
  const loose = (padding: string) => bar(["Size"], { size: 11, tab: `padding:${padding}` });
  expect(await says(loose("3px 8px"))).toEqual([]);
  expect(await says(loose("5px 2px"))).toEqual(["tab inside 5px x 2px instead of 3 x 8: Size"]);
});
