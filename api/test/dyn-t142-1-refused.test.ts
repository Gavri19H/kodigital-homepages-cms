// T142.1 row 1: a refused save of the Event plan. One fresh Spring draft per trial, both Save buttons, both widths.
// Written from the page of the task, before any product code of the subject was read.
import { describe, it } from "vitest";
import { ANSWERS, appeared, applyNick, backAsks, cancelCell, check, NO_FUNNEL, nickIn, NOT_SAVED, read, readStart, refusal, same, showGrid, spring,
  standing, store, TYPED, WANTED, type Which, type World } from "./helpers/dyn-t142-page";

const below = Object.keys(ANSWERS), settings = [below[0]!, below.at(-1)!];
const trials: [Which, string][] = [...below.map(a => ["Save", a] as [Which, string]), ...settings.map(a => ["Save settings", a] as [Which, string])];

async function inSpring(width: number, body: (w: World) => Promise<void>) {
  const w = await spring(width);
  try { await body(w); } finally { await w.close(); }
}
/** nick stands in Start, kept in the page alone: nothing went out. */
async function typed(w: World) {
  await applyNick(w.p);
  same("Save cell must send nothing", w.puts, []);
  same("Save cell must store nothing", await w.stored(), w.first);
  return read(w.p, "Save", NOT_SAVED);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const [which, name] of trials) it(`T142.1 row 1 ${which}, ${name}`, () => inSpring(width, async w => {
    const { p } = w, { answer, line, raw } = ANSWERS[name]!, wrong: string[] = [];
    // Every part of the row is looked at, also after one of them was wrong.
    const part = async (what: string, look: () => Promise<void>) => { try { await look(); } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 1800)); } };
    const before = await typed(w);
    check(before.dot, "The orange dot must stand behind the name before the Save", await standing(p));

    await store(w, which, answer, line);
    await part("the refusal", async () => {
      // The look of the line is judged by the design test; here: the words, once, at the pressed Save, and the dot.
      const found = (await refusal(p, which, line, raw, before)).filter(f => f.rule !== "Look");
      check(!found.length, `One line "${line}" at ${which}`, found.map(f => f.says));
    });
    await part("Saved for a moment", async () => {
      const flash = (await appeared(p)).filter(t => /\bsaved\b/i.test(t.replace(/\b(not saved|unsaved changes)\b/gi, "")));
      check(!flash.length, '"Saved" appeared on the way', flash);
    });
    await part("nothing stored", async () => {
      same("One press, one PUT", w.puts.map(x => x.answered), [answer.status]);
      same("A refused save must store nothing", await w.stored(), w.first);
    });
    await part("Back", async () => { await backAsks(w); });
    await part("the typed work", async () => { same("Start after the refusal", await readStart(p), TYPED); await cancelCell(p); });

    // The same Save once more, answered by the server itself.
    const sent = w.puts.length;
    await store(w, which);
    await part("the good Save", async () => {
      same("One press, one PUT to the server", w.puts.slice(sent).map(x => x.answered), ["server"]);
      const body = JSON.parse(w.puts[sent]!.body);
      same("nick in the PUT", nickIn(body.plan ? body : body.connectors?.plan ? body.connectors : body.area ?? body), WANTED);
      same("nick stored", nickIn(await w.stored()), WANTED);
    });
    const stays = async (when: string) => {
      const now = await read(p, "Save", line);
      check(!now.lines.length && ![...now.texts, ...now.spoken].some(t => t.includes(NOT_SAVED) || t.includes(NO_FUNNEL)) && !now.alerts.length, "The line must be gone " + when, { lines: now.lines, alerts: now.alerts });
      check(!now.dot, "The orange dot must be gone " + when, await standing(p));
      same("Start " + when, await readStart(p), TYPED);
      await cancelCell(p);
    };
    await part("after the good Save", () => stays("after the good Save"));
    const questions = w.asked.length;
    await p.reload({ waitUntil: "load" });
    await showGrid(p);
    await part("after a reload", async () => {
      same("A reload after the good Save must not ask", w.asked.length, questions);
      await stays("after a reload");
      same("nick stored after a reload", nickIn(await w.stored()), WANTED);
      same("connectors PUTs in all", w.puts.map(x => x.answered), [answer.status, "server"]);
    });
    check(!wrong.length, `${wrong.length} parts of the row are wrong`, wrong);
  }), 90_000);

  // What the review reads for (pairs 1, 2, 6 and 9): the second refusal, and the other Save.
  it("T142 pair 1 and 9, refused twice at Save: still one line, said again, the focus stays", () => inSpring(width, async w => {
    const before = await typed(w), { answer, line, raw } = ANSWERS["400 empty"]!, wrong: unknown[] = [];
    for (const time of ["first", "second"]) {
      await store(w, "Save", answer, line);
      wrong.push(...(await refusal(w.p, "Save", line, raw, before)).filter(f => f.rule !== "Look").map(f => time + ": " + f.says));
      if (!(await appeared(w.p)).some(t => t.includes(line))) wrong.push(time + ": the line wasn't drawn anew");
      if (!(await read(w.p, "Save", line)).focus) wrong.push(time + ": the focus left the pressed Save for " + await w.p.evaluate("document.activeElement?.outerHTML.slice(0, 200)"));
    }
    same("Two presses, two PUTs", w.puts.map(x => x.answered), [400, 400]);
    same("Nothing is stored", await w.stored(), w.first);
    check(!wrong.length, "Refused twice", wrong);
  }), 90_000);
  it("T142 pair 2, refused at Save settings, then at Save, then at Save settings: the line stands at the pressed one alone", () => inSpring(width, async w => {
    const before = await typed(w), wrong: string[] = [];
    for (const [which, name] of [["Save settings", "400 empty"], ["Save", "404"], ["Save settings", "422 with {}"]] as const) {
      const { answer, line, raw } = ANSWERS[name]!;
      await store(w, which, answer, line);
      wrong.push(...(await refusal(w.p, which, line, raw, before)).filter(f => f.rule !== "Look").map(f => `${which}, ${name}: ${f.says}`));
      const other = (await read(w.p, which, line === NOT_SAVED ? NO_FUNNEL : NOT_SAVED)).lines;
      if (other.length) wrong.push(`${which}, ${name}: the line of the Save before still stands ${JSON.stringify(other.map(l => l.where))}`);
    }
    same("Nothing is stored", await w.stored(), w.first);
    check(!wrong.length, "The line follows the pressed Save", wrong);
  }), 90_000);
});
