// The funnels to walk: rows of the configuration tables, out of a folder. Two forms are read: one file per table
// (<table>.json, an array of rows, and kv/<key>.json), or the state of a local copy (*.sqlite files anywhere below, as wrangler
// keeps them: the database and the key-value store with its blobs). The folder is only read. Nothing of it is ever printed.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { createDb, type SqliteDb } from "./x06-a2-sqlite";

type Row = Record<string, unknown>;
export interface Funnels { tables: Map<string, Row[]>; kv: Map<string, string> }
export interface Entry { url: string; variants: number }

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []);
}
export function readFunnels(dir: string): Funnels {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error("NOT RUN: the folder with the funnels is not there");
  const tables = new Map<string, Row[]>(), kv = new Map<string, string>();
  if (existsSync(join(dir, "leadgen_funnels.json"))) {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json") || file.startsWith("_")) continue;
      const rows: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if (Array.isArray(rows)) tables.set(basename(file, ".json"), rows as Row[]);
    }
    if (existsSync(join(dir, "kv"))) for (const file of readdirSync(join(dir, "kv"))) kv.set(basename(file, ".json"), readFileSync(join(dir, "kv", file), "utf8"));
    return { tables, kv };
  }
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string, o: object) => SqliteDb };
  const all = files(dir), blobs = new Map(all.filter(f => f.includes("/blobs/")).map(f => [basename(f), f]));
  for (const file of all.filter(f => f.endsWith(".sqlite"))) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(t => t.name);
      if (names.includes("leadgen_funnels")) for (const name of names) if (!/^(_|sqlite_|d1_)/.test(name)) tables.set(name, db.prepare(`SELECT * FROM ${quote(name)}`).all() as Row[]);
      if (names.includes("_mf_entries")) for (const { key, blob_id } of db.prepare("SELECT key, blob_id FROM _mf_entries").all() as { key: string; blob_id: string }[]) {
        // Only the saved themes and other settings: a cached page would hide what the code draws.
        const blob = blobs.get(blob_id);
        if (blob && !/^(lg-(shell|config|bundle|attempt)|html|page|cache)[:-]/.test(key)) kv.set(key, readFileSync(blob, "utf8"));
      }
    } finally { db.close(); }
  }
  if (!tables.get("leadgen_funnels")?.length) throw new Error("NOT RUN: the folder holds no funnels");
  return { tables, kv };
}
/** A database with every migration and these rows (columns it doesn't know are left out). */
export function load({ tables }: Funnels): SqliteDb {
  const db = createDb(), exec = (sql: string) => (db["exec"] as (s: string) => void)(sql);
  exec("PRAGMA foreign_keys = OFF");
  for (const [table, rows] of tables) {
    const columns = new Set((db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string }[]).map(c => c.name));
    if (!columns.size) continue;
    exec(`DELETE FROM ${quote(table)}`);
    for (const row of rows) {
      const keys = Object.keys(row).filter(k => columns.has(k));
      db.prepare(`INSERT INTO ${quote(table)} (${keys.map(quote).join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...keys.map(k => {
        const v = row[k] ?? null;
        return typeof v === "boolean" ? Number(v) : v !== null && typeof v === "object" && !(v instanceof Uint8Array) ? JSON.stringify(v) : v;
      }));
    }
  }
  return db;
}
/** Every address at which a funnel is on. */
export function entries(db: SqliteDb): Entry[] {
  return (db.prepare(`SELECT d.hostname, sq.slug, (SELECT COUNT(*) FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = sq.quote_id AND v.status = 'active') variants
    FROM leadgen_site_quotes sq JOIN domains d ON d.id = (SELECT id FROM domains WHERE site_id = sq.site_id AND status = 'active' ORDER BY id LIMIT 1)
    WHERE sq.enabled = 1 ORDER BY sq.id`).all() as { hostname: string; slug: string | null; variants: number }[]).map(r => ({ url: `https://${r.hostname}/lg${r.slug ? "/" + r.slug : ""}`, variants: r.variants }));
}
/** Writes a made-up funnel in the first form, for the proof that the folder is read. */
export function writeFunnels(dir: string, db: SqliteDb, kv: Map<string, string>): void {
  mkdirSync(join(dir, "kv"), { recursive: true });
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) {
    const rows = db.prepare(`SELECT * FROM ${quote(name)}`).all();
    if (rows.length) writeFileSync(join(dir, name + ".json"), JSON.stringify(rows));
  }
  for (const [key, value] of kv) writeFileSync(join(dir, "kv", key + ".json"), value);
}
