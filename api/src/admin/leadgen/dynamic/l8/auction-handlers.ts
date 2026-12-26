import { conditionsHash, evaluateOfferRules } from "../../../../leadgen/auction-rules";
import { ulid } from "../../../../leadgen/ids";
import type { OfferDoc } from "../../../../public/leadgen/dynamic/l8/model";
import { resolveCheckoutOffer } from "../../../../public/leadgen/dynamic/l8/resolve";
import { pickBySplit } from "../../../../public/leadgen/dynamic/l8/split";
import { deriveOs } from "../../../../public/leadgen/resolver";
import type { LeadgenRuleConditions } from "../../db-types";
import type { AdminContext } from "../../offers-handlers";
import { VISITOR_RULE_FIELDS, type RuleBuilderField } from "../../rule-fields";
import { conditionsSentence, parseStoredConditions, RULES_BUILDER_OPS, ruleValueText } from "../../ui-rules-builder";

export const AUCTION_RULE_FIELDS: readonly RuleBuilderField[] = [
  { internal_field: "country", label: "Country", group: "visitor", hint: "two-letter code, e.g. US" },
  ...VISITOR_RULE_FIELDS.filter(f => ["state", "device", "os"].includes(f.internal_field)),
  { internal_field: "region_known", label: "Region known", group: "visitor",
    choices: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
    stored_choices: [{ stored: "yes", label: "Yes" }, { stored: "no", label: "No" }] },
];
const fieldsByKey = new Map(AUCTION_RULE_FIELDS.map(field => [field.internal_field, field]));
const storageOps = new Set<string>(RULES_BUILDER_OPS.map(op => op.storage));
export const EMPTY_RULE_LIST_MESSAGE = "Add at least one value to each list before saving the rule.";

export type AuctionMember = Pick<OfferDoc, "name" | "provider" | "mode"> & { offer: string; share: number };
type StoredMember = AuctionMember & {
  status: "active" | "archived";
  price_lists: Array<{ key: string; name: string }>;
};
export interface PriceListGap {
  list_key: string;
  list_name: string;
  missing: Array<Pick<AuctionMember, "offer" | "name">>;
}
type Action = "include_only" | "exclude";
interface RuleRow {
  id: string;
  offer: string;
  action: Action;
  conditions_json: string;
  enabled: number;
  priority: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The resolver skips unreadable stored rules. Keep them removable in the editor.
function readConditions(raw: string): LeadgenRuleConditions | null {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.groups) && parsed.groups.every((g: unknown) =>
      isRecord(g) && typeof g.field === "string" && typeof g.op === "string")) return parsed;
  } catch { /* Invalid stored JSON. */ }
  return null;
}

function ruleSentence(conditions: LeadgenRuleConditions | null): string {
  const parsed = conditions && parseStoredConditions(conditions);
  if (!parsed?.ok) return "These conditions cannot be displayed.";
  return conditionsSentence(parsed.rows, key => fieldsByKey.get(key)?.label ?? key,
    (key, value) => ruleValueText(fieldsByKey.get(key), value));
}

function priceListGaps(members: StoredMember[], offerId?: string): PriceListGap[] {
  // pickBySplit (public/leadgen/dynamic/l8/split.ts:12-13) only sends visitors to positive, finite shares.
  const eligible = members.filter(m => Number.isFinite(m.share) && m.share > 0);
  const lists = new Map<string, string>();
  const carriers = eligible.map(({ offer, name, price_lists }) => {
    const keys = new Set<string>();
    for (const list of price_lists) {
      keys.add(list.key);
      if ((offerId === undefined || offer === offerId) && !lists.has(list.key)) lists.set(list.key, list.name);
    }
    return { offer, name, keys };
  });
  const gaps: PriceListGap[] = [];
  for (const [list_key, list_name] of lists) {
    const missing = carriers.filter(m => !m.keys.has(list_key)).map(({ offer, name }) => ({ offer, name }));
    if (missing.length) gaps.push({ list_key, list_name, missing });
  }
  return gaps;
}

