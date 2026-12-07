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

async function getFlow(c: AdminContext): Promise<Response> {
  const quote = await resolveQuote(c);
  if (!quote) return c.json({ error: "Quote not found" }, 404);
  const db = c.env.DB;
  const [settings, screens, activations, secret] = await Promise.all([
    readL12Settings(db, quote.id),
    quoteScreens(db, quote.id),
    enabledActivations(db, quote.id),
    testVisitSecret(c.env),
  ]);
  return c.json({ settings, screens, activations, has_signing_key: secret !== null });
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
  const links = (settings as L12Settings).links;
  if (links?.length) {
    const screens = await quoteScreens(c.env.DB, quote.id);
    const screenIds = new Set(screens.map(screen => screen.public_id));
    for (const [index, link] of links.entries()) {
      if (!screenIds.has(link.section)) {
        issues.push({ path: `links[${index}].section`, code: "unknown_link_section",
          message: `Choose a screen from this quote for link ${index + 1}.` });
      }
    }
    if (issues.length) return c.json({ issues }, 400);
  }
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
