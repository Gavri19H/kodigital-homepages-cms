// F27 (migration 0084) — the switch-over, on a COPY of the two live Business
// Loans Auctions (read from production D1, read-only, 7 Dec 2026: every rule
// row as stored, the Auction rows, which Offers take part).
//
// OWNER 2026-12-07 (Ido): each Auction gets two Buckets — "Qualified" (today's
// three conditions; shares "Fundera first" 50% and "Fora first" 50%, each
// with its waterfall) and "Not qualified" (no conditions; one 100% share with
// today's two rules that hide Fundera and Fora). "Today's paths stay the same
// on deploy day."
//
// Plan check (Section 6, "Switch-over, before release"): every rule is
// accounted for after the switch-over, and the Simulator gives the same Offer
// path as before for the same answers — for answers that pass the three
// conditions and for each answer that fails one. The Offers are made static
// here (no partner is called); the rules, conditions and ids are the live ones.
// The switch-over only happens when an Auction still has exactly its four
// known rules, so a later edit in production can't be half-converted.

import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import admin from "../src/admin/router";
import { resolveAuctionRow } from "../src/admin/leadgen/auctions-handlers";
import type { Env } from "../src/env";
import { loadAuctionBundle, runAuction } from "../src/public/leadgen/auction/engine";
import { SPLIT_LOGIC_KEY, splitWinnerLogic } from "../src/public/leadgen/dynamic/l8/split";
import { __resetDynamicRegistryForTests, registerDynWinnerLogic } from "../src/public/leadgen/dynamic/registry";
import { trafficBucket } from "../src/leadgen/auction-rules";
import { makeResolved, NO_BINDING } from "./helpers/leadgen-analytics-harness";

// --- the live rows (production, 7 Dec 2026) ----------------------------------

const LIVE_AUCTIONS = [
  {
    "id": 3,
    "public_id": "lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q",
    "auction_name": "A Bussines loans",
    "auction_type": "dynamic",
    "winner_logic": "highest_bid",
    "floor_type": "percentage_of_max",
    "floor_value": 10,
    "multi_offer": "disabled",
    "surface_static_bid_offers": 1,
    "banner_slots_count": 5,
    "max_carriers_per_offer": 1,
    "max_total_carriers": 10,
    "backfill": "disabled",
    "backfill_trigger": "on_slot_exhaustion",
    "remove_clicked_offers": 1,
    "removal_scope": "offer",
    "timeout_ms": 2500,
    "carrier_normalization_version": 1,
    "status": "active",
    "created_at": 1786618018,
    "updated_at": 1796214416
  },
  {
    "id": 5,
    "public_id": "lga_01M43ECME7JR710308J24ZX8XN",
    "auction_name": "B Bussines loans (With AmOne)",
    "auction_type": "dynamic",
    "winner_logic": "highest_bid",
    "floor_type": "percentage_of_max",
    "floor_value": 10,
    "multi_offer": "disabled",
    "surface_static_bid_offers": 1,
    "banner_slots_count": 5,
    "max_carriers_per_offer": 1,
    "max_total_carriers": 10,
    "backfill": "disabled",
    "backfill_trigger": "on_slot_exhaustion",
    "remove_clicked_offers": 1,
    "removal_scope": "offer",
    "timeout_ms": 10000,
    "carrier_normalization_version": 1,
    "status": "active",
    "created_at": 1791117119,
    "updated_at": 1796308131
  }
] as const;

const LIVE_OFFERS = [
  {
    "id": 5,
    "public_id": "lgo_01KY1ZZ1H28G54TW2BKXRJX6GX",
    "offer_name": "Fundera - Tier 1"
  },
  {
    "id": 10,
    "public_id": "lgo_01M0YY6RHGG267C0F7MR1T0PM2",
    "offer_name": "AmONE - Tier 2"
  },
  {
    "id": 13,
    "public_id": "lgo_01M2QF4CXX5DXJ2QMCK6ZF47Q6",
    "offer_name": "Fora - Tier 3"
  },
  {
    "id": 14,
    "public_id": "lgo_01M3PE70KW7BWRNQEW8SD1M4XH",
    "offer_name": "Honest Loans - OW"
  }
] as const;

