import { randomUUID } from "node:crypto";
import { test } from "./payment-gate";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { LgDynRuntime, PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import type { AdIds } from "../src/public/leadgen/dynamic/shared/attribution";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { seedDynSliceQuote, seedPlainQuote } from "./dyn-f-seed";
import { attachCheckout } from "./dyn-l8-seed";
import {
  installStripeStub, L10_ACCOUNT_TOKEN, L10_LTV_VERSION, L10_MOCK_BASE, L10_PLANS, L10_PROFILE,
  startL10Mock, type MockRequest,
} from "./dyn-l10-mock";
import { L10_PREDICTED_VALUE, seedProductOffer, type SeededProductOffer } from "./dyn-l10-seed";
import { json, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { seedActiveSite } from "./listicles-p6-seed";

test.use({ trace: "off", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1",
  // The local HTTP tenant needs the same secure-context APIs as a hosted checkout.
  "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });

type MountRequest = Parameters<PaymentHost["mount"]>[1];
type Selection = Partial<Omit<MountRequest, "offerId">> & { cachedUserId?: string; ticket?: string };
type Success = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0];
type Moment = { name: DynMoment; props: Record<string, unknown> };
type Result = { success?: Success; fail?: string; momentsAtSuccess?: Moment[] };
type Outcome = "succeeded" | "card_declined" | "requires_action";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  __LG_DYN_ACCOUNT__: { accessToken: string; userId: string; email: string };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [DYN_ADS_GLOBAL]?: AdIds;
  __L10_FAKE_OUTCOME__: Outcome;
  __L10_RESULT__: Result;
  __L10_EVENTS__: Moment[];
  __L10_PAYMENT_READY__: boolean;
  __L10_ELEMENT_MOUNTS__?: string[];
};

const utm = {
  utm_source: "l10", utm_medium: "paid", utm_campaign: "winter", utm_content: "card", utm_term: "walk",
};
const adIds = {
  first: { source: "l10", at: "2026-01-01T12:00:00Z", utm, click_ids: { ttclid: "l10-first-click" } },
  latest: { source: "direct", at: "2026-01-02T12:00:00Z", utm: { utm_source: "direct" }, click_ids: {} },
  fbp: "fb.1.1767268800000.123456", fbc: "fb.1.1767268800000.l10click",
} satisfies AdIds;
const stripeCreates = "/stripe/v1/subscriptions";
const finalizePath = "/lg/dyn/pay/stripe/finalize";
const payproMint = "/lg/dyn/pay/paypro/mint";
const associationPath = "/.well-known/apple-developer-merchantid-domain-association";
let mock: Awaited<ReturnType<typeof startL10Mock>>;

test.beforeAll(async () => { mock = await startL10Mock(); });
test.afterAll(async () => { await mock?.close(); });
test.beforeEach(async ({ request }) => {
  expect((await request.post(L10_MOCK_BASE + "/__reset")).ok()).toBe(true);
});

async function recorded(request: APIRequestContext) {
  return json<MockRequest[]>(await request.get(L10_MOCK_BASE + "/__requests"), "read local provider requests");
}

function onePost(requests: MockRequest[], path: string) {
  const matches = requests.filter(req => req.method === "POST" && req.path === path);
  expect(matches.length, "POST " + path).toBe(1);
  return matches[0]!;
}

// The mock keeps the Stripe form as sent, including Stripe's bracketed metadata keys.
function metadata(req: MockRequest): Record<string, unknown> {
  const labels: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(req.body)) {
    const match = /^metadata\[([^\]]+)\]$/.exec(field);
    if (match) labels[match[1]!] = value;
  }
  return labels;
}

async function loadPaymentPack(page: Page) {
  await ready(page);
  expect(LG_DYN_PACKS.l10, "generated L10 pack").toBeDefined();
  await page.evaluate(url => window.__LG_DYN__.loadPack(url), "/lg/runtime/dyn/" + LG_DYN_PACKS.l10!.file);
  await expect.poll(() => page.evaluate(() => window.__L10_PAYMENT_READY__)).toBe(true);
}

