// B1, the lost reset (S0, 24 Dec, REQUESTS "LOST RESET"): a page-frame setting put back to the theme said "Saved." while
// the funnel kept its stored look. The inspector sends null for a cleared setting (engine.ts saveOwner); here every
// setting of the kind goes through the real admin route: a value, then null, and nothing of it may be left.
import { afterEach, beforeEach, expect, it } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import admin from "../src/admin/router";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { clearedByNull } from "../src/public/leadgen/look/write-through";
import { ADMIN, FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const url = `${ADMIN}/api/admin/leadgen/funnels/${FUNNEL}/frame`;
const ROWS = MAP_ROWS.filter(row => clearedByNull(row));
const at = (record: Obj, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], record);
const withValue = (path: string, value: unknown): Obj => {
  const frame: Obj = { version: 1, template: "centered", progress: { style: "bar" } }, keys = path.split("."), leaf = keys.pop()!;
  keys.reduce((o, k) => (o[k] ??= {}), frame)[leaf] = value;
  return frame;
};
const valueOf = (row: (typeof ROWS)[number]) => "true" in row.options ? /secure_badge/.test(clearedByNull(row)!) : row.binding.valueMap?.map(e => e.stored).find(v => Object.keys(row.options[String(v)] ?? { v }).length)
  ?? (/_px$/.test(clearedByNull(row)!) ? 72 : /font/.test(clearedByNull(row)!) ? "Inter" : "success");

let db: SqliteDb, world: ReturnType<typeof env>;
beforeEach(() => {
  db = seed(); world = env(db);
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(withValue("progress.style", "bar")), JSON.stringify({ engine: "dyn" }), FUNNEL);
});
afterEach(() => { db.close(); });
const stored = () => {
  const row = db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj;
  return { frame: JSON.parse(row.frame_config_json) as Obj, looks: JSON.parse(row.theme_json ?? "null")?.looks as Obj | undefined };
};
async function save(frame: Obj): Promise<Obj> {
  const reply = await admin.request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: frame }) }, world);
  expect(reply.status, await reply.clone().text()).toBe(200);
  return (await (await admin.request(url, {}, world)).json() as Obj).frame_config;
}

it("covers every page-frame setting with a \"Theme: ...\" choice that is stored as a look", () => {
  const bindings: Obj = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
  const looks = MAP_ROWS.filter(r => r.kind === "look").map(r => r.control);
  const themed = Object.keys(bindings).filter(id => bindings[id].owner === "frame" && /^Theme:/.test(bindings[id].absentOption ?? "") && looks.includes(id));
  expect(themed).toHaveLength(5);
  expect(ROWS.map(r => r.control)).toEqual(expect.arrayContaining(themed));
});

it.each(ROWS.map(row => [row.control, row] as const))("%s: cleared, saved and read again, nothing is left", async (_, row) => {
  const path = clearedByNull(row)!, value = valueOf(row), before = stored();
  expect(at(await save(withValue(path, value)), path)).toEqual(value);
  expect(stored().looks?.[row.role], "the value is stored as a look").toBeDefined();
  expect(at(await save(withValue(path, null)), path)).toBeUndefined();
  expect(stored()).toEqual(before);
});

it("a save that only lacks the field is no reset: the planner sends such a frame after the theme", async () => {
  await save(withValue("header.background_role", "success"));
  const looks = stored().looks;
  await save(withValue("progress.style", "bar"));
  expect(stored().looks).toEqual(looks);
});
