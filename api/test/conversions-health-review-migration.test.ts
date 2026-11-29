import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// 0080 adds one row per workspace for the health panel's "Mark reviewed".
// It must apply after every other migration and refuse badly shaped rows.

type Statement = { run(...values: unknown[]): unknown; get(...values: unknown[]): unknown; all(...values: unknown[]): unknown[] };
type Sqlite = { exec(sql: string): void; prepare(sql: string): Statement; close(): void };
type DatabaseCtor = new (path: string) => Sqlite;

function databaseCtor(): DatabaseCtor | undefined {
  try {
    return (createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: DatabaseCtor }).DatabaseSync;
  } catch {
    return undefined;
  }
}

const DatabaseSync = databaseCtor();
const describeSqlite = DatabaseSync === undefined ? describe.skip : describe;
const MIGRATIONS = new URL("../migrations/", import.meta.url);
const PRINCIPAL = "0198f0aa-0000-7000-8000-000000000001";
const WORKSPACE = "0198f0aa-0000-7000-8000-000000000002";
const OTHER = "0198f0aa-0000-7000-8000-000000000003";

function openAll(): Sqlite {
  const db = new DatabaseSync!(":memory:");
  for (const file of readdirSync(MIGRATIONS).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,'owner@example.com','cf-owner','Owner','active',1,0,0)`).run(PRINCIPAL);
  db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,'Workspace','active','USD','UTC',?,0,0)`).run(WORKSPACE, PRINCIPAL);
  return db;
}

function insert(db: Sqlite, values: Partial<Record<"workspace" | "through" | "by" | "at", string>> & { version?: number } = {}) {
  db.prepare(`INSERT INTO conversion_health_reviews(workspace_id,reviewed_through,reviewed_by,reviewed_at,row_version)
    VALUES(?,?,?,?,?)`).run(
    values.workspace ?? WORKSPACE, values.through ?? "2026-11-29T10:00:00.000Z", values.by ?? PRINCIPAL,
    values.at ?? "2026-11-29T10:00:01.000Z", values.version ?? 1,
  );
}

describeSqlite("0080 conversion health reviews migration", () => {
  it("applies after every migration as a strict table with one row per workspace", () => {
    const db = openAll();
    const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='conversion_health_reviews'").get() as { sql: string }).sql;
    expect(sql).toMatch(/\) STRICT$/);
    insert(db);
    expect(() => insert(db)).toThrow(/UNIQUE|PRIMARY KEY/i);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
    db.close();
  });

  it("refuses times that are not canonical UTC text, a zero row version and unknown references", () => {
    const db = openAll();
    for (const through of ["2026-11-29T10:00:00Z", "2026-11-29 10:00:00.000Z", "2026-11-29T10:00:00.000+00:00", "-02026-11-29T10:00:00.000Z", "x"]) {
      expect(() => insert(db, { through }), through).toThrow(/CHECK/i);
      expect(() => insert(db, { at: through }), through).toThrow(/CHECK/i);
    }
    expect(() => insert(db, { version: 0 })).toThrow(/CHECK/i);
    expect(() => insert(db, { workspace: OTHER })).toThrow(/FOREIGN KEY/i);
    expect(() => insert(db, { by: OTHER })).toThrow(/FOREIGN KEY/i);
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM conversion_health_reviews").get() as { n: number }).n)).toBe(0);
    db.close();
  });
});
