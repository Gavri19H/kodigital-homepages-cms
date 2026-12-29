import { fieldsOf } from "../../../../leadgen/answers";
import { sha256Hex } from "../../../../public/leadgen/auction/parse";
import { flattenComponents, leadgenComponentName } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims } from "../../../../public/leadgen/components/presets";
import { COMPONENT_CATALOG } from "../../../../public/leadgen/components/registry";
import { registrationParts, passwordSubmit, type AccountPart } from "../../../../public/leadgen/dynamic/r6-p14/form";
import { dynPartId, parseSectionComponents } from "../../../../public/leadgen/config-dto";
import { answerRefNames } from "../../../../public/leadgen/dynamic/l1/answer-key";
import { forgetConnectorsArea } from "../../../../public/leadgen/dynamic/l11/server/area-cache";
import { listSends, SEND_LOG_LIMIT } from "../../../../public/leadgen/dynamic/l11/server/send-log";
import type { Cell, Connector, ConnectorsArea, PlanRow } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { validateConnectorsArea, validateConnectorsForSave } from "../../../../public/leadgen/dynamic/l11/shared/validate";
import { hiddenAnswerOptions } from "../../../../public/leadgen/dynamic/l2/shared/secret-rules";
import { projectPopups } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { dynComponents, dynReadyVariables, dynVariableSources, type DynAdminRoute, type DynIssue } from "../../../../public/leadgen/dynamic/registry";
import { parseVarRef } from "../../../../public/leadgen/dynamic/shared/variables";
import { parseJsonColumn, readJsonBody, type AdminContext } from "../../offers-handlers";
import { dynLibraryTiles } from "../slots";

declare module "hono" {
  interface ContextVariableMap {
    l11SavedQuoteId?: number;
  }
}

const path = "l11/quotes/:quote_id/connectors";
const copyPath = path + "/copy-from/:source_quote_id";
const selectConnectors = "SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'";
export const UNREADABLE_AREA = "The saved connector settings could not be read.";

function editableArea({ v, connectors, plan }: ConnectorsArea): ConnectorsArea {
  return { v, connectors, plan };
}

function connectorsEtag(area: ConnectorsArea): string {
  return `"${sha256Hex(JSON.stringify(area))}"`;
}

async function readConnectorsSnapshot(db: D1Database, quoteId: number): Promise<{ area: ConnectorsArea; json: string | null } | null> {
  const row = await db.prepare(selectConnectors).bind(quoteId).first<{ json: string }>();
  if (!row) return { area: { v: 1, connectors: [], plan: [] }, json: null };
  const stored = parseJsonColumn(row.json);
  // Older plans may still need a hidden-answer mapping corrected in the editor.
  if (validateConnectorsArea(stored, { secretAnswerKeys: [] }).length) return null;
  return { area: editableArea(stored as ConnectorsArea), json: row.json };
}

export async function readConnectorsArea(db: D1Database, quoteId: number): Promise<ConnectorsArea | null> {
  return (await readConnectorsSnapshot(db, quoteId))?.area ?? null;
}

export async function readConnectorSections(db: D1Database, quoteId: number) {
  // Placements cover every candidate on a page, including the quote-owned first
  // page. Older variant placements can predate an explicit page.
  const { results } = await db.prepare(`
    SELECT s.public_id, s.section_name AS name, s.content_json, s.display_mode
    FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    LEFT JOIN leadgen_funnel_pages page ON page.id = p.page_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id),
             MIN(COALESCE(page.position, p.position)), MIN(p.position), s.id
  `).bind(quoteId, quoteId).all<{ public_id: string; name: string; content_json: string | null; display_mode: string | null }>();
  return results.map(({ public_id, name, content_json, display_mode }) => {
    const parts = parseSectionComponents(content_json ?? "");
    const account = parts as unknown as AccountPart[];
    const submit = registrationParts(account)?.submit ?? passwordSubmit(account);
    return { public_id, name, display_mode, nodes: flattenComponents(parts),
      ...(submit && { passwordPart: submit.question_id }) };
  });
}

async function quoteForRequest(c: AdminContext, param = "quote_id") {
  return c.env.DB.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
    .bind(c.req.param(param) ?? "").first<{ id: number }>();
}

