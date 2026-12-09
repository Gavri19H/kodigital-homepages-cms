import { flattenComponents, type DynamicComponentNode, type LeadgenAnswerType } from "../../../public/leadgen/components/content-schema";
import { dynPartId, parseSectionComponents } from "../../../public/leadgen/config-dto";
import { answerRefNames } from "../../../public/leadgen/dynamic/l1/answer-key";
import { answerQuestionsBySection } from "../../../public/leadgen/dynamic/l1/answer-questions";
import { dynReadyVariables, dynVariableSources, type DynReadyVariable } from "../../../public/leadgen/dynamic/registry";
import { idSelector, type AdminContext } from "../offers-handlers";
import type { RuleBuilderField } from "../rule-fields";

type ValueType = DynReadyVariable["valueType"];
type VariableItem = Pick<DynReadyVariable, "id" | "label" | "valueType"> & { example?: string };
interface SectionRow {
  id: number;
  public_id: string;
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

function answerVariables(
  sections: (SectionRow & { earlier?: number | null })[],
  scope?: { sectionId: number; before?: string; unplaced: boolean },
): VariableItem[] {
  const current = scope && sections.find(section => section.id === scope.sectionId);
  const before = scope?.before;
  // A standalone section has its own catalogue. Once a part is selected,
  // its position limits that catalogue just as it does on a placed screen.
  const wholeStandaloneSection = scope?.unplaced && !before;
  type Part = { question_id?: string; question_key?: string; children?: Part[] };
  const partRef = (part: Part) => part.question_id ? `id:${part.question_id}` : `key:${part.question_key}`;
  const precedingParts = new Set<string>();
  function collectUntilSelected(parts: Part[]): boolean {
    for (const part of parts) {
      if (!part || typeof part !== "object") continue;
      if (part.question_id === before) return true;
      precedingParts.add(partRef(part));
      if (Array.isArray(part.children) && collectUntilSelected(part.children)) return true;
    }
    return false;
  }
  if (current?.content_json && before) {
    // The selected part can be text or a container, neither of which is in the
    // answer catalogue. An unsaved or missing part has no known predecessors here.
    let parts: unknown;
    try { parts = JSON.parse(current.content_json)?.components; } catch { /* unreadable content */ }
    if (!Array.isArray(parts) || !collectUntilSelected(parts)) precedingParts.clear();
  }

  // Resolve the established answer IDs before filtering. Even a later
  // question's analytics key takes precedence over a generated question ID.
  const catalogue = answerQuestionsBySection(sections);
  const visible = current ? [
    ...catalogue.filter(section => section.earlier),
    ...catalogue.filter(section => section.id === current.id),
  ] : catalogue;
  const answers = new Map<string, VariableItem & { screen?: string }>();
  for (const { id, section_name, questions } of visible) {
    for (const { node, fields, key } of questions) {
      if (id === current?.id && !wholeStandaloneSection && !precedingParts.has(partRef(node))) continue;
      const { spec: answer, rule: field } = fields[0]!;
      if (!key || answers.has(key) || !field) continue;
      // A multi-field question still has one variable. Its label names the
      // question as a whole, even when the rules picker names individual bounds.
      let label = field.label;
      if (answer.field !== node.internal_field) {
        const ownLabel = node.props?.label;
        label = (typeof ownLabel === "string" && ownLabel.trim()) || section_name;
      }
      answers.set(key, {
        id: `answer:${key}`,
        label,
        valueType: valueTypeOf(node.type === "DateQuestion" ? "date" : answer.answerType, field.stored_choices),
        example: field.choices?.[0]?.label,
        ...(current && { screen: section_name }),
      });
    }
  }
  return Array.from(answers.values());
}

async function sectionCalculationsAndTimers(db: D1Database, sectionId: number) {
  const source = dynVariableSources().find(source => source.lane === "l1");
  if (!source) return [];
  // The Values tab stores definitions per quote. Count each owner once across
  // shared pages and variant placements (vehicles-handlers.ts:93).
  const { results: owners } = await db.prepare(`
    SELECT DISTINCT q.id, q.quote_name
    FROM leadgen_funnel_variant_sections p
    LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
    LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
    JOIN leadgen_quotes q ON q.id = COALESCE(p.quote_id, f.quote_id)
    WHERE p.section_id = ?
    ORDER BY q.quote_name, q.id
  `).bind(sectionId).all<{ id: number; quote_name: string }>();
  const values: (VariableItem & { group: string })[] = [];
  for (const owner of owners) {
    const sameName = owners.some(other => other.id !== owner.id && other.quote_name === owner.quote_name);
    const heading = sameName ? `Funnel #${owner.id}: ${owner.quote_name}` : `Funnel: ${owner.quote_name}`;
    for (const variable of await source.list({ db, quoteId: owner.id })) {
      if (variable.id.startsWith("calc:") || variable.id.startsWith("timer:")) {
        values.push(owners.length > 1 ? { ...variable, group: heading } : variable);
      }
    }
  }
  return values;
}

export async function listVariablesHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const quoteId = c.req.query("quote_id");
  const sectionId = c.req.query("section_id");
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
    if (!selector) return c.json({ error: "Funnel not found" }, 404);
    quote = await db.prepare(selector.column === "id"
      ? "SELECT id FROM leadgen_quotes WHERE id = ?"
      : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
    ).bind(selector.value).first<{ id: number }>();
    if (!quote) return c.json({ error: "Funnel not found" }, 404);
  }

  if (sectionId) {
    const selector = idSelector("section", sectionId);
    if (!selector) return c.json({ error: "Section not found" }, 404);
    const current = await db.prepare(`
      SELECT id, section_name, content_json FROM leadgen_sections WHERE ${selector.column} = ?
    `).bind(selector.value).first<SectionRow>();
    if (!current) return c.json({ error: "Section not found" }, 404);

    // Same paths as SECTIONS_SHARING_FUNNELS_SQL (vehicles-handlers.ts:93):
    // a variant shares the quote's first page, never a sibling variant's answers.
    // Keep the full quote catalogue for key resolution, but mark a section
    // earlier only when it precedes the target on every path where both appear.
    const sections = await db.prepare(`
      WITH placements AS (
        SELECT p.section_id, p.variant_id, p.position, p.slot_id,
               COALESCE(p.quote_id, f.quote_id) AS owner_quote
        FROM leadgen_funnel_variant_sections p
        LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
        LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
      ), targets AS (
        SELECT * FROM placements WHERE section_id = ? AND (? IS NULL OR owner_quote = ?)
      )
      SELECT s.id, s.section_name, s.content_json,
             MIN(CASE
               WHEN p.variant_id IS t.variant_id THEN p.position < t.position
                 AND (p.slot_id IS NULL OR p.slot_id IS NOT t.slot_id)
               WHEN p.variant_id IS NULL THEN 1
               WHEN t.variant_id IS NULL THEN 0
             END) AS earlier
      FROM targets t
      JOIN placements p ON p.owner_quote = t.owner_quote
      JOIN leadgen_sections s ON s.id = p.section_id
      GROUP BY s.id
      ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
    `).bind(current.id, quote?.id ?? null, quote?.id ?? null).all<SectionRow & { earlier: number | null }>();
    const rows = sections.results.length ? sections.results : [current];
    groups.set("Answers", answerVariables(rows, {
      sectionId: current.id, before: c.req.query("before"), unplaced: !quote && !sections.results.length,
    }));
    if (!quote && sections.results.length) {
      for (const variable of await sectionCalculationsAndTimers(db, current.id)) append(variable);
    }
  } else if (quote) {
    // The first page belongs to the quote directly. Other placements, including
    // slot candidates, belong to one of its funnels' variants.
    const sections = await db.prepare(`
      SELECT s.id, s.public_id, s.section_name, s.content_json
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
    for (const section of sections.results) {
      const parts: DynamicComponentNode[] = flattenComponents(parseSectionComponents(section.content_json ?? ""));
      for (const [index, part] of parts.entries()) {
        if (part?.type !== "Visual" || part.props?.kind !== "bars") continue;
        const bars = part.props.bars as { number_headline_follows?: unknown } | undefined;
        const title = part.props.title;
        if (bars?.number_headline_follows !== true || typeof title !== "string" || !title.trim()) continue;
        const [name] = answerRefNames({ question_id: dynPartId(part, index) });
        if (name) append({ group: "Visuals", id: `ready:bars_shown_${section.public_id}_${name}`,
          label: `${title.trim()} — shown total`, valueType: "number" });
      }
    }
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
        } else if (!sectionId || !variable.id.startsWith("answer:")) {
          // Quote-wide sample sources may enrich eligible answers, but they
          // must not add a later answer back into the section's picker.
          append(variable);
        }
      }
    }
  }
  return c.json({ groups: Array.from(groups, ([group, items]) => ({ group, items })) });
}
