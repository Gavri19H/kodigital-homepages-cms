// The public ID is the receipt. A retry can find the committed row even if the
// original response was lost. Ordinary clients still get server-generated IDs.
export async function creation(db: D1Database, table: "leadgen_funnels" | "leadgen_sections" | "leadgen_offers" |
  "leadgen_auction_rules" | "leadgen_auction_buckets" | "leadgen_dyn_product_offers",
  generated: string, token?: string) {
  if (!token || !/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(token)) return { id: generated, stored: false };
  const id = generated.slice(0, -26) + token;
  const stored = await db.prepare(`SELECT 1 FROM ${table} WHERE public_id = ?`).bind(id).first();
  return { id, stored: !!stored };
}
