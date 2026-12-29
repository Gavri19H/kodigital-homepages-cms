// T318.3, the rows of this batch: Car and Contact, when they start and how Contact's boxes stand. The other cases of the table wait in
// the helper. Both widths in one run, editor and visitor at the same width: -t "Car", -t "Contact".
import { afterAll, beforeAll, describe, it } from "vitest";
import { arrive, boxes, CASES, differ, node, note, put, store, turn, walk, type Boxes, type Case, type Own, type W } from "./helpers/dyn-t318-boxes";
import { animation, choose, openEditor, quiet, readLine, readRow, reload, save, timing, toPanel, type, words, type Ed, type Visit } from "./helpers/dyn-t226-page";
import { TABLE, wrongLine, wrongStarts, wrongVisit, wrongWait } from "./helpers/dyn-t226-table";
import { picture } from "./helpers/cms-design";

const short = (e: unknown) => String(e).replace(/\s*\n\s*/g, " / ").slice(0, 500), WIDTHS = [390, 1280] as W[];
/** One trial with a window of the editor: all misses at the end, a stop with what the panel said. */
const trial = (w: Boxes, key: string, width: W, f: (p: Ed, one: Own, bad: (t: string) => void) => Promise<unknown>) => turn(async () => {
  const one = w.all.get(key)!, red: string[] = [], p = await openEditor(w.s, one, width);
  try { await f(p, one, t => { red.push(t); note(`trial | ${key} | ${t}`); }); } catch (e) { const t = `stopped: ${short(e)} | the panel: ${(await words(p)).slice(0, 250)}`; red.push(t); note(`trial | ${key} | ${t}`); }
  finally { await p.context().close().catch(() => {}); }
  if (red.length) throw new Error(red.join("\n"));
});
/** What the page does, told by the eye: there at once, once scrolled to, or later. */
const does = (v: Visit, far: Visit) => far.before <= .02 && far.seen >= .98 ? "On scroll" : v.soon >= .98 ? "With screen" : v.seen >= .98 ? "later" : "never seen";
const OLD = { "motion.in.start": "after_prev", "motion.in.delay_ms": 700 };
/** Another setting of the part, for a Save that has nothing to do with Starts. */
const OTHER = { car: ["part-car/animation/when-the-answer-is-wrong", "None"], contact: ["part-contact/animation/when-the-answer-is-wrong", "Shake"] } as const;

