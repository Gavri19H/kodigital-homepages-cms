// T323.1-10: Backdrop fade, Sheet slides up and Sheet slides down stand in small boxes with unit. Written from the page alone.
// Wanted: DESIGN.md line 45, "Number in a sentence: … the number in a small box (corner 5, bold)"; decision 7: at most 70 px wide, lower than 35, corner 5, weight 700, a unit that begins with "ms" right after it.
// RUN (from api): npx vitest run -t "T323.1-10" test/dyn-t323-3-boxes.test.ts
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { openOwnSection } from "./helpers/dyn-t323-asked";
import { Case, NAME, PANEL, ROW, Sheet, vis, WIDTHS, type Time } from "./helpers/dyn-t323-sheet";

const TIMES = ["backdrop_ms", "enter_ms", "exit_ms"] as const, SECTION = "[data-insp-entry=section-settings]";
let s: Sheet;
interface Size { name: string; w: number; h: number; row: number; corner: string; weight: string; unit: string; unitCut: boolean; gap: number | null; sameLine: boolean; cut: boolean; value: string }
/** Every number box in sight with what stands beside it. */
const sizes = (page: Page, root: string) => page.evaluate(`(() => { const see = e => e.checkVisibility() && e.getBoundingClientRect().width > 1;
  // Words that a scrolling or hiding box around them, or the window, takes a piece of.
  const cutOff = x => { const r = document.createRange(); r.selectNodeContents(x); const q = r.getBoundingClientRect(); if (q.left < -1 || q.right > innerWidth + 1) return true;
    for (let e = x; e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e), b = e.getBoundingClientRect(); if (c.display !== "inline" && c.overflowX !== "visible" && (q.left < b.left - 1 || q.right > b.right + 1)) return true; } return false; };
  return [...document.querySelectorAll('${root} :is(input[type=number], input[inputmode=numeric], input[inputmode=decimal])')].filter(see).map(e => { const b = e.getBoundingClientRect(), c = getComputedStyle(e), row = e.closest("[data-insp-control]") ?? e.parentElement;
    const words = [...row.querySelectorAll("*")].filter(x => see(x) && !x.children.length && /^(ms\\b.*|s|px|%|sec|seconds)$/i.test(x.textContent.trim())).map(x => ({ t: x.textContent.trim(), b: x.getBoundingClientRect(), cut: cutOff(x) })).sort((p, q) => Math.abs(p.b.left - b.right) - Math.abs(q.b.left - b.right))[0];
    const ink = document.createElement("canvas").getContext("2d"); ink.font = c.font; const room = b.width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth);
    return { name: row.getAttribute("data-insp-control") || e.getAttribute("aria-label") || "", w: Math.round(b.width), h: Math.round(b.height), row: Math.round(row.getBoundingClientRect().width), corner: c.borderTopLeftRadius, weight: c.fontWeight, unit: words?.t ?? "", unitCut: !!words?.cut,
      gap: words ? Math.round(words.b.left - b.right) : null, sameLine: !!words && Math.abs((words.b.top + words.b.bottom) / 2 - (b.top + b.bottom) / 2) <= 6, cut: ink.measureText("5000").width > room + 0.5, value: e.value }; }); })()`) as Promise<Size[]>;

for (const width of WIDTHS) describe(`${width}px`, () => {
  beforeAll(async () => { s = await Sheet.start(width); }, 60_000);
  afterEach(() => s.done());
  afterAll(() => s?.kit.close());
  it(`T323.1-10 the three boxes ${width}`, async () => {
    const c = new Case("T323.1-10 the three boxes", width), at = await s.place({ sheet: { backdrop_ms: 5000, enter_ms: 5000, exit_ms: 5000 } }), page = await s.editor(at);
    for (const key of TIMES) await s.need(page, key);
    const here = await sizes(page, PANEL), finished: Size[] = [];
    // The finished boxes with a unit: those of the parts in this same editor, every fold of their panel opened.
    for (let i = 0; i < await vis(page, "[data-outline-row=part]").count() && i < 3; i++) {
      await s.press(vis(page, "[data-outline-row=part]").nth(i)); await page.waitForTimeout(700);
      for (const tab of ["Style", "Timing"]) { const t = vis(page, "[data-insp-entry] [role=tab]").filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }); if (!await t.count()) continue; await s.press(t.first()); await page.waitForTimeout(400);
        await page.evaluate(`document.querySelectorAll("[data-insp-entry] details:not([open])").forEach(d => { if (d.checkVisibility()) d.open = true; })`); await page.waitForTimeout(300);
        finished.push(...(await sizes(page, "[data-insp-entry]")).filter(x => x.unit && x.sameLine)); }
    }
    c.note("finished boxes with a unit", [...new Set(finished.map(x => `${x.name} ${x.w}x${x.h} corner ${x.corner} weight ${x.weight} ${x.unit}`))].slice(0, 12));
    const judge = (all: Size[], where: string) => { for (const key of TIMES) {
      const b = all.find(x => x.name.endsWith(ROW[key])); if (!b) { c.note(`${where}: ${NAME[key]}`, "NOT HERE: no such box in sight"); continue; }
      c.note(`${where}: ${NAME[key]}`, b); c.say(`${where}: ${NAME[key]} small`, "at most 70 px wide, lower than 35 px, corner 5px, weight 700", `${b.w} wide, ${b.h} high, corner ${b.corner}, weight ${b.weight}`, b.w <= 70 && b.h < 35 && b.corner === "5px" && b.weight === "700");
      c.say(`${where}: ${NAME[key]} unit`, "begins with ms, on the same line, 0 to 12 px after the box, not cut", [b.unit, b.gap, b.sameLine, b.unitCut ? "cut" : "whole"], /^ms\b/.test(b.unit) && !b.unitCut && b.sameLine && b.gap !== null && b.gap >= 0 && b.gap <= 12);
      c.same(`${where}: ${NAME[key]} holds 5000 uncut`, ["5000", false], [b.value, b.cut]);
    } };
    judge(here, "Screen settings");
    await openOwnSection(page, l => s.press(l), SECTION); await page.waitForTimeout(900);
    const tabs = vis(page, `${SECTION} [role=tab]`), found: Size[] = [];
    for (let i = 0; i < await tabs.count(); i++) { await s.press(tabs.nth(i)); await page.waitForTimeout(400); await page.evaluate(`document.querySelectorAll('${SECTION} details:not([open])').forEach(d => { if (d.checkVisibility()) d.open = true; })`); await page.waitForTimeout(300); found.push(...await sizes(page, SECTION)); }
    judge(found, "Section"); c.end();
  }, 220_000);
});
