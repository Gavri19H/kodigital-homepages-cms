// The live-page layer: the live funnels are walked from their first screen to their end, at 390 and 1280, with the page's scripts
// running, on two versions of the code; what a visitor sees and what is sent must be the same (helpers/dyn-look-live-*.ts).
// Run it (in api/; it needs Chromium for Playwright and the whole git history for the reference):
//   LIVE_FUNNELS=<folder with the private copy> npx vitest run test/dyn-look-live-layer.test.ts
//   LIVE_TEST_QUOTES=16,17   the quotes that are our own tests: walked too, and told as "test funnel"
//   LIVE_QUOTES=10,13        only these quotes (without it: every one that is on)
//   LIVE_PLANT=1             a fault put into the candidate (an event not sent): the run must be red, or it proves nothing
//   LIVE_REFERENCE=<commit>   what is live now (without it: release 1, adc461aa)      LIVE_CANDIDATE=<commit>   without it: this folder
// The folder: <table>.json with rows and kv/<key>.json, or the state of a local copy (*.sqlite). It is only read; no word, name, id
// or address of it is printed. Without the folder these cases are NOT RUN and say so; they never count as passed.
// Allowed differences stand by name, with a reason, in test/fixtures/dyn-look-live-allowed.json.
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { codeOf } from "./helpers/dyn-look-live-code";
import { causes, compare, safe, without, type Allowed } from "./helpers/dyn-look-live-compare";
import { entries, readFunnels } from "./helpers/dyn-look-live-data";
import { closeBrowser, refusedOutsideVisits, startSide, whole, type Trace } from "./helpers/dyn-look-live-walk";

const FOLDER = process.env.LIVE_FUNNELS ?? "", REFERENCE = process.env.LIVE_REFERENCE ?? "adc461aa", CANDIDATE = process.env.LIVE_CANDIDATE ?? null, TESTS = (process.env.LIVE_TEST_QUOTES ?? "").split(",").filter(Boolean).map(Number), ONLY = (process.env.LIVE_QUOTES ?? "").split(",").filter(Boolean).map(Number);
const PLANT = process.env.LIVE_PLANT ? [{ file: "public/leadgen/runtime/engine.ts", from: 'this.enqueue("section_continue", section, {\n      continued_to_next_section: true,\n    });', to: "" }] : [];
afterAll(closeBrowser);
const NOT_RUN = FOLDER ? "" : "NOT RUN: LIVE_FUNNELS names no folder with the live funnels";
describe(`live funnels, ${REFERENCE} against ${CANDIDATE ?? "this folder"}`, () => {
  it.skipIf(!FOLDER)(NOT_RUN || "a visitor sees and sends the same on every screen", async () => {
    const allowed = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-live-allowed.json", import.meta.url), "utf8")) as Allowed[];
    for (const a of allowed) expect(a.reason?.length ?? 0, `a reason for ${a.name}`).toBeGreaterThan(20);
    const funnels = readFunnels(FOLDER), sides = [startSide(await codeOf(REFERENCE), funnels), startSide(await codeOf(CANDIDATE, PLANT), funnels)] as const, used = new Set<string>(), red: string[] = [];
    try {
      const all = entries(sides[0].db).filter(e => !ONLY.length || ONLY.includes(e.quote));
      expect(ONLY.filter(q => !all.some(e => e.quote === q)), "quotes asked for that are not on").toEqual([]);
      expect(all.length, "funnels that are on").toBeGreaterThan(0);
      for (const [i, entry] of all.entries()) await Promise.all([390, 1280].map(async width => {
        const name = `${TESTS.includes(entry.quote) ? "TEST" : "LIVE"} FUNNEL ${i + 1}${entry.by === "rule" ? " (by a campaign rule)" : ""} AT ${width}`;
        const got = await Promise.all(sides.map(side => side.walk(entry, width))).catch((e: Error) => { red.push(`${name}\nNOT COMPARED: ${safe(`${e.name}: ${String(e.message).slice(0, 300)}`)}`); });
        if (!got) return;
        const [was, now] = got as [Trace, Trace];
        const { left, used: names } = without(compare(was, now), allowed);
        names.forEach(n => used.add(n));
        const outside = now.sent.filter(s => /outside address/.test(s.name)).length, refused = now.sent.filter(s => /refused/.test(s.name)).length;
        console.log(`${name}: ${was.screens} screens, ${was.steps.length} looks, ${was.steps.reduce((n, s) => n + s.drawn.length, 0)} elements, ${was.sent.length} things sent, ${outside} to outside addresses answered here, ${refused} refused; the visit ends: ${was.end}; ${left.length} differences`);
        if (left.length) red.push(`${name}\n${causes(left)}`);
        if (!whole(was) || !whole(now)) red.push(`${name}\nNOT WALKED TO ITS END: ${was.end} | ${now.end}`);
      }));
    } finally { await Promise.all(sides.map(s => s.stop())); }
    expect(refusedOutsideVisits(), "calls that belonged to no visit").toBe(0);
    expect(allowed.filter(a => !used.has(a.name)).map(a => a.name), "allowed differences that no longer happen: take them out").toEqual([]);
    if (red.length) throw new Error(red.join("\n\n"));
  }, 3_600_000);
});
