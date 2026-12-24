import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import { winningThemeId, withFunnelOwnValues } from "../../../../public/leadgen/designs/theme";
import { getThemeRecord } from "../../../../public/leadgen/designs/theme-store";

/** The saved theme a version is drawn with, as the visitor page picks it (the version's own before the funnel's), or
 *  null: none picked, deleted, or not readable now. A check then reads the colours it read without one. */
export async function savedThemeOf(cache: KVNamespace | undefined, funnelTheme: unknown, frameOverrides: unknown): Promise<ThemeRecord | null> {
  const id = winningThemeId(funnelTheme, frameOverrides);
  if (id === null || !cache) return null;
  return withFunnelOwnValues(await getThemeRecord(cache, id).catch(() => null), funnelTheme);
}
