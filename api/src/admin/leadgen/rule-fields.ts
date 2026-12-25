// LeadGen admin — the field list the rules condition builders offer.
//
// OWNER 2026-10-01 (product manager feedback on Auction → Rules):
//   * "The custom fields aren't mapped only to the answers of the relevant
//     vertical, instead it shows a mix of different verticals" — the Funnel
//     eligibility pop-up listed every active section of the activity. Here a
//     variant's fields are exactly the questions its funnel can ask: its own
//     sections (page-slot candidates included) plus the quote's shared first
//     page. An auction's fields are those of every variant that uses it.
//   * "Remove the section's ID from the dropdown" — labels are the question's
//     own words (the section name when the question has none), never a key.
//   * "Answer from the funnel question" — each choice carries the value a rule
//     must store to match it (stored_choices, normalized like the auction does).
//   * "Support other conditions such as (Date, State, Time of day, OS, UTM
//     Source, FB Placement)" — VISITOR_RULE_FIELDS, the facts runAuction puts in
//     every rule's context (engine.ts visitorFacts). Clock: US Eastern.

import type { AdminContext } from "./offers-handlers";
import { ruleFieldEntriesOfContent } from "./ui-quotes";
import { LEADGEN_COMPONENT_OPERATOR_NAMES } from "../../public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../../public/leadgen/dynamic";
import { dynRuleFieldProviders, type DynRuleFieldProvider } from "../../public/leadgen/dynamic/registry";

import { SERVER_VISITOR_RULE_FIELDS, VISITOR_RULE_FIELDS, type RuleBuilderField } from "./rule-fields-visitor";
export { SERVER_VISITOR_RULE_FIELDS, VISITOR_RULE_FIELDS, type RuleBuilderChoice, type RuleBuilderField } from "./rule-fields-visitor";

interface SectionRow {
  id: number;
  section_name: string;
  content_json: string | null;
}

type RuleFieldContext = Parameters<DynRuleFieldProvider["fields"]>[0];

async function appendProviderFields(
  fields: RuleBuilderField[],
  ctx: RuleFieldContext,
): Promise<RuleBuilderField[]> {
  ensureDynamicRegistered();
  for (const provider of dynRuleFieldProviders()) {
    const seen = new Set<string>();
    for (const field of await provider.fields(ctx)) {
      if (seen.has(field.internal_field)) continue;
      seen.add(field.internal_field);
      fields.push(field);
    }
  }
  return fields;
}

