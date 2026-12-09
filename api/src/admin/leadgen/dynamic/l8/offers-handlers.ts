import type { Env } from "../../../../env";
import { vaultGet, VaultError } from "../../../../leadgen/dyn-vault";
import {
  planPriceIdCheck, PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName, type OfferDoc, type OfferReadyRow,
} from "../../../../public/leadgen/dynamic/l8/model";
import {
  createProductOffer, deleteProductOffer, duplicateProductOffer, InvalidProductOffer,
  listProductOffers, loadProductOffer, saveProductOffer,
} from "../../../../public/leadgen/dynamic/l8/store";
import type { AdminContext } from "../../offers-handlers";

function missingOffer(c: AdminContext): Response {
  return c.json({ error: "This product offer doesn't exist." }, 404);
}

export async function listOffersHandler(c: AdminContext): Promise<Response> {
  return c.json({ items: await listProductOffers(c.env.DB) });
}

// Plan cards are Checkout parts (studio/add-part.ts). Match the same component
// paths and source fields as public/leadgen/dynamic/l8/quote-sources.ts:15–22.
const productUses = `
  SELECT COALESCE(json_extract(s.content_json, node.path || '.props.source.offer'), o.public_id),
         p.variant_id, p.quote_id
  FROM leadgen_sections s
  JOIN json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
  JOIN leadgen_funnel_variant_sections p ON p.section_id = s.id
  LEFT JOIN leadgen_auctions a ON a.public_id = json_extract(s.content_json, node.path || '.props.source.auction')
  LEFT JOIN leadgen_dyn_auction_members m ON m.auction_id = a.id
  LEFT JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
  WHERE node.key = 'type' AND node.atom = 'Checkout'
    AND trim(replace(replace(node.path, '$.components[', ''), '].children[', ''), '0123456789]') = ''
  UNION ALL
  SELECT o.public_id, v.id, NULL FROM leadgen_funnel_variants v
  JOIN leadgen_dyn_auction_members m ON m.auction_id = v.auction_id
  JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id`;

// The funnel references behind buildOfferUsageReport (offers-handlers.ts:2455).
// The existing Usage report still supplies every kind, count and warning on demand.
const leadUses = `
  SELECT o.public_id, p.variant_id, p.quote_id FROM leadgen_section_available_offers so
  JOIN leadgen_offers o ON o.id = so.offer_id
  JOIN leadgen_funnel_variant_sections p ON p.section_id = so.section_id
  UNION ALL
  SELECT o.public_id, r.variant_id, NULL FROM leadgen_funnel_rules r
  JOIN leadgen_offers o ON o.id = r.target_offer_id
  UNION ALL
  SELECT o.public_id, NULL, r.quote_id FROM leadgen_quote_routing_rules r
  JOIN leadgen_offers o ON o.id IN (r.target_offer_id, r.force_offer_id)
  UNION ALL
  SELECT o.public_id, v.id, NULL FROM leadgen_auction_offers ao
  JOIN leadgen_offers o ON o.id = ao.offer_id
  JOIN leadgen_funnel_variants v ON v.auction_id = ao.auction_id`;

