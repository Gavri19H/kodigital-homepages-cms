// PROOF ONLY, never part of a release: the drawing of POST /api/admin/leadgen/sections/preview letter for letter as commit 51cf033e4 gave it.
// It shows that putting its reads together changes nothing. A later release changes this drawing on purpose; what must last is in
// preview-waits.test.ts. test/fixtures/preview-same-answer.json holds the answers of 51cf033e4, whose reads went one after the other:
// never record them again to turn a red case green (PREVIEW_RECORD=1 is only for another base).
// Nothing is left out of an answer: status, headers and the whole body. The clock (Date) and crypto.randomUUID are pinned instead.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ask, changes, difference, DRAWN, FAILING, FAILING_REFUSED, failAlways, failNth, HOW, inTheWorld, kinds, MINUTES, pause, readsOf, REFUSED, store, WITHOUT,
  type Answer, type Read } from "./helpers/preview-world";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const FIXTURE = fileURLToPath(new URL("./fixtures/preview-same-answer.json", import.meta.url));
const RECORD = process.env["PREVIEW_RECORD"] === "1";
/** `words`: every different piece of an answer once. `answers`: the pieces of each answer, "4-9 12" for 4 to 9 and 12, and a sum of the
 *  whole. `failing`: for each request and each of its reads the answers left when that read fails (numbers into `after`).
 *  `always`: for each request and each kind of read (a table, or a part a drawing may do without) the answer left when all of them fail. */
type Fixture = { words: string[]; answers: Record<string, string>; after: string[]; failing: Record<string, Record<string, number[]>>; always: Record<string, Record<string, number>> };
const kept: Fixture = existsSync(FIXTURE) && !RECORD ? JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture
  : { words: [], answers: {}, after: [], failing: {}, always: {} };

const at = new Map<string, number>();
function packed({ pieces, whole }: Answer): string {
  const runs: [number, number][] = [];
  for (const piece of pieces) {
    let n = at.get(piece);
    if (n === undefined) at.set(piece, n = kept.words.push(piece) - 1);
    const last = runs.at(-1);
    if (last && last[1] + 1 === n) last[1] = n; else runs.push([n, n]);
  }
  return `${whole} ${runs.map(([a, b]) => a === b ? a : `${a}-${b}`).join(" ")}`;
}
function unpacked(line: string): Answer {
  const [whole, ...runs] = line.split(" ");
  const pieces = runs.flatMap(run => { const [a, b = a] = run.split("-").map(Number); return kept.words.slice(a!, b! + 1); });
  return { status: Number(pieces[0]!.slice(7)), pieces, whole: whole! };
}
function same(name: string, got: Answer): void {
  if (RECORD) { kept.answers[name] = packed(got); return; }
  expect(kept.answers[name], `no recorded answer for "${name}"`).toBeDefined();
  expect(difference(got, unpacked(kept.answers[name]!)), name).toBe("");
}

/** What the recorded code left when this read failed: this very statement; else, for a statement it did not make, the statements over
 *  the same tables it now holds together (one that had to refuse still must); else, for a read it never made, only the unbroken answer. */
function allowed(name: string, how: string, read: Read): Answer[] {
  const base = kept.failing[`${name} / ${how}`]!;
  const answers = (ids: string[]) => [...new Set(ids.flatMap(id => base[id]!))].map(n => unpacked(kept.after[n]!));
  if (base[read.id]) return answers([read.id]);
  const part = Object.keys(WITHOUT).find(one => WITHOUT[one]!.is(read)), alone = part && kept.always[`${name} / ${how}`]?.[part];
  if (typeof alone === "number") return [unpacked(kept.after[alone]!)]; // a part the drawing may do without, asked for in other words
  const mine = read.id.replace(/ \w{8}$/, "").split("+");
  const tables = (id: string) => id.startsWith("KV ") ? [id] : id.replace(/ \w{8}$/, "").split("+");
  const ids = Object.keys(base);
  let near = ids.filter(id => tables(id).every(one => mine.includes(one)));
  if (!near.length) near = ids.filter(id => tables(id).some(one => mine.includes(one)));
  if (!near.length) return [unpacked(kept.answers[name]!)];
  const strict = near.filter(id => answers([id]).every(one => one.status >= 500));
  return answers(strict.length ? strict : near);
}

