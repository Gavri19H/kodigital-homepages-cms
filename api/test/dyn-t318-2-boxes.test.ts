// T318.3 and T318.4: the boxes a visitor fills in and the button, every setting from its press to the visitor's page.
// Pieces, each a run of its own: -t "390px piece 1". All misses of a part are collected; one line per setting in BOXES.md (DESIGN_PICS).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boxes, CASES, walk, type Boxes, type W } from "./helpers/dyn-t318-boxes";

const PIECES = [["email", "free-text", "name"], ["amount", "phone", "zip"], ["date", "address", "car"], ["contact", "pin", "pinwide"], ["waits", "letters"]];
it("T318 the table holds 14 cases, each in one piece", () => { expect(PIECES.flat().sort()).toEqual(CASES.map(c => c.key).sort()); });
for (const width of [390, 1280] as W[]) describe(`${width}px`, () => {
  const groups: [string, string[]][] = [["try", ["email", "address", "pin"]], ...PIECES.map((p, i) => [`piece ${i + 1}`, p] as [string, string[]])];
  for (const [name, keys] of groups) describe(name, () => {
    const cases = keys.map(k => CASES.find(c => c.key === k)!);
    let w: Boxes;
    beforeAll(async () => { w = await boxes(cases); }, 240_000);
    afterAll(async () => { await w?.close(); }, 60_000);
    for (const c of cases) it.concurrent(`${c.line} ${c.part}: ${c.key}, every setting`, async () => {
      const red = await walk(w, c, width);
      if (red.length) throw new Error(red.join("\n"));
    }, 270_000);
  });
});
