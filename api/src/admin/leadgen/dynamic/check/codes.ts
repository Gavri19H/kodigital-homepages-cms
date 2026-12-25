import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { answerQuestionsBySection } from "../../../../public/leadgen/dynamic/l1/answer-questions";
import { findUnknownCodes } from "../../../../public/leadgen/dynamic/l1/codes";
import { ownValue } from "../../../../public/leadgen/dynamic/l1/formats";
import { dynReadyVariables, dynVariableSources } from "../../../../public/leadgen/dynamic/registry";
import { parseVarRef, SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { ENTRY_KNOWN_ROUTING_FIELDS } from "../../../../leadgen/rule-checkpoint";
import { collectKnownAnswerFields } from "../../../../public/leadgen/components/content-schema";
import { parseJsonColumn } from "../../offers-handlers";
import { ANSWER_RULE_PREFIX, READY_RULE_PREFIX } from "../../../../public/leadgen/dynamic/l1/rule-refs";
import { questionRuleFields } from "../../rule-fields";
import { isRecord } from "./traps";
import { walkNodes, type CheckRule, type CheckModel, type CheckContext, type CheckFinding, type CheckNode, type CheckScreen } from "./traps";

function distinctSections(screens: CheckModel["screens"]) {
  return new Map(screens.map(screen => [screen.section, screen])).values();
}

function answerContent(nodes: readonly CheckNode[]): string | null {
  try {
    return JSON.stringify({ components: nodes });
  } catch {
    // The picker treats unreadable section content as an empty answer list.
    return null;
  }
}

export async function knownRefs(model: CheckModel, ctx: CheckContext): Promise<ReadonlySet<string>> {
  ensureDynamicRegistered();
  // variables-handlers.ts:152-165 groups the shared page and all variant placements by section.
  // answerQuestionsBySection uses a numeric row id. Only the question keys enter the variable list.
  const placed = distinctSections(model.screens.filter(screen => screen.page !== "popup"));
  const rows = Array.from(placed, (screen, id) => ({
    id, section_name: screen.sectionName, content_json: answerContent(screen.nodes),
  }));
  const refs = new Set<string>();
  for (const { questions } of answerQuestionsBySection(rows)) {
    // variables-handlers.ts:60-81 offers the first answer field of each keyed question.
    for (const { key, fields } of questions) {
      if (key && fields[0]?.rule) refs.add(`answer:${key}`);
    }
  }
  // variables-handlers.ts:167-182 also includes registered ready values and every quote source.
  for (const variable of dynReadyVariables()) refs.add(variable.id);
  for (const source of dynVariableSources()) {
    for (const variable of await source.list({ db: ctx.db, quoteId: model.quote.id })) refs.add(variable.id);
  }
  return refs;
}

function partSpans(node: CheckNode) {
  const dyn = node.props?.dyn;
  if (isRecord(dyn) && isRecord(dyn.vars) && isRecord(dyn.vars.spans)) return dyn.vars.spans;
}

function* stringsIn(value: unknown): Generator<string> {
  const pending = [value];
  const seen = new WeakSet<object>();
  while (pending.length) {
    const item = pending.pop();
    if (typeof item === "string") yield item;
    else if (item !== null && typeof item === "object" && !seen.has(item)) {
      seen.add(item);
      for (const child of Object.values(item).reverse()) pending.push(child);
    }
  }
}

function* propTexts(node: CheckNode, spans: Record<string, unknown> | undefined) {
  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (key !== "dyn") yield* stringsIn(value);
  }
  for (const span of Object.values(spans ?? {})) {
    if (isRecord(span) && typeof span.fallback === "string") yield span.fallback;
  }
}

function* comparisonTexts(compare: Record<string, unknown>) {
  // l3/options.ts:201-215,220-275,332-350 defines the comparison's span-bearing copy.
  for (const key of ["left_caption", "left_label", "right_caption", "right_label", "left_chips", "right_chips"]) {
    yield* stringsIn(compare[key]);
  }
  if (Array.isArray(compare.rows_under_pictures)) {
    for (const row of compare.rows_under_pictures) {
      if (isRecord(row)) yield* stringsIn([row.label, row.left, row.right]);
    }
  }
}

type TextGroup = { texts: Iterable<string>; spans: unknown };

