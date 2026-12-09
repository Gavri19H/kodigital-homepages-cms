import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { answerQuestionsBySection } from "../../../../public/leadgen/dynamic/l1/answer-questions";
import { findUnknownCodes } from "../../../../public/leadgen/dynamic/l1/codes";
import { ownValue } from "../../../../public/leadgen/dynamic/l1/formats";
import { dynReadyVariables, dynVariableSources } from "../../../../public/leadgen/dynamic/registry";
import { isRecord } from "./traps";
import { walkNodes, type CheckModel, type CheckRule, type CheckFinding, type CheckContext, type CheckNode } from "./traps";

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

function* partTexts(node: CheckNode, spans: Record<string, unknown> | undefined) {
  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (key !== "dyn") yield* stringsIn(value);
  }
  const dyn = node.props?.dyn;
  if (!isRecord(dyn)) return;
  // l1/vars-option.ts:61-70, l2/after-answer.ts:27-50, l4/button-action.ts:56-83.
  for (const span of Object.values(spans ?? {})) {
    if (isRecord(span) && typeof span.fallback === "string") yield span.fallback;
  }
  const messages = isRecord(dyn.after_answer) && dyn.after_answer.messages;
  if (isRecord(messages)) {
    for (const message of Object.values(messages)) {
      if (isRecord(message) && typeof message.text === "string") yield message.text;
    }
  }
  const copy = isRecord(dyn.button_action) && dyn.button_action.copy;
  if (isRecord(copy) && typeof copy.text === "string") yield copy.text;

  // l3/options.ts:201-215,220-275,332-350 defines the comparison's span-bearing copy.
  const compare = dyn.compare;
  if (isRecord(compare)) {
    for (const key of ["left_caption", "left_label", "right_caption", "right_label", "left_chips", "right_chips"]) {
      yield* stringsIn(compare[key]);
    }
    if (Array.isArray(compare.rows_under_pictures)) {
      for (const row of compare.rows_under_pictures) {
        if (isRecord(row)) yield* stringsIn([row.label, row.left, row.right]);
      }
    }
  }
}

export const rawCodes: CheckRule = async (model, ctx) => {
  const texts: Array<{ raw: string; section: string; qid?: string; spans?: Record<string, unknown> }> = [];
  for (const screen of distinctSections(model.screens)) {
    walkNodes(screen.nodes, node => {
      const spans = partSpans(node);
      for (const raw of partTexts(node, spans)) {
        if (raw.includes("{{")) texts.push({ raw, section: screen.section, qid: node.question_id, spans });
      }
    });
  }
  // Plain copy and parts without spans can be checked without any quote-source reads.
  const refs = texts.some(text => text.spans) ? await knownRefs(model, ctx) : new Set<string>();
  const findings: CheckFinding[] = [];
  for (const { raw, section, qid, spans } of texts) {
    // fill.ts:83-85 uses the part's own span. At publish its target must also exist on the quote.
    const unknown = findUnknownCodes(raw, key => {
      const span = spans && ownValue(spans, key);
      return isRecord(span) && typeof span.var === "string" && refs.has(span.var);
    });
    for (const { token, index } of unknown) {
      findings.push({ rule: "raw_code", level: "block", message: `“${token}” is not a known value`,
        section, qid, tab: "content", key: `raw_code.${section}.${qid ?? ""}.${index}` });
    }
  }
  return findings;
};

export const RULES: readonly CheckRule[] = [rawCodes];
