import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { FIRST_CHARGE_CENTS, L10_LTV_URL, L10_MOCK_BASE, L10_PLANS, L10_PROFILE } from "./dyn-l10-mock";
import { json, LG_API } from "./leadgen-rework-acceptance-helpers";

export const L10_PREDICTED_VALUE = 73;

interface OfferSpec {
  row: string;
  provider?: "stripe" | "paypro";
  ltv?: boolean;
  forcedPayPro?: boolean;
}

interface SavedOffer {
  id: string;
  products: { id: string; name: string }[];
  price_lists: { id: string; name: string }[];
}

export async function seedProductOffer(request: APIRequestContext, spec: OfferSpec) {
  const run = randomUUID();
  const provider = spec.provider ?? "stripe";
  const mode = provider === "paypro" && spec.forcedPayPro ? "live" : "test";
  const label_settings = {
    static: {
      origin: "movetogether-payment",
      funnel_source: "joinv4",
      appPlatform: "web_funnel",
      termsVersion: "l10-test-terms",
      tiktok_event_id: `tiktok-${run}`,
      pinterest_event_id: `pinterest-${run}`,
    },
    ab_variant_var: "ready:ab_variant",
  };
  const payment_settings = {
    identity: "app_account",
    plan_source: "app_account",
    app_api_base: `${L10_MOCK_BASE}/app`,
    ltv: spec.ltv ? { enabled: true, url: L10_LTV_URL + "?fixture=" + run } : { enabled: false },
    ...(spec.ltv ? { predicted_value_var: "ready:plan_days" } : {}),
    ...(provider === "paypro" && mode === "test" && { test_user_ids: [L10_PROFILE.id] }),
    ...(provider === "paypro" ? { paypro: { delivery: "iframe" } } : {}),
  };

  function product(planKey: keyof typeof L10_PLANS, key: string, payproId: string, weeks?: number) {
    const plan = L10_PLANS[planKey];
    const period = weeks === undefined ? undefined : { unit: "week", count: weeks };
    return {
      key, name: plan.name, kind: period ? "subscription" : "one_time",
      addon: planKey === "special" || planKey === "feature_unlock",
      regular_cents: plan.price,
      interval: period ?? { unit: "once", count: 1 },
      ...(period ? { period } : {}),
      app_plan_id: plan._id,
      provider_ref: provider === "stripe" ? plan.stripePriceId : payproId,
      labels: [],
    };
  }

  const fixedTargets = {
    origin: ["customer", "subscription"],
    funnel_source: ["customer", "subscription", "payment"],
    appPlatform: ["customer"],
    termsVersion: ["customer"],
    tiktok_event_id: ["subscription"],
    pinterest_event_id: ["subscription"],
  };
  const labels = (Object.keys(fixedTargets) as Array<keyof typeof fixedTargets>).map(name => ({
    name, source: { text: label_settings.static[name] }, on: fixedTargets[name],
  }));

  const saleName = "Weekly sale";
  const response = await request.post(`${LG_API}/dyn/l8/offers`, {
    data: {
      name: `L10 ${provider} ${run}`, provider, mode, status: "active",
      products: [
        { ...product("primary", "new_1", "99000001", 1), plan_type_label: "1_week_trial", renews_into: "new_2" },
        { ...product("renewal", "new_2", "99000002", 4), plan_type_label: "4_week", first_cents: L10_PLANS.renewal.firstChargePrice },
        { ...product("special", "new_3", "99000003", 1), addon_route: "special", paypro_variant: "bundle" },
        { ...product("feature_unlock", "new_4", "99000004"), addon_route: "feature_unlock", paypro_variant: "sleep" },
      ],
      price_lists: [{
        key: "new_5", name: saleName, kind: "sale",
        items: [{
          product: "new_1", price_cents: FIRST_CHARGE_CENTS,
          provider_ref: provider === "stripe" ? "coupon_l10_weekly" : "L10_WEEKLY",
        }],
      }],
      codes: { from_link: false, items: [] },
      settings: {
        wallets: { apple_pay: true, google_pay: false },
        currency: { code: "USD", show: "offer", rates: [] },
        labels: [
          ...labels,
          { name: "site_host", source: { fact: "site_host" }, on: ["customer", "subscription", "payment"] },
          { name: "ab_variant", source: { fact: "ab_variant" }, on: ["subscription", "payment"] },
        ],
        // CO-11's local publication is configured on the payment reader's payment_settings.ltv.
        ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
      },
      label_settings,
      payment_settings,
    },
  });
  if (response.status() === 404) test.skip(true, `${spec.row}: needs L8 product offers — proven at I`);
  const saved = await json<SavedOffer>(response, `create ${provider} product offer for ${spec.row}`);
  expect(response.status()).toBe(201);
  expect(saved.id).toMatch(/^lgpo_/);

  // Exercise the public IDs assigned on save. L8 also rewrites new_* product and list keys.
  function savedProductId(planKey: keyof typeof L10_PLANS): string {
    const name = L10_PLANS[planKey].name;
    const id = saved.products.find(product => product.name === name)?.id;
    if (!id) throw new Error(`Missing saved product ID for ${name}`);
    return id;
  }
  const saleId = saved.price_lists.find(list => list.name === saleName)?.id;
  if (!saleId) throw new Error(`Missing saved price list ID for ${saleName}`);

  // Keep the synthetic secret unique to its offer, so a default or another offer's connection fails DC-01.
  const keys = {
    stripe_secret_key: `sk_test_${randomBytes(24).toString("hex")}`,
    stripe_publishable_key: `pk_test_${randomBytes(24).toString("hex")}`,
    paypro_secret_key: `l10-paypro-${randomUUID()}`,
    paypro_signing_key: `l10-signing-${randomUUID()}`,
    app_internal_key: `l10-internal-${randomUUID()}`,
  };
  for (const [name, value] of Object.entries(keys)) {
    const result = await request.put(`${LG_API}/dyn/vault/product_offer/${saved.id}/${name}`, { data: { value } });
    expect(result.status(), `save ${name} on the test offer`).toBe(204);
  }

  return {
    id: saved.id, primaryId: savedProductId("primary"), renewalId: savedProductId("renewal"),
    specialId: savedProductId("special"), featureId: savedProductId("feature_unlock"), saleId,
    label_settings, payment_settings, stripeSecretKey: keys.stripe_secret_key,
  };
}

export type SeededProductOffer = Awaited<ReturnType<typeof seedProductOffer>>;
