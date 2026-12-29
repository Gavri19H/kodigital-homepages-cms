import { chargeUnits, majorAmount } from "../../../../public/leadgen/dynamic/l10/client/money";
import { creation } from "../../create-once";
import type { Env } from "../../../../env";
import { productOfferKeyCipher, productOfferKeyGet, VaultError } from "../../../../leadgen/dyn-vault";
import { sha256Hex } from "../../../../leadgen/meta-hash";
import {
  planPriceIdCheck, PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName, type OfferDoc, type OfferReadyRow,
} from "../../../../public/leadgen/dynamic/l8/model";
import {
  createProductOffer, deleteProductOffer, duplicateProductOffer, InvalidProductOffer,
  listProductOffers, loadProductOffer, saveProductOffer,
} from "../../../../public/leadgen/dynamic/l8/store";
import { PaymentInputError } from "../../../../public/leadgen/dynamic/l10/server/identity";
import { resolvePlanFromAppAccount } from "../../../../public/leadgen/dynamic/l10/server/plans";
import { createStripeApi, stripeApiBase, StripeApiError, type StripeApi } from "../../../../public/leadgen/dynamic/l10/server/stripe-api";
import type { AdminContext } from "../../offers-handlers";
import { guardNumbered, numberedTag } from "../../record-etag";

function missingOffer(c: AdminContext): Response {
  return c.json({ error: "This product offer doesn't exist." }, 404);
}

