import type { SqliteDb } from "./x06-a2-sqlite";

/** The quote was already on for this site before the case starts. A draft with a screen that has no way forward cannot be published any more
 *  (REQUESTS 1795); a funnel that is live keeps the finding as a warning. For two older cases whose funnels hold a finding on purpose. */
export function alreadyLive(db: SqliteDb, site: string, quote: number | string): void {
  db.prepare(`INSERT OR IGNORE INTO leadgen_site_quotes (site_id, quote_id, enabled, slug)
    SELECT ?, id, 1, 'earlier-' || id FROM leadgen_quotes WHERE id = ? OR public_id = ?`).run(site, quote, quote);
}
