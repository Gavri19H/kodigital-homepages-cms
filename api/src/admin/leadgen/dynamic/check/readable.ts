import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { readButtonStyle, contrastRatioAA, editorThemeJson, resolveTokens, validateTheme, WCAG_AA_MIN_CONTRAST } from "../../../../public/leadgen/designs/theme";
import { parseJsonColumn } from "../../offers-handlers";
import { fixUrl } from "./fix-links";
import { savedThemeOf } from "./saved-theme";
import { isRecord, walkNodes, type CheckContext, type CheckFinding, type CheckModel, type CheckRule } from "./traps";

interface VariantTheme {
  funnel: string;
  funnel_name: string;
  variant: string;
  variant_label: string;
  funnel_design_id: string;
  theme_json: string | null;
  frame_overrides_json: string | null;
}

function variantThemes(db: D1Database, quoteId: number) {
  return db.prepare(`SELECT f.public_id AS funnel, f.funnel_name, v.public_id AS variant, v.variant_label,
      v.funnel_design_id, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'
    ORDER BY f.id, v.variant_label, v.id`).bind(quoteId).all<VariantTheme>();
}

async function tokensForContrast(row: VariantTheme, cache?: KVNamespace) {
  // readFunnelV25State and computeVariantV25Problems, quotes-handlers.ts
  // at f7384aae:7838-7842,8312-8355. Only a validated override palette participates.
  // S2-R7: looks / the engine marker are not theme data (a looks-only funnel has no theme to check).
  const funnelTheme = editorThemeJson(parseJsonColumn(row.theme_json));
  const theme = isRecord(funnelTheme) ? validateTheme(funnelTheme).theme : null;
  const frame = parseJsonColumn(row.frame_overrides_json);
  const override = isRecord(frame) && isRecord(frame.theme) ? validateTheme(frame.theme).theme : null;
  const overridesTheme = override && isRecord(override.palette) ? { palette: override.palette } : null;

  // Same v2.5 data gate and variant design as the publish lint at :8364-8378.
  const saved = await savedThemeOf(cache, parseJsonColumn(row.theme_json), frame);
  if (theme === null && overridesTheme === null && saved === null) return null;
  return resolveTokens(getFunnelDesign(row.funnel_design_id), theme, overridesTheme, saved);
}

export const timerReadable: CheckRule = async (model, { db, cache }) => {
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

  const { results } = await variantThemes(db, model.quote.id);

  const findings = new Map<string, CheckFinding>();
  for (const row of results) {
    // Shared placements have no variant and can be seen in every active version of this quote.
    const placed = timers.filter(timer => timer.variant === null || timer.variant === row.variant);
    if (!placed.length) continue;
    const tokens = await tokensForContrast(row, cache);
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

type TextFinding = Omit<CheckFinding, "level"> & { level: "warning" | "ok"; fix_url: string; theme_context: string };

// Studio also shows a positive verdict. Publish already checks these exact pairs
// in computeVariantV25Problems (quotes-handlers.ts:8376–8395).
export async function textReadable(model: CheckModel, { db, cache }: CheckContext): Promise<TextFinding[]> {
  if (!model.screens.length) return [];
  const variants = new Set(model.screens.map(screen => screen.variant));
  const findings: TextFinding[] = [];
  const { results } = await variantThemes(db, model.quote.id);
  for (const row of results) {
    if (!variants.has(null) && !variants.has(row.variant)) continue;
    const tokens = await tokensForContrast(row, cache);
    if (!tokens) continue;
    const theme = { rule: "text_readable", key: `text_readable.${row.variant}`, level: "warning", message: "" } as const;
    const base = { ...theme, theme_context: `${row.funnel_name} · ${row.variant_label}`,
      fix_url: fixUrl(theme, model) + "?variant=" + encodeURIComponent(row.variant) + "#tab=themes&funnel=" + encodeURIComponent(row.funnel) };
    const outline = readButtonStyle(tokens.design)?.fill === "outline";
    const ink = outline && !("buttonTextChosen" in tokens.design) ? tokens.design.color.primary : tokens.button_defaults.color;
    const pairs = [
      [ink, outline ? tokens.roles.card_background : tokens.button_defaults.background, "Button text on the button background", "button_primary_bg"],
      [tokens.roles.text_primary, tokens.roles.page_background, "Text on the page background", "page_background"],
    ] as const;
    let allPass = true;
    for (const [fg, ground, label, bg] of pairs) {
      const verdict = contrastRatioAA(fg, ground);
      if (verdict?.passes) continue;
      allPass = false;
      if (verdict) findings.push({ ...base, key: `${base.key}.${bg}`,
        message: `${label} is hard to read on this theme (${verdict.ratio}:1, needs ${WCAG_AA_MIN_CONTRAST}:1)`,
      });
    }
    if (allPass) findings.push({ ...base, level: "ok", message: "Text is readable on this theme" });
  }
  return findings;
}
