// INT-F4: the guard seeds local D1 with `wrangler d1 execute --file`, which
// rejects any statement over 100,000 bytes (SQLITE_TOOBIG) and checks foreign
// keys at the end of every file. snapshotSeedChunks must split long rows so
// every cell round-trips byte-equal, end files only where no foreign key
// dangles, and leave snapshotToSql's output unchanged.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { SEED_STATEMENT_LIMIT, snapshotSeedChunks, snapshotToSql } from "../scripts/dyn-guard/seed-sql";

type Table = { name: string; sql: string; rows: Record<string, unknown>[] };

function snapshot(tables: Table[]): string {
  const dir = mkdtempSync(join(tmpdir(), "fbc-int-seed-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));
  put("_tables.json", [{ success: true, results: tables.map(({ name, sql }) => ({ name, sql })) }]);
  put("manifest.json", { tables: Object.fromEntries(tables.map(({ name, rows }) => [name, rows.length])), kv_keys: 0, published_pages: [] });
  for (const { name, rows } of tables) put(name + ".json", rows);
  mkdirSync(join(dir, "kv"));
  return dir;
}

function database(tables: Table[]): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  for (const { sql } of tables) db.exec(sql);
  return db;
}

function contents(db: DatabaseSync, tables: Table[]) {
  return tables.map(({ name }) => db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all());
}

// A 200 KB cell with '' escapes, 2-, 3- and 4-byte UTF-8 (surrogate pairs) at every offset class.
const longCell = Array.from({ length: 9000 }, (_, i) => `O'Brien é第😀${i};`).join("");
const docs: Table = {
  name: "docs",
  sql: "CREATE TABLE docs (key TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, extra TEXT)",
  rows: [{ key: "doc-1", title: "short", body: longCell, extra: "x".repeat(95_000) }, { key: "doc-2", title: "t", body: "small", extra: null }],
};
// ~1.12 MB of rows (plus ~0.33 MB of docs) that fit the limit, so the 1.5 MB file boundary falls inside the self-referencing chain below.
const filler: Table = {
  name: "filler",
  sql: "CREATE TABLE filler (id INTEGER PRIMARY KEY, blob TEXT NOT NULL)",
  rows: Array.from({ length: 14 }, (_, i) => ({ id: i + 1, blob: String(i % 10).repeat(80_000) })),
};
// Each node references the NEXT one: every prefix of the chain dangles until its last row.
const nodes: Table = {
  name: "nodes",
  sql: "CREATE TABLE nodes (id INTEGER PRIMARY KEY, next_id INTEGER REFERENCES nodes(id), pad TEXT NOT NULL)",
  rows: Array.from({ length: 200 }, (_, i) => ({ id: i + 1, next_id: i + 1 < 200 ? i + 2 : null, pad: "n".repeat(1_000) })),
};
// Sorted after "nodes": the first FK-clean boundary past 1.5 MB is right before these rows.
const zrows: Table = { name: "zrows", sql: "CREATE TABLE zrows (id INTEGER PRIMARY KEY)", rows: [{ id: 1 }, { id: 2 }] };
const tables = [docs, filler, nodes, zrows];

describe("snapshotSeedChunks", () => {
  it("keeps every statement under the D1 limit and round-trips long cells byte-equal", () => {
    const dir = snapshot(tables);
    const chunks = snapshotSeedChunks(dir);
    for (const chunk of chunks) for (const line of chunk.split("\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(SEED_STATEMENT_LIMIT);
    expect(chunks.join("")).toMatch(/^UPDATE "docs" SET "body" = "body" \|\| '/m);
    const db = database(tables);
    for (const chunk of chunks) db.exec(chunk);
    const row = db.prepare("SELECT body, extra FROM docs WHERE key = 'doc-1'").get()!;
    expect(Buffer.from(String(row.body)).equals(Buffer.from(longCell))).toBe(true);
    expect(row.extra).toBe("x".repeat(95_000));
    const ref = database(tables);
    ref.exec(snapshotToSql(dir));
    expect(contents(db, tables)).toEqual(contents(ref, tables));
  });

  it("ends every file where no foreign key dangles", () => {
    const chunks = snapshotSeedChunks(snapshot(tables));
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    const db = database(tables);
    db.exec("PRAGMA foreign_keys = ON");
    for (const [i, chunk] of chunks.entries()) {
      expect(chunk.startsWith("PRAGMA defer_foreign_keys = true;\nPRAGMA foreign_keys=OFF;\n"), `file ${i}`).toBe(true);
      db.exec(chunk);
      expect(db.prepare("SELECT * FROM pragma_foreign_key_check").all(), `file ${i}`).toEqual([]);
    }
    // The first file overran 1.5 MB inside the chain and closed only after the chain's last row.
    expect(chunks.length).toBe(2);
    expect(chunks[0]).toContain('INSERT INTO "nodes" ("id", "next_id", "pad") VALUES (200, NULL,');
    expect(chunks[0]!.indexOf('INSERT INTO "nodes"')).toBeLessThan(1_500_000);
    expect(chunks[1]).toMatch(/^PRAGMA defer_foreign_keys = true;\nPRAGMA foreign_keys=OFF;\nINSERT INTO "zrows"/);
  });

  it("leaves snapshotToSql unchanged and adds nothing but per-file PRAGMAs when no row is split", () => {
    const small: Table = { name: "t", sql: "CREATE TABLE t (id INTEGER PRIMARY KEY, s TEXT)", rows: [{ id: 1, s: "it's" }, { id: 2, s: null }] };
    const dir = snapshot([small]);
    const sql = snapshotToSql(dir);
    expect(sql).toBe([
      "PRAGMA defer_foreign_keys = true;",
      "PRAGMA foreign_keys=OFF;",
      'DELETE FROM "t";',
      `INSERT INTO "t" ("id", "s") VALUES (1, 'it''s');`,
      'INSERT INTO "t" ("id", "s") VALUES (2, NULL);',
    ].join("\n") + "\n");
    expect(snapshotSeedChunks(dir)).toEqual([sql]);
    expect(snapshotSeedChunks(dir, "UPDATE t SET s = 'z';\n")).toEqual([sql + "UPDATE t SET s = 'z';\n"]);
  });
});
