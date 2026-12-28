// T337.1: every size of the parts' panel is shown as picked, stored once and drawn, in the canvas and on the visitor's page.
// One world per case, so that -t "T337.1-(1|2|3) " opens only what it needs. The table is in helpers/dyn-t337.ts.
import { afterAll, beforeAll, describe, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { world, type World } from "./helpers/dyn-t226-page";
import { setup } from "./helpers/dyn-t309-table";
import { CASES, FORMS, Sized, back, choices, onSample, outside, put, savedBefore, say, valuesOf } from "./helpers/dyn-t337";

const at2 = (o: any, path: string) => path.split('.').reduce((x: any, k) => x?.[k], o?.components?.[1]) ?? null;
for (const c of CASES) describe(`${c.part}, ${c.label}`, () => {
  let w: World, f: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => { w = await world(["part-" + c.part]); f = await setup(w, c.part); }, 90000);
  afterAll(async () => { await w?.close(); }, 30000);
  // Cases 2 and 3 are one setting (decision 1).
  const name = c.n === "2" ? "T337.1-2 T337.1-3" : "T337.1-" + c.n;
  const test = (what: string, run: (r: Sized) => Promise<void>) => it(`${name} ${c.part} ${c.label}: ${what}`, async () => {
    const t = Date.now(), p = await editor(w.s, 1280), r = new Sized(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); });
    p.on("console", (m: any) => { if (m.text().startsWith("ZZ")) process.stdout.write(m.text().slice(0, 260) + "\n"); });
    p.on("request", (q: any) => { if (q.url().endsWith("/sections/preview")) { const j = JSON.parse(q.postData() || "{}"); process.stdout.write("ZZ send " + (j.runtime ? "runtime" : "canvas") + " " + j.viewport + " " + JSON.stringify(at2(JSON.parse(j.content_json || "{}"), c.path.slice(0, c.path.lastIndexOf(".")))) + "\n"); } });
    try { await r.start(); await run(r); }
    finally { say("TIME", `${name} ${what}`, `${Math.round((Date.now() - t) / 1000)} s`); await Promise.all([p, ...r.visitors.values()].map(v => v.context().close())); }
  }, 90000);
  const list = valuesOf(c);
  list.slice(1).forEach((b, i) => test(`choices ${list[i]}, ${b || "empty"}`, r => choices(r, [list[i]!, b])));
  test("back", back);
  test("saved before", r => savedBefore(r));
  if (c.words && FORMS[c.n]!.filter(Boolean).length > 2) test("saved before, the other words", r => savedBefore(r, 1));
  if (c.sample) test("on the sample", onSample);
  if (!c.words) { test("above the range", r => outside(r, false)); test("below the range", r => outside(r, true)); }
});