function parseContent(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

// The question fields of these sections, in order, one per answer key, with
// operator words for labels: the question's label, else the Question headline
// it is asked under, else its section's name. Words two fields share get their
// section's name (different sections) or their question type (one section:
// "… (Yes / No)" vs "… (Buttons)"), then a number.
export function questionRuleFields(sections: readonly SectionRow[]): RuleBuilderField[];
export function questionRuleFields(sections: readonly SectionRow[], ctx: RuleFieldContext): Promise<RuleBuilderField[]>;
export function questionRuleFields(
  sections: readonly SectionRow[],
  ctx?: RuleFieldContext,
): RuleBuilderField[] | Promise<RuleBuilderField[]> {
  const seen = new Set<string>();
  const raw: Array<{ entry: ReturnType<typeof ruleFieldEntriesOfContent>[number]; section: string }> = [];
  for (const section of sections) {
    for (const entry of ruleFieldEntriesOfContent(parseContent(section.content_json))) {
      if (seen.has(entry.internal_field)) continue;
      seen.add(entry.internal_field);
      raw.push({ entry, section: section.section_name });
    }
  }
  const baseOf = (r: (typeof raw)[number]): string => {
    const own = typeof r.entry.label === "string" ? r.entry.label.trim() : "";
    if (own !== "") return own;
    const asked = typeof r.entry.headline === "string" ? r.entry.headline.trim() : "";
    return asked !== "" ? asked : r.section;
  };
  const typeOf = (r: (typeof raw)[number]): string => {
    const t = r.entry.component_type ?? "";
    return (LEADGEN_COMPONENT_OPERATOR_NAMES as Readonly<Record<string, string>>)[t] ?? t;
  };
  const byBase = new Map<string, Array<(typeof raw)[number]>>();
  for (const r of raw) byBase.set(baseOf(r), [...(byBase.get(baseOf(r)) ?? []), r]);
  const used = new Map<string, number>();
  const fields = raw.map((r) => {
    const base = baseOf(r);
    const twins = byBase.get(base) ?? [];
    let label = base;
    if (twins.length > 1) {
      const sectionsDiffer = new Set(twins.map((t) => t.section)).size > 1;
      const typesDiffer = new Set(twins.map(typeOf)).size > 1;
      if (sectionsDiffer && base !== r.section) label = `${base} (${r.section})`;
      else if (typesDiffer && typeOf(r) !== "") label = `${base} (${typeOf(r)})`;
    }
    const n = (used.get(label) ?? 0) + 1;
    used.set(label, n);
    if (n > 1) label = `${label} (${n})`;
    const stored = r.entry.stored_choices ?? [];
    // a Yes / No question has no choices array: its readback words are its
    // own answer labels ("I own" for true)
    const choices = r.entry.choices.length > 0 ? r.entry.choices : stored.filter((c) => typeof c.stored === "boolean").map((c) => ({ value: String(c.stored), label: c.label }));
    return {
      internal_field: r.entry.internal_field,
      label,
      group: "question" as const,
      ...(choices.length > 0 ? { choices } : {}),
      ...(stored.length > 0 ? { stored_choices: stored } : {}),
    };
  });
  return ctx ? appendProviderFields(fields, ctx) : fields;
}

// The sections a variant's funnel can show: its own (every page and slot
// candidate) and the quote's shared first page (0047 quote-owned rows).
async function sectionsForVariants(db: D1Database, variantIds: readonly number[]): Promise<SectionRow[]> {
  const out: SectionRow[] = [];
  const seen = new Set<number>();
  for (const variantId of variantIds) {
    const rows = await db
      .prepare(
        `SELECT s.id AS id, s.section_name AS section_name, s.content_json AS content_json
         FROM leadgen_funnel_variant_sections fvs
         JOIN leadgen_sections s ON s.id = fvs.section_id
         WHERE fvs.variant_id = ?
            OR fvs.quote_id = (SELECT f.quote_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.id = ?)
         ORDER BY (fvs.quote_id IS NULL) ASC, fvs.position ASC, fvs.id ASC`,
      )
      .bind(variantId, variantId)
      .all<SectionRow>();
    for (const r of rows.results ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
  }
  return out;
}

// A route param → row id (numeric id or public id). Fixed SQL per table.
const ID_SQL = {
  variant: {
    byId: "SELECT v.id, f.quote_id FROM leadgen_funnel_variants v LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.id = ? LIMIT 1",
    byPublic: "SELECT v.id, f.quote_id FROM leadgen_funnel_variants v LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.public_id = ? LIMIT 1",
  },
  quote: {
    byId: "SELECT id FROM leadgen_quotes WHERE id = ? LIMIT 1",
    byPublic: "SELECT id FROM leadgen_quotes WHERE public_id = ? LIMIT 1",
  },
  auction: {
    byId: "SELECT id FROM leadgen_auctions WHERE id = ? LIMIT 1",
    byPublic: "SELECT id FROM leadgen_auctions WHERE public_id = ? LIMIT 1",
  },
} as const;

function ownerQuery(db: D1Database, kind: keyof typeof ID_SQL, param: string): D1PreparedStatement {
  const p = param.trim();
  const numeric = /^\d+$/.test(p);
  return db
    .prepare(numeric ? ID_SQL[kind].byId : ID_SQL[kind].byPublic)
    .bind(numeric ? Number(p) : p);
}

// The questions, then the visitor facts — minus a fact whose key a question
// already answers (an answered `state` IS the rule's state: the engine lets
// the declared answer win), so the dropdown never lists the same key twice.
function withVisitorFacts(questions: RuleBuilderField[], facts: readonly RuleBuilderField[] = VISITOR_RULE_FIELDS): RuleBuilderField[] {
  const asked = new Set(questions.map((q) => q.internal_field));
  return [...questions, ...facts.filter((f) => !asked.has(f.internal_field))];
}

// GET /variants/:id/rule-fields — the Funnel eligibility pop-up's fields.
export async function variantRuleFieldsHandler(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const variant = await ownerQuery(db, "variant", c.req.param("id") ?? "").first<{ id: number; quote_id: number | null }>();
  if (variant === null) return c.json({ error: "Not Found" }, 404);
  const fields = withVisitorFacts(questionRuleFields(await sectionsForVariants(db, [variant.id])));
  return c.json({ fields: variant.quote_id === null ? fields : await appendProviderFields(fields, { db, quoteId: variant.quote_id }) });
}

// GET /auctions/:id/rule-fields — the auction "Add a rule" form's fields: the
// questions of every funnel variant that runs this auction.
export async function auctionRuleFieldsHandler(c: AdminContext): Promise<Response> {
  const auction = await ownerQuery(c.env.DB, "auction", c.req.param("id") ?? "").first<{ id: number }>();
  if (auction === null) return c.json({ error: "Not Found" }, 404);
  const variants = await c.env.DB.prepare("SELECT id FROM leadgen_funnel_variants WHERE auction_id = ? ORDER BY id ASC")
    .bind(auction.id)
    .all<{ id: number }>();
  const questions = questionRuleFields(await sectionsForVariants(c.env.DB, (variants.results ?? []).map((v: { id: number }) => v.id)));
  return c.json({ fields: withVisitorFacts(questions, SERVER_VISITOR_RULE_FIELDS) });
}

// A ZIP part's "Also fill these questions" picker offers the other screens' questions too: every question of
// every screen the quote shows, with the plain labels the rule pickers use (#14 D1).
export async function quoteQuestionFields(db: D1Database, quoteId: number): Promise<RuleBuilderField[]> {
  if (quoteId <= 0) return [];
  const { results } = await db.prepare(
    `SELECT DISTINCT s.id AS id, s.section_name AS section_name, s.content_json AS content_json
     FROM leadgen_funnel_variant_sections fvs
     JOIN leadgen_sections s ON s.id = fvs.section_id
     LEFT JOIN leadgen_funnel_variants v ON v.id = fvs.variant_id
     LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
     WHERE fvs.quote_id = ?1 OR f.quote_id = ?1`,
  ).bind(quoteId).all<{ id: number; section_name: string; content_json: string | null }>();
  return questionRuleFields(results ?? []);
}

// The dynamic fields a part's Show when offers for one funnel page's quote (0 = opened from no funnel).
export async function showWhenFields(db: D1Database, quoteId: number): Promise<RuleBuilderField[]> {
  ensureDynamicRegistered();
  return (await Promise.all(dynRuleFieldProviders().map(provider => provider.fields({ db, quoteId })))).flat();
}

// GET /quotes/:id/show-when-fields: the lists the section editor's rules offer once that funnel is chosen in its own
// Funnel list, the same as when the section is opened from the funnel.
export async function quoteShowWhenFieldsHandler(c: AdminContext): Promise<Response> {
  const quote = await ownerQuery(c.env.DB, "quote", c.req.param("id") ?? "").first<{ id: number }>();
  if (quote === null) return c.json({ error: "Not Found" }, 404);
  const [fields, fill_fields] = await Promise.all([
    showWhenFields(c.env.DB, quote.id), quoteQuestionFields(c.env.DB, quote.id).catch(() => []),
  ]);
  return c.json({ quote_id: quote.id, fields, fill_fields });
}
