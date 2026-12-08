import { answerRefNames } from "../../../../public/leadgen/dynamic/l1/answer-key";
import { forgetConnectorsArea } from "../../../../public/leadgen/dynamic/l11/server/area-cache";
import { flowArea, L12_AREA, readL12Settings, type L12Settings } from "../../../../public/leadgen/dynamic/l12/area";
import { registerDynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { testVisitSecret } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { idSelector, parseJsonColumn, type AdminContext } from "../../offers-handlers";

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

async function enabledActivations(db: D1Database, quoteId: number): Promise<Activation[]> {
  const rows = await db.prepare(`
    SELECT s.domain, sq.slug FROM leadgen_site_quotes sq JOIN sites s ON s.id = sq.site_id
    WHERE sq.quote_id = ? AND sq.enabled = 1 ORDER BY s.domain, s.id
  `).bind(quoteId).all<Activation>();
  return rows.results;
}

async function quoteScreens(db: D1Database, quoteId: number) {
  // Use the variable picker's placement order, including the quote-owned first page.
  const rows = await db.prepare(`
    SELECT s.public_id, s.section_name AS name
    FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id = p.section_id
    WHERE p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )
    GROUP BY s.id
    ORDER BY MIN(p.variant_id IS NOT NULL), MIN(p.variant_id), MIN(p.position), s.id
  `).bind(quoteId, quoteId).all<{ public_id: string; name: string }>();
  return rows.results;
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
  if (!quote) return c.json({ error: "Quote not found" }, 404);
  const db = c.env.DB;
  const [settings, screens, activations, secret, versions, questions] = await Promise.all([
    readL12Settings(db, quote.id),
    quoteScreens(db, quote.id),
    enabledActivations(db, quote.id),
    testVisitSecret(c.env),
    quoteVersions(db, quote.id),
    quoteQuestions(db, quote.id),
  ]);
  return c.json({
    settings, screens, activations, has_signing_key: secret !== null, questions: questions.fillable,
    versions: versions.filter(version => version.status === "active")
      .map(({ public_id, label, funnel }) => ({ public_id, label, funnel })),
  });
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

async function putFlow(c: AdminContext): Promise<Response> {
  const quote = await resolveQuote(c);
  if (!quote) return c.json({ error: "Quote not found" }, 404);
  const text = await readSettingsText(c.req.raw);
  if (text === null) return c.json({ error: "Flow settings exceed 64 KB." }, 413);
  const settings = parseJsonColumn(text);
  const issues = flowArea.validate(settings);
  if (issues.length) return c.json({ issues }, 400);
  const { links, screens: screenSettings, ab_names: abNames, prefill } = settings as L12Settings;
  if (prefill?.length) {
    const { fillable, hidden } = await quoteQuestions(c.env.DB, quote.id);
    const ids = new Set(fillable.map(question => question.id));
    for (const [index, row] of prefill.entries()) {
      if (hidden.has(row.question)) {
        issues.push({ path: `prefill[${index}].question`, code: "hidden_prefill_question",
          message: `A hidden-typing question is never filled from the link (row ${index + 1}).` });
      } else if (!ids.has(row.question)) {
        issues.push({ path: `prefill[${index}].question`, code: "unknown_prefill_question",
          message: `Choose a typed-answer question of this quote for link answer row ${index + 1}.` });
      }
    }
  }
  if (abNames?.length) {
    const versionIds = new Set((await quoteVersions(c.env.DB, quote.id)).map(version => version.public_id));
    for (const [index, row] of abNames.entries()) {
      if (!versionIds.has(row.variant)) {
        issues.push({ path: `ab_names[${index}].variant`, code: "unknown_ab_version",
          message: `Choose an A/B version of this quote for name row ${index + 1}.` });
      }
    }
  }
  if (links?.length || screenSettings?.length) {
    const screens = await quoteScreens(c.env.DB, quote.id);
    const screenIds = new Set(screens.map(screen => screen.public_id));
    for (const [index, link] of (links ?? []).entries()) {
      if (!screenIds.has(link.section)) {
        issues.push({ path: `links[${index}].section`, code: "unknown_link_section",
          message: `Choose a screen from this quote for link ${index + 1}.` });
      }
    }
    for (const [index, screen] of (screenSettings ?? []).entries()) {
      if (!screenIds.has(screen.section)) {
        issues.push({ path: `screens[${index}].section`, code: "unknown_screen_section",
          message: `Choose a screen from this quote for screen row ${index + 1}.` });
      }
      if (screen.back !== undefined && !screenIds.has(screen.back)) {
        issues.push({ path: `screens[${index}].back`, code: "unknown_back_screen",
          message: `Choose a screen from this quote for Back on screen row ${index + 1}.` });
      }
    }
  }
  if (issues.length) return c.json({ issues }, 400);
  await c.env.DB.prepare(`
    INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)
    ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
  `).bind(quote.id, L12_AREA, JSON.stringify(settings)).run();
  forgetConnectorsArea(quote.public_id);
  c.set("l12SavedQuoteId", quote.id);
  return c.json({ settings });
}

export function registerL12AdminRoutes(): void {
  registerDynAdminRoute({ lane: "l12", method: "GET", path: "l12/flow", handler: getFlow });
  registerDynAdminRoute({
    lane: "l12", method: "PUT", path: "l12/flow", handler: putFlow,
    publicChange: { quoteId: async c => c.get("l12SavedQuoteId") ?? null },
  });
}
