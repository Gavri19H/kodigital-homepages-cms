import { parseJsonColumn } from "../../../../admin/leadgen/offers-handlers";
import { copyNotUnderstood, type DynCloneStep } from "../registry";
import { projectPopups, validatePopups } from "./popups-model";

export const popupsCloneStep: DynCloneStep = {
  lane: "l7",
  name: "l7-popups",
  async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
    if (sectionIdMap.size === 0) return [];
    const source = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(fromQuoteId, "popups").first<{ json: string }>().catch((error: unknown) => {
        // A database from before migration 0084 has no pop-up settings to copy.
        if (/no such table: (?:main\.)?leadgen_dyn_quote_settings\b/i.test(String(error))) return null;
        throw error;
      });
    if (!source) return [];

    const stored = parseJsonColumn(source.json);
    if (validatePopups(stored).length) throw copyNotUnderstood("pop-up rules", "their pop-ups and screens");
    const { rules } = projectPopups(stored);
    const publicIds = [...new Set(rules.flatMap(rule => [rule.popup, ...rule.where]))];
    const updates: D1PreparedStatement[] = [];
    const tokens: string[] = [];
    for (let offset = 0; offset < publicIds.length; offset += 80) {
      const ids = publicIds.slice(offset, offset + 80);
      const placeholders = ids.map(() => "?").join(", ");
      const sections = await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE public_id IN (${placeholders})`)
        .bind(...ids).all<{ id: number; public_id: string }>();
      for (const section of sections.results) {
        const newId = sectionIdMap.get(section.id);
        if (newId === undefined) continue;
        const token = JSON.stringify(section.public_id);
        tokens.push(token);
        // The destination section gets its public ID when this batch executes.
        updates.push(db.prepare(`UPDATE leadgen_dyn_quote_settings
          SET json = replace(json, ?, (SELECT '"' || public_id || '"' FROM leadgen_sections WHERE id = ?))
          WHERE quote_id = ? AND area = 'popups'`).bind(token, newId, toQuoteId));
      }
    }
    if (!updates.length) return [];

    // An answer or rule ID can equal a section ID. An escaped spelling of a
    // reference also needs a plain JSON token for replace(). For these rules,
    // expose just their references during replacement, then merge them back.
    const isolateReferences: D1PreparedStatement[] = [];
    const restoreRules: D1PreparedStatement[] = [];
    const escaped = source.json.includes("\\u");
    for (const [index, rule] of rules.entries()) {
      const otherJson = JSON.stringify({ id: rule.id, trigger: rule.trigger, once: rule.once });
      if (!escaped && !tokens.some(token => otherJson.includes(token))) continue;
      const path = `$.rules[${index}]`;
      isolateReferences.push(db.prepare(`UPDATE leadgen_dyn_quote_settings AS copy SET json = json_replace(copy.json, ?1, json_object(
        'popup', json_extract(copy.json, ?1 || '.popup'),
        'where', (SELECT json_group_array(value) FROM json_each(copy.json, ?1 || '.where'))))
        WHERE copy.quote_id = ?2 AND copy.area = 'popups'`).bind(path, toQuoteId));
      restoreRules.push(db.prepare(`UPDATE leadgen_dyn_quote_settings AS copy SET json = json_replace(copy.json, ?1,
        json_replace(json_extract(src.json, ?1),
          '$.popup', json_extract(copy.json, ?1 || '.popup'), '$.where', json_extract(copy.json, ?1 || '.where')))
        FROM leadgen_dyn_quote_settings AS src
        WHERE copy.quote_id = ?2 AND copy.area = 'popups' AND src.quote_id = ?3 AND src.area = copy.area`)
        .bind(path, toQuoteId, fromQuoteId));
    }
    return [...isolateReferences, ...updates, ...restoreRules];
  },
};
