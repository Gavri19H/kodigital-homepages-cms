import type { AdminContext } from "../../offers-handlers";

export async function checkoutSourcesHandler(c: AdminContext): Promise<Response> {
  // Read both picker lists in one snapshot so each member refers to an offer in the response.
  const { results } = await c.env.DB.prepare(`
    SELECT 'auctions' AS collection, a.auction_name AS name, a.id AS sort_id,
      json_object('id', a.public_id, 'name', a.auction_name,
        'offers', json_group_array(o.public_id ORDER BY m.position, o.id)) AS entry
    FROM leadgen_dyn_auction_members m
    JOIN leadgen_auctions a ON a.id = m.auction_id
    JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
    WHERE a.status = ? AND o.status = ?
    GROUP BY a.id
    UNION ALL
    SELECT 'offers', o.name, o.id,
      json_object('id', o.public_id, 'name', o.name, 'provider', o.provider, 'mode', o.mode,
        'products', (SELECT json_group_array(json_object('key', p.key, 'name', p.name,
          'addon', json(CASE WHEN p.addon THEN 'true' ELSE 'false' END)) ORDER BY p.position, p.id)
          FROM leadgen_dyn_products p WHERE p.product_offer_id = o.id),
        'price_lists', (SELECT json_group_array(json_object('key', l.key, 'name', l.name,
          'kind', l.kind) ORDER BY l.position, l.id)
          FROM leadgen_dyn_price_lists l WHERE l.product_offer_id = o.id))
    FROM leadgen_dyn_product_offers o WHERE o.status <> ?
    ORDER BY name COLLATE NOCASE, sort_id
  `).bind("active", "active", "archived").all<{ collection: "auctions" | "offers"; entry: string }>();

  const sources: { auctions: unknown[]; offers: unknown[] } = { auctions: [], offers: [] };
  for (const { collection, entry } of results) sources[collection].push(JSON.parse(entry));
  return c.json(sources);
}
