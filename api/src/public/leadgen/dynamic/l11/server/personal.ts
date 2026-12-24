// What Google Analytics never gets: a value that comes from a personal answer (S0-0145). Reporting's own rule says which
// answers are personal (analytics/leadgen-enrich.ts), so both hide the same ones.
import { buildSectionFacts } from "../../../../../analytics/leadgen-enrich";
import { flattenComponents, type LeadgenComponentNode } from "../../../components/content-schema";
import { parseSectionComponents } from "../../../config-dto";
import { personalRule } from "../../../personal-address";
import { answerRefNames } from "../../l1/answer-key";
import { readL1Settings, type L1Calc } from "../../l1/area";
import { projectPopups } from "../../l7/popups-model";
import type { Cell, CellField, Connector, ConnectorsArea } from "../shared/model";
import { isGoogleAnalytics, isGoogleHash } from "../shared/google";
import type { EventContext } from "./build";

const CALC_FIELD = "dyn:l1:calc_";
const PERSONAL_READY = ["ready:account_email", "ready:m_email", "ready:m_first_name"];
const GIVEN_ANSWER = new Set(["ready:m_answer", "ready:m_answer_words"]);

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

export function usesGoogleAnalytics(area: ConnectorsArea): boolean {
  return area.connectors.some(isGoogleAnalytics);
}

function isPersonal(field: CellField, { personal, known }: PersonalValues, ctx: EventContext): boolean {
  if (!("template" in field.source) || isGoogleHash(field)) return false;
  const asked = ctx.envelope.moment === "answer" && ctx.envelope.props.question_key;
  return Object.values(field.source.spans).some(({ var: ref }) => {
    if (personal.has(ref)) return true;
    if (GIVEN_ANSWER.has(ref)) return typeof asked !== "string" || personal.has("answer:" + asked);
    if (known.has(ref)) return false;
    // Nobody can say what a question or calculation asked that this funnel no longer has.
    return ref.startsWith("calc:") || ref.startsWith("answer:");
  });
}

/** The cell as Google Analytics may have it. Unread screens (null) leave out every answer and calculation. */
export function withoutPersonal(connector: Connector, cell: Cell, values: PersonalValues | null | undefined, ctx: EventContext): Cell {
  if (!isGoogleAnalytics(connector)) return cell;
  const fields = cell.fields.filter(field => values ? !isPersonal(field, values, ctx)
    : !("template" in field.source) || Object.values(field.source.spans).every(({ var: ref }) => ref.startsWith("ready:") && !PERSONAL_READY.includes(ref) && !GIVEN_ANSWER.has(ref)));
  return fields.length === cell.fields.length ? cell : { ...cell, fields };
}

/** The link parameters, in lower case, that fill a personal answer (Flow > "Fill answers from the link"). */
export function personalParameters(flow: string | null, values: PersonalValues | null): string[] {
  let rows: unknown;
  // The page reads the same settings: unreadable ones fill nothing.
  try { rows = flow && JSON.parse(flow)?.prefill; } catch { return []; }
  return (Array.isArray(rows) ? rows : []).flatMap((row: { param?: unknown; question?: unknown } | null) =>
    typeof row?.param === "string" && (!values || typeof row.question !== "string" || values.personal.has(row.question) || !values.known.has(row.question))
      ? [row.param.toLowerCase()] : []);
}

type Clean = (address: string) => string;

function cleaned(value: unknown, clean: Clean): unknown {
  if (typeof value === "string") return /^\S*[:/?#]\S*$/.test(value) ? clean(value) : value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(item => cleaned(item, clean));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleaned(item, clean)]));
}

/** The event as a partner may have it: the page address and where the visitor came from without their personal parameters
 *  (S0-0193). For Google Analytics every other link in it too: whole, relative or an app's. */
export function withoutPersonalAddresses(connector: Connector, ctx: EventContext, parameters: readonly string[] = []): EventContext {
  const { clean } = personalRule(parameters), google = isGoogleAnalytics(connector);
  const values = (google ? cleaned(ctx.values, clean) : { ...ctx.values }) as EventContext["values"];
  for (const ref of ["ready:page_url", "ready:referrer"]) {
    const value = values[ref];
    if (typeof value === "string") values[ref] = clean(value);
  }
  const { url, referrer } = ctx.page;
  return {
    ...ctx, values, ...(google && { envelope: { ...ctx.envelope, props: cleaned(ctx.envelope.props, clean) as typeof ctx.envelope.props } }),
    page: { ...ctx.page, ...(url !== undefined && { url: clean(url) }), ...(referrer !== undefined && { referrer: clean(referrer) }) },
  };
}