const LIVE_AUCTION_OFFERS = [
  {
    "auction_id": 3,
    "offer_id": 5,
    "enabled": 1
  },
  {
    "auction_id": 3,
    "offer_id": 13,
    "enabled": 1
  },
  {
    "auction_id": 3,
    "offer_id": 14,
    "enabled": 1
  },
  {
    "auction_id": 5,
    "offer_id": 5,
    "enabled": 1
  },
  {
    "auction_id": 5,
    "offer_id": 10,
    "enabled": 1
  },
  {
    "auction_id": 5,
    "offer_id": 13,
    "enabled": 1
  },
  {
    "auction_id": 5,
    "offer_id": 14,
    "enabled": 1
  }
] as const;

const LIVE_RULES: ReadonlyArray<Record<string, string | number | null>> = [
  {
    "id": 12,
    "public_id": "lgar_01M5JDR9SZNYS6T4Y2HJKD1YKX",
    "auction_id": 3,
    "rule_level": "offer",
    "target_offer_id": null,
    "action": "waterfall",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"neq\",\"value\":\"0\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"neq\",\"value\":\"30000\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"neq\",\"value\":\"unsure_below_550\"}]}",
    "conditions_hash": "ae3fe2d9b8d5718a0cb491c1f201d575e768e1eca2abe205d6c469af15a8e5e2",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 1,
    "enabled": 1,
    "created_at": 1792693512,
    "traffic_share_pct": 50,
    "tiers_json": "{\"tiers\":[{\"offer_ids\":[5]},{\"offer_ids\":[14]}]}"
  },
  {
    "id": 13,
    "public_id": "lgar_01M5JDSXC78B541BE9M3G29W3P",
    "auction_id": 3,
    "rule_level": "offer",
    "target_offer_id": null,
    "action": "waterfall",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"neq\",\"value\":\"0\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"neq\",\"value\":\"30000\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"neq\",\"value\":\"unsure_below_550\"}]}",
    "conditions_hash": "ae3fe2d9b8d5718a0cb491c1f201d575e768e1eca2abe205d6c469af15a8e5e2",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 2,
    "enabled": 1,
    "created_at": 1792693564,
    "traffic_share_pct": 50,
    "tiers_json": "{\"tiers\":[{\"offer_ids\":[13]},{\"offer_ids\":[14]}]}"
  },
  {
    "id": 14,
    "public_id": "lgar_01M703M96K4CBAXGJV4Y4KM37A",
    "auction_id": 5,
    "rule_level": "offer",
    "target_offer_id": null,
    "action": "waterfall",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"neq\",\"value\":\"0\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"neq\",\"value\":\"30000\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"neq\",\"value\":\"unsure_below_550\"}]}",
    "conditions_hash": "ae3fe2d9b8d5718a0cb491c1f201d575e768e1eca2abe205d6c469af15a8e5e2",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 1,
    "enabled": 1,
    "created_at": 1794226398,
    "traffic_share_pct": 50,
    "tiers_json": "{\"tiers\":[{\"offer_ids\":[5]},{\"offer_ids\":[10,14]}]}"
  },
  {
    "id": 15,
    "public_id": "lgar_01M703NZW03YGMRCX7BQBBAX7W",
    "auction_id": 5,
    "rule_level": "offer",
    "target_offer_id": null,
    "action": "waterfall",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"neq\",\"value\":\"0\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"neq\",\"value\":\"30000\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"neq\",\"value\":\"unsure_below_550\"}]}",
    "conditions_hash": "ae3fe2d9b8d5718a0cb491c1f201d575e768e1eca2abe205d6c469af15a8e5e2",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 2,
    "enabled": 1,
    "created_at": 1794226454,
    "traffic_share_pct": 50,
    "tiers_json": "{\"tiers\":[{\"offer_ids\":[13]},{\"offer_ids\":[10,14]}]}"
  },
  {
    "id": 18,
    "public_id": "lgar_01M7MQ003B6Q26GWEZP2YM699C",
    "auction_id": 5,
    "rule_level": "offer",
    "target_offer_id": 5,
    "action": "exclude",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"eq\",\"value\":\"0\",\"or_group\":\"g1\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"eq\",\"value\":\"30000\",\"or_group\":\"g1\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"eq\",\"value\":\"unsure_below_550\",\"or_group\":\"g1\"}]}",
    "conditions_hash": "699a250613db5936ea12568badc6d1c1adbd36f06deb2eafc6f5f4e523b632cf",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 4,
    "enabled": 1,
    "created_at": 1794917793,
    "traffic_share_pct": null,
    "tiers_json": null
  },
  {
    "id": 19,
    "public_id": "lgar_01M7MQ1HGBDCBCP38YDKKBRFNH",
    "auction_id": 5,
    "rule_level": "offer",
    "target_offer_id": 13,
    "action": "exclude",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"eq\",\"value\":\"0\",\"or_group\":\"g1\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"eq\",\"value\":\"30000\",\"or_group\":\"g1\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"eq\",\"value\":\"unsure_below_550\",\"or_group\":\"g1\"}]}",
    "conditions_hash": "699a250613db5936ea12568badc6d1c1adbd36f06deb2eafc6f5f4e523b632cf",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 5,
    "enabled": 1,
    "created_at": 1794917844,
    "traffic_share_pct": null,
    "tiers_json": null
  },
  {
    "id": 20,
    "public_id": "lgar_01M7PRRH3VJBFJE6X1J2SNSCJJ",
    "auction_id": 3,
    "rule_level": "offer",
    "target_offer_id": 5,
    "action": "exclude",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"eq\",\"value\":\"0\",\"or_group\":\"g1\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"eq\",\"value\":\"30000\",\"or_group\":\"g1\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"eq\",\"value\":\"unsure_below_550\",\"or_group\":\"g1\"}]}",
    "conditions_hash": "699a250613db5936ea12568badc6d1c1adbd36f06deb2eafc6f5f4e523b632cf",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 3,
    "enabled": 1,
    "created_at": 1794986755,
    "traffic_share_pct": null,
    "tiers_json": null
  },
  {
    "id": 21,
    "public_id": "lgar_01M7PRTABEGHBBYJGYK002JM1S",
    "auction_id": 3,
    "rule_level": "offer",
    "target_offer_id": 13,
    "action": "exclude",
    "conditions_json": "{\"groups\":[{\"field\":\"field_mrujqnc5_2e5a\",\"op\":\"eq\",\"value\":\"0\",\"or_group\":\"g1\"},{\"field\":\"field_mrum8ruj_2sau\",\"op\":\"eq\",\"value\":\"30000\",\"or_group\":\"g1\"},{\"field\":\"field_mrumft0a_kks3\",\"op\":\"eq\",\"value\":\"unsure_below_550\",\"or_group\":\"g1\"}]}",
    "conditions_hash": "699a250613db5936ea12568badc6d1c1adbd36f06deb2eafc6f5f4e523b632cf",
    "carrier_match_json": null,
    "strictly_override": 0,
    "priority": 4,
    "enabled": 1,
    "created_at": 1794986813,
    "traffic_share_pct": null,
    "tiers_json": null
  }
];

