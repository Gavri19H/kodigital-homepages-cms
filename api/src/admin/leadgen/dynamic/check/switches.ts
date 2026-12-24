import { openingLander } from "../../../../public/leadgen/serve";
import { isRecord, type CheckFinding, type CheckRule } from "./traps";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { dynRuleFieldProviders } from "../../../../public/leadgen/dynamic/registry";

// Settings that look switched on but do nothing until another one is set.

type LanderRow = Parameters<typeof openingLander>[0] & { public_id: string; variant_label: string; funnel: string };

// R7-184. serve.ts openingLander is the only reader of the lander: it also needs the pop-up switch and something to show.
export const landerClosed: CheckRule = async (model, { db }) => {
  const { results } = await db.prepare(`SELECT v.public_id, v.variant_label, f.funnel_name AS funnel, v.lander_enabled,
      v.lander_headline, v.lander_subheadline, v.lander_hero_media_url, v.lander_cta_json
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' AND v.lander_enabled <> 0 ORDER BY v.id`)
    .bind(model.quote.id).all<LanderRow>();
  return results.filter(variant => !openingLander(variant)).map((variant): CheckFinding => {
    // The same lander with the switch on tells which of the two is missing.
    const filled = openingLander({ ...variant, lander_cta_json: { dynamic_popup: true } }) !== "";
    return { rule: "lander_closed", key: `lander_closed.${variant.public_id}`, level: "warning",
      message: `“${variant.funnel}” (variant ${variant.variant_label}): “Enable opening lander” is on, but visitors never see the lander. ` + (filled
        ? "Also turn on “Show lander as a pop-up on dynamic pages” in Funnel settings."
        : "Give it a headline, a subheadline or a picture in Funnel settings, and turn on “Show lander as a pop-up on dynamic pages”.") };
  });
};

// R7-338. A returning visitor is one with saved progress, and only Remember progress saves it (l12/client/progress.ts).
export const returningLink: CheckRule = model => {
  const flow = model.areas.flow;
  if (!isRecord(flow) || !Array.isArray(flow.links) || flow.remember) return [];
  const findings = new Map<string, CheckFinding>();
  for (const link of flow.links) {
    if (!isRecord(link) || link.who !== "returning" || typeof link.section !== "string") continue;
    const name = model.screens.find(screen => screen.section === link.section)?.sectionName;
    findings.set(link.section, { rule: "returning_link", key: `returning_link.${link.section}`, level: "warning",
      message: `The link to ${name ? `“${name}”` : "a screen"} is for returning visitors, but Remember progress is off, so it opens the ` +
        "first screen for everyone. Turn on “Remember progress” in the funnel's Flow settings, or let anyone open the link." });
  }
  return [...findings.values()];
};

// R7-260. The auction reads answers and visitor facts (auction/engine.ts); a "dyn:" value lives in the browser, so there it
// is always missing and a condition on it is never true, whatever its operator.
export const ruleNeverMatches: CheckRule = async (model, { db }) => {
  const { results } = await db.prepare(`SELECT r.public_id, r.rule_name, r.conditions_json, f.funnel_name AS funnel
    FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' AND r.enabled = 1 AND instr(r.conditions_json, '"dyn:') > 0
    ORDER BY r.id`).bind(model.quote.id).all<{ public_id: string; rule_name: string | null; conditions_json: string; funnel: string }>();
  if (!results.length) return [];
  ensureDynamicRegistered();
  const offered = (await Promise.all(dynRuleFieldProviders().map(provider => provider.fields({ db, quoteId: model.quote.id })))).flat();
  const labels = new Map(offered.map(field => [field.internal_field, field.label]));
  const findings: CheckFinding[] = [];
  for (const rule of results) {
    const { groups } = JSON.parse(rule.conditions_json) as { groups?: unknown };
    const fields = new Set((Array.isArray(groups) ? groups : []).flatMap(group =>
      isRecord(group) && typeof group.field === "string" && group.field.startsWith("dyn:") ? [group.field] : []));
    for (const field of fields) {
      findings.push({ rule: "rule_never_matches", key: `rule_never_matches.${rule.public_id}.${field}`, level: "warning",
        message: `“${rule.funnel}”: the eligibility rule${rule.rule_name ? ` “${rule.rule_name}”` : ""} asks for “${labels.get(field) ?? field}”. ` +
          "The auction does not know that value, so this condition never matches. Pick another field." });
    }
  }
  return findings;
};

export const RULES: readonly CheckRule[] = [landerClosed, returningLink, ruleNeverMatches];
