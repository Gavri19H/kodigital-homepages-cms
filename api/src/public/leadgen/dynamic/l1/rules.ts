import { registerDynRuleFieldProvider, registerDynServerRuleEvaluator } from "../registry";
import { l1RuleFields, readL1Settings } from "./area";
import { noDateRuleFields } from "./no-date";

/** "No specific date" of each date question that offers it, on the quote's own screens and its funnels'. */
async function noDateFields(db: D1Database, quoteId: number) {
  if (!quoteId) return [];
  const { results } = await db.prepare(`
    SELECT s.id, s.section_name, s.content_json
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    WHERE (p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )) AND s.content_json LIKE '%"add_no_specific"%'
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quoteId, quoteId).all<{ id: number; section_name: string; content_json: string | null }>();
  if (!results?.length) return [];
  const { questionRuleFields } = await import("../../../../admin/leadgen/rule-fields");
  return noDateRuleFields(results, questionRuleFields(results));
}

export function registerL1RuleFields(): void {
  registerDynRuleFieldProvider({
    lane: "l1",
    async fields({ db, quoteId }) {
      return [...l1RuleFields(await readL1Settings(db, quoteId)), ...await noDateFields(db, quoteId)];
    },
  });
  // Claim the prefix for save-time validation. Calculation, timer and "No specific date" values exist only in the browser.
  registerDynServerRuleEvaluator({ lane: "l1", prefix: "dyn:l1:", value: () => undefined });
}
