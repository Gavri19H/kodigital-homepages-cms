import { projectPopups } from "../../../../public/leadgen/dynamic/l7/popups-model";
import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { idSelector, parseJsonColumn } from "../../offers-handlers";

interface PopupItem {
  section_public_id: string;
  name: string;
}

export const listPopupsRoute: DynAdminRoute = {
  lane: "l7",
  method: "GET",
  path: "l7/popups",
  async handler(c) {
    const db = c.env.DB;
    const quoteParam = c.req.query("quote");
    if (quoteParam === undefined) {
      const { results } = await db.prepare(`
        SELECT public_id AS section_public_id, section_name AS name
        FROM leadgen_sections
        WHERE display_mode = ? AND status = ?
        ORDER BY section_name, id LIMIT 200
      `).bind("popup", "active").all<PopupItem>();
      return c.json({ items: results });
    }

    const selector = idSelector("quote", quoteParam);
    if (!selector) return c.json({ error: "Funnel not found" }, 404);
    const quote = await db.prepare(`
      SELECT settings.json FROM leadgen_quotes q
      LEFT JOIN leadgen_dyn_quote_settings settings ON settings.quote_id = q.id AND settings.area = ?
      WHERE q.${selector.column} = ?
    `).bind("popups", selector.value).first<{ json: string | null }>();
    if (!quote) return c.json({ error: "Funnel not found" }, 404);

    const { rules } = projectPopups(parseJsonColumn(quote.json));
    const popupIds = [...new Set(rules.map(rule => rule.popup))];
    if (!popupIds.length) return c.json({ items: [] });
    const { results } = await db.prepare(`
      SELECT s.public_id AS section_public_id, s.section_name AS name
      FROM json_each(?) ref JOIN leadgen_sections s ON s.public_id = ref.value
      WHERE s.display_mode = ? AND s.status = ?
      ORDER BY ref.key
    `).bind(JSON.stringify(popupIds), "popup", "active").all<PopupItem>();
    return c.json({ items: results });
  },
};
