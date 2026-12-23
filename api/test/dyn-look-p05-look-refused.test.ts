// P05 W20: "Use this look for the whole funnel" on an Icon list and on a Car question, the server's answer without a browser.
// The route checks a look on a sample part of the kind (sampleNode in dynamic/r6-m02/routes.ts). The sample of these two was
// completed so that their own looks are taken; P07's condition for it: a look the kind does not offer is still refused.
// Each foreign value is a real look of another kind, and nothing but this refusal stops it: with "not_a_look_setting" switched
// off, both cases are red. The presses themselves are in dyn-look-p05-theme-first.test.ts.
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { call, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const QUOTES = new URL("./fixtures/prod-config-fixture/leadgen_quotes.json", import.meta.url);
const ROUTE = "/api/admin/leadgen/dyn/r6-m02/part-looks?quote=16";

describe.skipIf(!hasSqlite || !existsSync(QUOTES))("a look for the whole funnel that the kind does not offer", () => {
  let db: SqliteDb;
  beforeEach(() => {
    ensureDynamicRegistered();
    db = createDb();
    db.prepare("PRAGMA foreign_keys = OFF").run();
    const columns = new Set((db.prepare("PRAGMA table_info(leadgen_quotes)").all() as { name: string }[]).map(c => c.name));
    const row = (JSON.parse(readFileSync(QUOTES, "utf8")) as Record<string, unknown>[]).find(q => q.id === 16)!, keys = Object.keys(row).filter(k => columns.has(k));
    db.prepare(`INSERT INTO leadgen_quotes (${keys.join()}) VALUES (${keys.map(() => "?").join()})`).run(...keys.map(k => row[k] as never));
  });
  const stored = () => JSON.stringify(db.prepare("SELECT * FROM leadgen_dyn_quote_settings ORDER BY quote_id, area").all());
  const put = (body: unknown) => call(db, "PUT", ROUTE, body);

  it.each([
    { kind: "Icon list", entry: "part-iconlist", own: ["props.dyn.icon_list_style.look", "tick_list"], foreign: ["design_overrides.size.width", { custom_px: 480 }], from: "part-email" },
    { kind: "Car", entry: "part-car", own: ["props.dyn.choice_look.car_look", "buttons"], foreign: ["props.colour", "accent"], from: "part-rating" },
  ] as const)("$kind: the look of another kind is refused with 400 and nothing is stored", async ({ entry, own, foreign, from }) => {
    const [path, value] = foreign, look = { [own[0]]: own[1] };
    expect((await put({ entry: from, look: { [path]: value } })).status, "the other kind takes the value").toBe(200);
    expect((await put({ entry, look })).status, "the kind's own look is taken").toBe(200);
    const was = stored(), before = { [from]: { [path]: value }, [entry]: look };
    for (const [what, body] of [
      ["alone", { entry, look: { [path]: value } }],
      ["beside its own look", { entry, look: { ...look, [path]: value } }],
      ["in the press that sends the whole store", { before, after: { ...before, [entry]: { ...look, [path]: value } } }],
    ] as const) {
      const reply = await put(body);
      expect.soft(reply.status, what).toBe(400);
      expect.soft((reply.json.issues as { path: string; code: string }[] | undefined)?.map(i => `${i.path} ${i.code}`), `${what}: the reason`).toEqual([`${entry}.${path} not_a_look_setting`]);
      expect.soft(stored(), `${what}: nothing is stored`).toBe(was);
    }
  });
});
