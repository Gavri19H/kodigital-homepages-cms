// R-i (CONTRACT §6 rule 2 "Each value is stored once."): the element kinds with a look stored at a funnel's scope —
// the funnel's own theme_json looks and the looks of the saved theme it names (theme_id), the panel's two
// scopes. The page that edits the quote passes them to the inspector (ctx.storedLookKinds, engine.ts LookHeldContext),
// which then hides the old controls those looks hold. No stored look (every funnel before the panel) = [].
import { getThemeRecord } from "../../../public/leadgen/designs/theme-store";
import { frameMarkup, indexedLookOffered } from "../../../public/leadgen/look/shape";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const parse = (text: string | null): unknown => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

/** One funnel (the quote editor edits one), or every live funnel of a quote (the Section Studio opened from it). */
export async function storedLookKinds(db: D1Database, cache: KVNamespace,
  of: { funnelPublicId: string } | { quoteId: number }): Promise<string[]> {
  const query = "funnelPublicId" in of
    ? db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").bind(of.funnelPublicId)
    : of.quoteId > 0 ? db.prepare("SELECT theme_json FROM leadgen_funnels WHERE quote_id = ? AND status != 'archived'").bind(of.quoteId) : null;
  if (!query) return [];
  const { results } = await query.all<{ theme_json: string | null }>();
  const kinds = new Set<string>();
  const themeIds = new Set<string>();
  for (const row of results ?? []) {
    const theme = parse(row.theme_json);
    if (!isObj(theme)) continue;
    // A frame picker does not take over the role's other controls (including the free-text list itself).
    if (isObj(theme.looks)) for (const [kind, values] of Object.entries(theme.looks)) {
      if (isObj(values) && Object.keys(values).every(key => frameMarkup(kind, key) || indexedLookOffered(kind, key, "funnel"))) continue;
      kinds.add(kind);
    }
    if (typeof theme.theme_id === "string" && theme.theme_id.trim()) themeIds.add(theme.theme_id);
  }
  for (const id of themeIds) {
    const record = await getThemeRecord(cache, id).catch(() => null);
    if (isObj(record?.looks)) for (const kind of Object.keys(record.looks)) kinds.add(kind);
  }
  return [...kinds];
}
