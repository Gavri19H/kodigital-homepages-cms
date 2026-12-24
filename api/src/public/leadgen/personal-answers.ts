// Which of a funnel's answers are personal data (S0-0145), and which link parameters fill them (S0-0201). Reporting's own rule
// says so (analytics/leadgen-enrich.ts), so both hide the same ones.
import { buildSectionFacts } from "../../analytics/leadgen-enrich";
import { flattenComponents, type LeadgenComponentNode } from "./components/content-schema";
import { parseSectionComponents, type LeadgenPublicConfig } from "./config-dto";
import { answerRefNames } from "./dynamic/l1/answer-key";
import { readL1Settings, type L1Calc } from "./dynamic/l1/area";
import { projectPopups } from "./dynamic/l7/popups-model";
import type { ResolvedFunnelSection } from "./resolver";

const CALC_FIELD = "dyn:l1:calc_";
export const PERSONAL_READY = ["ready:account_email", "ready:m_email", "ready:m_first_name"];

export interface PersonalValues {
  personal: ReadonlySet<string>;
  /** Every answer and calculation this funnel has. */
  known: ReadonlySet<string>;
}

/** Every variable a calculation reads, its conditions included. */
function readsOf(tree: unknown, refs = new Set<string>()): Set<string> {
  if (tree === null || typeof tree !== "object") return refs;
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value !== "string") readsOf(value, refs);
    else if (key === "var") refs.add(value);
    else if (key === "field") {
      refs.add(value.startsWith(CALC_FIELD) ? "calc:" + value.slice(CALC_FIELD.length) : value.startsWith("answer:") ? value : "answer:" + value);
    }
  }
  return refs;
}

export function personalValues(screens: { content_json: string | null }[], calcs: Pick<L1Calc, "id" | "tree">[]): PersonalValues {
  const personal = new Set(PERSONAL_READY), known = new Set<string>();
  for (const { content_json } of screens) {
    const { by_question, by_field } = buildSectionFacts({ section_name: "", headline_text: "", content_json });
    for (const node of flattenComponents(parseSectionComponents(content_json ?? "")) as LeadgenComponentNode[]) {
      if (!node) continue;
      const facts = (typeof node.question_id === "string" && by_question.get(node.question_id)) ||
        [...by_field.values()].filter(fact => fact.field === node.internal_field);
      const marked = node.props?.["pii"] === true;
      const stored = facts.filter(fact => marked || fact.hashed);
      const names = answerRefNames(node).map(name => "answer:" + name);
      for (const ref of [...names, ...facts.map(fact => "answer:" + fact.field)]) known.add(ref);
      if (!stored.length && !marked) continue;
      for (const ref of [...names, ...stored.map(fact => "answer:" + fact.field)]) personal.add(ref);
      // One name question answers both picks (l1/client/resolve.ts namePicks).
      if (node.type === "NameFieldsGroup") for (const ref of ["answer:first_name", "answer:last_name"]) personal.add(ref);
    }
  }
  const reads = calcs.map(calc => ({ ref: "calc:" + calc.id, from: [...readsOf(calc.tree)] }));
  for (const { ref } of reads) known.add(ref);
  // A calculation can read another one.
  for (let size = -1; size !== personal.size;) {
    size = personal.size;
    for (const { ref, from } of reads) if (from.some(input => personal.has(input))) personal.add(ref);
  }
  return { personal, known };
}

export async function loadPersonalValues(db: D1Database, quoteId: number): Promise<PersonalValues> {
  const popups = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'popups'").bind(quoteId).first<{ json: string }>();
  let stored: unknown;
  // Unreadable pop-up rules name no screen; what only those screens ask is then an answer nobody knows, and stays out.
  try { stored = popups && JSON.parse(popups.json); } catch { stored = null; }
  const { rules } = projectPopups(stored);
  // The placed screens (admin l11/routes.ts readConnectorSections) and the pop-ups shown by a rule alone.
  const { results } = await db.prepare(`
    SELECT content_json FROM leadgen_sections WHERE public_id IN (SELECT value FROM json_each(?)) OR id IN (
      SELECT section_id FROM leadgen_funnel_variant_sections WHERE quote_id = ? OR variant_id IN (
        SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
      )
    )
  `).bind(JSON.stringify(rules.map(rule => rule.popup)), quoteId, quoteId).all<{ content_json: string | null }>();
  return personalValues(results, (await readL1Settings(db, quoteId)).calcs);
}

/** The rows' link parameters, in lower case, that fill a personal answer, or one nobody knows. Unread screens (null): all of them. */
export function personalParameters(rows: unknown, values: PersonalValues | null): string[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row: { param?: unknown; question?: unknown } | null) =>
    typeof row?.param === "string" && (!values || typeof row.question !== "string" || values.personal.has(row.question) || !values.known.has(row.question))
      ? [row.param.toLowerCase()] : []);
}

/** The rows stored under Flow > "Fill answers from the link"; unreadable settings fill nothing, on the page too. */
export function linkRows(flow: string | null): unknown {
  try { return flow && JSON.parse(flow)?.prefill; } catch { return undefined; }
}

type Screens = readonly ResolvedFunnelSection[];

/** The link parameters of this page, in lower case, that fill a personal answer. */
export function personalLinkParameters(config: Pick<LeadgenPublicConfig, "dyn">, page: { sections: Screens; popups?: Screens; header?: Screens }): string[] {
  const rows = (config.dyn?.quote?.flow as { prefill?: unknown[] } | undefined)?.prefill;
  if (!rows?.length) return [];
  return personalParameters(rows, personalValues([...page.sections, ...(page.popups ?? []), ...(page.header ?? [])].map(row => row.section), []));
}
