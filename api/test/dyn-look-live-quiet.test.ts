// The proof of the live-page layer, part 1: one version of the code against itself shows no difference, twice in a row, on a made-up
// funnel of the older engine and one of the newer. Run: cd api && npx vitest run test/dyn-look-live-quiet.test.ts   (needs Chromium)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOf, type Code } from "./helpers/dyn-look-live-code";
import { causes, compare } from "./helpers/dyn-look-live-compare";
import { entries, load, readFunnels, writeFunnels, type Funnels } from "./helpers/dyn-look-live-data";
import { newer, older } from "./helpers/dyn-look-live-madeup";
import { closeBrowser, startSide, whole, type Trace } from "./helpers/dyn-look-live-walk";

const ROUNDS = Number(process.env.LIVE_ROUNDS ?? 2);
let code: Code;
beforeAll(async () => { code = await codeOf(null); }, 120_000);
afterAll(async () => { await closeBrowser(); code?.free(); });
const tell = (t: Trace) => `${t.screens} screens, ${t.steps.length} looks (${t.steps.map(s => s.name.replace("screen ", "")).join(" | ")}), ${t.steps.reduce((n, s) => n + s.drawn.length, 0)} elements, ${t.steps.reduce((n, s) => n + s.moves.length, 0)} movements, sent ${t.sent.map(s => s.name).join(" | ")}; errors: ${t.sent.filter(s => s.from === "script").map(s => s.body.message).join(" | ") || "none"}; ends: ${t.end}`;

describe.each([["older engine", older], ["newer engine", newer]] as [string, () => Promise<Funnels>][])("%s", (_, make) => {
  it("the same code against itself at 390 and 1280, twice: no difference", async () => {
    // Through a folder, as the private copy comes; two sides and both widths at once, as the real run does.
    const made = await make(), dir = mkdtempSync(join(tmpdir(), "live-funnel-")), db = load(made);
    writeFunnels(dir, db, made.kv);
    db.close();
    try {
      const sides = [0, 1].map(() => startSide({ ...code, free() {} }, readFunnels(dir))), entry = entries(sides[0]!.db)[0]!, first = new Map<number, Trace>();
      try {
        for (let round = 1; round <= ROUNDS; round++) await Promise.all([390, 1280].map(async width => {
          const t = Date.now(), [was, now] = await Promise.all(sides.map(side => side.walk(entry, width))) as [Trace, Trace], none = compare(was, now);
          console.log(`QUIET round ${round} at ${width}: ${none.length} differences; ${Date.now() - t} ms for two walks${round === 1 ? `; ${tell(was)}` : ""}`);
          expect(causes(none)).toBe("");
          expect(whole(was), was.end).toBe(true);
          if (round === 1) first.set(width, was); else expect(causes(compare(first.get(width)!, was))).toBe("");
        }));
      } finally { await Promise.all(sides.map(s => s.stop())); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 600_000);
});
