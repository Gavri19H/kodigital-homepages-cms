import { readFileSync, readdirSync, writeFileSync } from "node:fs";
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

interface RowLiteral { table: string; columns: string[]; values: string[] }

function snapshotStatements(dir: string): { head: string[]; rows: RowLiteral[] } {
  const manifest = readJson(join(dir, "manifest.json")) as Manifest;
  const tables = tableOrder(dir, manifest);
  const head = ["PRAGMA defer_foreign_keys = true;", "PRAGMA foreign_keys=OFF;"];
  // Fresh local migrations insert defaults, including rows absent from the snapshot.
  for (const name of [...tables].reverse()) head.push(`DELETE FROM ${identifier(name)};`);
  const out: RowLiteral[] = [];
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
      out.push({ table: name, columns, values: columns.map(column => literal(row[column])) });
    }
  }
  return { head, rows: out };
}

function insertSql(row: RowLiteral, values = row.values): string {
  return `INSERT INTO ${identifier(row.table)} (${row.columns.map(identifier).join(", ")}) VALUES (${values.join(", ")});`;
}

export function snapshotToSql(dir: string): string {
  const { head, rows } = snapshotStatements(dir);
  return [...head, ...rows.map(row => insertSql(row))].join("\n") + "\n";
}

// ---- D1-sized seed files (wrangler d1 execute --file) ----
// D1 rejects any single statement over 100,000 bytes (SQLITE_TOOBIG). A row
// whose INSERT is over SEED_STATEMENT_LIMIT is inserted with its longest text
// cells as '' and then rebuilt by UPDATE ... SET c = c || '<piece>' WHERE <pk>.
// Files end only on a statement boundary where no foreign key dangles (each
// file is its own transaction), found by replaying every statement into an
// in-memory copy of the snapshot's production schema (_tables.json).
export const D1_STATEMENT_MAX_BYTES = 100_000;
export const SEED_STATEMENT_LIMIT = 90_000;
const SEED_PIECE_BYTES = 60_000;
const SEED_CHUNK_BYTES = 1_500_000; // soft: a file closes at the first FK-clean statement past it

const bytes = (s: string) => Buffer.byteLength(s);

// Split a SQL text literal into concatenable pieces of <= SEED_PIECE_BYTES,
// never inside a '' escape, a surrogate pair or a UTF-8 sequence.
function literalPieces(lit: string): string[] {
  const hex = /^CAST\(X'([0-9a-f]*)' AS TEXT\)$/.exec(lit);
  if (hex) {
    const buf = Buffer.from(hex[1]!, "hex");
    const pieces: string[] = [];
    let start = 0;
    while (start < buf.length) {
      let end = Math.min(buf.length, start + Math.floor(SEED_PIECE_BYTES / 2));
      while (end < buf.length && end > start && (buf[end]! & 0xc0) === 0x80) end--;
      pieces.push(`CAST(X'${buf.subarray(start, end).toString("hex")}' AS TEXT)`);
      start = end;
    }
    return pieces;
  }
  if (!(lit.length >= 2 && lit.startsWith("'") && lit.endsWith("'"))) {
    throw new Error("Seed statement too long and its longest cell is not a text literal");
  }
  const body = lit.slice(1, -1);
  const pieces: string[] = [];
  let start = 0, size = 0, i = 0;
  while (i < body.length) {
    const c = body.charCodeAt(i);
    let n = 1, b: number;
    if (c === 0x27) { n = 2; b = 2; } // '' escape: the pair is atomic
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < body.length) { n = 2; b = 4; }
    else b = c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
    if (size + b > SEED_PIECE_BYTES && i > start) { pieces.push(`'${body.slice(start, i)}'`); start = i; size = 0; }
    size += b; i += n;
  }
  if (i > start) pieces.push(`'${body.slice(start, i)}'`);
  return pieces;
}

