-- #11: the auction's levels, rebuilt. Who wins and how many cards show move
-- from the Auction to each Bucket share; one new Auction choice for a click.
--
-- 1. Guards first: the migration stops, with nothing changed, if the database
--    doesn't look like the 16 Dec live read (each guard has its own message).
--    The guards run through a trigger on a scratch table (D1 refuses TEMP
--    objects); a failing D1 migration is rolled back whole, scratch table too.
-- 2. The share settings (NOT NULL, today's create defaults; 0 = "No limit" in
--    both counters) and leadgen_auctions.click_behavior ('keep' for everyone).
-- 3. Every Auction ends with a Bucket that has no conditions:
--    - no live Bucket: "Everyone else" + share "Everyone" 100%, and the
--      Auction-level rules (share_id IS NULL) move into that share;
--    - last turned-on Bucket with a share has conditions: "Everyone else" +
--      "Everyone" 100% with no rules (what that visitor gets today).
--    No existing Bucket is changed, so its revision and turn counts are kept.
-- 4. Rules clean-up (allow/block lists, the ignored % inside a share, company
--    Show only is strict).
-- 5. Every share gets its Auction's values. The old Auction columns keep
--    their values for one release, so a code rollback restores today.
-- 6. auction_type = 'dynamic' when any attached offer (any status) calls a
--    partner, else 'static' (K2).
-- Every insert is guarded, so running the data statements again changes
-- nothing.

-- 1. Guards ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS _m0097_guard (x INTEGER);

-- (a) every card counter is at least 1
CREATE TRIGGER IF NOT EXISTS _m0097_guard_a BEFORE INSERT ON _m0097_guard
WHEN EXISTS (SELECT 1 FROM leadgen_auctions
              WHERE banner_slots_count < 1 OR max_total_carriers < 1 OR max_carriers_per_offer < 1)
BEGIN SELECT RAISE(ABORT, 'm0097_guard_a_card_counts_below_1'); END;

-- (b) no hand-made cards (K6)
CREATE TRIGGER IF NOT EXISTS _m0097_guard_b BEFORE INSERT ON _m0097_guard
WHEN EXISTS (SELECT 1 FROM leadgen_auction_banners WHERE mode = 'manual')
BEGIN SELECT RAISE(ABORT, 'm0097_guard_b_manual_cards'); END;

-- (c) an "After the offer is shown" funnel keeps "Remove offers once clicked"
CREATE TRIGGER IF NOT EXISTS _m0097_guard_c BEFORE INSERT ON _m0097_guard
WHEN EXISTS (SELECT 1 FROM leadgen_auctions a
               JOIN leadgen_funnel_variants v ON v.auction_id = a.id
               JOIN leadgen_funnel_rules r ON r.variant_id = v.id
              WHERE r.rule_type = 'redirect_direct_offer' AND r.redirect_show_seconds IS NOT NULL
                AND a.remove_clicked_offers = 0)
BEGIN SELECT RAISE(ABORT, 'm0097_guard_c_after_shown_without_remove'); END;

-- (d) no waterfall % on an Auction without a live Bucket: inside a share the %
--     is ignored (engine.ts:2052-2061), so moving it would change results
CREATE TRIGGER IF NOT EXISTS _m0097_guard_d BEFORE INSERT ON _m0097_guard
WHEN EXISTS (SELECT 1 FROM leadgen_auction_rules r
              WHERE r.action = 'waterfall' AND r.traffic_share_pct IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets b
                                 WHERE b.auction_id = r.auction_id AND b.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT, 'm0097_guard_d_waterfall_pct_without_bucket'); END;

INSERT INTO _m0097_guard (x) VALUES (1);
DROP TRIGGER _m0097_guard_a;
DROP TRIGGER _m0097_guard_b;
DROP TRIGGER _m0097_guard_c;
DROP TRIGGER _m0097_guard_d;
DROP TABLE _m0097_guard;

-- 2. New columns ------------------------------------------------------------
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 2500;
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN winner_logic TEXT NOT NULL DEFAULT 'highest_bid';
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN floor_type TEXT NOT NULL DEFAULT 'percentage_of_max';
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN floor_value REAL NOT NULL DEFAULT 10;
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN floor_counts TEXT NOT NULL DEFAULT 'all' CHECK (floor_counts IN ('all','bidding'));
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN mixed_payout_warn INTEGER NOT NULL DEFAULT 1;
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN multi_offer TEXT NOT NULL DEFAULT 'disabled';
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN surface_static_bid_offers INTEGER NOT NULL DEFAULT 1;
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN show_at_most INTEGER NOT NULL DEFAULT 5 CHECK (show_at_most >= 0);
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN per_offer_at_most INTEGER NOT NULL DEFAULT 3 CHECK (per_offer_at_most >= 0);
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN backfill TEXT NOT NULL DEFAULT 'disabled';
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN backfill_trigger TEXT NOT NULL DEFAULT 'on_slot_exhaustion';
ALTER TABLE leadgen_auction_bucket_shares ADD COLUMN backfill_source_offer_id INTEGER REFERENCES leadgen_offers(id);

ALTER TABLE leadgen_auctions ADD COLUMN click_behavior TEXT NOT NULL DEFAULT 'keep' CHECK (click_behavior IN ('keep','new_tab_hide'));

