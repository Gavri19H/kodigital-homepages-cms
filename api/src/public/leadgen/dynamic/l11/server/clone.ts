import type { DynCloneStep } from "../../registry";
import type { ConnectorsArea } from "../shared/model";

export const L11_CLONE_STEP: DynCloneStep = {
  lane: "l11",
  name: "l11-connectors-screens",
  async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
    const settingsTable = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .bind("leadgen_dyn_quote_settings").first();
    if (!settingsTable) return [];

    const source = await db.prepare(`SELECT json, json_valid(json) AS valid FROM leadgen_dyn_quote_settings
      WHERE quote_id = ? AND area = 'connectors'`).bind(fromQuoteId).first<{ json: string; valid: number }>();
    // The generic copy reads settings in the batch. If the source changed since we read it,
    // the NOT NULL constraint rolls back the whole copy, including any vault writes.
    const statements = [db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json)
      SELECT ?1, 'connectors', NULL WHERE
        (SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ?1 AND area = 'connectors') IS NOT ?2`)
      .bind(toQuoteId, source?.json ?? null)];
    const area: ConnectorsArea | null = source?.valid ? JSON.parse(source.json) : null;
    const ids = new Map<string, string>();
    if (Array.isArray(area?.connectors)) {
      for (const connector of area.connectors) {
        if (typeof connector?.id !== "string") continue;
        const oldId = connector.id;
        connector.id = ids.get(oldId) ?? crypto.randomUUID();
        ids.set(oldId, connector.id);
      }
    }
    if (area && ids.size) {
      for (const row of Array.isArray(area.plan) ? area.plan : []) {
        if (!Array.isArray(row?.cells)) continue;
        for (const cell of row.cells) {
          const copiedId = ids.get(cell?.connector_id);
          if (copiedId) cell.connector_id = copiedId;
        }
      }
      statements.push(
        db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'connectors'")
          .bind(JSON.stringify(area), toQuoteId),
        db.prepare(`INSERT INTO leadgen_dyn_vault (owner_kind, owner_id, key_name, cipher, key_id, last4)
          SELECT 'connector', ids.value, v.key_name, v.cipher, v.key_id, v.last4 FROM json_each(?) ids
          JOIN leadgen_dyn_vault v ON v.owner_kind = 'connector' AND v.owner_id = ids.key`)
          .bind(JSON.stringify(Object.fromEntries(ids))),
      );
    }
    if (sectionIdMap.size === 0) return statements;

    // The quote copy inserts the new screens and the connectors row earlier in the same batch.
    // Resolve public IDs and read that row at execution time so the edits use the settings actually copied.
    statements.push(db.prepare(`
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
    `).bind(JSON.stringify(Object.fromEntries(sectionIdMap)), toQuoteId));
    return statements;
  },
};
