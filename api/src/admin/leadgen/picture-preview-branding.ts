import { resolveSiteBranding } from "../../leadgen/branding";
import { SITE_LINK_IS_HISTORY } from "../../leadgen/site-link";

export async function picturePreviewBranding(db: D1Database, section: string | null, quote: number, pickedSite?: string) {
  if (pickedSite) return resolveSiteBranding(db, pickedSite);
  if (!section && !quote) return null;
  const site = await db.prepare(`
    SELECT sq.site_id FROM leadgen_site_quotes sq
    WHERE ${SITE_LINK_IS_HISTORY} AND ((?1 > 0 AND sq.quote_id = ?1) OR (?1 = 0 AND sq.quote_id IN (
      SELECT COALESCE(s.quote_id, p.quote_id, f.quote_id)
      FROM leadgen_funnel_variant_sections s
      JOIN leadgen_sections section ON section.id = s.section_id
      LEFT JOIN leadgen_funnel_pages p ON p.id = s.page_id
      LEFT JOIN leadgen_funnel_variants v ON v.id = s.variant_id
      LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE section.public_id = ?2
    ))) ORDER BY sq.enabled DESC, sq.site_id LIMIT 1
  `).bind(quote, section).first<{ site_id: string }>();
  return site ? resolveSiteBranding(db, site.site_id) : null;
}
