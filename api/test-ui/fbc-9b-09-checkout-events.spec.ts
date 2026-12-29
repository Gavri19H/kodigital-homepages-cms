import { test } from "./payment-gate";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { PIXEL_WALK, PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { goalAnswers, makeSection, plansOnly, seedJourney, textSection } from "./dyn-l9-seed";
import { installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PLANS, L10_PROFILE, startL10Mock } from "./dyn-l10-mock";
import { seedProductOffer } from "./dyn-l10-seed";
import { installPixelStubs, MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, GA4_MEASUREMENT_ID, saveKey, type Cell, type Connector, type ConnectorsArea } from "./dyn-l11-seed";
import { json, LG_API, ORIGIN, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", trace: "off", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
test.describe.configure({ timeout: 90_000 });

let payments: Awaited<ReturnType<typeof startL10Mock>>;
let partners: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => {
  payments = await startL10Mock();
  partners = await startPartnerMock();
});
test.afterAll(async () => { await Promise.all([payments?.close(), partners?.close()]); });
test.beforeEach(async ({ page, request }) => {
  for (const base of [L10_MOCK_BASE, MOCK_URL]) expect((await request.post(base + "/__reset")).ok()).toBe(true);
  await installStripeStub(page, payments);
  await installPixelStubs(page);
  // Stripe only loads its form here. Keep intent and finalize off the Worker's payment path.
  await page.route("**/lg/dyn/pay/stripe/**", route => route.abort());
  await page.addInitScript(account => {
    if (window === window.top) Object.assign(window, { __LG_DYN_ACCOUNT__: account });
  }, { accessToken: L10_ACCOUNT_TOKEN, userId: L10_PROFILE.id, email: L10_PROFILE.email });
});

function configured(conn: Connector, defaults: Omit<Cell, "connector_id" | "key">) {
  return cell(conn, defaults.event, defaults.fields, defaults);
}

async function visitCheckout(page: Page, request: APIRequestContext, provider: "stripe" | "paypro", plan: ConnectorsArea) {
  const offer = await seedProductOffer(request, { provider, row: "L9b-09" });
  const source = { offer: offer.id };
  const plans = await makeSection(request, "Choose a plan", [
    { type: "Checkout", question_id: "plan_choice", props: { source, mode: "buy", show: plansOnly } },
  ]);
  const pay = await makeSection(request, "Payment", [{ type: "Checkout", question_id: "payment", props: {
    source, mode: "buy", show: { plans: false, summary: true, payment: true, guarantee: false },
  } }]);
  const done = await textSection(request, "Membership confirmed");
  const journey = await seedJourney(request, [plans, pay, done]);
  if (plan.connectors.some(c => c.preset === "ga4_server")) {
    await json(await request.put(LG_API + "/quotes/" + journey.quoteId + "/activation/" + journey.siteId, { data: {
      enabled: true, slug: journey.slug, settings_overrides_json: { ga4_measurement_id: GA4_MEASUREMENT_ID },
    } }), "publish the local site measurement ID");
  }
  await json(await request.put(connectorsPath({ quotePublicId: journey.quoteId }), { data: plan }), "save the checkout event cells");
  for (const conn of plan.connectors.filter(c => c.preset === "amplitude")) await saveKey(request, conn.id, "api_key", "local-fixture");

  const posts: { envelope: DynEventEnvelope; cells: string[] }[] = [];
  page.on("request", req => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/lg/dyn/events") posts.push(req.postDataJSON());
  });
  const screen = (id: string) => page.locator('[data-lg-section-id="' + id + '"]');
  await page.goto(shellUrl(journey.host, journey.slug));
  await ready(page);
  const first = screen(journey.first.public_id);
  await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
  await first.locator("[data-lg-continue]").click();
  const picker = screen(plans.public_id);
  await picker.locator("[data-l9-plan]").filter({ hasText: L10_PLANS.renewal.name }).click();
  await picker.locator("[data-lg-continue]").click();
  await expect(screen(pay.public_id)).toBeVisible();
  return { offer, pay: screen(pay.public_id), done: screen(done.public_id), posts };
}

