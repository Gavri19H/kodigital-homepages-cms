export type CheckoutSource = { auction: string } | { offer: string };

export async function quoteHasCheckout(db: D1Database, quoteId: number, source?: CheckoutSource): Promise<boolean> {
  const offer = source && "offer" in source ? source.offer : null;
  const auction = source && "auction" in source ? source.auction : null;
  // Each type field's path points to its component, including inside a layout.
  // Read props.source from that same node on either kind of quote placement.
  const found = await db.prepare(`
    SELECT 1 FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE (p.quote_id = ?1 OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?1
    )) AND EXISTS (
      SELECT 1 FROM json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
      WHERE node.key = 'type' AND node.atom = 'Checkout'
        -- A component path is $.components[i] followed by zero or more .children[j].
        -- Removing those array prefixes leaves only indexes and the closing bracket.
        AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]') = ''
        AND ((?2 IS NULL AND ?3 IS NULL)
          OR json_extract(s.content_json, node.path || '.props.source.offer') = ?2
          OR json_extract(s.content_json, node.path || '.props.source.auction') = ?3)
    )
    LIMIT 1
  `).bind(quoteId, offer, auction).first();
  return found !== null;
}
