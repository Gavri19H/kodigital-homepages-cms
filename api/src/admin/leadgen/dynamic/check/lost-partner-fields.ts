import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../../public/leadgen/components/presets";
import { fieldsOf } from "../../../../leadgen/answers";
import { walkContent, type CheckFinding, type CheckRule } from "./traps";

type Row = { section: string; question_id: string; internal_field: string; field: string; offer: string };

// REQUESTS row 2986 (4). A partner row finds its answer by name. When its question no longer saves under that name, the
// partner gets nothing, or the answer of another question that does; the editor shows the row as mapped all the same.
export const lostPartnerFields: CheckRule = async (model, { db }) => {
  const screens = new Map(model.screens.map(screen => [screen.section, screen]));
  if (!screens.size) return [];
  const { results } = await db.prepare(`SELECT s.public_id AS section, m.question_id, m.internal_field, m.offer_payload_field_path AS field,
      o.offer_name AS offer FROM leadgen_section_answer_maps m
      JOIN leadgen_sections s ON s.id = m.section_id JOIN leadgen_offers o ON o.id = m.offer_id
      WHERE s.public_id IN (SELECT value FROM json_each(?)) AND m.offer_payload_field_path <> '' ORDER BY m.id`)
    .bind(JSON.stringify([...screens.keys()])).all<Row>();
  const findings = new Map<string, CheckFinding>();
  const saved = new Map<string, Set<string> | null>(); // null = the section can't be read in full: nothing is claimed
  for (const row of results) {
    const screen = screens.get(row.section)!;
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
