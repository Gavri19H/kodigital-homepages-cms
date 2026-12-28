// T210.1: no part of an open colour menu lies over the box it belongs to. All fourteen colours at 390 and 1280; the wheel over the settings and inside the menu at 390. Every reading has its planted fault (BROKEN.md).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { FOURTEEN } from "./helpers/dyn-t121-themes";
import { KINDS, LOW, LOW_WINDOW, MIDDLE, bring, catchWheel, closeBox, folds, glue, hideAfter, inside, nudge, open, plants, pressStill, read, shove, start, throwBack, toEnd, undoStyle, unglue, verdict, walk, type World } from "./helpers/dyn-t210-page";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 420_000 }, places: string[] = [];
const save = () => { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "PLACES.md"), places.join("\n") + "\n"); } };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const [say, names] of [["the first seven", FOURTEEN.slice(0, 7)], ["the last seven", FOURTEEN.slice(7)]] as const) it(`T210.1 row 1 ${say} colours ${width}`, T, async () => {
    w = await start(width); const page = w.page, F: string[] = []; await folds(page);
    for (const name of names) for (const [at, range] of width < 900 ? [["low", LOW], ["in the middle", MIDDLE]] as const : [["in sight", null]] as const) {
      try { const y = await open(page, name, range as [number, number] | null), r = await read(page, name); places.push(`${name} ${width}, its box ${at} (${Math.round(y)}): ${r.at} | ${KINDS.map(k => `${k} ${r[k].length ? "WRONG" : "right"}`).join(", ")}`); for (const k of KINDS) for (const x of r[k]) F.push(`${name} ${width}, its box ${at} (${Math.round(y)}): ${x}`); }
      catch (e) { F.push(`SET-UP ${name} ${width}, its box ${at}: ${(e as Error).message.slice(0, 500)}`); }
      await closeBox(page);
    }
    save(); verdict(F);
  });
  it(`T210.1 row 1 the planted faults ${width}`, T, async () => { w = await start(width); await open(w.page, "Accent", width < 900 ? MIDDLE : null); verdict(await plants(w.page, "Accent", KINDS, (what, red) => noteBreak("Row 1", `${width}: ${what}`, red))); });
});

