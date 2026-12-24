// The live-page layer: the live funnels are walked from their first screen to their end, at 390 and 1280, with the page's scripts
// running, on two versions of the code; what a visitor sees and what is sent must be the same (helpers/dyn-look-live-*.ts).
// Run it (in api/; it needs Chromium for Playwright and the whole git history for the reference):
//   LIVE_FUNNELS=<folder with the private copy> npx vitest run test/dyn-look-live-layer.test.ts
//   LIVE_REFERENCE=<commit>   what is live now (without it: release 1, adc461aa)      LIVE_CANDIDATE=<commit>   without it: this folder
// The folder: <table>.json with rows and kv/<key>.json, or the state of a local copy (*.sqlite). It is only read; no word, name, id
// or address of it is printed. Without the folder these cases are NOT RUN and say so; they never count as passed.
// Allowed differences stand by name, with a reason, in test/fixtures/dyn-look-live-allowed.json.
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { codeOf } from "./helpers/dyn-look-live-code";
import { causes, compare, without, type Allowed } from "./helpers/dyn-look-live-compare";
import { entries, readFunnels } from "./helpers/dyn-look-live-data";
import { closeBrowser, startSide } from "./helpers/dyn-look-live-walk";

const FOLDER = process.env.LIVE_FUNNELS ?? "", REFERENCE = process.env.LIVE_REFERENCE ?? "adc461aa", CANDIDATE = process.env.LIVE_CANDIDATE ?? null;
afterAll(closeBrowser);
const NOT_RUN = FOLDER ? "" : "NOT RUN: LIVE_FUNNELS names no folder with the live funnels";
describe(`live funnels, ${REFERENCE} against ${CANDIDATE ?? "this folder"}`, () => {
  it.skipIf(!FOLDER)(NOT_RUN || "a visitor sees and sends the same on every screen", async () => {
    const allowed = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-live-allowed.json", import.meta.url), "utf8")) as Allowed[];
    for (const a of allowed) expect(a.reason?.length ?? 0, `a reason for ${a.name}`).toBeGreaterThan(20);
    const funnels = readFunnels(FOLDER), sides = [startSide(await codeOf(REFERENCE), funnels), startSide(await codeOf(CANDIDATE), funnels)] as const, used = new Set<string>(), red: string[] = [];
    try {
      const all = entries(sides[0].db);
      expect(all.length, "funnels that are on").toBeGreaterThan(0);
      for (const [i, entry] of all.entries()) await Promise.all([390, 1280].map(async width => {
        const [was, now] = await Promise.all(sides.map(side => side.walk(entry, width))) as [Awaited<ReturnType<typeof sides[0]["walk"]>>, Awaited<ReturnType<typeof sides[0]["walk"]>>];
        const { left, used: names } = without(compare(was, now), allowed);
        names.forEach(n => used.add(n));
        console.log(`live funnel ${i + 1} at ${width}: ${was.screens} screens, ${was.steps.length} looks, ${was.steps.reduce((n, s) => n + s.drawn.length, 0)} elements, ${was.sent.length} things sent; the visit ends: ${was.end}; ${left.length} differences`);
        if (left.length) red.push(`FUNNEL ${i + 1} AT ${width}\n${causes(left)}`);
      }));
    } finally { await Promise.all(sides.map(s => s.stop())); }
    expect(allowed.filter(a => !used.has(a.name)).map(a => a.name), "allowed differences that no longer happen: take them out").toEqual([]);
    if (red.length) throw new Error(red.join("\n\n"));
  }, 900_000);
});