async function openPayment(page: Page, request: APIRequestContext, spec: Parameters<typeof seedProductOffer>[1]) {
  const offer = await seedProductOffer(request, spec);
  mock.expectStripeKey(offer.stripeSecretKey);
  const quote = await seedDynSliceQuote(request);
  offerQuotes.set(offer, quote);
  await page.goto(shellUrl(quote.host, quote.slug));
  await loadPaymentPack(page);
  return offer;
}

const offerQuotes = new WeakMap<SeededProductOffer, Awaited<ReturnType<typeof seedDynSliceQuote>>>();

// A price list applies only with L8's offer ticket. Obtain it as a visitor does: from the offer
// route of a quote whose Checkout references the offer (amendment authorized by the conductor).
async function offerTicket(page: Page, offer: SeededProductOffer, priceListId: string) {
  const quote = offerQuotes.get(offer);
  expect(quote, "quote opened for this offer").toBeDefined();
  await attachCheckout(page.request, quote!, { offer: offer.id });
  const answer = await page.evaluate(async payload => {
    const res = await fetch("/lg/dyn/l8/offer", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    return { status: res.status, body: res.ok ? await res.json() as { ticket: string; price_lists: { id: string }[] } : null };
  }, { quote: quote!.quotePublicId, source: { offer: offer.id }, visitor: randomUUID() });
  expect(answer.status, "offer route answer").toBe(200);
  expect(answer.body!.price_lists.map(list => list.id), "ticketed price lists").toContain(priceListId);
  return answer.body!.ticket;
}

async function mount(page: Page, offer: SeededProductOffer, selection: Selection = {}) {
  const { planId = offer.primaryId, mode = "buy", priceListId, cachedUserId = L10_PROFILE.id } = selection;
  const ticket = priceListId ? await offerTicket(page, offer, priceListId) : selection.ticket;
  const req: MountRequest & { ticket?: string } = {
    offerId: offer.id, planId, mode, ...(priceListId && { priceListId }), ...(ticket && { ticket }),
  };
  const section = page.locator("#lg-funnel-root [data-lg-section-id]:visible").first();
  await expect(section).toBeVisible();
  await section.evaluate((section, args) => {
    window.__LG_DYN_ACCOUNT__ = args.account;
    window[args.adsGlobal] = args.adIds;
    const values = window[args.readyGlobal] ??= {};
    if (args.predictedRef) values[args.predictedRef] = args.predictedValue;

    document.querySelector("[data-l10-host]")?.remove();
    const host = document.createElement("div");
    host.setAttribute("data-l10-host", "");
    section.append(host);
    const result: Result = {};
    window.__L10_RESULT__ = result;
    const start = window.__L10_EVENTS__.length;
    window.__LG_DYN__.payment!.mount(host, args.req, {
      success(value) {
        result.success = value;
        result.momentsAtSuccess = window.__L10_EVENTS__.slice(start);
      },
      fail(reason) { result.fail = reason; },
    });
  }, {
    req, account: { accessToken: L10_ACCOUNT_TOKEN, userId: cachedUserId, email: L10_PROFILE.email },
    readyGlobal: DYN_READY_GLOBAL, adsGlobal: DYN_ADS_GLOBAL, adIds,
    predictedRef: offer.payment_settings.predicted_value_var, predictedValue: L10_PREDICTED_VALUE,
  } as const);
  return page.locator("[data-l10-host]");
}

function payButton(host: Locator) {
  // The wallet lives in the fake Express Checkout element and has its own confirmation.
  return host.getByRole("button", { name: /^(?!.*(?:apple|google) pay).*\b(pay|buy|subscribe|purchase|confirm|checkout|continue)\b/i });
}

async function confirmed(page: Page, provider: Success["provider"] = "stripe", moment: DynMoment = "purchase") {
  await expect.poll(() => page.evaluate(() => window.__L10_RESULT__.success?.provider ?? window.__L10_RESULT__.fail),
    { message: "PaymentHost success callback for " + moment, timeout: 15_000 }).toBe(provider);
  const result = await page.evaluate(() => window.__L10_RESULT__);
  const success = result.success!;
  expect(success.transactionId).toEqual(expect.stringMatching(/\S/));
  const events = result.momentsAtSuccess!.filter(event => event.name === "purchase" || event.name === "addon_accepted");
  expect(events.map(event => [event.name, event.props.transaction_id])).toEqual([[moment, success.transactionId]]);
  return { success, props: events[0]!.props };
}

async function buy(page: Page, offer: SeededProductOffer, selection: Omit<Selection, "mode"> = {}) {
  const host = await mount(page, offer, selection);
  await expect(host.locator('.__PrivateStripeElement[data-l10-element="payment"]')).toBeVisible();
  await payButton(host).click();
  return confirmed(page);
}

async function acceptStripeAddon(
  page: Page, request: APIRequestContext, offer: SeededProductOffer, route: "special" | "feature_unlock",
) {
  const before = await page.evaluate(() => [...(window.__L10_ELEMENT_MOUNTS__ ?? [])]);
  const special = route === "special";
  const path = special ? "/app/stripe/subscription/special" : "/app/stripe/payment/feature-unlock";
  const [, host] = await Promise.all([
    page.waitForRequest(req => req.method() === "POST" && req.url() === L10_MOCK_BASE + path),
    mount(page, offer, { planId: special ? offer.specialId : offer.featureId, mode: "one_tap" }),
  ]);
  await confirmed(page, "stripe", "addon_accepted");
  await expect(host.locator(".__PrivateStripeElement")).toHaveCount(0);
  expect(await page.evaluate(() => window.__L10_ELEMENT_MOUNTS__)).toEqual(before);
  const post = onePost(await recorded(request), path);
  expect(post.body.planId).toBe(L10_PLANS[route]._id);
  expect(post.body).not.toHaveProperty("paymentMethodId");
  expect(post.headers.authorization).toBeTruthy();
  expect(post.headers["x-idempotency-key"]).toEqual(expect.stringMatching(/\S/));
  return post.headers["x-idempotency-key"];
}

type LabelBranch = "weekly sale" | "four-week intro";

async function labelPurchase(page: Page, request: APIRequestContext, row: string, branch: LabelBranch) {
  const offer = await openPayment(page, request, { row });
  // A stale browser user ID makes the authenticated profile's contribution observable on Stripe.
  const cachedUserId = "0".repeat(24);
  const selection = branch === "weekly sale" ? { planId: offer.primaryId, priceListId: offer.saleId } : { planId: offer.renewalId };
  await buy(page, offer, { ...selection, cachedUserId });
  const requests = await recorded(request);
  const create = onePost(requests, stripeCreates);
  return { offer, create, labels: metadata(create), requests, host: new URL(page.url()).hostname, branch };
}

type LabelPurchase = Awaited<ReturnType<typeof labelPurchase>>;

function assertSubscriptionLabels({ offer, create, labels, requests, branch }: LabelPurchase) {
  const fixed = offer.label_settings.static;
  const weekly = branch === "weekly sale";
  expect(labels).toMatchObject({
    userId: expect.stringMatching(/\S/), planId: weekly ? L10_PLANS.primary._id : L10_PLANS.renewal._id,
    category: "primary", origin: fixed.origin, funnel_source: fixed.funnel_source, site_host: expect.stringMatching(/\S/),
    ab_variant: expect.stringMatching(/^(control|twelve_default|unset)$/),
    plan_type: weekly ? "1_week_trial" : "4_week", pwAttemptId: expect.stringMatching(/\S/),
    card_funding: "credit", fbp: adIds.fbp, fbc: adIds.fbc, ttclid: adIds.first.click_ids.ttclid,
    tiktok_event_id: fixed.tiktok_event_id, pinterest_event_id: fixed.pinterest_event_id, ...utm,
  });
  if (weekly) {
    expect(labels.transitions_to).toBe(L10_PLANS.renewal._id);
    expect(labels.applied_coupon_id).toEqual(expect.stringMatching(/\S/));
    expect(labels.applied_coupon_id).toBe(create.body["discounts[0][coupon]"]);
  } else {
    expect(labels).toMatchObject({
      is_first_time: "true", first_charge: String(L10_PLANS.renewal.firstChargePrice), regular_price: String(L10_PLANS.renewal.price),
    });
  }
  const pi = onePost(requests, "/stripe/v1/payment_intents/pi_test");
  expect(pi.body).toEqual({
    "metadata[ab_variant]": labels.ab_variant,
    "metadata[funnel_source]": fixed.funnel_source,
    "metadata[site_host]": labels.site_host,
  });
}

function assertBuyerLabels({ labels, host, requests }: LabelPurchase) {
  expect(requests.some(req => req.method === "GET" && req.path === "/app/users/profile")).toBe(true);
  expect(labels.userId).toBe(L10_PROFILE.id);
  expect(labels.site_host).toBe(host);
}

test("CO-08 PayPro return outcomes", async ({ request }) => {
  const quote = await seedDynSliceQuote(request);
  const url = new URL(shellUrl(quote.host, quote.slug));
  const outcomes = new Map([
    ["Processed", "completed"], ["Declined", "declined"], ["Waiting", "waiting"], ["Review", "review"], ["Unrecognised", "unknown"],
  ]);
  for (const [status, outcome] of outcomes) {
    const res = await request.post("/lg/dyn/pay/paypro/return", {
      headers: { Host: url.host, Cookie: "lg_pp_ret=" + url.pathname },
      form: { ORDER_STATUS: status }, maxRedirects: 0,
    });
    expect(res.status(), status).toBe(303);
    const location = res.headers().location;
    expect(location, status).toBeTruthy();
    expect(new URL(location!, url).href, status).toBe(url.href + "?lg_pp_return=1&outcome=" + outcome);
  }
});

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  const size = " (" + viewport.width + "×" + viewport.height + ")";
  // Together the two creates cover the mutually exclusive transition/coupon and intro labels.
  const labelBranch: LabelBranch = viewport.width === 375 ? "weekly sale" : "four-week intro";

  test.describe(() => {
    test.use({ viewport });
    test.describe.configure({ timeout: 90_000 });
    test.beforeEach(async ({ page }) => {
      await installStripeStub(page, mock);
      // Listen before any pack executes, including on the document returned by the bank.
      await page.addInitScript(() => {
        window.__L10_EVENTS__ = [];
        window.__L10_RESULT__ = {};
        window.__L10_FAKE_OUTCOME__ = "succeeded";
        window.__L10_PAYMENT_READY__ = false;
        window.addEventListener("lg-dyn-payment-ready", () => {
          window.__L10_PAYMENT_READY__ = typeof window.__LG_DYN__?.payment?.mount === "function";
        });
        const record = (event: Event) => {
          window.__L10_EVENTS__.push({ name: event.type as DynMoment, props: (event as CustomEvent).detail });
        };
        window.addEventListener("purchase", record);
        window.addEventListener("addon_accepted", record);
        window.addEventListener("payment_failed", record);
        window.addEventListener("payment_retried", record);
      });
    });

    test("CO-04 buy: card payment succeeds and returns the transaction" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "CO-04 buy" });
      const { success } = await buy(page, offer, { priceListId: offer.saleId });
      const paidCents = mock.paidInvoiceCents();
      expect(paidCents).toBeGreaterThan(0);
      expect(success.amount).toBe(paidCents! / 100);
    });

    test("CO-04 one-tap add-on charges the saved card with no card form" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "CO-04 one-tap" });
      await buy(page, offer);
      await acceptStripeAddon(page, request, offer, "special");
    });

    test("CO-08 decline shows a clear retry, retry succeeds" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "CO-08 decline" });
      const host = await mount(page, offer);
      await page.evaluate(() => { window.__L10_FAKE_OUTCOME__ = "card_declined"; });
      const pay = payButton(host);
      await pay.click();
      const error = host.getByRole("alert");
      await expect(error).toBeVisible();
      await expect(error).toContainText(/\b(declined|try again|another card)\b/i);
      await expect(error).not.toContainText(/card_declined|generic_decline/);
      const retry = host.getByRole("button", { name: /try again|retry/i });
      await expect(retry).toBeVisible();
      expect(await page.evaluate(() => window.__L10_EVENTS__.map(ev => ev.name))).toEqual(["payment_failed"]);
      await page.evaluate(() => { window.__L10_FAKE_OUTCOME__ = "succeeded"; });
      let submitting = false;
      page.on("request", req => {
        if (req.method() === "POST" && ["/lg/dyn/pay/stripe/intent", finalizePath].includes(new URL(req.url()).pathname)) submitting = true;
      });
      await retry.click();
      // Retry can submit directly or reopen the card form for another confirmation.
      await expect.poll(async () => submitting || (await pay.isVisible() && await pay.isEnabled())).toBe(true);
      if (!submitting) await pay.click();
      await confirmed(page);
      expect(await page.evaluate(() => window.__L10_EVENTS__.map(ev => ev.name))).toEqual([
        "payment_failed", "payment_retried", "purchase",
      ]);
    });

    test("CO-08 bank check (3DS) returns and completes" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "CO-08 bank check" });
      const quoteUrl = new URL(page.url());
      const starts: string[] = [];
      const finishes: { attempt_id: string; subscription_id: string }[] = [];
      page.on("request", req => {
        if (req.method() !== "POST") return;
        const path = new URL(req.url()).pathname;
        if (path === "/lg/dyn/pay/stripe/intent") starts.push(req.postDataJSON().attempt_id);
        if (path === finalizePath) {
          const { attempt_id, subscription_id } = req.postDataJSON();
          finishes.push({ attempt_id, subscription_id });
        }
      });
      const host = await mount(page, offer);
      await page.evaluate(() => { window.__L10_FAKE_OUTCOME__ = "requires_action"; });
      await Promise.all([
        page.waitForURL(url => url.origin === quoteUrl.origin && url.pathname === quoteUrl.pathname &&
          url.searchParams.get("lg_pay_return") === "1" && url.searchParams.get("payment_intent") === "pi_test" &&
          !!url.searchParams.get("payment_intent_client_secret") &&
          url.searchParams.get("redirect_status") === "succeeded"),
        payButton(host).click(),
      ]);
      expect(starts).toEqual([expect.stringMatching(/\S/)]);
      expect(finishes).toHaveLength(0);
      await loadPaymentPack(page);
      await mount(page, offer);
      const { success } = await confirmed(page);
      expect(starts).toHaveLength(1);
      expect(finishes).toEqual([{ attempt_id: starts[0], subscription_id: success.transactionId }]);
    });

    test("CO-02-a labels on the created subscription" + size, async ({ page, request }) => {
      assertSubscriptionLabels(await labelPurchase(page, request, "CO-02-a", labelBranch));
    });

    test("DA-08 purchase labels reach the provider object" + size, async ({ page, request }) => {
      assertBuyerLabels(await labelPurchase(page, request, "DA-08", labelBranch));
    });

    test("CO-11 ltv13 labels and predicted value" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "CO-11", ltv: true });
      let beforeFinalize: MockRequest[] | undefined;
      await page.route("**" + finalizePath, async route => {
        beforeFinalize = await recorded(request);
        await route.continue();
      });
      const { success, props } = await buy(page, offer);
      expect(props.predicted_value).toBe(L10_PREDICTED_VALUE);
      expect(props.predicted_value).not.toBe(success.amount);

      const ltvKeys = (req: MockRequest) => Object.keys(metadata(req)).filter(key => key.startsWith("ltv13_")).sort();
      expect(beforeFinalize, "checkout reached finalize").toBeDefined();
      expect(ltvKeys(onePost(beforeFinalize!, stripeCreates))).toEqual([]);
      expect(beforeFinalize!.filter(req => req.method === "POST").flatMap(ltvKeys)).toEqual([]);
      const publication = new URL(offer.payment_settings.ltv.url!);
      await expect(async () => {
        const requests = await recorded(request);
        expect(requests.some(req => req.method === "GET" && req.path === publication.pathname &&
          req.query.fixture === publication.searchParams.get("fixture"))).toBe(true);
        const updates = requests.slice(beforeFinalize!.length).filter(req =>
          req.method === "POST" && req.path === stripeCreates + "/" + success.transactionId && ltvKeys(req).length > 0);
        expect(updates.length).toBe(1);
        expect(ltvKeys(updates[0]!)).toEqual([
          "ltv13_currency", "ltv13_deduction_rate", "ltv13_future_cash_usd", "ltv13_fx_rate_to_usd",
          "ltv13_model", "ltv13_value", "ltv13_version",
        ]);
        const stamp = metadata(updates[0]!);
        expect(stamp.ltv13_version).toBe(L10_LTV_VERSION);
        expect(Number(stamp.ltv13_value)).toBeGreaterThan(0);
      }).toPass({ timeout: 10_000 });
    });

    test("SP-04 no payment script on a plain quote or before checkout" + size, async ({ page, request }) => {
      const providerHosts: string[] = [];
      page.on("request", req => {
        const host = new URL(req.url()).hostname;
        if (host === "js.stripe.com" || host === "store.payproglobal.com") providerHosts.push(host);
      });
      const plain = await seedPlainQuote(request);
      await page.goto(shellUrl(plain.host, plain.slug));
      await ready(page);
      expect(providerHosts).toEqual([]);
      const offer = await openPayment(page, request, { row: "SP-04" });
      expect(providerHosts).toEqual([]);
      const host = await mount(page, offer);
      await expect(host.locator('.__PrivateStripeElement[data-l10-element="payment"]')).toBeVisible();
      await expect(payButton(host)).toBeEnabled();
      expect(providerHosts).toEqual(["js.stripe.com"]);
    });

    test("DC-01 the CMS creates the subscription on the offer's own Stripe connection" + size, async ({ page, request }) => {
      const offer = await openPayment(page, request, { row: "DC-01" });
      const host = await mount(page, offer);
      await host.getByRole("button", { name: "Apple Pay", exact: true }).click();
      await confirmed(page);
      const create = onePost(await recorded(request), stripeCreates);
      expect(create.stripeAuthorizationMatches).toBe(true);
    });

    test("DC-02 add-ons go through the app account system" + size, async ({ page, request }) => {
      const stripe = await openPayment(page, request, { row: "DC-02 Stripe" });
      await buy(page, stripe);
      const specialKey = await acceptStripeAddon(page, request, stripe, "special");
      const featureKey = await acceptStripeAddon(page, request, stripe, "feature_unlock");
      expect(featureKey).not.toBe(specialKey);

      // Use a fresh buyer for the PayPro arm. A primary purchase is part of the duplicate guard.
      expect((await request.post(L10_MOCK_BASE + "/__reset")).ok()).toBe(true);
      const paypro = await openPayment(page, request, { row: "DC-02 PayPro", provider: "paypro" });
      const mints: { kind: string; product_id: string; attempt_id: string; ok: boolean }[] = [];
      page.on("response", res => {
        const req = res.request();
        if (req.method() === "POST" && new URL(res.url()).pathname === payproMint) {
          const { kind, product_id, attempt_id } = req.postDataJSON();
          mints.push({ kind, product_id, attempt_id, ok: res.ok() });
        }
      });
      const ticket = await offerTicket(page, paypro, paypro.saleId);
      const primary = await mount(page, paypro, { ticket });
      await payButton(primary).click();
      const frameSelector = 'iframe[src^="https://store.payproglobal.com/"]';
      const checkout = page.frameLocator("[data-l10-host] " + frameSelector);
      const primaryAttempt = await primary.locator(frameSelector).evaluate(frame =>
        new URL(frame.getAttribute("src")!).searchParams.get("x-attemptId"));
      expect(primaryAttempt).toEqual(expect.stringMatching(/\S/));
      await checkout.getByRole("button", { name: "Pay with PayPro" }).click();
      await confirmed(page, "paypro");
      const addon = await mount(page, paypro, { planId: paypro.specialId, mode: "one_tap", ticket });
      await expect(checkout.getByRole("button", { name: "Pay with PayPro" })).toBeVisible();
      expect(mints).toEqual([
        { kind: "primary", product_id: paypro.primaryId, attempt_id: expect.stringMatching(/\S/), ok: true },
        { kind: "upsell", product_id: paypro.specialId, attempt_id: expect.stringMatching(/\S/), ok: true },
      ]);
      expect(mints[1]!.attempt_id).not.toBe(mints[0]!.attempt_id);
      const handoff = await addon.locator(frameSelector).evaluate(frame => {
        const params = new URL(frame.getAttribute("src")!).searchParams;
        return { kind: params.get("x-kind"), plan: params.get("x-planId"), attempt: params.get("x-attemptId") };
      });
      expect(handoff).toEqual({ kind: "upsell", plan: L10_PLANS.special._id, attempt: expect.stringMatching(/\S/) });
      expect(handoff.attempt).not.toBe(primaryAttempt);
    });

    test("CO-02 parity parent precondition" + size, async ({ page, request }) => {
      const purchase = await labelPurchase(page, request, "CO-02", labelBranch);
      assertSubscriptionLabels(purchase);
      assertBuyerLabels(purchase);
    });

    test("DN-03 Apple Pay domain file is served only on enabled sites" + size, async ({ page, request }) => {
      const tag = randomUUID();
      const enabled = "apple-" + tag + ".e2e.test";
      const disabled = "peer-" + tag + ".e2e.test";
      await seedActiveSite(request, enabled, enabled);
      await seedActiveSite(request, disabled, disabled);
      const siteFiles = "/api/admin/leadgen/dyn/l10/site-files";
      const previous = await json<{ body: string; sites: { siteId: string; enabled: boolean }[] }>(
        await request.get(siteFiles), "read enabled Apple Pay domains",
      );
      const previousIds = previous.sites.filter(site => site.enabled).map(site => site.siteId);
      // The editor saves one file for all selected sites. Preserve any existing association.
      const fileText = previousIds.length ? previous.body : "L10 domain association\n" + tag + "\nend of file";
      await page.goto("/admin/leadgen/dyn/l10/apple-pay");
      await page.getByRole("checkbox", { name: "Serve on " + enabled, exact: true }).check();
      await expect(page.getByRole("checkbox", { name: "Serve on " + disabled, exact: true })).not.toBeChecked();
      await page.getByLabel("File text from Stripe").fill(fileText);
      const [save] = await Promise.all([
        page.waitForResponse(res => res.request().method() === "PUT" && new URL(res.url()).pathname === siteFiles),
        page.getByRole("button", { name: "Save", exact: true }).click(),
      ]);
      expect(save.ok()).toBe(true);
      try {
        const enabledFile = await page.goto(new URL(associationPath, shellUrl(enabled, "")).href);
        expect(enabledFile?.status()).toBe(200);
        expect(enabledFile!.headers()["content-type"]?.split(";")[0]?.trim()).toBe("text/plain");
        expect(await enabledFile!.body()).toEqual(Buffer.from(fileText, "utf8"));
        const disabledFile = await page.goto(new URL(associationPath, shellUrl(disabled, "")).href);
        expect(disabledFile?.status()).toBe(404);
      } finally {
        const restore = await request.put(siteFiles, { data: { body: fileText, site_ids: previousIds } });
        expect(restore.ok(), "restore original Apple Pay domain selection").toBe(true);
      }
    });
  });
}

