import type { DynVariableSource } from "../registry";
import { quoteHasCheckout } from "./quote-sources";

export const priceListVariables: DynVariableSource = {
  lane: "l8",
  async list({ db, quoteId }) {
    if (!await quoteHasCheckout(db, quoteId)) return [];

    const { results } = await db.prepare(`
      SELECT l.key, l.name FROM leadgen_dyn_product_offers o
      JOIN leadgen_dyn_price_lists l ON l.product_offer_id = o.id
      WHERE o.status = ? AND l.kind IN ('sale', 'extra')
      ORDER BY o.id, l.position, l.id
    `).bind("active").all<{ key: string; name: string }>();
    const names = new Map<string, string>();
    for (const { key, name } of results) {
      if (!names.has(key)) names.set(key, name);
    }
    return Array.from(names, ([key, name]) => ({
      id: `ready:price_in_${key}`, label: `Price in ${name} for the chosen plan`, valueType: "money", group: "Checkout",
    }));
  },
};