function* partTextGroups(node: CheckNode, spans: Record<string, unknown> | undefined): Generator<TextGroup> {
  yield { texts: propTexts(node, spans), spans };
  const dyn = node.props?.dyn;
  if (!isRecord(dyn)) return;
  // l2/after-answer.ts:27-50 and l4/button-action.ts:56-83 each keep a map beside their own text.
  const messages = isRecord(dyn.after_answer) && dyn.after_answer.messages;
  if (isRecord(messages)) {
    for (const message of Object.values(messages)) {
      if (isRecord(message) && typeof message.text === "string") yield { texts: [message.text], spans: message.spans };
    }
  }
  const copy = isRecord(dyn.button_action) && dyn.button_action.copy;
  if (isRecord(copy) && typeof copy.text === "string") yield { texts: [copy.text], spans: copy.spans };
  const compare = dyn.compare;
  if (isRecord(compare)) yield { texts: comparisonTexts(compare), spans: compare.spans };
}

function* partTexts(node: CheckNode, spans: Record<string, unknown> | undefined) {
  for (const group of partTextGroups(node, spans)) yield* group.texts;
}

export const rawCodes: CheckRule = async (model, ctx) => {
  const texts: Array<{ raw: string; section: string; qid?: string; spans?: unknown }> = [];
  for (const screen of distinctSections(model.screens)) {
    walkNodes(screen.nodes, node => {
      const spans = partSpans(node);
      for (const group of partTextGroups(node, spans)) for (const raw of group.texts) {
        if (raw.includes("{{")) texts.push({ raw, section: screen.section, qid: node.question_id, spans: group.spans });
      }
    });
  }
  // Plain copy and parts without spans can be checked without any quote-source reads.
  const refs = texts.some(text => text.spans) ? await knownRefs(model, ctx) : new Set<string>();
  const findings: CheckFinding[] = [];
  for (const { raw, section, qid, spans } of texts) {
    // fill.ts:83-85 uses the text's own map: the part's, or that of a message, a Copy button or a comparison. At publish its target must also exist on the quote.
    const unknown = findUnknownCodes(raw, key => {
      const ref = boundRef(spans, key);
      return ref !== undefined && refs.has(ref);
    });
    for (const { token, index } of unknown) {
      findings.push({ rule: "raw_code", level: "block", message: `“${token}” is not a known value`,
        section, qid, tab: "content", key: `raw_code.${section}.${qid ?? ""}.${index}` });
    }
  }
  return findings;
};

interface UseSite {
  where: string;
  context: "text" | "show-when rule" | "calculation";
  section?: string;
  qid?: string;
  part?: CheckNode;
}
type ValueUse = { site: UseSite; ref: string; providerField?: boolean; question?: boolean };

function* spanRefs(spans: unknown): Generator<string> {
  if (!isRecord(spans)) return;
  for (const span of Object.values(spans)) {
    if (isRecord(span) && typeof span.var === "string") yield span.var;
  }
}

function ruleFieldUse(uses: ValueUse[], site: UseSite, ref: unknown): void {
  if (typeof ref !== "string") return;
  if (ref.startsWith(READY_RULE_PREFIX)) uses.push({ site, ref: "ready:" + ref.slice(READY_RULE_PREFIX.length) });
  else if (ref.startsWith(ANSWER_RULE_PREFIX)) uses.push({ site, ref: ref.slice(ANSWER_RULE_PREFIX.length), question: true });
  else if (ref.startsWith("dyn:") || ref.startsWith("ready:")) uses.push({ site, ref, providerField: true });
  else if (parseVarRef(ref)) uses.push({ site, ref });
  else uses.push({ site, ref, question: true });
}

function showWhenUses(uses: ValueUse[], site: UseSite, rule: unknown): void {
  // runtime/dependencies.ts:113-128 uses the same bare or nested conditions for
  // parts and pop-ups. The pop-up writer does not limit nesting to the layout depth.
  const pending = [rule];
  while (pending.length) {
    const entry = pending.pop();
    if (!isRecord(entry)) continue;
    if (Array.isArray(entry.conditions)) {
      for (const child of entry.conditions.slice().reverse()) pending.push(child);
    } else {
      ruleFieldUse(uses, site, entry.when);
    }
  }
}

function boundRef(spans: unknown, key: string): string | undefined {
  const span = isRecord(spans) && ownValue(spans, key);
  if (isRecord(span) && typeof span.var === "string") return span.var;
}

