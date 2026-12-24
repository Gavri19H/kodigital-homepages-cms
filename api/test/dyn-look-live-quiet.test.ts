// The proof of the live-page layer, part 1: one version of the code against itself shows no difference, three times, on a made-up
// funnel of the older engine and one of the newer. Run: cd api && npx vitest run test/dyn-look-live-quiet.test.ts   (needs Chromium)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { codeOf, type Code } from "./helpers/dyn-look-live-code";
import { causes, compare } from "./helpers/dyn-look-live-compare";
import { entries, load, readFunnels, writeFunnels, type Funnels } from "./helpers/dyn-look-live-data";
import { newer, older } from "./helpers/dyn-look-live-madeup";
import { closeBrowser, startSide, type Trace } from "./helpers/dyn-look-live-walk";

let code: Code;
beforeAll(async () => { code = await codeOf(null); }, 120_000);
afterAll(async () => { await closeBrowser(); code?.free(); });
const tell = (t: Trace) => `${t.screens} screens, ${t.steps.length} looks (${t.steps.map(s => s.name.replace("screen ", "")).join(" | ")}), ${t.steps.reduce((n, s) => n + s.drawn.length, 0)} elements, ${t.steps.reduce((n, s) => n + s.moves.length, 0)} movements, sent ${t.sent.map(s => s.name).join(" | ")}; errors: ${t.sent.filter(s => s.from === "script").map(s => s.body.message).join(" | ") || "none"}; ends: ${t.end}`;

describe.each([["older engine", older], ["newer engine", newer]] as [string, () => Promise<Funnels>][])("%s", (_, make) => {
  it.each([390, 1280])("the same code three times at %i: no difference", async width => {
    // Through a folder, as the private copy comes.
    const made = await make(), dir = mkdtempSync(join(tmpdir(), "live-funnel-")), db = load(made);
    writeFunnels(dir, db, made.kv);
    db.close();
    try {
      const side = startSide({ ...code, free() {} }, readFunnels(dir)), entry = entries(side.db)[0]!, t = Date.now();
      try {
        const walks = [await side.walk(entry, width), await side.walk(entry, width), await side.walk(entry, width), await side.walk(entry, width)];
        console.log(`${width}: ${Math.round((Date.now() - t) / 4)} ms a walk; ${tell(walks[0]!)}`);
        for (const other of walks.slice(1)) expect(causes(compare(walks[0]!, other))).toBe("");
      } finally { await side.stop(); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 600_000);
});