const W = {
  A: { fundera: "lgar_01M5JDR9SZNYS6T4Y2HJKD1YKX", fora: "lgar_01M5JDSXC78B541BE9M3G29W3P" },
  B: { fundera: "lgar_01M703M96K4CBAXGJV4Y4KM37A", fora: "lgar_01M703NZW03YGMRCX7BQBBAX7W" },
} as const;
const SHARES = {
  A: { fundera: "lgas_01M980V82AAA3RM4CCC4A8H8GG", fora: "lgas_01M980V82B1FB775GRX7X2TSK3", not: "lgas_01M980V82CQWWHHK923N754WCV" },
  B: { fundera: "lgas_01M980V82DBKJFTXAY4SGMPWYD", fora: "lgas_01M980V82E3QTE1CSNWXA1229C", not: "lgas_01M980V82F69ASRMES06XHXC5Z" },
} as const;
const BUCKETS = {
  A: { qualified: "lgab_01M980V820GSQF40Y7R980PE58", not: "lgab_01M980V821V60F80SMD72Q08NC" },
  B: { qualified: "lgab_01M980V8229N0F9G2879DZE8CT", not: "lgab_01M980V823P5BR88R6GFRDT0R9" },
} as const;
const AUCTION = { A: "lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q", B: "lga_01M43ECME7JR710308J24ZX8XN" } as const;

// Answers that pass today's three conditions, and one answer set per failed condition.
const PASS = { field_mrujqnc5_2e5a: "3", field_mrum8ruj_2sau: "250000", field_mrumft0a_kks3: "700_plus" };
const FAILS: Record<string, Record<string, string>> = {
  "less than 1 year in business": { ...PASS, field_mrujqnc5_2e5a: "0" },
  "revenue under $30k": { ...PASS, field_mrum8ruj_2sau: "30000" },
  "credit unsure / below 550": { ...PASS, field_mrumft0a_kks3: "unsure_below_550" },
};

