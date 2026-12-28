// T249, the two screens refused, at 390 and 1280: the red line, the space round it and the window's three buttons in one row; of the
// rest only that Back, the name and Save stand on top. Everything else keeps its old look (S0:EDITORS-OLD-LOOK). From the page of the order alone.
import { describe, expect, it } from "vitest";
import type { Tab } from "./helpers/t39-stage";
import { SHORT as ROW_CONFLICT } from "./helpers/dyn-t342-a";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { noteBreak } from "./helpers/cms-design";
import { AUCTION, LINE, LOST, answers, check, here, inRow, inWindow, lineCount, look, mark, nameBox, notWhole, picture, planted, settle, until, withEvidence, world, type Here, type Page } from "./helpers/dyn-t249";

type Rule = "Layout" | "One place" | "Minimal" | "Words" | "Controls" | "Look" | "Clear" | "Phone and computer";
const WINTER_ROW = `[...document.querySelectorAll("[data-frr-row]")].find(r => /\\bWinter\\b/.test(r.innerText))`;
/** The table's own scrolling area, all the way left or right. */
const slide = (p: Page, right: boolean) => p.evaluate(`(() => { let e = ${WINTER_ROW}; while (e && !(e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))) e = e.parentElement;
  if (e && e !== document.documentElement && e !== document.body) e.scrollLeft = ${right ? 1e5 : 0}; return e ? e.scrollLeft : -1; })()`) as Promise<number>;
/** How far the table is scrolled sideways just now. */
const SIDE = `(() => { let e = ${WINTER_ROW}; while (e && !(e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))) e = e.parentElement; return e ? Math.round(e.scrollLeft) : 0; })()`;

