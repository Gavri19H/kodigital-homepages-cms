import { openingLander } from "../../../../public/leadgen/serve";
import { isRecord, type CheckFinding, type CheckRule } from "./traps";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { dynRuleFieldProviders } from "../../../../public/leadgen/dynamic/registry";
import { funnelEngines } from "../../../../public/leadgen/look/engine-guard";
import { RELOCATED_RULE_TYPE_LABELS } from "../../ui-rules-builder";

// Settings that look switched on but do nothing until another one is set.

type LanderRow = Parameters<typeof openingLander>[0] & { public_id: string; variant_label: string; funnel: string; funnel_id: number; funnel_public_id: string };

// R7-184. serve.ts openingLander is the only reader of the lander: it also needs the pop-up switch and something to show, and
// it reads the lander for a page of the newer engine only.
export const landerClosed: CheckRule = async (model, { db, cache }) => {
  const { results } = await db.prepare(`SELECT v.public_id, v.variant_label, f.funnel_name AS funnel, f.id AS funnel_id, f.public_id AS funnel_public_id, v.lander_enabled,
      v.lander_headline, v.lander_subheadline, v.lander_hero_media_url, v.lander_cta_json
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' AND v.lander_enabled <> 0 ORDER BY v.id`)
    .bind(model.quote.id).all<LanderRow>();
  const engines = cache && results.length ? await funnelEngines(db, { CACHE: cache }, results.map(variant => variant.funnel_id)) : null;
  const older = (variant: LanderRow): boolean => engines?.get(variant.funnel_public_id) === "classic";
  return results.filter(variant => older(variant) || !openingLander(variant)).map((variant): CheckFinding => {
    // The same lander with the switch on tells which of the two is missing.
    const filled = openingLander({ ...variant, lander_cta_json: { dynamic_popup: true } }) !== "";
    return { rule: "lander_closed", key: `lander_closed.${variant.public_id}`, level: "warning",
      message: `“${variant.funnel}” (variant ${variant.variant_label}): “Enable opening lander” is on, but visitors never see the lander. ` + (older(variant)
        ? "This funnel is on the older engine, which has no opening lander."
        : filled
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
  const { results } = await db.prepare(`SELECT r.public_id, r.rule_name, r.rule_type, r.conditions_json, f.funnel_name AS funnel
    FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' AND r.enabled = 1 AND (instr(r.conditions_json, '"dyn:') > 0 OR NOT json_valid(r.conditions_json))
    ORDER BY r.id`).bind(model.quote.id).all<{ public_id: string; rule_name: string | null; rule_type: string; conditions_json: string; funnel: string }>();
  if (!results.length) return [];
  ensureDynamicRegistered();
  const offered = (await Promise.all(dynRuleFieldProviders().map(provider => provider.fields({ db, quoteId: model.quote.id })))).flat();
  const labels = new Map(offered.map(field => [field.internal_field, field.label]));
  const findings: CheckFinding[] = [];
  for (const rule of results) {
    const kind = RELOCATED_RULE_TYPE_LABELS[rule.rule_type];
    const name = `the ${kind ? kind + " " : ""}rule${rule.rule_name ? ` “${rule.rule_name}”` : ""}`;
    // S0-0151 (3): a check that throws stops the publish.
    let stored: unknown;
    try { stored = JSON.parse(rule.conditions_json); } catch {
      findings.push({ rule: "rule_unreadable", key: `rule_unreadable.${rule.public_id}`, level: "warning",
        message: `“${rule.funnel}”: ${name} can't be read, so it isn't checked. Set its conditions again and save it.` });
      continue;
    }
    const groups = isRecord(stored) ? stored.groups : undefined;
    const fields = new Set((Array.isArray(groups) ? groups : []).flatMap(group =>
      isRecord(group) && typeof group.field === "string" && group.field.startsWith("dyn:") ? [group.field] : []));
    for (const field of fields) {
      const label = labels.get(field);
      findings.push({ rule: "rule_never_matches", key: `rule_never_matches.${rule.public_id}.${field}`, level: "warning",
        message: `“${rule.funnel}”: ${name} asks for ${label ? `“${label}”` : "something only the visitor's page knows"}. ` +
          "The auction does not know that value, so this condition never matches. Pick another field." });
    }
  }
  return findings;
};

export const RULES: readonly CheckRule[] = ([landerClosed, returningLink, ruleNeverMatches] as CheckRule[]).map((rule): CheckRule => async (model, ctx) => (await rule(model, ctx)).map(found => ({ ...found, message: found.message.replace(/“[^”]*”|\([^)]*\)/g, "it") })));
