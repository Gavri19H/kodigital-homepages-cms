// Scratch actions use section public IDs and the extra price-list key claimed by the checkout pack.
import { screensHandler } from "../../../../admin/leadgen/dynamic/l4/screens-handler";
import type { DynAdminRoute } from "../registry";

type Choice = { id: string; label: string };

export const scratchChoices: DynAdminRoute = {
  lane: "r6-p08", method: "GET", path: "r6-p08/choices",
  async handler(c) {
    // Includes detached pop-ups targeted by this quote's rules as well as placed sections.
    const response = await screensHandler(c);
    if (!response.ok) return response;
    const { screens } = await response.json<{ screens: { id: string; name: string; headline: string; popup: boolean }[] }>();
    // Use the same Checkout component paths as l8/quote-sources. Other quotes' checkouts
    // and automatic sale lists cannot supply a discount for this reveal action.
    const { results: prices } = await c.env.DB.prepare(`
      WITH sources AS (
        SELECT s.content_json -> (node.path || '.props.source') AS source
        FROM json_each(?) picked
        JOIN leadgen_sections s ON s.public_id = picked.value
        JOIN json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
        WHERE node.key = 'type' AND node.atom = 'Checkout'
          AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]') = ''
      ), offers AS (
        SELECT o.id FROM sources JOIN leadgen_dyn_product_offers o ON o.public_id = source ->> '$.offer'
        UNION
        SELECT m.product_offer_id FROM sources JOIN leadgen_auctions a ON a.public_id = source ->> '$.auction'
        JOIN leadgen_dyn_auction_members m ON m.auction_id = a.id WHERE a.status = 'active' AND m.share > 0
      )
      SELECT l.key AS id, MIN(l.name) AS label FROM offers
      JOIN leadgen_dyn_product_offers o ON o.id = offers.id AND o.status = 'active'
      JOIN leadgen_dyn_price_lists l ON l.product_offer_id = o.id AND l.kind = 'extra'
      GROUP BY l.key ORDER BY label COLLATE NOCASE, l.key
    `).bind(JSON.stringify(screens.map(s => s.id))).all<Choice>();
    const choices = (popup: boolean) => screens.filter(s => s.popup === popup)
      .map(s => ({ id: s.id, label: s.name || s.headline || s.id }));
    return c.json({ screens: choices(false), popups: choices(true), prices });
  },
};
