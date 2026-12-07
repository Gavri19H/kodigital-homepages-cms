import { registerDynCloneStep, type DynCloneStep } from "../registry";
import { readL12SettingsRow } from "./area";

const cloneFlow: DynCloneStep = {
  lane: "l12",
  name: "l12-flow",
  async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
    if (sectionIdMap.size === 0) return [];
    const source = await readL12SettingsRow(db, fromQuoteId);
    if (!source?.settings.links?.length) return [];
    const publicIds = [...new Set(source.settings.links.map(link => link.section))];
    const statements: D1PreparedStatement[] = [];
    const destinations = new Map<string, number>();
    for (let offset = 0; offset < publicIds.length; offset += 80) {
      const ids = publicIds.slice(offset, offset + 80);
      const placeholders = ids.map(() => "?").join(", ");
      const sections = await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE public_id IN (${placeholders})`)
        .bind(...ids).all<{ id: number; public_id: string }>();
      for (const section of sections.results) {
        const newId = sectionIdMap.get(section.id);
        if (newId === undefined) continue;
        destinations.set(section.public_id, newId);
        // The new section and the generic settings copy only exist when the batch runs.
        statements.push(db.prepare(`UPDATE leadgen_dyn_quote_settings
          SET json = replace(json, ?, (SELECT '"' || public_id || '"' FROM leadgen_sections WHERE id = ?))
          WHERE quote_id = ? AND area = 'flow'`).bind(JSON.stringify(section.public_id), newId, toQuoteId));
      }
    }
    // A public id can also be a valid click parameter. JSON escapes can spell the
    // same section id differently. For either case apply only the section edits
    // to the original document in this transaction, preserving all other fields.
    const mappedIds = [...destinations.keys()];
    if (mappedIds.length && (source.json.includes("\\") || mappedIds.some(id => {
      const token = JSON.stringify(id);
      return source.json.indexOf(token) !== source.json.lastIndexOf(token);
    }))) {
      const pathAndValue = `COALESCE((SELECT fullkey || '.section' FROM json_each(src.json, '$.links')
        WHERE json_extract(value, '$.section') = ?), '$.links[#].section'),
        (SELECT public_id FROM leadgen_sections WHERE id = ?)`;
      statements.push(db.prepare(`UPDATE leadgen_dyn_quote_settings SET json = (
        SELECT json_replace(src.json, ${mappedIds.map(() => pathAndValue).join(", ")})
        FROM leadgen_dyn_quote_settings src WHERE src.quote_id = ? AND src.area = 'flow'
      ) WHERE quote_id = ? AND area = 'flow'`).bind(...[...destinations].flat(), fromQuoteId, toQuoteId));
    }
    return statements;
  },
};

export function registerL12Clone(): void {
  registerDynCloneStep(cloneFlow);
}
