import { fieldsOf } from "../../../leadgen/answers";
import { flattenComponents, type LeadgenAnswerType } from "../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../public/leadgen/components/presets";
import { parseSectionComponents } from "../../../public/leadgen/config-dto";
import { dynReadyVariables, dynVariableSources, type DynReadyVariable } from "../../../public/leadgen/dynamic/registry";
import { idSelector, type AdminContext } from "../offers-handlers";
import { questionRuleFields, type RuleBuilderField } from "../rule-fields";

type ValueType = DynReadyVariable["valueType"];
type VariableItem = Pick<DynReadyVariable, "id" | "label" | "valueType"> & { example?: string };
interface SectionRow {
  id: number;
  section_name: string;
  content_json: string | null;
}

function valueTypeOf(answerType: LeadgenAnswerType | "date" | undefined, choices: RuleBuilderField["stored_choices"]): ValueType {
  switch (answerType) {
    case "date":
    case "number": return answerType;
    case "currency": return "money";
    case "boolean": return "bool";
    case "enum":
      if (choices?.length && choices.every(choice => typeof choice.stored === "number")) return "number";
      if (choices?.length && choices.every(choice => typeof choice.stored === "boolean")) return "bool";
      return "text";
    default: return "text";
  }
}

function answerVariables(sections: SectionRow[]): VariableItem[] {
  // Rule fields supply the operator's labels and choices. The answer normalizer
  // supplies the recorded type, including sub-fields such as a dual slider's bounds.
  const types = new Map<string, LeadgenAnswerType | "date">();
  for (const section of sections) {
    const nodes = parseSectionComponents(section.content_json ?? "");
    const claims = collectAnswerKeyClaims(nodes);
    for (const node of flattenComponents(nodes)) {
      if (!node || typeof node !== "object") continue;
      for (const { field, answerType } of fieldsOf(node, foreignAnswerKeysIn(claims, node))) {
        if (!types.has(field)) types.set(field, node.type === "DateQuestion" ? "date" : answerType);
      }
    }
  }
  return questionRuleFields(sections).map(field => ({
    id: `answer:${field.internal_field}`,
    label: field.label,
    valueType: valueTypeOf(types.get(field.internal_field), field.stored_choices),
    example: field.choices?.[0]?.label,
  }));
}

export async function listVariablesHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return c.json({ error: "Quote not found" }, 404);
  const quote = await db.prepare(selector.column === "id"
    ? "SELECT id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number }>();
  if (!quote) return c.json({ error: "Quote not found" }, 404);

  // The shared first page belongs to the quote directly. Other placements,
  // including slot candidates, belong to one of its funnels' variants.
  const sections = await db.prepare(`
    SELECT s.id, s.section_name, s.content_json
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quote.id, quote.id).all<SectionRow>();
  const groups = new Map<string, VariableItem[]>([["Answers", answerVariables(sections.results)]]);
  function append({ group, id, label, valueType, example }: VariableItem & { group: string }) {
    const item = { id, label, valueType, example };
    const items = groups.get(group);
    if (items) items.push(item);
    else groups.set(group, [item]);
  }
  for (const variable of dynReadyVariables()) append(variable);
  for (const source of dynVariableSources()) {
    for (const variable of await source.list({ db, quoteId: quote.id })) append(variable);
  }
  return c.json({ groups: Array.from(groups, ([group, items]) => ({ group, items })) });
}
