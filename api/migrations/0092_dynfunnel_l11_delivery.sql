CREATE TABLE leadgen_dyn_event_seen (
  event_id TEXT PRIMARY KEY,
  quote_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_leadgen_dyn_event_seen_created ON leadgen_dyn_event_seen (created_at);

CREATE TABLE leadgen_dyn_event_retries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL,
  connector_id TEXT NOT NULL,
  connector_name TEXT NOT NULL,
  moment TEXT NOT NULL,
  event_id TEXT NOT NULL,
  req_key TEXT NOT NULL UNIQUE,
  request_json TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  next_at INTEGER NOT NULL,
  last_status INTEGER,
  last_error TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','dead')),
  test INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_leadgen_dyn_event_retries_due ON leadgen_dyn_event_retries (status, next_at);