function rawSpanRefs(node: CheckNode, known: ReadonlySet<string>): ReadonlySet<string> {
  const reported = new Set<string>();
  if (!isRecord(node.props?.dyn)) return reported;
  const spans = partSpans(node);
  for (const group of partTextGroups(node, spans)) {
    for (const raw of group.texts) {
      for (const [, key] of raw.matchAll(SPAN_TOKEN_RE)) {
        const ref = boundRef(group.spans, key!);
        if (ref !== undefined && !known.has(ref)) reported.add(ref);
      }
    }
  }
  return reported;
}

function sectionUses(uses: ValueUse[], screen: CheckScreen): void {
  const section = screen.section;
  const group = screen.dyn?.vars_section;
  const headline: UseSite = { where: `text.${section}`, section, context: "text" };
  if (isRecord(group)) {
    for (const ref of spanRefs(group.spans)) uses.push({ site: headline, ref });
  }

  let position = 0;
  walkNodes(screen.nodes, node => {
    const qid = node.question_id;
    const part = `${section}.${qid ?? position}`;
    position++;
    if (isRecord(node.props?.dyn)) {
      const text: UseSite = { where: `text.${part}`, section, qid, context: "text", part: node };
      for (const group of partTextGroups(node, partSpans(node))) {
        for (const ref of spanRefs(group.spans)) uses.push({ site: text, ref });
      }
    }
    const rule: UseSite = { where: `rule.${part}`, section, qid, context: "show-when rule", part: node };
    if ("conditional" in node) showWhenUses(uses, rule, node.conditional);
    showWhenUses(uses, rule, node.props?.requiredWhen);
  });
}

function rowsOf(value: unknown, key: string): Record<string, unknown>[] {
  const rows = isRecord(value) && value[key];
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
}

function calculationUses(uses: ValueUse[], calc: Record<string, unknown>): void {
  if (typeof calc.id !== "string") return;
  const site: UseSite = { where: `calculation.${calc.id}`, context: "calculation" };
  if (typeof calc.unit_from === "string") uses.push({ site, ref: calc.unit_from });
  const pending = [calc.tree];
  while (pending.length) {
    const node = pending.pop();
    if (!isRecord(node)) continue;
    if (typeof node.var === "string") uses.push({ site, ref: node.var });
    if (node.op === "if") {
      // l1/calc.ts uses the rules builder's groups[].field for an If condition.
      for (const entry of rowsOf(node.cond, "groups")) ruleFieldUse(uses, site, entry.field);
    }
    if (Array.isArray(node.args)) {
      for (const arg of node.args.slice().reverse()) pending.push(arg);
    }
  }
}

function valueUses(model: CheckModel): ValueUse[] {
  const uses: ValueUse[] = [];
  for (const screen of distinctSections(model.screens)) sectionUses(uses, screen);
  for (const calc of rowsOf(model.areas.variables, "calcs")) calculationUses(uses, calc);
  // Flow keeps the rows of screens taken out of the funnel, or shown only in a version that is off, and doesn't list them: not checked here.
  const placed = new Set(model.screens.map(screen => screen.section));
  for (const row of rowsOf(model.areas.flow, "screens")) {
    if (typeof row.section !== "string" || !placed.has(row.section)) continue;
    showWhenUses(uses, { where: `flow.${row.section}`, section: row.section, context: "show-when rule" }, row.show_when);
  }
  for (const row of rowsOf(model.areas.popups, "rules")) {
    if (typeof row.id !== "string" || typeof row.popup !== "string") continue;
    const site: UseSite = { where: `popup.${row.id}`, section: row.popup, context: "show-when rule" };
    showWhenUses(uses, site, row.show_when);
    if (!isRecord(row.trigger)) continue;
    if (row.trigger.kind === "condition") showWhenUses(uses, site, row.trigger.condition);
    if (row.trigger.kind === "timer_end" && typeof row.trigger.timer === "string") uses.push({ site, ref: row.trigger.timer });
  }
  return uses;
}