async function journal(request: APIRequestContext) {
  return json<MockRequest[]>(await request.get(MOCK_URL + "/__requests"), "read local partner receipts");
}

async function openHostedCheckout(page: Page, pay: Locator) {
  const [mint] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/dyn/pay/paypro/mint"),
    pay.locator('button[data-lg-pay-confirm="true"]').click(),
  ]);
  expect(mint.status(), "PayPro handoff in an eligible local region").toBe(200);
  const hosted = pay.frameLocator('iframe[src^="https://store.payproglobal.com/"]').getByRole("button", { name: "Pay with PayPro" });
  await expect(hosted).toBeVisible();
  return hosted;
}

test("row 20 sends once for a failed Stripe form load and again after the visitor retries", async ({ page, request }) => {
  const amp = connector("amplitude");
  const failure = configured(amp, PRESETS.amplitude.defaultCells.payment_form_failed![0]!);
  const retry = configured(amp, PRESETS.amplitude.defaultCells.payment_retried![0]!);
  let rejectScripts = true;
  let rejected = 0;
  await page.route("https://js.stripe.com/v3/**", route => {
    if (!rejectScripts) return route.fallback();
    ++rejected;
    return route.abort("failed");
  });
  const { pay, posts } = await visitCheckout(page, request, "stripe", area([amp], {
    payment_form_failed: [failure], payment_retried: [retry],
  }));
  const again = pay.locator(".lg-dyn-pay-retry");
  for (const count of [1, 2]) {
    await expect(again).toBeVisible();
    // The paywall can also preload Stripe.js. The retry control appears only after all three loader tries.
    expect(rejected).toBeGreaterThanOrEqual(3 * count);
    const failures = () => posts.filter(p => p.envelope.moment === "payment_form_failed");
    await expect.poll(() => failures().map(p => p.cells)).toEqual(Array.from({ length: count }, () => [failure.key]));
    expect(new Set(failures().map(p => p.envelope.event_id)).size).toBe(count);
    if (count === 2) rejectScripts = false;
    await again.click();
  }
  await expect(pay.locator('[data-l10-element="payment"]')).toBeVisible();
  expect(posts.map(p => p.envelope.moment)).toEqual(["payment_form_failed", "payment_retried", "payment_form_failed", "payment_retried"]);
  await expect.poll(async () => (await journal(request)).filter(r => r.path === "/amp/2/httpapi")
    .flatMap(r => r.body.events.map((e: { event_type: string }) => e.event_type)).sort()).toEqual([
    "stripe_load_failed", "stripe_load_failed", "stripe_retry_clicked", "stripe_retry_clicked",
  ]);
});

