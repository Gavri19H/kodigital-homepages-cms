import { copyNotUnderstood, registerDynCloneStep, type DynCloneStep } from "../registry";
import { readStoredL12 } from "./area";

const cloneFlow: DynCloneStep = {
  lane: "l12",
  name: "l12-flow",
  async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
    const source = await readStoredL12(db, fromQuoteId);
    // Copied as it is, its links and screen settings would go on naming the ORIGINAL's screens, and nobody would be told.
    if (source && !source.settings && sectionIdMap.size) throw copyNotUnderstood("Flow settings", "its links and screen settings");
    const links = source?.settings?.links ?? [];
    const screens = source?.settings?.screens ?? [];
    // A/B tests are never copied, so the copy starts without A/B version names.
    const dropNames = source?.settings?.ab_names ? [db.prepare(`UPDATE leadgen_dyn_quote_settings
      SET json = json_remove(json, '$.ab_names') WHERE quote_id = ? AND area = 'flow'`).bind(toQuoteId)] : [];
    if (sectionIdMap.size === 0 || !source || (!links.length && !screens.length)) return dropNames;
    // Every place a screen id is stored: link screens, screen rows and their Back screens.
    const screenPaths: Array<[path: string, id: string]> = screens.flatMap((screen, index) => [
      [`$.screens[${index}].section`, screen.section] as [string, string],
      ...(screen.back === undefined ? [] : [[`$.screens[${index}].back`, screen.back] as [string, string]]),
    ]);
    const uses = new Map<string, number>();
    for (const id of [...links.map(link => link.section), ...screenPaths.map(([, id]) => id)]) {
      uses.set(id, (uses.get(id) ?? 0) + 1);
    }
    const publicIds = [...uses.keys()];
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
      return source.json.split(token).length - 1 !== uses.get(id);
    }))) {
      const pathAndValue = `COALESCE((SELECT fullkey || '.section' FROM json_each(src.json, '$.links')
        WHERE json_extract(value, '$.section') = ?), '$.links[#].section'),
        (SELECT public_id FROM leadgen_sections WHERE id = ?)`;
      const linkIds = new Set(links.map(link => link.section));
      const linked = [...destinations].filter(([id]) => linkIds.has(id));
      const screenEdits = screenPaths.filter(([, id]) => destinations.has(id))
        .map(([path, id]) => [path, destinations.get(id)!] as const);
      const screenEdit = "?, (SELECT public_id FROM leadgen_sections WHERE id = ?)";
      // Stay under 100 bindings per statement: links (up to 40) plus the first screen edits.
      const first = screenEdits.splice(0, 28 - linked.length);
      const edits = [...linked.map(() => pathAndValue), ...first.map(() => screenEdit)];
      statements.push(db.prepare(`UPDATE leadgen_dyn_quote_settings SET json = (
        SELECT json_replace(src.json${edits.map(edit => ", " + edit).join("")})
        FROM leadgen_dyn_quote_settings src WHERE src.quote_id = ? AND src.area = 'flow'
      ) WHERE quote_id = ? AND area = 'flow'`).bind(...linked.flat(), ...first.flat(), fromQuoteId, toQuoteId));
      while (screenEdits.length) {
        const chunk = screenEdits.splice(0, 45);
        statements.push(db.prepare(`UPDATE leadgen_dyn_quote_settings
          SET json = json_replace(json${chunk.map(() => ", " + screenEdit).join("")})
          WHERE quote_id = ? AND area = 'flow'`).bind(...chunk.flat(), toQuoteId));
      }
    }
    return [...statements, ...dropNames];
  },
};

export function registerL12Clone(): void {
  registerDynCloneStep(cloneFlow);
}
