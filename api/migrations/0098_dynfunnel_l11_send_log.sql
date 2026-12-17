CREATE TABLE leadgen_dyn_send_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL,
  connector_id TEXT NOT NULL,
  moment TEXT NOT NULL,
  event TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted','refused','retrying','not_sent','browser_sent','browser_failed')),
  http_status INTEGER,
  reason TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  test INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_leadgen_dyn_send_log_conn ON leadgen_dyn_send_log (quote_id, connector_id, id);
