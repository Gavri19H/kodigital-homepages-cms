// From api/: node --import tsx scripts/dyn-guard/split-equal.ts --snapshot DIR
//   --old LIVE_API_DIR --new HEAD_API_DIR --out DIR --port-old P --port-new P
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import type { LeadgenRuleConditionGroup, LeadgenRuleConditions } from "../../src/admin/leadgen/db-types";
import { matchBucket, sortBuckets, type AuctionBucket, type AuctionShare } from "../../src/leadgen/auction-buckets";
import { conditionsMatch } from "../../src/leadgen/auction-rules";
import { ENTRY_KNOWN_ROUTING_FIELDS } from "../../src/leadgen/rule-checkpoint";
import { dbName, health, localRequest, loopback, requireFreePort, seed, start, stop, wranglerEnv, type Build } from "./run";
import { kvPutCommands, snapshotToSql } from "./seed-sql";

type Fields = Record<string, unknown>;
type Pair<T> = [T, T];
const api = "/api/admin/leadgen";
const inProcessApi = fileURLToPath(new URL("../../", import.meta.url));
const sides = ["old", "new"] as const;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const auctionPath = (id: string) => api + "/auctions/" + encodeURIComponent(id);
type AdminReply = { status: number; json: unknown };

export interface SplitIO {
  /** In-process routers use this checkout. Each CLI transport names its worker's own source directory. */
  apiDir?: string;
  admin(method: "GET" | "POST", path: string, body?: Fields): AdminReply | Promise<AdminReply>;
}

export interface SplitCase {
  auction: string;
  sample_answers: Fields;
  context: Fields;
  bucket_id?: string;
  share_id?: string;
  funnel_variant_id?: string;
  /** The expected answer-driven decision. This field is never sent to the simulator. */
  expected_bucket_id?: string | null;
}

function object(value: unknown, label: string): Fields {
  assert(value && typeof value === "object" && !Array.isArray(value), "Missing or invalid " + label);
  return value as Fields;
}
function rows(value: unknown, label: string): Fields[] {
  assert(Array.isArray(value), "Missing or invalid " + label);
  return value.map(row => object(row, label));
}
function id(value: unknown, label: string): string {
  assert(typeof value === "string" && value.length > 0, "Missing or invalid " + label);
  return value;
}
function nullableId(value: unknown, label: string) {
  return value === null ? null : id(value, label);
}

// TCP port zero has no listener: binding to zero assigns a different port.
// A literal loopback IP needs no DNS. fetch.ts:263,392,417,548 only adds an
// encoded query token to that URL and selects manual redirect handling.
export const sink = "https://127.0.0.1:0/split-equal";
const endpointColumns = ["endpoint_staging", "endpoint_production"] as const;
// Preserve absent endpoints: their absence is an eligibility reason (validation.ts:722).
const configured = (column: string) => `length(trim(${column})) > 0`;
export const isolateOffersSql = "UPDATE leadgen_offers SET " + endpointColumns.map(col =>
  `${col} = CASE WHEN ${configured(col)} THEN '${sink}' ELSE ${col} END`).join(", ") + ";";
const verifyOffersSql = "SELECT count(*) AS unsafe FROM leadgen_offers WHERE " + endpointColumns.map(col =>
  `(${configured(col)} AND ${col} IS NOT '${sink}')`).join(" OR ") + ";";

async function get(io: SplitIO, path: string) {
  const reply = await io.admin("GET", path);
  assert.equal(reply.status, 200, "GET " + path + " returned " + reply.status);
  return object(reply.json, path);
}

interface Coverage {
  auction: string; bucket: string; name: string; enabled: boolean;
  hits: number; natural: number; shares: Map<string, boolean>;
}
const bucketKey = (auction: string, bucket: string) => JSON.stringify([auction, bucket]);

