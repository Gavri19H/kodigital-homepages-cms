-- Contract D7/D16: Product offers have their own catalog, price lists and codes.
CREATE TABLE IF NOT EXISTS leadgen_dyn_product_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE, -- lgpo_…
  name TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('stripe', 'paypro')),
  mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  settings_json TEXT NOT NULL DEFAULT '{}',
  codes_from_link INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leadgen_dyn_products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE, -- lgpi_…
  product_offer_id INTEGER NOT NULL REFERENCES leadgen_dyn_product_offers(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'one_time')),
  addon INTEGER NOT NULL DEFAULT 0,
  regular_cents INTEGER NOT NULL,
  first_cents INTEGER,
  interval_unit TEXT NOT NULL CHECK (interval_unit IN ('week', 'month', 'once')),
  interval_count INTEGER NOT NULL DEFAULT 1,
  renews_into_key TEXT,
  trial_days INTEGER,
  provider_ref TEXT NOT NULL DEFAULT '',
  labels_json TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_offer_id, key)
);
CREATE INDEX IF NOT EXISTS idx_leadgen_dyn_products_offer
  ON leadgen_dyn_products(product_offer_id);

CREATE TABLE IF NOT EXISTS leadgen_dyn_price_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE, -- lgpr_…
  product_offer_id INTEGER NOT NULL REFERENCES leadgen_dyn_product_offers(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sale', 'extra', 'code')),
  label TEXT,
  starts_at TEXT,
  ends_at TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_offer_id, key)
);
CREATE INDEX IF NOT EXISTS idx_leadgen_dyn_price_lists_offer
  ON leadgen_dyn_price_lists(product_offer_id);

CREATE TABLE IF NOT EXISTS leadgen_dyn_price_list_items (
  price_list_id INTEGER NOT NULL REFERENCES leadgen_dyn_price_lists(id),
  product_id INTEGER NOT NULL REFERENCES leadgen_dyn_products(id),
  price_cents INTEGER NOT NULL,
  provider_ref TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (price_list_id, product_id)
);

CREATE TABLE IF NOT EXISTS leadgen_dyn_codes (
  product_offer_id INTEGER NOT NULL REFERENCES leadgen_dyn_product_offers(id),
  code TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('discount', 'referral')),
  price_list_id INTEGER REFERENCES leadgen_dyn_price_lists(id),
  PRIMARY KEY (product_offer_id, code)
);
