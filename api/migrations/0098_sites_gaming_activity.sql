-- 0098_sites_gaming_activity.sql
-- Gaming sites: a second site activity next to 'main'. A gaming site is served
-- by a different Worker (kodigital-gaming-worker), skips the AI content build
-- steps, and seeds its own ad defaults (see api/src/site-provisioning/).
--
-- Why a NEW column instead of widening the CHECK on sites.activity: SQLite
-- cannot ALTER a CHECK, and rebuilding the sites table (DROP + recreate) would
-- fire the ON DELETE CASCADE links on domains, site_creation_jobs and the other
-- child tables and wipe live data. So:
--   * sites.activity is now a LEGACY column. It stays 'main' on every row (its
--     CHECK still only allows 'main') and the API keeps writing 'main' to it.
--   * sites.site_activity is the REAL activity. Every existing row gets 'main'
--     from the DEFAULT, which is what every site is today.
--
-- Add-only: one new column and one INSERT OR IGNORE vertical row. No UPDATE,
-- DELETE, DROP or table rebuild, so live sites and funnels are untouched.

ALTER TABLE sites ADD COLUMN site_activity TEXT NOT NULL DEFAULT 'main' CHECK (site_activity IN ('main','gaming'));

-- Every site needs a vertical_slug that references verticals(slug); gaming
-- sites use 'games' (display_order 10, after 'jobs' = 9 from 0026).
INSERT OR IGNORE INTO verticals (slug, name, display_order, audience) VALUES ('games', 'Games', 10, 'people who enjoy playing free online games');
