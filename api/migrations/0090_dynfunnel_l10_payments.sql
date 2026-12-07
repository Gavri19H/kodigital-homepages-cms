CREATE TABLE leadgen_dyn_pay_attempts (
  attempt_id TEXT PRIMARY KEY,
  quote_id INTEGER NOT NULL,
  offer_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('stripe','paypro')),
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  kind TEXT NOT NULL CHECK (kind IN ('plan','addon')),
  buyer_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','requires_payment','succeeded','failed','canceled','pending','completed')),
  completed_at INTEGER CHECK (status <> 'completed' OR typeof(completed_at) = 'integer'),
  provider_ref TEXT,
  amount_cents INTEGER,
  currency TEXT,
  test INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  -- A due time permits an alert delivery attempt. NULL records successful delivery.
  finalize_alert_retry_at INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_leadgen_dyn_pay_attempts_buyer ON leadgen_dyn_pay_attempts (buyer_key, created_at);

CREATE TABLE leadgen_dyn_pay_locks (
  lock_key TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE leadgen_dyn_site_files (
  site_id TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'text/plain',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (site_id, path)
);
