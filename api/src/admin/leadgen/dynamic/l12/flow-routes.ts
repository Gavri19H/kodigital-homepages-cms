import { answerRefNames } from "../../../../public/leadgen/dynamic/l1/answer-key";
import { projectPopups } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { forgetConnectorsArea } from "../../../../public/leadgen/dynamic/l11/server/area-cache";
import type { ConnectorsArea } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { flowArea, L12_AREA, type L12Screen, type L12Settings } from "../../../../public/leadgen/dynamic/l12/area";
import { OPENED_WITH_BACK_FIELD } from "../../../../public/leadgen/dynamic/l12/rules";
import { registerDynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { testVisitSecret } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { idSelector, parseJsonColumn, type AdminContext } from "../../offers-handlers";
import { recordTag, recordTagMatches, tagStored } from "../../record-etag";
import type { RuleBuilderField } from "../../rule-fields";

const MAX_SETTINGS_BYTES = 64 * 1024;
type Activation = { domain: string; slug: string | null };

declare module "hono" {
  interface ContextVariableMap {
    l12SavedQuoteId?: number;
  }
}

async function resolveQuote(c: AdminContext) {
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return null;
  return c.env.DB.prepare(selector.column === "id"
    ? "SELECT id, public_id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id, public_id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number; public_id: string }>();
}

// The public page takes Flow for switched off when it can't be read. The editor must not: it would show the defaults, and
// a Save would write them over the stored settings. An older database has no table and so nothing stored.
class FlowUnread extends Error {}
async function readStoredFlow(db: D1Database, quoteId: number): Promise<{ settings: L12Settings; json: string } | undefined> {
  const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quoteId, L12_AREA).first<{ json: string }>().catch((error: unknown) => {
      if (/no such table/i.test(String(error))) return null;
      throw new FlowUnread(String(error));
    });
  const settings = row && parseJsonColumn(row.json);
  return row && !flowArea.validate(settings).length ? { settings: settings as L12Settings, json: row.json } : undefined;
}

// Both routes answer a failed read in words the Flow tab and the panels can show.
const orUnread = (handler: (c: AdminContext) => Promise<Response>) => (c: AdminContext): Promise<Response> => handler(c).catch((error: unknown) => {
  if (!(error instanceof FlowUnread)) throw error;
  return c.json({ error: "The stored flow settings couldn't be read. Nothing was changed. Reload the page and try again." }, 503);
});

async function enabledActivations(db: D1Database, quoteId: number): Promise<Activation[]> {
  const rows = await db.prepare(`
    SELECT s.domain, sq.slug FROM leadgen_site_quotes sq JOIN sites s ON s.id = sq.site_id
    WHERE sq.quote_id = ? AND sq.enabled = 1 ORDER BY s.domain, s.id
  `).bind(quoteId).all<Activation>();
  return rows.results;
}

async function quoteScreens(db: D1Database, quoteId: number) {
  return (await quoteScreenRows(db, quoteId)).map(({ public_id, section_name: name }) => ({ public_id, name }));
}

async function quoteScreenRows(db: D1Database, quoteId: number) {
  // Use the variable picker's placement order, including the quote-owned first page.
  const rows = await db.prepare(`
    SELECT s.id, s.public_id, s.section_name, s.content_json
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quoteId, quoteId).all<{ id: number; public_id: string; section_name: string; content_json: string | null }>();
  return rows.results;
}

// The screen orders a visitor can walk: one per funnel version, each starting
// with the quote's shared first page.
async function screenOrders(db: D1Database, quoteId: number): Promise<string[][]> {
  const rows = await db.prepare(`
    SELECT p.variant_id, s.public_id
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    ORDER BY p.variant_id IS NOT NULL, p.variant_id, p.position, p.id
  `).bind(quoteId, quoteId).all<{ variant_id: number | null; public_id: string }>();
  const shared: string[] = [];
  const versions = new Map<number, string[]>();
  for (const row of rows.results) {
    if (row.variant_id === null) shared.push(row.public_id);
    else versions.set(row.variant_id, [...versions.get(row.variant_id) ?? [], row.public_id]);
  }
  return versions.size ? [...versions.values()].map(order => [...shared, ...order]) : [shared];
}

// "Email is already a customer" (the l11 rule field provider) is answered by the
// quote's App account connector. Without one it is never known.
const ALREADY_CUSTOMER_FIELD = "dyn:l11:already_customer";
async function hasAppAccountConnector(db: D1Database, quoteId: number): Promise<boolean> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
      .bind(quoteId).first<{ json: string }>();
    if (!row) return false;
    const area = JSON.parse(row.json) as Partial<ConnectorsArea> | null;
    return Array.isArray(area?.connectors) && area.connectors.some(connector => connector?.kind === "app_account");
  } catch {
    // Older databases can lack the table; a damaged row offers no connector.
    return false;
  }
}

// "Show this screen only when" fields: every answer of the quote, each with the
// screens that ask it and the screens it is already given on (known_on: a
// screen that asks it comes earlier in at least one funnel version; a screen's
// own answers and answers asked only later are never known when it shows), then
// the dynamic fields a part's show-when offers (rule-fields.ts
// questionRuleFields with the providers; "Email is already a customer" only
// with an App account connector), and "Opened with Back", which saving Flow
// turns on.
type ScreenRuleField = RuleBuilderField & { screens?: string[]; known_on?: string[] };
async function screenRuleFields(db: D1Database, quoteId: number): Promise<ScreenRuleField[]> {
  const { questionRuleFields } = await import("../../rule-fields");
  const [rows, orders, appAccount] = await Promise.all([
    quoteScreenRows(db, quoteId), screenOrders(db, quoteId), hasAppAccountConnector(db, quoteId),
  ]);
  const askedOn = new Map<string, string[]>();
  const asks = new Map<string, string[]>();
  for (const row of rows) {
    const fields = questionRuleFields([row]).map(field => field.internal_field);
    asks.set(row.public_id, fields);
    for (const field of fields) askedOn.set(field, [...askedOn.get(field) ?? [], row.public_id]);
  }
  const knownOn = new Map<string, Set<string>>();
  for (const order of orders) {
    const given = new Set<string>();
    for (const screen of order) {
      for (const field of given) {
        if (askedOn.get(field)?.includes(screen)) continue;
        knownOn.set(field, (knownOn.get(field) ?? new Set<string>()).add(screen));
      }
      for (const field of asks.get(screen) ?? []) given.add(field);
    }
  }
  const fields: ScreenRuleField[] = (await questionRuleFields(rows, { db, quoteId }))
    .filter(field => appAccount || field.internal_field !== ALREADY_CUSTOMER_FIELD)
    .map(field => askedOn.has(field.internal_field)
      ? { ...field, screens: askedOn.get(field.internal_field), known_on: [...knownOn.get(field.internal_field) ?? []] }
      : field);
  if (!fields.some(field => field.internal_field === OPENED_WITH_BACK_FIELD.internal_field)) fields.push(OPENED_WITH_BACK_FIELD);
  return fields;
}

// Booleans saved by a Yes / No question match the words "true" / "false", as the engine compares them.
function sameRuleValue(a: unknown, b: unknown): boolean {
  const shape = (value: unknown) => typeof value === "boolean" ? String(value) : value;
  return shape(a) === shape(b);
}

async function screenRuleIssues(db: D1Database, quoteId: number, screens: NonNullable<L12Settings["screens"]>,
  skip: (screen: L12Screen) => boolean = () => false) {
  const issues: Array<{ path: string; code: string; message: string }> = [];
  if (!screens.some(screen => screen.show_when && !skip(screen))) return issues;
  const fields = new Map((await screenRuleFields(db, quoteId)).map(field => [field.internal_field, field]));
  for (const [index, screen] of screens.entries()) {
    if (skip(screen)) continue;
    for (const [at, condition] of (screen.show_when?.conditions ?? []).entries()) {
      const path = `screens[${index}].show_when.conditions[${at}]`;
      const field = fields.get(condition.when);
      if (!field) {
        issues.push(condition.when === ALREADY_CUSTOMER_FIELD
          ? { path: `${path}.when`, code: "no_app_account_screen_rule_field",
            message: `"Email is already a customer" needs an App account connector on this funnel (Connectors tab) for condition ${at + 1}.` }
          : { path: `${path}.when`, code: "unknown_screen_rule_field",
            message: `Choose a field from the list for condition ${at + 1}.` });
        continue;
      }
      if (field.screens?.includes(screen.section)) {
        issues.push({ path: `${path}.when`, code: "own_screen_rule_field",
          message: `Choose an answer from another screen for condition ${at + 1}: this screen's own answers are not given before it shows.` });
        continue;
      }
      if (field.screens && !field.known_on?.includes(screen.section)) {
        issues.push({ path: `${path}.when`, code: "later_screen_rule_field",
          message: `Choose an answer from an earlier screen for condition ${at + 1}: this answer is only asked after this screen, so it is never known when the screen shows.` });
        continue;
      }
      const allowed = field.stored_choices?.length ? field.stored_choices.map(choice => choice.stored)
        : field.choices?.map(choice => choice.value);
      const picked = condition.op === "in" || condition.op === "not_in" ? condition.values ?? []
        : condition.op === "eq" || condition.op === "neq" ? [condition.value] : [];
      if (allowed?.length && !picked.every(value => allowed.some(choice => sameRuleValue(choice, value)))) {
        issues.push({ path: `${path}.${condition.op === "in" || condition.op === "not_in" ? "values" : "value"}`,
          code: "unknown_screen_rule_value", message: `Choose one of the field's answers for condition ${at + 1}.` });
      }
    }
  }
  return issues;
}

