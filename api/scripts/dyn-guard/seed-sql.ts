import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

interface Manifest {
  tables?: Record<string, number>;
  kv_keys?: number;
}

interface TableSchema { name: string; sql: string }

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"), (_key, value, context?: { source?: string }) => {
    // Node 22 supplies the original numeric token. Keep SQLite's full INTEGER range.
    if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)
      && context?.source && /^-?\d+$/.test(context.source)) return BigInt(context.source);
    return value;
  });
}

function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function literal(value: unknown): string {
  if (value === null) return "NULL";
  if (typeof value === "bigint" || (typeof value === "number" && Number.isFinite(value))) return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "string") {
    // SQL source cannot contain NUL. Wrangler also strips BEGIN TRANSACTION inside literals.
    if (value.includes("\0") || value.includes("BEGIN TRANSACTION")) {
      return `CAST(X'${Buffer.from(value).toString("hex")}' AS TEXT)`;
    }
    return `'${value.replaceAll("'", "''")}'`;
  }
  // D1 serializes blobs as arrays. JSON.stringify(Buffer) uses a tagged byte array.
  const bytes = value && typeof value === "object" && "type" in value && value.type === "Buffer" && "data" in value
    ? value.data : value;
  if (Array.isArray(bytes) && bytes.every(b => Number.isInteger(b) && b >= 0 && b <= 255)) {
    return `X'${Buffer.from(bytes).toString("hex")}'`;
  }
  throw new Error("Invalid snapshot cell: expected a SQLite scalar or an array of bytes");
}

function tableOrder(dir: string, manifest: Manifest): string[] {
  // The production inventory is the Wrangler --json envelope for the whole database.
  // Only the manifest's config tables have data files; fixtures may use bare schema rows.
  const inventory = readJson(join(dir, "_tables.json")) as (TableSchema | { results: TableSchema[] })[];
  const schemas = new Map(inventory.flatMap(entry => "results" in entry ? entry.results : [entry])
    .map(table => [table.name, table.sql] as const));
  const files = new Set(readdirSync(dir));
  const names = (manifest.tables ? Object.keys(manifest.tables) : [...schemas.keys()].filter(n => files.has(`${n}.json`))).sort();
  const canonical = new Map(names.map(name => [name.toLowerCase(), name]));
  const db = new DatabaseSync(":memory:");
  try {
    for (const name of names) {
      const sql = schemas.get(name);
      if (!sql || !files.has(`${name}.json`)) throw new Error(`Missing snapshot schema or rows for ${name}`);
      db.prepare(sql).run();
    }
    const parents = db.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(?) ORDER BY parent');
    const seen = new Set<string>();
    const ordered: string[] = [];
    function visit(name: string): void {
      if (seen.has(name)) return;
      seen.add(name); // A back edge is restored under deferred foreign keys.
      for (const row of parents.all(name)) {
        const parent = canonical.get(String(row.parent).toLowerCase());
        if (parent !== undefined) visit(parent);
      }
      ordered.push(name);
    }
    names.forEach(visit);
    return ordered;
  } finally {
    db.close();
  }
}

export function snapshotToSql(dir: string): string {
  const manifest = readJson(join(dir, "manifest.json")) as Manifest;
  const tables = tableOrder(dir, manifest);
  const lines = ["PRAGMA defer_foreign_keys = true;", "PRAGMA foreign_keys=OFF;"];
  // Fresh local migrations insert defaults, including rows absent from the snapshot.
  for (const name of [...tables].reverse()) lines.push(`DELETE FROM ${identifier(name)};`);
  for (const name of tables) {
    const rows = readJson(join(dir, `${name}.json`));
    if (!Array.isArray(rows) || (manifest.tables && rows.length !== manifest.tables[name])) {
      throw new Error(`Snapshot row count mismatch for ${name}`);
    }
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row) || !Object.keys(row).length) {
        throw new Error(`Invalid snapshot row for ${name}`);
      }
      const columns = Object.keys(row);
      const values = columns.map(column => literal(row[column]));
      lines.push(`INSERT INTO ${identifier(name)} (${columns.map(identifier).join(", ")}) VALUES (${values.join(", ")});`);
    }
  }
  return lines.join("\n") + "\n";
}

export function kvPutCommands(dir: string): { key: string; path: string }[] {
  const manifest = readJson(join(dir, "manifest.json")) as Manifest;
  const kvDir = resolve(dir, "kv");
  const entries = readdirSync(kvDir, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(".json"))
    .map(entry => entry.name).sort().map(file => ({ key: file.slice(0, -5), path: join(kvDir, file) }));
  if (manifest.kv_keys !== undefined && entries.length !== manifest.kv_keys) throw new Error("Snapshot KV key count mismatch");
  return entries;
}
