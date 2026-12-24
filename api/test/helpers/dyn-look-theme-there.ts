// A funnel can name a saved theme, and the theme itself is not in the database but in the key-value store. A test that
// brings only the database draws such a funnel in the default design and measures a page nobody sees (24 December: the
// walk, card 007). So the drawing helpers ask here first, and a missing theme is red by its name.
import type { SqliteDb } from "./x06-a2-sqlite";

export async function themesThere(db: SqliteDb, store: { get(key: string): Promise<unknown> }): Promise<void> {
  const named = db.prepare(`SELECT public_id AS funnel, json_extract(theme_json, '$.theme_id') AS theme FROM leadgen_funnels
    WHERE json_valid(theme_json) AND json_extract(theme_json, '$.theme_id') IS NOT NULL`).all() as { funnel: string; theme: string }[];
  if (!named.length) return;
  const themes = JSON.parse((await store.get("lg-funnel-themes") as string | null) ?? "{}") as Record<string, unknown>;
  const gone = named.filter(n => !themes[n.theme]);
  if (gone.length) throw new Error(`the test has no saved theme for ${gone.map(g => `${g.funnel} (${g.theme})`).join(", ")}: `
    + "put the record \"lg-funnel-themes\" into its key-value store, or the page is drawn in the default design");
}
