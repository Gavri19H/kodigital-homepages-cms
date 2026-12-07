import type { DynCloneStep } from "../../registry";

export const L11_CLONE_STEP: DynCloneStep = {
  lane: "l11",
  name: "l11-connectors-screens",
  async onQuoteCopy(db, { toQuoteId, sectionIdMap }) {
    if (sectionIdMap.size === 0) return [];
    const settingsTable = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .bind("leadgen_dyn_quote_settings").first();
    if (!settingsTable) return [];

    // The quote copy inserts the new screens and the connectors row earlier in the same batch.
    // Resolve public IDs and read that row at execution time so the edits use the settings actually copied.
    return [db.prepare(`
      WITH RECURSIVE
      screen_ids AS MATERIALIZED (
        SELECT source.public_id AS old_id, copy.public_id AS new_id
        FROM json_each(?1) pair
        JOIN leadgen_sections source ON source.id = pair.key
        JOIN leadgen_sections copy ON copy.id = pair.value
      ),
      settings AS (
        SELECT CASE WHEN json_valid(json) THEN json END AS doc
        FROM leadgen_dyn_quote_settings WHERE quote_id = ?2 AND area = 'connectors'
      ),
      edits AS MATERIALIZED (
        SELECT row_number() OVER () AS n, screen_ids.new_id,
               printf('$.plan[%d].cells[%d].rules.%s[%d]', plan_row.key, cell.key, rule.key, item.key) AS path
        FROM settings
        JOIN json_each(settings.doc, '$.plan') plan_row
        JOIN json_each(CASE WHEN plan_row.type = 'object' THEN plan_row.value END, '$.cells') cell
        JOIN json_each(CASE WHEN cell.type = 'object' THEN cell.value END, '$.rules') rule
        JOIN json_each(CASE WHEN rule.key IN ('screens', 'parts') AND rule.type = 'array' THEN rule.value END) item
        JOIN screen_ids ON item.type = 'text' AND screen_ids.old_id = item.value
        WHERE typeof(plan_row.key) = 'integer' AND typeof(cell.key) = 'integer'
      ),
      patched(n, doc) AS (
        SELECT 0, doc FROM settings
        UNION ALL
        SELECT edits.n, json_replace(patched.doc, edits.path, edits.new_id)
        FROM patched JOIN edits ON edits.n = patched.n + 1
      )
      UPDATE leadgen_dyn_quote_settings
      SET json = (SELECT doc FROM patched WHERE n = (SELECT count(*) FROM edits))
      WHERE quote_id = ?2 AND area = 'connectors' AND EXISTS (SELECT 1 FROM edits)
    `).bind(JSON.stringify(Object.fromEntries(sectionIdMap)), toQuoteId)];
  },
};
