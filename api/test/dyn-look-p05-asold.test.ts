// P05 W01, the proof run (PLAN-P05 §5.0): every mapped look row draws exactly what its old field draws, in the four places
// at 390 and 1280 (test/helpers/dyn-look-p05-asold.ts says how).
// Not in the full test run (vitest.config.ts; dyn-look-p05-proofs.test.ts guards that list). Both long proofs in full:
//   P05_PROOFS=1 P05_STATE=<M/state/P05> P05_CLASSIFICATION=<file> npx vitest run test/dyn-look-p05-refile.test.ts test/dyn-look-p05-asold.test.ts
// This one alone, on our Mac: M/tools/heavy.sh run env P05_PROOFS=1 P05_STATE=<M/state/P05> npx vitest run test/dyn-look-p05-asold.test.ts [-t "<entry>"]
// P05_STATE holds the captured Studio saves (oldside-*.json), the ratchet's baseline (asold-baseline.json, written from the
// first full run) and what a run leaves: asold-<run>.json (every row) and asold-reds-<run>.tsv (every row that differs).
// With check7-red.txt there ("<role> <key>" per line, the cells check 7 found red) it also leaves landed-<run>.json and
// failed-<run>.json, the two lists scripts/dyn-look/map-gen/generate.ts reads.
// P05_FIXTURE=<file in test/fixtures> draws on another test funnel (a trial: it never passes).
// P05_ROWS=<pattern> draws only those controls (a trial; it never passes). P05_RUN names the run. P05_FINAL=1 = P05's final gate: nothing may differ.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { rowHash } from "../scripts/dyn-look/map-gen/spec";
import { ON_EVENT, asoldFiles, isMapped, judge, landedFrom, openAsold, WIDTHS, type Baseline, type EditorResult, type OwnSaveResult, type RowResult } from "./helpers/dyn-look-p05-asold";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { knownPlaces, placeFaults } from "./helpers/p05-own/places";

const STATE = process.env.P05_STATE ?? "", FINAL = process.env.P05_FINAL === "1", TIMEOUT = 5_400_000;
const RUN = process.env.P05_RUN ?? `proof-${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`;
const CARRY = join(import.meta.dirname, "../scripts/dyn-look/map-gen/families/p05-carry.json");
const BASELINE = join(STATE, "asold-baseline.json");
const ONLY = process.env.P05_ROWS || process.env.P05_FIXTURE ? new RegExp(process.env.P05_ROWS ?? "") : null;
const rows = MAP_ROWS.filter(r => isMapped(r) && (!ONLY || ONLY.test(r.control))), started = Date.now(), all: RowResult[] = [], edited: EditorResult[] = [];

/** The commit, a checksum of what is not committed in the product and the harness (the map files are in each row's own hash), and the capture. */
function drawnOn(state: string): string {
  const git = (...a: string[]) => execFileSync("git", a, { cwd: join(import.meta.dirname, ".."), encoding: "utf8" }), sum = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 12);
  const open = git("diff", "HEAD", "--", ".", ":!src/public/leadgen/look/map"), captures = readdirSync(state).filter(f => /^oldside-.*\.json$/.test(f)).sort();
  return `${git("rev-parse", "HEAD").trim().slice(0, 12)}${open ? "+" + sum(open) : ""} capture ${sum(captures.map(f => readFileSync(join(state, f), "utf8")).join())}`;
}
/** Rows mapped before P05: the carry spec's rules match them. Without the spec every mapped row is one. */
const carriedRules: RegExp[] | null = existsSync(CARRY) ? (JSON.parse(readFileSync(CARRY, "utf8")).rules as { match: { control: string } }[]).map(r => new RegExp(`^(?:${r.match.control})$`)) : null;
const carried = (control: string) => !carriedRules || carriedRules.some(r => r.test(control));
const baseline: Baseline | null = STATE && existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : null;

/** The map files on disk that hold a mapped look row, read from the folder, so a file the map index forgot counts too. */
const MAP = join(import.meta.dirname, "../src/public/leadgen/look/map");
const mapFiles = readdirSync(MAP).filter(f => /^[a-z].*\.json$/.test(f) && (JSON.parse(readFileSync(join(MAP, f), "utf8")) as MapRow[]).some(isMapped)).map(f => f.slice(0, -5)).sort();
const RED_CELLS = join(STATE, "check7-red.txt");

/** P05_DRAWN = the asold-<run>.json of an earlier drawing run (S0, REQUESTS line 1989: the drawing half may run before the editor half).
 *  A row is taken from it only while its content is the same; the others are drawn here. Entries to draw again are cut from that file.
 *  Every row says on which code and which capture it was drawn. Another code needs P05_DRAWN_ON = that very text: the desk has then listed
 *  what changed in between and cut every entry it reaches. */