// Check the actual router on both sides before the first POST. This also
// protects callers using compareSplits directly on two in-process databases.
async function preflight(io: SplitIO, auctions: string[]) {
  const offers = new Set<string>();
  const inventory = new Map<string, Coverage>();
  for (const auction of auctions) {
    const path = auctionPath(auction);
    const buckets = rows((await get(io, path + "/buckets")).items, "bucket inventory");
    for (const b of buckets) {
      const bucket = id(b.public_id, "bucket public_id"), name = id(b.name, "bucket name");
      assert(typeof b.enabled === "boolean", "Missing bucket enabled state");
      const shares = new Map(rows(b.shares, "bucket shares").map(s => [id(s.public_id, "share public_id"), false]));
      inventory.set(bucketKey(auction, bucket), { auction, bucket, name, enabled: b.enabled, hits: 0, natural: 0, shares });
    }
    for (const offer of rows((await get(io, path + "/offers")).items, "auction offers")) {
      offers.add(id(offer.offer_public_id, "offer public_id"));
    }
  }
  for (const offer of offers) {
    const detail = await get(io, api + "/offers/" + encodeURIComponent(offer));
    assert.equal(detail.public_id, offer, "Wrong offer detail during endpoint check");
    for (const column of endpointColumns) {
      const value = detail[column];
      if (value === null || (typeof value === "string" && !value.trim())) continue;
      const url = typeof value === "string" && URL.parse(value);
      assert(url && ["http:", "https:"].includes(url.protocol) && url.hostname === loopback && !url.username && !url.password,
        `Unsafe ${column} on ${offer}; simulations require loopback endpoints`);
    }
  }
  return inventory;
}

type Gate = { rule_type: string; conditions: LeadgenRuleConditions; match_mode?: "all" | "any" };
// The evaluation namespace is visitor facts + request context + answers
// (engine.ts:1811-1822). Send visitor dimensions through the simulator's
// context input so a device or clock value does not become an offer answer.
const contextFields = new Set([...ENTRY_KNOWN_ROUTING_FIELDS, "country", "city", "zip", "placement",
  "date_et", "time_et", "hour_et", "weekday_et"]);

// Propose inputs from stored condition literals, including both sides of
// numeric boundaries. The real matchBucket (auction-buckets.ts:74) decides
// whether a proposal reaches the intended bucket, including first-match/OR.
function domain(groups: LeadgenRuleConditionGroup[]): unknown[] {
  const values = new Set<unknown>();
  for (const g of groups) {
    if (g.op === "range") { values.add(g.from); values.add(g.to); }
    else if (g.op === "in" || g.op === "not_in") for (const v of g.values ?? []) values.add(v);
    else values.add(g.value);
  }
  const bounds = [...values].filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
  for (const [i, n] of bounds.entries()) {
    values.add(n - 1);
    values.add(n + 1);
    if (i > 0) values.add(n / 2 + bounds[i - 1]! / 2);
  }
  if (values.has(true) || values.has(false)) { values.add(true); values.add(false); }
  let other = "guard-other";
  while (values.has(other)) other += "-";
  values.add(other);
  values.add(undefined); // omitted answer, including an unconditional catch-all
  return [...values];
}

// A question may have several selected answers (auction-rules.ts:55-75).
// Different lists with the same per-condition verdicts are interchangeable
// for placement. Only search lists when scalar samples could not reach it.
function* samples(field: { key: string; values: unknown[]; groups: LeadgenRuleConditionGroup[] }, allowLists: boolean) {
  yield* field.values;
  if (!allowLists || field.groups.length < 2 || contextFields.has(field.key)) return;
  const lists: unknown[][] = [[]];
  const verdicts = new Set<string>();
  yield [];
  for (const value of field.values) {
    if (value === undefined) continue;
    for (const previous of [...lists]) {
      const list = [...previous, value];
      const answers = { [field.key]: list };
      const signature = field.groups.map(g => conditionsMatch({ groups: [g] }, answers) ? "1" : "0").join("");
      if (verdicts.has(signature)) continue;
      verdicts.add(signature);
      lists.push(list);
      yield list;
    }
  }
}