// --- harness -------------------------------------------------------------------

type SqliteStatement = { run(...p: unknown[]): unknown; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type SqliteDb = { prepare(sql: string): SqliteStatement; close(): void; [m: string]: unknown };
type DatabaseSyncCtor = new (path: string) => SqliteDb;

function loadDatabaseSync(): DatabaseSyncCtor | null {
  try {
    return (createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: DatabaseSyncCtor }).DatabaseSync;
  } catch {
    return null;
  }
}
function runSql(sdb: SqliteDb, sql: string): void {
  (sdb["exec"] as (s: string) => void)(sql);
}
const READER = /^\s*(SELECT|WITH)\b/i;
function d1FromSqlite(sdb: SqliteDb): D1Database {
  return {
    prepare(sql: string) {
      let binds: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) {
          binds = a;
          return stmt;
        },
        async first<T = unknown>(): Promise<T | null> {
          return (sdb.prepare(sql).get(...binds) ?? null) as T | null;
        },
        async all<T = unknown>() {
          return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: { duration: 0 } };
        },
        async run() {
          if (READER.test(sql)) return { results: sdb.prepare(sql).all(...binds), success: true, meta: { duration: 0, changes: 0 } };
          const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number | bigint };
          return { results: [], success: true, meta: { duration: 0, changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      runSql(sdb, "BEGIN");
      const results: unknown[] = [];
      try {
        for (const s of statements) results.push(await s.run());
        runSql(sdb, "COMMIT");
      } catch (err) {
        runSql(sdb, "ROLLBACK");
        throw err;
      }
      return results;
    },
  } as unknown as D1Database;
}

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(TEST_DIR, "..", "migrations");
const SWITCH_OVER = "0084_leadgen_auction_buckets.sql";
const DatabaseSync = loadDatabaseSync();
const describeDb = DatabaseSync === null ? describe.skip : describe;