export async function listOfferFunnels(db: D1Database, kind: "product" | "lead") {
  const { results } = await db.prepare(`
    WITH uses(offer, variant_id, quote_id) AS (${kind === "product" ? productUses : leadUses}),
    versions(offer, quote_id, funnel_id, variant) AS (
      SELECT u.offer, f.quote_id, f.id, v.public_id FROM uses u
      JOIN leadgen_funnel_variants v ON v.id = u.variant_id
      JOIN leadgen_funnels f ON f.id = v.funnel_id
      UNION ALL
      SELECT u.offer, u.quote_id, f.id, v.public_id FROM uses u
      LEFT JOIN leadgen_funnels f ON f.quote_id = u.quote_id
      LEFT JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
      WHERE u.quote_id IS NOT NULL
    )
    SELECT v.offer, q.public_id AS quote, q.quote_name, f.funnel_name, MIN(v.variant) AS variant
    FROM versions v JOIN leadgen_quotes q ON q.id = v.quote_id
    LEFT JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE v.offer IS NOT NULL
    GROUP BY v.offer, q.id, f.id ORDER BY q.quote_name COLLATE NOCASE, f.funnel_name COLLATE NOCASE, f.id
  `).all<{ offer: string; quote: string; quote_name: string; funnel_name: string | null; variant: string | null }>();
  const byOffer = new Map<string, Array<{ name: string; link: string }>>();
  for (const row of results) {
    const links = byOffer.get(row.offer) ?? [];
    let name = row.quote_name;
    if (row.funnel_name && row.funnel_name !== row.quote_name) {
      const prefix = row.quote_name + " — ";
      name = row.funnel_name.startsWith(prefix) ? row.funnel_name : prefix + row.funnel_name;
    }
    const variant = row.variant ? "?variant=" + encodeURIComponent(row.variant) : "";
    links.push({ name, link: "/admin/leadgen/quotes/" + encodeURIComponent(row.quote) + "/edit" + variant });
    byOffer.set(row.offer, links);
  }
  return byOffer;
}

export async function readOfferHandler(c: AdminContext): Promise<Response> {
  const offerId = c.req.param("id")!;
  const doc = await loadProductOffer(c.env.DB, offerId);
  if (!doc) return missingOffer(c);
  const { readAuctionSplits } = await import("./auction-handlers");
  const auctions = await readAuctionSplits(c.env.DB, { offer: offerId });
  const split = auctions.map(({ id, name, members, price_list_gaps }) => ({
    auction: { id, name },
    offers: members.filter(m => m.offer !== offerId).map(({ offer, name, share }) => ({ offer, name, share })),
    gaps: price_list_gaps,
  }));
  return c.json({ ...doc, split });
}

export async function writeOfferHandler(c: AdminContext): Promise<Response> {
  let input: unknown;
  try {
    input = await c.req.json();
  } catch {
    return c.json({ error: "Send the product offer as valid JSON." }, 400);
  }

  try {
    const id = c.req.param("id");
    if (id === undefined) return c.json(await createProductOffer(c.env.DB, input), 201);
    const doc = await saveProductOffer(c.env.DB, id, input);
    return doc ? c.json(doc) : missingOffer(c);
  } catch (error) {
    if (error instanceof InvalidProductOffer) return c.json({ error: error.message, issues: error.issues }, 400);
    throw error;
  }
}

export async function duplicateOfferHandler(c: AdminContext): Promise<Response> {
  try {
    const doc = await duplicateProductOffer(c.env.DB, c.req.param("id")!);
    return doc ? c.json(doc, 201) : missingOffer(c);
  } catch (error) {
    if (error instanceof InvalidProductOffer) return c.json({ error: error.message, issues: error.issues }, 400);
    throw error;
  }
}

export async function deleteOfferHandler(c: AdminContext): Promise<Response> {
  const result = await deleteProductOffer(c.env.DB, c.req.param("id")!);
  if (result === "missing") return missingOffer(c);
  if (result === "in_use") {
    return c.json({ error: "Remove this product offer from its auctions before deleting it.", reason: "in_use" }, 409);
  }
  return c.body(null, 204);
}

interface ReadyFacts {
  id: string;
  provider: OfferDoc["provider"];
  plans_json: string;
  in_split: number;
}

async function readReadyFacts(db: D1Database, id?: string): Promise<ReadyFacts[]> {
  // Read the plan facts for the whole list together, including archived offers.
  const query = db.prepare(`
    SELECT o.public_id AS id, o.provider,
      (SELECT json_group_array(json_object('name', p.name, 'provider_ref', p.provider_ref) ORDER BY p.position, p.id)
       FROM leadgen_dyn_products p WHERE p.product_offer_id = o.id) AS plans_json,
      EXISTS (SELECT 1 FROM leadgen_dyn_auction_members m WHERE m.product_offer_id = o.id) AS in_split
    FROM leadgen_dyn_product_offers o ${id === undefined ? "" : "WHERE o.public_id = ?"}
    ORDER BY o.name COLLATE NOCASE, o.id
  `);
  return (await (id === undefined ? query : query.bind(id)).all<ReadyFacts>()).results;
}

