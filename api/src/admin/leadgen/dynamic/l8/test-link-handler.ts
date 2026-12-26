import { forceOfferScreens, TEST_VISIT_RETENTION_SECONDS } from "../../../../public/leadgen/dynamic/l8/resolve";
import { OFFER_FORCE_PARAM, TEST_VISIT_PARAM, testVisitSecret } from "../../../../public/leadgen/dynamic/l8/test-link";
import { mintTestToken } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { readJsonBody, type AdminContext } from "../../offers-handlers";

const TEST_LINK_SECONDS = 7 * 24 * 60 * 60;
const enabledActivations = `
  FROM leadgen_quotes q
  JOIN leadgen_site_quotes sq ON sq.quote_id = q.id
  JOIN sites s ON s.id = sq.site_id
  WHERE sq.enabled = ? AND s.domain <> ''`;

type TestVisitRow = {
  id: string;
  quote_id: number;
  variant_id: number;
  answers_json: string;
  reached_offer_at: number | null;
  created_at: number;
};

const recentVisits = "FROM leadgen_test_visits WHERE quote_id = ? AND created_at BETWEEN ? AND ?";

export async function readRecentTestVisits(db: D1Database, quoteId: number, nowSec = Math.floor(Date.now() / 1000)) {
  const { results } = await db.prepare(`
    SELECT id, quote_id, variant_id, answers_json, reached_offer_at, created_at
    ${recentVisits} ORDER BY created_at DESC, rowid DESC
  `).bind(quoteId, nowSec - TEST_VISIT_RETENTION_SECONDS, nowSec).all<TestVisitRow>();
  return results.map(({ answers_json, ...visit }) => ({ ...visit, answers: JSON.parse(answers_json) as Record<string, unknown> }));
}

export async function testVisitsHandler(c: AdminContext): Promise<Response> {
  // Studio starts with a numeric ID. Test-link minting accepts the stored public ID.
  const id = c.req.param("quote_id") ?? "";
  const column = /^\d+$/.test(id) ? "id" : "public_id";
  const db = c.env.DB;
  const quote = await db.prepare(`SELECT id FROM leadgen_quotes WHERE ${column} = ?`).bind(id).first<{ id: number }>();
  if (!quote) return c.json({ error: "Funnel not found." }, 404);

  const nowSec = Math.floor(Date.now() / 1000);
  if (c.req.query("summary") === "1") {
    const last = await db.prepare(`SELECT MAX(reached_offer_at) AS last_reached_offer_at ${recentVisits}`)
      .bind(quote.id, nowSec - TEST_VISIT_RETENTION_SECONDS, nowSec).first<{ last_reached_offer_at: number | null }>();
    return c.json({ last_reached_offer_at: last?.last_reached_offer_at ?? null });
  }
  return c.json({ items: await readRecentTestVisits(db, quote.id, nowSec) });
}

async function forceOfferWarning(db: D1Database, quoteId: number, offer: string) {
  const screens = await forceOfferScreens(db, quoteId, offer);
  const noneCanForce = "No checkout in this funnel can show the selected offer";
  if (!screens.length) return noneCanForce + ", so the link opens without forcing it.";

  const anyCanForce = screens.some(screen => screen.can_force);
  const affected = screens.filter(screen => screen.choose_offer || screen.choose_split);
  return affected.map((screen, index) => {
    const lead = !anyCanForce && index === 0 ? noneCanForce + ", so on" : "On";
    const fixes = [];
    if (screen.choose_offer) fixes.push("choose the selected offer as the checkout source");
    if (screen.choose_split) fixes.push("use an active traffic split that includes the selected offer");
    return `${lead} “${screen.name}”, ${fixes.join(" and ")}.`;
  }).join(" ");
}

export async function testLinkHandler(c: AdminContext): Promise<Response> {
  const body = await readJsonBody(c);
  if (!body) return c.json({ error: "Send the test link options as a JSON object." }, 400);
  const { quote, site, mark, force, fresh } = body;
  if (typeof quote !== "string" || !quote.startsWith("lgq_")) return c.json({ error: "Choose a funnel." }, 400);
  if (site !== undefined && typeof site !== "string") return c.json({ error: "Choose a site by its ID." }, 400);
  if (typeof mark !== "boolean") return c.json({ error: "Choose whether to mark this as a test visit." }, 400);
  if (fresh !== undefined && typeof fresh !== "boolean") return c.json({ error: "Choose whether to start fresh." }, 400);
  if (!mark && force === undefined && !fresh) return c.json({ error: "Mark the visit as a test, choose an offer to force, or start fresh." }, 400);
  const offerError = { error: "Choose an active product offer to force." };
  if (force !== undefined && typeof force !== "string") return c.json(offerError, 400);

  const { results: activations } = await c.env.DB.prepare(`
    SELECT q.id, s.domain, sq.slug,
      EXISTS (SELECT 1 FROM leadgen_dyn_product_offers WHERE public_id = ? AND status = 'active') AS active_offer
    ${enabledActivations}
      AND q.public_id = ? AND (? IS NULL OR s.id = ?)
    ORDER BY s.id
  `).bind(force ?? null, 1, quote, site ?? null, site ?? null)
    .all<{ id: number; domain: string; slug: string | null; active_offer: number }>();
  const activation = activations[0];
  if (!activation) return c.json({ error: "This funnel has no enabled activation on a matching site." }, 404);
  if (force !== undefined && !activation.active_offer) return c.json(offerError, 400);

  const secret = await testVisitSecret(c.env);
  if (secret === null) return c.json({ error: "Test links need the signing key." }, 503);
  const nowSec = Math.floor(Date.now() / 1000);
  const token = await mintTestToken(secret, activation.id, { test: mark, forceOffer: force, fresh }, nowSec);
  // The token belongs to the funnel, so the same one opens it on each of its sites.
  const links = activations.slice(0, 1).map(({ domain, slug }) => {
    const url = new URL(slug ? `/lg/${encodeURIComponent(slug)}` : "/lg", `https://${domain}`);
    url.searchParams.set(mark || fresh ? TEST_VISIT_PARAM : OFFER_FORCE_PARAM, token);
    return { site: domain, url: url.href };
  });
  const expires = new Date((nowSec + TEST_LINK_SECONDS) * 1000);
  const explainer = [
    mark
      ? "This link marks the visit as a test. Browser pixels stay off, Facebook gets its test event code, and Loops sends only to test email addresses. Checkout follows the offer’s payment settings."
      : "This link opens the funnel without marking the visit as a test.",
    force === undefined ? "The funnel chooses its usual offer." : `It requests offer ${force} at checkouts that can show it.`,
    fresh
      ? "Each time you open this link, you start fresh. It clears this funnel’s saved progress, answers and timers in this browser."
      : "It keeps this funnel’s saved progress, answers and timers in this browser.",
    `The link expires on ${expires.toUTCString()}.`,
  ].join(" ");
  const reply = { url: links[0]!.url, ...(links.length > 1 && { links }), expires_at: expires.toISOString(), explainer };
  if (force !== undefined) {
    const warning = await forceOfferWarning(c.env.DB, activation.id, force);
    if (warning) return c.json({ ...reply, warning });
  }
  return c.json(reply);
}
