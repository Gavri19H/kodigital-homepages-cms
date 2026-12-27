// T232 rows 1 and 2: one fold for the side panel and the Page frame. ONE loop over THE PLACES (helpers/dyn-t232-page.ts); expected values from the page of the order only.
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { THE_PLACES, brief, js, lookAt, openPlace, parentOf, startWorld, take, turn, wrongLook, type World } from "./helpers/dyn-t232-page";

const N = JSON.stringify, T = { timeout: 90_000 };
/** The settings each fold held on the version before (8700dd94b), read there by this test's HELD lines. Empty = not read yet, then only printed. */
const HELD: Record<string, string[]> = {};
let w: World | undefined, wrong: string[] = [];
afterEach(async () => { await w?.close(); w = undefined; });
const step = async (what: string, go: () => Promise<unknown>) => { try { await go(); } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 600)); } };
const photo = async (name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w!.page.screenshot({ path: `${dir}/t232-1-${name}-${w!.page.viewportSize()!.width}.png` }).catch(() => {}); } };
const end = (row: string) => { process.stdout.write(`${row}: ${wrong.length ? "WRONG\n  " + wrong.join("\n  ") : "RIGHT"}\n`); expect(wrong.length, row + "\n" + wrong.join("\n")).toBe(0); };
/** Every Save in sight and the dot of something unsaved. */
const saves = () => js<string>(w!.page, `JSON.stringify([...document.querySelectorAll("button, .studio-unsaved, .builder-unsaved")].filter(e => e.checkVisibility() && (/^(Save( .*)?|Publish)$/.test(e.innerText.trim()) || /unsaved/.test(e.className))).map(e => [e.innerText.trim(), !!e.disabled, e.className, getComputedStyle(e).backgroundColor]))`);

for (const width of [390, 1280]) describe(`${width}px`, () => { for (const place of THE_PLACES) {
  it(`T232.1 row 1 ${width}: ${place.name}: every fold there and alike, closed and open`, T, async () => {
    wrong = []; w = await startWorld(width, place); await step("open", async () => { await openPlace(w!, place); await photo(place.screen);
      process.stdout.write(`T232 ${width} ${place.name}: the folds in sight ${N(await js(w!.page, `T232.list(${N(place.root)})`))}\n`);
      for (const key of place.folds) await step(key, async () => { if (parentOf(key)) await turn(w!, place, parentOf(key), true);
        for (const open of [false, true]) { await turn(w!, place, key, open); const m = await lookAt(w!, place, key); process.stdout.write(`T232 ${width} ${place.name} | ${key} ${brief(m)}\n`); wrong.push(...wrongLook(key, m)); }
        await turn(w!, place, parentOf(key) || key, false); }); });
    end(`T232.1 row 1 ${width} ${place.name}`);
  });

  it(`T232.1 row 2 ${width}: ${place.name}: opens and closes by click and Enter, holds its settings, sends nothing`, T, async () => {
    wrong = []; w = await startWorld(width, place); await step("open", async () => { await openPlace(w!, place);
      if (width === 1280) await step("the end of the last closed fold", async () => { const ends: [string, number][] = [];
        for (const key of place.folds.filter(k => !parentOf(k) && !k.startsWith("More of "))) await step(key, async () => { await take(w!, place, key); ends.push(await js(w!.page, `[${N(key)}, Math.round(T232.head().getBoundingClientRect().bottom * 10) / 10]`)); if (await js(w!.page, "T232.isOpen(T232.head())")) wrong.push(key + " stands open on a freshly opened page"); });
        process.stdout.write(`T232 1280 ${place.name}: the closed folds end at ${N(ends)}\n`); const last = Math.max(...ends.map(e => e[1])); if (!ends.length || last > place.last) wrong.push(`the last closed fold ends at ${last}, more than ${place.last}; saw ${N(ends)}`); });
      const from = (w as any).sends.length, before = await saves();
      for (const key of place.folds) await step(key, async () => { if (parentOf(key)) await turn(w!, place, parentOf(key), true); const held: string[][] = [];
        for (const how of ["click", "Enter"] as const) { await turn(w!, place, key, true, how); await take(w!, place, key); held.push(await js(w!.page, "T232.holds()")); await turn(w!, place, key, false, how); await take(w!, place, key); const left = await js<string[]>(w!.page, "T232.holds()"); if (left.length) wrong.push(`${key}: closed by ${how} it still shows ${N(left)}`); }
        const id = `${place.name} | ${key}`; process.stdout.write(`HELD ${width} ${N(id)}: ${N(held[0])},\n`); if (!held[0]!.length) wrong.push(key + ": open it holds nothing"); if (N(held[0]) !== N(held[1])) wrong.push(`${key}: by Enter it holds something else; saw ${N(held)}`);
        if (HELD[id] && N([...HELD[id]!].sort()) !== N([...held[0]!].sort())) wrong.push(`${key}: it doesn't hold what it held before; before ${N(HELD[id])}, now ${N(held[0])}`); if (parentOf(key)) await turn(w!, place, parentOf(key), false); });
      await w!.page.waitForTimeout(500); const sent = (w as any).sends.slice(from), after = await saves(); if (sent.length) wrong.push("it sends " + N(sent)); if (before === "[]") wrong.push("no Save in sight"); if (after !== before) wrong.push(`Save isn't as it was; before ${before}, now ${after}`); });
    end(`T232.1 row 2 ${width} ${place.name}`);
  });
} });
