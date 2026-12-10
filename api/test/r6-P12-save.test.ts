import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_sections.json", import.meta.url);
const old = { type: "Visual", question_id: "q_mxdxbxtn_48sk", props: { kind: "bars", fill: { mode: "time", seconds: 9,
  show: "percent", messages: ["Analyzing your profile...", "Building your walking zones...", "Personalizing your milestones...", "Finalizing your plan..."] },
  bars: { direction: "across", items: [{ value: { num: 100 }, label: "Building your plan" }], shares: false }, title: "Building your plan" } };
const walk = existsSync(snapshot) ? JSON.parse(JSON.parse(readFileSync(snapshot, "utf8")).find((r: { id: number }) => r.id === 88).content_json) :
  { components: [old] };
const id = "lgs_01M99EPEG3219STT43EY89CPZA";
const sectionPath = "/api/admin/leadgen/sections/" + id;
const saved = { ...walk, components: [...walk.components, { type: "LoadingSteps", question_id: "q_p12",
  props: { steps: ["Analyzing your profile...", "Finalizing your plan..."], title: "Preparing your plan", fill: { seconds: 2.5 } } }] };
let db: SqliteDb;
beforeAll(() => {
  ensureDynamicRegistered(); db = createDb();
  db.prepare("INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json,continue_mode,status) VALUES (88,?,?,?,?,?,?,?,?)")
    .run(id, "Walk 33 review_loading", "Walk challenge", "Walking", "Building your plan...", JSON.stringify(saved), "button", "active");
});
afterAll(() => { db?.close(); vi.unstubAllGlobals(); });
it("round-trips Walk 33 through the section PATCH with zero SQLite writes on open/save, then changes only the chosen leaf", async () => {
  const get = () => db.prepare("SELECT * FROM leadgen_sections WHERE id=88").get() as { content_json: string };
  const before = get();
  const document = miniDocument(renderInspectorV2({ live: false, sectionPublicId: id, quoteId: 16 }, { entries: ["part-loading-steps"] }));
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {}, Event,
    fetch: async () => Response.json({ groups: [] }) });
  const content = JSON.parse(before.content_json), index = content.components.length - 1, part = content.components[index];
  api.select(part);
  const untouched = api.collect(part);
  expect(untouched.changed).toBe(false);
  content.components[index] = untouched.record;
  expect(JSON.stringify(content)).toBe(before.content_json);
  const writes = db.prepare("SELECT total_changes() AS n");
  const count = writes.get();
  const noOp = await call(db, "PATCH", sectionPath, { content_json: content });
  expect(noOp.status, JSON.stringify(noOp.json.fields)).toBe(200);
  expect(writes.get()).toEqual(count); expect(get()).toEqual(before);
  const number = document.querySelector('[data-insp-control="part-loading-steps/animation/each-bar-takes"]')!.querySelector('input')!;
  number.value = "1.1"; number.fire("input"); content.components[index] = api.collect(part).record;
  const edit = await call(db, "PATCH", sectionPath, { content_json: content });
  expect(edit.status, JSON.stringify(edit.json.fields)).toBe(200);
  const expected = JSON.parse(before.content_json); expected.components[index].props.fill.seconds = 1.1;
  expect(JSON.parse(get().content_json)).toEqual(expected);
});
it("adds the chosen timer rule exactly once and rejects a timer belonging to another quote", async () => {
  const popup = "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ";
  db.prepare("INSERT INTO leadgen_quotes (id,public_id,quote_name,activity,verticals_json,status) VALUES (16,?,?,?,?,?)")
    .run("lgq_01M99DB8M0K7Y53H7NS2S9TE17", "Walk", "Walk challenge", '["Walking"]', "active");
  db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json,display_mode,status) VALUES (?,?,?,?,?,?,?,?)")
    .run(popup, "Offer exit", "Walk challenge", "Walking", "Wait", '{"components":[]}', "popup", "active");
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (16,'variables',?)")
    .run(JSON.stringify({ v: 1, calcs: [], timers: [{ id: "t1", label: "Offer timer", start: id, seconds: 600 }], samples: {} }));
  const url = "/api/admin/leadgen/dyn/r6-p12/timer-popups?quote=16";
  const original = { id: "existing", popup, trigger: { kind: "manual" }, where: [], once: true };
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (16,'popups',?)").run(JSON.stringify({ rules: [original] }));
  const first = await call(db, "POST", url, { popup, timer: "t1" });
  expect(first.status, JSON.stringify(first.json)).toBe(201);
  const get = () => db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='popups'").get() as { json: string };
  const stored = get();
  expect(JSON.parse(stored.json)).toEqual({ rules: [original, { id: first.json.rule, popup,
    trigger: { kind: "timer_end", timer: "timer:t1" }, where: [], once: true }] });
  expect((await call(db, "POST", url, { popup, timer: "t1" })).json.rule).toBe(first.json.rule);
  expect((await call(db, "POST", url, { popup, timer: "t2" })).status).toBe(404);
  expect(get()).toEqual(stored);
});
