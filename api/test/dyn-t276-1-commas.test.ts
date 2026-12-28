// T276: saving the reading of a partner's reply changes only what a person typed, and a plain text keeps its commas.
// Written blind, from the order. READ = Save the reading, TOP = Save on top. After each press the WHOLE stored reading is compared as an object: key order says nothing, the order inside a list counts.
import { afterEach, describe, it, vi } from "vitest";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, T, WIDTHS, type Here, type World } from "./helpers/dyn-t253";
import { newer, questions, top, wire, type Ask, type Wire } from "./helpers/dyn-t271";
import { empty, judge, openAll, pressRead, reading, readings, shown, start, TEXT, typeIn, writeReading, type Field, type Version } from "./helpers/dyn-t276";

type Case = Parameters<Parameters<typeof run>[1]>[0];
type Obj = Record<string, any>;
const SPLITS = "[S0:READING-COMMA-SPLITS]", CUT = "[S0:READING-TEXT-CUT-AT-COMMA]";
const RESPONSE = { a: "{response:a.b}", c: "{response:c.d}" }, SUB = `${RESPONSE.a}, Fundera, Inc.`, TRACK = `${RESPONSE.a}, ${RESPONSE.c}`;
/** T276.2 row 1 as it has to stand in the store. */
const PLAIN = { headline: TEXT, subheadline: [RESPONSE.a, "Fundera, Inc."], tracking_id: [RESPONSE.a, RESPONSE.c] };

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  interface Stage { w: World; h: Here; ask: Ask; wr: Wire; before: Version[] }
  /** One case in a world of its own, the reading in the store and every fold open; no press may bring the browser's question. */
  const row = (task: string, name: string, bid: "response" | "static", body: (c: Case, s: Stage) => Promise<void>) => it(`${task} ${width}: ${name}`, () => run(`${task} ${width}: ${name}`, c => inWorld(width, async (w, h) => {
    const ask = questions(h.p); ask.answer = "accept"; const before = await start(w, h, bid), wr = await wire(h.p); c.note("set-up stands: stored, folds open, boxes filled");
    await body(c, { w, h, ask, wr, before }); c.is("the browser's question", ask.seen, []);
  })), T);
  /** READ once: its one request and the whole stored reading. */
  const save = async (c: Case, s: Stage, what: string, want: Obj) => { const before = readings(s.w), said = await pressRead(s.h.p, s.wr); c.note(`${what}: ${said}`); c.is(`${what}, sent`, said.split(";")[0], "version 201"); c.is(what, judge(s.w, before, want), []); };
  /** A reload after a stored READ. Whether the browser asks then isn't ordered here: noted, not judged (start version: it asks in T276.2 row 2). */
  const reloadAfter = async (c: Case, s: Stage) => { const from = s.ask.seen.length; await s.h.reload(); c.note(`asked at the reload after READ: ${JSON.stringify(s.ask.seen.splice(from))}`); };
  const typeAll = async (s: Stage) => { await typeIn(s.h.p, "headline", TEXT); await typeIn(s.h.p, "subheadline", SUB); await typeIn(s.h.p, "tracking_id", TRACK); };

  row("T276.1 row 1", `Tracking id, READ; Small print, READ ${SPLITS}`, "response", async (c, s) => {
    await typeIn(s.h.p, "tracking_id", "result.t"); await save(c, s, "first READ", reading({ tracking_id: "result.t" }));
    await typeIn(s.h.p, "disclaimer", "result.d"); await save(c, s, "second READ", reading({ tracking_id: "result.t", disclaimer: "result.d" }));
  });

  row("T276.1 row 2", `Here, Tracking id, TOP ${SPLITS}`, "response", async (c, s) => {
    const p = s.h.p, last = s.before.at(-1)!.v; await s.h.type("Here"); await openAll(p); await typeIn(p, "tracking_id", "result.t");
    const said = await top(s.h, s.wr); c.note(`TOP: ${said}`); c.ok("TOP stored and the page loaded anew", /version 201.*; page loaded anew$/.test(said), said); c.is("POSTs of a version", s.wr.of("version").length, 1);
    c.is("TOP", judge(s.w, s.before, reading({ tracking_id: "result.t" })), []); c.is("zip's Field label", newer(s.w, last).map(v => v.zip), ["Here"]);
  });

  row("T276.1 row 3", `Headline and the list's place emptied, READ; Headline a.x, b.y, READ ${SPLITS}`, "response", async (c, s) => {
    await empty(s.h.p, "headline"); await empty(s.h.p, "carriers_path"); await save(c, s, "first READ", reading({ headline: null, carriers_path: null }));
    await typeIn(s.h.p, "headline", "a.x, b.y"); await save(c, s, "second READ", reading({ headline: ["a.x", "b.y"], carriers_path: null }));
  });

  row("T276.2 row 1", `a fixed price, three texts with commas, READ ${CUT}`, "static", async (c, s) => { await typeAll(s); await save(c, s, "READ", reading(PLAIN)); });

  row("T276.2 row 2", `then reload; Small print, READ ${CUT}`, "static", async (c, s) => {
    const p = s.h.p; await typeAll(s); c.note(`READ before the reload: ${await pressRead(p, s.wr)}`); await reloadAfter(c, s); await openAll(p);
    const now = await shown(p), three = (all: Record<Field, string>) => [all.headline, all.subheadline, all.tracking_id]; c.is("the three boxes after the reload", three(now), [TEXT, SUB, TRACK]);
    await typeIn(p, "disclaimer", "result.d"); await save(c, s, "READ after the reload", reading({ ...PLAIN, disclaimer: "result.d" }));
  });

  // One real press, then what is wanted written over its version (so this runs on any build), and each fault put into that version and taken out again.
  row("T276.1 planted faults", "each heard by the reader of the store", "response", async (c, s) => {
    await typeIn(s.h.p, "tracking_id", "result.t"); c.note(await pressRead(s.h.p, s.wr)); const db = s.w.kit.database, kept = readings(s.w).at(-1)!.reading as Obj;
    const plant = (name: string, want: Obj, spoil: (v: Obj) => void, heard: RegExp) => { writeReading(s.w, want); c.is(`${name}: nothing planted`, judge(s.w, s.before, want), []);
      const bad = structuredClone(want); spoil(bad); writeReading(s.w, bad); const red = judge(s.w, s.before, want); c.ok(`${name} isn't heard`, red.length === 1 && heard.test(red[0]!), red); console.log(`PLANT ${name} | ${width} | ${red[0]?.slice(0, 150) ?? "NOT HEARD"}`);
      writeReading(s.w, want); c.is(`${name}: taken out`, judge(s.w, s.before, want), []); };
    const one = reading({ tracking_id: "result.t" }), two = reading(PLAIN), none = reading({ headline: null, carriers_path: null });
    plant("note gone", one, v => { delete v.note; }, /^stored/); plant("my_key gone", one, v => { delete v.fields.my_key; }, /^stored/);
    plant("the text cut into a list", two, v => { v.fields.headline = TEXT.split(", "); }, /^stored/); plant("a list turned round", two, v => { v.fields.tracking_id.reverse(); }, /^stored/);
    plant("carriers_path still there after emptying", none, v => { v.carriers_path = "matches"; }, /^stored/);
    writeReading(s.w, one); const last = db.prepare("SELECT * FROM leadgen_offer_payload_schemas ORDER BY id DESC LIMIT 1").all()[0] as Obj, twin: Obj = { ...last, id: Number(last.id) + 1, version: Number(last.version) + 1 }; if ("public_id" in twin) twin.public_id = `${twin.public_id}x`;
    const use = (id: unknown) => db.prepare("UPDATE leadgen_offers SET active_payload_schema_id = ? WHERE public_id = ?").run(id as number, s.w.id), names = Object.keys(twin);
    db.prepare(`INSERT INTO leadgen_offer_payload_schemas (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(...names.map(n => twin[n])); use(twin.id);
    const red = judge(s.w, s.before, one); c.ok("an unasked second version isn't heard", red.length === 1 && /^2 new versions/.test(red[0]!), red); console.log(`PLANT an unasked second version | ${width} | ${red[0] ?? "NOT HEARD"}`);
    use(last.id); db.prepare("DELETE FROM leadgen_offer_payload_schemas WHERE id = ?").run(twin.id); c.is("the second version taken out", judge(s.w, s.before, one), []); writeReading(s.w, kept);
    await reloadAfter(c, s); // the same question where no comma was typed
  });
});