// Same connector id rule as validate.ts.
const CONNECTOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// F7: the last sends of one connection of this quote (rows are scoped by the quote in the address).
async function getSends(c: AdminContext): Promise<Response> {
  const connectorId = c.req.param("connector_id") ?? "";
  if (!CONNECTOR_ID.test(connectorId)) return c.json({ error: "Use a connector ID in UUID format." }, 400);
  const quote = await quoteForRequest(c);
  if (!quote) return c.json({ error: "Funnel not found." }, 404);
  const rows = await listSends(c.env.DB, quote.id, connectorId, SEND_LOG_LIMIT);
  return c.json(rows.map(row => ({
    at: row.created_at, moment: row.moment, event: row.event, outcome: row.outcome,
    http_status: row.http_status, reason: row.reason, attempt: row.attempt, test: row.test === 1,
  })));
}

async function getConnectors(c: AdminContext): Promise<Response> {
  const quote = await quoteForRequest(c);
  if (!quote) return c.json({ error: "Funnel not found." }, 404);
  const area = await readConnectorsArea(c.env.DB, quote.id);
  if (!area) return c.json({ error: UNREADABLE_AREA }, 500);
  c.header("ETag", connectorsEtag(area));
  return c.json(area);
}

type ConnectorSections = Awaited<ReturnType<typeof readConnectorSections>>;

export async function popupIdsForSections(db: D1Database, quoteId: number, sections: ConnectorSections): Promise<string[]> {
  // Use the placed pop-up rule from dynamic/l7/settings-handlers.ts:146.
  const ids = new Set(sections.filter(row => row.display_mode === "popup").map(row => row.public_id));
  // Rule targets use the same active sections as the funnel's picker (l7/list-handler.ts:36–44).
  const stored = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quoteId, "popups").first<{ json: string }>();
  const { rules } = projectPopups(parseJsonColumn(stored?.json ?? null));
  const ruleIds = [...new Set(rules.map(rule => rule.popup))];
  if (ruleIds.length) {
    const { results } = await db.prepare(`
      SELECT s.public_id FROM json_each(?) ref JOIN leadgen_sections s ON s.public_id = ref.value
      WHERE s.display_mode = ? AND s.status = ? ORDER BY ref.key
    `).bind(JSON.stringify(ruleIds), "popup", "active").all<{ public_id: string }>();
    for (const row of results) ids.add(row.public_id);
  }
  return [...ids];
}

function connectorQuestions(sections: Pick<ConnectorSections[number], "nodes">[]) {
  const dynamicAnswers = new Set(dynComponents().filter(({ catalog }) =>
    catalog.category === "question" || (catalog.produces !== "" && catalog.produces !== "none")).map(part => part.type));
  return sections.flatMap(section => section.nodes).filter(node => node &&
    (COMPONENT_CATALOG[node.type]?.produces != null || dynamicAnswers.has(node.type)));
}

function secretAnswersForSections(sections: ConnectorSections): string[] {
  const questions = connectorQuestions(sections);
  const analyticsKeys = new Set(questions.map(node => node.question_key));
  const hidden = new Set<string>();
  for (const node of questions) {
    if (!hiddenAnswerOptions(node.props?.dyn)) continue;
    for (const name of answerRefNames(node)) {
      if (name === node.question_key || !analyticsKeys.has(name)) hidden.add(name);
    }
  }
  return [...hidden];
}

type Question = ReturnType<typeof connectorQuestions>[number];

// The fields an answer is recorded in. The visitor page finds an answer by them too (l1/client/resolve.ts find).
function storedAnswerNames(node: Question): string[] {
  return [...fieldsOf(node).map(answer => answer.field), ...collectAnswerKeyClaims([node]).keys()];
}

// R7-246: the stored field of a hidden answer names it too, unless a question has that name of its own. Only a save asks
// for these: the visitor page never hands out such a field, so the stored list keeps the names above.
export function hiddenAnswersForSave(sections: ConnectorSections): string[] {
  const questions = connectorQuestions(sections);
  const ownNames = new Set(questions.flatMap(node => answerRefNames(node)));
  const stored = questions.filter(node => hiddenAnswerOptions(node.props?.dyn)).flatMap(storedAnswerNames);
  return [...new Set([...secretAnswersForSections(sections), ...stored.filter(name => !ownNames.has(name))])];
}

