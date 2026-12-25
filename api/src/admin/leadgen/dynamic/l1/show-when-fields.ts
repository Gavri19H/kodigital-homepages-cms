import type { RuleBuilderField } from "../../rule-fields-visitor";
import { LINK_READY } from "../../../../public/leadgen/dynamic/l1/link-rule";
import { ANSWER_RULE_PREFIX, READY_RULE_PREFIX } from "../../../../public/leadgen/dynamic/l1/rule-refs";
import { readL12SettingsRow } from "../../../../public/leadgen/dynamic/l12/area";
import { quoteHasCheckout } from "../../../../public/leadgen/dynamic/l9/rules";
import { dynReadyVariables, dynVariableSources } from "../../../../public/leadgen/dynamic/registry";

export type ShowWhenField = RuleBuilderField & { show_when_only: true };
type PlacedRow = { id: number; section_name: string; content_json: string | null; variant_id: number | null };

// The visitor's page fills a lane's values only with that lane's part or settings in the funnel,
// so a value is offered only where it can be known. The link's words are known in every funnel (l1-link). "This moment" values and the ad record exist
// only while an event is sent; the ranked-list values only inside a list's own items.
async function knownLanes(db: D1Database, quoteId: number, rows: readonly PlacedRow[]): Promise<Set<string>> {
  const lanes = new Set(["l1"]);
  if (quoteId <= 0) return lanes;
  const [flow, checkout, connectors] = await Promise.all([
    readL12SettingsRow(db, quoteId), quoteHasCheckout(db, quoteId),
    db.prepare("SELECT 1 FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").bind(quoteId).first(),
  ]);
  if (flow) lanes.add("l12");
  if (checkout) lanes.add("l9");
  if (connectors) lanes.add("l11");
  if (rows.some(row => row.content_json?.includes('"ready:answer_label"'))) lanes.add("l2");
  return lanes;
}

// The screens before this one in at least one funnel version; every screen while it is not placed yet.
function earlierRows(rows: readonly PlacedRow[], sectionId: number | undefined): PlacedRow[] {
  const others = rows.filter(row => row.id !== sectionId);
  if (!rows.some(row => row.id === sectionId)) return others;
  const shared = rows.filter(row => row.variant_id === null);
  const orders = [...new Set(rows.map(row => row.variant_id))].map(variant =>
    variant === null ? shared : [...shared, ...rows.filter(row => row.variant_id === variant)]);
  const before = new Set(orders.flatMap(order => order.slice(0, Math.max(0, order.findIndex(row => row.id === sectionId))).map(row => row.id)));
  return others.filter(row => before.has(row.id));
}

export async function showWhenFields(db: D1Database, quoteId: number, sectionId?: number): Promise<ShowWhenField[]> {
  const ready = dynReadyVariables();
  if (!ready.some(variable => variable.lane === "l1")) return [];
  // The funnel's own link words (Extra click ID names), as its Variables tab lists them.
  const own = quoteId > 0 ? (await Promise.all(dynVariableSources().filter(source => source.lane === "l12")
    .map(source => source.list({ db, quoteId })))).flat().filter(({ id }) => LINK_READY.test(id) && !ready.some(known => known.id === id)) : [];
  const variables = [...ready, ...own.map(variable => ({ ...variable, lane: "l12" }))];
  const { results: rows } = quoteId > 0 ? await db.prepare(
    `SELECT s.id AS id, s.section_name AS section_name, s.content_json AS content_json, fvs.variant_id AS variant_id
     FROM leadgen_funnel_variant_sections fvs
     JOIN leadgen_sections s ON s.id = fvs.section_id
     LEFT JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
     LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
     WHERE fvs.quote_id = ?1 OR f.quote_id = ?1
     ORDER BY fvs.position, fvs.id`,
  ).bind(quoteId).all<PlacedRow>() : { results: [] };
  const { questionRuleFields } = await import("../../rule-fields");
  const [lanes, answers] = [await knownLanes(db, quoteId, rows), questionRuleFields(earlierRows(rows, sectionId))];
  const yesNo = [{ label: "Yes", stored: true }, { label: "No", stored: false }];
  return [
    ...answers.map(field => ({ ...field, internal_field: ANSWER_RULE_PREFIX + field.internal_field,
      label: `${field.label} (earlier answer)`, show_when_only: true as const })),
    ...variables.filter(({ lane, id }) => (lanes.has(lane) || LINK_READY.test(id)) && !id.startsWith("ready:m_") && id !== "ready:ad_ids")
      .map(({ id, label, valueType }): ShowWhenField => ({
        internal_field: READY_RULE_PREFIX + id.slice("ready:".length), label, group: "visitor", show_when_only: true,
        ...((valueType === "number" || valueType === "money") && { value_type: "number" as const }),
        ...(valueType === "bool" && {
          choices: yesNo.map(choice => ({ value: String(choice.stored), label: choice.label })), stored_choices: yesNo }),
      })),
  ];
}
