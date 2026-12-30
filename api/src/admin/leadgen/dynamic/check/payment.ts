import type { Env } from "../../../../env";
import { productOfferKeyListed, vaultList } from "../../../../leadgen/dyn-vault";
import { flattenComponents, type DynamicComponentNode, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { dynPartId } from "../../../../public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { quoteExtraListKeys, type CheckoutSource } from "../../../../public/leadgen/dynamic/l8/quote-sources";
import { saleIsOver } from "../../../../public/leadgen/dynamic/l8/resolve";
import { isTerminalPaidCheckout, projectCheckout } from "../../../../public/leadgen/dynamic/l9/model";
import { checkoutAccountEmailIssue, type CheckoutAccountEmailInput } from "../../../../public/leadgen/dynamic/l9/rules";
import { dynProductOfferReader, type DynPaymentOffer } from "../../../../public/leadgen/dynamic/registry";
import { offerIdVerdict, type OfferIdCheck } from "../l8/offers-handlers";
import type { CheckModel, CheckFinding, CheckNode, CheckLevel, CheckRule, CheckContext, CheckScreen } from "./traps";
import { isRecord, pagesOf, walkNodes } from "./traps";

type IdRow = OfferIdCheck["rows"][number];
const providers = {
  stripe_price: ["Price", "Stripe"], stripe_coupon: ["Coupon", "Stripe"],
  app_plan: ["Plan", "the app"], paypro_product: ["Product", "PayPro"],
} as const;

function idMessage(offer: DynPaymentOffer, row: IdRow): string {
  // Both catalogues keep the saved order. List items point to a product public ID in the payment reader.
  const product = /^products\[(\d+)\]/.exec(row.path);
  const item = /^price_lists\[(\d+)\]\.items\[(\d+)\]/.exec(row.path);
  const productId = item && offer.price_lists[Number(item[1])]?.items[Number(item[2])]?.product_id;
  const plan = product ? offer.products[Number(product[1])] : offer.products.find(p => p.id === productId);
  const [kind, provider] = providers[row.kind];
  const label = row.path.endsWith(".intro_provider_ref") ? "Intro price" : kind;
  const outcome = row.status === "not_found" ? `is not found in ${provider}`
    : row.reason ? `was not checked with ${provider}` : "has not been checked yet";
  const subject = plan ? `offer ${offer.name}, plan ${plan.name ?? plan.id}` : `offer ${offer.name}`;
  return `${label} “${row.id}” ${outcome} (${subject})` + (row.reason ? ". " + row.reason : "");
}

async function offerIdProblems(env: Env, id: string) {
  const check = await offerIdVerdict(env, id);
  if (!check || check.verdict === "ok") return [];
  const offer = await dynProductOfferReader()?.read(env.DB, env, id);
  if (!offer) return [];
  return check.rows.filter(row => row.status !== "found").map(row => ({
    path: row.path, level: row.status === "not_found" ? "block" as const : "warning" as const, message: idMessage(offer, row),
  }));
}

export const providerIds: CheckRule = async (model, ctx) => {
  const checkouts: { section: string; part: string; qid?: string; source: CheckoutSource }[] = [];
  for (const [section, nodes] of new Map(model.screens.map(screen => [screen.section, screen.nodes]))) {
    let ordinal = 0;
    walkNodes(nodes, node => {
      if (node.type !== "Checkout") return;
      ordinal++;
      const source = node.props?.source;
      if (!isRecord(source) || "follow_payment" in source) return;
      const location = { section, part: node.question_id || `#${ordinal}`, qid: node.question_id };
      if (typeof source.offer === "string") checkouts.push({ ...location, source: { offer: source.offer } });
      else if (typeof source.auction === "string") checkouts.push({ ...location, source: { auction: source.auction } });
    });
  }
  if (!checkouts.length) return [];
  ensureDynamicRegistered();
  // Activation can call checkQuoteProblems(db, quote) with no request context.
  const env = ctx.env ?? { ...(await import("cloudflare:workers")).env as Env, DB: ctx.db, ...(ctx.cache && { CACHE: ctx.cache }) };
  // The splits side by side, then every offer side by side, each once. The rows keep the order of the Checkouts.
  const splits = new Map(await Promise.all([...new Set(checkouts.flatMap(({ source }) => "auction" in source ? [source.auction] : []))].map(async id => {
    const { readAuction } = await import("../l8/auction-handlers");
    const split = await readAuction(ctx.db, id);
    // l8/resolve.ts:116–131 resolves active members of an active split, including forced offers.
    return [id, split?.status === "active" ? split.members.filter(m => m.status === "active").map(m => m.offer) : []] as const;
  })));
  const offersOf = (source: CheckoutSource) => "offer" in source ? [source.offer] : splits.get(source.auction)!;
  const { loadProductOffer } = await import("../../../../public/leadgen/dynamic/l8/store");
  const byOffer = new Map(await Promise.all([...new Set(checkouts.flatMap(({ source }) => offersOf(source)))]
    .map(async id => {
      const [problems, offer] = await Promise.all([offerIdProblems(env, id), loadProductOffer(ctx.db, id)]);
      const currency = offer?.settings?.currency;
      return [id, { problems, missingRates: currency?.show === "visitor" && !currency.rates?.length }] as const;
    })));
  const findings: CheckFinding[] = [];
  const warned = new Set<string>();
  for (const { section, part, qid, source } of checkouts) {
    for (const id of offersOf(source)) {
      const { problems, missingRates } = byOffer.get(id)!;
      if (missingRates && !warned.has(id)) {
        warned.add(id);
        findings.push({ rule: "provider_id", key: `provider_id.${section}.${part}.${id}.currency`,
          level: "warning", message: "No exchange rates for the visitor’s currency.", section, qid, tab: "content" });
      }
      for (const { path, level, message } of problems) {
        findings.push({ rule: "provider_id", key: `provider_id.${section}.${part}.${id}.${path}`,
          level, message, section, qid, tab: "content" });
      }
    }
  }
  return findings;
};

async function paymentKeyProblem(id: string, ctx: CheckContext, split = false): Promise<string | null> {
  ensureDynamicRegistered();
  // The preflight can omit env. The registered L8 reader (l8/payment-offer.ts:12) reads only from db.
  const offer = await dynProductOfferReader()?.read(ctx.db, ctx.env!, id);
  if (!offer) return "Checkout offer is missing";

  // l10/server/intent.ts:244,814 and finalize.ts:316 use both Stripe keys. paypro.ts:529 uses the signing key.
  const required = offer.provider === "stripe" ? ["stripe_secret_key", "stripe_publishable_key"] : ["paypro_signing_key"];
  const settings = offer.payment_settings;
  if (!split && offer.provider === "paypro" && (settings?.identity === "app_account" || settings?.plan_source === "app_account")) {
    // paypro.ts:753 uses this key on a halt. The go-live rule uses the offer's saved app-account settings.
    required.push("app_internal_key");
  }
  const keys = await vaultList(ctx.db, { kind: "product_offer", id: offer.id });
  const names = new Set(keys.map(key => key.name));
  // RULING C-32: the offer's key for its current mode, else the shared key, as the checkout reads it.
  if (required.every(name => productOfferKeyListed(names, name, offer.mode))) return null;
  return offer.name ? `Checkout offer has no payment keys (${offer.name})` : "Checkout offer has no payment keys";
}

export const paymentKeys: CheckRule = async (model: CheckModel, ctx) => {
  const findings: CheckFinding[] = [];
  const checkouts: { section: string; index: number; offer: string; qid?: string }[] = [];
  // A saved section can appear in more than one funnel or variant.
  const sections = new Map(model.screens.map(screen => [screen.section, screen.nodes]));
  for (const [section, nodes] of sections) {
    let index = 0;
    walkNodes(nodes, node => {
      const source = node.props?.source;
      if (node.type !== "Checkout" || !isRecord(source) || "auction" in source || "follow_payment" in source) return;
      if (typeof source.offer === "string" && source.offer) checkouts.push({ section, index: ++index, offer: source.offer, qid: node.question_id });
    });
  }
  const problems = new Map(await Promise.all([...new Set(checkouts.map(({ offer }) => offer))]
    .map(async offer => [offer, await paymentKeyProblem(offer, ctx)] as const)));
  for (const { section, index, offer, qid } of checkouts) {
    const message = problems.get(offer);
    if (message) findings.push({
      rule: "payment_keys", level: "block", message, section, qid, tab: "content",
      key: `payment_keys.${section}.${qid || `#${index}`}`,
    });
  }
  return findings;
};

// R7-051 "A new Checkout starts safe and warns when no offer or payment is connected". paymentKeys above reads only an
// offer picked directly. A split without an active offer, one whose offer has no keys, and a Checkout stored without
// any source passed in silence.
export const checkoutNotConnected: CheckRule = async (model, ctx) => {
  const findings: CheckFinding[] = [];
  type Problems = { level: CheckLevel; messages: readonly string[] };
  const splits = new Map<string, Problems>();
  async function problemsOf(source: unknown): Promise<Problems> {
    if (!isRecord(source)) return { level: "warning", messages: ["This checkout has no offer, so visitors cannot buy here. Pick one under “Offer from”."] };
    const id = source.auction;
    if (typeof id !== "string" || !id) return { level: "warning", messages: [] };
    const known = splits.get(id);
    if (known) return known;
    const { readAuction } = await import("../l8/auction-handlers");
    const split = await readAuction(ctx.db, id);
    // l8/resolve.ts chooseAuctionOffer: an active split picks among its active offers.
    const offers = split?.status === "active" ? split.members.filter(member => member.status === "active") : [];
    // An offer with no share gets nobody unless a rule sends them, so its missing keys say nothing yet.
    const keys = await Promise.all(offers.filter(member => member.share > 0).map(member => paymentKeyProblem(member.offer, ctx, true)));
    const messages = !offers.length
      ? [`No active offer in the split this checkout uses${split ? ` (${split.name})` : ""}, so visitors cannot buy here.`]
      : keys.flatMap(problem => problem ? [`${problem}: visitors the split sends to it cannot pay.`] : []);
    // One offer with keys still sells. Without any, nobody the split serves can pay.
    const problems: Problems = { level: keys.length && keys.every(Boolean) ? "block" : "warning", messages };
    splits.set(id, problems);
    return problems;
  }
  for (const [section, nodes] of new Map(model.screens.map(screen => [screen.section, screen.nodes]))) {
    const checkouts: CheckNode[] = [];
    walkNodes(nodes, node => { if (node.type === "Checkout") checkouts.push(node); });
    for (const [index, node] of checkouts.entries()) {
      const { level, messages } = await problemsOf(node.props?.source);
      for (const [n, message] of messages.entries()) {
        findings.push({ rule: "checkout_not_connected", level, message, section, qid: node.question_id, tab: "content",
          key: `checkout_not_connected.${section}.${node.question_id || `#${index + 1}`}.${n}` });
      }
    }
  }
  return findings;
};

// A sale or extra price charges only through its coupon (l10/server/intent.ts readSelection refuses the list
// without one), so a buyer offered that price cannot pay. The offer editor refuses new ones (l8/model.ts);
// this row shows offers saved before that. On a live funnel it is a warning (owner ruling), never a block.
// Only lists a buyer can still be offered (l8/resolve.ts publicOffer): not a sale that is over, nor an extra list
// that no screen or pop-up of this funnel applies. A sale that starts later counts.
async function listsWithoutCoupon(db: D1Database, ids: readonly string[], quoteId: number) {
  const { results } = await db.prepare(`
    WITH requested(id) AS (SELECT value FROM json_each(?1))
    SELECT o.public_id AS offer, o.name AS offer_name, l.public_id AS list, l.name AS list_name, l.key, l.kind, l.ends_at,
      group_concat(p.name, ', ') AS products
    FROM leadgen_dyn_product_offers o
    JOIN leadgen_dyn_price_lists l ON l.product_offer_id = o.id AND l.kind IN ('sale', 'extra')
    JOIN leadgen_dyn_price_list_items i ON i.price_list_id = l.id AND trim(coalesce(i.provider_ref, '')) = ''
    JOIN leadgen_dyn_products p ON p.id = i.product_id
    WHERE o.status = 'active' AND (o.public_id IN (SELECT id FROM requested) OR o.id IN (
      SELECT m.product_offer_id FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id = m.auction_id
      WHERE a.status = 'active' AND a.public_id IN (SELECT id FROM requested)))
    GROUP BY l.id ORDER BY o.id, l.position, l.id
  `).bind(JSON.stringify(ids))
    .all<{ offer: string; offer_name: string; list: string; list_name: string; key: string; kind: "sale" | "extra"; ends_at: string | null; products: string }>();
  const applied = results.some(row => row.kind === "extra") ? await quoteExtraListKeys(db, quoteId) : new Set<string>();
  const now = Date.now();
  return results.filter(row => row.kind === "extra" ? applied.has(row.key) : !saleIsOver(row.ends_at, now));
}

export const priceListCoupons: CheckRule = async (model, { db }) => {
  const checkouts: { section: string; qid?: string; ids: string[]; auction?: string; ordinal: number }[] = [];
  const seen = new Set<string>();
  for (const screen of model.screens) {
    if (seen.has(screen.section)) continue;
    seen.add(screen.section);
    let ordinal = 0;
    walkNodes(screen.nodes, node => {
      if (node.type !== "Checkout") return;
      ordinal++;
      const source = node.props?.source;
      if (!isRecord(source)) return;
      const ids = [source.offer, source.auction].filter((id): id is string => typeof id === "string" && id !== "");
      const auction = typeof source.auction === "string" && source.auction ? source.auction : undefined;
      if (ids.length) checkouts.push({ section: screen.section, qid: node.question_id, ids, auction, ordinal });
    });
  }
  if (!checkouts.length) return [];
  const rows = await listsWithoutCoupon(db, [...new Set(checkouts.flatMap(checkout => checkout.ids))], model.quote.id);
  if (!rows.length) return [];
  const members = new Map<string, Set<string>>();
  const auctions = checkouts.flatMap(checkout => checkout.auction ?? []);
  if (auctions.length) {
    const { results } = await db.prepare(`SELECT a.public_id AS auction, o.public_id AS offer
      FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id = m.auction_id
      JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
      WHERE a.status = 'active' AND a.public_id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify([...new Set(auctions)])).all<{ auction: string; offer: string }>();
    for (const { auction, offer } of results) (members.get(auction) ?? members.set(auction, new Set()).get(auction)!).add(offer);
  }
  const findings: CheckFinding[] = [];
  for (const { section, qid, ids, ordinal } of checkouts) {
    const offers = new Set(ids.flatMap(id => [id, ...members.get(id) ?? []]));
    for (const row of rows) {
      if (!offers.has(row.offer)) continue;
      findings.push({
        rule: "price_list_coupon", level: model.live ? "warning" : "block", section, qid, tab: "content",
        key: `price_list_coupon.${section}.${qid || `#${ordinal}`}.${row.list}`,
        message: `Price list "${row.list_name}" in ${row.offer_name} has no coupon ID for ${row.products}: buyers offered that price cannot pay. Enter the coupon ID in the offer.`,
      });
    }
  }
  return findings;
};

type EmailSources = Pick<CheckoutAccountEmailInput, "offers" | "auctionMembers">;
type EmailOffer = EmailSources["offers"][string];

async function readEmailSources(db: D1Database, ids: readonly string[]): Promise<EmailSources> {
  // l8/store.ts:12-17 stores the offer's payment settings. The admin
  // l8/sources-handler.ts:9-12 joins active splits to all their members.
  const { results } = await db.prepare(`
    WITH requested(id) AS (SELECT value FROM json_each(?))
    SELECT o.public_id AS offer, o.status, a.public_id AS auction,
      json_extract(CASE WHEN json_valid(o.settings_json) THEN o.settings_json END, '$.payment_settings.identity') AS identity
    FROM leadgen_dyn_product_offers o
    LEFT JOIN leadgen_dyn_auction_members m ON m.product_offer_id = o.id
    LEFT JOIN leadgen_auctions a ON a.id = m.auction_id AND a.status = 'active'
    WHERE o.public_id IN (SELECT id FROM requested) OR a.public_id IN (SELECT id FROM requested)
  `).bind(JSON.stringify(ids)).all<{
    offer: string; auction: string | null; status: EmailOffer["status"];
    identity: NonNullable<EmailOffer["payment_settings"]>["identity"] | null;
  }>();
  const offers: Record<string, EmailOffer> = Object.create(null);
  const auctionMembers: Record<string, string[]> = Object.create(null);
  for (const { offer, auction, status, identity } of results) {
    offers[offer] = { status, payment_settings: { identity: identity ?? undefined } };
    if (auction) (auctionMembers[auction] ??= []).push(offer);
  }
  return { offers, auctionMembers };
}

async function missingEmailParts(db: D1Database, model: CheckModel, sources: EmailSources) {
  const missing = new Map<string, { key: string; funnel: string; section: string; qid?: string }>();
  const shared: CheckScreen[] = [];
  const earlierByVariant = new Map<string, CheckScreen[]>();
  let sharedOwners: string[] | undefined;
  for (const page of pagesOf(model)) {
    const { funnel, variant } = page[0]!;
    const earlier = variant ? earlierByVariant.get(variant) ?? shared.slice() : shared;
    if (variant) earlierByVariant.set(variant, earlier);
    for (const screen of page) {
      const parts: DynamicComponentNode[] = flattenComponents(screen.nodes as readonly LeadgenComponentNode[]);
      if (!parts.some(part => part?.type === "Checkout")) continue;
      // l9/rules.ts:53-72 owns B19 for direct offers, splits and nested contact
      // boxes. Sibling sections on this page are not earlier visitor screens.
      const issues = checkoutAccountEmailIssue({ ...sources, screens: [...earlier, screen] });
      for (const { section, part } of issues) {
        if (section !== screen.section) continue;
        const qid = parts.find((node, index) => node?.type === "Checkout" && dynPartId(node, index) === part)?.question_id;
        if (!funnel && !sharedOwners) {
          // A shared checkout can be the only placement. An active funnel with
          // no active version cannot serve it (quotes-handlers.ts:5148).
          const { results } = await db.prepare(`SELECT DISTINCT f.public_id FROM leadgen_funnels f
            JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND v.status = 'active'
            WHERE f.quote_id = ? AND f.status = 'active' ORDER BY f.id`).bind(model.quote.id).all<{ public_id: string }>();
          sharedOwners = results.map(row => row.public_id);
        }
        for (const owner of funnel ? [funnel] : sharedOwners!) {
          const key = `email_before_checkout.${owner}.${section}.${qid || part}`;
          missing.set(key, { key, funnel: owner, section, qid });
        }
      }
    }
    earlier.push(...page);
  }
  return [...missing.values()];
}

export const emailBeforeCheckout: CheckRule = async (model, { db }) => {
  const ids = new Set<string>();
  for (const screen of model.screens) {
    if (screen.page === "popup") continue;
    walkNodes(screen.nodes, node => {
      const source = node.props?.source;
      if (node.type !== "Checkout" || !isRecord(source)) return;
      if (typeof source.offer === "string") ids.add(source.offer);
      if (typeof source.auction === "string") ids.add(source.auction);
    });
  }
  if (!ids.size) return [];
  const sources = await readEmailSources(db, [...ids]);
  return (await missingEmailParts(db, model, sources)).map(({ key, section, qid }) => ({
    rule: "email_before_checkout", level: "block", message: "This offer needs the visitor’s email before the checkout",
    tab: "content", key, section, qid,
  }));
};

// An email-identity offer (the offer default) pays with the email answered on an earlier screen
// (l10/client/pack-form.ts EMAIL_REQUIRED); the Checkout has no email field of its own, so without one the
// buyer sees "Please enter your email before checking out" and cannot pay. App-account offers keep the
// email_before_checkout block above; this row is a warning on the Checkout part.
export const emailIdentityBeforeCheckout: CheckRule = async (model, { db }) => {
  const ids = new Set<string>();
  for (const screen of model.screens) {
    if (screen.page === "popup") continue;
    walkNodes(screen.nodes, node => {
      const source = node.props?.source;
      if (node.type !== "Checkout" || !isRecord(source)) return;
      if (typeof source.offer === "string") ids.add(source.offer);
      if (typeof source.auction === "string") ids.add(source.auction);
    });
  }
  if (!ids.size) return [];
  const sources = await readEmailSources(db, [...ids]);
  // The shared B19 walk flags "app_account" offers: ask it about the email-identity offers only.
  const offers: Record<string, EmailOffer> = Object.create(null);
  for (const [id, offer] of Object.entries(sources.offers)) {
    const email = (offer.payment_settings?.identity ?? "email") === "email";
    offers[id] = { status: offer.status, payment_settings: { identity: email ? "app_account" : "email" } };
  }
  return (await missingEmailParts(db, model, { ...sources, offers })).map(({ key, section, qid }) => ({
    rule: "email_identity_before_checkout", level: "warning", tab: "content", section, qid,
    key: key.replace(/^email_before_checkout\./, "email_identity_before_checkout."),
    message: "This offer pays with the visitor’s email, but no earlier screen asks for it: buyers see “Please enter your email before checking out” and cannot pay. Add an email question before this checkout.",
  }));
};

export async function offerFunnelsMissingEmail(db: D1Database, offerPublicId: string): Promise<Array<{
  quote: string; funnel: string; section: string;
}>> {
  // Limit the rule's offer map to this offer: another member's identity must
  // never put the split on this offer's readiness list.
  const sources = await readEmailSources(db, [offerPublicId]);
  if (!sources.offers[offerPublicId]) return [];
  const ids = [offerPublicId, ...Object.keys(sources.auctionMembers)];
  const { results: sections } = await db.prepare(`
    SELECT s.id FROM leadgen_sections s WHERE EXISTS (
      SELECT 1 FROM json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') ref
      WHERE ref.key IN ('offer', 'auction') AND ref.atom IN (SELECT value FROM json_each(?))
    )
  `).bind(JSON.stringify(ids)).all<{ id: number }>();
  if (!sections.length) return [];
  // The check index registers this module's RULES when loaded.
  const { loadCheckModel, quotesPlacingSections } = await import("./index");
  const quotes = await quotesPlacingSections(db, sections.map(s => s.id));
  const rows = [];
  for (const quote of quotes) {
    const model = await loadCheckModel(db, quote);
    const seen = new Set<string>();
    for (const { funnel, section } of await missingEmailParts(db, model, sources)) {
      const placement = `${funnel}.${section}`;
      if (seen.has(placement)) continue;
      seen.add(placement);
      rows.push({ quote: quote.public_id, funnel, section });
    }
  }
  return rows;
}

function afterPaymentParts(screen: CheckScreen) {
  const parts: { key: string; qid?: string; props: ReturnType<typeof projectCheckout>["props"] }[] = [];
  let ordinal = 0;
  walkNodes(screen.nodes, node => {
    if (node.type !== "Checkout") return;
    ordinal++;
    // K9a-25 is optional on existing parts. A stored but empty group still needs a choice.
    if (node.props?.after_payment === undefined) return;
    const { props } = projectCheckout({ props: node.props });
    if (props.mode !== "buy" || !props.show.payment) return;
    const qid = node.question_id;
    parts.push({ key: `nothing_after_payment.${screen.section}.${qid || `#${ordinal}`}`, qid, props });
  });
  return parts;
}

export const nothingAfterPayment: CheckRule = async (model, { db }) => {
  const shared: CheckScreen[] = [];
  const variants = new Map<string, CheckScreen[]>();
  const checkouts = new Map<string, ReturnType<typeof afterPaymentParts>>();
  for (const page of pagesOf(model)) {
    const variant = page[0]!.variant;
    const screens = variant === null ? shared : variants.get(variant) ?? [];
    screens.push(...page);
    if (variant !== null) variants.set(variant, screens);
    for (const screen of page) {
      if (checkouts.has(screen.section)) continue;
      const parts = afterPaymentParts(screen);
      if (parts.length) checkouts.set(screen.section, parts);
    }
  }
  if (!checkouts.size) return [];

  if (shared.some(screen => checkouts.has(screen.section))) {
    // loadCheckModel includes only placed screens. A version with no screens of
    // its own can still reach the shared Checkout and end there.
    const { results } = await db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active'`)
      .bind(model.quote.id).all<{ public_id: string }>();
    for (const { public_id } of results) if (!variants.has(public_id)) variants.set(public_id, []);
  }

  const findings = new Map<string, CheckFinding>();
  for (const screens of variants.values()) {
    const route = shared.concat(screens);
    const destinations = new Set(route.map(screen => screen.section));
    for (const [index, { section }] of route.entries()) {
      for (const { key, qid, props } of checkouts.get(section) ?? []) {
        const destination = props.after_payment?.after_payment_go;
        // A terminal page finalizes before the engine uses a named destination (runtime/engine.ts:2098-2105).
        if (destination && destinations.has(destination) && !isTerminalPaidCheckout(props, route, index)) continue;
        findings.set(key, { rule: "nothing_after_payment", key, level: "block", section, qid, tab: "action",
          message: "Nothing after payment: pick where the visitor goes after paying" });
      }
    }
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = [paymentKeys, providerIds, emailBeforeCheckout, emailIdentityBeforeCheckout, nothingAfterPayment, priceListCoupons, checkoutNotConnected]; // INT-M18 union