export async function readAuctionSplits(db: D1Database, scope: { auction: string } | { offer: string }) {
  const byOffer = "offer" in scope;
  const where = byOffer ? `a.id IN (SELECT m.auction_id FROM leadgen_dyn_auction_members m
    JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id WHERE o.public_id = ?)` : "a.public_id = ?";
  // Shares, price lists and rules come from one snapshot, including when a member is being removed.
  const { results } = await db.prepare(`
    SELECT a.public_id, a.auction_name, a.quote_id, a.status,
      (SELECT json_group_array(json_object('offer', o.public_id, 'name', o.name, 'provider', o.provider,
               'mode', o.mode, 'status', o.status, 'share', m.share, 'price_lists',
               (SELECT json_group_array(json_object('key', l.key, 'name', l.name) ORDER BY l.position, l.id)
                FROM leadgen_dyn_price_lists l WHERE l.product_offer_id = o.id)) ORDER BY m.position, o.id)
       FROM leadgen_dyn_auction_members m JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
       WHERE m.auction_id = a.id) AS members,
      (SELECT json_group_array(json_object('id', r.public_id, 'offer', o.public_id, 'action', r.action,
               'conditions_json', r.conditions_json, 'enabled', r.enabled, 'priority', r.priority) ORDER BY r.id)
       FROM leadgen_dyn_auction_member_rules r JOIN leadgen_dyn_product_offers o ON o.id = r.product_offer_id
       WHERE r.auction_id = a.id) AS rules
    FROM leadgen_auctions a WHERE ${where} ORDER BY a.id
  `).bind(byOffer ? scope.offer : scope.auction).all<{
    public_id: string; auction_name: string; quote_id: number | null; status: string; members: string; rules: string;
  }>();
  return results.map(row => {
    const stored = JSON.parse(row.members) as StoredMember[];
    const members = stored.map(({ price_lists, ...member }) => member);
    const rules = (JSON.parse(row.rules) as RuleRow[]).map(({ conditions_json, ...rule }) => {
      const conditions = readConditions(conditions_json);
      return { ...rule, conditions, sentence: ruleSentence(conditions) };
    });
    return {
      id: row.public_id, name: row.auction_name, quoteId: row.quote_id, status: row.status, members, rules,
      price_list_gaps: priceListGaps(stored, byOffer ? scope.offer : undefined),
    };
  });
}

export async function readAuction(db: D1Database, publicId: string) {
  const [auction] = await readAuctionSplits(db, { auction: publicId });
  return auction ?? null;
}

export type SplitCheckout = { section: string; section_name: string; quote: string | null; quote_name: string | null };

export async function checkoutsUsingSplit(db: D1Database, auctionPublicId: string): Promise<SplitCheckout[]> {
  // Match the Checkout and its source on the same component path as l8/quote-sources.ts:15–22.
  const { results } = await db.prepare(`
    SELECT DISTINCT s.public_id AS section, s.section_name, q.public_id AS quote, q.quote_name
    FROM leadgen_sections s
    LEFT JOIN leadgen_funnel_variant_sections p ON p.section_id = s.id
    LEFT JOIN leadgen_funnel_variants v ON v.id = p.variant_id
    LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id
    LEFT JOIN leadgen_quotes q ON q.id = COALESCE(p.quote_id, f.quote_id)
    WHERE EXISTS (
      SELECT 1 FROM json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
      WHERE node.key = 'type' AND node.atom = 'Checkout'
        AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]') = ''
        AND json_extract(s.content_json, node.path || '.props.source.auction') = ?
    )
    ORDER BY s.section_name COLLATE NOCASE, s.public_id, q.quote_name COLLATE NOCASE, q.public_id
  `).bind(auctionPublicId).all<SplitCheckout>();
  return results;
}

function auctionKey(c: AdminContext) {
  return c.env.DB.prepare("SELECT id FROM leadgen_auctions WHERE public_id = ?")
    .bind(c.req.param("id")).first<{ id: number }>();
}

function missingAuction(c: AdminContext) {
  return c.json({ error: "This auction doesn't exist." }, 404);
}

export async function getMembers(c: AdminContext): Promise<Response> {
  const auction = await readAuction(c.env.DB, c.req.param("id")!);
  if (!auction) return missingAuction(c);
  return c.json({
    auction: { id: auction.id, name: auction.name },
    members: auction.members.map(({ status, ...member }) => member),
    rules: auction.rules.map(({ enabled, priority, ...rule }) => rule),
    price_list_gaps: auction.price_list_gaps,
  });
}

async function bodyOf(c: AdminContext) {
  const value = await c.req.json<unknown>().catch(() => null);
  return isRecord(value) ? value : null;
}

