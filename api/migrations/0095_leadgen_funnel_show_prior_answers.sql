-- #14 (Tal, 16 Dec): per-funnel "Show earlier answers in later boxes".
-- Off by default: every existing funnel gets 0, so no live page changes.
-- Moves no data.
ALTER TABLE leadgen_funnels ADD COLUMN show_prior_answers INTEGER NOT NULL DEFAULT 0;
