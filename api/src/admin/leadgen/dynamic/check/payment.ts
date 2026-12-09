import type { Env } from "../../../../env";
import { vaultList } from "../../../../leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import type { CheckoutSource } from "../../../../public/leadgen/dynamic/l8/quote-sources";
import { dynProductOfferReader, type DynPaymentOffer } from "../../../../public/leadgen/dynamic/registry";
import { offerIdVerdict, type OfferIdCheck } from "../l8/offers-handlers";
import type { CheckModel, CheckFinding, CheckRule, CheckContext } from "./traps";
import { isRecord, walkNodes } from "./traps";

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
  const env = ctx.env ?? (await import("cloudflare:workers")).env as Env;
  const splits = new Map<string, string[]>();
  const byOffer = new Map<string, Awaited<ReturnType<typeof offerIdProblems>>>();
  const findings: CheckFinding[] = [];
  for (const { section, part, qid, source } of checkouts) {
    let ids: string[];
    if ("offer" in source) ids = [source.offer];
    else {
      if (!splits.has(source.auction)) {
        const { readAuction } = await import("../l8/auction-handlers");
        const split = await readAuction(ctx.db, source.auction);
        // l8/resolve.ts:116–131 resolves active members of an active split, including forced offers.
        splits.set(source.auction, split?.status === "active" ? split.members.filter(m => m.status === "active").map(m => m.offer) : []);
      }
      ids = splits.get(source.auction)!;
    }
    for (const id of ids) {
      if (!byOffer.has(id)) byOffer.set(id, await offerIdProblems(env, id));
      for (const { path, level, message } of byOffer.get(id)!) {
        findings.push({ rule: "provider_id", key: `provider_id.${section}.${part}.${id}.${path}`,
          level, message, section, qid, tab: "content" });
      }
    }
  }
  return findings;
};

async function paymentKeyProblem(id: string, ctx: CheckContext): Promise<string | null> {
  ensureDynamicRegistered();
  // The preflight can omit env. The registered L8 reader (l8/payment-offer.ts:12) reads only from db.
  const offer = await dynProductOfferReader()?.read(ctx.db, ctx.env!, id);
  if (!offer) return "Checkout offer is missing";

  // l10/server/intent.ts:244,814 and finalize.ts:316 use both Stripe keys. paypro.ts:529 uses the signing key.
  const required = offer.provider === "stripe" ? ["stripe_secret_key", "stripe_publishable_key"] : ["paypro_signing_key"];
  const settings = offer.payment_settings;
  if (offer.provider === "paypro" && (settings?.identity === "app_account" || settings?.plan_source === "app_account")) {
    // paypro.ts:753 uses this key on a halt. The go-live rule uses the offer's saved app-account settings.
    required.push("app_internal_key");
  }
  const keys = await vaultList(ctx.db, { kind: "product_offer", id: offer.id });
  const names = new Set(keys.map(key => key.name));
  if (required.every(name => names.has(name))) return null;
  return offer.name ? `Checkout offer has no payment keys (${offer.name})` : "Checkout offer has no payment keys";
}

export const paymentKeys: CheckRule = async (model: CheckModel, ctx) => {
  const findings: CheckFinding[] = [];
  const problems = new Map<string, string | null>();
  // A saved section can appear in more than one funnel or variant.
  const sections = new Map(model.screens.map(screen => [screen.section, screen.nodes]));
  for (const [section, nodes] of sections) {
    const checkouts: { offer: string; qid?: string }[] = [];
    walkNodes(nodes, node => {
      const source = node.props?.source;
      if (node.type !== "Checkout" || !isRecord(source) || "auction" in source || "follow_payment" in source) return;
      if (typeof source.offer === "string" && source.offer) checkouts.push({ offer: source.offer, qid: node.question_id });
    });

    for (const [index, { offer, qid }] of checkouts.entries()) {
      if (!problems.has(offer)) problems.set(offer, await paymentKeyProblem(offer, ctx));
      const message = problems.get(offer);
      if (message) findings.push({
        rule: "payment_keys", level: "block", message, section, qid, tab: "content",
        key: `payment_keys.${section}.${qid || `#${index + 1}`}`,
      });
    }
  }
  return findings;
};

export const RULES: readonly CheckRule[] = [paymentKeys, providerIds];
