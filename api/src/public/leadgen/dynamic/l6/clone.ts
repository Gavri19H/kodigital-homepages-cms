import { copyNotUnderstood, type DynCloneStep } from "../registry";
import { progressArea } from "./progress-area";

// Use the row that the batch actually copied when its references need a
// structural remap or the source changed after the initial lookup.
const repairProgressReferences = `
  WITH RECURSIVE
    source AS (
      SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'progress'
        AND json IS NOT ?
    ),
    copied_screens AS (
      SELECT previous.public_id AS old_public_id, copied.public_id
      FROM json_each(?) AS mapping
      JOIN leadgen_sections AS previous ON previous.id = CAST(mapping.key AS INTEGER)
      JOIN leadgen_sections AS copied ON copied.id = mapping.value
    ),
    screen_arrays AS (
      SELECT row_number() OVER (ORDER BY field.id) AS position, field.fullkey AS path,
        (SELECT json_group_array(json(screen_json)) FROM (
          SELECT CASE WHEN copied.public_id IS NULL THEN field.value -> screen.key
                      ELSE json_quote(copied.public_id) END AS screen_json
          FROM json_each(field.value) AS screen
          LEFT JOIN copied_screens AS copied ON copied.old_public_id = screen.value
          ORDER BY screen.key
        )) AS value
      FROM source, json_tree(CASE WHEN json_valid(source.json) THEN source.json ELSE '{}' END) AS field
      WHERE field.type = 'array' AND field.key IN ('screens', 'hide_on')
    ),
    remapped(position, json) AS (
      SELECT 0, json FROM source
      UNION ALL
      SELECT arrays.position, json_replace(remapped.json, arrays.path, json(arrays.value))
      FROM remapped JOIN screen_arrays AS arrays ON arrays.position = remapped.position + 1
    )
  UPDATE leadgen_dyn_quote_settings
  SET json = (SELECT json FROM remapped ORDER BY position DESC LIMIT 1)
  WHERE quote_id = ? AND area = 'progress' AND EXISTS (SELECT 1 FROM source)`;

async function readSourceProgress(db: D1Database, quoteId: number) {
  try {
    return await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, progressArea.area).first<{ json: string }>();
  } catch (error) {
    // The quote copier also supports schemas from before migration 0084.
    if (error instanceof Error && /no such table: leadgen_dyn_quote_settings\b/i.test(error.message)) return undefined;
    throw error;
  }
}

function projectSourceProgress(json: string | undefined) {
  if (json === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  return progressArea.project(parsed);
}

export const progressCloneStep: DynCloneStep = {
  lane: "l6",
  name: "l6-progress",
  async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
    if (sectionIdMap.size === 0) return [];
    const source = await readSourceProgress(db, fromQuoteId);
    if (source === undefined) return [];
    const settings = projectSourceProgress(source?.json);
    if (source && !settings) throw copyNotUnderstood("progress settings", "its steps");

    const segments = settings?.sections?.segments ?? [];
    const publicIds = [...new Set([
      ...segments.flatMap(segment => segment.screens),
      ...(settings?.sections?.hide_on ?? []),
      ...(settings?.counter?.hide_on ?? []),
    ])];
    const statements: D1PreparedStatement[] = [];
    const labels = new Set(segments.map(segment => segment.label));
    let labelCollision = false;
    for (let offset = 0; offset < publicIds.length; offset += 80) {
      const ids = publicIds.slice(offset, offset + 80);
      const placeholders = ids.map(() => "?").join(", ");
      const { results } = await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE public_id IN (${placeholders})`)
        .bind(...ids).all<{ id: number; public_id: string }>();
      for (const section of results) {
        const newId = sectionIdMap.get(section.id);
        if (newId === undefined) continue;
        if (labels.has(section.public_id)) labelCollision = true;
        // The copied screen's public ID becomes available in the copy batch.
        statements.push(db.prepare(`UPDATE leadgen_dyn_quote_settings
          SET json = replace(json, ?, (SELECT '"' || public_id || '"' FROM leadgen_sections WHERE id = ?))
          WHERE quote_id = ? AND area = 'progress'`).bind(JSON.stringify(section.public_id), newId, toQuoteId));
      }
    }
    // Segment bindings also have arbitrary span keys and format strings. Only
    // the screen arrays may be remapped, even if a key equals a screen ID.
    const hasBindings = segments.some(segment => segment.spans);
    const needsRepair = statements.length > 0 && (hasBindings || labelCollision || source?.json.includes("\\"));
    // NULL also lets a settings row first saved after the lookup be remapped.
    const snapshot = needsRepair ? null : source?.json ?? null;
    statements.push(db.prepare(repairProgressReferences)
      .bind(fromQuoteId, snapshot, JSON.stringify(Object.fromEntries(sectionIdMap)), toQuoteId));
    return statements;
  },
};