export async function putMembers(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const auction = await auctionKey(c);
  if (!auction) return missingAuction(c);
  const body = await bodyOf(c);
  if (!Array.isArray(body?.members)) return c.json({ error: "Send a list of product offers and their shares." }, 400);
  if (body.members.length && body.members.every(member => isRecord(member) && member.share === 0)) {
    return c.json({ error: "Enter a share above 0 for at least one product offer, so visitors can be sent to it." }, 400);
  }
  const seen = new Set<string>();
  for (const member of body.members) {
    if (!isRecord(member) || typeof member.offer !== "string" || !member.offer.trim() || seen.has(member.offer)) {
      return c.json({ error: "Choose a different product offer for each row." }, 400);
    }
    if (typeof member.share !== "number" || !Number.isFinite(member.share) || member.share < 0 || member.share > 100) {
      return c.json({ error: "Enter a share from 0 to 100 for each product offer." }, 400);
    }
    seen.add(member.offer);
  }
  const wanted = JSON.stringify(body.members);
  try {
    await db.batch([
      // A missing offer (or a newly added archived offer) hits the required product_offer_id
      // and rolls back the replacement, even if the offer changed since the editor loaded.
      db.prepare(`
        INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, share, position)
        SELECT a.id, (SELECT o.id FROM leadgen_dyn_product_offers o WHERE o.public_id = item.value ->> 'offer'
                        AND (o.status = 'active' OR EXISTS (SELECT 1 FROM leadgen_dyn_auction_members m
                             WHERE m.auction_id = a.id AND m.product_offer_id = o.id))),
               item.value ->> 'share', item.key
        FROM leadgen_auctions a, json_each(?) item WHERE a.id = ?
        ON CONFLICT (auction_id, product_offer_id) DO UPDATE SET share = excluded.share, position = excluded.position
      `).bind(wanted, auction.id),
      db.prepare(`DELETE FROM leadgen_dyn_auction_members WHERE auction_id = ? AND product_offer_id NOT IN (
        SELECT o.id FROM json_each(?) item JOIN leadgen_dyn_product_offers o ON o.public_id = item.value ->> 'offer'
      )`).bind(auction.id, wanted),
      db.prepare(`DELETE FROM leadgen_dyn_auction_member_rules WHERE auction_id = ? AND product_offer_id NOT IN (
        SELECT product_offer_id FROM leadgen_dyn_auction_members WHERE auction_id = ?
      )`).bind(auction.id, auction.id),
    ]);
  } catch (error) {
    const message = error instanceof Error ? `${error.message} ${error.cause ?? ""}` : String(error);
    if (!message.includes("NOT NULL constraint failed: leadgen_dyn_auction_members.product_offer_id")) throw error;
    return c.json({ error: "Choose an active product offer for each new member." }, 400);
  }
  return getMembers(c);
}

function validConditions(value: unknown): value is LeadgenRuleConditions {
  if (!isRecord(value) || !Array.isArray(value.groups)) return false;
  const supported = value.groups.every((g: unknown) =>
    isRecord(g) && typeof g.field === "string" && fieldsByKey.has(g.field)
    && typeof g.op === "string" && storageOps.has(g.op));
  // Check the representation D1 will receive, including JSON numbers that overflowed on input.
  return supported && parseStoredConditions(JSON.stringify(value)).ok;
}

export async function addRule(c: AdminContext): Promise<Response> {
  const auction = await auctionKey(c);
  if (!auction) return missingAuction(c);
  const body = await bodyOf(c);
  if (typeof body?.offer !== "string") return c.json({ error: "Choose a product offer in this auction." }, 400);
  const { offer, action, conditions } = body;
  if (action !== "include_only" && action !== "exclude") return c.json({ error: "Choose a rule action from the list." }, 400);
  if (!validConditions(conditions)) return c.json({ error: "Use a listed visitor field and a valid condition from the rules builder." }, 400);
  if (conditions.groups.some(g => (g.op === "in" || g.op === "not_in") && !g.values?.length)) {
    return c.json({ error: EMPTY_RULE_LIST_MESSAGE }, 400);
  }
  const id = "lgmr_" + ulid();
  const result = await c.env.DB.prepare(`
    INSERT INTO leadgen_dyn_auction_member_rules (public_id, auction_id, product_offer_id, action, conditions_json, conditions_hash)
    SELECT ?, m.auction_id, m.product_offer_id, ?, ?, ?
    FROM leadgen_dyn_auction_members m JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
    JOIN leadgen_auctions a ON a.id = m.auction_id WHERE a.id = ? AND o.public_id = ?
  `).bind(id, action, JSON.stringify(conditions), conditionsHash(conditions), auction.id, offer).run();
  if (!result.meta.changes) return c.json({ error: "Choose a product offer in this auction." }, 400);
  return c.json({ id, offer, action, conditions, sentence: ruleSentence(conditions) }, 201);
}

