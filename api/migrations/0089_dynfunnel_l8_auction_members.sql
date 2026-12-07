-- Contract D7/D16: Auctions list product offers through weighted memberships.
-- An auction can be deleted independently of its memberships and rules.
CREATE TABLE IF NOT EXISTS leadgen_dyn_auction_members (
  auction_id INTEGER NOT NULL,
  product_offer_id INTEGER NOT NULL REFERENCES leadgen_dyn_product_offers(id),
  share REAL NOT NULL DEFAULT 0 CHECK (share >= 0 AND share <= 100),
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (auction_id, product_offer_id)
);
CREATE INDEX IF NOT EXISTS idx_leadgen_dyn_auction_members_auction
  ON leadgen_dyn_auction_members(auction_id);

CREATE TABLE IF NOT EXISTS leadgen_dyn_auction_member_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE, -- lgmr_…
  auction_id INTEGER NOT NULL,
  product_offer_id INTEGER NOT NULL REFERENCES leadgen_dyn_product_offers(id),
  action TEXT NOT NULL CHECK (action IN ('include_only', 'exclude')),
  conditions_json TEXT NOT NULL,
  conditions_hash TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_leadgen_dyn_auction_member_rules_auction
  ON leadgen_dyn_auction_member_rules(auction_id);