function answerWitness(buckets: AuctionBucket[], target: AuctionBucket | null, gates: Gate[]): Fields {
  const earlier = target ? buckets.slice(0, buckets.indexOf(target)) : buckets;
  if (target?.enabled && (!target.shares.length || earlier.some(b => b.enabled && b.shares.length && !b.conditions?.groups.length))) return {};
  const groups = [...(target?.conditions?.groups ?? []), ...gates.flatMap(g => g.conditions.groups),
    ...earlier.flatMap(b => b.conditions?.groups ?? [])];
  const fields = [...new Set(groups.map(g => g.field))].map(key => {
    const entries = groups.filter(g => g.field === key);
    return { key, groups: entries, values: domain(entries) };
  });
  const answers: Fields = Object.create(null);
  const matches = (g: Gate) => conditionsMatch(g.conditions, answers, g.match_mode);
  const eligible = gates.filter(g => g.rule_type === "eligibility");
  const entry = gates.filter(g => g.rule_type === "auction_entry");
  const excluded = gates.filter(g => g.rule_type === "disqualification");
  function search(i: number, allowLists: boolean): Fields | undefined {
    if (i === fields.length) {
      // Funnel gates come before placement (engine.ts:1844,1861,1916).
      if ((eligible.length && !eligible.some(matches)) || (entry.length && !entry.some(matches)) || excluded.some(matches)) return;
      const reached = target && !target.enabled ? conditionsMatch(target.conditions, answers) : matchBucket(buckets, answers) === target;
      if (reached) return { ...answers };
      return;
    }
    const field = fields[i]!;
    const { key } = field;
    for (const value of samples(field, allowLists)) {
      if (value === undefined) delete answers[key];
      else answers[key] = value;
      const hit = search(i + 1, allowLists);
      if (hit) return hit;
    }
    delete answers[key];
  }
  // Still run the case when no witness exists. A forced hit can never satisfy
  // the scheduled answer-driven decision or erase its coverage failure.
  return search(0, false) ?? search(0, true) ?? {};
}

export function casesForAuction(auction: string, configuredBuckets: AuctionBucket[], funnel_variant_id?: string, gates: Gate[] = []): SplitCase[] {
  const buckets = sortBuckets(configuredBuckets);
  const cases: SplitCase[] = [];
  function inputFor(target: AuctionBucket | null): SplitCase {
    const fields = Object.entries(answerWitness(buckets, target, gates));
    return { auction, funnel_variant_id, sample_answers: Object.fromEntries(fields.filter(([key]) => !contextFields.has(key))),
      context: Object.fromEntries(fields.filter(([key]) => contextFields.has(key))) };
  }
  for (const bucket of buckets) {
    const input = inputFor(bucket);
    cases.push({ ...input, ...(bucket.enabled && { expected_bucket_id: bucket.public_id }) });
    for (const share of bucket.shares) cases.push({ ...input, bucket_id: bucket.public_id, share_id: share.public_id });
  }
  if (!buckets.some(b => b.enabled && b.shares.length && !b.conditions?.groups.length)) {
    cases.push({ ...inputFor(null), ...(buckets.length > 0 && { expected_bucket_id: null }) });
  }
  return cases;
}

