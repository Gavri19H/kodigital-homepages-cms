// Dynamic lane "r6-m02" of full-editor slice M02: "Look for the whole funnel". One quote area (part_looks, absent by
// default), its admin routes, and its copy with the funnel. Visitors draw the looks through the resolver hook
// (looks.ts applyQuotePartLooks) — no visitor pack.
import { registerDynAdminRoute, registerDynCloneStep, registerDynQuoteArea } from "../registry";
import { PART_LOOKS_AREA, projectPartLooks, validatePartLooks } from "./looks";
import { popupPressRoute } from "./popup-press";
import { funnelLookRoute } from "./press-route";
import { partLooksGetRoute, partLooksPutRoute } from "./routes";

export function register(): void {
  registerDynQuoteArea({
    lane: "r6-m02", area: PART_LOOKS_AREA, packs: [],
    validate: validatePartLooks,
    project: projectPartLooks,
  });
  registerDynAdminRoute(partLooksGetRoute);
  registerDynAdminRoute(partLooksPutRoute);
  registerDynAdminRoute(funnelLookRoute);
  registerDynAdminRoute(popupPressRoute);
  registerDynCloneStep({
    lane: "r6-m02", name: "r6-m02-part-looks",
    // The looks name kinds of parts, never sections: a copied funnel keeps them as they are.
    async onQuoteCopy(db, { fromQuoteId, toQuoteId }) {
      // A database before the quote settings table (migration 0084) has no looks to copy; the copy must still succeed.
      const table = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'leadgen_dyn_quote_settings'").first();
      if (!table) return [];
      return [db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
        SELECT ?, area, json, datetime('now') FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?
        ON CONFLICT(quote_id, area) DO NOTHING`).bind(toQuoteId, fromQuoteId, PART_LOOKS_AREA)];
    },
  });
}