export async function listOffersHandler(c: AdminContext): Promise<Response> {
  const items = await listProductOffers(c.env.DB);
  // Brief step 33: ?quote=<public id> keeps the product offers that funnel's Checkouts and splits use (Test links ›
  // Force a product offer lists "the funnel's offers").
  const quote = c.req.query("quote");
  if (!quote) return c.json({ items });
  const used = await listOfferFunnels(c.env.DB, "product");
  const page = "/admin/leadgen/quotes/" + encodeURIComponent(quote) + "/edit";
  return c.json({ items: items.filter(item => (used.get(item.id) ?? []).some(link => link.link === page || link.link.startsWith(page + "?"))) });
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

type StripeIdKind = "stripe_price" | "stripe_coupon";
type OfferId = { path: string; kind: StripeIdKind | "paypro_product" | "app_plan"; id: string };
type IdResult = { charge?: { amount: number; currency: string }; mismatch?: boolean; status: "found" | "not_found" | "not_checked"; name?: string; reason?: string };
export type OfferIdCheck = {
  offer: string;
  verdict: "ok" | "problems" | "unchecked";
  rows: Array<OfferId & IdResult>;
};

function idVerdict(rows: OfferIdCheck["rows"]): OfferIdCheck["verdict"] {
  if (rows.some(row => row.mismatch || row.status === "not_found")) return "problems";
  return rows.some(row => row.status === "not_checked") ? "unchecked" : "ok";
}

function storedOfferIds(doc: OfferDoc): OfferId[] {
  const ids: OfferId[] = [];
  function add(path: string, kind: OfferId["kind"], id?: string) {
    if (typeof id === "string" && id.trim()) ids.push({ path, kind, id });
  }
  doc.products.forEach((product, i) => {
    add(`products[${i}].provider_ref`, doc.provider === "stripe" ? "stripe_price" : "paypro_product", product.provider_ref);
    add(`products[${i}].intro_provider_ref`, "stripe_price", product.intro_provider_ref);
    add(`products[${i}].app_plan_id`, "app_plan", product.app_plan_id);
  });
  doc.price_lists.forEach((list, i) => list.items.forEach((item, j) => {
    add(`price_lists[${i}].items[${j}].provider_ref`, doc.provider === "stripe" ? "stripe_coupon" : "paypro_product", item.provider_ref);
  }));
  return ids;
}

// The payment lookup uses this offer's vault slot, mode-specific base and timeout (l10/server/promo.ts:60–62).
async function offerStripeApi(env: Env, doc: OfferDoc, fetchImpl: typeof fetch): Promise<StripeApi | string> {
  try {
    // RULING C-32: the key the checkout reads in this mode (the mode's own key, else the shared key).
    const key = doc.id && await productOfferKeyGet(env.DB, env, doc.id, "stripe_secret_key", doc.mode);
    if (!key) return "The Stripe secret key (stripe_secret_key) is missing.";
    return createStripeApi(key, { base: stripeApiBase(env, doc.mode), timeoutMs: 5000, fetchImpl });
  } catch (error) {
    if (error instanceof VaultError && error.status === 503) return "The vault encryption key needed to read the Stripe secret key is missing.";
    return "The Stripe secret key could not be read.";
  }
}

type StripeItem = {
  unit_amount?: number;
  currency?: string;
  id?: string;
  name?: string;
  nickname?: string;
  product?: string | { name?: string };
  active?: boolean;
  valid?: boolean;
  deleted?: boolean;
};

function stripeItemName(kind: StripeIdKind, item: StripeItem): string | undefined {
  const product = typeof item.product === "object" ? item.product?.name : undefined;
  const names = kind === "stripe_coupon" ? [item.name] : [item.nickname, product];
  return names.find(name => typeof name === "string" && name.trim());
}

async function checkStripeId(api: StripeApi, kind: StripeIdKind, id: string): Promise<IdResult> {
  const price = kind === "stripe_price";
  try {
    const item = await api.call<StripeItem>({
      method: "GET", path: `/v1/${price ? "prices" : "coupons"}/${encodeURIComponent(id)}`,
      params: price ? { expand: ["product"] } : undefined,
    });
    if (item?.id !== id) return { status: "not_checked", reason: "Stripe returned an unexpected record." };
    if (item.deleted === true) return { status: "not_found" };
    return { status: "found", name: stripeItemName(kind, item) ?? id,
      ...(price && Number.isSafeInteger(item.unit_amount) && item.currency &&
        { charge: { amount: item.unit_amount!, currency: item.currency.toUpperCase() } }) };
  } catch (error) {
    if (error instanceof StripeApiError) {
      if (error.status === 404) return { status: "not_found" };
      if (error.code === "timeout") return { status: "not_checked", reason: "The Stripe request timed out." };
      if (error.status >= 200 && error.status < 300) return { status: "not_checked", reason: "Stripe returned an unreadable response." };
      if (error.status) return { status: "not_checked", reason: `Stripe returned HTTP ${error.status}.` };
    }
    return { status: "not_checked", reason: "The Stripe request failed." };
  }
}

async function checkAppPlan(base: string | undefined, id: string, fetchImpl: typeof fetch): Promise<IdResult> {
  if (!base) return { status: "not_checked", reason: "The app API base (app_api_base) is missing." };
  let reason = "The app plan list could not be read.";
  try {
    // Checkout decides which app plans exist (l10/server/offer.ts:131, plans.ts:86–105).
    const plan = await resolvePlanFromAppAccount(base, id, async (url, init) => {
      const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(5000) });
      if (!response.ok) reason = `The app returned HTTP ${response.status}.`;
      return response;
    });
    return { status: "found", name: plan.name };
  } catch (error) {
    if (error instanceof PaymentInputError) {
      if (error.code === "PLAN_NOT_FOUND") return { status: "not_found" };
      if (error.cause instanceof Error && (error.cause.name === "TimeoutError" || error.cause.name === "AbortError")) {
        reason = "The app plan request timed out.";
      }
    }
    return { status: "not_checked", reason };
  }
}