function rowStatements(row: RowLiteral, keyColumns: string[]): string[] {
  const insert = insertSql(row);
  if (bytes(insert) <= SEED_STATEMENT_LIMIT) return [insert];
  const values = [...row.values];
  const split = new Set<number>();
  const order = row.values.map((v, i) => [bytes(v), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (bytes(insertSql(row, values)) <= SEED_STATEMENT_LIMIT) break;
    values[i] = "''";
    split.add(i);
  }
  if (bytes(insertSql(row, values)) > SEED_STATEMENT_LIMIT) throw new Error(`Seed row for ${row.table} cannot be split`);
  const keys = keyColumns.length ? keyColumns
    : row.columns.filter((_, i) => !split.has(i) && bytes(row.values[i]!) < 200);
  const where = keys.map(column => {
    const i = row.columns.indexOf(column);
    if (i < 0 || split.has(i)) throw new Error(`Seed row for ${row.table} has no usable key column ${column}`);
    return row.values[i] === "NULL" ? `${identifier(column)} IS NULL` : `${identifier(column)} = ${row.values[i]}`;
  }).join(" AND ");
  if (!where) throw new Error(`Seed row for ${row.table} has no key to rebuild split cells`);
  const out = [insertSql(row, values)];
  for (const i of [...split].sort((a, b) => a - b)) {
    const column = identifier(row.columns[i]!);
    for (const piece of literalPieces(row.values[i]!)) {
      out.push(`UPDATE ${identifier(row.table)} SET ${column} = ${column} || ${piece} WHERE ${where};`);
    }
  }
  return out;
}

function schemaDb(dir: string): DatabaseSync {
  const inventory = readJson(join(dir, "_tables.json")) as (TableSchema | { results: TableSchema[] })[];
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  for (const table of inventory.flatMap(entry => "results" in entry ? entry.results : [entry])) {
    try { db.exec(table.sql); } catch { /* views and virtual tables are not needed */ }
  }
  return db;
}

function tableContents(db: DatabaseSync, tables: string[]): string {
  return JSON.stringify(tables.map(name => {
    const query = db.prepare(`SELECT * FROM ${identifier(name)}`);
    query.setReadBigInts(true);
    return query.all().map(row => JSON.stringify(row, (_k, v) => typeof v === "bigint" ? `${v}n` : v)).sort();
  }));
}

// The snapshot as ordered SQL files for `wrangler d1 execute --file`, each
// statement <= SEED_STATEMENT_LIMIT bytes. `tail` (short statements) is
// appended to the last file. Throws unless replaying the files yields exactly
// the rows of snapshotToSql(dir).
export function snapshotSeedChunks(dir: string, tail = ""): string[] {
  const { head, rows } = snapshotStatements(dir);
  const sim = schemaDb(dir);
  const ref = schemaDb(dir);
  try {
    const pkQuery = sim.prepare("SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk");
    const pk = new Map<string, string[]>();
    const keyColumns = (table: string) => {
      if (!pk.has(table)) pk.set(table, pkQuery.all(table).map(r => String(r.name)));
      return pk.get(table)!;
    };
    const fkClean = () => sim.prepare("SELECT 1 FROM pragma_foreign_key_check LIMIT 1").all().length === 0;
    const statements = [...head, ...rows.flatMap(row => rowStatements(row, keyColumns(row.table)))];
    const chunks: string[] = [];
    let current: string[] = [], size = 0;
    for (const statement of statements) {
      if (bytes(statement) > SEED_STATEMENT_LIMIT) throw new Error("Seed statement over the D1 limit after splitting");
      if (size >= SEED_CHUNK_BYTES && current.length && fkClean()) {
        chunks.push(current.join("\n") + "\n");
        current = []; size = 0;
      }
      const result = sim.prepare(statement).run();
      if (statement.startsWith("UPDATE ") && result.changes !== 1) {
        throw new Error(`Seed split UPDATE matched ${result.changes} rows`);
      }
      current.push(statement);
      size += bytes(statement) + 1;
    }
    if (current.length) chunks.push(current.join("\n") + "\n");
    ref.exec(snapshotToSql(dir));
    const tables = [...new Set(rows.map(row => row.table))];
    if (tableContents(sim, tables) !== tableContents(ref, tables)) throw new Error("Split seed does not reproduce the snapshot rows");
    // PRAGMAs are per connection: repeat them at the head of every later file.
    const pragmas = head.filter(line => line.startsWith("PRAGMA ")).join("\n") + "\n";
    const files = chunks.map((chunk, i) => i ? pragmas + chunk : chunk);
    if (tail) files[files.length - 1] += tail;
    return files;
  } finally {
    sim.close();
    ref.close();
  }
}

// Write snapshotSeedChunks() as dir/seed.NNN.sql (mode 0600) and return the paths in execution order.
export function writeSnapshotSeedFiles(dir: string, snapshot: string, tail = ""): string[] {
  return snapshotSeedChunks(snapshot, tail).map((sql, i) => {
    const file = join(dir, `seed.${String(i + 1).padStart(3, "0")}.sql`);
    writeFileSync(file, sql, { mode: 0o600 });
    return file;
  });
}

export function kvPutCommands(dir: string): { key: string; path: string }[] {
  const manifest = readJson(join(dir, "manifest.json")) as Manifest;
  const kvDir = resolve(dir, "kv");
  const entries = readdirSync(kvDir, { withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(".json"))
    .map(entry => entry.name).sort().map(file => ({ key: file.slice(0, -5), path: join(kvDir, file) }));
  if (manifest.kv_keys !== undefined && entries.length !== manifest.kv_keys) throw new Error("Snapshot KV key count mismatch");
  return entries;
}
