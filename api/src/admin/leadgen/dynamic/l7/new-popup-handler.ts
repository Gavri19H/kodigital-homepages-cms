import { validatePopups, type PopupsSettings } from "../../../../public/leadgen/dynamic/l7/popups-model";
import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { idSelector, parseJsonColumn, readJsonBody } from "../../offers-handlers";

declare module "hono" {
  interface ContextVariableMap { l7RemovedPopupQuote?: number }
}

/** The other sections that name a pop-up. `popupId` is the SQL for its public id. */
export const namedInSectionsSql = (popupId: string): string => `
  SELECT 'The section "' || o.section_name || '" opens it' AS place, o.public_id AS section FROM leadgen_sections o
    WHERE o.public_id <> ${popupId} AND (instr(o.content_json, ${popupId}) > 0 OR instr(COALESCE(o.dyn_json, ''), ${popupId}) > 0)`;

export const popupStays = (name: string, why: string): string => `“${name}” stays. ${why}.`;

/** Sections and settings that name the pop-up ?1. Its own section and its funnel's own rule list (?2) don't count. */
const NAMED = `${namedInSectionsSql("?1")}
  UNION ALL
  SELECT CASE WHEN s.quote_id = ?2 THEN 'This funnel''s settings name it' ELSE 'The funnel "' || q.quote_name || '" uses it' END, NULL
    FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id
    WHERE instr(s.json, ?1) > 0 AND NOT (s.quote_id = ?2 AND s.area = 'popups')`;

/**
 * Takes back a pop-up that an action menu made (studio/new-popup.ts): its rule and the pop-up go in one write, or neither.
 * A pop-up that anything stored still opens is refused, whatever the editor's unsaved draft says.
 * "untouched": nobody was asked. A pop-up that somebody filled in stays, and the answer says so ("changed").
 */
export const removeNewPopupRoute: DynAdminRoute = {
  lane: "l7", method: "POST", path: "l7/new-popup/remove",
  publicChange: { quoteId: async c => c.get("l7RemovedPopupQuote") ?? null },
  async handler(c) {
    const body = await readJsonBody(c), db = c.env.DB;
    const selector = idSelector("quote", String(body?.["quote"] ?? ""));
    const quote = selector && await db.prepare(`SELECT id FROM leadgen_quotes WHERE ${selector.column} = ?`).bind(selector.value).first<{ id: number }>();
    const popup = await db.prepare("SELECT public_id, section_name, status, created_at, updated_at FROM leadgen_sections WHERE public_id = ? AND display_mode = 'popup'")
      .bind(String(body?.["popup"] ?? "")).first<{ public_id: string; section_name: string; status: string; created_at: number; updated_at: number }>();
    if (!quote || !popup) return c.json({ error: "This pop-up was not found. Nothing was removed." }, 404);

    const refuse = (why: string) => c.json({ error: popupStays(popup.section_name, why) }, 409);
    const { results: places } = await db.prepare(NAMED).bind(popup.public_id, quote.id).all<{ place: string; section: string | null }>();
    // The section open in the editor may have dropped the link already, but not saved that.
    if (places[0]) return refuse(places[0].place + (places[0].section !== null && places[0].section === body?.["section"] ? ". Save this section first" : ""));
    const stored = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'popups'").bind(quote.id).first<{ json: string }>();
    const saved = parseJsonColumn(stored?.json ?? null);
    if (stored && validatePopups(saved).length) return refuse("The pop-up rules of this funnel can't be read, so nobody can tell whether one opens it");
    const { rules } = stored ? saved as PopupsSettings : { rules: [] };
    // The menus write "menu-…" rules that open nothing by themselves. Any other rule was made or changed by a person.
    if (rules.some(rule => rule.popup === popup.public_id && !(rule.id.startsWith("menu-") && rule.trigger.kind === "manual"))) {
      return refuse("A pop-up rule of this funnel opens it");
    }

    const kept = rules.filter(rule => rule.popup !== popup.public_id);
    const drops = kept.length < rules.length;
    const json = drops && kept.length ? JSON.stringify({ ...(saved as object), rules: kept }) : null;
    if (drops) {
      const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
      const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: quote.id, area: "popups", json }] });
      if (refused) return c.json(refused, 409);
    }
    if (!drops && popup.status === "archived") return c.json({ removed: true });
    const untouched = body?.["untouched"] === true;
    // As studio/new-popup.ts storeRule writes it; the page sends the shape it gave. Anything else on the rule was set by a person.
    const made = { popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: false, shape: body?.["shape"] };
    const ruleChanged = rules.some(({ id: _id, ...rule }) => rule.popup === popup.public_id && JSON.stringify({ ...made, shape: undefined, ...rule }) !== JSON.stringify(made));
    if (untouched && (ruleChanged || popup.updated_at !== popup.created_at)) {
      // "changed": the page can ask the person and send it again without "untouched".
      return c.json({ error: `“${popup.section_name}” stays. Somebody changed it since it was made.`, changed: true }, 409);
    }
    // The same questions once more inside the write: json() fails on the text and nothing is written.
    try {
      await db.batch([
        db.prepare(`SELECT json(CASE WHEN EXISTS (${NAMED}) OR (SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ?2 AND area = 'popups') IS NOT ?3
          OR (?4 AND EXISTS (SELECT 1 FROM leadgen_sections WHERE public_id = ?1 AND updated_at <> created_at))
          THEN 'changed meanwhile' ELSE '1' END) AS guard`).bind(popup.public_id, quote.id, stored?.json ?? null, Number(untouched)),
        ...(!drops ? [] : [json === null
          ? db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'popups'").bind(quote.id)
          : db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ?, updated_at = datetime('now') WHERE quote_id = ? AND area = 'popups'").bind(json, quote.id)]),
        db.prepare("UPDATE leadgen_sections SET status = 'archived', updated_at = unixepoch() WHERE public_id = ?").bind(popup.public_id),
      ]);
    } catch (error) {
      if (!/malformed JSON/i.test(String(error))) throw error;
      return refuse("The funnel was changed just now. Try again");
    }
    c.set("l7RemovedPopupQuote", quote.id);
    return c.json({ removed: true });
  },
};