// Take the coverage obligation from the snapshot, independent of either
// simulator returning (or silently omitting) a bucket. A shared auction is
// simulated with each published variant's own funnel gates.
export function publishedCases(dir: string): SplitCase[] {
  const read = <T>(table: string): T => JSON.parse(readFileSync(join(dir, table + ".json"), "utf8"));
  const pages = read<{ published_pages: { variant_ids: number[] }[] }>("manifest").published_pages;
  assert(Array.isArray(pages) && pages.length, "No published pages in snapshot");
  const versions = read<{ id: number; public_id: string; auction_id: number | null }[]>("leadgen_funnel_variants");
  const auctions = read<{ id: number; public_id: string }[]>("leadgen_auctions");
  type BucketRow = Omit<AuctionBucket, "enabled" | "conditions" | "shares"> &
    { auction_id: number; enabled: number; conditions_json: string; deleted_at: number | null };
  const bucketRows = read<BucketRow[]>("leadgen_auction_buckets");
  const shares = read<(AuctionShare & { bucket_id: number; deleted_at: number | null })[]>("leadgen_auction_bucket_shares");
  const rules = read<(Omit<Gate, "conditions"> & { variant_id: number; enabled: number; status: string; conditions_json: string })[]>("leadgen_funnel_rules");
  const cases: SplitCase[] = [];
  const variantIds = new Set(pages.flatMap(p => {
    assert(Array.isArray(p.variant_ids) && p.variant_ids.length, "Published page has no variants");
    return p.variant_ids;
  }));
  for (const variantId of variantIds) {
    const version = versions.find(v => v.id === variantId);
    assert(version?.public_id, "Unknown published variant " + variantId);
    if (version.auction_id === null) continue;
    const auction = auctions.find(a => a.id === version.auction_id);
    assert(auction?.public_id, "Unknown auction on " + version.public_id);
    const buckets = bucketRows.filter(b => b.auction_id === auction.id && b.deleted_at === null)
      .sort((a, b) => a.position - b.position || a.id - b.id).map(b => ({
        ...b, enabled: b.enabled === 1, conditions: JSON.parse(b.conditions_json) as LeadgenRuleConditions,
        shares: shares.filter(s => s.bucket_id === b.id && s.deleted_at === null).sort((a, b) => a.position - b.position || a.id - b.id),
      }));
    assert(buckets.some(b => b.enabled && b.shares.length && !b.conditions.groups.length),
      "Missing published catch-all on " + auction.public_id);
    const gates = rules.filter(r => r.variant_id === variantId && r.enabled === 1 && r.status !== "disabled" &&
      ["eligibility", "auction_entry", "disqualification"].includes(r.rule_type))
      .map(r => ({ ...r, conditions: JSON.parse(r.conditions_json) as LeadgenRuleConditions }));
    cases.push(...casesForAuction(auction.public_id, buckets, version.public_id, gates));
  }
  return cases;
}

function bucketTrace(value: unknown) {
  if (value === null) return null; // no buckets, or a funnel gate stopped the auction
  const b = object(value, "bucket");
  if (b.matched === false) {
    assert(b.bucket_id === null && b.share_id === null && b.share_pct === null, "Invalid no-match decision");
    return { matched: false, bucket_id: null, bucket_name: null, share_id: null, share_pct: null, source: null } as const;
  }
  assert(b.matched === true && typeof b.share_pct === "number", "Invalid bucket decision");
  return { matched: true, bucket_id: id(b.bucket_id, "bucket_id"), bucket_name: id(b.bucket_name, "bucket_name"),
    share_id: id(b.share_id, "share_id"), share_pct: b.share_pct, source: id(b.source, "bucket.source") } as const;
}

