-- 0099 (T14): the reply of an offers request, so the same request asked again gets it and no partner is asked twice.
-- request_hash = SHA-256 of the request body; reply_json is NULL while the first try runs. Rows live one hour.
CREATE TABLE leadgen_auction_replies (
  request_hash TEXT PRIMARY KEY NOT NULL,
  reply_json TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_leadgen_auction_replies_created ON leadgen_auction_replies (created_at);
