// T287: Lead offer, Test, the fold Reading the reply: each name once, in short words, one hint, the finished boxes.
// Written blind, from the order. READ = Save the reading. Both widths; a fresh offer per case.
import { afterEach, describe, expect, it, vi } from "vitest";
import { noteBreak, picture } from "./helpers/cms-design";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { READ } from "./helpers/dyn-t267";
import { SENTENCE, wire } from "./helpers/dyn-t271";
import { judge, pressRead, readings, sorted, TEXT, typeIn } from "./helpers/dyn-t276";
import { boxes, emptyAll, measures, NAMES, open, plant, read, rule, RULES, scroll, setUp, STORED, unplant, WORDS, wordsOf } from "./helpers/dyn-t287";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Case = Parameters<Parameters<typeof run>[1]>[0];
/** Like `run`, but the red message carries everything seen, whole. */
async function told(name: string, body: (c: Case) => Promise<void>) {
  const bad: string[] = [], say = (what: string, got?: unknown) => bad.push(got === undefined ? what : `${what}: ${JSON.stringify(got)}`);
  try { await body({ note: () => {}, is: (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) say(what, got); }, ok: (what, right, got) => { if (!right) say(what, got); } }); }
  catch (e) { say(`stopped: ${String((e as Error).message).split("\n")[0]}`); }
  expect(bad.length, `${name}: ${bad.join(" | ").slice(0, 900)}`).toBe(0);
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const row = (n: number, name: string, body: (c: Case, w: World, h: Here) => Promise<void>) => it(`T287.1 row ${n} ${width}: ${name}`, () => told(`T287.1 row ${n} ${width}`, c => inWorld(width, async (w, h) => { await setUp(w, h); await body(c, w, h); })), T);

  row(1, "each name once, in order, one hint, no second title, no frame", async (c, _w, h) => {
    const r = await read(h.p); c.is("what can be seen in the fold, in order", wordsOf(r), WORDS); c.is("frames round the boxes", r.frames, []);
  });
  row(2, "what the empty boxes say", async (c, _w, h) => {
    await emptyAll(h.p); const r = await read(h.p);
    c.is("the empty boxes say", r.boxes.map((b, i) => `${NAMES[i]}: ${b.empty}`), NAMES.map((n, i) => `${n}: ${i ? "Text or reply field" : "Optional"}`));
  });
  row(3, "names, boxes, gaps and the button", async (c, _w, h) => {
    await scroll(h.p, "start"); c.is("measures", measures(await read(h.p), width), []);
  });
  row(4, "a sentence with a comma is kept; a reading with nothing in it is refused", async (c, w, h) => {
    const p = h.p, wr = await wire(p), before = readings(w); await typeIn(p, "headline", TEXT);
    c.note(`READ: ${await pressRead(p, wr)}`); c.is("one new version", judge(w, before, { ...STORED, fields: { ...STORED.fields, headline: TEXT } }), []);
    await h.reload(); await open(p);
    const stands = await boxes(p).evaluateAll((es: any[]) => es.map(e => e.value));
    c.ok("after the reload the whole sentence, matches and result.a stand there", [TEXT, "matches", "result.a"].every(v => stands.includes(v)), stands);
    const stored = readings(w), sent = wr.reqs.length; await emptyAll(p); c.note(`second READ: ${await pressRead(p, wr)}`);
    c.is("sent by the second press", wr.reqs.slice(sent).map(e => e.kind), []);
    c.ok("the refusal's sentence stands in the fold", await p.locator("[data-t287-fold]").getByText(SENTENCE).filter({ visible: true }).count() === 1, wordsOf(await read(p)));
    c.ok("the button stands", await p.locator(READ).isVisible()); c.is("the stored reading stays", sorted(readings(w)), sorted(stored));
  });

  // The design: each rule in a world of its own; its planted fault on the first screen only.
  for (const screen of ["lead-offer-reply", "lead-offer-reply-text"] as const) {
    const stand = async (w: World, h: Here) => { await setUp(w, h); if (screen === "lead-offer-reply-text") await typeIn(h.p, "headline", TEXT); await scroll(h.p, screen === "lead-offer-reply" ? "start" : "end"); };
    it(`Design picture ${screen} ${width}`, () => inWorld(width, async (w, h) => { await stand(w, h); await picture(h.p, screen); }), T);
    for (const which of RULES) it(`Design ${which} ${screen} ${width}`, () => inWorld(width, async (w, h) => {
      await stand(w, h); const found = await rule(h.p, which, width);
      if (screen === "lead-offer-reply") {
        await plant(h.p, which); const red = (await rule(h.p, which, width)).filter(s => !found.includes(s)); await unplant(h.p);
        expect(red, `${which}: the planted fault isn't heard`).not.toEqual([]); noteBreak(which, `PLANTED on ${screen} ${width}`, red[0]!.slice(0, 200));
        expect(await rule(h.p, which, width), `${which}: the planted fault taken out`).toEqual(found);
      }
      expect(found.length, `${which} on ${screen} at ${width}: ${found.slice(0, 8).join(" | ").slice(0, 900)}`).toBe(0);
    }), T);
  }
});
