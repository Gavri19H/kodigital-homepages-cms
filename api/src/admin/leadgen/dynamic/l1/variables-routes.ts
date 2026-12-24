import { L1ReadFailed, l1RuleFields, readL1Settings, readStoredL1, variablesArea, type L1Settings } from "../../../../public/leadgen/dynamic/l1/area";
import type { quoteSections } from "../../../../public/leadgen/dynamic/l1/samples";
import type { Units } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { dynReadyVariables, registerDynAdminRoute, type DynIssue } from "../../../../public/leadgen/dynamic/registry";
import { SPAN_TOKEN_RE, validateCalc, type CalcNode } from "../../../../public/leadgen/dynamic/shared/variables";
import type { AdminContext } from "../../offers-handlers";

export const REMOVED_VARIABLES_HEADER = "X-L1-Removed-Variables";
// Read and save responses carry the stored revision in this header. The editor sends back
// the revision it loaded; a save over someone else's newer save is refused.
export const VARIABLES_REVISION_HEADER = "X-L1-Revision";
export const STALE_SAVE_MESSAGE = "Someone else saved this funnel. Reload to see their changes.";
const MAX_SETTINGS_BYTES = 256 * 1024;

declare module "hono" {
  interface ContextVariableMap {
    l1SavedQuoteId?: number;
  }
}

