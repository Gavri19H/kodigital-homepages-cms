// T226.1 rows 1 and 2, T226.2 row 1: Starts and Wait of every part, from the side panel to the visitor.
// Four quarters, each a run of its own ("quarter 1"); "try" takes four parts alone. One line per part and setting: LOOP-<quarter>.md.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PARTS, world, type World } from "./helpers/dyn-t226-page";
import { walk } from "./helpers/dyn-t226-table";

const quarter = (i: number) => PARTS.filter((_, k) => k % 4 === i);
const groups: [string, string[]][] = [["try", ["part-button", "part-amount", "part-table", "part-slider"]], ...[0, 1, 2, 3].map(i => [`quarter ${i + 1}`, quarter(i)] as [string, string[]])];
it("T226.1 the table holds 52 parts, each in one quarter", () => { expect([PARTS.length, new Set(PARTS).size]).toEqual([52, 52]); });
for (const [name, entries] of groups) describe(name, () => {
  let w: World;
  beforeAll(async () => { w = await world(entries); }, 240_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  for (const e of entries) it(`T226.1 rows 1 and 2, T226.2 row 1: ${e}`, async () => {
    const red = await walk(w, w.parts.get(e)!, name.replace(" ", "-"));
    if (red.length) throw new Error(red.join("\n"));
  }, 300_000);
});