// An amount can change in the editor without changing the ID. Recompare even a cached lookup.
function comparePrices(doc: OfferDoc, rows: OfferIdCheck["rows"]): OfferIdCheck {
  for (const row of rows) {
    const index = /^products\[(\d+)\]\.provider_ref$/.exec(row.path);
    if (!index || !row.charge || row.kind !== "stripe_price") continue;
    const plan = doc.products[Number(index[1])];
    if (row.mismatch) { delete row.mismatch; delete row.reason; }
    if (plan?.kind !== "subscription" || plan.addon_route || doc.payment_settings?.plan_source === "app_account") continue;
    const { amount, currency } = row.charge;
    if (doc.settings.currency.code === currency && chargeUnits(plan.regular_cents, currency, "stripe") === amount) continue;
    row.mismatch = true;
    row.reason = `Stripe charges ${currency} ${majorAmount(amount, currency).toFixed(2)}. Check Regular price and Price ID.`;
  }
  return { offer: doc.id ?? "", verdict: idVerdict(rows), rows };
}

export async function checkOfferIds(env: Env, doc: OfferDoc, opts?: { fetchImpl?: typeof fetch }): Promise<OfferIdCheck> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const rows: OfferIdCheck["rows"] = [];
  let stripe: StripeApi | string | undefined;
  const stripeChecks = new Map<string, IdResult>();
  async function lookupStripe(kind: StripeIdKind, id: string): Promise<IdResult> {
    const key = kind + ":" + id;
    const prior = stripeChecks.get(key);
    if (prior) return prior;
    stripe ??= await offerStripeApi(env, doc, fetchImpl);
    const result: IdResult = typeof stripe === "string" ? { status: "not_checked", reason: stripe } : await checkStripeId(stripe, kind, id);
    stripeChecks.set(key, result);
    return result;
  }

  // One app list serves every plan on this offer. A failed list read applies to all its rows.
  let appListFailure: IdResult | undefined;
  for (const field of storedOfferIds(doc)) {
    let result: IdResult;
    if (field.kind === "paypro_product") {
      result = { status: "not_checked", reason: "PayPro offers no product lookup" };
    } else if (field.kind === "app_plan") {
      result = appListFailure ?? await checkAppPlan(doc.payment_settings?.app_api_base, field.id, fetchImpl);
      if (result.status === "not_checked") appListFailure = result;
    } else {
      result = await lookupStripe(field.kind, field.id);
      if (field.kind === "stripe_coupon" && result.status === "not_found") {
        // Checkout sends a list item's ID as a coupon (l10/server/offer.ts:123–124, intent.ts:685).
        result = await lookupStripe("stripe_price", field.id);
        if (result.status === "found") field.kind = "stripe_price";
      }
    }
    rows.push({ ...field, ...result });
  }
  return comparePrices(doc, rows);
}

const idCheckCacheKey = (offer: string) => `lg:offer-id-check:v1:${offer}`;

async function idCheckVersion(env: Env, doc: OfferDoc, ids: OfferId[]): Promise<string> {
  // A different Stripe account can give the opposite answer for the same price.
  // Fingerprint the sealed credential (dyn-vault.ts vaultPut), without opening it on editor load.
  const usesStripe = ids.some(field => field.kind === "stripe_price" || field.kind === "stripe_coupon");
  // RULING C-32: the sealed key this mode reads (its own key, else the shared key); unchanged without a mode key.
  const cipher = usesStripe && doc.id ? await productOfferKeyCipher(env.DB, doc.id, "stripe_secret_key", doc.mode) : null;
  const credential = cipher === null ? null : { cipher };
  return sha256Hex(JSON.stringify([
    ids, doc.provider, doc.mode, doc.payment_settings?.app_api_base, usesStripe && stripeApiBase(env, doc.mode), credential?.cipher,
  ]));
}

async function savedIdCheck(env: Env, id: string, doc?: OfferDoc): Promise<OfferIdCheck | null> {
  const raw = await env.CACHE.get(idCheckCacheKey(id));
  if (!raw) return null;
  const saved: { version: string; check: OfferIdCheck } = JSON.parse(raw);
  const current = doc ?? await loadProductOffer(env.DB, id);
  if (!current) return null;
  const fields = storedOfferIds(current);
  if (saved.version !== await idCheckVersion(env, current, fields)) return null;
  const check = saved.check;
  if (check?.offer !== id || !Array.isArray(check.rows) || check.rows.length !== fields.length ||
      check.verdict !== idVerdict(check.rows) || !check.rows.every((row, i) => {
        const field = fields[i]!;
        const priceFallback = field.kind === "stripe_coupon" && row.kind === "stripe_price" && row.status === "found";
        return row.path === field.path && row.id === field.id && (row.kind === field.kind || priceFallback) &&
          ["found", "not_found", "not_checked"].includes(row.status);
      })) {
    throw new Error("Invalid saved offer ID check");
  }
  return comparePrices(current, check.rows);
}