// auctions-handlers.ts:2460-2493 is the dry-run wire contract. Compare row
// order, including duplicates. Request IDs, wall times and banner URLs are
// unique per run. The waterfall's raw random draw is not the chosen path.
function decision(json: unknown, input: SplitCase) {
  const j = object(json, "simulate reply");
  assert(j.dry_run === true && j.auction_public_id === input.auction, "Wrong auction or missing dry_run");
  const variant = nullableId(j.funnel_variant_id, "funnel_variant_id");
  if (input.funnel_variant_id) assert.equal(variant, input.funnel_variant_id === "none" ? null : input.funnel_variant_id, "Wrong simulated funnel version");
  const wf = j.waterfall === null ? null : object(j.waterfall, "waterfall");
  return {
    status: id(j.status, "status"), unfilled_reason: nullableId(j.unfilled_reason, "unfilled_reason"),
    funnel_variant_id: variant, bucket: bucketTrace(j.bucket),
    offers_considered: rows(j.offers_considered, "offers_considered").map(o => ({
      offer_id: id(o.offer_id, "considered offer"), placement_id: o.placement_id,
    })),
    offers_excluded: rows(j.offers_excluded, "offers_excluded").map(o => ({
      offer_id: id(o.offer_id, "excluded offer"), reason: id(o.reason, "exclusion reason"),
    })),
    providers_requested: rows(j.providers_requested, "providers_requested").map(o => id(o.offer_id, "requested offer")),
    carriers_shown: rows(j.carriers_shown, "carriers_shown").map(o => id(o.offer_id, "shown offer")),
    carriers_filtered: rows(j.carriers_filtered, "carriers_filtered").map(c => ({
      offer_id: id(c.offer_id, "filtered carrier offer"), carrier_key: c.carrier_key, reason: id(c.carrier_filtered_reason, "carrier exclusion reason"),
    })),
    banners: rows(j.banners, "banners").map(b => id(b.offer_public_id, "banner offer")),
    winner: j.winner === null ? null : id(object(j.winner, "winner").offer_id, "winning offer"),
    waterfall: wf && { rule_id: id(wf.rule_id, "waterfall rule"), traffic_share_pct: wf.traffic_share_pct, conditions_matched: wf.conditions_matched,
      no_offers_left: wf.no_offers_left, served_tier: wf.served_tier, tiers: rows(wf.tiers, "waterfall tiers").map(t => ({ offer_ids: t.offer_ids, outcome: t.outcome })) },
  };
}

interface Observation { http_status: number | null; result?: ReturnType<typeof decision>; error?: string }
async function simulate(io: SplitIO, input: SplitCase): Promise<Observation> {
  let http_status: number | null = null;
  try {
    const { auction, expected_bucket_id: _expected, ...body } = input;
    const reply = await io.admin("POST", auctionPath(auction) + "/simulate", body);
    http_status = reply.status;
    assert.equal(reply.status, 200, "Simulation returned HTTP " + reply.status);
    return { http_status, result: decision(reply.json, input) };
  } catch (error) {
    return { http_status, error: message(error) };
  }
}

type Hashes = Record<string, { old_sha256: string | null; new_sha256: string | null }>;
function engineHashes(oldDir: string, newDir: string): Hashes {
  const auctionDir = "src/public/leadgen/auction";
  const paths = new Set(["src/leadgen/auction-core.ts", "src/leadgen/auction-buckets.ts", "src/public/leadgen/serve-auction.ts"]);
  function collect(root: string, sub: string) {
    for (const f of readdirSync(join(root, sub), { withFileTypes: true })) {
      const path = join(sub, f.name);
      if (f.isDirectory()) collect(root, path);
      else paths.add(path);
    }
  }
  for (const root of [oldDir, newDir]) if (existsSync(join(root, auctionDir))) collect(root, auctionDir);
  assert([...paths].some(p => p.startsWith(auctionDir + "/")), "Missing auction engine directory");
  const hash = (path: string) => existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;
  return Object.fromEntries([...paths].sort().map(p => [p, { old_sha256: hash(join(oldDir, p)), new_sha256: hash(join(newDir, p)) }]));
}
function sameFile(f: Hashes[string]) { return f.old_sha256 !== null && f.old_sha256 === f.new_sha256; }

export interface Report {
  cases: { input: SplitCase; old: Observation; new: Observation; equal: boolean }[];
  differences: { case?: number; auction?: string; problem: string }[];
  buckets_covered: Record<string, Pair<number>>;
  engine_files: Hashes;
  equal: boolean;
}
function emptyReport(): Report {
  return { cases: [], differences: [], buckets_covered: Object.create(null), engine_files: {}, equal: false };
}