// Every A/B version of the quote's funnels; the tab lists the active ones.
async function quoteVersions(db: D1Database, quoteId: number) {
  const rows = await db.prepare(`
    SELECT v.public_id, v.variant_label AS label, f.funnel_name AS funnel, v.status
    FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ?
    ORDER BY f.display_order IS NULL, f.display_order, f.id, v.variant_label, v.id
  `).bind(quoteId).all<{ public_id: string; label: string; funnel: string; status: string }>();
  return rows.results;
}

// Questions a link value can fill: typed answers of this quote. Hidden-typing
// (password) questions and questions with choices are never offered.
async function quoteQuestions(db: D1Database, quoteId: number) {
  const { questionSamples, quoteSections } = await import("../../../../public/leadgen/dynamic/l1/samples");
  const { answers, answersByRef, hiddenRefs } = questionSamples(await quoteSections(db, quoteId), {}, "2000-01-01");
  // The visitor pack finds a question by its key or by "q_" + its id; an id that
  // needs a hashed name (unusual characters) without a key is not offered.
  const matchable = (ref: string): boolean => {
    const questionId = answersByRef.get(ref)?.questionId ?? "";
    const name = ref.slice("answer:".length);
    return name !== answerRefNames({ question_id: questionId })[0] || name === "q_" + questionId;
  };
  const fillable = answers.filter(answer => !hiddenRefs.has(answer.id) && !answer.choices?.length
    && !answer.multiChoice && answer.valueType !== "bool" && matchable(answer.id));
  return { fillable: fillable.map(({ id, label }) => ({ id, label })), hidden: hiddenRefs };
}

