// T127 rows 1 and 2 for the groups of Settings: the fresh group ends in sight, and each setting of the version before stands once.
import { describe, it } from "vitest";
import { clean, find, inWorld, pick } from "./helpers/dyn-t127-page";
import { rowOneGroups, rowTwo } from "./helpers/dyn-t127-rows";
rowOneGroups();
rowTwo("Background and Back button", ["Layout Background", "Layout Back button", "Settings Page frame / Background"]);
rowTwo("Header and logo", ["Layout Logo", "Settings Header and logo / Header", "Settings Header and logo / Extras"]);
rowTwo("Progress", ["Layout Progress", "Settings Progress / Style", "Settings Progress / Look"]);

/** What shows only under a condition: the choice that shows it, then the settings by name and number of choices. */
const COUNTER = ["Layout Progress", "Settings Progress / Style", "Settings Progress / Look"], HEAD = ["Layout Logo", "Settings Header and logo / Header", "Settings Header and logo / Extras"];
const CASES: [string, string[], RegExp, string[], [string, RegExp, RegExp?][]][] = [
  ["the counter in the header", COUNTER, /^Counter \+ bar$/, [...HEAD, ...COUNTER], [["Off, 5 / 52, Step 5 of 52", /choice|list/, /^Step 5 of 52$/], ["its total", /number/, undefined], ["its start", /number/, undefined]]],
  ["steps drawn as segments", COUNTER, /^Segments$/, COUNTER, [["gap", /number/, undefined], ["corners", /number/, undefined], ["their names", /choice|list/, /^One cent/]]],
  ["another picture as the logo", HEAD, /^Another image/, HEAD, [["the picture", /button/, undefined]]],
  ["the brand name", HEAD, /^Show$/, HEAD, [["its words", /text/, undefined]]],
];
const NAMES: Record<string, RegExp> = { "its total": /total/i, "its start": /start|offset|from/i, gap: /gap|space/i, corners: /corner/i, "the picture": /choose|library|image|picture/i, "its words": /name/i };
describe("1280px, conditions", () => { for (const [what, places, option, then, list] of CASES) it(`T127.1 row 2: ${what}: its settings show with the choice`, { timeout: 120_000 }, () => inWorld(1280, {}, async w => {
  await pick(w, await find(w, places, /./, /choice|list/, option), option); const out: string[] = []; for (const [name, kind, opt] of list) await find(w, then, NAMES[name] ?? /./, kind, opt).catch(e => out.push(`${name}: ${(e as Error).message.slice(0, 500)}`)); clean(what, out);
})); });
