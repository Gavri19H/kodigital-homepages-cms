// #11 B1: migration 0097 (share settings, click choice, "Everyone else",
// rules clean-up, auction type from offers). Built the way the other
// migration tests build a D1-like database: node:sqlite, every migration in
// filename order. 0097 is applied with a plain exec (no wrapping transaction),
// so the guard tests also prove the guards run before any change; on D1 a
// failing migration file is rolled back whole as well.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { conditionsHash } from "../src/leadgen/auction-rules";

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const FILE = "0097_leadgen_auction_share_settings.sql";
const all = readdirSync(migrationsDir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const before0097 = all.filter((f) => Number.parseInt(f, 10) < 97);
const sql = readFileSync(join(migrationsDir, FILE), "utf8");
// B1.8: "the migration's statements" without the one-time ADD COLUMNs.
const dataSql = sql.replace(/^ALTER TABLE .*;$/gm, "");

const sqlite = process.getBuiltinModule?.("node:sqlite") as typeof import("node:sqlite") | undefined;

const TOUCHED = [
  "leadgen_auctions",
  "leadgen_auction_offers",
  "leadgen_auction_banners",
  "leadgen_auction_buckets",
  "leadgen_auction_bucket_shares",
  "leadgen_auction_rules",
  "leadgen_auction_share_turns",
  "leadgen_offers",
  "leadgen_funnel_variants",
  "leadgen_funnel_rules",
];

const NEW_SHARE_COLUMNS = [
  "timeout_ms",
  "winner_logic",
  "floor_type",
  "floor_value",
  "floor_counts",
  "mixed_payout_warn",
  "multi_offer",
  "surface_static_bid_offers",
  "show_at_most",
  "per_offer_at_most",
  "backfill",
  "backfill_trigger",
  "backfill_source_offer_id",
] as const;

const EMPTY_HASH = conditionsHash({ groups: [] });
const QUALIFIED = JSON.stringify({
  groups: [
    { field: "time_in_business", op: "in", values: ["1_2", "2_plus"] },
    { field: "monthly_revenue", op: "gte", value: 10000 },
    { field: "credit_score", op: "gte", value: 600 },
  ],
});

type Row = Record<string, unknown>;

describe.skipIf(!sqlite)("0097 leadgen auction share settings", () => {
  let db: DatabaseSync;

  const run = (text: string, ...params: (string | number | null)[]) => db.prepare(text).run(...params);
  const rows = (text: string, ...params: (string | number | null)[]) => db.prepare(text).all(...params) as Row[];
  const one = (text: string, ...params: (string | number | null)[]) => db.prepare(text).get(...params) as Row;

  function checksum(): Record<string, { count: number; sha: string }> {
    const out: Record<string, { count: number; sha: string }> = {};
    for (const t of TOUCHED) {
      const schema = (one("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", t)?.sql ?? "") as string;
      const data = rows(`SELECT * FROM ${t} ORDER BY rowid`);
      out[t] = {
        count: data.length,
        sha: createHash("sha256").update(schema).update(JSON.stringify(data)).digest("hex"),
      };
    }
    return out;
  }

  // ---- seeding (real columns, FKs on) ----------------------------------------
  function offer(id: number, callsApi: 0 | 1, status: "active" | "paused" | "archived" = "active"): void {
    run(
      `INSERT INTO leadgen_offers (id, public_id, offer_name, activity, vertical, conversion_tracking_method, offer_type, calls_provider_api, status)
       VALUES (?, ?, ?, 'quote_funnel', 'insurance', 's2s_postback', 'cpc', ?, ?)`,
      id, `lgo_T${id}`, `Offer ${id}`, callsApi, status,
    );
    run("INSERT INTO leadgen_offer_placements (id, public_id, offer_id, placement_id) VALUES (?, ?, ?, 'default')", id, `lgpl_T${id}`, id);
  }
  function auction(id: number, type: "static" | "dynamic", extra: Row = {}): void {
    const cols = ["id", "public_id", "auction_name", "auction_type", ...Object.keys(extra)];
    const vals = [id, `lga_T${id}`, `Auction ${id}`, type, ...Object.values(extra)] as (string | number | null)[];
    run(`INSERT INTO leadgen_auctions (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...vals);
  }
  function attach(auctionId: number, offerId: number): void {
    run("INSERT INTO leadgen_auction_offers (auction_id, offer_placement_id, offer_id) VALUES (?, ?, ?)", auctionId, offerId, offerId);
  }
  function bucket(id: number, auctionId: number, name: string, conditions: string, position: number, extra: Row = {}): void {
    const cols = ["id", "public_id", "auction_id", "name", "conditions_json", "conditions_hash", "position", "created_at", "updated_at", ...Object.keys(extra)];
    const hash = conditions === '{"groups":[]}' ? "" : "ae3fe2d9";
    const vals = [id, `lgab_T${id}`, auctionId, name, conditions, hash, position, 1796644353, 1796644353, ...Object.values(extra)] as (string | number | null)[];
    run(`INSERT INTO leadgen_auction_buckets (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...vals);
  }
  function share(id: number, bucketId: number, name: string, pct: number, position: number, deletedAt: number | null = null): void {
    run(
      "INSERT INTO leadgen_auction_bucket_shares (id, public_id, bucket_id, name, share_pct, position, deleted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1796644353)",
      id, `lgas_T${id}`, bucketId, name, pct, position, deletedAt,
    );
  }
  function rule(id: number, auctionId: number, r: Row): void {
    const base: Row = {
      id, public_id: `lgar_T${id}`, auction_id: auctionId, rule_level: "offer", target_offer_id: null, action: "exclude",
      conditions_json: '{"groups":[]}', conditions_hash: "", priority: id, created_at: 1792693512, ...r,
    };
    const cols = Object.keys(base);
    run(`INSERT INTO leadgen_auction_rules (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...(Object.values(base) as (string | number | null)[]));
  }
  function funnelWithRedirect(n: number, auctionId: number, showSeconds: number | null): void {
    run("INSERT OR IGNORE INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, 'lgq_T1', 'Q', 'quote_funnel', '[]')");
    run("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (?, ?, 1, ?)", n, `lgf_T${n}`, `Funnel ${n}`);
    run("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, auction_id) VALUES (?, ?, ?, ?)", n, `lgn_T${n}`, n, auctionId);
    run(
      `INSERT INTO leadgen_funnel_rules (public_id, variant_id, rule_type, conditions_json, conditions_hash, target_offer_id, redirect_pct, redirect_show_seconds)
       VALUES (?, ?, 'redirect_direct_offer', '{"groups":[]}', '', 5, 100, ?)`,
      `lgfr_T${n}`, n, showSeconds,
    );
  }

  // The 16 Dec live shape: 8 Auctions without a Bucket (1, 2, 4, 6, 7, 8, 9,
  // 10) and the two Business loans Auctions (3, 5) with "Qualified" (two 50/50
  // waterfall shares) and "Not qualified" (no conditions, the two hide rules).
  function seedLive(): void {
    for (const [id, api, status] of [
      [2, 1, "active"], [5, 1, "active"], [7, 1, "active"], [8, 1, "active"], [9, 1, "active"], [10, 1, "active"],
      [12, 1, "paused"], [13, 0, "active"], [14, 0, "active"], [16, 1, "active"],
    ] as const) offer(id, api, status);
    const live = { remove_clicked_offers: 1 };
    auction(1, "dynamic", { ...live, multi_offer: "enabled_unique" });
    auction(2, "dynamic", live);
    auction(3, "dynamic", { ...live, max_carriers_per_offer: 1 });
    auction(4, "dynamic", live);
    auction(5, "static", { ...live, max_carriers_per_offer: 1, timeout_ms: 3000 });
    auction(6, "dynamic", { ...live, multi_offer: "enabled" });
    auction(7, "dynamic", { ...live, multi_offer: "enabled_unique" });
    auction(8, "static", { remove_clicked_offers: 0 });
    auction(9, "static", live);
    auction(10, "dynamic", live);
    for (const [a, o] of [[1, 7], [1, 8], [2, 2], [3, 5], [3, 13], [3, 14], [4, 9], [5, 5], [5, 10], [5, 13], [5, 14], [6, 12], [7, 2], [7, 16], [10, 16]]) {
      attach(a as number, o as number);
    }
    run("UPDATE leadgen_auction_offers SET static_bid_override = 213 WHERE auction_id = 5 AND offer_id = 10");
    // Business loans: exact live ids, positions and revisions.
    bucket(1, 3, "Qualified", QUALIFIED, 1);
    bucket(2, 3, "Not qualified", '{"groups":[]}', 2);
    bucket(3, 5, "Qualified", QUALIFIED, 1);
    bucket(4, 5, "Not qualified", '{"groups":[]}', 2);
    share(1, 1, "Fundera first", 50, 1);
    share(2, 1, "Fora first", 50, 2);
    share(3, 2, "Not qualified", 100, 1);
    share(4, 3, "Fundera first", 50, 1);
    share(5, 3, "Fora first", 50, 2);
    share(6, 4, "Not qualified", 100, 1);
    const tiers = '{"tiers":[{"offer_ids":[13]},{"offer_ids":[5]},{"offer_ids":[14]}]}';
    rule(12, 3, { action: "waterfall", priority: 1, traffic_share_pct: 50, tiers_json: tiers, conditions_json: QUALIFIED, share_id: 1 });
    rule(13, 3, { action: "waterfall", priority: 2, traffic_share_pct: 50, tiers_json: tiers, conditions_json: QUALIFIED, share_id: 2 });
    rule(20, 3, { target_offer_id: 5, priority: 3, share_id: 3 });
    rule(21, 3, { target_offer_id: 13, priority: 4, share_id: 3 });
    rule(14, 5, { action: "waterfall", priority: 1, traffic_share_pct: 50, tiers_json: tiers, conditions_json: QUALIFIED, share_id: 4 });
    rule(15, 5, { action: "waterfall", priority: 2, traffic_share_pct: 50, tiers_json: tiers, conditions_json: QUALIFIED, share_id: 5 });
    rule(18, 5, { target_offer_id: 5, priority: 4, share_id: 6 });
    rule(19, 5, { target_offer_id: 13, priority: 5, share_id: 6 });
    // Live turn counts that must survive.
    for (const [s, v] of [[1, 41], [2, 40], [3, 77], [4, 12], [5, 13], [6, 30]]) {
      run("INSERT INTO leadgen_auction_share_turns (share_id, bucket_revision, visitors) VALUES (?, 1, ?)", s as number, v as number);
    }
    // "After the offer is shown" on both Business loans funnels (q13), remove on.
    funnelWithRedirect(15, 3, 5);
    funnelWithRedirect(30, 5, 5);
  }

  beforeEach(() => {
    db = new sqlite!.DatabaseSync(":memory:");
    for (const f of before0097) db.exec(readFileSync(join(migrationsDir, f), "utf8"));
  });
  afterEach(() => db.close());

  // ---- B1.1 / B1.2 -----------------------------------------------------------
  it("B1.1 allow: a fresh database migrates clean, every share column NOT NULL with today's create default", () => {
    db.exec(sql);
    for (const f of all.filter((name) => Number.parseInt(name, 10) > 97)) db.exec(readFileSync(join(migrationsDir, f), "utf8"));
    const cols = new Map(rows("SELECT name, \"notnull\" AS nn, dflt_value AS d FROM pragma_table_info('leadgen_auction_bucket_shares')").map((c) => [c.name, c]));
    expect(Object.fromEntries(NEW_SHARE_COLUMNS.map((c) => [c, [cols.get(c)?.nn, cols.get(c)?.d]]))).toEqual({
      timeout_ms: [1, "2500"],
      winner_logic: [1, "'highest_bid'"],
      floor_type: [1, "'percentage_of_max'"],
      floor_value: [1, "10"],
      floor_counts: [1, "'all'"],
      mixed_payout_warn: [1, "1"],
      multi_offer: [1, "'disabled'"],
      surface_static_bid_offers: [1, "1"],
      show_at_most: [1, "5"],
      per_offer_at_most: [1, "3"],
      backfill: [1, "'disabled'"],
      backfill_trigger: [1, "'on_slot_exhaustion'"],
      backfill_source_offer_id: [0, null],
    });
    expect(rows("SELECT name FROM sqlite_master WHERE name LIKE '%m0097%'")).toEqual([]);
  });

  it("B1.1 refuse: a share with show_at_most or per_offer_at_most below 0, or an unknown floor_counts, is refused; 0 (No limit) is allowed", () => {
    db.exec(sql);
    auction(1, "static");
    bucket(1, 1, "B", '{"groups":[]}', 1);
    const insert = (col: string, value: string | number) =>
      run(`INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, ${col}) VALUES (?, 1, 'S', 100, ?)`, `lgas_${col}${value}`, value);
    expect(() => insert("show_at_most", -1)).toThrow(/CHECK constraint failed/);
    expect(() => insert("per_offer_at_most", -1)).toThrow(/CHECK constraint failed/);
    expect(() => insert("floor_counts", "some")).toThrow(/CHECK constraint failed/);
    insert("show_at_most", 0);
    insert("per_offer_at_most", 0);
    insert("floor_counts", "bidding");
    expect(one("SELECT COUNT(*) AS n FROM leadgen_auction_bucket_shares").n).toBe(3);
  });

  it("B1.2 click_behavior: the default is keep, new_tab_hide is allowed, 'other' is refused", () => {
    auction(1, "static");
    db.exec(sql);
    auction(2, "static");
    expect(rows("SELECT click_behavior FROM leadgen_auctions ORDER BY id").map((r) => r.click_behavior)).toEqual(["keep", "keep"]);
    run("UPDATE leadgen_auctions SET click_behavior = 'new_tab_hide' WHERE id = 2");
    expect(() => run("UPDATE leadgen_auctions SET click_behavior = 'other' WHERE id = 1")).toThrow(/CHECK constraint failed/);
    expect(() => auction(3, "static", { click_behavior: "other" })).toThrow(/CHECK constraint failed/);
  });

  // ---- B1.3 guards ---------------------------------------------------------------
  const guardCases: Array<[string, RegExp, () => void]> = [
    ["(a) banner_slots_count 0", /m0097_guard_a_card_counts_below_1/, () => run("UPDATE leadgen_auctions SET banner_slots_count = 0 WHERE id = 9")],
    ["(a) max_total_carriers 0", /m0097_guard_a_card_counts_below_1/, () => run("UPDATE leadgen_auctions SET max_total_carriers = 0 WHERE id = 4")],
    ["(a) max_carriers_per_offer 0", /m0097_guard_a_card_counts_below_1/, () => run("UPDATE leadgen_auctions SET max_carriers_per_offer = 0 WHERE id = 3")],
    ["(b) a hand-made card", /m0097_guard_b_manual_cards/, () => run("INSERT INTO leadgen_auction_banners (auction_id, mode, field_map_json) VALUES (8, 'manual', '{}')")],
    ["(c) After the offer is shown with remove off", /m0097_guard_c_after_shown_without_remove/, () => funnelWithRedirect(40, 8, 5)],
    ["(d) waterfall % on an Auction without a Bucket", /m0097_guard_d_waterfall_pct_without_bucket/, () =>
      rule(50, 7, { action: "waterfall", traffic_share_pct: 50, tiers_json: '{"tiers":[{"offer_ids":[2]}]}' })],
    ["(d) waterfall % on an Auction whose only Bucket is deleted", /m0097_guard_d_waterfall_pct_without_bucket/, () => {
      bucket(60, 7, "Old", '{"groups":[]}', 1, { deleted_at: 1796000000 });
      rule(50, 7, { action: "waterfall", traffic_share_pct: 50, tiers_json: '{"tiers":[{"offer_ids":[2]}]}' });
    }],
  ];

  it.each(guardCases)("B1.3 refuse %s: the migration stops and every touched table is unchanged", (_name, message, breakIt) => {
    seedLive();
    breakIt();
    const before = checksum();
    expect(() => db.exec(sql)).toThrow(message);
    expect(checksum()).toEqual(before);
    expect(rows("SELECT name FROM pragma_table_info('leadgen_auctions') WHERE name = 'click_behavior'")).toEqual([]);
  });

  it("B1.3 allow: near misses of each guard migrate (counts at 1, automatic cards, redirect without seconds on remove off, waterfall % inside a live Bucket)", () => {
    seedLive();
    run("UPDATE leadgen_auctions SET banner_slots_count = 1, max_total_carriers = 1, max_carriers_per_offer = 1 WHERE id = 9");
    run("INSERT INTO leadgen_auction_banners (auction_id, mode, field_map_json) VALUES (8, 'automatic', '{}')");
    funnelWithRedirect(40, 8, null);
    expect(() => db.exec(sql)).not.toThrow();
    expect(rows("SELECT show_at_most, per_offer_at_most FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id WHERE b.auction_id = 9"))
      .toEqual([{ show_at_most: 1, per_offer_at_most: 1 }]);
  });

  // ---- live shape: B1.4, B1.5, B1.6, B1.7 -------------------------------------
  it("live shape: 8 Auctions get Everyone else / Everyone, Business loans keep their Buckets, shares, revisions and turns exactly", () => {
    seedLive();
    const buckets = rows("SELECT * FROM leadgen_auction_buckets ORDER BY id");
    const shares = rows("SELECT * FROM leadgen_auction_bucket_shares ORDER BY id");
    const turns = rows("SELECT * FROM leadgen_auction_share_turns ORDER BY share_id");
    const rules = rows("SELECT * FROM leadgen_auction_rules ORDER BY id");
    db.exec(sql);

    // Business loans: every Bucket column byte-equal (ids, positions, revisions, updated_at).
    expect(rows("SELECT * FROM leadgen_auction_buckets WHERE id <= 4 ORDER BY id")).toEqual(buckets);
    const oldShares = rows(`SELECT ${Object.keys(shares[0]!).join(", ")} FROM leadgen_auction_bucket_shares WHERE id <= 6 ORDER BY id`);
    expect(oldShares).toEqual(shares);
    expect(rows("SELECT * FROM leadgen_auction_share_turns ORDER BY share_id")).toEqual(turns);
    expect(rows("SELECT COUNT(*) AS n FROM leadgen_auction_buckets WHERE auction_id IN (3, 5)")).toEqual([{ n: 4 }]);

    const added = rows(
      `SELECT b.auction_id, b.public_id AS bp, b.name, b.conditions_json, b.conditions_hash, b.position, b.enabled, b.revision, b.deleted_at,
              s.public_id AS sp, s.name AS share_name, s.share_pct, s.position AS share_position, s.deleted_at AS share_deleted
         FROM leadgen_auction_buckets b JOIN leadgen_auction_bucket_shares s ON s.bucket_id = b.id
        WHERE b.id > 4 ORDER BY b.auction_id`,
    );
    expect(added.map((r) => r.auction_id)).toEqual([1, 2, 4, 6, 7, 8, 9, 10]);
    for (const r of added) {
      expect(r).toMatchObject({
        name: "Everyone else", conditions_json: '{"groups":[]}', conditions_hash: EMPTY_HASH, position: 1, enabled: 1,
        revision: 1, deleted_at: null, share_name: "Everyone", share_pct: 100, share_position: 1, share_deleted: null,
      });
      expect(r.bp).toMatch(/^lgab_[0-9A-F]{26}$/);
      expect(r.sp).toMatch(/^lgas_[0-9A-F]{26}$/);
    }
    expect(new Set(added.map((r) => r.bp)).size).toBe(8);
    expect(one("SELECT COUNT(*) AS n FROM leadgen_auction_bucket_shares").n).toBe(6 + 8);

    // B1.6: rules keep every value except the ignored waterfall % inside a share.
    expect(rows("SELECT * FROM leadgen_auction_rules ORDER BY id")).toEqual(
      rules.map((r) => (r.action === "waterfall" ? { ...r, traffic_share_pct: null } : r)),
    );

    // B1.5: every share holds its Auction's values.
    const settings = rows(
      `SELECT b.auction_id, s.timeout_ms, s.show_at_most, s.per_offer_at_most, s.multi_offer, s.winner_logic, s.floor_type,
              s.floor_value, s.floor_counts, s.mixed_payout_warn, s.surface_static_bid_offers, s.backfill, s.backfill_trigger,
              s.backfill_source_offer_id
         FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id ORDER BY s.id`,
    );
    const common = {
      winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 10, floor_counts: "all", mixed_payout_warn: 1,
      surface_static_bid_offers: 1, backfill: "disabled", backfill_trigger: "on_slot_exhaustion", backfill_source_offer_id: null,
    };
    const expected: Record<number, Row> = {
      1: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "enabled_unique" },
      2: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "disabled" },
      3: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 1, multi_offer: "disabled" },
      4: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "disabled" },
      5: { timeout_ms: 3000, show_at_most: 5, per_offer_at_most: 1, multi_offer: "disabled" },
      6: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "enabled" },
      7: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "enabled_unique" },
      8: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "disabled" },
      9: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "disabled" },
      10: { timeout_ms: 2500, show_at_most: 5, per_offer_at_most: 3, multi_offer: "disabled" },
    };
    for (const s of settings) expect(s).toEqual({ auction_id: s.auction_id, ...common, ...expected[s.auction_id as number] });
    // Allow: auction 5's three shares get 3000.
    expect(settings.filter((s) => s.auction_id === 5).map((s) => s.timeout_ms)).toEqual([3000, 3000, 3000]);

    // Every Auction keeps "Keep the page as it is".
    expect(rows("SELECT DISTINCT click_behavior FROM leadgen_auctions")).toEqual([{ click_behavior: "keep" }]);
  });

  it("B1.7: auction 5 changes static to dynamic, auction 6 stays dynamic because its paused offer counts, nobody else changes", () => {
    seedLive();
    const typeOf = () => Object.fromEntries(rows("SELECT id, auction_type FROM leadgen_auctions ORDER BY id").map((r) => [r.id, r.auction_type]));
    const before = typeOf();
    db.exec(sql);
    const after = typeOf();
    expect(after).toEqual({ ...before, 5: "dynamic" });
    expect(before[5]).toBe("static");
    expect(after[6]).toBe("dynamic");
    // Refuse: only offers that never call a partner (or none) stay static.
    expect(after[8]).toBe("static");
    expect(after[9]).toBe("static");
  });

  it("B1.7 refuse: a dynamic Auction whose offers never call a partner becomes static", () => {
    offer(13, 0);
    offer(14, 0);
    auction(1, "dynamic");
    attach(1, 13);
    attach(1, 14);
    db.exec(sql);
    expect(one("SELECT auction_type FROM leadgen_auctions WHERE id = 1").auction_type).toBe("static");
  });

  // ---- B1.4 ------------------------------------------------------------------------
  it("B1.4 allow: a conditioned last Bucket gets Everyone else with no rules, after every live Bucket", () => {
    auction(1, "static");
    bucket(1, 1, "Qualified", QUALIFIED, 1);
    bucket(2, 1, "Paused catch-all", '{"groups":[]}', 2, { enabled: 0 });
    bucket(3, 1, "Catch-all without a live share", '{"groups":[]}', 3);
    bucket(4, 1, "Removed", '{"groups":[]}', 9, { deleted_at: 1796000000 });
    share(1, 1, "A", 100, 1);
    share(2, 2, "B", 100, 1);
    share(3, 3, "C", 100, 1, 1796000000);
    rule(1, 1, { share_id: 1 });
    rule(2, 1, { target_offer_id: null, share_id: null });
    const oldBuckets = rows("SELECT * FROM leadgen_auction_buckets ORDER BY id");
    db.exec(sql);
    expect(rows("SELECT * FROM leadgen_auction_buckets WHERE id <= 4 ORDER BY id")).toEqual(oldBuckets);
    const added = rows("SELECT b.id, b.name, b.position, b.conditions_json, s.id AS share_id, s.name AS share_name, s.share_pct FROM leadgen_auction_buckets b JOIN leadgen_auction_bucket_shares s ON s.bucket_id = b.id WHERE b.id > 4");
    expect(added).toMatchObject([{ name: "Everyone else", position: 4, conditions_json: '{"groups":[]}', share_name: "Everyone", share_pct: 100 }]);
    expect(rows("SELECT COUNT(*) AS n FROM leadgen_auction_rules WHERE share_id = ?", added[0]!.share_id as number)).toEqual([{ n: 0 }]);
    // The Auction-level rule stays where it was (never loaded while Buckets exist).
    expect(rows("SELECT id, share_id FROM leadgen_auction_rules ORDER BY id")).toEqual([{ id: 1, share_id: 1 }, { id: 2, share_id: null }]);
  });

  it("B1.4 refuse: an Auction already ending with a turned-on Bucket with no conditions gets nothing new, even after a conditioned one", () => {
    auction(1, "static");
    bucket(1, 1, "Catch-all", '{"groups":[]}', 1, { revision: 7 });
    bucket(2, 1, "Qualified", QUALIFIED, 2, { enabled: 0 });
    share(1, 1, "A", 100, 1);
    share(2, 2, "B", 100, 1);
    auction(2, "static");
    bucket(3, 2, "Qualified", QUALIFIED, 1, { revision: 4 });
    bucket(4, 2, "Everyone", "{}", 2);
    share(3, 3, "A", 100, 1);
    share(4, 4, "B", 100, 1);
    const oldBuckets = rows("SELECT * FROM leadgen_auction_buckets ORDER BY id");
    db.exec(sql);
    expect(rows("SELECT * FROM leadgen_auction_buckets ORDER BY id")).toEqual(oldBuckets);
    expect(one("SELECT COUNT(*) AS n FROM leadgen_auction_bucket_shares").n).toBe(4);
  });

  it("B1.4: an Auction without a live Bucket moves only its Auction-level rules into the new share", () => {
    offer(5, 1);
    auction(1, "dynamic");
    auction(2, "dynamic");
    attach(1, 5);
    bucket(1, 1, "Removed", QUALIFIED, 1, { deleted_at: 1796000000 });
    share(1, 1, "Removed share", 100, 1, 1796000000);
    rule(1, 1, { target_offer_id: 5 });
    rule(2, 1, { action: "waterfall", tiers_json: '{"tiers":[{"offer_ids":[5]}]}' });
    rule(3, 1, { target_offer_id: 5, share_id: 1 });
    rule(4, 1, { rule_level: "carrier", action: "exclude", carrier_match_json: '{"names":["Acme"]}', enabled: 0 });
    rule(5, 2, { target_offer_id: 5 });
    const before = rows("SELECT * FROM leadgen_auction_rules ORDER BY id");
    db.exec(sql);
    const newShare = (a: number) =>
      one(
        "SELECT s.id FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id WHERE b.auction_id = ? AND b.deleted_at IS NULL",
        a,
      ).id;
    expect(one("SELECT position FROM leadgen_auction_buckets WHERE auction_id = 1 AND deleted_at IS NULL").position).toBe(1);
    expect(rows("SELECT * FROM leadgen_auction_rules ORDER BY id")).toEqual(
      before.map((r) => {
        if (r.id === 3) return r; // a removed share's rule keeps its value and stays ignored
        return { ...r, share_id: newShare(r.auction_id as number) };
      }),
    );
  });

  // ---- B1.5 ------------------------------------------------------------------------
  it("B1.5 refuse: Auction values that differ from the column defaults land in every share (old, new and removed), not the defaults", () => {
    offer(5, 1);
    const custom = {
      timeout_ms: 4100, winner_logic: "average_bid", floor_type: "absolute_bid", floor_value: 2.5, mixed_payout_warn: 0,
      multi_offer: "enabled", surface_static_bid_offers: 0, backfill: "enabled_unique", backfill_trigger: "on_click",
      backfill_source_offer_id: 5, max_carriers_per_offer: 2,
    };
    auction(1, "dynamic", { ...custom, banner_slots_count: 4, max_total_carriers: 7 });
    auction(2, "dynamic", { ...custom, banner_slots_count: 9, max_total_carriers: 6 });
    bucket(1, 1, "Q", QUALIFIED, 1);
    share(1, 1, "A", 60, 1);
    share(2, 1, "B", 40, 2);
    share(3, 1, "Removed", 100, 3, 1796000000);
    db.exec(sql);
    const got = rows(
      `SELECT b.auction_id, ${NEW_SHARE_COLUMNS.map((c) => `s.${c}`).join(", ")}
         FROM leadgen_auction_bucket_shares s JOIN leadgen_auction_buckets b ON b.id = s.bucket_id ORDER BY s.id`,
    );
    const { max_carriers_per_offer, ...copied } = custom;
    expect(got).toEqual([
      ...[1, 1, 1, 1].map((a) => ({ auction_id: a, ...copied, floor_counts: "all", show_at_most: 4, per_offer_at_most: max_carriers_per_offer })),
      { auction_id: 2, ...copied, floor_counts: "all", show_at_most: 6, per_offer_at_most: max_carriers_per_offer },
    ]);
  });

  // ---- B1.6 ------------------------------------------------------------------------
  it("B1.6: lists become Show only / Hide, the % goes only from waterfalls inside a share, company Show only becomes strict", () => {
    offer(5, 1);
    auction(1, "dynamic");
    bucket(1, 1, "All", '{"groups":[]}', 1);
    share(1, 1, "A", 100, 1);
    rule(1, 1, { action: "allow_list", target_offer_id: 5, share_id: 1 });
    rule(2, 1, { action: "block_list", target_offer_id: 5, share_id: 1 });
    rule(3, 1, { action: "waterfall", traffic_share_pct: 40, tiers_json: '{"tiers":[{"offer_ids":[5]}]}', share_id: 1 });
    rule(4, 1, { action: "waterfall", traffic_share_pct: 40, tiers_json: '{"tiers":[{"offer_ids":[5]}]}', share_id: null });
    rule(5, 1, { action: "include_only", target_offer_id: 5, traffic_share_pct: 30, share_id: 1 });
    rule(6, 1, { rule_level: "carrier", action: "include_only", carrier_match_json: '{"names":["Acme"]}', share_id: 1 });
    rule(7, 1, { rule_level: "carrier", action: "exclude", carrier_match_json: '{"names":["Acme"]}', share_id: 1 });
    db.exec(sql);
    expect(rows("SELECT id, action, traffic_share_pct, strictly_override FROM leadgen_auction_rules ORDER BY id")).toEqual([
      { id: 1, action: "include_only", traffic_share_pct: null, strictly_override: 0 },
      { id: 2, action: "exclude", traffic_share_pct: null, strictly_override: 0 },
      { id: 3, action: "waterfall", traffic_share_pct: null, strictly_override: 0 },
      { id: 4, action: "waterfall", traffic_share_pct: 40, strictly_override: 0 },
      { id: 5, action: "include_only", traffic_share_pct: 30, strictly_override: 0 },
      { id: 6, action: "include_only", traffic_share_pct: null, strictly_override: 1 },
      { id: 7, action: "exclude", traffic_share_pct: null, strictly_override: 0 },
    ]);
  });

  // ---- B1.8 ------------------------------------------------------------------------
  it("B1.8: re-running the statements on a migrated live-shaped database changes nothing", () => {
    seedLive();
    db.exec(sql);
    const once = checksum();
    db.exec(dataSql);
    expect(checksum()).toEqual(once);
    expect(dataSql).toContain("_m0097_guard_d");
    expect(dataSql).not.toMatch(/ALTER TABLE/);
    expect(rows("SELECT name FROM sqlite_master WHERE name LIKE '%m0097%'")).toEqual([]);
  });

  it("B1.8: re-running the statements after a conditioned last Bucket and moved rules changes nothing", () => {
    offer(5, 1);
    auction(1, "static");
    bucket(1, 1, "Qualified", QUALIFIED, 1);
    share(1, 1, "A", 100, 1);
    auction(2, "dynamic");
    attach(2, 5);
    rule(1, 2, { target_offer_id: 5 });
    db.exec(sql);
    const once = checksum();
    expect(once["leadgen_auction_buckets"]!.count).toBe(3);
    db.exec(dataSql);
    expect(checksum()).toEqual(once);
  });
});
