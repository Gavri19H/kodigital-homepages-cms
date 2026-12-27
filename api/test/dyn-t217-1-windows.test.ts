// T217.1: a Save of the Event plan after a change in another window. Written from the page of the task before any product code of the subject was read.
import { describe, it } from "vitest";
import { noteBreak } from "./helpers/cms-design";
import { BOTH, check, dots, ENDING, event, fieldSave, flashed, inOrder, inSpring, linePlants, OTHER, press, prove, readPage, receipt, receiptOf, refused, rename, shoot, showGrid, table, there,
  type Lost, type Reading, type Spring, type Which, type Win } from "./helpers/dyn-t217-page";

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** There Start becomes Begin and is saved; here Red becomes Rose, not saved yet. */
async function faster(s: Spring): Promise<Reading> {
  const there = await s.second();
  await rename(there.p, "Start", "Begin");
  await press(there, "Save", "Saved");
  const now = await s.stored();
  check(there.puts[0]?.status === 200 && eq(inOrder(now.events), ["Begin", "Red", "Blue"]) && now.tag !== s.first.tag, "The other window's Save must be stored", { puts: there.puts.map(x => x.status), events: now.events });
  await rename(s.p, "Red", "Rose");
  check(!s.here.puts.length, "Save cell must send nothing", s.here.puts);
  return readPage(s.p, "Save", OTHER);
}
/** Everything the first row says after one press here; `n` = the how manieth. */
async function afterRefusal(s: Spring, which: Which, before: Reading, n: number): Promise<string[]> {
  const { here, p } = s, put = here.puts.at(-1), events = inOrder((await s.stored()).events), wrong = (await refused(p, which, before)).map(f => `${f.rule}: ${f.says}`);
  if (here.puts.length !== n) wrong.push(`one PUT per press, saw ${here.puts.length}`);
  if (put?.match !== s.first.tag) wrong.push(`If-Match ${put?.match}, not the ETag from before both renames ${s.first.tag}`);
  if (put?.status !== 412) wrong.push(`answer ${put?.status}, not 412`);
  if (!eq(events, ["Begin", "Red", "Blue"])) wrong.push(`stored ${events}, not Begin, Red, Blue`);
  const flash = await flashed(p);
  if (flash.length) wrong.push(`"Saved" appeared on the way: ${JSON.stringify(flash)}`);
  return wrong.map(t => `press ${n}: ${t}`);
}
/** Everything a good Save says: its word, the version it carried, what is stored. */
async function afterGood(s: Spring, w: Win, which: Which, want: string[]): Promise<string[]> {
  const put = w.puts.at(-1), events = inOrder((await s.stored()).events), wrong = await receipt(w.p, which);
  if (put?.status !== 200) wrong.push(`answer ${put?.status}, not 200`);
  if (put?.match !== put?.now) wrong.push(`If-Match ${put?.match}, not the ETag a GET gave right before it ${put?.now}`);
  if (!eq(events, want)) wrong.push(`stored ${events}, not ${want}`);
  return wrong;
}
/** Every connectors PUT of this window carried a version. */
const versions = (w: Win) => w.puts.every(x => x.match) ? [] : ["a PUT went out without If-Match: " + JSON.stringify({ puts: w.puts.map(x => [x.match ?? "none", x.status]), field: w.lost })];
/** Here the field's own Save lost its answer; what the server has of it is as it should be. */
async function fieldLost(s: Spring, lose: Lost) {
  await fieldSave(s.here, lose);
  const now = await s.stored();
  check(JSON.stringify(now.connectors).includes(ENDING) === (lose === "after"), `The set-up: the field's Save cut ${lose} the server`, { sent: s.here.lost, connectors: now.connectors });
}
/** Row 3 (a): then the other window saves Begin, here Rose is saved, twice. */
async function rowThreeOther(s: Spring, picture = ""): Promise<string[]> {
  const { p, here } = s, wrong: string[] = [];
  await fieldLost(s, "after");
  const other = await s.second();
  await rename(other.p, "Start", "Begin");
  await press(other, "Save", "Saved");
  check(eq(inOrder((await s.stored()).events), ["Begin", "Red", "Blue"]), "The other window's Save must be stored", other.puts.map(x => x.status));
  await showGrid(p);
  await rename(p, "Red", "Rose");
  const before = await readPage(p, "Save", OTHER);
  for (const n of [1, 2]) {
    await press(here, "Save", OTHER);
    const put = here.puts.at(-1), now = await s.stored(), events = inOrder(now.events);
    if (put?.status !== 412) wrong.push(`press ${n}: answer ${put?.status}, not 412`);
    if (!eq(events, ["Begin", "Red", "Blue"])) wrong.push(`press ${n}: stored ${events}, not Begin, Red, Blue: the other window's change must stand`);
    if (!JSON.stringify(now.connectors).includes(ENDING)) wrong.push(`press ${n}: the field's value is gone`);
    wrong.push(...(await refused(p, "Save", before)).map(f => `press ${n}: ${f.rule}: ${f.says}`));
    if (picture) await shoot(p, `${picture}-${n}`);
    if (put?.status === 200) break; // it went over the other window: nothing is left to press a second time
  }
  return [...wrong, ...versions(here)];
}
const reloadPlan = async (s: Spring, name: string) => { await s.p.reload({ waitUntil: "load" }); await showGrid(s.p); await there("Event " + name, event(s.p, name)); };

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const which of BOTH) it(`T217.1 row 1 refused twice at ${which}, then reloaded and saved`, () => inSpring(width, async s => {
    const { p, here } = s, before = await faster(s), wrong: string[] = [], name = which === "Save" ? "save" : "settings";
    for (const n of [1, 2]) {
      await press(here, which, OTHER);
      wrong.push(...await afterRefusal(s, which, before, n));
      await shoot(p, `row1-${name}-press-${n}`);
    }
    await reloadPlan(s, "Begin");
    const seen = await table(p);
    if (!eq(seen, ["Begin", "Red", "Blue"]) || await dots(p).count()) wrong.push(`after the reload the table must read Begin, Red, Blue without a dot, reads ${seen}`);
    await rename(p, "Red", "Rose");
    await press(here, "Save", "Saved");
    wrong.push(...(await afterGood(s, here, "Save", ["Begin", "Rose", "Blue"])).map(t => "after the reload: " + t));
    await shoot(p, `row1-${name}-saved`);
    check(!wrong.length, `T217.1 row 1 ${which} ${width}`, wrong);
  }), 150_000);

  it("T217.1 row 2 three own Saves without a reload", () => inSpring(width, async s => {
    const { p, here } = s, wrong: string[] = [];
    const steps: [string, string, Which, string[]][] = [["Start", "Begin", "Save", ["Begin", "Red", "Blue"]], ["Begin", "Next", "Save settings", ["Next", "Red", "Blue"]], ["Red", "Rose", "Save", ["Next", "Rose", "Blue"]]];
    for (const [old, name, which, want] of steps) {
      await rename(p, old, name);
      await press(here, which, receiptOf(which));
      wrong.push(...(await afterGood(s, here, which, want)).map(t => `${name} at ${which}: ${t}`));
      await shoot(p, `row2-${name}`);
    }
    if (here.puts.length !== 3) wrong.push(`three presses, ${here.puts.length} PUTs`);
    await reloadPlan(s, "Next");
    const seen = await table(p);
    if (!eq(seen, ["Next", "Rose", "Blue"])) wrong.push(`after the reload the table reads ${seen}`);
    check(!wrong.length, `T217.1 row 2 ${width}`, wrong);
  }), 150_000);

  // What the review reads for (pair 5): the line follows the pressed button, never two.
  it("T217 pair 5 the line moves to the other button", () => inSpring(width, async s => {
    const { here } = s, before = await faster(s), wrong: string[] = [];
    for (const [i, which] of (["Save settings", "Save", "Save settings"] as Which[]).entries()) {
      await press(here, which, OTHER);
      wrong.push(...(await afterRefusal(s, which, before, i + 1)).map(t => `${which}: ${t}`));
    }
    check(!wrong.length, `T217 pair 5 ${width}`, wrong);
  }), 150_000);

  it("T217.1 row 3 a field's own Save with a lost answer, then another window's Save: refused twice", () => inSpring(width, async s => {
    const wrong = await rowThreeOther(s, "row3-other");
    check(!wrong.length, `T217.1 row 3 (a) ${width}`, wrong);
  }), 150_000);
  for (const lose of ["after", "before"] as Lost[]) it(`T217.1 row 3 a field's own Save with a lost answer, ${lose === "after" ? "stored" : "not stored"}: the next Save is stored`, () => inSpring(width, async s => {
    const { p, here } = s;
    await fieldLost(s, lose);
    await showGrid(p);
    await rename(p, "Red", "Rose");
    await press(here, "Save", "Saved");
    const now = await s.stored(), events = inOrder(now.events), put = here.puts.at(-1), wrong = [...await receipt(p, "Save"), ...versions(here)];
    if (put?.status !== 200) wrong.push(`answer ${put?.status}, not 200`);
    if (!eq(events, ["Start", "Rose", "Blue"])) wrong.push(`stored ${events}, not Start, Rose, Blue`);
    if (!JSON.stringify(now.connectors).includes(ENDING)) wrong.push("the field's value is gone: " + JSON.stringify(now.connectors));
    await shoot(p, "row3-saved-" + lose);
    check(!wrong.length, `T217.1 row 3 ${lose === "after" ? "(b)" : "(c)"} ${width}`, wrong);
  }), 150_000);
  it("T217.1 row 3 broken on purpose", () => inSpring(width, async s => {
    s.here.forge = () => undefined; // the version is taken off every connectors PUT on its way
    const red = await rowThreeOther(s), says = red.find(t => /the other window's change must stand/.test(t));
    if (says) noteBreak("T217.1 row 3", `T217.1 row 3 (a) ${width}: the If-Match taken off the PUT`, says.slice(0, 600));
    check(says, `T217.1 row 3 ${width} didn't notice the lost change of the other window`, red);
  }), 150_000);

  // The breaks: the same checks on a page (or a network) that does it wrong.
  for (const which of BOTH) it(`T217.1 row 1 broken on purpose at ${which}`, () => inSpring(width, async s => {
    const { p, here } = s, before = await faster(s), key = `T217.1 row 1 ${which} ${width}`;
    await press(here, which, OTHER);
    const missed = (await prove(p, key, [...linePlants(p, which), { rule: "Controls", what: "Red instead of Rose in the table", at: event(p, "Rose"), text: "Red" }], () => refused(p, which, before))).map(f => f.says);
    here.forge = (_match, now) => now; // a Save that takes the newest version and writes over the other window
    await press(here, which, OTHER);
    const red = await afterRefusal(s, which, before, 2);
    for (const about of [/If-Match/, /answer 200/, /stored/, /One place/]) {
      const says = red.find(t => about.test(t));
      if (says) noteBreak("T217.1 row 1", `${key}: the Save carries the newest version, ${about.source}`, says.slice(0, 600)); else missed.push(`${about} didn't notice the Save over the other window`);
    }
    check(!missed.length, key, { missed, red });
  }), 150_000);
  it("T217.1 row 2 broken on purpose", () => inSpring(width, async s => {
    const { p, here } = s, key = `T217.1 row 2 ${width}`, missed: string[] = [];
    await rename(p, "Start", "Begin");
    await press(here, "Save", "Saved");
    here.forge = () => s.first.tag; // the version stays the old one after an own Save
    await rename(p, "Begin", "Next");
    await press(here, "Save settings", OTHER);
    const red = await afterGood(s, here, "Save settings", ["Next", "Red", "Blue"]);
    for (const about of [/"Saved\." must stand whole/, /another window/, /If-Match/, /stored/]) {
      const says = red.find(t => about.test(t));
      if (says) noteBreak("T217.1 row 2", `${key}: the old version again, ${about.source}`, says.slice(0, 600)); else missed.push(String(about));
    }
    check(!missed.length, key, { missed, red });
  }), 150_000);
});