for (const part of ["car", "contact"] as const) describe(part === "car" ? "Car" : "Contact", () => {
  const of = CASES.find(c => c.key === part)!, make = (what: string, width: W, rows: Case["rows"] = []): Case => ({ ...of, key: `${part}-${what}-${width}`, act: "none", rows, set: part === "car" ? undefined : of.set }); // the fixture's own Car
  // Contact ‘Direction’ is given back to S0: in the page's 320 px column the boxes wrap, so Side by side only makes them narrower. Its row stays in the table.
  const direction: Case["rows"] = [];
  // Each group is a trial with a section of its own: the four together outlast a run. With screen needs a start before it, else there is nothing to save.
  const STEPS = [TABLE.slice(0, 1), TABLE.slice(1, 3), TABLE.slice(3)];
  const cases = WIDTHS.flatMap(k => [...STEPS.map((_, i) => make("start" + i, k)), make("old", k), ...direction.length ? [make("direction", k, direction)] : []]); let w: Boxes;
  beforeAll(async () => { w = await boxes(cases); }, 240_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  // Each editor opens two visitor pages together. Run one trial at a time to keep navigation within 9 s.
  for (const width of WIDTHS) {
    for (const [i, steps] of STEPS.entries()) it(`T318.3 line 1 ${of.part}: Starts and Wait at ${width}, unset, ${steps.map(s => s.starts).join(", ")}`, () => trial(w, `${part}-start${i}-${width}`, width, async (p, one, bad) => {
      const was = node(w, one), [near, far] = await Promise.all([arrive(w, one, width), arrive(w, one, width, { far: true })]);
      await animation(p, one.q); await timing(p); const row = await readRow(p), d = does(near, far), as = /After previous|At time/.test(row.picked) ? "later" : row.picked;
      if (as !== d) bad(`saved without Starts, the panel names "${row.picked || "nothing"}", the visitor's page starts it "${d}" (0.7 s: ${near.soon}, end ${near.seen}, unscrolled ${far.before})`);
      if (part === "car" && !i) { await toPanel(p); await picture(p as never, "car-panel").catch(e => bad(`car-panel: ${short(e)}`)); }
      for (const s of steps) {
        const own = { ...s, only: undefined }, tell = (t: string) => bad(`${s.starts}, ${s.wait}: ${t}`);
        try {
          await choose(p, s.starts); if ((await readRow(p)).value !== s.wait) await type(p, s.wait);
          await quiet(p); await save(p as never); const kept = differ(was, node(w, one)), ends = kept.map(k => k.split(":")[0]!.split(".").pop());
          // Stored once; ‘With screen’ with Wait 0 leaves the part as it was.
          if (s.comes === "stands" ? kept.length : !kept.length || kept.length > 2 || new Set(ends).size !== ends.length) tell(`the store changed at ${kept.join("; ") || "no place"}`);
          note(`trial | ${part}-start${i}-${width} | ${s.starts}, ${s.wait} stored: ${kept.join("; ") || "nothing"}`);
          await reload(p); await animation(p, one.q);
          for (const t of wrongLine(await readLine(p), own)) tell("after the reload " + t);
          await timing(p); const r = await readRow(p); for (const t of [...wrongStarts(r, own), ...wrongWait(r, own)]) tell("after the reload " + t);
          const v = await arrive(w, one, width, s.comes === "scroll" ? { far: true } : {}); for (const t of wrongVisit(of.part, v, own, near)) tell(`visitor: ${t}`);
        } catch (e) { tell("stopped: " + short(e)); await reload(p).catch(() => {}); await animation(p, one.q); await timing(p); }
      }
    }), 270_000);
    it(`T318.3 line 1 ${of.part}: an old start at ${width} stays until a new one is chosen`, () => {
      const key = `${part}-old-${width}`, one = w.all.get(key)!; store(w, one, x => { (x.look ??= {}).input = { ...x.look.input, ...OLD }; });
      return trial(w, key, width, async (p, _one, bad) => {
        const held = () => Object.entries(OLD).filter(([k, v]) => node(w, one).look?.input?.[k] === v).length, any = () => Object.keys(OLD).filter(k => k in (node(w, one).look?.input ?? {}));
        const [id, choice] = OTHER[part]; await put(p, one, id, choice); await quiet(p); const was = node(w, one); await save(p as never);
        if (held() !== 2) bad(`saved with another change, the old start is ${JSON.stringify(node(w, one).look?.input)}`); if (!differ(was, node(w, one)).length) bad("test: the other change was not stored");
        await reload(p); await animation(p, one.q); await timing(p); const r = await readRow(p); note(`trial | ${key} | the panel names ${r.picked || "nothing"} with ${r.value}`);
        // What the panel names is what the visitor gets, also for a start that an earlier editor stored.
        const [near, far] = await Promise.all([arrive(w, one, width), arrive(w, one, width, { far: true })]), gets = does(near, far), says = /After previous|At time/.test(r.picked) ? "later" : r.picked;
        if (says !== gets) bad(`an old start: the panel names "${r.picked || "nothing"}, ${r.value}", the visitor's page starts it "${gets}" (0.7 s: ${near.soon}, end ${near.seen})`);
        await choose(p, "On scroll"); await quiet(p); await save(p as never); if (any().length) bad(`a new Starts saved, the old one is still there: ${any().join(", ")}`);
        const v = await arrive(w, one, width, { far: true }); if (v.before > .02 || v.seen < .98) bad(`On scroll chosen anew, the visitor sees it ${v.before} unscrolled, ${v.seen} scrolled to`);
      });
    }, 270_000);
    // Side by side can only show at 1280: at 390 the boxes stack either way.
    if (direction.length) it(`T318.3 line 3 ${of.part}: Direction at ${width}`, async () => { const red = await walk(w, cases.find(c => c.key === `${part}-direction-${width}`)!, width); if (red.length) throw new Error(red.join("\n")); }, 270_000);
  }
});
