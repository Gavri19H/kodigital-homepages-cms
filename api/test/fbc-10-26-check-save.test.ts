import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import * as publicChanges from "../src/edge/leadgen-change";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sections = "/api/admin/leadgen/sections";
const accepted = { status: 200, json: { ok: true } };
const question = {
  type: "ImageCardAnswerGrid", question_id: "vehicle", internal_field: "vehicle",
  choices: [{ label: "Sedan", value: "sedan", analytics_id: "sedan", imageMediaId: "sedan.jpg", image_alt: "Sedan" }],
};
const draft = {
  section_name: "Vehicle type", headline_text: "Which vehicle?", activity: "quote_funnel", vertical: "finance",
  content_json: { components: [question] },
};

function addChoice(imageAlt?: string) {
  const choice = { label: "Wagon", value: "wagon", analytics_id: "wagon", imageMediaId: "wagon.jpg", image_alt: imageAlt };
  return { content_json: JSON.stringify({ components: [{ ...question, choices: [...question.choices, choice] }] }) };
}

async function createSection(db: SqliteDb) {
  const created = await call(db, "POST", sections, draft);
  expect(created.status, JSON.stringify(created.json.fields)).toBe(201);
  return sections + "/" + created.json.public_id;
}

function databaseState(db: SqliteDb) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name GLOB 'leadgen_*' ORDER BY name")
    .all() as { name: string }[];
  return {
    rows: Object.fromEntries(tables.map(({ name }) => [
      name, db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY rowid`).all(),
    ])),
    // Also catches writes that restore the original rows, plus writes to other tables.
    writes: db.prepare("SELECT total_changes() AS n").get(),
  };
}

async function checkSave(db: SqliteDb, path: string, body?: unknown) {
  const bindings = env(db);
  const cache = (["get", "list", "put", "delete"] as const).map(method => vi.spyOn(bindings.CACHE, method));
  const change = vi.spyOn(publicChanges, "leadgenPublicChange").mockClear();
  const before = databaseState(db);
  const response = await admin.request(path + "/check-save", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  expect(databaseState(db)).toEqual(before);
  for (const method of cache) expect(method).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  return { status: response.status, json: await response.json() };
}

describe.skipIf(!hasSqlite)("section check-save", () => {
  let db: SqliteDb;
  beforeEach(() => {
    db = createDb();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    db.close();
  });

  it("returns the real PATCH refusal on the new choice missing its image alt text (U-02)", async () => {
    const path = await createSection(db);
    const body = addChoice();
    const check = await checkSave(db, path, body);
    const save = await call(db, "PATCH", path, body);
    expect(save).toEqual({ status: 400, json: {
      error: "Validation failed", fields: { "content.components[0].choices[1].image_alt": expect.any(String) },
    } });
    expect(check).toEqual(save);
  });

  it("accepts the corrected choice repeatedly, then PATCH saves it", async () => {
    const path = await createSection(db);
    const body = addChoice("Station wagon");
    expect(await checkSave(db, path, body)).toEqual(accepted);
    expect(await checkSave(db, path, body)).toEqual(accepted);
    const save = await call(db, "PATCH", path, body);
    expect(save.status).toBe(200);
    expect(save.json.content_json).toEqual(JSON.parse(body.content_json));
  });

  it("returns every refused create field without inserting a section", async () => {
    const body = { ...draft, section_name: "", ...addChoice() };
    const before = databaseState(db);
    const check = await checkSave(db, sections, body);
    const save = await call(db, "POST", sections, body);
    expect(save).toEqual({ status: 400, json: { error: "Validation failed", fields: {
      section_name: expect.any(String), "content.components[0].choices[1].image_alt": expect.any(String),
    } } });
    expect(check).toEqual(save);
    expect(databaseState(db)).toEqual(before);
  });

  it("accepts an unsaved section repeatedly before the real create inserts it", async () => {
    expect(await checkSave(db, sections, draft)).toEqual(accepted);
    expect(await checkSave(db, sections, draft)).toEqual(accepted);
    const save = await call(db, "POST", sections, draft);
    expect(save.status).toBe(201);
    expect(save.json.content_json).toEqual(draft.content_json);
  });

  it.each([
    { body: { answer_maps: [null] }, field: "answer_maps[0]" },
    { body: { selected_offers: [987654] }, field: "selected_offers.987654" },
  ])("returns the real PATCH error for $field", async ({ body, field }) => {
    const path = await createSection(db);
    const check = await checkSave(db, path, body);
    const save = await call(db, "PATCH", path, body);
    expect(save).toEqual({ status: 400, json: { error: "Validation failed", fields: { [field]: expect.any(String) } } });
    expect(check).toEqual(save);
  });

  it("keeps the real lookup, invalid JSON and empty PATCH error responses and their order", async () => {
    const path = await createSection(db);
    for (const request of [
      { path: sections + "/987654", method: "PATCH", body: undefined, status: 404, error: "Not Found" },
      { path, method: "PATCH", body: undefined, status: 400, error: "Invalid JSON body" },
      { path, method: "PATCH", body: { unknown: true }, status: 400, error: "No updatable fields provided" },
      { path: sections, method: "POST", body: undefined, status: 400, error: "Invalid JSON body" },
    ]) {
      const check = await checkSave(db, request.path, request.body);
      const save = await call(db, request.method, request.path, request.body);
      expect(save).toEqual({ status: request.status, json: { error: request.error } });
      expect(check).toEqual(save);
    }
  });

  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
  it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")(
    "accepts the outline's content-only PATCH for every untouched W0 section", async () => {
      const sqlite = db as SqliteDb & Pick<DatabaseSync, "exec">;
      sqlite.exec("PRAGMA foreign_keys = ON; BEGIN");
      sqlite.exec(snapshotToSql(fileURLToPath(liveCopy)));
      sqlite.exec("COMMIT");
      const rows = db.prepare("SELECT public_id, content_json FROM leadgen_sections ORDER BY id").all() as
        { public_id: string; content_json: string }[];
      expect(rows.length).toBeGreaterThan(0);
      const before = databaseState(db);
      for (const { public_id, content_json } of rows) {
        const check = await call(db, "POST", sections + "/" + public_id + "/check-save", { content_json });
        expect(check, public_id).toEqual(accepted);
      }
      expect(databaseState(db)).toEqual(before);
      for (const { public_id, content_json } of rows) {
        const save = await call(db, "PATCH", sections + "/" + public_id, { content_json });
        expect(save.status, public_id + " " + JSON.stringify(save.json.fields)).toBe(200);
      }
    },
  );
});
