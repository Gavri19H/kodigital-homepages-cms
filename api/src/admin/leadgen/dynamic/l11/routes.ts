import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../public/leadgen/components/registry";
import { parseSectionComponents } from "../../../../public/leadgen/config-dto";
import { forgetConnectorsArea } from "../../../../public/leadgen/dynamic/l11/server/area-cache";
import type { ConnectorsArea } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { validateConnectorsArea, validateConnectorsForSave } from "../../../../public/leadgen/dynamic/l11/shared/validate";
import { dynComponents, type DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { parseJsonColumn, readJsonBody, type AdminContext } from "../../offers-handlers";

declare module "hono" {
  interface ContextVariableMap {
    l11SavedQuoteId?: number;
  }
}

const path = "l11/quotes/:quote_id/connectors";
export const UNREADABLE_AREA = "The saved connector settings could not be read.";

function editableArea({ v, connectors, plan }: ConnectorsArea): ConnectorsArea {
  return { v, connectors, plan };
}

export async function readConnectorsArea(db: D1Database, quoteId: number): Promise<ConnectorsArea | null> {
  const row = await db.prepare(
    "SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'",
  ).bind(quoteId).first<{ json: string }>();
  if (!row) return { v: 1, connectors: [], plan: [] };
  const stored = parseJsonColumn(row.json);
  // Older plans may still need a hidden-answer mapping corrected in the editor.
  if (validateConnectorsArea(stored, { secretAnswerKeys: [] }).length) return null;
  return editableArea(stored as ConnectorsArea);
}

export async function readConnectorSections(db: D1Database, quoteId: number) {
  // Placements cover every candidate on a page, including the quote-owned first
  // page. Older variant placements can predate an explicit page.
  const { results } = await db.prepare(`
    SELECT s.public_id, s.section_name AS name, s.content_json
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
  `).bind(quoteId, quoteId).all<{ public_id: string; name: string; content_json: string | null }>();
  return results.map(({ public_id, name, content_json }) => ({
    public_id, name, nodes: flattenComponents(parseSectionComponents(content_json ?? "")),
  }));
}

function hiddenAnswer(node: LeadgenComponentNode, dynamicAnswers: ReadonlySet<string>): boolean {
  if (COMPONENT_CATALOG[node.type]?.produces == null && !dynamicAnswers.has(node.type)) return false;
  const options = node.props?.dyn;
  return options !== null && typeof options === "object" && !Array.isArray(options) &&
    Object.values(options).some((option: unknown) =>
      option !== null && typeof option === "object" && "secret" in option && option.secret === true);
}

async function quoteForRequest(c: AdminContext) {
  return c.env.DB.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
    .bind(c.req.param("quote_id") ?? "").first<{ id: number }>();
}

async function getConnectors(c: AdminContext): Promise<Response> {
  const quote = await quoteForRequest(c);
  if (!quote) return c.json({ error: "Quote not found." }, 404);
  const area = await readConnectorsArea(c.env.DB, quote.id);
  return area ? c.json(area) : c.json({ error: UNREADABLE_AREA }, 500);
}

async function putConnectors(c: AdminContext, validate: typeof validateConnectorsForSave): Promise<Response> {
  const quote = await quoteForRequest(c);
  if (!quote) return c.json({ error: "Quote not found." }, 404);
  const db = c.env.DB;
  const [input, sections] = await Promise.all([readJsonBody(c), readConnectorSections(db, quote.id)]);
  const dynamicAnswers = new Set(dynComponents().filter(({ catalog }) =>
    catalog.category === "question" || (catalog.produces !== "" && catalog.produces !== "none")).map(part => part.type));
  const hidden = new Set<string>();
  for (const { nodes } of sections) {
    for (const node of nodes) {
      if (typeof node?.question_key === "string" && node.question_key && hiddenAnswer(node, dynamicAnswers)) {
        hidden.add(node.question_key);
      }
    }
  }
  const secretAnswerKeys = [...hidden];
  // A caller may have a server-side copy of the area. Check its input shape
  // too, but always derive the list being stored from this quote's own parts.
  if (input && "secret_answers" in input) {
    const issues = validate(input, { secretAnswerKeys });
    if (issues.length) return c.json({ issues }, 400);
  }
  const body: unknown = input && { ...input, secret_answers: secretAnswerKeys };
  const issues = validate(body, { secretAnswerKeys });
  if (issues.length) return c.json({ issues }, 400);
  const area = editableArea(body as ConnectorsArea);

  // A copy shares its source's connector IDs and keys. Read the previous
  // membership, check the other quotes and replace this area in one D1 write.
  await db.batch([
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
        )
    `).bind(quote.id, JSON.stringify(area.connectors.map(connector => connector.id)), quote.id),
    db.prepare(`
      INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
      VALUES (?, 'connectors', ?, datetime('now'))
      ON CONFLICT(quote_id, area) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
    `).bind(quote.id, JSON.stringify(body)),
  ]);
  // The next visit served by this isolate uses the saved settings at once.
  forgetConnectorsArea(c.req.param("quote_id") ?? "");
  c.set("l11SavedQuoteId", quote.id);
  return c.json(area);
}

export const ROUTES: DynAdminRoute[] = [
  { lane: "l11", method: "GET", path, handler: getConnectors },
  {
    lane: "l11", method: "PUT", path, handler: c => putConnectors(c, validateConnectorsForSave),
    publicChange: { quoteId: async c => c.get("l11SavedQuoteId") ?? null },
  },
];