export async function compareSplits(oldIo: SplitIO, newIo: SplitIO, cases: readonly SplitCase[]): Promise<Report> {
  const report = emptyReport();
  const auctions = [...new Set(cases.map(c => c.auction))];
  try {
    report.engine_files = engineHashes(oldIo.apiDir ?? inProcessApi, newIo.apiDir ?? inProcessApi);
    for (const [path, f] of Object.entries(report.engine_files)) {
      if (!sameFile(f)) report.differences.push({ problem: "Engine file differs: " + path });
    }
    assert(cases.length, "No split cases");
    // Names can repeat across auctions. An observed hit earns coverage only
    // for the specific auction and public bucket ID on the responding copy.
    const checks = await Promise.allSettled([preflight(oldIo, auctions), preflight(newIo, auctions)]);
    const coverage = checks.map((check, i) => {
      if (check.status === "rejected") throw new Error(sides[i] + " preflight: " + message(check.reason));
      return check.value;
    });
    for (const inventory of coverage) for (const row of inventory.values()) report.buckets_covered[row.name] ??= [0, 0];
    for (const [i, input] of cases.entries()) {
      const pair = await Promise.all([simulate(oldIo, input), simulate(newIo, input)]);
      const problems: string[] = [];
      for (const side of [0, 1] as const) {
        const obs = pair[side];
        if (!obs.result) { problems.push(sides[side] + ": " + obs.error); continue; }
        const b = obs.result.bucket;
        if (b?.matched) {
          const row = coverage[side]!.get(bucketKey(input.auction, b.bucket_id));
          if (row?.name !== b.bucket_name) problems.push(sides[side] + " returned an unlisted bucket " + b.bucket_id);
          else if (!row.shares.has(b.share_id)) problems.push(sides[side] + " returned an unlisted share " + b.share_id);
          else {
            row.hits++;
            if (!input.bucket_id && !input.share_id && b.source !== "forced") row.natural++;
            if (input.bucket_id === b.bucket_id && input.share_id === b.share_id && b.source === "forced") row.shares.set(b.share_id, true);
            if (b.source === "fallback" && row.shares.size > 1) problems.push(sides[side] + " used a random visitor key because turn counts were unavailable");
            report.buckets_covered[row.name]![side]++;
          }
        }
        if (input.expected_bucket_id !== undefined && b?.bucket_id !== input.expected_bucket_id) {
          problems.push(sides[side] + " missed the expected answer-driven bucket " + input.expected_bucket_id);
        }
        if ((input.bucket_id && b?.bucket_id !== input.bucket_id) ||
          (input.share_id && (b?.share_id !== input.share_id || b.source !== "forced"))) problems.push(sides[side] + " missed the forced selection");
      }
      if (pair[0].result && pair[1].result) {
        for (const key of Object.keys(pair[0].result) as (keyof ReturnType<typeof decision>)[]) {
          if (!isDeepStrictEqual(pair[0].result[key], pair[1].result[key])) problems.push(key + " differs");
        }
      }
      report.cases.push({ input, old: pair[0], new: pair[1], equal: problems.length === 0 });
      if (problems.length) report.differences.push({ case: i + 1, auction: input.auction, problem: problems.join("; ") });
    }
    for (const [side, inventory] of coverage.entries()) for (const row of inventory.values()) {
      if (!row.hits || (row.enabled && !row.natural)) report.differences.push({ auction: row.auction,
        problem: `${sides[side]}: uncovered ${row.name} (${row.bucket})${row.hits ? " by answers" : ""}` });
      for (const [share, forced] of row.shares) if (!forced) report.differences.push({ auction: row.auction,
        problem: `${sides[side]}: no forced simulation reached share ${share} in ${row.name} (${row.bucket})` });
    }
    report.equal = report.differences.length === 0;
  } catch (error) {
    report.differences.push({ problem: message(error) });
  }
  return report;
}

