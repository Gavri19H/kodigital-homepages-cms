import { DynCopyRefused, type DynCloneStep } from "../registry";

export const step: DynCloneStep = {
  lane: "l4",
  name: "l4-screen-refs",
  async onQuoteCopy(db, { sectionIdMap }) {
    if (sectionIdMap.size === 0) return [];

    const originals = await db.prepare(`
      SELECT id, public_id FROM leadgen_sections WHERE id IN (SELECT value FROM json_each(?))
    `).bind(JSON.stringify([...sectionIdMap.keys()])).all<{ id: number; public_id: string }>();
    if (originals.results.length !== sectionIdMap.size) {
      throw new DynCopyRefused("Nothing was copied: a screen of this funnel was deleted in the meantime. Reload the page and copy it again.", 409);
    }

    const copiedIds = JSON.stringify([...sectionIdMap.values()]);
    // The quote copy inserts the new screens earlier in the same D1 batch.
    // Resolve the quoted replacement when the UPDATE runs and keep all other JSON bytes intact.
    return originals.results.map(({ id, public_id }) => db.prepare(`
      UPDATE leadgen_sections
      SET content_json = replace(content_json, ?1, target.quoted_id),
          dyn_json = CASE WHEN dyn_json IS NULL THEN NULL ELSE replace(dyn_json, ?1, target.quoted_id) END,
          continue_timing_json = CASE WHEN continue_timing_json IS NULL THEN NULL
                                      ELSE replace(continue_timing_json, ?1, target.quoted_id) END
      FROM (SELECT json_quote(public_id) AS quoted_id FROM leadgen_sections WHERE id = ?2) AS target
      WHERE id IN (SELECT value FROM json_each(?3))
        AND (instr(content_json, ?1) > 0 OR instr(coalesce(dyn_json, ''), ?1) > 0
             OR instr(coalesce(continue_timing_json, ''), ?1) > 0)
    `).bind(JSON.stringify(public_id), sectionIdMap.get(id)!, copiedIds));
  },
};