// R6B-28: every name under which an event field can read an answer of these screens.
export function connectorAnswerNames(sections: Pick<ConnectorSections[number], "nodes">[]): string[] {
  const names = new Set<string>();
  for (const node of connectorQuestions(sections)) {
    for (const name of [...answerRefNames(node), ...storedAnswerNames(node)]) names.add(name);
    // One name question answers both picks (l1/client/resolve.ts namePicks).
    if (node.type === "NameFieldsGroup" && !node.internal_field) names.add("first_name").add("last_name");
  }
  return [...names];
}

function staleSettings(c: AdminContext): Response {
  return c.json({ error: "The connector settings changed. Reload and try again." }, 412);
}

async function putConnectors(c: AdminContext, validate: typeof validateConnectorsForSave): Promise<Response> {
  const quote = await quoteForRequest(c);
  if (!quote) return c.json({ error: "Funnel not found." }, 404);
  const db = c.env.DB;
  const ifMatch = c.req.header("If-Match")?.trim();
  const snapshot = await readConnectorsSnapshot(db, quote.id);
  let guard = "";
  let expected: (string | number)[] = [];
  if (ifMatch !== undefined && ifMatch !== "*") {
    if (!snapshot) return staleSettings(c);
    const etag = connectorsEtag(snapshot.area);
    // The edge can weaken a GET tag. Use the progress route's comparison (l6/progress-handlers.ts:105–109).
    const matches = (tag: string) => tag.trim().replace(/^W\//, "") === etag;
    if (!ifMatch.split(",").some(matches)) {
      // The previous PUT may have committed before its reply was lost.
      const { v, connectors, plan } = await readJsonBody(c) ?? {};
      if (JSON.stringify({ v, connectors, plan }) === JSON.stringify(snapshot.area)) {
        return c.json(snapshot.area);
      }
      return staleSettings(c);
    }
    // Both writes must still see the exact row used for this tag, including its server-only fields.
    if (snapshot.json === null) {
      guard = `NOT EXISTS (${selectConnectors})`;
      expected = [quote.id];
    } else {
      guard = `EXISTS (${selectConnectors} AND json IS ?)`;
      expected = [quote.id, snapshot.json];
    }
  }
  const [input, sections] = await Promise.all([readJsonBody(c), readConnectorSections(db, quote.id)]);
  const secretAnswerKeys = secretAnswersForSections(sections);
  const hiddenAnswers = hiddenAnswersForSave(sections);
  const popupIds = await popupIdsForSections(db, quote.id, sections);
  // A caller may have a server-side copy of the area. Check its input shape
  // too, but always derive the list being stored from this quote's own parts.
  if (input && "secret_answers" in input) {
    const issues = validate(input, { secretAnswerKeys: hiddenAnswers, passwordScreens: sections, popupIds, stored: snapshot?.area });
    if (issues.length) return c.json({ issues }, 400);
  }
  const body: unknown = input && { ...input, secret_answers: secretAnswerKeys };
  const issues = validate(body, { secretAnswerKeys: hiddenAnswers, passwordScreens: sections, popupIds, stored: snapshot?.area });
  if (issues.length) return c.json({ issues }, 400);
  const area = editableArea(body as ConnectorsArea);
  const json = JSON.stringify(body);
  if (snapshot) {
    // Opening the default empty area on a quote without a row must leave it absent.
    const stored = snapshot.json ?? JSON.stringify({ ...snapshot.area, secret_answers: secretAnswerKeys });
    if (json === stored) return c.json(snapshot.area);
  }
  // A stored area turns the dynamic engine on for a live classic funnel. Saving
  // the no-row default, or the stored bytes again, never writes (or purges).
  const current = await db.prepare(selectConnectors).bind(quote.id).first<{ json: string }>();
  if (current ? current.json === JSON.stringify(body) : !area.connectors.length && !area.plan.length) return c.json(area);
  // Slice 3.1d: a save that would switch a funnel's engine is refused.
  const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
  const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: quote.id, area: "connectors", json }] });
  if (refused) return c.json(refused, 409);

  // A copy shares its source's connector IDs and keys. Read the previous
  // membership, check the other quotes and replace this area in one D1 write.
  const values = "?, 'connectors', ?, datetime('now')";
  const source = guard ? `SELECT ${values} WHERE ${guard}` : `VALUES (${values})`;
  const results = await db.batch([
    db.prepare(`
      DELETE FROM leadgen_dyn_vault WHERE owner_kind = 'connector'
        AND owner_id IN (
          SELECT json_extract(old.value, '$.id')
          FROM leadgen_dyn_quote_settings s, json_each(
            CASE WHEN json_valid(s.json) THEN s.json END, '$.connectors'
          ) old
          WHERE s.quote_id = ? AND s.area = 'connectors' AND old.type = 'object'
          EXCEPT SELECT value FROM json_each(?)
        )
        AND NOT EXISTS (
          SELECT 1 FROM leadgen_dyn_quote_settings s
          WHERE s.quote_id <> ? AND s.area = 'connectors'
            AND CASE WHEN json_valid(s.json) THEN EXISTS (
              SELECT 1 FROM json_each(s.json, '$.connectors') other
              WHERE other.type = 'object' AND json_extract(other.value, '$.id') = leadgen_dyn_vault.owner_id
            ) ELSE 1 END
        )${guard ? ` AND ${guard}` : ""}
    `).bind(quote.id, JSON.stringify(area.connectors.map(connector => connector.id)), quote.id, ...expected),
    db.prepare(`
      INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
      ${source}
      ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
    `).bind(quote.id, json, ...expected),
  ]);
  if (guard && results[1]!.meta.changes === 0) return staleSettings(c);
  // The next visit served by this isolate uses the saved settings at once.
  forgetConnectorsArea(c.req.param("quote_id") ?? "");
  c.set("l11SavedQuoteId", quote.id);
  return c.json(area);
}

