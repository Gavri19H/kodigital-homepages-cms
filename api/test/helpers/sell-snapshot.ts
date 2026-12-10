import { existsSync, readFileSync } from "node:fs";
import type { SqliteDb } from "./x06-a2-sqlite";

// The read-only production snapshot (walk = quote 16, walk-fit = quote 17) with its offers.
export const SNAPSHOT_DIR = "/Users/guyhaikov/a2z-workspaces/kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3";
export const hasSnapshot = existsSync(SNAPSHOT_DIR + "/leadgen_dyn_product_offers.json");

const TABLES = [
  "leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_sections", "leadgen_funnel_variant_sections",
  "leadgen_dyn_quote_settings", "leadgen_dyn_product_offers", "leadgen_dyn_products", "leadgen_dyn_price_lists",
  "leadgen_dyn_price_list_items", "leadgen_site_quotes", "leadgen_auctions", "leadgen_dyn_auction_members",
  "leadgen_funnel_pages", "leadgen_funnel_page_slots",
] as const;

export function snapshotRows(table: string): Record<string, unknown>[] {
  return JSON.parse(readFileSync(`${SNAPSHOT_DIR}/${table}.json`, "utf8")) as Record<string, unknown>[];
}

/** Copies the snapshot rows into a migrated test database (only the columns the schema has). */
export function loadSellSnapshot(sqlite: SqliteDb): void {
  (sqlite["exec"] as (sql: string) => void)("PRAGMA foreign_keys = OFF");
  for (const table of TABLES) {
    const columns = new Set((sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name));
    for (const row of snapshotRows(table)) {
      const keys = Object.keys(row).filter(key => columns.has(key));
      sqlite.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
        .run(...keys.map(key => row[key] ?? null));
    }
  }
  (sqlite["exec"] as (sql: string) => void)("PRAGMA foreign_keys = ON");
}

/** Places a screen on the quote whose button applies the extra price list `key` (the grant an offer ticket needs). */
export async function grantExtraList(db: D1Database, quoteId: number, key: string): Promise<void> {
  const content = { components: [{ type: "ContinueButton", question_id: "claim_" + key,
    props: { label: "Claim", dyn: { button_action: { do: "price_list", list: key } } } }] };
  const section = await db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, 'Exit claim', 'quote_funnel', 'life', 'Exit claim', ?)`).bind("lgs_grant_" + quoteId + "_" + key, JSON.stringify(content)).run();
  await db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, variant_id, section_id, position) VALUES (?, NULL, ?, 900)")
    .bind(quoteId, section.meta.last_row_id).run();
}
