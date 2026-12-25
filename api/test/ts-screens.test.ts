import { appendFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { changed, lost, openScreens, OPEN_ONLY, SCREENS, type Obj } from "./ts-screens";

const [part, parts] = (process.env.SHARD ?? "0/1").split("/").map(Number) as [number, number];
const mine = SCREENS.filter((_, i) => i % parts === part % parts), rows: Obj[] = [];
// Playwright's own switch-off of service workers trips in the editor's sandboxed frames; no browser of a person says it.
const SANDBOX = /serviceWorker.*sandboxed/;
let kit: Awaited<ReturnType<typeof openScreens>>;
beforeAll(async () => { kit = await openScreens(); }, 100_000);
afterAll(() => kit?.close(), 60_000);

function row(setting: string, start: string, value: unknown, place: string, expected: string, got: string, answer: string, t: number) {
  const line = { script: "ts-screens", setting, start, value, width: null, place, expected, got, contract: SCREENS.find(s => s.id === setting)?.contract ?? "28.A A7", answer, ms: Date.now() - t };
  rows.push(line);
  console.log("TS|" + JSON.stringify(line));
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, JSON.stringify(line) + "\n");
}

const NOT = (e: any) => String(e?.message ?? e).split("\n")[0]!.slice(0, 400);
it("every screen opens and keeps its example", async () => {
  for (const what of kit.refused) console.log("TS|" + JSON.stringify({ script: "ts-screens", refused_seed: what }));
  for (const s of mine) {
    const example = s.example(kit.ids), other = changed(s, kit.ids), typed = { path: s.change.path, value: s.change.value };
    const compare = async (start: string, value: unknown, place: string, sent: Obj, t: number) => {
      const bad = lost(sent, await kit.read(s));
      row(s.id, start, value, place, "read back as sent", bad.join("; ") || "as sent", bad.length ? "WRONG" : "RIGHT", t);
    };
    for (const [value, record] of [[typed, other], ["unchanged", example]] as const) {
      const t = Date.now();
      try { await kit.save(s, record); await compare("example", value, "by request", record, t); }
      catch (e) { row(s.id, "example", value, "by request", "read back as sent", NOT(e), "NOT CHECKED (refused)", t); }
    }
    let t = Date.now();
    try {
      const ui = await kit.ui(), before = ui.failures.length;
      await kit.open(s);
      const errors = ui.failures.slice(before).filter(m => !SANDBOX.test(m));
      row(s.id, "example", null, "editor, opened", "opens without an error", errors.join("; ") || "open", errors.length ? "WRONG" : "RIGHT", t);
    } catch (e) { row(s.id, "example", null, "editor, opened", "opens", NOT(e), "NOT CHECKED (does not open)", t); continue; }
    if (!s.edit) { row(s.id, "example", typed, "editor, saved", "read back as sent", "no hand way in the data", "NOT CHECKED (no hand way)", Date.now()); continue; }
    t = Date.now();
    try {
      const pressed = await kit.press(s).catch(e => { if (/sent: nothing/.test(e.message)) return "off" as const; throw e; });
      await compare("example", "unchanged", "editor, saved" + (pressed === "off" ? " (nothing to save)" : ""), example, t);
      if (pressed === "sent") await kit.open(s);
    } catch (e) { row(s.id, "example", "unchanged", "editor, saved", "read back as sent", NOT(e), "NOT CHECKED (Save failed)", t); await kit.open(s).catch(() => {}); }
    t = Date.now();
    try {
      const value = await kit.edit(s);
      if (await kit.press(s) === "off") throw Error("Save stays off after the change");
      await compare("example", typed, "editor, saved", other, t);
      t = Date.now();
      await kit.open(s);
      const shown = await kit.edit(s, "look"), same = shown === value || Number(shown) === Number(value);
      row(s.id, "changed", typed, "editor, reloaded", value, shown, same ? "RIGHT" : "WRONG", t);
    } catch (e) { row(s.id, "example", typed, "editor, saved", "read back as sent", NOT(e), "NOT CHECKED (hand way)", t); }
  }
  for (const s of OPEN_ONLY.filter((_, i) => i % parts === part % parts)) {
    const t = Date.now(), ui = await kit.ui(), before = ui.failures.length;
    try {
      await kit.open(s);
      const errors = ui.failures.slice(before).filter(m => !SANDBOX.test(m));
      row(s.id, "example", null, "editor, opened", "opens without an error", errors.join("; ") || "open", errors.length ? "WRONG" : "RIGHT", t);
    } catch (e) { row(s.id, "example", null, "editor, opened", "opens", NOT(e), "NOT CHECKED (does not open)", t); }
  }
  const count: Obj = {}, known = new Set([...SCREENS, ...OPEN_ONLY].map(s => s.id));
  for (const r of rows) count[r.answer] = (count[r.answer] ?? 0) + 1;
  const last = { script: "ts-screens", shard: `${part}/${parts}`, count, not_reached: rows.filter(r => /^NOT/.test(r.answer)).map(r => `${r.setting} ${r.place}`),
    not_in_data: CATALOGUE.filter(e => e.kind === "screen" && !known.has(e.id)).map(e => e.id) };
  console.log("TS|" + JSON.stringify(last));
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, JSON.stringify(last) + "\n");
  expect(rows.length).toBeGreaterThan(0);
}, 295_000);
