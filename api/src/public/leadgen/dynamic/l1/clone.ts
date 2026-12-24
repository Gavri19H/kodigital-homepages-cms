import { DynCopyRefused, registerDynCloneStep } from "../registry";
import { L1_AREA, L1ReadFailed, readStoredL1 } from "./area";

const MAX_SECTION_BINDS = 80;

// JSON mutators reformat the document. Locate each quoted start token in the copied text,
// verify its JSON path with a trial substitution, then keep the original bytes between edits.
const REMAP_TIMER_STARTS_SQL = `WITH screen AS (
  SELECT ? AS old_start, public_id AS new_start, json_quote(public_id) AS replacement
  FROM leadgen_sections WHERE id = ?
)
UPDATE leadgen_dyn_quote_settings AS settings
SET json = (
  WITH RECURSIVE
    starts(timer_index, token) AS (
      SELECT timer.key, timer.value -> '$.start'
      FROM json_each(settings.json, '$.timers') AS timer
      WHERE timer.value ->> '$.start' = screen.old_start
    ),
    occurrences(token, pos) AS (
      SELECT DISTINCT token, nullif(instr(settings.json, token), 0) FROM starts
      UNION ALL
      SELECT token, pos + nullif(instr(substr(settings.json, pos + 1), token), 0)
      FROM occurrences WHERE pos IS NOT NULL
    ),
    trials AS (
      SELECT token, pos, pos + length(token) AS end_pos,
        substr(settings.json, 1, pos - 1) || screen.replacement ||
          substr(settings.json, pos + length(token)) AS doc
      FROM occurrences WHERE pos IS NOT NULL
    ),
    edits AS (
      SELECT pos, end_pos, lag(end_pos, 1, 1) OVER (ORDER BY pos) AS previous_end
      FROM trials
      WHERE EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(trials.doc) THEN trials.doc END, '$.timers') AS timer
        JOIN starts ON starts.timer_index = timer.key AND starts.token = trials.token
        WHERE timer.value ->> '$.start' = screen.new_start
      )
    )
  SELECT coalesce(
    group_concat(substr(settings.json, previous_end, pos - previous_end) || screen.replacement, '' ORDER BY pos)
      || substr(settings.json, max(end_pos)),
    settings.json
  ) FROM edits
)
FROM screen
WHERE settings.quote_id = ? AND settings.area = ?
  AND EXISTS (SELECT 1 FROM json_each(settings.json, '$.timers') AS timer
    WHERE timer.value ->> '$.start' = screen.old_start)`;

export function registerL1Clone(): void {
  registerDynCloneStep({
    lane: "l1",
    name: "l1-variables",
    async onQuoteCopy(db, { fromQuoteId, toQuoteId, sectionIdMap }) {
      if (sectionIdMap.size === 0) return [];

      // Without them the copy's timers would start at the ORIGINAL's screens, and nobody would be told.
      const { settings } = await readStoredL1(db, fromQuoteId).catch((error: unknown) => {
        if (!(error instanceof L1ReadFailed)) throw error;
        throw new DynCopyRefused("Nothing was copied: the stored values of this funnel can't be read right now. Try again in a moment.", 503);
      });
      if (!settings) throw new DynCopyRefused("Nothing was copied: the stored values of this funnel can't be understood, so its timers can't be moved to the copy's screens.", 409);
      const starts = [...new Set(settings.timers.map(timer => timer.start))];
      const statements: D1PreparedStatement[] = [];
      for (let offset = 0; offset < starts.length; offset += MAX_SECTION_BINDS) {
        const chunk = starts.slice(offset, offset + MAX_SECTION_BINDS);
        const placeholders = chunk.map(() => "?").join(", ");
        const sections = await db.prepare(`SELECT id, public_id FROM leadgen_sections WHERE public_id IN (${placeholders})`)
          .bind(...chunk).all<{ id: number; public_id: string }>();
        for (const section of sections.results) {
          const newId = sectionIdMap.get(section.id);
          if (newId === undefined) continue;
          statements.push(db.prepare(REMAP_TIMER_STARTS_SQL).bind(section.public_id, newId, toQuoteId, L1_AREA));
        }
      }
      return statements;
    },
  });
}