-- 3. "Everyone else" ---------------------------------------------------------
-- Which Auctions get one, with the new public ids minted up front (the 0042
-- idiom: upper(hex(randomblob(13))) = 26 characters, as mintPublicId's ULID),
-- so the share and the rules find their Bucket by public id, as in 0084.
CREATE TABLE IF NOT EXISTS _m0097_plan (
  auction_id INTEGER PRIMARY KEY,
  move_rules INTEGER NOT NULL,
  bucket_public_id TEXT NOT NULL,
  share_public_id TEXT NOT NULL
);

-- No live Bucket: the Auction-level rules move into the new share.
INSERT INTO _m0097_plan (auction_id, move_rules, bucket_public_id, share_public_id)
SELECT a.id, 1, 'lgab_' || upper(hex(randomblob(13))), 'lgas_' || upper(hex(randomblob(13)))
  FROM leadgen_auctions a
 WHERE NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets b WHERE b.auction_id = a.id AND b.deleted_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM _m0097_plan p WHERE p.auction_id = a.id);

-- The last turned-on Bucket with a live share (engine order: position, id)
-- has conditions: a new last Bucket with no rules.
INSERT INTO _m0097_plan (auction_id, move_rules, bucket_public_id, share_public_id)
SELECT a.id, 0, 'lgab_' || upper(hex(randomblob(13))), 'lgas_' || upper(hex(randomblob(13)))
  FROM leadgen_auctions a
 WHERE NOT EXISTS (SELECT 1 FROM _m0097_plan p WHERE p.auction_id = a.id)
   AND (SELECT CASE WHEN json_valid(b.conditions_json)
                    THEN COALESCE(json_array_length(b.conditions_json, '$.groups'), 0) ELSE 0 END
          FROM leadgen_auction_buckets b
         WHERE b.auction_id = a.id AND b.deleted_at IS NULL AND b.enabled = 1
           AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares s WHERE s.bucket_id = b.id AND s.deleted_at IS NULL)
         ORDER BY b.position DESC, b.id DESC LIMIT 1) > 0;

-- conditions_hash = conditionsHash({"groups":[]}) (auction-rules.ts), what the
-- admin writes for a Bucket with no conditions. Position: after the live
-- Buckets, as the admin's create does.
INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, conditions_hash, position, enabled, revision)
SELECT p.bucket_public_id, p.auction_id, 'Everyone else', '{"groups":[]}',
       '47aec4b16657492be8ea01cac39a2b54a0485f848fdc1bae4e70dd6bad83abd8',
       COALESCE((SELECT MAX(b.position) FROM leadgen_auction_buckets b WHERE b.auction_id = p.auction_id AND b.deleted_at IS NULL), 0) + 1,
       1, 1
  FROM _m0097_plan p
 WHERE NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets b WHERE b.public_id = p.bucket_public_id);

INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT p.share_public_id, b.id, 'Everyone', 100, 1
  FROM _m0097_plan p JOIN leadgen_auction_buckets b ON b.public_id = p.bucket_public_id
 WHERE NOT EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares s WHERE s.public_id = p.share_public_id);

-- Only share_id changes; every other rule value stays as it was.
UPDATE leadgen_auction_rules
   SET share_id = (SELECT s.id FROM _m0097_plan p JOIN leadgen_auction_bucket_shares s ON s.public_id = p.share_public_id
                    WHERE p.auction_id = leadgen_auction_rules.auction_id)
 WHERE share_id IS NULL
   AND auction_id IN (SELECT p.auction_id FROM _m0097_plan p
                        JOIN leadgen_auction_bucket_shares s ON s.public_id = p.share_public_id
                       WHERE p.move_rules = 1);

DROP TABLE _m0097_plan;

-- 4. Rules clean-up ----------------------------------------------------------
UPDATE leadgen_auction_rules SET action = 'include_only' WHERE action = 'allow_list';
UPDATE leadgen_auction_rules SET action = 'exclude' WHERE action = 'block_list';
UPDATE leadgen_auction_rules SET traffic_share_pct = NULL
 WHERE action = 'waterfall' AND share_id IS NOT NULL AND traffic_share_pct IS NOT NULL;
UPDATE leadgen_auction_rules SET strictly_override = 1
 WHERE rule_level = 'carrier' AND action = 'include_only' AND strictly_override <> 1;

-- 5. Every share (old and new) gets its Auction's values -----------------------
UPDATE leadgen_auction_bucket_shares
   SET (timeout_ms, winner_logic, floor_type, floor_value, floor_counts, mixed_payout_warn, multi_offer,
        surface_static_bid_offers, show_at_most, per_offer_at_most, backfill, backfill_trigger,
        backfill_source_offer_id) =
       (SELECT a.timeout_ms, a.winner_logic, a.floor_type, a.floor_value, 'all', a.mixed_payout_warn, a.multi_offer,
               a.surface_static_bid_offers, MIN(a.banner_slots_count, a.max_total_carriers), a.max_carriers_per_offer,
               a.backfill, a.backfill_trigger, a.backfill_source_offer_id
          FROM leadgen_auction_buckets b JOIN leadgen_auctions a ON a.id = b.auction_id
         WHERE b.id = leadgen_auction_bucket_shares.bucket_id)
 WHERE EXISTS (SELECT 1 FROM leadgen_auction_buckets b JOIN leadgen_auctions a ON a.id = b.auction_id
                WHERE b.id = leadgen_auction_bucket_shares.bucket_id);

-- 6. Auction type from its offers (D4, K2) ---------------------------------------
UPDATE leadgen_auctions SET auction_type = CASE WHEN EXISTS (
  SELECT 1 FROM leadgen_auction_offers ao JOIN leadgen_offers o ON o.id = ao.offer_id
   WHERE ao.auction_id = leadgen_auctions.id AND o.calls_provider_api = 1) THEN 'dynamic' ELSE 'static' END;
