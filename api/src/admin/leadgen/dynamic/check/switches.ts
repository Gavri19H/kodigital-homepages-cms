import { openingLander } from "../../../../public/leadgen/serve";
import { isRecord, type CheckFinding, type CheckRule } from "./traps";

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

export const RULES: readonly CheckRule[] = [landerClosed, returningLink];
