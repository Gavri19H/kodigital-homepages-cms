import { flowArea, L12_AREA, readL12Settings, type L12Settings } from "../../../../public/leadgen/dynamic/l12/area";
import { registerDynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { mintTestToken, testVisitSecret } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { idSelector, parseJsonColumn, readJsonBody, type AdminContext } from "../../offers-handlers";

const MAX_SETTINGS_BYTES = 64 * 1024;
const TEST_LINK_SECONDS = 7 * 24 * 60 * 60;
const OFFER_ID_LENGTH = /^.{0,64}$/su; // Count Unicode characters without copying the string.
type Activation = { domain: string; slug: string | null };

declare module "hono" {
  interface ContextVariableMap {
    l12SavedQuoteId?: number;
  }
}

async function resolveQuoteId(c: AdminContext): Promise<number | null> {
  const selector = idSelector("quote", c.req.query("quote_id") ?? "");
  if (!selector) return null;
  const quote = await c.env.DB.prepare(selector.column === "id"
    ? "SELECT id FROM leadgen_quotes WHERE id = ?"
    : "SELECT id FROM leadgen_quotes WHERE public_id = ?"
  ).bind(selector.value).first<{ id: number }>();
  return quote?.id ?? null;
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
  const quoteId = await resolveQuoteId(c);
  if (quoteId === null) return c.json({ error: "Quote not found" }, 404);
  const db = c.env.DB;
  const [settings, screens, activations, secret] = await Promise.all([
    readL12Settings(db, quoteId),
    quoteScreens(db, quoteId),
    enabledActivations(db, quoteId),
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
  const quoteId = await resolveQuoteId(c);
  if (quoteId === null) return c.json({ error: "Quote not found" }, 404);
  const text = await readSettingsText(c.req.raw);
  if (text === null) return c.json({ error: "Flow settings exceed 64 KB." }, 413);
  const settings = parseJsonColumn(text);
  const issues = flowArea.validate(settings);
  if (issues.length) return c.json({ issues }, 400);
  const links = (settings as L12Settings).links;
  if (links?.length) {
    const screens = await quoteScreens(c.env.DB, quoteId);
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
  `).bind(quoteId, L12_AREA, JSON.stringify(settings)).run();
  c.set("l12SavedQuoteId", quoteId);
  return c.json({ settings });
}

async function makeTestLink(c: AdminContext): Promise<Response> {
  const quoteId = await resolveQuoteId(c);
  if (quoteId === null) return c.json({ error: "Quote not found" }, 404);
  const body = await readJsonBody(c);
  if (body === null) return c.json({ error: "Enter the test link options as an object." }, 400);
  const forceOffer = body.force_offer;
  if (forceOffer !== undefined && (typeof forceOffer !== "string" || !OFFER_ID_LENGTH.test(forceOffer))) {
    return c.json({ error: "Use a product offer id of up to 64 characters." }, 400);
  }
  const secret = await testVisitSecret(c.env);
  if (secret === null) return c.json({ error: "Test links need the signing key." }, 503);
  const now = Math.floor(Date.now() / 1000);
  const token = await mintTestToken(secret, quoteId, { forceOffer }, now);
  const activations = await enabledActivations(c.env.DB, quoteId);
  const links = activations.map(({ domain, slug }) => {
    const path = slug ? `/lg/${encodeURIComponent(slug)}` : "/lg";
    return { domain, slug, url: `https://${domain}${path}?lg_test=${encodeURIComponent(token)}` };
  });
  return c.json({ token, expires_at: new Date((now + TEST_LINK_SECONDS) * 1000).toISOString(), links });
}

export function registerL12AdminRoutes(): void {
  registerDynAdminRoute({ lane: "l12", method: "GET", path: "l12/flow", handler: getFlow });
  registerDynAdminRoute({
    lane: "l12", method: "PUT", path: "l12/flow", handler: putFlow,
    publicChange: { quoteId: async c => c.get("l12SavedQuoteId") ?? null },
  });
  registerDynAdminRoute({ lane: "l12", method: "POST", path: "l12/test-link", handler: makeTestLink });
}
