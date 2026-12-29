import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { dynComponents } from "../../../../public/leadgen/dynamic/registry";
import type { CheckModel, CheckScreen, CheckNode, CheckFinding, CheckLevel, CheckRule, CheckContext } from "./traps";
import { isRecord, walkNodes } from "./traps";
import { servedFirstSql } from "../../../../leadgen/served-version";
export async function isLiveQuote(db: D1Database, quoteId: number): Promise<boolean> {
  // quotes-handlers.ts:6659-6665 reads the site links; :8407-8419 stores enabled as 1 or 0.
  return Boolean(await db.prepare(
    "SELECT 1 FROM leadgen_site_quotes WHERE quote_id = ? AND enabled = 1 LIMIT 1",
  ).bind(quoteId).first());
}

export type PublishState = "live" | "paused" | "draft";

/** Paused: it has a site link, all are off, and one was on once. Nothing stores that directly: every writer of updated_at leaves a link
 *  that was never on with both dates alike (T327), so a date later than created_at says it. A link that was off and touched
 *  before that release may carry a later date too (S0 counted the live ones on 24 December: none). */
export async function publishStateOf(db: D1Database, quoteId: number): Promise<PublishState> {
  const row = await db.prepare("SELECT MAX(enabled) AS live, MAX(updated_at > created_at) AS paused FROM leadgen_site_quotes WHERE quote_id = ?")
    .bind(quoteId).first<{ live: number | null; paused: number | null }>();
  return row?.live ? "live" : row?.paused ? "paused" : "draft";
}

const STRANDS = new Set(["dead_end", "back_only", "nothing_after_payment", "email_before_checkout", "price_list_coupon", "checkout_not_connected"]);
/** Whether a finding stops publishing. Missing payment keys always do. A live funnel is warned about the rest; a paused one is refused
 *  only for what leaves a visitor without a way on, or a buyer unable to pay (contract X80); a draft for every "block". Publish and Studio's Checks both ask here. */
export function publishLevel(rule: string, level: CheckLevel, state: PublishState): CheckLevel {
  if (level !== "block" || rule === "payment_keys" || state === "draft") return level;
  return state === "paused" && STRANDS.has(rule) ? "block" : "warning";
}

function partUsesNewFeature(node: CheckNode): boolean {
  const dyn = node.props?.dyn;
  return (isRecord(dyn) && Object.keys(dyn).length > 0) || dynComponents().some(def => def.type === node.type);
}

export function usesNewFeature(node: CheckNode | null, screen: CheckScreen | null): boolean {
  // registry.ts:258-274 tests projected dynamic keys and registered component types.
  // A finding on one part belongs to that part, even when a sibling uses the new engine.
  ensureDynamicRegistered();
  if (node) return partUsesNewFeature(node);
  if (!screen) return false;
  if (screen.displayMode === "popup" || screen.timing != null || (screen.dyn && Object.keys(screen.dyn).length > 0)) {
    return true;
  }
  let found = false;
  walkNodes(screen.nodes, part => { if (partUsesNewFeature(part)) found = true; });
  return found;
}

const liveChange = "live_change";

export function levelFor(
  f: CheckFinding, live: boolean, node: CheckNode | null, screen: CheckScreen | null,
): { level: CheckLevel; message: string } {
  if (live && f.rule !== liveChange && !usesNewFeature(node, screen)) {
    return { level: "warning", message: "Old finding on a live funnel: " + f.message };
  }
  return { level: f.level, message: f.message };
}

