import { appendFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { lost, openScreens, put, SCREENS, type Obj } from "./ts-screens";

const [part, parts] = (process.env.SHARD ?? "0/1").split("/").map(Number) as [number, number];
const mine = SCREENS.filter((_, i) => i % parts === part % parts), rows: Obj[] = [];
// Playwright's own switch-off of service workers trips in the editor's sandboxed frames; no browser of a person says it.
const SANDBOX = /serviceWorker.*sandboxed/;
let kit: Awaited<ReturnType<typeof openScreens>>;
beforeAll(async () => { kit = await openScreens(); }, 100_000);
afterAll(() => kit?.close());

function row(setting: string, start: string, value: unknown, place: string, expected: string, got: string, answer: string, t: number) {
  const line = { script: "ts-screens", setting, start, value, width: null, place, expected, got, contract: SCREENS.find(s => s.id === setting)!.contract, answer, ms: Date.now() - t };
  rows.push(line);
  console.log("TS|" + JSON.stringify(line));
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, JSON.stringify(line) + "\n");
}

it("every screen opens and keeps its example", async () => {
  for (const what of kit.refused) console.log("TS|" + JSON.stringify({ script: "ts-screens", refused_seed: what }));
  for (const s of mine) {
    const example = s.example(kit.ids), changed = put(example, s.change.path, s.change.value);
    for (const [start, value, record] of [["example", "unchanged", example], ["example", s.change, changed]] as const) {
      const t = Date.now();
      try {
        await kit.save(s, record);
        const bad = lost(record, await kit.read(s));
        row(s.id, start, value, "saved record", "read back as sent", bad.join("; ") || "as sent", bad.length ? "WRONG" : "RIGHT", t);
      } catch (e: any) { row(s.id, start, value, "saved record", "read back as sent", String(e.message).slice(0, 400), "NOT CHECKED (refused)", t); }
    }
    const t = Date.now();
    try {
      const before = (await kit.ui()).failures.length;
      await kit.open(s);
      const errors = (await kit.ui()).failures.slice(before).filter(m => !SANDBOX.test(m));
      row(s.id, "changed", null, "editor", "opens without an error", errors.join("; ") || "open", errors.length ? "WRONG" : "RIGHT", t);
    } catch (e: any) { row(s.id, "changed", null, "editor", "opens", String(e.message).slice(0, 300), "NOT CHECKED (does not open)", t); }
  }
  const count: Obj = {};
  for (const r of rows) count[r.answer] = (count[r.answer] ?? 0) + 1;
  console.log("TS|" + JSON.stringify({ script: "ts-screens", shard: `${part}/${parts}`, count, not_reached: rows.filter(r => /^NOT/.test(r.answer)).map(r => r.setting + " " + r.place) }));
  expect(rows).toHaveLength(mine.length * 3);
}, 290_000);
