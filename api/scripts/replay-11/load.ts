// Ticket #11 replay harness R1: build a local D1 from all migrations, load the manager's live row files,
// and point every offer at the fake partner. Local DB only. Row files are read from outside the repo.
//
// npx tsx scripts/replay-11/load.ts --code <api folder> --db <persist dir> [--base-code <api folder of the base>] [--partner http://127.0.0.1:8792] [--rows <dir>]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DB_NAME = "kodigital-homepages-cms-db";
const DEFAULT_ROWS = "/Users/tal/work/kodigital/cms-fixes/replay-11/rows";

export function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? process.argv[i + 1] : fallback;
  if (v === undefined) throw new Error(`missing --${name}`);
  return v;
}

// Row file number -> table (the table name is read from the matching NN.sql, never guessed).
function tableOf(sql: string): string {
  const m = /\bFROM\s+([a-z_]+)/i.exec(sql);
  if (!m) throw new Error(`no table in: ${sql}`);
  return m[1] as string;
}

function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function migrate(code: string, db: string): void {
  execFileSync("npx", ["wrangler", "d1", "migrations", "apply", DB_NAME, "--local", "--persist-to", db], { cwd: code, encoding: "utf8", maxBuffer: 1 << 28 });
}

// The local D1 is a plain SQLite file inside the persist dir. We talk to it with the sqlite3 tool
// (wrangler's own execute cannot switch foreign keys off). Never write while a worker uses the folder.
export function dbFile(db: string): string {
  const dir = path.join(db, "v3/d1/miniflare-D1DatabaseObject");
  const f = fs.readdirSync(dir).find((x) => x.endsWith(".sqlite") && x !== "metadata.sqlite");
  if (!f) throw new Error(`no database file in ${dir}`);
  return path.join(dir, f);
}

export function execSql(db: string, sql: string): void {
  execFileSync("sqlite3", [dbFile(db)], { input: sql, encoding: "utf8", maxBuffer: 1 << 28 });
}

// Read rows (works while a worker is running: SQLite WAL allows readers).
export function queryJson(db: string, sql: string): Record<string, unknown>[] {
  const out = execFileSync("sqlite3", ["-json", "-readonly", dbFile(db), sql], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  return out === "" ? [] : JSON.parse(out);
}

// A made-up local auction for the "no Bucket match" path: a copy of auction 3 (A Business loans) whose last Bucket
// has conditions, so a visitor with a fair credit score matches none of the Buckets.
export const NO_BUCKET_AUCTION = "lga_01NBKT0000000000000000NMTC";
function noBucketAuctionSql(db: string): string {
  const cols = queryJson(db, "SELECT name FROM pragma_table_info('leadgen_auctions')").map((r) => String(r.name));
  const over: Record<string, string> = { id: "99", public_id: `'${NO_BUCKET_AUCTION}'`, auction_name: "'Replay no bucket match'" };
  const cond = (v: string) => `'{"groups":[{"field":"field_mrumft0a_kks3","op":"eq","value":"${v}"}]}'`;
  return [
    `INSERT INTO leadgen_auctions (${cols.join(",")}) SELECT ${cols.map((c) => over[c] ?? c).join(",")} FROM leadgen_auctions WHERE id = 3;`,
    "INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled) SELECT 99, offer_placement_id, offer_id, static_order, static_bid_override, enabled FROM leadgen_auction_offers WHERE auction_id = 3;",
    `INSERT INTO leadgen_auction_buckets (id, public_id, auction_id, name, conditions_json, conditions_hash, position, enabled, revision, created_at, updated_at) VALUES (990, 'lgab_01NBKT000000000000000000A1', 99, 'Excellent only', ${cond("excellent_720")}, 'replay-a', 1, 1, 1, 1796644353, 1796644353), (991, 'lgab_01NBKT000000000000000000A2', 99, 'Good only', ${cond("good_660_719")}, 'replay-b', 2, 1, 1, 1796644353, 1796644353);`,
    "INSERT INTO leadgen_auction_bucket_shares (id, public_id, bucket_id, name, share_pct, position, created_at) VALUES (990, 'lgas_01NBKT000000000000000000A1', 990, 'All', 100, 1, 1796644353), (991, 'lgas_01NBKT000000000000000000A2', 991, 'All', 100, 1, 1796644353);",
  ].join("\n");
}

// baseCode: the folder whose migrations the rows were taken under (the base worktree). When it differs from `code`
// the rows are loaded under the base schema first and `code`'s newer migrations (0097) are applied on top, exactly
// like the release will do on live data.
export function loadAll(code: string, db: string, partner: string, rowsDir: string, baseCode?: string): void {
  fs.mkdirSync(db, { recursive: true });
  migrate(baseCode ?? code, db);
  const files = fs.readdirSync(rowsDir).filter((f) => /^\d\d\.json$/.test(f)).sort();
  const lines: string[] = ["PRAGMA foreign_keys = OFF;"];
  const counts: Record<string, number> = {};
  for (const f of files) {
    const n = f.slice(0, 2);
    // 32 = logged partner replies: they feed the fake partner only, they are not loaded as rows
    // (loading them would mix old log rows into the records we compare).
    if (n === "32") continue;
    const table = tableOf(fs.readFileSync(path.join(rowsDir, `${n}.sql`), "utf8"));
    const rows: Record<string, unknown>[] = JSON.parse(fs.readFileSync(path.join(rowsDir, f), "utf8"))[0].results;
    counts[table] = (counts[table] ?? 0) + rows.length;
    for (const r of rows) {
      const cols = Object.keys(r);
      lines.push(`INSERT OR REPLACE INTO ${table} (${cols.join(",")}) VALUES (${cols.map((c) => lit(r[c])).join(",")});`);
    }
  }
  // Local only: every offer calls the fake partner; the live encrypted token cannot be read locally.
  lines.push(
    `UPDATE leadgen_offers SET endpoint_production = '${partner}/offer/' || public_id, endpoint_staging = '${partner}/offer/' || public_id, api_token_cipher = NULL, api_token_secret_ref = NULL;`,
  );
  execSql(db, lines.join("\n") + "\n");
  execSql(db, "PRAGMA foreign_keys = OFF;\n" + noBucketAuctionSql(db) + "\n");
  if (baseCode && baseCode !== code) migrate(code, db);
  console.log("loaded", JSON.stringify(counts));
}

if (process.argv[1]?.endsWith("load.ts")) {
  loadAll(path.resolve(arg("code")), path.resolve(arg("db")), arg("partner", "http://127.0.0.1:8792"), arg("rows", DEFAULT_ROWS), process.argv.includes("--base-code") ? path.resolve(arg("base-code")) : undefined);
}
