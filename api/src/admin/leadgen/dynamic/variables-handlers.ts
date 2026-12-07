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

function valueTypeOf(answerType: LeadgenAnswerType | "date", choices: RuleBuilderField["stored_choices"]): ValueType {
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

function ruleFieldsByName(sections: SectionRow[]): Map<string, RuleBuilderField> {
  return new Map(questionRuleFields(sections).map(field => [field.internal_field, field]));
}

function answerVariables(sections: SectionRow[]): VariableItem[] {
  const answers = new Map<string, VariableItem>();
  // The rules picker qualifies repeated labels across the quote and keeps the
  // first occurrence of each internal field. Use its wording for that occurrence.
  const firstFields = ruleFieldsByName(sections);
  for (const section of sections) {
    const nodes = parseSectionComponents(section.content_json ?? "");
    const claims = collectAnswerKeyClaims(nodes);
    let localFields: Map<string, RuleBuilderField> | undefined;
    for (const node of flattenComponents(nodes)) {
      if (!node || typeof node !== "object") continue;
      const recorded = fieldsOf(node, foreignAnswerKeysIn(claims, node));
      const [answer] = recorded;
      if (!answer) continue;
      let field = firstFields.get(answer.field);
      for (const spec of recorded) firstFields.delete(spec.field);
      const key = node.question_key;
      if (typeof key !== "string" || !key.trim() || answers.has(key)) continue;
      // A different question can reuse this storage field in another section.
      if (!field) {
        localFields ??= ruleFieldsByName([section]);
        field = localFields.get(answer.field);
      }
      if (!field) continue;
      // A multi-field question still has one variable. Its label names the
      // question as a whole, even when the rules picker names individual bounds.
      let label = field.label;
      if (answer.field !== node.internal_field) {
        const ownLabel = node.props?.label;
        label = (typeof ownLabel === "string" && ownLabel.trim()) || section.section_name;
      }
      answers.set(key, {
        id: `answer:${key}`,
        label,
        valueType: valueTypeOf(node.type === "DateQuestion" ? "date" : answer.answerType, field.stored_choices),
        example: field.choices?.[0]?.label,
      });
    }
  }
  return Array.from(answers.values());
}

export async function listVariablesHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const quoteId = c.req.query("quote_id");
  const groups = new Map<string, VariableItem[]>();
  function append({ group, id, label, valueType, example }: VariableItem & { group: string }) {
    const item = { id, label, valueType, example };
    const items = groups.get(group);
    if (items) items.push(item);
    else groups.set(group, [item]);
  }
  let quote: { id: number } | null = null;
  if (quoteId) {
    const selector = idSelector("quote", quoteId);
    if (!selector) return c.json({ error: "Quote not found" }, 404);
    quote = await db.prepare(selector.column === "id"
      ? "SELECT id FROM leadgen_quotes WHERE id = ?"
      : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
    ).bind(selector.value).first<{ id: number }>();
    if (!quote) return c.json({ error: "Quote not found" }, 404);

    // The first page belongs to the quote directly. Other placements, including
    // slot candidates, belong to one of its funnels' variants.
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
    groups.set("Answers", answerVariables(sections.results));
  }
  for (const variable of dynReadyVariables()) append(variable);
  if (quote) {
    const foundationItemsById = new Map<string, VariableItem>();
    for (const items of groups.values()) {
      for (const item of items) foundationItemsById.set(item.id, item);
    }
    for (const source of dynVariableSources()) {
      for (const variable of await source.list({ db, quoteId: quote.id })) {
        const existing = foundationItemsById.get(variable.id);
        if (existing) {
          existing.example = variable.example ?? existing.example;
        } else {
          append(variable);
        }
      }
    }
  }
  return c.json({ groups: Array.from(groups, ([group, items]) => ({ group, items })) });
}
