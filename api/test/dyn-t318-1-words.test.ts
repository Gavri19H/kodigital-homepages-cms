// T318.1 and T318.2: every setting of the parts with words, pictures, lists and lines, from the press in the side panel
// to the canvas, the store and the visitor's page, and back. One describe per width, in pieces that fit a run each
// (-t "1280px piece B"); one line per setting into WALK-<width>.md beside the pictures.
import { afterAll, beforeAll, describe, it } from "vitest";
import { world, type World } from "./helpers/dyn-t226-page";
import { SETUPS, walk, type Way } from "./helpers/dyn-t318-words";

const red = (l: string[]) => { if (l.length) throw new Error(l.join("\n")); };
const PIECES: [string, string[]][] = [["A", ["text", "headline", "subheadline", "legal"]], ["B", ["highlight", "divider", "table"]], ["C", ["picture", "picture-column", "trust"]], ["D", ["reviews", "reviews-grid", "iconlist"]]];
const WORDS = ["text", "headline", "subheadline", "legal", "highlight"];
/** The rows the order names by themselves: a test of their own, and not a second time in the table. */
const OWN: Record<string, string[]> = { highlight: ["count-up-when-shown", "several-numbers"], trust: ["logo-height"], divider: ["line-width"] };
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  for (const [name, scenes] of PIECES) describe(`piece ${name}`, () => {
    let w: World;
    beforeAll(async () => { w = await world([...new Set(scenes.map(s => SETUPS[s]!.entry))], width === 390); }, 120_000);
    afterAll(async () => { await w?.close(); }, 60_000);
    const test = (title: string, scene: string, way: Way) => it(title, async () => red(await walk(w, scene, width, way)), 240_000);
    if (scenes.includes("highlight")) test("T318.1 line 1 part-highlight: a range counts together, then one after the other", "highlight", { rows: OWN.highlight!, shots: [{ name: "highlight-range", round: 2, of: "visitor" }] });
    if (scenes.includes("trust")) test("T318.2 line 1 part-trust: Small, Medium, Large logos", "trust", { rows: OWN.trust!, shots: [{ name: "trust-logos", round: 3, of: "visitor" }] });
    for (const s of scenes) test(`${WORDS.includes(s) ? "T318.1" : "T318.2"} line ${WORDS.includes(s) ? 2 : 3} ${s === SETUPS[s]!.entry.slice(5) ? "" : s + " of "}${SETUPS[s]!.entry}: every other setting`, s, { without: s === "highlight" ? ["several-numbers"] : OWN[s] ?? [] });
  });
});
