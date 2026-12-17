-- #13: Funnel settings "Check visitors for bots (Google reCAPTCHA)", off for every funnel,
-- and the Bot score of each results request (NULL = unknown, never 0).
ALTER TABLE leadgen_funnels ADD COLUMN bot_check INTEGER NOT NULL DEFAULT 0 CHECK (bot_check IN (0, 1));
ALTER TABLE leadgen_auction_result_log ADD COLUMN bot_score REAL CHECK (bot_score IS NULL OR (bot_score >= 0 AND bot_score <= 1));