async function getFlow(c: AdminContext): Promise<Response> {
  const quote = await resolveQuote(c);
  if (!quote) return c.json({ error: "Funnel not found" }, 404);
  const db = c.env.DB;
  const [stored, screens, activations, secret, versions, questions, ruleFields] = await Promise.all([
    readStoredFlow(db, quote.id),
    quoteScreens(db, quote.id),
    enabledActivations(db, quote.id),
    testVisitSecret(c.env),
    quoteVersions(db, quote.id),
    quoteQuestions(db, quote.id),
    screenRuleFields(db, quote.id),
  ]);
  await tagStored(c, stored?.json ?? null);
  return c.json({
    settings: stored?.settings ?? { v: 1 }, screens, activations, has_signing_key: secret !== null, questions: questions.fillable,
    versions: versions.filter(version => version.status === "active")
      .map(({ public_id, label, funnel }) => ({ public_id, label, funnel })),
    rule_fields: ruleFields,
  });
}

// The GET's no-row default is { v: 1 }. Explicitly empty lists are the same default.
const emptyListKeys = new Set(["links", "screens", "ab_names", "prefill"]);
export function isEmptyFlow(settings: L12Settings): boolean {
  return Object.entries(settings).every(([key, value]) => key === "v" ||
    (emptyListKeys.has(key) && Array.isArray(value) && value.length === 0));
}

