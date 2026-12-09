import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens, validateTheme, WCAG_AA_MIN_CONTRAST } from "../../../../public/leadgen/designs/theme";
import { parseJsonColumn } from "../../offers-handlers";
import { isRecord, walkNodes, type CheckFinding, type CheckRule } from "./traps";

interface VariantTheme {
  variant: string;
  funnel_design_id: string;
  theme_json: string | null;
  frame_overrides_json: string | null;
}

function tokensForContrast(row: VariantTheme) {
  // readFunnelV25State and computeVariantV25Problems, quotes-handlers.ts
  // at f7384aae:7838-7842,8312-8355. Only a validated override palette participates.
  const funnelTheme = parseJsonColumn(row.theme_json);
  const theme = isRecord(funnelTheme) ? validateTheme(funnelTheme).theme : null;
  const frame = parseJsonColumn(row.frame_overrides_json);
  const override = isRecord(frame) && isRecord(frame.theme) ? validateTheme(frame.theme).theme : null;
  const overridesTheme = override && isRecord(override.palette) ? { palette: override.palette } : null;

  // Same v2.5 data gate and variant design as the publish lint at :8364-8378.
  if (theme === null && overridesTheme === null) return null;
  return resolveTokens(getFunnelDesign(row.funnel_design_id), theme, overridesTheme);
}

export const timerReadable: CheckRule = async (model, { db }) => {
  const timers: { variant: string | null; section: string; qid?: string; partKey: string }[] = [];
  for (const { variant, section, nodes } of model.screens) {
    let ordinal = 0;
    walkNodes(nodes, node => {
      if (node.type !== "Timer") return;
      ordinal++;
      timers.push({ variant, section, qid: node.question_id, partKey: node.question_id || `#${ordinal}` });
    });
  }
  if (!timers.length) return [];

  const { results } = await db.prepare(`SELECT v.public_id AS variant, v.funnel_design_id, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'
    ORDER BY f.id, v.variant_label, v.id`).bind(model.quote.id).all<VariantTheme>();

  const findings = new Map<string, CheckFinding>();
  for (const row of results) {
    // Shared placements have no variant and can be seen in every active version of this quote.
    const placed = timers.filter(timer => timer.variant === null || timer.variant === row.variant);
    if (!placed.length) continue;
    const tokens = tokensForContrast(row);
    if (!tokens) continue;
    // timer/model.ts:3-9,41-43 stores the timer ID (K7b-15) and look (K7b-33) but no colour roles.
    // timer/render.ts:4-7 uses the catalogue's Text and Cards and pop-ups roles.
    const verdict = contrastRatioAA(tokens.roles.text_primary, tokens.roles.card_background);
    if (verdict === null || verdict.passes) continue;
    for (const { section, qid, partKey } of placed) {
      const key = `timer_unreadable.${row.variant}.${section}.${partKey}`;
      findings.set(key, {
        key, rule: "timer_unreadable", level: "warning", section, qid, tab: "style",
        message: `Timer digits are hard to read on this theme (${verdict.ratio}:1, needs ${WCAG_AA_MIN_CONTRAST}:1)`,
      });
    }
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = [timerReadable];
