// Space above and below on Columns, Grid and Group, in a browser: today's setting against the look the map's rule gives it (families/p01-space.json:
// slot, place.above and place.below). On the page both draw the same; the space at the inner edge of the first and last part inside stays as it is.
// In Preview and on the canvas the look is drawn as on the page. A green run of this file is the proof the three map rows wait for (landed.json).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { holds, next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const STEPS = { none: 0, xs: "xs", l: "lg" } as const;
const inside = () => [text("q_first", "First inside"), holds("Stack", "q_deep", [text("q_deep_a", "Deep inside")]), text("q_last", "Last inside")];
const KINDS: Record<string, () => Obj> = {
  "part-columns": () => holds("Columns", "q_box", inside().slice(0, 2)),
  "part-grid": () => ({ ...holds("Stack", "q_box", inside()), type: "GridContainer", props: { columnsDesktop: 2, columnsMobile: 1 } }),
  "part-group": () => holds("Stack", "q_box", inside()),
};
const WORDS = ["Before it", "First inside", "Deep inside", "Last inside", "After it"];
/** Where every text stands, measured from the first one: [left, top, height], in half pixels. */
const read = (words: string[]) => {
  const d = (globalThis as any).document, at: Record<string, number[]> = {}, walk = d.createTreeWalker(d.body, 4);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const word = n.data.trim();
    if (!words.includes(word) || at[word]) continue;
    const range = d.createRange(); range.selectNodeContents(n);
    const box = range.getBoundingClientRect();
    if (box.width) at[word] = [box.left, box.top, box.height];
  }
  const from = at[words[0]!];
  if (!from || !at[words.at(-1)!]) return null;
  return Object.fromEntries(Object.entries(at).map(([word, [left, top, height]]) => [word, [left! - from[0]!, top! - from[1]!, height!].map(v => Math.round(v * 2) / 2)]));
};

describe.each(Object.keys(KINDS))("%s", kind => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  const parts = (more: Obj): Obj[] => { const box = KINDS[kind]!(); return [text("q_before", WORDS[0]!), { ...box, ...more, props: { ...box.props, ...more.props } }, text("q_after", WORDS.at(-1)!), next()]; };
  it.each(WIDTHS)("today's setting and the look draw the same, %i", async width => {
    await both.show(parts({}));
    const plain = await both.measure("page", width, read, WORDS);
    let moved = 0;
    for (const [option, step] of Object.entries(STEPS)) {
      await both.show(parts({ props: { dyn: { spacing: { space_above_below: option } } } }));
      const old = await both.measure("page", width, read, WORDS);
      if (JSON.stringify(old) !== JSON.stringify(plain)) moved++;
      await both.show(parts({ look: { slot: { "place.above": step, "place.below": step } } }));
      const look = await both.measure("page", width, read, WORDS);
      expect.soft(look, `${option}: the page`).toEqual(old);
      for (const where of ["preview", "canvas"] as const) expect.soft(await both.measure(where, width, read, WORDS), `${option}: ${where}`).toEqual(look);
    }
    expect(moved, "the setting moves something").toBeGreaterThan(1);
  }, 240_000);
});
