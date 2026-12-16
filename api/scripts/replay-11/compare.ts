// Ticket #11 replay harness R4: compare two driven sides (the output folders drive.ts / run.ts wrote).
//
// npx tsx scripts/replay-11/compare.ts --a <out/old> --b <out/new> [--rollback] [--diffs]
//
// Ids (ULIDs, att_/lga_/lgas_/lgab_, link aiid/brid/faid), unix times, ISO dates, UUIDs and durations are made
// comparable first; everything else must be identical. The one allowed difference: auction_type of auction 5's events.
// --rollback: records may differ only as K3 predicts (old placeInBucket writes share pick/turn rows and bucket_json);
//             those differences are listed (table, auction, columns) instead of failing.
// --diffs:    print the first differences of every failing cell.
// --only a,b: compare only these paths (and skip the pages).
import fs from "node:fs";
import path from "node:path";
import { arg } from "./load";

const AUCTION_5 = "lga_01M43ECME7JR710308J24ZX8XN";
const DURATION_KEYS = /^(latency_ms|timing_json|elapsed_ms|duration_ms|db_ms|total_ms|provider_ms|slowest_ms)$/;
const TIME_KEYS = /(^|_)(at|timestamp|time|ts)$/;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

// Normaliser: one instance per document so the "n-th new id" numbering is per document.
function makeNormalizer() {
  const seen = new Map<string, string>();
  const tok = (kind: string, raw: string) => {
    const k = `${kind}:${raw}`;
    if (!seen.has(k)) seen.set(k, `<${kind}#${seen.size + 1}>`);
    return seen.get(k)!;
  };
  const text = (s: string): string =>
    s
      .replace(/\b(att|lgl|lga|lgas|lgab)_[0-9A-Z]{26}\b/g, (m, p) => tok(p, m))
      .replace(/\b01[0-9A-HJKMNP-TV-Z]{24}\b/g, (m) => tok("ulid", m))
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (m) => tok("uuid", m))
      .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g, "<iso>");
  const walk = (v: Json, key = ""): Json => {
    if (typeof v === "string") {
      if (DURATION_KEYS.test(key)) return "<duration>";
      const t = v.trim();
      if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
        try { return walk(JSON.parse(t) as Json, key); } catch { /* plain text */ }
      }
      return text(v);
    }
    if (typeof v === "number") {
      if (DURATION_KEYS.test(key)) return "<duration>";
      if (TIME_KEYS.test(key) || (v >= 1.6e9 && v <= 2.2e9) || (v >= 1.6e12 && v <= 2.2e12)) return "<time>";
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === "object") {
      const out: Record<string, Json> = {};
      for (const k of Object.keys(v).sort()) out[text(k)] = walk(v[k] as Json, k);
      return out;
    }
    return v;
  };
  return walk;
}
const norm = (v: Json): Json => makeNormalizer()(v);
const read = (dir: string, f: string): Json | null => {
  const p = path.join(dir, f);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as Json) : null;
};