export async function removeRule(c: AdminContext): Promise<Response> {
  const auction = await auctionKey(c);
  if (!auction) return missingAuction(c);
  const result = await c.env.DB.prepare("DELETE FROM leadgen_dyn_auction_member_rules WHERE auction_id = ? AND public_id = ?")
    .bind(auction.id, c.req.param("rule_id")).run();
  return result.meta.changes ? c.body(null, 204) : c.json({ error: "This rule doesn't exist in this auction." }, 404);
}

export async function tryVisitor(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const auction = await readAuction(db, c.req.param("id")!);
  if (!auction) return missingAuction(c);
  const body = await bodyOf(c);
  const { country: countryInput = "", state: stateInput = "", visitor: visitorInput = "" } = body ?? {};
  if (!body || typeof countryInput !== "string" || typeof stateInput !== "string" || typeof visitorInput !== "string") {
    return c.json({ error: "Enter the country, state or region, and visitor key as text." }, 400);
  }
  const country = countryInput.trim().toUpperCase();
  const state = stateInput.trim().toUpperCase();
  const visitor = visitorInput.trim() || crypto.randomUUID();
  const userAgent = c.req.header("User-Agent") ?? "";
  const quote = await db.prepare(`SELECT COALESCE((SELECT public_id FROM leadgen_quotes WHERE id = ?),
    (SELECT public_id FROM leadgen_quotes ORDER BY id LIMIT 1)) AS id`).bind(auction.quoteId).first<{ id: string | null }>();
  if (!quote?.id) return c.json({ error: "Create a quote before trying a visitor." }, 409);

  const result = await resolveCheckoutOffer(c.env, db, {
    quote: quote.id, source: { auction: auction.id }, visitor, cf: { country, regionCode: state }, userAgent,
  }, new Date());
  if (result.status === 400) return c.json({ error: "Use 8 to 64 letters, digits, hyphens or underscores for the visitor key." }, 400);
  if (result.status === 503) return c.json({ error: "Checkout signing is unavailable." }, 503);

  // The checkout resolver returns the winner. Explain exclusions with the same visitor facts.
  let device: string | undefined;
  if (userAgent) {
    if (/mobi|android|iphone|ipod/i.test(userAgent)) device = "mobile";
    else if (/ipad|tablet/i.test(userAgent)) device = "tablet";
    else device = "desktop";
  }
  const members = auction.status === "active" ? auction.members.filter(m => m.status === "active") : [];
  const shares = new Map(members.map(member => [member.offer, member.share]));
  const { participating, excluded } = evaluateOfferRules(auction.rules.flatMap(rule => rule.conditions ? [{
    target_offer_id: rule.offer, rule_id: rule.id, action: rule.action,
    conditions: rule.conditions, enabled: rule.enabled, priority: rule.priority,
  }] : []), {
    context: { country, state, region_known: country && state ? "yes" : "no", device, os: deriveOs(userAgent) },
    candidate_offer_ids: [...shares.keys()],
  });
  const winner = result.status === 200 ? result.body.offer : null;
  // Checkout reads the auction separately. A concurrent edit must not pair its new winner
  // with exclusions or a share decision from the older snapshot.
  // With every stored share at 0, checkout takes the first offer the rules leave in (l8/resolve.ts).
  const expected = auction.members.some(m => m.share > 0)
    ? pickBySplit(participating.map(id => ({ id })), shares, visitor) : participating.length ? { id: participating[0]! } : null;
  if (expected?.id !== winner?.id || (result.status === 200 && (result.body.arm === "only_one") !== (participating.length === 1))) {
    return c.json({ error: "The auction changed during this check. Try the visitor again." }, 409);
  }
  return c.json({
    offer: winner && { id: winner.id, name: winner.name, provider: winner.provider },
    arm: result.status === 200 ? result.body.arm : null,
    excluded: excluded.map(row => ({ offer: row.offer_id, reason: row.reason })),
  });
}
