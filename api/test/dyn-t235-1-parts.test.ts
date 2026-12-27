// T235.1 rows 1 and 2, T235.2 row 1: Entrance and Loop of all 59 parts, from the side panel to the visitor.
// Four groups, each a run of its own ("loop 1" to "loop 4"); one case per part: -t "loop part-(button|card|date|table)$".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL, GROUPS, walk235, world235, type World235 } from "./helpers/dyn-t235-pieces";

it("T235.1 the loop holds 59 parts, each in one group", () => { expect([ALL.length, new Set(ALL).size, new Set(GROUPS.flat()).size, GROUPS.flat().length]).toEqual([59, 59, 59, 59]); });
GROUPS.forEach((entries, i) => describe(`loop ${i + 1}`, () => {
  let w: World235;
  beforeAll(async () => { w = await world235(); }, 120_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  // Side by side; the helper lets at most four pages stand at once.
  for (const e of entries) it.concurrent(`T235.1 loop ${e}`, async () => {
    const red = await walk235(w, e, `loop-${i + 1}`);
    if (red.length) throw new Error(red.join("\n"));
  }, 280_000);
}));