describe("390px", () => {
  it("T210.1 row 2 Accent, folds closed, the wheel moves the page 390", T, async () => { w = await start(390); await open(w.page, "Accent", LOW); const r = await walk(w.page, "Accent", "page"); places.push(`row 2 Accent: ${r.steps} steps, ${r.whole} with the whole box`); save(); verdict(r.found); });
  it("T210.1 row 2 Soft fill, folds open, the wheel moves the column 390", T, async () => { w = await start(390); await folds(w.page); await open(w.page, "Soft fill", LOW); const r = await walk(w.page, "Soft fill", "column"); places.push(`row 2 Soft fill: ${r.steps} steps, ${r.whole} with the whole box`); save(); verdict(r.found); });
  it("T210.1 row 3 the page at its end, the wheel inside the menu 390", T, async () => { w = await start(390); await open(w.page, "Accent", LOW); const r = await toEnd(w.page, "Accent"); places.push(`row 3, the page's end: ${r.at}, inside ${r.innerMax}`); save(); verdict(await inside(w.page, "Accent")); });
  it("T210.1 row 3 a window of 480, the wheel inside the menu 390", T, async () => { w = await start(390, 480); await bring(w.page, "Accent", LOW_WINDOW); const F = await pressStill(w.page, "Accent"), r = await read(w.page, "Accent"); places.push(`row 3, 480: ${r.at}, inside ${r.innerMax}`); save(); verdict([...F, ...await inside(w.page, "Accent")]); });

  // Change 2 of the order. Accent's box stands at 739 at the lowest (the page at its start), so Card's is taken: the same box, 99 px further down.
  it("T210.1 row 1 room above already, the press scrolls nothing 390", T, async () => {
    w = await start(390); const page = w.page, F: string[] = [], AT: [number, number] = [808, 815]; await bring(page, "Card", AT); F.push(...await pressStill(page, "Card")); const r = await read(page, "Card"); places.push(`room above, Card: ${r.at}`); save();
    for (const k of KINDS) F.push(...r[k]); if (r.open && r.menu.bottom > r.own.top + 1) F.push(`the menu doesn't stand above its box: ${r.at}`);
    await closeBox(page); await bring(page, "Card", AT); const red = (await pressStill(page, "Card", () => nudge(page, 6)))[0]; if (red) noteBreak("Row 1", "390: room above, the page scrolled by 6 px at the press", red); else F.push("BREAK UNNOTICED Row 1: the page scrolled by 6 px at the press"); verdict(F);
  });

  /** A small menu held right above its box is right; each fault then makes the same reading red. */
  const broken = async (row: string, what: string, right: RegExp, look: () => Promise<string[]>, put: () => Promise<unknown>, back: () => Promise<unknown>): Promise<string[]> => { let last: string[] = []; for (let i = 0; i < 2; i++) { await put(); last = await look(); await back(); const red = last.find(x => right.test(x)); if (red) { noteBreak(row, `390: ${what}`, red); return []; } } return [`BREAK UNNOTICED ${row}: ${what}; it said ${JSON.stringify(last)}`]; };
  it("T210.1 row 2 the planted faults 390", T, async () => {
    w = await start(390); const page = w.page, F: string[] = [], look = async () => (await walk(page, "Accent", "page")).found, above = () => glue(page, "Accent", "above"); await open(page, "Accent", LOW); await above();
    const calm = await look(); if (calm.length) F.push(`a menu held right above its box is called wrong: ${JSON.stringify(calm)}`);
    F.push(...await broken("Row 2", "the menu held over its box", /lies over its box/, look, () => glue(page, "Accent", "over"), above), ...await broken("Row 2", "the menu held half out of the window", /isn't whole in the window/, look, () => glue(page, "Accent", "out"), above));
    F.push(...await broken("Row 2", "the wheel caught", /doesn't move the settings/, look, () => catchWheel(page, true), () => catchWheel(page, false)), ...await broken("Row 2", "the menu closed by the third step", /the menu closed/, look, () => hideAfter(page, 3), async () => { await unglue(page); await undoStyle(page); })); verdict(F);
  });
  it("T210.1 row 3 the planted faults 390", T, async () => {
    w = await start(390); const page = w.page, F: string[] = [], look = () => inside(page, "Accent"), above = () => glue(page, "Accent", "above"), afresh = async () => { await unglue(page); await undoStyle(page); await above(); }; await open(page, "Accent", LOW); await above();
    const calm = await look(); if (calm.length) F.push(`a small menu held right above its box is called wrong: ${JSON.stringify(calm)}`);
    F.push(...await broken("Row 3", "the menu held over its box", /lies over its box/, look, () => glue(page, "Accent", "over"), above), ...await broken("Row 3", "the menu held half out of the window", /isn't whole in the window/, look, () => glue(page, "Accent", "out"), above));
    F.push(...await broken("Row 3", "the menu thrown back to its start", /doesn't bring it to its end|doesn't rest/, look, () => throwBack(page, true), () => throwBack(page, false)));
    for (const row of ["Reset to inherited", "Brand"] as const) F.push(...await broken("Row 3", `${row} pushed out of the menu`, new RegExp(`${row} .*isn't whole in sight`), look, () => shove(page, "Accent", row), afresh));
    F.push(...await broken("Row 3", "the box pushed out of the window", /the box .*isn't whole in sight/, look, () => page.evaluate(`(() => { const b = document.querySelector("[data-t210-box]"); b.setAttribute("data-t154-was", b.getAttribute("style") ?? ""); for (const [k, v] of [["position", "relative"], ["left", "60px"]]) b.style.setProperty(k, v, "important"); })()`), afresh)); verdict(F);
  });
  it("T210.1 row 3 the planted fault of the press in a window of 480 390", T, async () => { w = await start(390, 480); const page = w.page; await bring(page, "Accent", LOW_WINDOW); const red = (await pressStill(page, "Accent", () => nudge(page)))[0]; if (red) noteBreak("Row 3", "390 x 480: the page scrolled by 30 px at the press", red); verdict(red ? [] : ["BREAK UNNOTICED Row 3: the page scrolled at the press"]); });
});
