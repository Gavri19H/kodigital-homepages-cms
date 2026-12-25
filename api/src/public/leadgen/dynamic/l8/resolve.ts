import type { LeadgenRuleConditionGroup } from "../../../../admin/leadgen/db-types";
import { readEnvSecret, type Env } from "../../../../env";
import { evaluateOfferRules, type OfferRuleInput } from "../../../../leadgen/auction-rules";
import { deriveOs } from "../../resolver";
import type { LinkCodes } from "../shared/attribution";
import { planTypeOf } from "../shared/product-offer";
import type { TestTokenClaims } from "../shared/test-visit";
import { verifyTestToken } from "../shared/test-visit-server";
import { LINK_PROMO_LIST_KEY, linkPromoCents, linkPromoListId, lookupLinkPromo, type LinkPromo } from "../l10/server/promo";
import { currencyDecimals, type OfferCode, type OfferDoc } from "./model";
import { quoteExtraListKeys, quoteHasCheckout, type CheckoutSource } from "./quote-sources";
import { pickBySplit } from "./split";
import { loadProductOffer } from "./store";
import { testVisitSecret } from "./test-link";
import { mintOfferTicket, OFFER_TICKET_TTL_SECONDS } from "./ticket";

export const TEST_VISIT_RETENTION_SECONDS = 7 * 24 * 60 * 60;

