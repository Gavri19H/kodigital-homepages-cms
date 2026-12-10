import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { call, createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

// The checked-in section 91 fixture is the Walk 07 row from prod-snapshot-3.
// Use the production save handler and check SQLite changes, including derived rows.
const [walk] = JSON.parse(readFileSync(new URL("./fixtures/r5a2-walk-multi.json", import.meta.url), "utf8")) as Array<{
  id: number; public_id: string; section_name: string; activity: string; vertical: string; headline_text: string;
  subheadline_text: string | null; continue_mode: string; status: string; content_json: string;
}>;
const endpoint = "/api/admin/leadgen/sections/" + walk!.public_id;
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  const row = walk!;
  db.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, subheadline_text, continue_mode, status, content_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(row.id, row.public_id, row.section_name, row.activity,
      row.vertical, row.headline_text, row.subheadline_text, row.continue_mode, row.status, row.content_json);
});
afterEach(() => db.close());

const stored = () => db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(walk!.id);
const changes = () => db.prepare("SELECT total_changes() AS changes").get();
function sectionWithStyle(style: Record<string, unknown>) {
  const content = JSON.parse(walk!.content_json);
  const multi = content.components.find((node: { type: string }) => node.type === "MultiChoiceCardGroup");
  multi.props.dyn.multi_style = style;
  return content;
}

it("saves Buttons on Walk 07 without rewriting a sibling, and a repeated save issues zero database writes", async () => {
  const initialContent = JSON.parse(walk!.content_json);
  const expected = sectionWithStyle({ buttons: true });
  const response = await call(db, "PATCH", endpoint, { content_json: expected });
  expect(response.status, JSON.stringify(response.json.fields)).toBe(200);
  const updated = stored() as { content_json: string };
  expect(JSON.parse(updated.content_json)).toEqual(expected);
  const { components } = JSON.parse(updated.content_json);
  const multi = components.find((component: { type: string }) => component.type === "MultiChoiceCardGroup");
  delete multi.props.dyn.multi_style;
  expect({ components }).toEqual(initialContent);

  const before = changes();
  const reopen = await call(db, "GET", endpoint);
  expect(reopen.status).toBe(200);
  const replay = await call(db, "PATCH", endpoint, { content_json: updated.content_json });
  expect(replay.status).toBe(200);
  expect(changes()).toEqual(before);
  expect(stored()).toEqual(updated);
});

it("rejects a malformed Multi-select style without changing any database row", async () => {
  const before = changes();
  const row = stored();
  const response = await call(db, "PATCH", endpoint, { content_json: sectionWithStyle({ buttons: "yes" }) });
  expect(response.status).toBe(400);
  expect(stored()).toEqual(row);
  expect(changes()).toEqual(before);
});