export const unknownValues: CheckRule = async (model, ctx) => {
  const uses = valueUses(model);
  // With no section rows, questionRuleFields returns just what the registered
  // providers offer this quote (rule-fields.ts:100-111). A claimed prefix is insufficient.
  const refs = uses.some(use => !use.providerField && !use.question) ? await knownRefs(model, ctx) : new Set<string>();
  const fields = uses.some(use => use.providerField)
    ? await questionRuleFields([], { db: ctx.db, quoteId: model.quote.id }) : [];
  const fieldIds = new Set(fields.map(field => field.internal_field));
  const reportedByPart = new Map<CheckNode, ReadonlySet<string>>();
  const findings = new Map<string, CheckFinding>();
  for (const { ref, site, providerField, question } of uses) {
    if (question) continue; // deletedQuestions below
    if ((providerField ? fieldIds : refs).has(ref)) continue;
    if (site.part) {
      const reported = reportedByPart.get(site.part) ?? rawSpanRefs(site.part, refs);
      reportedByPart.set(site.part, reported);
      if (reported.has(ref)) continue;
    }
    const key = `unknown_value.${site.where}.${ref}`;
    if (findings.has(key)) continue;
    const tab = site.context === "text" ? "content" : "show when";
    findings.set(key, { rule: "unknown_value", level: "block", key,
      message: `“${ref}” is not a known value in the ${site.context}`,
      ...(site.section && { section: site.section }), ...(site.qid && { qid: site.qid }),
      ...(site.context !== "calculation" && { tab }) });
  }
  return [...findings.values()];
};

/** What the pop-up editor offers (VISITOR_RULE_FIELDS, and names of older rules) although a pop-up on the page can't read it, in words. */
export const POPUP_CANT_READ: ReadonlyMap<string, string> = new Map([
  ["state", "the visitor's state"], ["device", "the visitor's device"], ["os", "the visitor's operating system"],
  ["utm_source", "the UTM source of the link"], ["utm_medium", "the UTM medium of the link"],
  ["utm_campaign", "the UTM campaign of the link"], ["utm_content", "the UTM content of the link"],
  ["placement", "the Facebook placement of the ad"], ["date_et", "the date"], ["time_et", "the time of day"], ["weekday_et", "the day of the week"],
  ["hour_et", "the hour of the day"], ["hour", "the hour of the day"], ["weekday", "the day of the week"], ["traffic_share", "the share of traffic"],
]);
/** Every rule of the funnel that asks for a question no screen of it asks (any more): routing rules, and the rules unknownValues reads. */
export const deletedQuestions: CheckRule = async (model, { db }) => {
  const asked = new Set<string>();
  const names = new Map<string, string>();
  for (const screen of distinctSections(model.screens)) {
    names.set(screen.section, screen.sectionName);
    for (const field of collectKnownAnswerFields(screen.nodes)) asked.add(field);
  }
  const findings = new Map<string, CheckFinding>();
  const add = (where: string, who: string, ref: string, place: Partial<CheckFinding>, fact?: string) => {
    if (asked.has(ref)) return;
    const key = `deleted_question.${where}.${ref}`;
    findings.set(key, { rule: "deleted_question", level: "block", key, ...place,
      message: fact ? `${who} asks for ${fact}. A pop-up can't read that. Choose an answer instead.`
        : `${who} asks for “${ref}”, but no screen of this funnel asks that question` });
  };
  for (const { ref, site, question } of valueUses(model)) {
    if (!question) continue;
    const name = site.section && names.get(site.section);
    const fact = site.where.startsWith("popup.") ? POPUP_CANT_READ.get(ref) : undefined, of = name ? ` ${fact ? "" : "of "}“${name}”` : "";
    add(site.where, site.context === "calculation" ? "A calculation" : `${fact ? "The rule of the pop-up" : "The “Show when” rule"}${of}`, ref, {
      ...(site.section && { section: site.section, tab: "show when" as const }), ...(site.qid && { qid: site.qid }) }, fact);
  }
  const { results } = await db.prepare(`SELECT public_id, rule_name, conditions_json FROM leadgen_quote_routing_rules
    WHERE quote_id = ? AND status = 'active' ORDER BY priority, id`).bind(model.quote.id)
    .all<{ public_id: string; rule_name: string; conditions_json: string }>();
  for (const row of results) {
    for (const { field: ref } of rowsOf(parseJsonColumn(row.conditions_json), "groups")) {
      // Only a routing rule can ask for a fact of the visit (state, device, hour, utm …); a "Show when" rule reads answers.
      if (typeof ref === "string" && !ENTRY_KNOWN_ROUTING_FIELDS.has(ref) && !ref.startsWith("dyn:") && !ref.startsWith("ready:")) add(`routing.${row.public_id}`, `Routing rule “${row.rule_name}”`, ref, {});
    }
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = [rawCodes, unknownValues, deletedQuestions];