type Arm = "fixed" | "split" | "only_one" | "forced";
type Choice = { id: string; arm: Arm };
type CheckoutInput = {
  quote: string;
  source: CheckoutSource;
  visitor: string;
  test?: string;
  force?: string;
  codes?: LinkCodes;
  /** A price country an answer set (F8): steers the display currency only. */
  country?: string;
  /** A display currency an answer set (F8): wins over the price country; the charge keeps the offer's currency. */
  currency?: string;
  visit?: { id: string; variant_id: string; answers: Record<string, unknown> };
  cf: { country?: string; regionCode?: string };
  userAgent?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validSource(source: unknown): source is CheckoutSource {
  if (!isRecord(source)) return false;
  const keys = Object.keys(source);
  const key = keys[0];
  return keys.length === 1 && (key === "auction" || key === "offer")
    && typeof source[key] === "string" && source[key].trim() !== "";
}

function visitorContext(cf: CheckoutInput["cf"], ua = "") {
  const country = cf?.country?.trim().toUpperCase() ?? "";
  const state = cf?.regionCode?.trim().toUpperCase() ?? "";
  let device: string | undefined;
  if (ua) {
    if (/mobi|android|iphone|ipod/i.test(ua)) device = "mobile";
    else if (/ipad|tablet/i.test(ua)) device = "tablet";
    else device = "desktop";
  }
  return { country, state, region_known: country && state ? "yes" : "no", device, os: deriveOs(ua) };
}

async function verifiedLinks(env: Env, input: CheckoutInput, quoteId: number, nowSec: number) {
  const tokens = [input.test, input.force].filter((token): token is string => typeof token === "string" && token !== "");
  if (!tokens.length) return [];
  const secret = await testVisitSecret(env);
  if (secret === null) return [];
  const claims = await Promise.all(tokens.map(token => verifyTestToken(secret, token, nowSec)));
  return claims.filter((claim): claim is TestTokenClaims => claim !== null && claim.q === quoteId);
}

async function saveReachedOffer(db: D1Database, quoteId: number, visit: unknown, nowSec: number) {
  if (!isRecord(visit) || typeof visit.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(visit.id)
      || typeof visit.variant_id !== "string" || !isRecord(visit.answers)) {
    return { status: 400, error: "bad_test_visit" } as const;
  }
  const variant = await db.prepare(`
    SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE v.public_id = ? AND f.quote_id = ?
  `).bind(visit.variant_id, quoteId).first<{ id: number }>();
  if (!variant) return { status: 400, error: "bad_test_visit" } as const;

  await db.batch([
    db.prepare("DELETE FROM leadgen_test_visits WHERE created_at < ?").bind(nowSec - TEST_VISIT_RETENTION_SECONDS),
    db.prepare(`
      INSERT INTO leadgen_test_visits (id, quote_id, variant_id, answers_json, reached_offer_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
    `).bind(visit.id, quoteId, variant.id, JSON.stringify(visit.answers), nowSec, nowSec),
  ]);
  return { status: 204 } as const;
}

function readableCondition(group: unknown): group is LeadgenRuleConditionGroup {
  return isRecord(group) && typeof group.field === "string" && typeof group.op === "string";
}

function parseRules(raw: string): OfferRuleInput[] {
  type RuleRow = Pick<OfferRuleInput, "target_offer_id" | "rule_id" | "action" | "priority"> & { conditions_json: string };
  const rows = JSON.parse(raw) as RuleRow[];
  const rules: OfferRuleInput[] = [];
  for (const { conditions_json, ...rule } of rows) {
    let conditions: unknown;
    try {
      conditions = JSON.parse(conditions_json);
    } catch {
      continue;
    }
    if (!isRecord(conditions) || !Array.isArray(conditions.groups) || !conditions.groups.every(readableCondition)) continue;
    rules.push({ ...rule, conditions: { groups: conditions.groups } });
  }
  return rules;
}

async function chooseAuctionOffer(
  db: D1Database, auction: string, visitor: string, context: ReturnType<typeof visitorContext>, links: TestTokenClaims[],
  quoteId: number | null,
): Promise<Choice | null> {
  // A copied quote keeps the auction reference in its own Checkout.
  if (quoteId !== null && !await quoteHasCheckout(db, quoteId, { auction })) return null;

  // An auction edit can replace both its members and their rules in the same transaction.
  const row = await db.prepare(`
    SELECT
      (SELECT json_group_array(json_object('id', o.public_id, 'share', m.share) ORDER BY m.position, o.id)
       FROM leadgen_dyn_auction_members m
       JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
       WHERE m.auction_id = a.id AND o.status = 'active') AS members,
      (SELECT json_group_array(json_object(
         'target_offer_id', o.public_id, 'rule_id', r.public_id, 'action', r.action,
         'priority', r.priority, 'conditions_json', r.conditions_json
       ) ORDER BY r.id)
       FROM leadgen_dyn_auction_member_rules r
       JOIN leadgen_dyn_product_offers o ON o.id = r.product_offer_id
       WHERE r.auction_id = a.id AND r.enabled = 1) AS rules,
      EXISTS (SELECT 1 FROM leadgen_dyn_auction_members m WHERE m.auction_id = a.id AND m.share > 0) AS has_share
    FROM leadgen_auctions a
    WHERE a.public_id = ? AND a.status = 'active'
  `).bind(auction).first<{ members: string; rules: string; has_share: number }>();
  if (!row) return null;
  const members = JSON.parse(row.members) as { id: string; share: number }[];
  if (!members.length) return null;
  const shares = new Map(members.map(row => [row.id, row.share]));
  for (const { force_offer } of links) {
    if (force_offer && shares.has(force_offer)) return { id: force_offer, arm: "forced" };
  }
  const rules = parseRules(row.rules);
  const { participating } = evaluateOfferRules(rules, { context, candidate_offer_ids: [...shares.keys()] });
  if (!participating.length) return null;
  // Every stored share is 0 (the editor refuses that now): the first offer the rules leave in comes.
  if (!row.has_share) return { id: participating[0]!, arm: participating.length === 1 ? "only_one" : "split" };
  if (participating.length === 1) {
    const id = participating[0]!;
    return (shares.get(id) ?? 0) > 0 ? { id, arm: "only_one" } : null;
  }
  const picked = pickBySplit(participating.map(id => ({ id })), shares, visitor);
  return picked && { id: picked.id, arm: "split" };
}

// A Date can only reach whole milliseconds. Round a more precise bound up to
// the first representable instant at or after it, for both inclusive start and exclusive end.
function boundMillis(iso: string): number {
  const fraction = iso.match(/\.(\d+)/)?.[1] ?? "";
  return Date.parse(iso) + (/[1-9]/.test(fraction.slice(3)) ? 1 : 0);
}

/** A sale past its end is not offered any more. */
export function saleIsOver(endsAt: string | null | undefined, nowMs: number): boolean {
  return endsAt != null && !(nowMs < boundMillis(endsAt));
}

function foldCode(code: string): string {
  // The catalog's SQLite NOCASE constraint only folds ASCII letters.
  return code.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

function matchedCode(codes: OfferDoc["codes"], input?: LinkCodes): OfferCode | undefined {
  if (!codes.from_link || !input) return;
  for (const kind of ["discount", "referral"] as const) {
    const raw = input[kind];
    if (typeof raw !== "string") continue;
    const wanted = foldCode(raw);
    const match = codes.items.find(code => code.kind === kind && foldCode(code.code) === wanted);
    if (match) return match;
  }
}

function publicOffer(
  doc: OfferDoc, id: string, country: string, codes: LinkCodes | undefined, nowMs: number, granted: ReadonlySet<string>, promo?: LinkPromo,
) {
  const code = matchedCode(doc.codes, codes);
  const visibleLists = doc.price_lists.filter(list => {
    // An extra list is only on offer where this quote's screens or pop-ups apply it.
    if (list.kind === "extra") return granted.has(list.key!);
    if (list.kind === "code") return code?.list !== undefined && code.list === list.key;
    return (list.starts_at === undefined || nowMs >= boundMillis(list.starts_at))
      && !saleIsOver(list.ends_at, nowMs);
  });
  const applied: { sale?: string; code?: OfferCode; coupon_id?: string } = {};
  const sale = visibleLists.find(list => list.kind === "sale");
  if (sale) applied.sale = sale.key!;
  if (code) applied.code = { code: code.code, kind: code.kind, ...(code.list !== undefined && { list: code.list }) };
  const lists = visibleLists.map(list => ({
    id: list.id!, key: list.key!, name: list.name, kind: list.kind,
    ...(list.label !== undefined && { label: list.label }),
    ...(list.ends_at !== undefined && { ends_at: list.ends_at }),
    items: list.items.map(({ product, price_cents }) => ({ product, price_cents })),
  }));
  if (promo && !code) {
    applied.code = { code: promo.code, kind: "discount", list: LINK_PROMO_LIST_KEY };
    applied.coupon_id = promo.coupon;
    lists.push({
      id: linkPromoListId(promo), key: LINK_PROMO_LIST_KEY, name: promo.name, kind: "code",
      items: doc.products.filter(p => !p.addon && p.kind === "subscription")
        .map(p => ({ product: p.key!, price_cents: linkPromoCents(p.regular_cents, promo.percent) })),
    });
  }
  const { wallets, currency } = doc.settings;
  const rate = currency.show === "visitor" ? currency.rates.find(row => row.country === country) : undefined;
  const display = rate?.currency ?? currency.code;
  // R7-302: a converted price shows the decimals chosen for that currency. In the offer's own currency the price shown is
  // the amount charged, so it always has the currency's own decimals. Nothing here reaches the payment provider.
  const converted = rate !== undefined && rate.currency !== currency.code;
  return {
    offer: {
      id, name: doc.name, provider: doc.provider, mode: doc.mode,
      wallets: { apple_pay: wallets.apple_pay, google_pay: wallets.google_pay },
    },
    currency: {
      code: currency.code, display,
      rate: rate?.currency === currency.code ? 1 : rate?.rate ?? 1,
      decimals: (converted ? rate.decimals : undefined) ?? currencyDecimals(display),
    },
    products: doc.products.map(p => ({
      id: p.id!, key: p.key!, name: p.name, kind: p.kind, plan_type: planTypeOf(p), addon: p.addon,
      regular_cents: p.regular_cents,
      ...(p.first_cents !== undefined && { first_cents: p.first_cents }),
      interval: { unit: p.interval.unit, count: p.interval.count },
      ...(p.trial_days !== undefined && { trial_days: p.trial_days }),
      ...(p.renews_into !== undefined && { renews_into: p.renews_into }),
    })),
    price_lists: lists,
    applied,
  };
}

// "Accept any promotion code from the link": only when the offer takes codes
// from the link ("Codes from the link") and no code below matched.
async function linkPromo(env: Env, doc: OfferDoc, id: string, codes: LinkCodes | undefined, nowSec: number) {
  const raw = codes?.discount;
  if (!doc.codes.from_link || doc.settings.promo_from_link !== true || doc.provider !== "stripe" || typeof raw !== "string" ||
      matchedCode(doc.codes, codes)) return;
  return lookupLinkPromo(env, { id, mode: doc.mode }, raw, nowSec);
}

// Studio only needs a read-only projection. Never issue a payment ticket, look
// up a promotion remotely, or record a visit for an editor drawing.
export async function studioOffer(db: D1Database, source: CheckoutSource, quoteId: number, now: number) {
  if (!validSource(source)) return;
  const context = visitorContext({});
  const choice: Choice | null = "auction" in source
    ? await chooseAuctionOffer(db, source.auction, "studio_preview", context, [], null)
    : { id: source.offer, arm: "fixed" };
  if (!choice) return;
  const doc = await loadProductOffer(db, choice.id);
  if (doc?.status !== "active") return;
  const granted = quoteId && doc.price_lists.some(list => list.kind === "extra")
    ? await quoteExtraListKeys(db, quoteId) : new Set<string>();
  return { ...publicOffer(doc, choice.id, context.country, undefined, now, granted), arm: choice.arm, ticket: "" };
}

// The admin auction preview can run before an operator places a Checkout.
// The public route supplies the audience independently of the request body.
export async function resolveCheckoutOffer(
  env: Env, db: D1Database, input: CheckoutInput, now: Date, audience: "public" | "admin-preview" = "admin-preview",
) {
  if (readEnvSecret(env, "LEADGEN_CONFIG_SIGNING_KEY") === undefined) {
    return { status: 503, error: "signing_key_missing" } as const;
  }
  if (!input || typeof input.quote !== "string" || typeof input.visitor !== "string"
      || !/^[A-Za-z0-9_-]{8,64}$/.test(input.visitor) || !validSource(input.source)) {
    return { status: 400, error: "bad_request" } as const;
  }
  const quote = await db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
    .bind(input.quote).first<{ id: number }>();
  if (!quote) return { status: 400, error: "bad_request" } as const;

  const nowMs = now.getTime();
  const nowSec = Math.floor(nowMs / 1000);
  const links = await verifiedLinks(env, input, quote.id, nowSec);
  const testVisit = links.some(link => link.test);
  const reportVisit = audience === "public" && input.visit !== undefined;
  if (reportVisit && !testVisit) return { status: 403, error: "test_link_required" } as const;
  const source = input.source;
  const context = visitorContext(input.cf, input.userAgent);
  const choice: Choice | null = "auction" in source
    ? await chooseAuctionOffer(db, source.auction, input.visitor, context, links, audience === "public" ? quote.id : null)
    : { id: source.offer, arm: links.some(link => link.force_offer === source.offer) ? "forced" : "fixed" };
  if (!choice) return { status: 404, error: "no_offer" } as const;
  // Signed test and force links can preview fixed offers before placement.
  if (audience === "public" && choice.arm === "fixed" && !testVisit && !await quoteHasCheckout(db, quote.id, source)) {
    return { status: 404, error: "no_offer" } as const;
  }
  const doc = await loadProductOffer(db, choice.id);
  if (doc?.status !== "active") return { status: 404, error: "no_offer" } as const;
  // The checkout preloads hidden screens. Only its visible offer supplies the visit snapshot.
  if (reportVisit) return saveReachedOffer(db, quote.id, input.visit, nowSec);
  const promo = await linkPromo(env, doc, choice.id, input.codes, nowSec);
  const granted = doc.price_lists.some(list => list.kind === "extra") ? await quoteExtraListKeys(db, quote.id) : new Set<string>();
  // The auction choice and visit context keep the request country; a valid set price country only changes the display currency.
  const code = (value: unknown, pattern: RegExp) => {
    const text = typeof value === "string" ? value.trim().toUpperCase() : "";
    return pattern.test(text) ? text : undefined;
  };
  // A set currency shows through the rate row that converts to it ("" = no row: the offer's own currency).
  const setCurrency = code(input.currency, /^[A-Z]{3}$/);
  const { currency } = doc.settings;
  const currencyCountry = setCurrency === undefined ? undefined
    : setCurrency === currency.code ? "" : currency.rates.find(row => row.currency === setCurrency)?.country;
  const priceCountry = currencyCountry ?? code(input.country, /^[A-Z]{2}$/) ?? context.country;
  const projection = publicOffer(doc, choice.id, priceCountry, input.codes, nowMs, granted, promo);
  const ticket = await mintOfferTicket(env, {
    o: choice.id, q: input.quote, v: input.visitor, pl: projection.price_lists.map(list => list.id),
    t: testVisit, f: choice.arm === "forced", exp: nowSec + OFFER_TICKET_TTL_SECONDS,
  }, nowSec);
  return { status: 200, body: {
    ...projection, arm: choice.arm, ticket,
    ...(audience === "public" && testVisit && { test_visit: true }),
  } } as const;
}

// For the test-link warning, check every placed Checkout in one snapshot.
// As in chooseAuctionOffer, the split may belong to another quote and a zero-share member can be forced.
export async function forceOfferScreens(db: D1Database, quoteId: number, offer: string) {
  const { results } = await db.prepare(`
    WITH member_splits AS (
      SELECT a.public_id
      FROM leadgen_dyn_auction_members m
      JOIN leadgen_auctions a ON a.id = m.auction_id
      JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
      WHERE o.public_id = ?2 AND o.status = 'active' AND a.status = 'active'
    ), checkouts AS (
      SELECT s.id, s.section_name, p.variant_id, p.position,
        s.content_json -> (node.path || '.props.source') AS source
      FROM leadgen_funnel_variant_sections p
      JOIN leadgen_sections s ON s.id = p.section_id
      JOIN json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
      WHERE (p.quote_id = ?1 OR p.variant_id IN (
        SELECT v.id FROM leadgen_funnel_variants v
        JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?1
      )) AND node.key = 'type' AND node.atom = 'Checkout'
        -- Same component paths as quoteHasCheckout, including nested layout children.
        AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]') = ''
    ), outcomes AS (
      SELECT id, section_name, variant_id, position, CASE
        WHEN (SELECT COUNT(*) FROM json_each(source)) <> 1 THEN 'choose_offer'
        WHEN json_extract(source, '$.offer') = ?2 THEN 'forced'
        WHEN json_extract(source, '$.auction') IN (SELECT public_id FROM member_splits) THEN 'forced'
        WHEN json_type(source, '$.auction') = 'text' THEN 'choose_split'
        ELSE 'choose_offer'
      END AS outcome FROM checkouts
    )
    SELECT section_name AS name, MAX(outcome = 'forced') AS can_force,
      MAX(outcome = 'choose_offer') AS choose_offer, MAX(outcome = 'choose_split') AS choose_split
    FROM outcomes GROUP BY id
    ORDER BY MIN(variant_id IS NOT NULL), MIN(variant_id), MIN(position), id
  `).bind(quoteId, offer).all<{ name: string; can_force: number; choose_offer: number; choose_split: number }>();
  return results;
}