async function liveKeysCheck(env: Env, offer: ReadyFacts): Promise<OfferReadyRow> {
  const check = "Live keys";
  const owner = { kind: "product_offer", id: offer.id } as const;
  for (const { slot, label } of PRODUCT_OFFER_KEY_SLOTS[offer.provider]) {
    const fix = `Open Keys and test and save the ${label}.`;
    // offerKey (l10/server/offer.ts:25–32) reads this owner and slot through vaultGet.
    // Use the same reader for archived offers, which have no checkout projection.
    try {
      if (await vaultGet(env.DB, env, owner, productOfferKeyName(offer.provider, slot))) continue;
      return { check, ok: false, detail: `${label} is missing.`, fix };
    } catch (error) {
      if (!(error instanceof VaultError) || error.status === 400) throw error;
      return { check, ok: false, detail: `${label} could not be opened.`,
        fix: error.status === 503
          ? "Restore the vault encryption key in this environment, then check Keys and test again." : fix };
    }
  }
  return { check, ok: true, detail: "Set" };
}

async function splitPriceListsCheck(db: D1Database, offer: ReadyFacts): Promise<OfferReadyRow> {
  const check = "Price lists match the other offers in the split";
  if (!offer.in_split) return { check, ok: true, detail: "This offer is outside a traffic split." };
  const { readAuctionSplits } = await import("./auction-handlers");
  const splits = await readAuctionSplits(db, { offer: offer.id });
  for (const split of splits) {
    const gap = split.price_list_gaps[0];
    if (!gap) continue;
    const peer = gap.missing[0]!;
    return { check, ok: false, detail: `${peer.name} is missing the “${gap.list_name}” price list in ${split.name}.`,
      fix: `Open Prices on ${peer.name} and add the “${gap.list_name}” price list.` };
  }
  return { check, ok: true, detail: "The price lists match." };
}

// The offer page reads every row. The list stops at the first failure, before any later split read.
async function* offerReadyRows(env: Env, offer: ReadyFacts): AsyncGenerator<OfferReadyRow> {
  yield await liveKeysCheck(env, offer);
  yield planPriceIdCheck(JSON.parse(offer.plans_json));
  yield { check: "Stripe price and coupon IDs found in Stripe", ok: null, detail: "Checked in the Stripe ID check." };
  yield { check: "PayPro products found in PayPro", ok: null, detail: "Checked in the PayPro ID check." };
  yield { check: "App plan IDs known to the app", ok: null, detail: "Checked in the app plan ID check." };
  yield { check: "Visitor's email asked before the checkout", ok: null, detail: "Checked in the funnel's Check before publishing." };
  yield await splitPriceListsCheck(env.DB, offer);
}

export async function readOfferReadyHandler(c: AdminContext): Promise<Response> {
  const [offer] = await readReadyFacts(c.env.DB, c.req.param("id")!);
  if (!offer) return missingOffer(c);
  const rows: OfferReadyRow[] = [];
  for await (const row of offerReadyRows(c.env, offer)) rows.push(row);
  return c.json({ ready: rows.every(row => row.ok !== false), rows });
}

export async function listOfferReadyHandler(c: AdminContext): Promise<Response> {
  const items: Array<{ id: string; check: string }> = [];
  for (const offer of await readReadyFacts(c.env.DB)) {
    let check = "Ready";
    for await (const row of offerReadyRows(c.env, offer)) {
      if (row.ok === false) {
        check = row.detail;
        break;
      }
    }
    items.push({ id: offer.id, check });
  }
  return c.json({ items });
}
