CREATE TABLE leadgen_test_visits (
  id TEXT PRIMARY KEY NOT NULL,
  quote_id INTEGER NOT NULL REFERENCES leadgen_quotes(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES leadgen_funnel_variants(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL CHECK (json_valid(answers_json) AND json_type(answers_json) = 'object'),
  reached_offer_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_leadgen_test_visits_quote_created ON leadgen_test_visits (quote_id, created_at);
CREATE INDEX idx_leadgen_test_visits_created ON leadgen_test_visits (created_at);