async function quoteId(c: AdminContext): Promise<number | null> {
  const { idSelector } = await import("../../offers-handlers");
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return null;
  const quote = await c.env.DB.prepare(selector.column === "id"
    ? "SELECT id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number }>();
  return quote?.id ?? null;
}

function withQuote(handler: (c: AdminContext, id: number) => Promise<Response>) {
  return async (c: AdminContext) => {
    const id = await quoteId(c);
    return id === null ? c.json({ error: "Funnel not found" }, 404) : handler(c, id);
  };
}

/** Everything the editor reads goes through the strict reader (l1/area.ts), never the visitor page's forgiving one. */
const storedVariables = readStoredL1;

/** Says a failed read instead of answering with an empty list or a bare error. */
function readOrSay(handler: (c: AdminContext, id: number) => Promise<Response>) {
  return async (c: AdminContext, id: number) => {
    try {
      return await handler(c, id);
    } catch (error) {
      if (!(error instanceof L1ReadFailed)) throw error;
      console.error("variables: the stored settings could not be read", error.message);
      return c.json({ error: "The stored values of this funnel can't be read right now. Nothing was changed. Try again in a moment." }, 503);
    }
  };
}

const unreadable = (c: AdminContext) => c.json({ error: "The stored values of this funnel can't be understood. They stay as they are, and nothing can be saved over them here." }, 409);

export async function variablesRevision(json: string | null | undefined): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json ?? ""));
  return Array.from(new Uint8Array(digest).subarray(0, 8), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Number questions that say nothing about a real number (no default, placeholder or lowest value): their example is a
// plain 1 (l1/samples.ts answerDefault), and the tab says so (R7-268).
async function standInAnswers(sections: Parameters<typeof import("../../../../public/leadgen/dynamic/l1/answer-questions").answerQuestionsBySection>[0]): Promise<Set<string>> {
  const { answerQuestionsBySection } = await import("../../../../public/leadgen/dynamic/l1/answer-questions");
  const given = (value: unknown) => (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(Number(value));
  const refs = new Set<string>();
  for (const { questions } of answerQuestionsBySection(sections)) {
    for (const { node, fields, key } of questions) {
      const { spec, rule } = fields[0]!;
      if (key && !rule?.stored_choices?.length && ![spec.defaultValue, node.props?.placeholder, node.props?.min].some(given)) refs.add(`answer:${key}`);
    }
  }
  return refs;
}

async function getVariables(c: AdminContext, id: number): Promise<Response> {
  const { readVariableSamples } = await import("../../../../public/leadgen/dynamic/l1/samples");
  const { json, settings } = await storedVariables(c.env.DB, id);
  if (!settings) return unreadable(c);
  const { sections, fields, hiddenRefs, samples, answers, answersByRef, ready, calculation } = await readVariableSamples(c.env.DB, id, settings, Date.now());
  if (c.req.query("answer_refs") === "1") {
    // A multi-choice answer is text; the Studio offers its list formats by this flag.
    const items = Array.from(answersByRef, ([id, { variable: { label, valueType, multiChoice }, questionId, units }]) =>
      ({ id, label, valueType, multiChoice, questionId, units }));
    return c.json({ groups: [{ group: "Answers", items }] });
  }
  const publicFields = fields.filter(field => !hiddenRefs.has(`answer:${field.internal_field}`));
  const standIns = await standInAnswers(sections);
  const standIn = (answer: (typeof answers)[number]) => (answer.valueType === "number" || answer.valueType === "money")
    && "defaultSample" in answer && answer.defaultSample === 1 && standIns.has(answer.id);
  return c.json({
    settings: { ...settings, samples }, answers: answers.map(answer => standIn(answer) ? { ...answer, standIn: true } : answer), ready,
    calculationExamples: Object.fromEntries(settings.calcs.map(calc => [calc.id, calculation(calc.id).text])),
    screens: sections.map(({ public_id, section_name }) => ({ public_id, name: section_name })),
    rule_fields: [...publicFields, ...l1RuleFields(settings)],
  }, 200, { [VARIABLES_REVISION_HEADER]: await variablesRevision(json) });
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

// Stored rule groups and part text can both nest. Inspect structured fields so an
// operator's literal text or a rule's comparison value never becomes a reference.
function walkJson(value: unknown, visit: (entry: unknown) => void): void {
  const pending = [value];
  while (pending.length) {
    const entry = pending.pop();
    visit(entry);
    if (entry && typeof entry === "object") {
      for (const child of Object.values(entry)) pending.push(child);
    }
  }
}

function ruleRefs(value: unknown, useField: (field: string) => void): void {
  walkJson(value, entry => {
    const rule = object(entry);
    if (!rule || typeof rule.op !== "string") return;
    const field = rule.field ?? rule.when;
    if (typeof field === "string") useField(field);
  });
}

function textRefs(text: unknown, group: unknown, use: (ref: string) => void): void {
  const spans = object(object(group)?.spans);
  if (!spans) return;
  walkJson(text, entry => {
    if (typeof entry !== "string") return;
    for (const match of entry.matchAll(SPAN_TOKEN_RE)) {
      const ref = object(spans[match[1]!])?.var;
      if (typeof ref === "string") use(ref);
    }
  });
}

async function storedRuleUses(db: D1Database, quoteId: number) {
  const result = await db.prepare(`
    WITH owner(id) AS (VALUES (?)),
    variants AS (SELECT v.id, v.auction_id, v.variant_label FROM leadgen_funnel_variants v
                 JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = (SELECT id FROM owner))
    SELECT rule_name || ' routing rule' AS place, conditions_json AS rules
      FROM leadgen_quote_routing_rules WHERE quote_id = (SELECT id FROM owner)
    UNION ALL
    SELECT COALESCE(r.rule_name, v.variant_label || ' ' || r.rule_type) || ' rule', r.conditions_json
      FROM leadgen_funnel_rules r JOIN variants v ON v.id = r.variant_id
    UNION ALL
    SELECT COALESCE(p.name, 'Page ' || (p.position + 1)) || ' slot ' || (s.position + 1) || ' rule', s.rules_json
      FROM leadgen_funnel_page_slots s JOIN leadgen_funnel_pages p ON p.id = s.page_id
      WHERE s.rules_json IS NOT NULL AND (p.quote_id = (SELECT id FROM owner) OR p.variant_id IN (SELECT id FROM variants))
    UNION ALL
    SELECT a.auction_name || ' auction rule', r.conditions_json FROM leadgen_auction_rules r
      JOIN leadgen_auctions a ON a.id = r.auction_id
      WHERE a.quote_id = (SELECT id FROM owner) OR a.id IN (SELECT auction_id FROM variants)
    UNION ALL
    SELECT area || ' settings rule', json FROM leadgen_dyn_quote_settings WHERE quote_id = (SELECT id FROM owner) AND area <> ?
  `).bind(quoteId, variablesArea.area).all<{ place: string; rules: string }>();
  return result.results;
}

async function scanStoredUses(
  db: D1Database, quoteId: number, sections: Awaited<ReturnType<typeof quoteSections>>,
  note: (ref: string, place: string) => void, ruleUse: (field: string, place: string) => void,
) {
  const { parseDynamicJson } = await import("../../../../public/leadgen/config-dto");
  for (const section of sections) {
    const text = (ref: string) => note(ref, section.section_name + " screen text");
    const rule = (field: string) => ruleUse(field, section.section_name + " screen rule");
    const dyn = object(parseDynamicJson(section.dyn_json));
    textRefs([section.headline_text, section.subheadline_text], dyn?.vars_section, text);
    const content = parseDynamicJson(section.content_json);
    walkJson(content, entry => {
      const part = object(entry);
      if (typeof part?.type !== "string") return;
      const { dyn: partDyn, ...props } = object(part.props) ?? {};
      const bound = part.bind === "section_headline" ? section.headline_text
        : part.bind === "section_subheadline" ? section.subheadline_text : undefined;
      textRefs([props, part.choices, bound], object(partDyn)?.vars, text);
    });
    ruleRefs(content, rule);
    ruleRefs(dyn, rule);
    ruleRefs(parseDynamicJson(section.continue_timing_json), rule);
  }
  for (const { place, rules } of await storedRuleUses(db, quoteId)) {
    ruleRefs(parseDynamicJson(rules), field => ruleUse(field, place));
  }
}

function definitions(settings: L1Settings): Map<string, string> {
  return new Map([
    ...settings.calcs.map(({ id, label }) => [`calc:${id}`, label] as const),
    ...settings.timers.map(({ id, label }) => [`timer:${id}`, label] as const),
  ]);
}

function dynRuleVariable(field: string): string | undefined {
  const calc = /^dyn:l1:calc_(.+)$/.exec(field);
  if (calc) return `calc:${calc[1]}`;
  const timer = /^dyn:l1:timer_(.+)_ended$/.exec(field);
  if (timer) return `timer:${timer[1]}`;
}

async function checkRemovals(
  db: D1Database, id: number, previous: L1Settings, next: L1Settings, removedInTab: ReadonlySet<string>,
): Promise<{ issues: DynIssue[]; withheldSamples: Set<string> }> {
  const withheldSamples = new Set<string>();
  const remaining = definitions(next);
  const removed = definitions(previous);
  for (const ref of remaining.keys()) {
    if (!removedInTab.has(ref)) removed.delete(ref);
  }
  for (const ref of Object.keys(previous.samples)) {
    if (!Object.hasOwn(next.samples, ref) && !removed.has(ref)) removed.set(ref, remaining.get(ref) ?? ref);
  }
  const uses = new Map<string, Set<string>>();
  const aliases = new Map<string, Set<string>>();
  function linkNames(a: string, b: string) {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const refs = aliases.get(from) ?? new Set<string>();
      refs.add(to);
      aliases.set(from, refs);
    }
  }
  function note(ref: string, place: string) {
    for (const candidate of [ref, ...(aliases.get(ref) ?? [])]) {
      if (!removed.has(candidate)) continue;
      const places = uses.get(candidate) ?? new Set<string>();
      places.add(place);
      uses.set(candidate, places);
    }
  }
  let ruleAnswers = new Map<string, Set<string>>();
  function ruleUse(field: string, place: string) {
    const ref = dynRuleVariable(field);
    if (ref) note(ref, place);
    else {
      note(`answer:${field}`, place);
      for (const answer of ruleAnswers.get(field) ?? []) note(answer, place);
    }
  }
  if (removed.size || Object.keys(next.samples).some(ref => ref.startsWith("answer:"))) {
    const { quoteSections, questionSamples } = await import("../../../../public/leadgen/dynamic/l1/samples");
    const sections = await quoteSections(db, id, removed.size > 0);
    const questions = questionSamples(sections, previous.samples, new Date().toISOString().slice(0, 10));
    for (const ref of questions.hiddenRefs) {
      if (Object.hasOwn(next.samples, ref)) {
        return { issues: [{ path: "samples", code: "hidden_answer", message: "Hidden answers cannot have saved samples." }], withheldSamples };
      }
      // GET omitted this stored sample. Its absence from the draft isn't a removal.
      if (removed.delete(ref)) withheldSamples.add(ref);
    }
    if (removed.size) {
      ruleAnswers = questions.answerRefsByField;
      for (const [field, refs] of ruleAnswers) {
        const alias = `answer:${field}`;
        if (questions.answersByRef.has(alias)) continue; // A picked name takes precedence over a storage field.
        for (const ref of refs) linkNames(alias, ref);
      }
      for (const { internal_field, label } of questions.fields) {
        const alias = `answer:${internal_field}`;
        if (removed.has(alias)) removed.set(alias, label);
      }
      for (const { id: ref, label } of dynReadyVariables()) {
        if (removed.has(ref)) removed.set(ref, label);
      }
      for (const [ref, { variable }] of questions.answersByRef) {
        if (ref !== variable.id) linkNames(ref, variable.id);
        if (removed.has(ref)) removed.set(ref, variable.label);
      }
      await scanStoredUses(db, id, sections, note, ruleUse);
    }
  }

  // Check the proposed trees. Deleting a dependent at the same time is valid.
  for (const calc of next.calcs) {
    const place = calc.label + " calculation";
    function variable(ref: string) {
      if ((ref.startsWith("calc:") || ref.startsWith("timer:")) && !remaining.has(ref) && !removed.has(ref)) {
        const [kind, name] = ref.split(":");
        removed.set(ref, (kind === "calc" ? "Missing calculation " : "Missing timer ") + name);
      }
      note(ref, place);
    }
    function visit(tree: CalcNode) {
      if ("var" in tree) variable(tree.var);
      if (!("op" in tree)) return;
      if (tree.op === "if") ruleRefs(tree.cond, field => {
        const ref = dynRuleVariable(field);
        if (ref) variable(ref);
        else ruleUse(field, place);
      });
      tree.args.forEach(visit);
    }
    visit(calc.tree);
  }
  const issues = [...uses].map(([ref, places]) => ({
    path: ref, code: "variable_in_use", message: `${removed.get(ref)} is used in: ${[...places].join(", ")}`,
  }));
  return { issues, withheldSamples };
}

async function putVariables(c: AdminContext, id: number): Promise<Response> {
  const tooLarge = () => c.json({ error: "Variables settings must be 256 KB or smaller." }, 413);
  if (Number(c.req.header("Content-Length")) > MAX_SETTINGS_BYTES) return tooLarge();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  if (c.req.raw.body) {
    for await (const chunk of c.req.raw.body) {
      bytes += chunk.byteLength;
      if (bytes > MAX_SETTINGS_BYTES) return tooLarge();
      chunks.push(decoder.decode(chunk, { stream: true }));
    }
  }
  chunks.push(decoder.decode());
  let settings: unknown = null;
  try {
    settings = JSON.parse(chunks.join(""));
  } catch {
    // The area validator returns the same settings issue for unreadable JSON.
  }
  const issues = variablesArea.validate(settings);
  if (issues.length) return c.json({ issues }, 400);
  const db = c.env.DB;
  const { json: storedJson, settings: previous } = await storedVariables(db, id);
  if (!previous) return unreadable(c);
  const row = storedJson === null ? null : { json: storedJson };
  const loaded = c.req.header(VARIABLES_REVISION_HEADER);
  if (loaded !== undefined && loaded !== await variablesRevision(row?.json)) {
    return c.json({ error: STALE_SAVE_MESSAGE }, 409);
  }
  // The editor may reuse an ID after Remove. Preserve that removal intent, even
  // when the submitted list already contains a new calculation or timer with the ID.
  const removedInTab = new Set(c.req.header(REMOVED_VARIABLES_HEADER)?.split(","));
  const next = settings as L1Settings;
  const { issues: used, withheldSamples } = await checkRemovals(db, id, previous, next, removedInTab);
  if (used.length) return c.json({ issues: used }, 409);
  let toStore = next;
  if (withheldSamples.size) {
    // Keep surviving keys in stored order so opening and saving yields the same JSON.
    const retained = Object.entries(previous.samples).filter(([ref]) => withheldSamples.has(ref) || Object.hasOwn(next.samples, ref));
    toStore = { ...next, samples: { ...Object.fromEntries(retained), ...next.samples } };
    const issues = variablesArea.validate(toStore);
    if (issues.length) return c.json({ issues }, 400);
  }
  const json = JSON.stringify(toStore);
  const conflict = () => c.json({ error: "Variables changed during this save. Reload the Variables tab and try again." }, 409);
  const unchanged = !row && !toStore.calcs.length && !toStore.timers.length && !Object.keys(toStore.samples).length;
  if (unchanged) {
    // Saving the no-row default never creates a row: a stored area turns the
    // dynamic engine on for a live classic funnel. The revision stays the no-row one.
  } else if (row?.json === json) {
    // A concurrent edit during removal checks must still produce the guarded upsert's conflict.
    if ((await storedVariables(db, id)).json !== json) return conflict();
  } else {
    if (withheldSamples.size && new TextEncoder().encode(json).byteLength > MAX_SETTINGS_BYTES) return tooLarge();
    // Slice 3.1d: a save that would switch a funnel's engine is refused.
    const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
    const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: id, area: variablesArea.area, json }] });
    if (refused) return c.json(refused, 409);
    const write = await db.prepare(`
      INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
      ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = datetime('now')
      WHERE leadgen_dyn_quote_settings.json = ?
    `).bind(id, variablesArea.area, json, row?.json ?? null).run();
    if (write.meta.changes === 0) return conflict();
    c.set("l1SavedQuoteId", id);
  }
  return c.json({ settings }, 200, { [VARIABLES_REVISION_HEADER]: await variablesRevision(unchanged ? null : json) });
}