// A database exactly as production is today (every migration BEFORE 0084)
// holding the live rows. `tweak` changes the copy before the switch-over.
function liveCopy(tweak?: (sdb: SqliteDb) => void): { sdb: SqliteDb; env: Env } {
  const sdb = new (DatabaseSync as DatabaseSyncCtor)(":memory:");
  runSql(
    sdb,
    "CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT, domain TEXT, vertical_slug TEXT, status TEXT, content_version INTEGER DEFAULT 1, settings_version INTEGER DEFAULT 1);" +
      "CREATE TABLE domains (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, status TEXT);" +
      "CREATE TABLE articles (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, title TEXT, seo_title TEXT);" +
      "CREATE TABLE verticals (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT, name TEXT);" +
      "CREATE TABLE cache_purge_log (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT, hostname TEXT, action TEXT NOT NULL, status TEXT NOT NULL, dry_run INTEGER NOT NULL DEFAULT 1, allow_route_mutation INTEGER NOT NULL DEFAULT 0, payload TEXT, response TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()));" +
      "CREATE TABLE media (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT);",
  );
  for (const f of readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 36 && f < SWITCH_OVER).sort()) {
    runSql(sdb, readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  for (const o of LIVE_OFFERS) {
    const host = o.offer_name.toLowerCase().replace(/[^a-z]+/g, "");
    sdb
      .prepare(
        `INSERT INTO leadgen_offers
           (id, public_id, offer_name, provider, activity, vertical, conversion_tracking_method, offer_type,
            calls_provider_api, bid_source, request_execution_mode, static_bid_value, static_bid_currency,
            static_fallback_banner_url, banner_url_template, status)
         VALUES (?, ?, ?, ?, 'quote_funnel', 'business_loans', 's2s_postback', 'cpl', 0, 'static', 'server', ?, 'USD', ?, ?, 'active')`,
      )
      .run(o.id, o.public_id, o.offer_name, o.offer_name, 100 + o.id, `https://${host}.example/apply`, `https://${host}.example/apply?sub={click_id}`);
    sdb.prepare("INSERT INTO leadgen_offer_placements (id, public_id, offer_id, placement_id, is_default) VALUES (?, ?, ?, ?, 1)").run(o.id, `lgpl_${o.public_id.slice(4)}`, o.id, `plc-${o.id}`);
  }
  for (const a of LIVE_AUCTIONS) {
    sdb
      .prepare(
        `INSERT INTO leadgen_auctions
           (id, public_id, auction_name, auction_type, winner_logic, floor_type, floor_value, multi_offer,
            surface_static_bid_offers, banner_slots_count, max_carriers_per_offer, max_total_carriers,
            backfill, backfill_trigger, remove_clicked_offers, removal_scope, timeout_ms, carrier_normalization_version,
            status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        a.id, a.public_id, a.auction_name, a.auction_type, a.winner_logic, a.floor_type, a.floor_value, a.multi_offer,
        a.surface_static_bid_offers, a.banner_slots_count, a.max_carriers_per_offer, a.max_total_carriers,
        a.backfill, a.backfill_trigger, a.remove_clicked_offers, a.removal_scope, a.timeout_ms, a.carrier_normalization_version,
        a.status, a.created_at, a.updated_at,
      );
  }
  for (const ao of LIVE_AUCTION_OFFERS) {
    sdb.prepare("INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id, static_order, static_bid_override, enabled) VALUES (?, ?, ?, NULL, NULL, ?)").run(ao.auction_id, ao.offer_id, ao.offer_id, ao.enabled);
  }
  for (const r of LIVE_RULES) {
    const cols = Object.keys(r);
    sdb.prepare(`INSERT INTO leadgen_auction_rules (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => r[c] ?? null));
  }
  tweak?.(sdb);
  const env = {
    DB: d1FromSqlite(sdb),
    CACHE: {} as KVNamespace,
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app",
    ADMIN_BASE_URL: "https://cms.kodigital.app",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    DEV_BYPASS_AUTH: "true",
  } as unknown as Env;
  return { sdb, env };
}

function switchOver(sdb: SqliteDb): void {
  runSql(sdb, readFileSync(join(MIGRATIONS_DIR, SWITCH_OVER), "utf8"));
}

interface SimResult {
  status: string;
  waterfall: { rule_id: string; conditions_matched: boolean; served_tier: number | null } | null;
  bucket: { matched: boolean; bucket_name: string | null; share_name: string | null; source: string | null } | null;
  offers_excluded: Array<{ offer_id: string; reason: string }>;
  banners: Array<{ offer_public_id: string }>;
}

// The Offer path a visitor gets: which waterfall ran (if one did) and which
// Offers they were shown / which were hidden and why.
function path(r: SimResult): unknown {
  const ran = r.waterfall !== null && r.waterfall.conditions_matched ? { rule: r.waterfall.rule_id, tier: r.waterfall.served_tier } : null;
  return {
    status: r.status,
    waterfall: ran,
    shown: [...new Set(r.banners.map((b) => b.offer_public_id))].sort(),
    hidden: r.offers_excluded.map((e) => `${e.offer_id}:${e.reason}`).sort(),
  };
}

async function simulate(env: Env, auction: string, answers: Record<string, string>, force: Record<string, string>): Promise<SimResult> {
  const res = await admin.request(
    `/api/admin/leadgen/auctions/${auction}/simulate`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sample_answers: answers, funnel_variant_id: "none", ...force }) },
    env,
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return (await res.json()) as SimResult;
}

const NAMES: Record<string, string> = Object.fromEntries(LIVE_OFFERS.map((o) => [o.public_id, o.offer_name]));