// A null result means the request exceeded the byte limit, including streamed bodies.
async function readSettingsText(request: Request): Promise<string | null> {
  if (Number(request.headers.get("Content-Length")) > MAX_SETTINGS_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_SETTINGS_BYTES);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_SETTINGS_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes.subarray(0, size));
  } catch {
    return "";
  } finally {
    reader.releaseLock();
  }
}

// A row's identity for "sent back exactly as stored", whatever order its keys arrive in.
function sameRowKey(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : item);
}

async function putFlow(c: AdminContext): Promise<Response> {
  const quote = await resolveQuote(c);
  if (!quote) return c.json({ error: "Funnel not found" }, 404);
  const text = await readSettingsText(c.req.raw);
  if (text === null) return c.json({ error: "Flow settings exceed 64 KB." }, 413);
  const settings = parseJsonColumn(text);
  const issues = flowArea.validate(settings);
  if (issues.length) return c.json({ issues }, 400);
  const { links, screens: screenSettings, ab_names: abNames, prefill } = settings as L12Settings;
  const ifMatch = c.req.header("If-Match")?.trim();
  const match = ifMatch === "*" ? undefined : ifMatch;
  const checked = match === undefined ? undefined : await readStoredFlow(c.env.DB, quote.id);
  async function changed(current: typeof checked) {
    const present = current?.settings ?? { v: 1 };
    await tagStored(c, current?.json ?? null);
    if (sameRowKey(present) === sameRowKey(settings) || (!current && isEmptyFlow(settings as L12Settings))) {
      return c.json({ settings: present });
    }
    return c.json({ settings: present }, 412);
  }
  if (match !== undefined && !recordTagMatches(match, await recordTag(checked?.json ?? null))) return changed(checked);
  if (prefill?.length) {
    const { fillable, hidden } = await quoteQuestions(c.env.DB, quote.id);
    const ids = new Set(fillable.map(question => question.id));
    for (const [index, row] of prefill.entries()) {
      if (hidden.has(row.question)) {
        issues.push({ path: `prefill[${index}].question`, code: "hidden_prefill_question",
          message: `A hidden-typing question is never filled from the link (row ${index + 1}).` });
      } else if (!ids.has(row.question)) {
        issues.push({ path: `prefill[${index}].question`, code: "unknown_prefill_question",
          message: `Choose a typed-answer question from this funnel for link answer row ${index + 1}.` });
      }
    }
  }
  if (abNames?.length) {
    const versionIds = new Set((await quoteVersions(c.env.DB, quote.id)).map(version => version.public_id));
    for (const [index, row] of abNames.entries()) {
      if (!versionIds.has(row.variant)) {
        issues.push({ path: `ab_names[${index}].variant`, code: "unknown_ab_version",
          message: `Choose an A/B version from this funnel for name row ${index + 1}.` });
      }
    }
  }
  if (links?.length || screenSettings?.length) {
    const screens = await quoteScreens(c.env.DB, quote.id);
    const screenIds = new Set(screens.map(screen => screen.public_id));
    // A trigger can display a popup without a board placement. It can have its
    // own screen settings, but cannot become a link or Back destination.
    const popupIds = new Set<string>();
    if (screenSettings?.some(screen => !screenIds.has(screen.section))) {
      const row = await c.env.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'popups'")
        .bind(quote.id).first<{ json: string }>();
      const { rules } = projectPopups(parseJsonColumn(row?.json ?? null));
      if (rules.length) {
        const active = await c.env.DB.prepare(`
          SELECT public_id FROM leadgen_sections WHERE display_mode = 'popup' AND status = 'active'
          AND public_id IN (SELECT value FROM json_each(?))
        `).bind(JSON.stringify(rules.map(rule => rule.popup))).all<{ public_id: string }>();
        for (const popup of active.results) popupIds.add(popup.public_id);
      }
    }
    // The Flow tab sends back stored rows for screens it no longer lists.
    // Keep exact matches on every save, including a repeat save.
    const storedRow = match === undefined ? await readStoredFlow(c.env.DB, quote.id) : checked;
    const kept = new Set<string>();
    if (storedRow) {
      const offBoard = (id: string | undefined) => id !== undefined && !screenIds.has(id);
      for (const row of storedRow.settings.links ?? []) if (offBoard(row.section)) kept.add("l" + sameRowKey(row));
      for (const row of storedRow.settings.screens ?? []) {
        if (offBoard(row.section) || offBoard(row.back)) kept.add("s" + sameRowKey(row));
      }
    }
    const keptLink = (link: unknown) => kept.has("l" + sameRowKey(link));
    const keptScreen = (screen: unknown) => kept.has("s" + sameRowKey(screen));
    for (const [index, link] of (links ?? []).entries()) {
      if (keptLink(link)) continue;
      if (!screenIds.has(link.section)) {
        issues.push({ path: `links[${index}].section`, code: "unknown_link_section",
          message: `Choose a screen from this funnel for link ${index + 1}.` });
      }
    }
    for (const [index, screen] of (screenSettings ?? []).entries()) {
      if (keptScreen(screen)) continue;
      if (!screenIds.has(screen.section) && !popupIds.has(screen.section)) {
        issues.push({ path: `screens[${index}].section`, code: "unknown_screen_section",
          message: `Choose a screen from this funnel for screen row ${index + 1}.` });
      }
      if (screen.back !== undefined && !screenIds.has(screen.back)) {
        issues.push({ path: `screens[${index}].back`, code: "unknown_back_screen",
          message: `Choose a screen from this funnel for Back on screen row ${index + 1}.` });
      }
    }
    if (screenSettings?.length) issues.push(...await screenRuleIssues(c.env.DB, quote.id, screenSettings, keptScreen));
  }
  if (issues.length) return c.json({ issues }, 400);
  const json = JSON.stringify(settings);
  const stored = match !== undefined ? checked : await c.env.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(quote.id, L12_AREA).first<{ json: string }>();
  if (stored?.json === json) return c.json({ settings });
  // A stored Flow row turns the dynamic engine on for a live classic funnel.
  // Saving the absent default without a row never creates one.
  if (!stored && isEmptyFlow(settings as L12Settings)) return c.json({ settings });
  // Slice 3.1d: a save that would switch a funnel's engine is refused.
  const { engineSwitchRefusal } = await import("../../../../public/leadgen/look/engine-guard");
  const refused = await engineSwitchRefusal(c.env, { quoteSettings: [{ quoteId: quote.id, area: L12_AREA, json }] });
  if (refused) return c.json(refused, 409);
  const write = match === undefined ? await c.env.DB.prepare(`
    INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
    ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
    WHERE leadgen_dyn_quote_settings.json <> excluded.json
  `).bind(quote.id, L12_AREA, json).run() : checked ? await c.env.DB.prepare(`
    UPDATE leadgen_dyn_quote_settings SET json = ?, updated_at = datetime('now')
    WHERE quote_id = ? AND area = ? AND json = ?
  `).bind(json, quote.id, L12_AREA, checked.json).run() : await c.env.DB.prepare(`
    INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
    ON CONFLICT(quote_id, area) DO NOTHING
  `).bind(quote.id, L12_AREA, json).run();
  if (match !== undefined && !write.meta.changes) return changed(await readStoredFlow(c.env.DB, quote.id));
  if (write.meta.changes) {
    forgetConnectorsArea(quote.public_id);
    c.set("l12SavedQuoteId", quote.id);
  }
  return c.json({ settings });
}

export function registerL12AdminRoutes(): void {
  registerDynAdminRoute({ lane: "l12", method: "GET", path: "l12/flow", handler: orUnread(getFlow) });
  registerDynAdminRoute({
    lane: "l12", method: "PUT", path: "l12/flow", handler: orUnread(putFlow),
    publicChange: { quoteId: async c => c.get("l12SavedQuoteId") ?? null },
  });
}