/** The editor reads the last check. Only the explicit ID check supplies a provider client and updates it. */
export async function offerIdVerdict(env: Env, offerPublicId: string, opts?: { fetchImpl?: typeof fetch }): Promise<OfferIdCheck | null> {
  const doc = await loadProductOffer(env.DB, offerPublicId);
  if (!doc) return null;
  let current = doc;
  if (opts?.fetchImpl) {
    const version = await idCheckVersion(env, doc, storedOfferIds(doc));
    const checked = await checkOfferIds(env, doc, opts);
    // A slow check must not replace a verdict for IDs or credentials saved while the provider was answering.
    const latest = await loadProductOffer(env.DB, offerPublicId);
    if (!latest) return null;
    if (version === await idCheckVersion(env, latest, storedOfferIds(latest))) {
      await env.CACHE.put(idCheckCacheKey(offerPublicId), JSON.stringify({ version, check: checked }));
      return comparePrices(latest, checked.rows);
    }
    current = latest;
  }

  const ids = storedOfferIds(current);
  if (!ids.length) return { offer: offerPublicId, verdict: "ok", rows: [] };
  let reason: string | undefined;
  try {
    const saved = await savedIdCheck(env, offerPublicId, current);
    if (saved) return saved;
  } catch {
    reason = "The saved ID check could not be read.";
  }
  return { offer: offerPublicId, verdict: "unchecked",
    rows: ids.map(field => ({ ...field, status: "not_checked", ...(reason && { reason }) })) };
}

export async function readOfferIdCheckHandler(c: AdminContext): Promise<Response> {
  const check = await offerIdVerdict(c.env, c.req.param("id")!, { fetchImpl: fetch });
  return check ? c.json(check) : missingOffer(c);
}

type IdChoice = { id: string; name: string };
async function stripeIdChoices(api: StripeApi, kind: StripeIdKind): Promise<IdChoice[] | undefined> {
  const price = kind === "stripe_price";
  try {
    const list = await api.call<{ data: StripeItem[] }>({
      method: "GET", path: price ? "/v1/prices" : "/v1/coupons",
      params: price ? { limit: 100, active: true, expand: ["data.product"] } : { limit: 100 },
    });
    if (!Array.isArray(list?.data)) return;
    return list.data.slice(0, 100).flatMap(item => {
      if (typeof item?.id !== "string" || !item.id || item.deleted || item.active === false || item.valid === false) return [];
      return [{ id: item.id, name: stripeItemName(kind, item) ?? item.id }];
    });
  } catch {
    return undefined;
  }
}

