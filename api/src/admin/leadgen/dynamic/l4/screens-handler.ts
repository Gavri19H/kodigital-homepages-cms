import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import type { LeadgenSectionRow } from "../../db-types";

type ScreenRow = Pick<LeadgenSectionRow, "public_id" | "section_name" | "headline_text" | "display_mode">;

export const screensHandler: DynAdminRoute["handler"] = async c => {
  // The admin selector imports the public resolver, which loads this lane.
  const { idSelector } = await import("../../offers-handlers");
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return c.json({ error: "Quote not found" }, 404);

  const db = c.env.DB;
  const quote = await db.prepare(selector.column === "id"
    ? "SELECT id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number }>();
  if (!quote) return c.json({ error: "Quote not found" }, 404);

  const sections = await db.prepare(`
    SELECT s.public_id, s.section_name, s.headline_text, s.display_mode
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quote.id, quote.id).all<ScreenRow>();

  const screens = sections.results.map(section => ({
    id: section.public_id,
    name: section.section_name,
    headline: section.headline_text ?? "",
    popup: section.display_mode === "popup",
  }));
  return c.json({ screens });
};