describe.skipIf(!hasSqlite)("a section's drawing answers as before", () => {
  inTheWorld();
  afterAll(() => {
    if (!RECORD) return;
    const list = (all: string[]) => all.map(one => JSON.stringify(one)).join(",\n");
    const rows = (all: Record<string, unknown>) => Object.entries(all).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(",\n");
    writeFileSync(FIXTURE, `{"words": [\n${list(kept.words)}\n],\n"answers": {\n${rows(kept.answers)}\n},\n"after": [\n${list(kept.after)}\n],\n"failing": {\n${rows(kept.failing)}\n},\n"always": {\n${rows(kept.always)}\n}}\n`);
  });

  /** The reads answer in another order than they were asked; the answer stays. */
  async function anyOrder(name: string, body: unknown): Promise<void> {
    for (const times of [[6, 1, 4, 0, 3], [0, 5, 1, 7]]) {
      let turn = 0;
      same(name, await ask(body, { gate: () => pause(times[turn++ % times.length]!) }));
    }
  }
  it.each(Object.entries(DRAWN))("draws: %s", async (name, body) => {
    const got = await ask(body);
    expect(got.status, got.pieces.join("\n").slice(0, 400)).toBe(200);
    same(name, got);
    await anyOrder(name, body);
  }, MINUTES);
  it.each(Object.entries(REFUSED))("refuses: %s", async (name, body) => {
    const got = await ask(body);
    expect([400, 404], got.pieces.join("\n").slice(0, 400)).toContain(got.status);
    same(name, got);
    await anyOrder(name, body);
  }, MINUTES);

  /** A request that is refused anyway may also be refused because of the failed read (reads side by side); it is never drawn. */
  const stillRefused = (name: string, got: Answer) => REFUSED[name] !== undefined && got.status >= 500;
  const left = (got: Answer): number => {
    const line = packed(got), index = kept.after.indexOf(line);
    return index < 0 ? kept.after.push(line) - 1 : index;
  };
  const failing = [...FAILING.map(name => [name, DRAWN[name]!] as const), ...FAILING_REFUSED.map(name => [name, REFUSED[name]!] as const)];
  /** ONCE: the read was asked again and the answer is the healthy one, or it is the recorded one of that failure; never a third. */
  it.each(failing)("every read failing once, in turn: %s", async (name, body) => {
    const wrong: string[] = [];
    const count = (await readsOf(body)).length;
    for (const [how, way] of Object.entries(HOW)) {
      const base: Record<string, number[]> = {};
      for (let n = 0; n < count; n++) {
        const failed = await failNth(body, n, way);
        if (!failed) continue;
        const { read, got } = failed;
        if (RECORD) {
          const index = left(got);
          base[read.id] = [...new Set([...(base[read.id] ?? []), index])];
          continue;
        }
        const may = [...allowed(name, how, read), unpacked(kept.answers[name]!)];
        if (stillRefused(name, got)) continue;
        const off = may.map(one => difference(got, one));
        if (!off.includes("")) wrong.push(`read ${n + 1} fails (${how}): ${read.words.slice(0, 160)}\n  recorded status ${may.map(one => one.status).join(" or ")}, now ${got.status}; ${off[0]}`);
      }
      if (RECORD) kept.failing[`${name} / ${how}`] = base;
    }
    if (!RECORD) for (const how of Object.keys(HOW)) expect(kept.failing[`${name} / ${how}`], `no recorded failures for "${name}"`).toBeDefined();
    expect(wrong.slice(0, 4).join("\n\n"), `${wrong.length} failing reads leave another answer`).toBe("");
    // The next request is whole again.
    same(name, await ask(body));
  }, 3 * MINUTES);
  it("every read fails", async () => {
    for (const name of FAILING) {
      same(name + " / every read fails", await ask(DRAWN[name]!, { gate: async () => { throw new Error("D1_ERROR: this read fails"); } }));
    }
  }, MINUTES);

  it("nothing is kept between two requests: a change of the stored data is in the next drawing", async () => {
    for (const [name, request, { now, back }] of changes()) {
      const before = await ask(request);
      now();
      try {
        const after = await ask(request);
        expect(difference(after, before), name + ": the change is seen").not.toBe("");
        same("changed: " + name, after);
      } finally { back(); }
      expect(difference(await ask(request), before), name + ": put back").toBe("");
    }
  }, MINUTES);
  it("an older database without the page tables, and one without the dyn settings", async () => {
    const exec = (text: string) => (store.sdb["exec"] as (s: string) => void)(text);
    for (const table of ["leadgen_dyn_quote_settings", "leadgen_funnel_page_slots", "leadgen_quote_default_template"]) {
      exec(`PRAGMA legacy_alter_table = ON; ALTER TABLE ${table} RENAME TO put_away`);
      try {
        for (const name of ["version A", "no version named", "only the quote's default template", "Checkout, canvas"]) same(`without ${table}: ${name}`, await ask(DRAWN[name]!));
      } finally { exec(`ALTER TABLE put_away RENAME TO ${table}`); }
    }
    same("version A", await ask(DRAWN["version A"]!));
  }, MINUTES);
  it("nothing in an answer changes from call to call by itself", async () => {
    for (const name of ["version B with the other site", "Checkout, canvas", "Play, version B, Checkout"]) {
      const first = await ask(DRAWN[name]!);
      vi.setSystemTime(new Date("2026-12-14T12:00:07Z"));
      const second = await ask(DRAWN[name]!);
      vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
      expect(difference(second, first), name + ", seven seconds later").toBe("");
    }
  }, MINUTES);
  /** ALWAYS: every read of a table fails, however often it is asked: exactly the recorded answer; the healthy one for a table the recorded
   *  code did not read. Reads that share a table fail together, so statements may be rewritten or joined (see kinds). Last, so that
   *  recording it only adds to the file. */
  it.each(failing)("a read that fails always: %s", async (name, body) => {
    const wrong: string[] = [];
    for (const [how, way] of Object.entries(HOW)) {
      const base: Record<string, number> = RECORD ? {} : kept.always[`${name} / ${how}`]!;
      expect(base, `no recorded failures for "${name}"`).toBeDefined();
      for (const [kind, is] of await kinds(body)) {
        const failed = await failAlways(body, is, way);
        if (!failed) continue;
        if (RECORD) { base[kind] = left(failed); continue; }
        const off = difference(failed, unpacked(base[kind] === undefined ? kept.answers[name]! : kept.after[base[kind]!]!));
        if (off && !stillRefused(name, failed)) wrong.push(`every read of ${kind} fails (${how}), now ${failed.status}; ${off}`);
      }
      if (RECORD) kept.always[`${name} / ${how}`] = base;
    }
    expect(wrong.slice(0, 4).join("\n\n"), `${wrong.length} tables leave another answer`).toBe("");
    same(name, await ask(body));
  }, 3 * MINUTES);
});
