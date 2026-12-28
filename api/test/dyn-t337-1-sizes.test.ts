// T337.1: every size of the parts' panel is shown as picked, stored once and drawn, in the canvas and on the visitor's page.
// One world per case, so that -t "T337.1-(1|2|3) " opens only what it needs. The table is in helpers/dyn-t337.ts.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { world, type World } from "./helpers/dyn-t226-page";
import { setup } from "./helpers/dyn-t309-table";
import { CASES, Sized, back, choices, outside, put, savedBefore } from "./helpers/dyn-t337";

/** The first commit: one of each kind (words, number, two buttons). Then all. */
const READY = ["5", "18", "19", "20"];
for (const c of CASES.filter(x => READY.includes(x.n))) describe(`${c.part}, ${c.label}`, () => {
  let w: World, f: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { w = await world(["part-" + c.part]); f = await setup(w, c.part); }, 90000);
  afterAll(async () => { await w?.close(); }, 30000);
  // Cases 2 and 3 are one setting (decision 1).
  const name = c.n === "2" ? "T337.1-2 T337.1-3" : "T337.1-" + c.n;
  const test = (what: string, run: (r: Sized) => Promise<void>) => it(`${name} ${c.part} ${c.label}: ${what}`, async () => {
    const p = await editor(w.s, 1280), r = new Sized(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); });
    try { await r.start(); await run(r); }
    finally { await Promise.all([p, ...r.visitors.values()].map(v => v.context().close())); }
  }, 90000);
  test("choices", choices);
  test("back", back);
  test("saved before", savedBefore);
  if (!c.words) test("outside the range", outside);
});