async function listCopySources(c: AdminContext): Promise<Response> {
  // Return only counts from D1. Opening a source validates its complete area.
  const { results: items } = await c.env.DB.prepare(`
    SELECT q.public_id AS quote_id, q.quote_name AS name,
           COUNT(*) AS cells, s.updated_at
    FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id
    JOIN json_each(CASE WHEN json_valid(s.json) THEN s.json END, '$.plan') r
    JOIN json_each(CASE WHEN r.type = 'object' THEN r.value END, '$.cells') cell
    WHERE s.area = 'connectors' AND typeof(r.key) = 'integer'
      AND typeof(cell.key) = 'integer' AND cell.type = 'object'
    GROUP BY q.id ORDER BY s.updated_at DESC, q.public_id
  `).all<{ quote_id: string; name: string; cells: number; updated_at: string }>();
  return c.json({ items });
}

const matchKinds = ["connection", "screen", "question", "part", "variable"] as const;
type MatchKind = typeof matchKinds[number];
type Matches = Partial<Record<MatchKind, Record<string, string>>>;
type CopyNeed = { kind: MatchKind; ref: string; label: string; preselected?: string };
type ConnectionChoice = Pick<Connector, "id" | "name" | "kind">;
type SourceCell = Pick<Cell, "key" | "event" | "op"> & { moment: PlanRow["moment"]; connector: ConnectionChoice };
type CopyEntry = { cell: SourceCell; copy: Cell; needs: CopyNeed[]; missing: CopyNeed[]; issues?: DynIssue[] };

function isMatches(value: unknown): value is Matches {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.entries(value).every(([kind, picks]) => matchKinds.some(k => k === kind)
      && typeof picks === "object" && picks !== null && !Array.isArray(picks)
      && Object.values(picks).every(id => typeof id === "string"));
}

function* cellSpans(cell: Cell) {
  for (const { source } of cell.fields) {
    if ("spans" in source) yield* Object.values(source.spans);
  }
}

