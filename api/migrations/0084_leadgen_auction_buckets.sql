-- Auction → Rules: Buckets (F27).
--
-- OWNER 2026-12-06/07 (Ido): "The user completes the funnel → we pick up his
-- answers → we place him in the matching bucket (pre-decided in the CMS) →"
-- traffic inside a bucket is split by % into shares, and each share has the
-- full Rules set of today (waterfalls, Tier-, Offer- and Carrier-level).
-- Owner rulings: the first Bucket whose conditions match wins; inside a
-- Bucket visitors take turns by % (the share furthest behind its % gets the
-- next visitor); an Auction without Buckets runs its rules exactly as before.
--
-- 1. leadgen_auction_buckets — ordered, named, IF conditions on the answers.
--    `revision` restarts the turn counts whenever the Bucket's conditions or
--    shares change. Removing a Bucket or share is a soft delete (deleted_at),
--    so its rules stay in the table untouched and are simply never loaded:
--    no rule row is rewritten by a Bucket edit (the every-minute cache
--    safety net in src/edge/fingerprint-cron.ts watches leadgen_auction_rules).
-- 2. leadgen_auction_bucket_shares — a Bucket's shares, adding up to 100%.
-- 3. leadgen_auction_rules.share_id — the share a rule belongs to. NULL = an
--    Auction-level rule (used only while the Auction has no Buckets). No
--    foreign key: a rule of a removed share keeps its value and is ignored.
--    Old code (rollback, or the gradual release) never reads this column and
--    loads every rule exactly as before, so a rollback restores today's paths.
-- 4. leadgen_auction_share_turns — visitors per share, per Bucket revision.
-- 5. leadgen_auction_share_picks — the share a visitor was given, so a reload
--    keeps the same path (pruned with the other short-lived LeadGen logs).
-- 6. leadgen_auction_result_log.bucket_json (which Bucket and share) and
--    timing_json (total, database, slowest partner and Buckets step, ms).
-- 7. The switch-over of the two live Business Loans Auctions (see the end).

CREATE TABLE IF NOT EXISTS leadgen_auction_buckets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,                   -- "lgab_…"
  auction_id INTEGER NOT NULL REFERENCES leadgen_auctions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  conditions_json TEXT NOT NULL DEFAULT '{"groups":[]}',
  conditions_hash TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_leadgen_auction_buckets_auction ON leadgen_auction_buckets(auction_id, position);

CREATE TABLE IF NOT EXISTS leadgen_auction_bucket_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,                   -- "lgas_…"
  bucket_id INTEGER NOT NULL REFERENCES leadgen_auction_buckets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  share_pct REAL NOT NULL CHECK (share_pct > 0 AND share_pct <= 100),
  position INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_leadgen_auction_bucket_shares_bucket ON leadgen_auction_bucket_shares(bucket_id, position);

ALTER TABLE leadgen_auction_rules ADD COLUMN share_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_leadgen_auctionrules_share ON leadgen_auction_rules(share_id);

CREATE TABLE IF NOT EXISTS leadgen_auction_share_turns (
  share_id INTEGER NOT NULL,
  bucket_revision INTEGER NOT NULL,
  visitors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (share_id, bucket_revision)
);

CREATE TABLE IF NOT EXISTS leadgen_auction_share_picks (
  auction_id INTEGER NOT NULL,
  visitor_key TEXT NOT NULL,
  bucket_id INTEGER NOT NULL,
  bucket_revision INTEGER NOT NULL,
  share_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (auction_id, visitor_key)
);
CREATE INDEX IF NOT EXISTS idx_leadgen_auction_share_picks_created ON leadgen_auction_share_picks(created_at);

ALTER TABLE leadgen_auction_result_log ADD COLUMN bucket_json TEXT;
ALTER TABLE leadgen_auction_result_log ADD COLUMN timing_json TEXT;

-- ---------------------------------------------------------------------------
-- 7. Switch-over (OWNER 2026-12-07, decision "automatic, two Buckets per
-- Auction"). Each live Business Loans Auction gets:
--   Bucket 1 "Qualified"     = the conditions its two waterfalls share today;
--                              shares "Fundera first" 50% and "Fora first" 50%,
--                              each holding today's waterfall rule.
--   Bucket 2 "Not qualified" = no conditions (everyone else); one 100% share
--                              holding today's two rules that hide Fundera and
--                              Fora when one of the three answers fails.
-- Visitors see the same Offer paths. Every rule keeps every value it has; only
-- its new share_id is set. All or nothing per Auction: nothing happens unless
-- the Auction exists, has no Bucket yet, and has exactly its four known rules,
-- all enabled, with both waterfalls on the same conditions (the setup read
-- live on 6 and 7 Dec 2026). Any other database (tests, staging) is untouched.
-- ---------------------------------------------------------------------------

-- "A Bussines loans" (lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q)
INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, conditions_hash, position)
SELECT 'lgab_01M980V820GSQF40Y7R980PE58', a.id, 'Qualified', w.conditions_json, w.conditions_hash, 1
  FROM leadgen_auctions a
  JOIN leadgen_auction_rules w ON w.auction_id = a.id AND w.public_id = 'lgar_01M5JDR9SZNYS6T4Y2HJKD1YKX'
 WHERE a.public_id = 'lga_01KZXBPXPDX9XT3AWAP7ZHXS2Q'
   AND NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets b WHERE b.auction_id = a.id)
   AND (SELECT COUNT(*) FROM leadgen_auction_rules r WHERE r.auction_id = a.id) = 4
   AND (SELECT COUNT(*) FROM leadgen_auction_rules r WHERE r.auction_id = a.id AND r.enabled = 1 AND (
          (r.public_id = 'lgar_01M5JDR9SZNYS6T4Y2HJKD1YKX' AND r.action = 'waterfall') OR
          (r.public_id = 'lgar_01M5JDSXC78B541BE9M3G29W3P' AND r.action = 'waterfall') OR
          (r.public_id = 'lgar_01M7PRRH3VJBFJE6X1J2SNSCJJ' AND r.action = 'exclude') OR
          (r.public_id = 'lgar_01M7PRTABEGHBBYJGYK002JM1S' AND r.action = 'exclude'))) = 4
   AND w.conditions_hash = (SELECT conditions_hash FROM leadgen_auction_rules WHERE public_id = 'lgar_01M5JDSXC78B541BE9M3G29W3P');

INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, conditions_hash, position)
SELECT 'lgab_01M980V821V60F80SMD72Q08NC', b.auction_id, 'Not qualified', '{"groups":[]}', '', 2
  FROM leadgen_auction_buckets b WHERE b.public_id = 'lgab_01M980V820GSQF40Y7R980PE58';

INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82AAA3RM4CCC4A8H8GG', id, 'Fundera first', 50, 1 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V820GSQF40Y7R980PE58';
INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82B1FB775GRX7X2TSK3', id, 'Fora first', 50, 2 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V820GSQF40Y7R980PE58';
INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82CQWWHHK923N754WCV', id, 'Not qualified', 100, 1 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V821V60F80SMD72Q08NC';

UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82AAA3RM4CCC4A8H8GG')
 WHERE public_id = 'lgar_01M5JDR9SZNYS6T4Y2HJKD1YKX' AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82AAA3RM4CCC4A8H8GG');
UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82B1FB775GRX7X2TSK3')
 WHERE public_id = 'lgar_01M5JDSXC78B541BE9M3G29W3P' AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82B1FB775GRX7X2TSK3');
UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82CQWWHHK923N754WCV')
 WHERE public_id IN ('lgar_01M7PRRH3VJBFJE6X1J2SNSCJJ', 'lgar_01M7PRTABEGHBBYJGYK002JM1S') AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82CQWWHHK923N754WCV');

-- "B Bussines loans (With AmOne)" (lga_01M43ECME7JR710308J24ZX8XN)
INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, conditions_hash, position)
SELECT 'lgab_01M980V8229N0F9G2879DZE8CT', a.id, 'Qualified', w.conditions_json, w.conditions_hash, 1
  FROM leadgen_auctions a
  JOIN leadgen_auction_rules w ON w.auction_id = a.id AND w.public_id = 'lgar_01M703M96K4CBAXGJV4Y4KM37A'
 WHERE a.public_id = 'lga_01M43ECME7JR710308J24ZX8XN'
   AND NOT EXISTS (SELECT 1 FROM leadgen_auction_buckets b WHERE b.auction_id = a.id)
   AND (SELECT COUNT(*) FROM leadgen_auction_rules r WHERE r.auction_id = a.id) = 4
   AND (SELECT COUNT(*) FROM leadgen_auction_rules r WHERE r.auction_id = a.id AND r.enabled = 1 AND (
          (r.public_id = 'lgar_01M703M96K4CBAXGJV4Y4KM37A' AND r.action = 'waterfall') OR
          (r.public_id = 'lgar_01M703NZW03YGMRCX7BQBBAX7W' AND r.action = 'waterfall') OR
          (r.public_id = 'lgar_01M7MQ003B6Q26GWEZP2YM699C' AND r.action = 'exclude') OR
          (r.public_id = 'lgar_01M7MQ1HGBDCBCP38YDKKBRFNH' AND r.action = 'exclude'))) = 4
   AND w.conditions_hash = (SELECT conditions_hash FROM leadgen_auction_rules WHERE public_id = 'lgar_01M703NZW03YGMRCX7BQBBAX7W');

INSERT INTO leadgen_auction_buckets (public_id, auction_id, name, conditions_json, conditions_hash, position)
SELECT 'lgab_01M980V823P5BR88R6GFRDT0R9', b.auction_id, 'Not qualified', '{"groups":[]}', '', 2
  FROM leadgen_auction_buckets b WHERE b.public_id = 'lgab_01M980V8229N0F9G2879DZE8CT';

INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82DBKJFTXAY4SGMPWYD', id, 'Fundera first', 50, 1 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V8229N0F9G2879DZE8CT';
INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82E3QTE1CSNWXA1229C', id, 'Fora first', 50, 2 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V8229N0F9G2879DZE8CT';
INSERT INTO leadgen_auction_bucket_shares (public_id, bucket_id, name, share_pct, position)
SELECT 'lgas_01M980V82F69ASRMES06XHXC5Z', id, 'Not qualified', 100, 1 FROM leadgen_auction_buckets WHERE public_id = 'lgab_01M980V823P5BR88R6GFRDT0R9';

UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82DBKJFTXAY4SGMPWYD')
 WHERE public_id = 'lgar_01M703M96K4CBAXGJV4Y4KM37A' AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82DBKJFTXAY4SGMPWYD');
UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82E3QTE1CSNWXA1229C')
 WHERE public_id = 'lgar_01M703NZW03YGMRCX7BQBBAX7W' AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82E3QTE1CSNWXA1229C');
UPDATE leadgen_auction_rules SET share_id = (SELECT id FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82F69ASRMES06XHXC5Z')
 WHERE public_id IN ('lgar_01M7MQ003B6Q26GWEZP2YM699C', 'lgar_01M7MQ1HGBDCBCP38YDKKBRFNH') AND EXISTS (SELECT 1 FROM leadgen_auction_bucket_shares WHERE public_id = 'lgas_01M980V82F69ASRMES06XHXC5Z');