test("P1–P4 use the displayed, selected and purchased plan in the AppLovin calls", async ({ page, request }, info) => {
  const al = connector("applovin"), amp = connector("amplitude");
  const axon = PIXEL_WALK.applovin;
  const checkout = axon.checkout_opened![0]!;
  // The item name is optional in a saved cell. This checkout still supplies its plan type.
  const checkoutCell = cell(al, checkout.event, checkout.fields.filter(f => f.name !== "items[0].item_name"), checkout);
  // The stand-in's new account has exactly one hosted order. Expose its acquisition decision on the real status read.
  await page.route(L10_MOCK_BASE + "/app/stripe/subscription/status*", async route => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const status = await response.json();
    if (status.data?.primarySubscription?.provider === "payproglobal") status.data.firstAcquisition = "first";
    await route.fulfill({ response, json: status });
  });
  const { offer, pay, done, posts } = await visitCheckout(page, request, "paypro", area([al, amp], {
    paywall_seen: [configured(al, axon.paywall_seen![0]!), configured(amp, PRESETS.amplitude.defaultCells.paywall_seen![0]!)],
    plan_picked: [configured(al, axon.plan_picked![0]!)],
    checkout_opened: [checkoutCell, configured(amp, PRESETS.amplitude.defaultCells.checkout_opened![0]!)],
    purchase: [configured(al, axon.purchase![0]!), configured(amp, PRESETS.amplitude.defaultCells.purchase![0]!)],
  }));
  await (await openHostedCheckout(page, pay)).click();
  await expect(done).toBeVisible();
  const axonCalls = async (): Promise<[string, string, { items: { item_id: string; item_name?: string }[]; transaction_id?: string }][]> =>
    (await journal(request)).filter(r => r.path === "/pixel/applovin").map(r => JSON.parse(r.query.args!));
  await expect.poll(async () => (await axonCalls()).map(call => call[1]).sort()).toEqual(["add_to_cart", "begin_checkout", "purchase", "view_item"]);
  const payload = new Map((await axonCalls()).map(([, event, body]) => [event, body]));
  await info.attach("Event-map P1–P4, rows 13 and 15", { contentType: "application/json", body: JSON.stringify({
    cells: posts.map(({ envelope, cells }) => ({ moment: envelope.moment, id: envelope.event_id, planType: envelope.props.plan_type, cells })),
    axon: Array.from(payload, ([event, body]) => ({ event, items: body.items, transactionId: body.transaction_id })),
  }, null, 2) });
  for (const event of ["add_to_cart", "begin_checkout", "purchase"]) {
    expect.soft(payload.get(event)!.items, event).toEqual([expect.objectContaining({ item_id: offer.renewalId, item_name: "4_week" })]);
  }
  const bought = posts.filter(p => p.envelope.moment === "purchase");
  expect(bought).toHaveLength(1);
  expect(bought[0]!.envelope.props).toMatchObject({ first_purchase: "first", plan_type: "4_week" });
  expect(payload.get("purchase")!.transaction_id).toBe(bought[0]!.envelope.event_id);
  // L9a-26 supplies the displayed plan type on paywall_seen for P1.
  expect.soft(payload.get("view_item")!.items, "P1 displays the catalog's initial trial").toEqual([
    expect.objectContaining({ item_id: offer.primaryId, item_name: "1_week_trial" }),
  ]);
});

test("row 14 delivers one PayPro add_payment_info to Amplitude and GA4 at hosted handoff (L9b-24)", async ({ page, request }) => {
  const amp = connector("amplitude"), ga = connector("ga4_server");
  const cells = [configured(amp, PRESETS.amplitude.defaultCells.payment_info_added![0]!),
    configured(ga, PRESETS.ga4_server.defaultCells.payment_info_added![0]!)];
  const { pay, posts } = await visitCheckout(page, request, "paypro", area([amp, ga], { payment_info_added: cells }));
  expect(posts).toHaveLength(0);
  let postsAtMint: number | undefined;
  page.on("response", response => {
    if (response.ok() && new URL(response.url()).pathname === "/lg/dyn/pay/paypro/mint") postsAtMint = posts.length;
  });
  await openHostedCheckout(page, pay);
  expect(postsAtMint, "Walk controller.ts:2190–2195 reports only at hosted handoff").toBe(0);
  await expect.poll(() => posts.length).toBe(1);
  const { envelope, cells: sent } = posts[0]!;
  expect(envelope.moment).toBe("payment_info_added");
  expect(sent).toEqual(cells.map(c => c.key));
  await expect.poll(async () => {
    const receipts = await journal(request);
    return {
      amplitude: receipts.filter(r => r.path === "/amp/2/httpapi").flatMap(r => r.body.events),
      ga4: receipts.filter(r => r.path === "/g/collect").map(r => r.query),
    };
  }).toMatchObject({
    amplitude: [{ event_type: "add_payment_info", event_properties: {
      plan_type: "4_week", currency: "USD", amount: L10_PLANS.renewal.firstChargePrice / 100, payment_method: "hosted_checkout",
    } }],
    ga4: [{ en: "add_payment_info", tid: GA4_MEASUREMENT_ID, "ep.event_id": envelope.event_id,
      "ep.plan_type": "4_week", "ep.payment_method": "hosted_checkout" }],
  });
});