function firstDiffs(a: Json, b: Json, at = "$", out: string[] = [], max = 5, ignore?: (at: string, a: any, b: any, pa: any, pb: any) => boolean, pa?: any, pb?: any): string[] {
  if (out.length >= max) return out;
  if (ignore?.(at, a, b, pa, pb)) return out;
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b) || a === null || b === null) {
    if (a !== b) out.push(`${at}: ${JSON.stringify(a)?.slice(0, 120)}  vs  ${JSON.stringify(b)?.slice(0, 120)}`);
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${at}: length ${a.length} vs ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) firstDiffs(a[i] as Json, b[i] as Json, `${at}[${i}]`, out, max, ignore, a, b);
    return out;
  }
  if (typeof a === "object" && typeof b === "object") {
    const A = a as Record<string, Json>, B = b as Record<string, Json>;
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
      if (!(k in A) || !(k in B)) { if (!ignore?.(`${at}.${k}`, A[k], B[k], A, B)) out.push(`${at}.${k}: ${k in A ? "only in A" : "only in B"}`); }
      else firstDiffs(A[k] as Json, B[k] as Json, `${at}.${k}`, out, max, ignore, A, B);
    }
    return out;
  }
  if (typeof a === "string" && typeof b === "string" && a !== b) {
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    out.push(`${at}: first difference at char ${i}: ...${a.slice(Math.max(0, i - 40), i + 80)}...  vs  ...${b.slice(Math.max(0, i - 40), i + 80)}...`);
  } else if (a !== b) out.push(`${at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  return out;
}

type Cell = { ok: boolean | null; diffs: string[]; note?: string };
const NA: Cell = { ok: null, diffs: [] };
const eq = (a: Json, b: Json, ignore?: Parameters<typeof firstDiffs>[5]): Cell => {
  const d = firstDiffs(a, b, "$", [], 5, ignore);
  return { ok: d.length === 0, diffs: d };
};

// The trace split: auction answers (the cards) vs everything else the visitor/partner link sees (visit, attempt, click).
function split(trace: any[]) {
  const cards = trace.filter((s) => s.response !== undefined).map((s) => ({ step: s.step, status: s.status, response: s.response }));
  const rest = trace.filter((s) => s.response === undefined);
  return { cards, rest };
}

function partnerRequests(list: any[]): Json {
  // Calls of different offers run at the same time: order by offer, keep each offer's own call order.
  const rows = list.map((r, i) => ({ i, r })).sort((x, y) => (x.r.offer < y.r.offer ? -1 : x.r.offer > y.r.offer ? 1 : x.i - y.i)).map((x) => x.r);
  return norm(rows.map((r) => {
    const { host, "content-length": _cl, connection, date, ...headers } = r.headers ?? {};
    return { offer: r.offer, method: r.method, url: r.url, headers, body: r.body };
  }) as Json);
}

function records(rec: Record<string, any[]> | null, trace: any[]): { all: Json; tables: Record<string, Json[]> } {
  const tables: Record<string, Json[]> = {};
  const n = makeNormalizer();
  const { rest } = split(trace);
  const restN = n(rest as Json);
  // The tables and the bucket_json column a rollback is predicted to add (R6) get their own id numbering, normalised
  // last, so their extra ids can't renumber the ids of every other table.
  const own = makeNormalizer();
  const predicted = (t: string) => t === "leadgen_auction_share_picks" || t === "leadgen_auction_share_turns";
  const ordered = Object.entries(rec ?? {}).sort(([x], [y]) => Number(predicted(x)) - Number(predicted(y)));
  for (const [t, rawRows] of ordered) {
    const rows = rawRows.map((r) => ("bucket_json" in r ? { ...r, bucket_json: own(r.bucket_json as Json) } : r));
    const sorted = rows.map((r, i) => ({ i, r })).sort((x, y) => {
      const ox = String(x.r.offer_public_id ?? ""), oy = String(y.r.offer_public_id ?? "");
      return ox < oy ? -1 : ox > oy ? 1 : x.i - y.i;
    }).map((x) => x.r);
    // The log's own row number keeps counting across paths (and the stored replies' own ids differ with run order): not compared.
    tables[t] = (predicted(t) ? own : n)((t === "leadgen_provider_request_log" ? sorted.map(({ id: _id, ...r }) => r) : sorted) as Json) as Json[];
  }
  return { all: { trace: restN, tables }, tables };
}

function events(dir: string): Json | null {
  const e = read(dir, "events.json") as any[] | null;
  if (e === null) return null;
  // The events of different offers are sent at the same time: put them in a stable order first.
  const key = (x: any) => [x.event_type, x.offer_id, x.carrier_key, x.click_source, x.slot_index].join("|");
  // D4: auction 5's auction_type is the one allowed difference. Judge it on the raw id, before ids are normalised.
  const d4 = (x: any) => (x?.auction_config_id === AUCTION_5 ? { ...x, auction_type: "(auction 5: allowed to differ, D4)" } : x);
  return norm([...e].map(d4).map((x, i) => ({ x, i })).sort((p, q) => (key(p.x) < key(q.x) ? -1 : key(p.x) > key(q.x) ? 1 : p.i - q.i)).map((p) => p.x) as Json);
}

// Rollback: list what differs between two record sets (table / auction / columns).
function listRecordDiffs(id: string, a: Record<string, Json[]>, b: Record<string, Json[]>): { lines: string[]; allowed: boolean } {
  const lines: string[] = [];
  let allowed = true;
  for (const t of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const ra = a[t] ?? [], rb = b[t] ?? [];
    const cols = new Set<string>();
    for (let i = 0; i < Math.min(ra.length, rb.length); i++) {
      const x = ra[i] as Record<string, Json>, y = rb[i] as Record<string, Json>;
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) cols.add(k);
    }
    const auctions = new Set([...ra, ...rb].map((r: any) => r.auction_config_id ?? r.auction_id).filter(Boolean).map(String));
    if (ra.length !== rb.length || cols.size) {
      lines.push(`${id} | ${t} | rows ${ra.length} (A) vs ${rb.length} (B) | columns: ${[...cols].join(", ") || "-"} | auctions: ${[...auctions].join(", ") || "-"}`);
      const okTable = t === "leadgen_auction_share_picks" || t === "leadgen_auction_share_turns" || (t === "leadgen_auction_result_log" && ra.length === rb.length && [...cols].every((c) => c === "bucket_json"));
      if (!okTable) allowed = false;
    }
  }
  return { lines, allowed };
}

const flag = (n: string) => process.argv.includes(`--${n}`);
const A = path.resolve(arg("a")), B = path.resolve(arg("b"));
const rollback = flag("rollback");
const onlyIds = flag("only") ? arg("only").split(",") : null;
const ids = fs.readdirSync(A).filter((x) => fs.existsSync(path.join(A, x, "trace.json")) && (!onlyIds || onlyIds.includes(x))).sort();
const rows: { id: string; cells: Cell[]; pass: boolean }[] = [];
const listed: string[] = [];
const cellText = (c: Cell) => (c.ok === null ? "n/a" : c.ok ? "ok" : "DIFF");

for (const id of ids) {
  const da = path.join(A, id), db = path.join(B, id);
  if (!fs.existsSync(path.join(db, "trace.json"))) { rows.push({ id, cells: [{ ok: false, diffs: ["missing in B"] }, NA, NA, NA], pass: false }); continue; }
  const ta = read(da, "trace.json") as any[], tb = read(db, "trace.json") as any[];
  const pa = partnerRequests(read(da, "partner-requests.json") as any[]), pb = partnerRequests(read(db, "partner-requests.json") as any[]);
  const ca = norm(split(ta).cards as Json), cb = norm(split(tb).cards as Json);
  const ra = records(read(da, "records.json") as any, ta), rb = records(read(db, "records.json") as any, tb);
  const ea = events(da), eb = events(db);
  const cells: Cell[] = [eq(pa, pb), eq(ca, cb)];
  if (rollback) {
    const l = listRecordDiffs(id, ra.tables, rb.tables);
    listed.push(...l.lines);
    cells.push({ ok: l.allowed && eq((ra.all as any).trace, (rb.all as any).trace).ok, diffs: l.allowed ? eq((ra.all as any).trace, (rb.all as any).trace).diffs : ["a difference outside the predicted tables/columns"], note: l.lines.length ? "listed" : undefined });
  } else cells.push(eq(ra.all, rb.all));
  cells.push(ea === null || eb === null ? NA : eq(ea, eb));
  rows.push({ id, cells, pass: cells.every((c) => c.ok !== false) });
}

// The 13 live variant pages.
const pagesA = path.join(A, "pages"), pagesB = path.join(B, "pages");
if (!onlyIds && fs.existsSync(pagesA) && fs.existsSync(pagesB)) {
  const files = fs.readdirSync(pagesA).filter((f) => !f.startsWith("_")).sort();
  const bad: string[] = [];
  for (const f of files) {
    const a = fs.readFileSync(path.join(pagesA, f), "utf8");
    const b = fs.existsSync(path.join(pagesB, f)) ? fs.readFileSync(path.join(pagesB, f), "utf8") : null;
    if (b === null) { bad.push(`${f}: missing in B`); continue; }
    const d = f.endsWith(".json") && !a.startsWith("{\"error") ? firstDiffs(norm(JSON.parse(a)), norm(JSON.parse(b))) : firstDiffs(norm(a), norm(b));
    if (d.length) bad.push(`${f}: ${d[0]}`);
  }
  const ok = bad.length === 0;
  rows.push({ id: `pages (${files.length} files: 7 entry pages + 13 variant configs)`, cells: [NA, NA, { ok, diffs: bad }, NA], pass: ok });
}

const w = Math.max(...rows.map((r) => r.id.length), 4);
const head = ["partner requests", "cards HTML", "records", "events"];
console.log(`${"path".padEnd(w)} | ${head.join(" | ")} | pass`);
for (const r of rows) console.log(`${r.id.padEnd(w)} | ${r.cells.map((c, i) => cellText(c).padEnd((head[i] ?? "").length)).join(" | ")} | ${r.pass ? "PASS" : "FAIL"}`);
console.log(`\n${rows.filter((r) => r.pass).length} of ${rows.length} pass`);
if (flag("diffs") || rows.some((r) => !r.pass)) {
  for (const r of rows) r.cells.forEach((c, i) => { if (c.ok === false || (flag("diffs") && c.diffs.length)) { console.log(`\n${r.id} / ${head[i]}:`); c.diffs.forEach((d) => console.log("  " + d)); } });
}
if (rollback) { console.log("\nRecord differences (path | table | rows | columns | auctions):"); (listed.length ? listed : ["(none)"]).forEach((l) => console.log("  " + l)); }
process.exit(rows.every((r) => r.pass) ? 0 : 1);
