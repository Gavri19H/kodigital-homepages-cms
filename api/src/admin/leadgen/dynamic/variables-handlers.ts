import { ruleFieldEntriesOfContent } from "../ui-quotes";
import { flattenComponents, type DynamicComponentNode, type LeadgenAnswerType } from "../../../public/leadgen/components/content-schema";
import { dynPartId, parseSectionComponents } from "../../../public/leadgen/config-dto";
import { hiddenAnswerOptions } from "../../../public/leadgen/dynamic/l2/shared/secret-rules";
import { answerRefNames } from "../../../public/leadgen/dynamic/l1/answer-key";
import { answerQuestionsBySection } from "../../../public/leadgen/dynamic/l1/answer-questions";
import { dynReadyVariables, dynVariableSources, type DynReadyVariable } from "../../../public/leadgen/dynamic/registry";
import { idSelector, type AdminContext } from "../offers-handlers";
import type { RuleBuilderField } from "../rule-fields";

type ValueType = DynReadyVariable["valueType"];
type VariableItem = Pick<DynReadyVariable, "id" | "label" | "valueType"> & { example?: string; hidden?: true };
interface SectionRow {
  id: number;
  public_id: string;
  section_name: string;
  screen_rank?: number;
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
  sections: (SectionRow & { earlier_order?: number | null })[],
  scope?: { sectionId: number; before?: string; unplaced: boolean },
): VariableItem[] {
  const current = scope && sections.find(section => section.id === scope.sectionId);
  const before = scope?.before;
  // A standalone section has its own catalogue. Once a part is selected,
  // its position limits that catalogue just as it does on a placed screen.
  const wholeStandaloneSection = scope?.unplaced && before === undefined;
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
    ...catalogue.filter(section => section.earlier_order != null)
      .sort((a, b) => a.earlier_order! - b.earlier_order!),
    ...catalogue.filter(section => section.id === current.id),
  ] : catalogue;
  const answers = new Map<string, VariableItem & { screen?: string; part?: string }>();
  for (const { id, section_name, screen_rank, questions } of visible) {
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
      // The rules list qualifies duplicate names before the picker filters out later and private answers.
      if (screen_rank) {
        const entry = ruleFieldEntriesOfContent({ components: [node] }).find(item => item.internal_field === answer.field);
        label = entry?.label?.trim() || entry?.headline?.trim() || section_name;
      }
      answers.set(key, {
        ...(screen_rank && { rank: screen_rank }),
        id: `answer:${key}`,
        label,
        valueType: valueTypeOf(node.type === "DateQuestion" ? "date" : answer.answerType, field.stored_choices),
        example: field.choices?.[0]?.label,
        ...(hiddenAnswerOptions(node.props?.dyn) && { hidden: true as const }),
        ...(current && { screen: section_name }),
        ...(id === current?.id && before && { part: partRef(node) }),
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
  const ranked = c.req.query("picker") === "1";
  const quoteId = c.req.query("quote_id");
  const sectionId = c.req.query("section_id") ?? c.req.query("section");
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

    // Use the shared first page and the variants that place this section
    // (vehicles-handlers.ts:93). Page and slot positions are the visitor order,
    // including library insertions (pushLibraryPlacement in quotes-handlers.ts).
    // Keep the full quote catalogue in its original order for answer key resolution.
    const sections = await db.prepare(`
      WITH scope(section_id, quote_id, funnel_id, variant_id) AS (VALUES (?, ?, ?, ?)),
      targets AS (
        SELECT DISTINCT COALESCE(t.quote_id, f.quote_id) AS owner_quote, t.variant_id
        FROM scope JOIN leadgen_funnel_variant_sections t ON t.section_id = scope.section_id
        LEFT JOIN leadgen_funnel_variants v ON v.id = t.variant_id
        LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE (scope.quote_id IS NULL OR COALESCE(t.quote_id, f.quote_id) = scope.quote_id)
          AND (t.variant_id IS NULL OR (
            (scope.funnel_id IS NULL OR f.public_id = scope.funnel_id OR f.id = scope.funnel_id) AND
            (scope.variant_id IS NULL OR v.public_id = scope.variant_id OR v.id = scope.variant_id)
          ))
      ), placements AS (
        SELECT p.section_id, p.variant_id, p.position, p.page_id, p.slot_id,
               COALESCE(p.quote_id, f.quote_id) AS owner_quote
        FROM leadgen_funnel_variant_sections p
        LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
        LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE COALESCE(p.quote_id, f.quote_id) IN (SELECT owner_quote FROM targets)
      ), path_screens AS (
        SELECT t.owner_quote, t.variant_id, p.section_id, DENSE_RANK() OVER (
          PARTITION BY t.owner_quote, t.variant_id
          ORDER BY p.variant_id IS NOT NULL, COALESCE(page.position, p.position), COALESCE(slot.position, p.position)
        ) AS screen_order
        FROM targets t JOIN placements p ON p.owner_quote = t.owner_quote
          AND (p.variant_id IS NULL OR t.variant_id IS NULL OR p.variant_id = t.variant_id)
        LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
        LEFT JOIN leadgen_funnel_page_slots slot ON slot.id = p.slot_id
      ), boundaries AS (
        SELECT section_id, screen_order, MIN(CASE WHEN section_id = (SELECT section_id FROM scope) THEN screen_order END)
          OVER (PARTITION BY owner_quote, variant_id) AS target_order
        FROM path_screens
      ), earlier AS (
        SELECT section_id, MIN(screen_order) AS earlier_order
        FROM boundaries GROUP BY section_id
        HAVING MIN(screen_order < target_order) = 1
          AND MIN(screen_order) < (SELECT MIN(target_order) FROM boundaries)
      )
      SELECT s.id, s.section_name, s.content_json, earlier.earlier_order
        ${ranked ? ", (SELECT MIN(screen_order) FROM path_screens WHERE section_id = s.id) AS screen_rank" : ""}
      FROM placements p
      JOIN leadgen_sections s ON s.id = p.section_id
      LEFT JOIN earlier ON earlier.section_id = s.id
      GROUP BY s.id
      ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
    `).bind(current.id, quote?.id ?? null, c.req.query("funnel_id") ?? null, c.req.query("variant_id") ?? null)
      .all<SectionRow & { earlier_order: number | null }>();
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
      ${ranked ? `WITH path_screens AS (
        SELECT p.section_id, DENSE_RANK() OVER (
          PARTITION BY v.id
          ORDER BY p.variant_id IS NOT NULL, COALESCE(page.position, p.position), COALESCE(slot.position, p.position)
        ) AS screen_order
        FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
        JOIN leadgen_funnel_variant_sections p ON p.quote_id = f.quote_id OR p.variant_id = v.id
        LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
        LEFT JOIN leadgen_funnel_page_slots slot ON slot.id = p.slot_id
        WHERE f.quote_id = ?1
      )` : ""}
      SELECT s.id, s.public_id, s.section_name, s.content_json
        ${ranked ? ", (SELECT MIN(screen_order) FROM path_screens WHERE section_id = s.id) AS screen_rank" : ""}
      FROM leadgen_funnel_variant_sections p
      JOIN leadgen_sections s ON s.id = p.section_id
      WHERE p.quote_id = ${ranked ? "?1" : "?"} OR p.variant_id IN (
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