describeDb("F27 switch-over on a copy of the two live Business Loans Auctions", () => {
  it("shows neither Honest nor AmOne at 0% when the visitor's Bucket excludes both offers with Split shares", async () => {
    const { sdb, env } = liveCopy();
    try {
      switchOver(sdb);
      registerDynWinnerLogic(splitWinnerLogic);
      const [fundera, amOne, fora, honest] = LIVE_OFFERS;
      const setBid = sdb.prepare("UPDATE leadgen_offers SET static_bid_value = ? WHERE id = ?");
      setBid.run(30, amOne.id);
      setBid.run(212, honest.id);

      async function visit() {
        const auction = (await resolveAuctionRow(env.DB, AUCTION.B))!;
        const result = await runAuction(env, {
          resolved: makeResolved(), bundle: await loadAuctionBundle(env.DB, auction, null), environment: "production",
          binding: NO_BINDING, session_id: "unqualified", raw_answers: {}, clicked: [],
          normalizedAnswersOverride: FAILS["revenue under $30k"],
        }, { dryRun: true });
        expect(result.explain.bucket).toMatchObject({ share_id: SHARES.B.not });
        return { status: result.status, winner: result.explain.winner, cards: result.banners.map(b => [b.offer_public_id, b.slot, b.source, b.bid]) };
      }
      const ordinary = await visit();
      expect(ordinary).toEqual({
        status: "ok", winner: null, cards: [[honest.public_id, 1, "static_bid", 212], [amOne.public_id, 2, "static_bid", 30]],
      });
      const weights = { [fundera.public_id]: 50, [fora.public_id]: 50, [amOne.public_id]: 0, [honest.public_id]: 0 };
      sdb.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ?, dyn_settings_json = ? WHERE public_id = ?")
        .run(SPLIT_LOGIC_KEY, JSON.stringify(weights), AUCTION.B);
      expect(await visit()).toEqual({ status: "no_bid", winner: null, cards: [] });
    } finally {
      __resetDynamicRegistryForTests();
      sdb.close();
    }
  });

  it("splits only between the eligible static offers in the visitor's Business Loans share", async () => {
    const { sdb, env } = liveCopy();
    try {
      // Existing auction suites run with automatic dynamic lane registration disabled.
      registerDynWinnerLogic(splitWinnerLogic);
      switchOver(sdb);
      const [fundera, amOne, fora, honest] = LIVE_OFFERS;
      const weights = { [fundera.public_id]: 100, [amOne.public_id]: 25, [fora.public_id]: 100, [honest.public_id]: 75 };
      sdb.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ?, dyn_settings_json = ? WHERE public_id = ?")
        .run(SPLIT_LOGIC_KEY, JSON.stringify(weights), AUCTION.B);
      const auction = (await resolveAuctionRow(env.DB, AUCTION.B))!;
      const bundle = await loadAuctionBundle(env.DB, auction, null);
      async function pick(visitor: string, session: string, first: string, second: string) {
        const result = await runAuction(env, {
          resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING, session_id: session,
          traffic_visitor_key: visitor, normalizedAnswersOverride: FAILS["revenue under $30k"], raw_answers: {}, clicked: [],
        }, { dryRun: true });
        expect(result.explain.bucket).toMatchObject({ share_id: SHARES.B.not });
        expect(result.explain.winner).toMatchObject({ offer_id: first, dyn_winner_logic: SPLIT_LOGIC_KEY });
        expect(result.banners.map(b => [b.offer_public_id, b.slot, b.source]))
          .toEqual([[first, 1, "winner"], [second, 2, "static_bid"]]);
      }
      const visitors = Array.from({ length: 100 }, (_, i) => "visitor-" + i);
      const firstQuarter = visitors.find(key => trafficBucket("lgsplit", key) < 2500)!;
      const other = visitors.find(key => trafficBucket("lgsplit", key) >= 2500)!;
      await pick(firstQuarter, "session-1", amOne.public_id, honest.public_id);
      await pick(firstQuarter, "returning-session", amOne.public_id, honest.public_id);
      await pick(other, "session-2", honest.public_id, amOne.public_id);
    } finally {
      __resetDynamicRegistryForTests();
      sdb.close();
    }
  });

  it.each([
    ["Qualified", PASS, "572c6afbf7b39449579b48c973baeb634d1373c3c5acbafecd8c51353139f59b"],
    ["Not qualified", FAILS["revenue under $30k"]!, "05285e1245843a2f265a6727fd8f9d356604593f0b8bd551a5ab3a03df2530d5"],
  ] as const)("preserves the complete null-logic %s Buckets result byte for byte", async (name, answers, digest) => {
    const { sdb, env } = liveCopy();
    try {
      switchOver(sdb);
      const auction = (await resolveAuctionRow(env.DB, AUCTION.B))!;
      expect(auction.dyn_winner_logic).toBeNull();
      const visitorKey = "business-loans-visitor";
      const bundle = await loadAuctionBundle(env.DB, auction, null, { visitorKey });
      let nextId = 0;
      const result = await runAuction(env, {
        resolved: makeResolved(), bundle, environment: "production", binding: NO_BINDING, session_id: visitorKey,
        raw_answers: {}, normalizedAnswersOverride: answers, clicked: [], now: Date.UTC(2026, 11, 7),
        mintId: () => String(++nextId).padStart(26, "0"),
      }, { dryRun: true });
      expect(result.explain.bucket).toMatchObject({ bucket_name: name, source: "turns" });
      expect(result.explain.winner).toBeNull();
      expect(result.banners.length).toBeGreaterThan(0);
      // SHA-256 of the entire serialized runAuction result on 5b7051d2, including HTML, events and log rows.
      expect(createHash("sha256").update(JSON.stringify(result)).digest("hex")).toBe(digest);
    } finally {
      sdb.close();
    }
  });

  it("every rule is accounted for: two Buckets per Auction, the rules moved into the right shares, no other rule value changed", () => {
    const { sdb } = liveCopy();
    const before = sdb.prepare("SELECT * FROM leadgen_auction_rules ORDER BY id").all() as Array<Record<string, unknown>>;
    const auctionsBefore = sdb.prepare("SELECT * FROM leadgen_auctions ORDER BY id").all();
    switchOver(sdb);

    const after = sdb.prepare("SELECT * FROM leadgen_auction_rules ORDER BY id").all() as Array<Record<string, unknown>>;
    expect(after.map(({ share_id: _s, ...rest }) => rest)).toEqual(before);
    const shareOf = new Map(
      (sdb.prepare("SELECT id, public_id FROM leadgen_auction_bucket_shares").all() as Array<{ id: number; public_id: string }>).map((s) => [s.id, s.public_id]),
    );
    const placed = Object.fromEntries(after.map((r) => [r["public_id"] as string, shareOf.get(r["share_id"] as number)]));
    expect(placed).toEqual({
      [W.A.fundera]: SHARES.A.fundera,
      [W.A.fora]: SHARES.A.fora,
      lgar_01M7PRRH3VJBFJE6X1J2SNSCJJ: SHARES.A.not,
      lgar_01M7PRTABEGHBBYJGYK002JM1S: SHARES.A.not,
      [W.B.fundera]: SHARES.B.fundera,
      [W.B.fora]: SHARES.B.fora,
      lgar_01M7MQ003B6Q26GWEZP2YM699C: SHARES.B.not,
      lgar_01M7MQ1HGBDCBCP38YDKKBRFNH: SHARES.B.not,
    });
    expect(after).toHaveLength(LIVE_RULES.length); // 8 rules in, 8 rules placed

    const buckets = sdb
      .prepare(
        `SELECT a.public_id AS auction, b.public_id, b.name, b.position, b.enabled, b.revision, b.conditions_json,
                (SELECT group_concat(s.name || ':' || s.share_pct, ' | ') FROM leadgen_auction_bucket_shares s WHERE s.bucket_id = b.id ORDER BY s.position) AS shares
           FROM leadgen_auction_buckets b JOIN leadgen_auctions a ON a.id = b.auction_id ORDER BY a.id, b.position`,
      )
      .all() as Array<Record<string, unknown>>;
    const w1 = (id: string) => (before.find((r) => r["public_id"] === id) as Record<string, unknown>)["conditions_json"];
    expect(buckets).toEqual([
      { auction: AUCTION.A, public_id: BUCKETS.A.qualified, name: "Qualified", position: 1, enabled: 1, revision: 1, conditions_json: w1(W.A.fundera), shares: "Fundera first:50.0 | Fora first:50.0" },
      { auction: AUCTION.A, public_id: BUCKETS.A.not, name: "Not qualified", position: 2, enabled: 1, revision: 1, conditions_json: '{"groups":[]}', shares: "Not qualified:100.0" },
      { auction: AUCTION.B, public_id: BUCKETS.B.qualified, name: "Qualified", position: 1, enabled: 1, revision: 1, conditions_json: w1(W.B.fundera), shares: "Fundera first:50.0 | Fora first:50.0" },
      { auction: AUCTION.B, public_id: BUCKETS.B.not, name: "Not qualified", position: 2, enabled: 1, revision: 1, conditions_json: '{"groups":[]}', shares: "Not qualified:100.0" },
    ]);
    // the switch-over never touches the Auction rows (cache guard)
    expect(sdb.prepare("SELECT * FROM leadgen_auctions ORDER BY id").all()).toEqual(auctionsBefore);
  });

  for (const key of ["A", "B"] as const) {
    it(`Auction ${key}: the Simulator gives the same Offer path as before, for qualified answers (both paths) and for each failed condition`, async () => {
      const { sdb, env } = liveCopy();
      const auction = AUCTION[key];
      const beforeFundera = path(await simulate(env, auction, PASS, { waterfall: W[key].fundera }));
      const beforeFora = path(await simulate(env, auction, PASS, { waterfall: W[key].fora }));
      const beforeFails: Record<string, unknown> = {};
      for (const [why, answers] of Object.entries(FAILS)) beforeFails[why] = path(await simulate(env, auction, answers, { waterfall: "auto" }));
      // what the paths are today, in words: the Fundera path shows Fundera, the Fora path Fora; a visitor who fails one condition is never shown either
      expect((beforeFundera as { shown: string[] }).shown.map((id) => NAMES[id])).toEqual(["Fundera - Tier 1"]);
      expect((beforeFora as { shown: string[] }).shown.map((id) => NAMES[id])).toEqual(["Fora - Tier 3"]);
      for (const p of Object.values(beforeFails)) {
        const names = (p as { shown: string[] }).shown.map((id) => NAMES[id]);
        expect(names).not.toContain("Fundera - Tier 1");
        expect(names).not.toContain("Fora - Tier 3");
        expect(names.length).toBeGreaterThan(0);
      }

      switchOver(sdb);

      const fundera = await simulate(env, auction, PASS, { share_id: SHARES[key].fundera });
      expect(fundera.bucket).toMatchObject({ matched: true, bucket_name: "Qualified", share_name: "Fundera first", source: "forced" });
      expect(path(fundera)).toEqual(beforeFundera);
      const fora = await simulate(env, auction, PASS, { share_id: SHARES[key].fora });
      expect(fora.bucket).toMatchObject({ share_name: "Fora first" });
      expect(path(fora)).toEqual(beforeFora);
      // unforced, a qualified visitor lands on one of the two same paths
      const auto = await simulate(env, auction, PASS, {});
      expect(auto.bucket).toMatchObject({ matched: true, bucket_name: "Qualified", source: "turns" });
      expect([beforeFundera, beforeFora]).toContainEqual(path(auto));
      for (const [why, answers] of Object.entries(FAILS)) {
        const r = await simulate(env, auction, answers, {});
        expect(r.bucket, why).toMatchObject({ matched: true, bucket_name: "Not qualified", share_name: "Not qualified" });
        expect(path(r), why).toEqual(beforeFails[why]);
      }
    });
  }

  it("all or nothing: an Auction whose rules changed since the check is left exactly as it is; the other still switches", () => {
    const { sdb } = liveCopy((db) => {
      db.prepare(
        "INSERT INTO leadgen_auction_rules (public_id, auction_id, rule_level, target_offer_id, action, conditions_json, conditions_hash, strictly_override, priority, enabled) VALUES ('lgar_01M9ZZZZZZZZZZZZZZZZZZZZZZ', 5, 'offer', 10, 'exclude', '{\"groups\":[]}', 'x', 0, 9, 1)",
      ).run();
    });
    switchOver(sdb);
    const per = sdb.prepare("SELECT auction_id, COUNT(*) AS n FROM leadgen_auction_buckets GROUP BY auction_id ORDER BY auction_id").all();
    expect(per).toEqual([{ auction_id: 3, n: 2 }]);
    expect(sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules WHERE auction_id = 5 AND share_id IS NOT NULL").get()).toEqual({ n: 0 });
    expect(sdb.prepare("SELECT COUNT(*) AS n FROM leadgen_auction_rules WHERE auction_id = 3 AND share_id IS NULL").get()).toEqual({ n: 0 });
  });

  it("all or nothing: a turned-off rule, or waterfalls whose conditions no longer agree, stop the switch-over for that Auction", () => {
    const off = liveCopy((db) => db.prepare("UPDATE leadgen_auction_rules SET enabled = 0 WHERE public_id = 'lgar_01M7PRRH3VJBFJE6X1J2SNSCJJ'").run());
    switchOver(off.sdb);
    expect(off.sdb.prepare("SELECT auction_id FROM leadgen_auction_buckets GROUP BY auction_id").all()).toEqual([{ auction_id: 5 }]);

    const split = liveCopy((db) => db.prepare(`UPDATE leadgen_auction_rules SET conditions_hash = 'changed' WHERE public_id = '${W.B.fora}'`).run());
    switchOver(split.sdb);
    expect(split.sdb.prepare("SELECT auction_id FROM leadgen_auction_buckets GROUP BY auction_id").all()).toEqual([{ auction_id: 3 }]);
  });
});
