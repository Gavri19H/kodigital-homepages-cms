// "Edit a copy" for one version: the quote's Flow and Progress settings name screens by section id, so the copy that takes
// a section's place needs entries of its own. They are stored in the same batch as the replacement (commitSectionSwap).
// The rules are those of copyRecord (ui-section-studio.ts), which still serves drafts and what is refused here.
import { flowArea, L12_AREA, type L12Settings } from "../../public/leadgen/dynamic/l12/area";
import { progressArea, type ProgressSettings } from "../../public/leadgen/dynamic/l6/progress-area";
import type { LeadgenSectionRow } from "./db-types";
import { MAX_SETTINGS_BYTES } from "./dynamic/l12/flow-routes";
import { parseJsonColumn } from "./offers-handlers";

type Swap = { variantId: number; quoteId: number; from: LeadgenSectionRow; to: string };
type Placed = { screens: Set<string>; progress: Set<string> };
export type CopySettings = {
  quoteId: number;
  /** The two rows as read, null = none. The swap goes through only while they still stand so. */
  read: { flow: string | null; progress: string | null };
  writes: { area: string; json: string }[];
};

/** The quote's screens once the copy has taken the original's place on every page of the version. */
async function placedAfter(db: D1Database, { variantId, quoteId, from, to }: Swap): Promise<Placed> {
  const { results } = await db.prepare(`SELECT DISTINCT s.public_id, COALESCE(s.display_mode, 'screen') AS mode
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    WHERE (p.quote_id = ?1 OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?1
    )) AND NOT (p.variant_id IS ?2 AND p.section_id = ?3)`)
    .bind(quoteId, variantId, from.id).all<{ public_id: string; mode: string }>();
  const rows = [...results, { public_id: to, mode: from.display_mode ?? "screen" }];
  return {
    screens: new Set(rows.map(row => row.public_id)),
    progress: new Set(rows.filter(row => row.mode !== "popup").map(row => row.public_id)), // as l6/progress lists them
  };
}

// Each gives the new row, undefined when the original has no setting there, and null when it can't be stored as it is.
function flowForCopy(json: string | null, from: string, to: string, placed: Placed): string | null | undefined {
  if (json === null) return undefined;
  const flow = parseJsonColumn(json) as L12Settings;
  if (flowArea.validate(flow).length) return null;
  const own = flow.screens?.find(screen => screen.section === from);
  if (!own) return undefined;
  if (own.back !== undefined && !placed.screens.has(own.back)) return null;
  // An address name and the quiz end belong to one screen only: the check refuses their second one.
  const next = { ...flow, screens: [...flow.screens!, { ...own, section: to }] };
  const text = JSON.stringify(next);
  return flowArea.validate(next).length || new TextEncoder().encode(text).byteLength > MAX_SETTINGS_BYTES ? null : text;
}

function progressForCopy(json: string | null, from: string, to: string, placed: Placed): string | null | undefined {
  if (json === null) return undefined;
  const progress = parseJsonColumn(json) as ProgressSettings;
  if (!progressArea.project(progress)) return null;
  const { counter, sections } = progress;
  const lists = [counter?.hide_on, counter?.bar_hide_on, sections?.hide_on, ...(sections?.segments ?? []).map(step => step.screens)]
    .filter(list => list !== undefined);
  if (!lists.some(list => list.includes(from))) return undefined;
  for (const list of lists) {
    const at = list.indexOf(from);
    if (at !== -1) list.splice(at, 1, ...(placed.progress.has(from) ? [from, to] : [to]));
  }
  return progressArea.project(progress) && lists.every(list => list.every(id => placed.progress.has(id)))
    ? JSON.stringify(progress) : null;
}

/** null on an older schema, which has no such settings. */
export async function readCopySettings(db: D1Database, swap: Swap): Promise<CopySettings | null> {
  const rows = await db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area IN (?, ?)")
    .bind(swap.quoteId, L12_AREA, progressArea.area).all<{ area: string; json: string }>().catch((error: unknown) => {
      if (/no such table/i.test(String(error))) return null;
      throw error;
    });
  if (!rows) return null;
  const stored = (area: string) => rows.results.find(row => row.area === area)?.json ?? null;
  const read = { flow: stored(L12_AREA), progress: stored(progressArea.area) };
  const settings: CopySettings = { quoteId: swap.quoteId, read, writes: [] };
  if (read.flow === null && read.progress === null) return settings;
  const placed = await placedAfter(db, swap);
  const next = [
    { area: L12_AREA, json: flowForCopy(read.flow, swap.from.public_id, swap.to, placed) },
    { area: progressArea.area, json: progressForCopy(read.progress, swap.from.public_id, swap.to, placed) },
  ];
  // Both or none: what can't be stored here stays with the editor, which says why (finishCopy).
  if (next.every(({ json }) => json !== null)) {
    settings.writes = next.flatMap(({ area, json }) => json ? [{ area, json }] : []);
  }
  return settings;
}
