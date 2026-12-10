import type { AdminContext } from "../../../../admin/leadgen/offers-handlers";
import { registerDynAdminRoute } from "../registry";

const area = "check_preferences";
const path = "r6-p15/quotes/:id/check-preference";

async function checkPreference(c: AdminContext): Promise<Response> {
  const { idSelector, parseJsonColumn, readJsonBody } = await import("../../../../admin/leadgen/offers-handlers");
  const selector = idSelector("quote", c.req.param("id") ?? "");
  const quote = selector && await c.env.DB.prepare(`SELECT id FROM leadgen_quotes WHERE ${selector.column} = ?`)
    .bind(selector.value).first<{ id: number }>();
  if (!quote) return c.json({ error: "Funnel not found." }, 404);

  if (c.req.method === "GET") {
    const row = await c.env.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quote.id, area).first<{ json: string }>();
    if (!row) return c.json({});
    const value = parseJsonColumn(row.json);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return c.json({ error: "The saved fix preference could not be read." }, 409);
    }
    if (!("fix_mode" in value)) return c.json({});
    if (value.fix_mode !== "click" && value.fix_mode !== "manual") {
      return c.json({ error: "The saved fix preference could not be read." }, 409);
    }
    return c.json({ fix_mode: value.fix_mode });
  }

  const body = await readJsonBody(c);
  if (!body || Object.keys(body).length !== 1 || (body.fix_mode !== null && body.fix_mode !== "click" && body.fix_mode !== "manual")) {
    return c.json({ error: "Choose how to open a fix." }, 400);
  }
  // This setting affects the editor only. No public projector or variant revision is involved.
  if (body.fix_mode === null) {
    await c.env.DB.batch([
      c.env.DB.prepare(`DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?
        AND json_type(json, '$.fix_mode') IS NOT NULL AND json_remove(json, '$.fix_mode')='{}'`).bind(quote.id, area),
      c.env.DB.prepare(`UPDATE leadgen_dyn_quote_settings SET json=json_remove(json, '$.fix_mode'), updated_at=datetime('now')
        WHERE quote_id=? AND area=? AND json_type(json, '$.fix_mode') IS NOT NULL`).bind(quote.id, area),
    ]);
    return c.json({});
  }
  await c.env.DB.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json)
    VALUES (?, ?, json_object('fix_mode', ?))
    ON CONFLICT (quote_id, area) DO UPDATE SET
      json = json_set(leadgen_dyn_quote_settings.json, '$.fix_mode', json_extract(excluded.json, '$.fix_mode')),
      updated_at = datetime('now')
    WHERE json_extract(leadgen_dyn_quote_settings.json, '$.fix_mode') IS NOT json_extract(excluded.json, '$.fix_mode')`)
    .bind(quote.id, area, body.fix_mode).run();
  return c.json({ fix_mode: body.fix_mode });
}

export function registerCheckPreference(): void {
  registerDynAdminRoute({ lane: "r6-p15", path, method: "GET", handler: checkPreference });
  registerDynAdminRoute({ lane: "r6-p15", path, method: "PATCH", handler: checkPreference });
}