const ON = STATE ? drawnOn(STATE) : "";
const kept = new Map<string, RowResult>(process.env.P05_DRAWN
  ? (JSON.parse(readFileSync(process.env.P05_DRAWN, "utf8")) as (RowResult & { hash?: string; on?: string })[]).filter(k => [ON, process.env.P05_DRAWN_ON].includes(k.on ?? "none") && rows.some(r => r.control === k.control && rowHash(r) === k.hash)).map(k => [k.control, k]) : []);

/** Written after every file, so a run that is cut short keeps what it drew (P05_DRAWN). */
const keep = () => {
  const hashes = new Map(rows.map(r => [r.control, rowHash(r)]));
  if (STATE) writeFileSync(join(STATE, `asold-${RUN}.json`), JSON.stringify(all.map(r => ({ on: ON, ...r, hash: hashes.get(r.control) })), null, 1) + "\n");
};
let opened: ReturnType<typeof openAsold> | undefined;
const open = () => opened ??= openAsold(); // no Chromium = a failed run
afterAll(async () => {
  const proof = await opened?.catch(() => undefined);
  if (proof) {
    const verdict = judge(all, { carried, baseline, final: FINAL });
    console.log(`asold_json ${JSON.stringify({ run: RUN, rows: all.length, of: rows.length, writes: proof.counts().writes, places: PLACES.length, widths: WIDTHS.length,
      drawn_before: kept.size, unmoved_values: all.reduce((n, r) => n + (r.unmoved?.length ?? 0), 0), seen_once: all.reduce((n, r) => n + (r.once?.length ?? 0), 0), flagged: verdict.flagged.length, flagged_carried: verdict.carried.length, not_measured: all.filter(r => r.unmeasured.length).length, inert: all.filter(r => r.inert && !r.unmeasured.length).length,
      editor_leg: { rows: edited.length, passed: edited.filter(r => !r.faults.length).length, not_driven: edited.filter(r => r.faults.some(f => f.startsWith("not driven"))).length },
      baseline: baseline?.flagged.length ?? null, loads: proof.counts().loads, minutes: +((Date.now() - started) / 60_000).toFixed(1) })}`);
    if (STATE) {
      keep();
      writeFileSync(join(STATE, `asold-editor-${RUN}.json`), JSON.stringify(edited, null, 1) + "\n");
      const by = new Map(rows.map(r => [r.control, r as MapRow & { owner?: string }]));
      const seen = (r: RowResult) => r.changes.some(c => !c.property.includes(" on ")) ? "picture" : "same picture"; // a longhand alone moves no pixel
      const lines = all.flatMap(r => r.changes.map(c => [r.control, carried(r.control) ? "carried" : "new", by.get(r.control)?.owner ?? "", seen(r), c.where, c.property, c.old, c.look]));
      writeFileSync(join(STATE, `asold-reds-${RUN}.tsv`), [["control", "row", "owner", "seen", "where", "property", "old field", "look"], ...lines].map(l => l.map(x => String(x).replace(/\s+/g, " ")).join("\t")).join("\n") + "\n");
    }
    if (STATE && existsSync(RED_CELLS)) {
      const bad = new Map<string, string>(edited.filter(r => r.faults.length).map(r => [r.control, `editor: ${r.faults[0]}`]));
      for (const r of all) { const c = r.changes[0]; if (c) bad.set(r.control, `${c.property} ${c.old} is drawn as ${c.look} (${c.where})`); else if (r.unmeasured.length || r.inert) bad.set(r.control, "not measured");
        // Not red, and not landed by itself: one option that changes nothing is a default, more of them or an unsteady drawing is looked at.
        else if (r.once?.length || (r.unmoved?.length ?? 0) > 1) bad.set(r.control, `held: ${r.once?.[0] ?? `these options change nothing: ${r.unmoved!.join(", ")}`}`); }
      // P05_HALF=draw (S0, REQUESTS line 1989): the drawing half lands rows; the editor half is still owed at P05's final gate.
      const driven = new Set((process.env.P05_HALF === "draw" && !FINAL ? all : edited).map(r => r.control)), clean = all.filter(r => !bad.has(r.control) && driven.has(r.control)).map(r => ({ control: r.control, verdict: "proven" as const, changes: [] }));
      const landed = landedFrom(rows, { rows: clean, red: [], p05_listed: 0, p05_refiled: 0 }, RUN, readFileSync(RED_CELLS, "utf8").split("\n").filter(Boolean));
      const failed = Object.fromEntries(rows.filter(r => bad.has(r.control)).map(r => [r.control, { hash: rowHash(r), run: RUN, difference: bad.get(r.control), owner: r.owner }]));
      for (const [name, list] of Object.entries({ landed, failed })) writeFileSync(join(STATE, `${name}-${RUN}.json`), JSON.stringify(list, null, 1) + "\n");
    }
    await proof.close();
  }
}, TIMEOUT);

