import { vaultList } from "../../../../leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../../../../public/leadgen/dynamic";
import { dynProductOfferReader } from "../../../../public/leadgen/dynamic/registry";
import type { CheckModel, CheckFinding, CheckRule, CheckContext, CheckTab } from "./traps";
import { isRecord, walkNodes } from "./traps";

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

export const RULES: readonly CheckRule[] = [paymentKeys];
