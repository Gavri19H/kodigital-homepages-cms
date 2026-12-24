import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../../public/leadgen/components/presets";
import { fieldsOf } from "../../../../leadgen/answers";
import { isRecord, walkContent, type CheckFinding, type CheckRule } from "./traps";

type Row = { section: string; question_id: string; question_key: string; internal_field: string; field: string; offer: string; request: string | null };

function fieldsIn(request: string): Set<unknown> | null {
  try {
    const children = (JSON.parse(request) as { root?: { children?: unknown } } | null)?.root?.children;
    return Array.isArray(children) ? new Set(children.map(child => isRecord(child) ? child.path : undefined)) : null;
  } catch {
    return null;
  }
}

function questionName(nodes: readonly unknown[], row: Row): string {
  let label = "";
  walkContent(nodes, node => { if (isRecord(node) && node.question_id === row.question_id && isRecord(node.props) && typeof node.props.label === "string") label ||= node.props.label.trim(); });
  return label || row.question_key || row.internal_field || row.question_id;
}

// REQUESTS row 2986 (4). A partner row finds its answer by name. When its question no longer saves under that name, the
// partner gets nothing, or the answer of another question that does; the editor shows the row as mapped all the same.
// The other half: the row names a field that the version of the offer's request in use doesn't have, so the answer goes nowhere.
export const lostPartnerFields: CheckRule = async (model, { db }) => {
  const screens = new Map(model.screens.map(screen => [screen.section, screen]));
  if (!screens.size) return [];
  const { results } = await db.prepare(`SELECT s.public_id AS section, m.question_id, m.internal_field, m.offer_payload_field_path AS field,
      m.question_key, o.offer_name AS offer, p.schema_json AS request FROM leadgen_section_answer_maps m
      JOIN leadgen_sections s ON s.id = m.section_id JOIN leadgen_offers o ON o.id = m.offer_id
      LEFT JOIN leadgen_offer_payload_schemas p ON p.id = o.active_payload_schema_id
      WHERE s.public_id IN (SELECT value FROM json_each(?)) ORDER BY m.id`)
    .bind(JSON.stringify([...screens.keys()])).all<Row>();
  const findings = new Map<string, CheckFinding>();
  const saved = new Map<string, Set<string> | null>(); // null = the section can't be read in full: nothing is claimed
  const requests = new Map<string, Set<unknown> | null>(); // null = the list of fields can't be read: nothing is claimed
  for (const row of results) {
    const screen = screens.get(row.section)!;
    if (row.request && !requests.has(row.request)) requests.set(row.request, fieldsIn(row.request));
    const fields = row.request ? requests.get(row.request) : null; // no version in use: nothing is sent at all, which is said elsewhere
    if (fields && !fields.has(row.field)) {
      const key = `partner_field_gone.${row.section}.${row.question_id}.${row.offer}.${row.field}`;
      findings.set(key, { rule: "partner_field_gone", key, level: "warning", section: row.section, qid: row.question_id, tab: "action",
        message: `“${screen.sectionName}”: the question “${questionName(screen.nodes, row)}” fills “${row.field}” of ${row.offer}, but the version of ${row.offer} in use has no such field, ` +
          "so the partner doesn't get this answer. Under “Where the answer goes” pick the field again, or set it to “not mapped”." });
      continue;
    }
    if (!saved.has(row.section)) {
      const nodes = screen.nodes as readonly LeadgenComponentNode[];
      const claims = collectAnswerKeyClaims(nodes);
      saved.set(row.section, !walkContent(screen.nodes, () => {}) ? null : new Set(flattenComponents(nodes)
        .flatMap(node => fieldsOf(node, foreignAnswerKeysIn(claims, node)).map(spec => JSON.stringify([node.question_id, spec.field])))));
    }
    const names = saved.get(row.section);
    if (!names || names.has(JSON.stringify([row.question_id, row.internal_field]))) continue;
    const key = `lost_partner_field.${row.section}.${row.question_id}.${row.offer}.${row.field}`;
    findings.set(key, { rule: "lost_partner_field", key, level: "warning", section: row.section, qid: row.question_id, tab: "action",
      message: `“${screen.sectionName}”: ${row.offer} takes “${row.field}” from an answer named ${row.internal_field || "(empty)"}, but this question ` +
        `doesn't save under that name, so the partner gets nothing or another question's answer. Under “Where the answer goes” set the ` +
        "field to “not mapped”, then pick it again." });
  }
  return [...findings.values()];
};
