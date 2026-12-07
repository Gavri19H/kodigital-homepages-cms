-- Additive-only foundation. Nullable columns preserve existing section and auction
-- behavior. Quote settings and vault entries live in separate tables.
ALTER TABLE leadgen_sections ADD COLUMN display_mode TEXT;
ALTER TABLE leadgen_sections ADD COLUMN continue_timing_json TEXT;
ALTER TABLE leadgen_sections ADD COLUMN dyn_json TEXT;

ALTER TABLE leadgen_auctions ADD COLUMN dyn_winner_logic TEXT;
ALTER TABLE leadgen_auctions ADD COLUMN dyn_settings_json TEXT;

CREATE TABLE leadgen_dyn_quote_settings (
  quote_id INTEGER NOT NULL,
  area TEXT NOT NULL,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (quote_id, area)
);

CREATE TABLE leadgen_dyn_vault (
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  key_name TEXT NOT NULL,
  cipher TEXT NOT NULL,
  key_id TEXT NOT NULL,
  last4 TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (owner_kind, owner_id, key_name)
);
