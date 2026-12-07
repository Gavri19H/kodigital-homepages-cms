import { expect, it } from "vitest";
import { buildSubscriptionParams } from "../src/public/leadgen/dynamic/l10/server/flows";
import { PaymentInputError } from "../src/public/leadgen/dynamic/l10/server/identity";
import { findProduct, resolveOfferPlan } from "../src/public/leadgen/dynamic/l10/server/offer";
import type { DynPaymentOffer } from "../src/public/leadgen/dynamic/registry";
import type { Product } from "../src/public/leadgen/dynamic/shared/product-offer";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";

const trialId = "lgpi_trial";
const renewalId = "lgpi_renewal";
const appTrial = "100000000000000000000001";
const appRenewal = "100000000000000000000002";

const env = buildEnv(makeFakeDb().db);

function membership(identity: "app_account" | "email", trialAppId?: string, renewalAppId?: string) {
  const trial: Product = {
    id: trialId, name: "One week", kind: "subscription", period: { unit: "week", count: 1 },
    regular_cents: 599, provider_ref: "price_trial", app_plan_id: trialAppId, renews_into: renewalId,
  };
  const renewal: Product = {
    id: renewalId, name: "Four weeks", kind: "subscription", period: { unit: "week", count: 4 },
    regular_cents: 1299, provider_ref: "price_renewal", app_plan_id: renewalAppId,
  };
  const offer: DynPaymentOffer = {
    id: "lgpo_membership", provider: "stripe", mode: "test", currency_display: "USD",
    products: [trial, renewal], price_lists: [], label_settings: {},
    payment_settings: { plan_source: "offer", identity },
  };
  return { trial, renewal, offer };
}

it.each([
  ["both linked", "app_account", appTrial, appRenewal, appTrial, appRenewal],
  ["only the trial linked", "email", appTrial, undefined, appTrial, renewalId],
  ["only the renewal linked", "email", undefined, appRenewal, trialId, appRenewal],
  ["neither linked", "email", undefined, undefined, trialId, renewalId],
  ["both IDs cleared in the editor", "email", "", "", trialId, renewalId],
  ["both IDs whitespace", "email", " \t", "  ", trialId, renewalId],
] as const)("sets the Stripe plan labels for offer pricing (%s, %s buyers)", async (
  _case, identity, trialAppId, renewalAppId, expectedPlanId, expectedRenewalId,
) => {
  const { trial, renewal, offer } = membership(identity, trialAppId, renewalAppId);
  const { createParams } = buildSubscriptionParams({
    plan: await resolveOfferPlan(env, offer, trial),
    renewalPlan: await resolveOfferPlan(env, offer, renewal),
    planType: "1_week_trial", isFirstTime: true, userId: "member_42", checkout: {}, static: {},
  });

  expect(createParams.items).toEqual([{ price: trial.provider_ref }]);
  expect(createParams.metadata).toMatchObject({ planId: expectedPlanId, transitions_to: expectedRenewalId });
});

it.each([
  ["trial", undefined], ["renewal", ""], ["trial", "   "],
] as const)("refuses an offer-sourced %s with App account buyers and App plan ID %j", async (which, missing) => {
  const { trial, renewal, offer } = membership("app_account", appTrial, appRenewal);
  const product = which === "trial" ? trial : renewal;
  product.app_plan_id = missing;
  await expect(resolveOfferPlan(env, offer, product)).rejects.toMatchObject({
    name: "PaymentInputError", code: "PLAN_NOT_FOUND", status: 404,
  });
});

it.each([
  ["paypro", "subscription"], ["stripe", "addon"],
] as const)("requires an App plan ID when %s selects a recurring %s directly", (provider, kind) => {
  const { offer, renewal } = membership("app_account", appTrial);
  offer.provider = provider;
  renewal.kind = kind;
  expect(() => findProduct(offer, renewal.id)).toThrow(new PaymentInputError("PLAN_NOT_FOUND"));
  renewal.app_plan_id = appRenewal;
  expect(findProduct(offer, renewal.id)).toBe(renewal);
});

it("allows an App account to select a one-time add-on without a subscription plan ID", () => {
  const { offer } = membership("app_account", appTrial, appRenewal);
  const guide: Product = { id: "lgpi_guide", kind: "addon", regular_cents: 399, provider_ref: "guide" };
  offer.products.push(guide);
  expect(findProduct(offer, guide.id)).toBe(guide);
});