async function appPlanChoices(base?: string): Promise<IdChoice[] | undefined> {
  if (!base) return;
  try {
    const response = await fetch(base.replace(/\/+$/u, "") + "/stripe/plans", {
      method: "GET", redirect: "manual", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return;
    const list = await response.json<{ success?: boolean; data?: Array<{ _id?: string; name?: string }> }>();
    if (list?.success !== true || !Array.isArray(list.data)) return;
    return list.data.flatMap(plan => typeof plan?._id === "string" && plan._id && typeof plan.name === "string"
      ? [{ id: plan._id, name: plan.name }] : []);
  } catch {
    return undefined;
  }
}

export async function readOfferIdListsHandler(c: AdminContext): Promise<Response> {
  const doc = await loadProductOffer(c.env.DB, c.req.param("id")!);
  if (!doc) return missingOffer(c);
  // The intro field always holds a Stripe price, including offers switched to PayPro (shared/product-offer.ts:19).
  const stripe = await offerStripeApi(c.env, doc, fetch);
  const [stripe_prices, stripe_coupons, app_plans] = await Promise.all([
    typeof stripe === "object" ? stripeIdChoices(stripe, "stripe_price") : undefined,
    doc.provider === "stripe" && typeof stripe === "object" ? stripeIdChoices(stripe, "stripe_coupon") : undefined,
    appPlanChoices(doc.payment_settings?.app_api_base),
  ]);
  return c.json({ stripe_prices, stripe_coupons, app_plans });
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
    if (id === undefined) {
      const token = c.req.header("X-Creation-Id");
      if (!token) return c.json(await createProductOffer(c.env.DB, input), 201);
      const receipt = await creation(c.env.DB, "leadgen_dyn_product_offers", "lgpo_" + "0".repeat(26), token);
      if (receipt.stored) return c.json({ id: receipt.id });
      return c.json(await createProductOffer(c.env.DB, input, receipt.id), 201);
    }
    // Beside the offer: the page's earlier Saves whose answer was lost (product-offer-host.ts).
    let lost: unknown[] = [];
    if (input !== null && typeof input === "object" && "lost" in input) {
      const { lost: sent, ...offer } = input;
      input = offer;
      if (Array.isArray(sent)) lost = sent;
    }
    const saved = await saveProductOffer(c.env.DB, id, input, c.req.header("If-Match") === undefined ? undefined : async (stored, own) => {
      const guarded = await guardNumbered(c, stored.doc, stored.number, own);
      return guarded instanceof Response ? guarded : undefined;
    }, lost);
    if (saved instanceof Response) return saved;
    if (!saved) return missingOffer(c);
    c.header("ETag", await numberedTag(saved.doc, saved.number));
    return c.json(saved.doc);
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
    // offerKey (l10/server/offer.ts) reads this owner and slot through productOfferKeyGet. Use the same reader for
    // archived offers, which have no checkout projection. RULING C-32: going live reads the live key, else the shared.
    try {
      if (await productOfferKeyGet(env.DB, env, owner.id, productOfferKeyName(offer.provider, slot), "live")) continue;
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

function providerReadyRow(check: string, provider: string, rows?: OfferIdCheck["rows"]): OfferReadyRow {
  if (!rows) return { check, ok: null, detail: `Checked in the ${provider} ID check.` };
  if (!rows.length) return { check, ok: null, detail: "No saved IDs to check." };
  const mismatch = rows.find(row => row.mismatch);
  if (mismatch) return { check, ok: false, detail: mismatch.reason!, fix: "Check Regular price and Price ID." };
  const missing = rows.find(row => row.status === "not_found");
  if (missing) return { check, ok: false, detail: `“${missing.id}” was not found in ${provider === "app plan" ? "the app" : provider}.`,
    fix: "Open Keys and test to see the ID check." };
  const unchecked = rows.find(row => row.status === "not_checked");
  if (unchecked) return { check, ok: null, detail: `“${unchecked.id}” was not checked. ${unchecked.reason ?? ""}`.trimEnd() };
  return { check, ok: true, detail: `${rows.length} of ${rows.length} found` };
}

// The offer page reads every row. The list stops at the first failure, before any later split read.
async function* offerReadyRows(env: Env, offer: ReadyFacts): AsyncGenerator<OfferReadyRow> {
  yield await liveKeysCheck(env, offer);
  yield planPriceIdCheck(JSON.parse(offer.plans_json));
  const saved = await savedIdCheck(env, offer.id).catch(() => null);
  yield providerReadyRow("Stripe price and coupon IDs found in Stripe", "Stripe",
    saved?.rows.filter(row => row.kind === "stripe_price" || row.kind === "stripe_coupon"));
  yield providerReadyRow("PayPro products found in PayPro", "PayPro", saved?.rows.filter(row => row.kind === "paypro_product"));
  yield providerReadyRow("App plan IDs known to the app", "app plan", saved?.rows.filter(row => row.kind === "app_plan"));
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
