import { quoteCanReachOffer } from "../../../../public/leadgen/dynamic/l8/resolve";
import { OFFER_FORCE_PARAM, TEST_VISIT_PARAM, testVisitSecret } from "../../../../public/leadgen/dynamic/l8/test-link";
import { mintTestToken } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { readJsonBody, type AdminContext } from "../../offers-handlers";

const TEST_LINK_SECONDS = 7 * 24 * 60 * 60;
const enabledActivations = `
  FROM leadgen_quotes q
  JOIN leadgen_site_quotes sq ON sq.quote_id = q.id
  JOIN sites s ON s.id = sq.site_id
  WHERE sq.enabled = ? AND s.domain <> ''`;

export async function testLinkHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (!body) return c.json({ error: "Send the test link options as a JSON object." }, 400);
  const { quote, site, mark, force } = body;
  if (typeof quote !== "string" || !quote.startsWith("lgq_")) return c.json({ error: "Choose a funnel." }, 400);
  if (site !== undefined && typeof site !== "string") return c.json({ error: "Choose a site by its ID." }, 400);
  if (typeof mark !== "boolean") return c.json({ error: "Choose whether to mark this as a test visit." }, 400);
  if (!mark && force === undefined) return c.json({ error: "Mark the visit as a test or choose an offer to force." }, 400);
  const offerError = { error: "Choose an active product offer to force." };
  if (force !== undefined && typeof force !== "string") return c.json(offerError, 400);

  const activation = await c.env.DB.prepare(`
    SELECT q.id, s.domain, sq.slug,
      EXISTS (SELECT 1 FROM leadgen_dyn_product_offers WHERE public_id = ? AND status = 'active') AS active_offer
    ${enabledActivations}
      AND q.public_id = ? AND (? IS NULL OR s.id = ?)
    ORDER BY s.id LIMIT 1
  `).bind(force ?? null, 1, quote, site ?? null, site ?? null)
    .first<{ id: number; domain: string; slug: string | null; active_offer: number }>();
  if (!activation) return c.json({ error: "This funnel has no enabled activation on a matching site." }, 404);
  if (force !== undefined && !activation.active_offer) return c.json(offerError, 400);

  const secret = await testVisitSecret(c.env);
  if (secret === null) return c.json({ error: "Test links need the signing key." }, 503);
  const nowSec = Math.floor(Date.now() / 1000);
  const token = await mintTestToken(secret, activation.id, { test: mark, forceOffer: force }, nowSec);
  const path = activation.slug ? `/lg/${encodeURIComponent(activation.slug)}` : "/lg";
  const url = new URL(path, `https://${activation.domain}`);
  url.searchParams.set(mark ? TEST_VISIT_PARAM : OFFER_FORCE_PARAM, token);
  const reply = { url: url.href, expires_at: new Date((nowSec + TEST_LINK_SECONDS) * 1000).toISOString() };
  if (force !== undefined && !await quoteCanReachOffer(c.env.DB, activation.id, force)) {
    return c.json({
      ...reply,
      warning: "No checkout in this funnel can show the selected offer, so the link opens without forcing it.",
    });
  }
  return c.json(reply);
}
