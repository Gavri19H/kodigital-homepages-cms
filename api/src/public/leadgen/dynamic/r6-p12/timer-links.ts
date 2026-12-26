import { validatePopups, type PopupRule } from "../l7/popups-model";
import { isObject } from "./settings";
import type { DynAdminRoute } from "../registry";

// Price selection belongs to the Checkout's timed_list. Include checkouts on the quote's detached pop-ups.
export const timerPricesRoute: DynAdminRoute = {
  lane: "r6-p12", method: "GET", path: "r6-p12/timer-prices",
  async handler(c) {
    const quote = c.req.query("quote") ?? "";
    const timer = c.req.query("timer") ?? "";
    if (!quote || !/^t\d{1,4}$/.test(timer)) return c.json({ prices: [] });
    const rows = await c.env.DB.prepare(`
      WITH owner AS (SELECT id FROM leadgen_quotes WHERE public_id = ?1 OR CAST(id AS TEXT) = ?1),
      placed AS (
        SELECT s.id, s.content_json FROM leadgen_funnel_variant_sections p
        JOIN leadgen_sections s ON s.id = p.section_id
        LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
        LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
        LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
        WHERE COALESCE(p.quote_id, f.quote_id, page.quote_id) IN owner
        UNION
        SELECT s.id, s.content_json FROM leadgen_dyn_quote_settings q
        JOIN json_each(q.json, '$.rules') rule JOIN leadgen_sections s ON s.public_id = json_extract(rule.value, '$.popup')
        WHERE q.quote_id IN owner AND q.area = 'popups'
      ), checkouts AS (
        SELECT json_extract(n.value, '$.props.source.offer') AS offer,
               json_extract(n.value, '$.props.source.auction') AS auction,
               json_extract(n.value, '$.props.timed_list.list') AS list
        FROM placed, json_tree(CASE WHEN json_valid(content_json) THEN content_json END, '$.components') n
        WHERE n.type = 'object' AND json_extract(n.value, '$.type') = 'Checkout'
          AND json_extract(n.value, '$.props.timed_list.timer') = ?2
      )
      SELECT DISTINCT o.public_id AS offer, o.name AS offer_name, l.name AS list_name, l.key AS list_key
      FROM checkouts c JOIN leadgen_dyn_product_offers o ON o.public_id = c.offer OR o.id IN (
        SELECT m.product_offer_id FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id = m.auction_id
        WHERE a.public_id = c.auction
      ) JOIN leadgen_dyn_price_lists l ON l.product_offer_id = o.id AND l.key = c.list
      ORDER BY o.name, l.name
    `).bind(quote, timer).all();
    return c.json({ prices: rows.results ?? [] });
  },
};

declare module "hono" {
  interface ContextVariableMap { p12RuleQuote?: number }
}

// Append one timer rule against the version we read. A concurrent edit must survive.
export const addTimerPopupRoute: DynAdminRoute = {
  lane: "r6-p12", method: "POST", path: "r6-p12/timer-popups",
  publicChange: { quoteId: async c => c.get("p12RuleQuote") ?? null },
  async handler(c) {
    const quote = c.req.query("quote") ?? "";
    const body: unknown = await c.req.json().catch(() => null);
    if (!isObject(body) || typeof body.timer !== "string" || !/^t\d{1,4}$/.test(body.timer) ||
        typeof body.popup !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(body.popup)) {
      return c.json({ error: "Choose a timer and an active pop-up." }, 400);
    }
    const { timer, popup } = body;
    const db = c.env.DB;
    const row = await db.prepare(`
      SELECT q.id, p.json FROM leadgen_quotes q
      LEFT JOIN leadgen_dyn_quote_settings p ON p.quote_id = q.id AND p.area = 'popups'
      WHERE (q.public_id = ?1 OR CAST(q.id AS TEXT) = ?1)
      AND EXISTS (SELECT 1 FROM leadgen_dyn_quote_settings v, json_each(v.json, '$.timers') t
        WHERE v.quote_id = q.id AND v.area = 'variables' AND json_extract(t.value, '$.id') = ?2)
      AND EXISTS (SELECT 1 FROM leadgen_sections WHERE public_id = ?3 AND display_mode = 'popup' AND status = 'active')
    `).bind(quote, timer, popup).first<{ id: number; json: string | null }>();
    if (!row) return c.json({ error: "This timer or pop-up is no longer available." }, 404);
    const settings: { rules: PopupRule[] } = row.json === null ? { rules: [] } : JSON.parse(row.json);
    if (validatePopups(settings).length) return c.json({ error: "Check the existing pop-up rules first." }, 409);
    const ref = "timer:" + timer;
    const found = settings.rules.find(r => r.popup === popup && r.trigger.kind === "timer_end" && r.trigger.timer === ref);
    if (found) return c.json({ rule: found.id });
    const rule: PopupRule = { id: crypto.randomUUID().slice(0, 8), popup, trigger: { kind: "timer_end", timer: ref }, where: [], once: true };
    settings.rules.push(rule);
    const issues = validatePopups(settings);
    if (issues.length) return c.json({ error: issues[0]!.message }, 400);
    const json = JSON.stringify(settings);
    // Slice 3.1d: a save that would switch a funnel's engine is refused.
    const { engineSwitchRefusal } = await import("../../look/engine-guard");
    const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: row.id, area: "popups", json }] });
    if (refused) return c.json(refused, 409);
    const write = row.json === null
      ? db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?) ON CONFLICT DO NOTHING").bind(row.id, json)
      : db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ?, updated_at = datetime('now') WHERE quote_id = ? AND area = 'popups' AND json = ?").bind(json, row.id, row.json);
    if (!(await write.run()).meta.changes) return c.json({ error: "The pop-up rules changed. Try again." }, 409);
    c.set("p12RuleQuote", row.id);
    return c.json({ rule: rule.id }, 201);
  },
};