async function copyCatalog(db: D1Database, quoteId: number, area: ConnectorsArea, savedRefs: ReadonlySet<string>) {
  const [sections, variableLists] = await Promise.all([
    readConnectorSections(db, quoteId),
    Promise.all(dynVariableSources().map(source => source.list({ db, quoteId }))),
  ]);
  const connection = new Map(area.connectors.map(({ id, name, kind }) => [id, { id, name, kind }]));
  const screen = new Map(sections.map(section => [section.public_id, section.name]));
  const part = new Map<string, string>();
  const tileLabels = new Map(dynLibraryTiles().map(tile => [tile.defaultType, tile.label]));
  for (const section of sections) {
    for (const [index, node] of section.nodes.entries()) {
      if (typeof node?.type !== "string") continue;
      const props = node.props ?? {};
      const label = [props.label, props.name, props.title, props.text].find((text): text is string =>
        typeof text === "string" && text.trim().length > 0);
      const typeLabel = tileLabels.get(node.type) ??
        (Object.hasOwn(COMPONENT_CATALOG, node.type) ? leadgenComponentName(node.type) : `Part ${index + 1}`);
      part.set(dynPartId(node, index), label ?? typeLabel);
    }
  }
  const question = new Map<string, string>();
  const variable = new Map<string, string>();
  for (const { id, label } of [...dynReadyVariables(), ...variableLists.flat()]) {
    const ref = parseVarRef(id);
    if (ref?.kind === "answer") question.set(ref.name, label);
    else if (ref) variable.set(id, label);
  }
  // A pick saved before a question was named still resolves by its ID alias.
  // Offer that exact saved key alongside current picks. A claimed analytics key wins.
  for (const node of connectorQuestions(sections)) {
    const [key, alias] = answerRefNames(node);
    if (key && alias && savedRefs.has("answer:" + alias) && !question.has(alias)) {
      const label = question.get(key);
      if (label !== undefined) question.set(alias, label);
    }
  }
  return { sections, connection, screen, question, part, variable };
}
type CopyCatalog = Awaited<ReturnType<typeof copyCatalog>>;

// Visit the same references for both endpoints. Required and existing-account
// field names stay with their fields; only the variable in a span is remapped.
function mapCopyCell(original: Cell, moment: PlanRow["moment"], source: CopyCatalog, target: CopyCatalog, matches?: Matches): CopyEntry {
  const connector = source.connection.get(original.connector_id)!; // checked by readConnectorsArea
  const cell = { key: original.key, moment, event: original.event, op: original.op, connector };
  const needs: CopyNeed[] = [];
  const missing: CopyNeed[] = [];
  const resolved = new Map<string, string>();

  function pick(kind: MatchKind, ref: string): string {
    const token = kind + "/" + ref;
    const prior = resolved.get(token);
    if (prior !== undefined) return prior;
    const id = kind === "question" ? ref.slice("answer:".length) : ref;
    const label = kind === "connection" ? connector.name : source[kind].get(id) ?? ref;
    function accepts(choice: string): boolean {
      if (kind === "connection") return target.connection.get(choice)?.kind === connector.kind;
      if (kind === "variable" && parseVarRef(choice)?.kind !== parseVarRef(ref)?.kind) return false;
      return target[kind].has(choice);
    }
    const need: CopyNeed = { kind, ref, label };
    if (accepts(id)) need.preselected = id;
    needs.push(need);
    const picks = matches?.[kind];
    let choice = picks && Object.hasOwn(picks, ref) ? picks[ref] : undefined;
    // L9b-02 keeps a ready-made value when the target offers that exact ID.
    if (choice === undefined && kind === "variable" && ref.startsWith("ready:")) choice = need.preselected;
    if (kind === "question" && choice?.startsWith("answer:")) choice = choice.slice("answer:".length);
    let value = ref;
    if (choice !== undefined && accepts(choice)) value = kind === "question" ? "answer:" + choice : choice;
    else missing.push(need);
    resolved.set(token, value);
    return value;
  }

  const copy = structuredClone(original);
  copy.connector_id = pick("connection", copy.connector_id);
  if (copy.rules.screens) copy.rules.screens = copy.rules.screens.map(id => pick("screen", id));
  if (copy.rules.parts) copy.rules.parts = copy.rules.parts.map(id => pick("part", id));
  for (const span of cellSpans(copy)) {
    span.var = pick(span.var.startsWith("answer:") ? "question" : "variable", span.var);
  }
  if (matches && !missing.length) copy.key = crypto.randomUUID();
  return { cell, copy, needs, missing };
}