describe("a mapped look row draws as its old field", () => {
  for (const entry of asoldFiles(rows)) it(entry, async () => {
    const own = rows.filter(r => r.entry === entry), fresh = own.filter(r => !kept.has(r.control));
    const results = [...own.flatMap(r => kept.get(r.control) ?? []), ...fresh.length ? await (await open()).prove(fresh) : []];
    all.push(...results);
    keep();
    for (const r of results) for (const c of r.changes.slice(0, 6)) console.log(`draws-as-old ${r.control} [${c.where}] ${c.property}: old ${c.old.slice(0, 120)}, look ${c.look.slice(0, 120)}`);
    const { faults, carried: known } = judge(results, { carried, baseline, final: FINAL });
    if (known.length) console.log(`carried rows that differ (${baseline ? "named by " + baseline.run : "no baseline yet"}): ${known.join(", ")}`);
    expect(faults).toEqual([]);
    expect(ONLY, "a trial over some rows is not a pass").toBeNull();
  }, TIMEOUT);
});

describe("the editor stores the look and shows it again (W01c)", () => {
  for (const entry of asoldFiles(rows)) it(`editor: ${entry}`, async () => {
    const results = await (await open()).editorLeg(rows.filter(r => r.entry === entry));
    edited.push(...results);
    expect(results.flatMap(r => r.faults.map(f => `${r.control}: ${f}`))).toEqual([]);
    expect(ONLY, "a trial over some rows is not a pass").toBeNull();
  }, TIMEOUT);
});

/** P05_OWN=<pattern>: the controls that keep their own save (S0-0051), pressed, saved, loaded again and drawn. Nothing else runs then. */
const OWN = process.env.P05_OWN, NOTHING_SEEN = "none of its values changes the page";
describe.runIf(OWN)("an own save is stored, shown again and drawn", () => {
  const kept: OwnSaveResult[] = [];
  for (const row of OWN ? MAP_ROWS.filter(r => new RegExp(OWN).test(r.control)) : []) it(row.control, async () => {
    expect(isMapped(row), "a look row is proven above").toBe(false);
    const results = await (await open()).ownSave(row);
    // A value may change nothing only when it is what the part shows with nothing stored: one per form of the part. A setting none of whose
    // values changes the page is not proven at all. The record says both, so that a count of the faults misses neither.
    if (!ON_EVENT.test(row.control)) for (const form of new Set(results.map(r => r.form))) {
      const own = results.filter(r => r.form === form), still = own.filter(r => !r.effect.length && !r.faults.length);
      if (own.every(r => !r.effect.length)) still[0]?.faults.push(NOTHING_SEEN);
      else for (const r of still.slice(1)) r.faults.push("it changes nothing on the page");
    }
    kept.push(...results);
    if (STATE) writeFileSync(join(STATE, `asold-own-${RUN}.json`), JSON.stringify(kept, null, 1) + "\n");
    for (const r of results) console.log(`own-save ${r.control} | ${r.option} | changes the page: ${r.effect.join(", ") || "no"} | other places differ in ${r.apart.length}${r.cleared ? " | the default: nothing is stored" : ""}${r.faults.length ? ` | ${r.faults.join("; ")}` : ""}`);
    expect(results.length, "nothing was pressed").toBeGreaterThan(0);
    expect(results.flatMap(r => r.faults.map(f => `${r.option}: ${f}`))).toEqual([]);
    // The canvas, the Preview and Play draw what the page draws, but for the named list that may only shrink (helpers/p05-own/places.ts).
    const unseen = [...new Set(results.flatMap(r => r.unseen ?? []))];
    for (const u of unseen) console.log(`not drawn ${row.control} | ${u}`);
    expect(placeFaults(row.control, unseen, knownPlaces())).toEqual([]);
  }, TIMEOUT);
});

it("every map file with a mapped row was drawn and driven", () => {
  const covered = (list: readonly { control: string }[]) => mapFiles.filter(f => { const own = rows.filter(r => r.entry === f); return own.length > 0 && own.every(r => list.some(x => x.control === r.control)); });
  console.log(`map files with a mapped row: ${mapFiles.length}, drawn: ${covered(all).length}, driven: ${covered(edited).length}`);
  expect(covered(all)).toEqual(mapFiles);
  expect(covered(edited)).toEqual(mapFiles);
});