async function example(c: AdminContext, id: number): Promise<Response> {
  const { readJsonBody } = await import("../../offers-handlers");
  const body = (await readJsonBody(c)) ?? {};
  const { readVariableSamples } = await import("../../../../public/leadgen/dynamic/l1/samples");
  if ("ref" in body && !("tree" in body)) {
    const { varsOption } = await import("../../../../public/leadgen/dynamic/l1/vars-option");
    const issues = varsOption.validate({ spans: { preview: { var: body.ref, format: body.format } } }, {});
    if (issues.length) return c.json({ issues }, 400);
    const ref = body.ref as string;
    let format = body.format as string | undefined;
    const settings = await readL1Settings(c.env.DB, id);
    const samples = await readVariableSamples(c.env.DB, id, settings, Date.now());
    const { formatValue } = await import("../../../../public/leadgen/dynamic/l1/formats");
    const context: Parameters<typeof formatValue>[2] = { locale: "en-US" };
    const currency = samples.resolve("ready:currency");
    if (typeof currency === "string") context.currency = currency;

    const source = format === "unit_visitor" ? settings.calcs.find(calc => "calc:" + calc.id === ref)?.unit_from ?? ref : ref;
    const answer = samples.answersByRef.get(source);
    if (source.startsWith("answer:") && (!answer || answer.variable.choices || (format === "unit_visitor" && answer.units))) {
      const { answerQuestionsBySection } = await import("../../../../public/leadgen/dynamic/l1/answer-questions");
      const questions = answerQuestionsBySection(samples.sections).flatMap(section => section.questions);
      const name = source.slice("answer:".length);
      const named = questions.find(q => q.key === name || q.alias === name);
      const question = named ?? questions.find(q => q.fields.some(field => field.spec.field === name));
      const field = named ? named.fields[0] : question?.fields.find(field => field.spec.field === name);
      if (ref === source) {
        context.choices = field?.rule?.stored_choices?.map(({ stored, label }) => ({ value: stored, label }))
          ?? field?.rule?.choices;
      }
      if (format === "unit_visitor" && question?.node.type === "NumberInputQuestion" && field) {
        const { groups } = await import("../../../../public/leadgen/dynamic/l2/units");
        const { UNIT_CHOSEN_PREFIX, unitName } = await import("../../../../public/leadgen/dynamic/l2/shared/units-math");
        const unitGroup = groups.find(group => group.key === "units")!;
        const units = unitGroup.project(object(question.node.props?.dyn)?.units, question.node) as
          (Units & { base: string; alt: string; factor: number }) | undefined;
        if (units) {
          const alternate = samples.resolve(UNIT_CHOSEN_PREFIX + field.spec.field) === unitName(units, "b");
          context.unit = { ...units, chosen: alternate ? "alt" : "base" };
          // The visitor displays the alternate height as feet and inches (l1/client/fill.ts).
          if (alternate && units.pair === "cm_ftin") format = "cm_ftin";
        }
      }
    }
    const value = samples.resolve(ref) ?? null;
    return c.json({ value, text: formatValue(value, format, context) });
  }
  const treeIssues = validateCalc(body.tree);
  if (treeIssues.length) return c.json({ issues: treeIssues }, 400);
  const settingsIssues = variablesArea.validate(body.settings);
  if (settingsIssues.length) return c.json({ issues: settingsIssues }, 400);

  const settings = body.settings as L1Settings;
  // Evaluate the draft with the same raw samples, rule fields and result formatting
  // as the saved rows. Saved calculation IDs are c + digits.
  const draft = { id: "preview", label: "Preview", tree: body.tree as CalcNode };
  const { calculation } = await readVariableSamples(c.env.DB, id, { ...settings, calcs: [...settings.calcs, draft] }, Date.now());
  const { value, text } = calculation(draft.id);
  return c.json({ value, text });
}

export function registerL1AdminRoutes(): void {
  const path = "l1/variables";
  registerDynAdminRoute({ lane: "l1", method: "GET", path, handler: withQuote(readOrSay(getVariables)) });
  registerDynAdminRoute({
    lane: "l1", method: "PUT", path, handler: withQuote(readOrSay(putVariables)),
    publicChange: { quoteId: async c => c.get("l1SavedQuoteId") ?? null },
  });
  registerDynAdminRoute({ lane: "l1", method: "POST", path: `${path}/example`, handler: withQuote(example) });
}