function previewRows(rows: { moment: PlanRow["moment"]; entries: CopyEntry[] }[], check?: (plan: PlanRow[]) => DynIssue[]): PlanRow[] {
  const plan: PlanRow[] = [];
  for (const { moment, entries } of rows) {
    const row: PlanRow = { moment, cells: [] };
    plan.push(row);
    for (const entry of entries) {
      if (entry.missing.length) continue;
      row.cells.push(entry.copy);
      const issues = check?.(plan);
      if (issues?.length) {
        row.cells.pop();
        entry.issues = issues;
      }
    }
    if (!row.cells.length) plan.pop();
  }
  return plan;
}

async function copyFrom(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const [sourceQuote, targetQuote] = await Promise.all([quoteForRequest(c, "source_quote_id"), quoteForRequest(c)]);
  if (!sourceQuote || !targetQuote) return c.json({ error: "Funnel not found." }, 404);
  const [sourceArea, targetArea] = await Promise.all([readConnectorsArea(db, sourceQuote.id), readConnectorsArea(db, targetQuote.id)]);
  if (!sourceArea || !targetArea) return c.json({ error: UNREADABLE_AREA }, 409);
  let matches: Matches | undefined;
  if (c.req.method === "POST") {
    const body = await readJsonBody(c);
    if (!isMatches(body?.matches)) return c.json({ error: "Provide a matches object with the chosen target IDs." }, 400);
    matches = body.matches;
  }
  const savedRefs = new Set<string>();
  for (const row of sourceArea.plan) {
    for (const cell of row.cells) {
      for (const span of cellSpans(cell)) savedRefs.add(span.var);
    }
  }
  const [source, target] = await Promise.all([
    copyCatalog(db, sourceQuote.id, sourceArea, savedRefs), copyCatalog(db, targetQuote.id, targetArea, savedRefs),
  ]);
  const rows = sourceArea.plan.map(({ moment, cells }) => ({
    moment, entries: cells.map(cell => mapCopyCell(cell, moment, source, target, matches)),
  }));
  const entries = rows.flatMap(row => row.entries);
  if (!matches) {
    const choices = (items: Map<string, string>) => Array.from(items, ([id, label]) => ({ id, label }));
    return c.json({
      cells: entries.map(({ cell, needs }) => ({ ...cell, needs })),
      target: {
        connections: [...target.connection.values()], screens: choices(target.screen), parts: choices(target.part),
        questions: Array.from(target.question, ([key, label]) => ({ key, label })), variables: choices(target.variable),
      },
    });
  }

  const secretAnswerKeys = secretAnswersForSections(target.sections);
  const popupIds = await popupIdsForSections(db, targetQuote.id, target.sections);
  const check = (plan: PlanRow[]) => validateConnectorsForSave({
    ...targetArea, plan: targetArea.plan.concat(plan), secret_answers: secretAnswerKeys,
  }, { secretAnswerKeys: hiddenAnswersForSave(target.sections), passwordScreens: target.sections, popupIds, stored: targetArea });
  let plan = previewRows(rows);
  if (check(plan).length) {
    const issues = check([]);
    if (issues.length) return c.json({ error: "The target event plan needs correction before copying.", issues }, 409);
    // A destination conflict or hidden answer in one copy must not hide its
    // neighbours. On this error path, retain cells that can be saved together.
    plan = previewRows(rows, check);
  }
  const unmatched = entries.filter(entry => entry.missing.length || entry.issues)
    .map(({ cell, needs, missing, issues }) => ({ cell, needs: issues ? needs : missing, issues }));
  return c.json({ plan, unmatched });
}

export const ROUTES: DynAdminRoute[] = [
  { lane: "l11", method: "GET", path, handler: getConnectors },
  {
    lane: "l11", method: "PUT", path, handler: c => putConnectors(c, validateConnectorsForSave),
    publicChange: { quoteId: async c => c.get("l11SavedQuoteId") ?? null },
  },
  { lane: "l11", method: "GET", path: path + "/:connector_id/sends", handler: getSends },
  { lane: "l11", method: "GET", path: "l11/connectors/sources", handler: listCopySources },
  { lane: "l11", method: "GET", path: copyPath, handler: copyFrom },
  { lane: "l11", method: "POST", path: copyPath + "/preview", handler: copyFrom },
];