async function findings(p: Page, width: number, line: string, window: boolean): Promise<[Rule, string][]> {
  const out: [Rule, string][] = [], say = (rule: Rule, ok: unknown, says: string) => { if (!ok) out.push([rule, says]); };
  const o = await look(p, line, true), at = p.locator("[data-t249-line]");
  if (!await at.count()) return [["Clear", `"${line}" doesn't stand there; red words: ${JSON.stringify(o.red)}`]];
  say("Layout", o.top.join() === ["Back", AUCTION, "Save"].join(), `on top stand only: ${o.top.join(", ") || "none"}`);
  say("One place", o.count <= 1, `the line stands there ${o.count} times`);
  const least = window ? 3 : 0;
  say("Minimal", o.gap >= least && o.gap <= 16, `${o.gap} px between ${window ? "the buttons" : "Winter's row"} and the line, not ${least} to 16`);
  const many = o.text.split(/\s+/).filter(Boolean).length;
  say("Words", o.text === line && many <= 12, `the line says, in ${many} words: ${o.text}`);
  say("Controls", !o.controls.length, `beside ${window ? "Save rule, Cancel, Delete" : "the line"} stands ${o.controls.join(", ")}`);
  say("Look", o.colour === "#c0392b", `the line is ${o.colour}, not #c0392b`);
  say("Look", Math.abs(o.size - 11.5) <= 0.1 && o.weight === "600" && /^["']?Inter\b/.test(o.font), `the line is ${o.size}px/${o.weight} ${o.font.slice(0, 30)}, not Inter 11.5px/600`);
  say("Look", o.gap >= least && o.gap <= 16, `the line stands ${o.gap} px lower, not ${least} to 16`);
  say("Look", !o.grounds.length, `the line has a ground: ${o.grounds.join(", ")}`);
  const cut = await notWhole(at); say("Clear", !cut, `the line isn't whole in sight: ${cut}`);
  const lines = await lineCount(at), most = width === 390 ? 2 : 1; say("Phone and computer", lines <= most, `the line takes ${lines} lines, not at most ${most}`);
  const r = await at.boundingBox(); say("Phone and computer", r && r.x >= -0.5 && r.x + r.width <= width + 0.5, `the line goes from ${r?.x} to ${r && r.x + r.width} in a window of ${width}`);
  if (window) {
    const b = o.buttons, mid = b.map(x => (x.top + x.bottom) / 2);
    say("Phone and computer", b.length === 3 && Math.max(...mid) - Math.min(...mid) <= 2, `Save rule, Cancel, Delete in one row: ${JSON.stringify(b)}`);
    say("Phone and computer", b.every(x => x.left >= -0.5 && x.right <= width + 0.5), `a button past the window: ${JSON.stringify(b)}`);
  } else for (const right of [false, true]) { // sticks left, however the table is scrolled
    const left = await slide(p, right); await settle(p); const gone = await notWhole(at);
    say("Clear", !gone, `with the table scrolled to ${left} the line isn't whole in sight: ${gone}`);
  }
  return out;
}

const BREAKS = (window: boolean): [Rule, string, string][] => [
  ["Layout", "Back hidden", `for (const e of document.querySelectorAll("a, button")) if (/^(\\W*Back\\b|‹ ?Auctions$)/.test(e.innerText.trim())) style(e, "display: none")`],
  ["One place", "LINE twice", `add(line.parentElement, '<p style="color:#c0392b">' + line.innerText + "</p>")`],
  ["Minimal", "900 px above LINE", `style(line, "position: relative; top: 900px")`],
  ["Words", "a sentence of 18 words", `words(line, "Somebody else has changed this very rule in another window, so please copy your change and reload the page")`],
  ["Controls", "a file box", window ? `add(button("Cancel").parentElement, '<input type="file">')` : `add(line.parentElement, '<input type="file">')`],
  ["Look", "LINE in pink", `style(line, "color: #ff69b4")`],
  ["Look", "LINE in 17 px", `style(line, "font-size: 17px")`],
  ["Look", "LINE 30 px lower", `style(line, "position: relative; top: 30px")`],
  ["Clear", "LINE covered", `const r = line.getBoundingClientRect(), c = add(line.parentElement, '<div></div>'); style(c, "position: fixed; z-index: 2147483647; background: #ffffff; left: 0; width: 100vw; height: 60px; top: " + (r.top - 10) + "px")`],
  ["Phone and computer", "LINE past the window", `style(line, "position: relative; left: 1200px")`],
  ...(window ? [["Phone and computer", "Delete in a second row", `style(button("Delete"), "position: relative; top: 40px")`] as [Rule, string, string]] : []),
];
async function judged(p: Page, width: number, line: string, window: boolean, screen: string, breaks: boolean) {
  const found = await findings(p, width, line, window);
  console.log(`T249 | ${screen} | ${width} | ${found.length ? found.map(f => f.join(": ")).join(" || ") : "nothing"}`);
  expect(found, `${screen} at ${width}`).toEqual([]);
  if (breaks) for (const [rule, what, code] of BREAKS(window)) {
    let says = ""; await planted(p, code, async () => { says = (await findings(p, width, line, window)).filter(f => f[0] === rule).map(f => f[1]).join("; "); return says; });
    check(says, `${rule}: ${what} must be seen on ${screen}`, says); noteBreak(rule, `${screen} ${width}: ${what}`, says);
  }
  if (breaks) expect(await findings(p, width, line, window), "after the planted faults are out again").toEqual([]);
}

type State = { screen: string; window: boolean; full?: boolean; lost?: boolean; breaks?: boolean };
async function visit(state: State, width: number) {
  const w = await world({ full: state.full }); let a: Awaited<ReturnType<typeof answers>> | undefined;
  try {
    const h: Here = await here(w, width, state.lost ? async (p: Tab) => { a = await answers(w.s, p, (m, path) => m === "PATCH" && /\/rules\//.test(path)); } : undefined), { p } = h, line = state.lost ? LOST : state.window ? LINE : ROW_CONFLICT;
    await withEvidence(p, state.screen, async () => {
      await h.load();
      if (state.window) {
        await h.edit("Winter"); await nameBox(p).fill("Winter two");
        if (state.full) {
          await p.locator("#lg-frr-modal button:visible", { hasText: "+ Add condition" }).last().click();
          await p.locator("[aria-label=Field]:visible").selectOption("utm_source"); await p.locator("[aria-label=Condition]:visible").selectOption("eq"); await p.locator(".lg-rb-value:visible").fill("winter");
        }
      }
      if (a) a.way = "lost"; else await w.there({ priority: 5 });
      const low = !!state.full && !state.window, tall = p.viewportSize()!.height;
      if (low) { // Winter's row right at the window's lower edge: the line under it must come into sight by itself
        await slide(p, true); await p.setViewportSize({ width, height: Math.ceil(await p.evaluate(`${WINTER_ROW}.getBoundingClientRect().bottom`) as number) + 2 }); await settle(p);
      }
      const side = low ? await p.evaluate(SIDE) : 0;
      await (state.window ? inWindow(p, "Save rule") : inRow(p, "Winter", "Disable")).click();
      await until(p, () => mark(p, line), Boolean, 4000);
      if (low) {
        await settle(p); const gone = await notWhole(p.locator("[data-t249-line]")), now = await p.evaluate(SIDE);
        await p.setViewportSize({ width, height: tall }); await settle(p);
        expect({ gone, side: now }, `Winter's row at the lower edge at ${width}: the line in sight, the table not moved sideways`).toEqual({ gone: "", side });
        await slide(p, true);
      }
      await settle(p); await picture(p, state.screen);
      await judged(p, width, line, state.window, state.screen, !!state.breaks);
    });
  } finally { await w.close(); }
}

describe.skipIf(!hasSqlite)("T249 the two screens refused", () => {
  const STATES: State[] = [
    { screen: "offer-rules", window: false, breaks: true }, { screen: "offer-rule-edit", window: true, breaks: true },
    { screen: "state-rules-full", window: false, full: true }, { screen: "state-edit-full", window: true, full: true }, { screen: "state-edit-lost", window: true, lost: true },
  ];
  for (const width of [390, 1280]) for (const state of STATES) it(`design ${state.screen} at ${width}`, () => visit(state, width), 100_000);
});
