import { parseSectionComponents } from "../../../public/leadgen/config-dto";
import {
  headerDisplayModeIssues, projectHeaderArea, validateHeaderArea,
} from "../../../public/leadgen/dynamic/header-area/model";
import type { DynAdminRoute, DynIssue } from "../../../public/leadgen/dynamic/registry";
import { idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "../offers-handlers";

declare module "hono" {
  interface ContextVariableMap {
    headerSavedQuoteId?: number;
  }
}

const path = "header-area/settings";

async function readQuote(c: AdminContext) {
  const selector = idSelector("quote", c.req.query("quote") ?? "");
  if (!selector) return null;
  return c.env.DB.prepare(`
    SELECT q.id, settings.json FROM leadgen_quotes q
    LEFT JOIN leadgen_dyn_quote_settings settings ON settings.quote_id = q.id AND settings.area = 'header'
    WHERE q.${selector.column} = ?
  `).bind(selector.value).first<{ id: number; json: string | null }>();
}

export const getHeaderSettingsRoute: DynAdminRoute = {
  lane: "header-area", method: "GET", path,
  async handler(c) {
    const quote = await readQuote(c);
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
    return c.json(projectHeaderArea(parseJsonColumn(quote.json)) ?? { section: null, slots: [] });
  },
};

export const putHeaderSettingsRoute: DynAdminRoute = {
  lane: "header-area", method: "PUT", path,
  publicChange: { quoteId: async c => c.get("headerSavedQuoteId") ?? null },
  async handler(c) {
    const quote = await readQuote(c);
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
    const invalid = (issues: DynIssue[]) => c.json({ error: "Check the header settings.", issues }, 400);
    const body = await readJsonBody(c);
    const header = projectHeaderArea(body);
    if (!header) return invalid(validateHeaderArea(body));

    const db = c.env.DB;
    const section = await db.prepare(`
      SELECT content_json, content_version FROM leadgen_sections
      WHERE public_id = ? AND display_mode = 'header' AND status = 'active'
    `).bind(header.section).first<{ content_json: string; content_version: number }>();
    if (!section) return invalid([{
      path: "section", code: "invalid_section", message: "Choose an active header section.",
    }]);
    // The frame assigns each top-level part, including a container, to one slot.
    if (header.slots.length !== parseSectionComponents(section.content_json).length) return invalid([{
      path: "slots", code: "invalid_slot_count", message: "Choose one slot for each header part.",
    }]);

    // A quote can serve several funnels. Check their stored engines before applying any header data.
    const { affectedFunnels, funnelEngines, engineSwitchRefusal } = await import("../../../public/leadgen/look/engine-guard");
    const json = JSON.stringify(header);
    const change = { quoteSettings: [{ quoteId: quote.id, area: "header", json }] };
    const ids = await affectedFunnels(db, change);
    const engines = await funnelEngines(db, c.env, ids);
    if (!ids.length || engines.size !== ids.length) {
      return c.json({ error: "Could not determine the engine for every funnel using this quote." }, 409);
    }
    for (const engine of engines.values()) {
      const [issue] = headerDisplayModeIssues(engine);
      if (issue) return c.json({ error: issue.message }, 409);
    }
    if (quote.json === json) return c.json({ saved: true });
    const refused = await engineSwitchRefusal(c.env, change);
    if (refused) return c.json(refused, 409);

    // The section may have changed while the engine checks ran.
    const write = await db.prepare(`
      INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json)
      SELECT q.id, 'header', ? FROM leadgen_quotes q JOIN leadgen_sections s ON s.public_id = ?
      WHERE q.id = ? AND s.display_mode = 'header' AND s.status = 'active' AND s.content_version = ?
      ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = datetime('now')
    `).bind(json, header.section, quote.id, section.content_version).run();
    if (!write.meta.changes) return c.json({ error: "The header changed. Reload it and try again." }, 409);
    c.set("headerSavedQuoteId", quote.id);
    return c.json({ saved: true });
  },
};