async function sharedSectionWarnings(db: D1Database, screens: readonly CheckScreen[]): Promise<CheckFinding[]> {
  const sections = [...new Set(screens.map(screen => screen.section))];
  if (!sections.length) return [];

  // sections-handlers.ts:1102-1122, SECTION_VARIANTS_SQL. Correlate its section ID
  // with each requested section, so the whole check uses one count query.
  const hasSettings = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind("leadgen_dyn_quote_settings").first();
  const settingsUsage = hasSettings ? ` OR f.quote_id IN (
    SELECT quote_id FROM leadgen_dyn_quote_settings WHERE instr(json, '"' || section.public_id || '"') > 0
  )` : "";
  const sectionVariants = `SELECT v.id FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE v.status = 'active' AND f.status = 'active' AND (
      v.id IN (SELECT variant_id FROM leadgen_funnel_variant_sections WHERE section_id = section.id)
      OR f.quote_id IN (
        SELECT quote_id FROM leadgen_funnel_variant_sections WHERE section_id = section.id
        UNION SELECT p.quote_id FROM leadgen_funnel_variant_sections s JOIN leadgen_funnel_pages p ON p.id = s.page_id
          WHERE s.section_id = section.id AND p.quote_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_page_slots slot WHERE slot.page_id = p.id)
      )${settingsUsage}
    )`;

  // sections-handlers.ts:2820-2826, the count returned by GET /sections/:id/usage.
  const counts = await db.prepare(`SELECT section.public_id, section.section_name, (
    SELECT COUNT(DISTINCT f.id)
    FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id = v.funnel_id
    JOIN leadgen_quotes q ON q.id = f.quote_id
    JOIN leadgen_site_quotes sq ON sq.quote_id = q.id AND sq.enabled = 1
    WHERE v.id IN (${sectionVariants})
  ) AS live_funnels
  FROM json_each(?) requested JOIN leadgen_sections section ON section.public_id = requested.value
  ORDER BY requested.key`).bind(JSON.stringify(sections)).all<{ public_id: string; section_name: string; live_funnels: number }>();
  return counts.results.filter(row => row.live_funnels > 1).map(row => ({
    rule: liveChange, level: "warning", section: row.public_id, key: `live_change.section.${row.public_id}`,
    message: `${row.section_name} is used in ${row.live_funnels} live funnels`,
  }));
}

/** R7-233: a version no visitor gets keeps its own screens open for changes without the live question (REACHABLE_VARIANT_SQL in
 *  sections-handlers.ts). They go out as they are once a test starts or the first version is deleted. */
async function waitingVersions(db: D1Database, quoteId: number): Promise<CheckFinding[]> {
  const { results } = await db.prepare(`WITH versions AS (
      SELECT v.id, v.public_id, v.variant_label, f.funnel_name,
        FIRST_VALUE(v.id) OVER own AS first_id, FIRST_VALUE(v.variant_label) OVER own AS first_label
      FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM leadgen_funnel_ab_tests ab WHERE ab.funnel_id = f.id AND ab.status = 'running')
      WINDOW own AS (PARTITION BY f.id ORDER BY ${servedFirstSql("v.")}))
    SELECT public_id, variant_label, funnel_name, first_label FROM versions
    WHERE id <> first_id AND EXISTS (SELECT 1 FROM leadgen_funnel_variant_sections p WHERE p.variant_id = versions.id
      AND p.section_id NOT IN (SELECT section_id FROM leadgen_funnel_variant_sections WHERE variant_id = versions.first_id))
    ORDER BY id`).bind(quoteId).all<{ public_id: string; variant_label: string; funnel_name: string; first_label: string }>();
  return results.map(row => ({
    rule: liveChange, level: "warning", key: `live_change.version.${row.public_id}`,
    message: `Version ${row.variant_label} of ${row.funnel_name} has no visitors now. When an A/B test starts or version ${row.first_label} is deleted, they get it as it stands then, so look through its screens first.`,
  }));
}

export const liveChangeRows: CheckRule = async (model: CheckModel, { db }: CheckContext) => {
  if (!model.live) return [];
  const [rows, waiting] = await Promise.all([sharedSectionWarnings(db, model.screens), waitingVersions(db, model.quote.id)]);
  rows.push(...waiting);
  const firstDynamic = model.screens.find(screen => usesNewFeature(null, screen));
  if (firstDynamic) {
    rows.push({ rule: liveChange, level: "warning", key: "live_change.engine", section: firstDynamic.section,
      message: "This switches the page to the new page engine" });
  }
  const area = model.areas.connectors;
  if (model.funnels.some(funnel => funnel.meta_pixel_id?.trim()) && isRecord(area) && Array.isArray(area.connectors)
      && area.connectors.some(connector => isRecord(connector) && connector.kind === "facebook")) {
    rows.push({ rule: liveChange, level: "warning", key: "live_change.facebook",
      message: "Facebook tracking will move from the funnel pixel to the connection" });
  }
  return rows;
};