function localIo(build: Build, signal: AbortSignal): SplitIO {
  return { apiDir: build.cwd, async admin(method, path, body) {
    const post = method === "POST" ? body ?? {} : undefined;
    try {
      const reply = await localRequest(build.port, loopback, { path }, signal, post);
      assert.equal(reply.type, "application/json", "Expected admin JSON at " + path);
      return { status: 200, json: JSON.parse(reply.bytes.toString("utf8")) };
    } catch (error) {
      const failure = /^HTTP (\d{3}) for /.exec(message(error));
      if (failure) return { status: Number(failure[1]), json: null };
      throw error;
    }
  } };
}

async function main() {
  const flags = ["snapshot", "old", "new", "out", "port-old", "port-new"] as const;
  const { values } = parseArgs({ options: Object.fromEntries(flags.map(k => [k, { type: "string" }])) });
  const arg = (name: typeof flags[number]) => id(values[name], "--" + name);
  const snapshot = realpathSync(arg("snapshot")), out = resolve(arg("out"));
  const builds = sides.map(side => {
    const cwd = realpathSync(arg(side)), port = Number(arg(`port-${side}`));
    assert(Number.isInteger(port) && port > 0 && port <= 65535, "Invalid port for " + side);
    return { side, cwd, port, wrangler: join(cwd, "node_modules/.bin/wrangler"), state: join(out, side + "-state"), log: join(out, side + "-wrangler.log") };
  }) as Pair<Build>;
  assert(builds[0].cwd !== builds[1].cwd && builds[0].port !== builds[1].port, "Use distinct API directories and ports");
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const file = join(out, "report.json");
  let report = emptyReport();
  writeFileSync(file, JSON.stringify(report), { flag: "wx", mode: 0o600 });
  const servers: ReturnType<typeof start>[] = [];
  const abort = new AbortController();
  const interrupt = () => abort.abort(new Error("Split comparison interrupted"));
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const signal of signals) process.on(signal, interrupt);
  let temp: string | undefined;
  try {
    const cases = publishedCases(snapshot);
    temp = mkdtempSync(join(tmpdir(), "split-equal-"));
    const seedFile = join(temp, "seed.sql");
    writeFileSync(seedFile, snapshotToSql(snapshot) + isolateOffersSql + "\n", { mode: 0o600 });
    const kv = kvPutCommands(snapshot);
    for (const b of builds) {
      mkdirSync(b.state, { mode: 0o700 });
      seed(b, seedFile, kv);
      const readback = JSON.parse(execFileSync(b.wrangler, ["d1", "execute", dbName, "--local", "--persist-to", b.state,
        "--command", verifyOffersSql, "--json"], { cwd: b.cwd, env: wranglerEnv, encoding: "utf8" }));
      assert(readback.length === 1 && readback[0].success === true && readback[0].results[0]?.unsafe === 0,
        b.side + " offer endpoint isolation failed");
    }
    await Promise.all(builds.map(b => requireFreePort(b.port)));
    abort.signal.throwIfAborted();
    for (const b of builds) servers.push(start(b));
    await Promise.all(servers.map(s => health(s, abort.signal)));
    report = await compareSplits(localIo(builds[0], abort.signal), localIo(builds[1], abort.signal), cases);
  } catch (error) {
    report.differences.push({ problem: message(error) });
  } finally {
    abort.abort();
    for (const result of await Promise.allSettled(servers.map(stop))) {
      if (result.status === "rejected") report.differences.push({ problem: message(result.reason) });
    }
    if (temp) rmSync(temp, { recursive: true, force: true });
    for (const signal of signals) process.off(signal, interrupt);
    if (report.differences.length) report.equal = false;
    writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  }
  const files = Object.values(report.engine_files);
  console.log(`${report.cases.length} cases, ${report.cases.filter(c => c.equal).length} equal; engine files identical: ${files.length && files.every(sameFile) ? "yes" : "no"}`);
  if (!report.equal) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(message(error)); process.exitCode = 1; });
}
