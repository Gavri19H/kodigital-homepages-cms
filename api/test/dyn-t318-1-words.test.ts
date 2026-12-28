// T318.1 and T318.2, the rows of this batch: settings of the parts with words, pictures and lines, from the press in the side panel
// to the canvas, the store and the visitor's page, and back. The other rows of the table wait in the helper.
// Both widths in one run: -t "piece 1", -t "piece 2", -t "piece 3". One line per setting into WALK-<width>.md beside the pictures.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./helpers/dyn-t226-page";
import { namedWidth, SETUPS, walk, type Way } from "./helpers/dyn-t318-words";
import { design, leftover, noEffect, still, trial } from "./helpers/dyn-t318-words-design";

const red = (l: string[]) => { if (l.length) throw new Error(l.join("\n")); };
/** The rows that run: scene, title, which settings. */
const ROWS: [string, string, string, Way][] = [
  ["1", "highlight", "T318.1 line 1 part-highlight: a range counts together, then one after the other", { rows: ["count-up-when-shown", "several-numbers"], play: true, shots: [{ name: "highlight-range", round: 3, of: "visitor" }] }],
  ["1", "trust", "T318.2 line 1 part-trust: Small, Medium, Large logos, grey and in colour", { rows: ["logo-height", "style/logos"], shots: [{ name: "trust-logos", round: 3, of: "visitor" }] }],
  ["1", "divider", "T318.2 line 2 part-divider: the panel names what the page draws, each Line width follows", { rows: ["line-width"], look: namedWidth, shots: [{ name: "divider", round: 1, of: "panel" }] }],
  ["1", "picture-wide", "T318.2 line 3 part-picture: Extend past padding, the visitor at 900", { at: 900 }],
  ["1", "picture", "T318.2 line 3 part-picture: Shadow", { rows: ["shadow"] }],
  ["2", "text", "T318.1 line 2 part-text: box, counting, typing", { play: true }],
  ["2", "legal", "T318.1 line 2 part-legal: the links", { rows: ["link-colour", "link-decoration"] }]];
for (const piece of ["1", "2"]) for (const width of [390, 1280] as const) describe.concurrent(`piece ${piece} ${width}px`, () => {
  const mine = ROWS.filter(r => r[0] === piece); let w: World;
  beforeAll(async () => { w = await world([...new Set(mine.map(r => SETUPS[r[1]]!.entry))], width === 390); }, 120_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  // The parts of a piece go side by side, the walks of one part one after the other: they share its place in the store.
  const turn: Record<string, Promise<unknown>> = {};
  for (const [, scene, title, way] of mine) it.concurrent(title, () => {
    const e = SETUPS[scene]!.entry, next = (turn[e] ?? Promise.resolve()).catch(() => {}).then(() => walk(w, scene, width, way));
    turn[e] = next; return next.then(red);
  }, 270_000);
});
for (const width of [390, 1280] as const) describe.concurrent(`piece 3 ${width}px`, () => {
  let w: World; const turn: Record<string, Promise<unknown>> = {};
  beforeAll(async () => { w = await world(["part-text", "part-divider"], width === 390); }, 120_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  const next = (title: string, body: () => Promise<string[]>, part = "part-text") => it.concurrent(title, () => { const mine = (turn[part] ?? Promise.resolve()).catch(() => {}).then(body); turn[part] = mine; return mine.then(red); }, 270_000);
  next(`Design panel-text, panel-style, panel-animation ${width}`, () => design(w, width));
  next("T318 the table turns red for a choice stored without effect", () => noEffect(w, width), "part-divider");
  next("T318 the table notes a value left in the store after the way back", () => leftover(w, width));
  next("T318 Text: Save is off without a change, another change leaves the rest as stored, the focus stays on the row", () => still(w, width));
  for (const kind of ["refused", "lost", "offline"] as const) next(`T318 Text: Save and its answer: ${kind}`, () => trial(w, width, kind));
});
