import { projectPopups } from "../../../../public/leadgen/dynamic/l7/popups-model";
import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import type { LeadgenSectionRow } from "../../db-types";

type ScreenRow = Pick<LeadgenSectionRow, "public_id" | "section_name" | "headline_text" | "display_mode"> & { content_json?: string | null };
type Part = { question_key?: unknown; internal_field?: unknown; props?: { label?: unknown; dyn?: Record<string, unknown> }; children?: unknown };

// "Copy a value" can copy a hidden answer from page memory. List the quote's
// hidden-typing questions by the reference the visitor runtime resolves.
function hiddenAnswers(rows: ScreenRow[]): { ref: string; label: string }[] {
  const found = new Map<string, string>();
  function walk(parts: unknown, sectionName: string): void {
    if (!Array.isArray(parts)) return;
    for (const part of parts as Part[]) {
      if (!part || typeof part !== "object") continue;
      walk(part.children, sectionName);
      const dyn = part.props?.dyn;
      if (!dyn || typeof dyn !== "object" || !("hidden_typing" in dyn || dyn.secret === true)) continue;
      const name = typeof part.question_key === "string" && part.question_key ? part.question_key : part.internal_field;
      if (typeof name !== "string" || !/^[A-Za-z0-9_-]+$/.test(name)) continue;
      const label = typeof part.props?.label === "string" && part.props.label.trim() ? part.props.label.trim() : sectionName;
      if (!found.has("answer:" + name)) found.set("answer:" + name, label);
    }
  }
  for (const row of rows) {
    try {
      walk((JSON.parse(row.content_json ?? "{}") as { components?: unknown }).components, row.section_name);
    } catch { /* A damaged section lists no answers. */ }
  }
  return [...found].map(([ref, label]) => ({ ref, label }));
}

export const screensHandler: DynAdminRoute["handler"] = async c => {
  // The admin selector imports the public resolver, which loads this lane.
  const { idSelector, parseJsonColumn } = await import("../../offers-handlers");
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return c.json({ error: "Funnel not found" }, 404);

  const db = c.env.DB;
  const quote = await db.prepare(`
    SELECT q.id, settings.json FROM leadgen_quotes q
    LEFT JOIN leadgen_dyn_quote_settings settings ON settings.quote_id = q.id AND settings.area = ?
    WHERE q.id = ? OR q.public_id = ?
  `).bind("popups", selector.column === "id" ? selector.value : null, selector.column === "public_id" ? selector.value : null)
    .first<{ id: number; json: string | null }>();
  if (!quote) return c.json({ error: "Funnel not found" }, 404);

  const sections = await db.prepare(`
    SELECT s.public_id, s.section_name, s.headline_text, s.display_mode, s.content_json
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    ) OR (s.display_mode = ? AND p.page_id IN (
      SELECT page.id FROM leadgen_funnel_pages page WHERE page.quote_id = ?
        AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = page.id)
    ))
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quote.id, quote.id, "popup", quote.id).all<ScreenRow>();

  // Keep placement order for existing destinations. Append L7's active rule
  // targets in first-reference order, including pop-ups with a manual trigger.
  const { rules } = projectPopups(parseJsonColumn(quote.json));
  const unplaced = new Set(rules.map(rule => rule.popup));
  for (const section of sections.results) unplaced.delete(section.public_id);
  if (unplaced.size) {
    const attached = await db.prepare(`
      SELECT s.public_id, s.section_name, s.headline_text, s.display_mode
      FROM json_each(?) ref JOIN leadgen_sections s ON s.public_id = ref.value
      WHERE s.display_mode = ? AND s.status = ?
      ORDER BY ref.key
    `).bind(JSON.stringify([...unplaced]), "popup", "active").all<ScreenRow>();
    sections.results.push(...attached.results);
  }

  const secrets = hiddenAnswers(sections.results);
  const screens = sections.results.map(section => ({
    id: section.public_id,
    name: section.section_name,
    headline: section.headline_text ?? "",
    popup: section.display_mode === "popup",
  }));
  // Quotes without hidden answers keep their original response.
  return c.json(secrets.length ? { screens, secrets } : { screens });
};
