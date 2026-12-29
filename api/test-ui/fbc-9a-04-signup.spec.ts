import { randomUUID } from "node:crypto";
import { test } from "./payment-gate";
import { expect, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { DEFAULT_OFFER_SETTINGS, type OfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "./dyn-l8-seed";
import { assignTheme, goalAnswers, makeSection, seedJourney, textSection } from "./dyn-l9-seed";
import { installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PLANS, startL10Mock } from "./dyn-l10-mock";
import { MOCK_URL, startPartnerMock } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, field } from "./dyn-l11-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", trace: "off", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
test.describe.configure({ timeout: 60_000 });

const registerUrl = MOCK_URL + "/app/auth/register";
const statusUrl = L10_MOCK_BASE + "/app/stripe/subscription/status";
const email = "signup-proof@example.test";
const failedMessage = "Registration failed. Please try again.";
const themes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
let payments: Awaited<ReturnType<typeof startL10Mock>>;
let accounts: Awaited<ReturnType<typeof startPartnerMock>>;

test.beforeAll(async () => {
  payments = await startL10Mock();
  accounts = await startPartnerMock();
});
test.afterAll(async () => { await Promise.all([payments?.close(), accounts?.close()]); });
test.beforeEach(async ({ page, request }) => {
  expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
  await installStripeStub(page, payments);
});

async function seed(request: APIRequestContext, scheme: keyof typeof themes) {
  // This offer prices from its single CMS row. Only the publishable fixture key is needed to mount the card.
  const plan = L10_PLANS.renewal;
  const doc = {
    name: "Sign-up proof " + randomUUID(), provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: plan.name, kind: "subscription", addon: false, app_plan_id: plan._id,
      regular_cents: plan.price, interval: { unit: "week", count: 4 }, provider_ref: plan.stripePriceId, labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: DEFAULT_OFFER_SETTINGS,
    payment_settings: { identity: "app_account", plan_source: "offer", app_api_base: L10_MOCK_BASE + "/app" },
  } satisfies OfferDoc;
  const offer = await createProductOffer(request, doc);
  expect((await request.put(LG_API + "/dyn/vault/product_offer/" + offer.id + "/stripe_publishable_key", {
    data: { value: "pk_test_" + randomUUID().replace(/-/g, "") },
  })).status()).toBe(204);
  const contact = await makeSection(request, "Your email", [{
    type: "EmailInputQuestion", question_id: "contact", question_key: "contact", internal_field: "member_mail",
    required: true, props: { label: "Email address" },
  }]);
  const checkout = await makeSection(request, "Your membership", [{
    type: "Checkout", question_id: "membership", props: { source: { offer: offer.id }, mode: "buy" },
  }]);
  const journey = await seedJourney(request, [contact, checkout, await textSection(request, "Membership details")]);
  const account = connector("app_account");
  const connectors = area([account], { email_given: [
    cell(account, "register", [field("email", "ready:m_email")], { op: "register" }),
  ] });
  expect((await request.put(connectorsPath({ quotePublicId: journey.quoteId }), { data: connectors })).ok()).toBe(true);
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Sign-up " + scheme + " " + journey.quoteId,
    roles: { ...themes[scheme], brand_primary: "#315D69", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create sign-up theme");
  await assignTheme(request, journey, item.id);
  const link = await json<{ url: string }>(await request.post(LG_API + "/dyn/l8/test-link", {
    data: { quote: journey.quoteId, site: journey.siteId, mark: true },
  }), "mint signed test link");
  const url = new URL(link.url);
  expect(url.hostname).toBe(journey.host);
  expect(url.pathname).toBe("/lg/" + journey.slug);
  expect(Boolean(url.searchParams.get("lg_test"))).toBe(true);
  return { journey, contact, checkout, url: shellUrl(journey.host, journey.slug, url.search), scheme };
}

async function openCheckout(page: Page, fixture: Awaited<ReturnType<typeof seed>>) {
  expect((await page.goto(fixture.url))?.ok()).toBe(true);
  await ready(page);
  expect(await page.evaluate(() => Boolean(sessionStorage.getItem("lgd:test")))).toBe(true);
  const screen = (id: string) => page.locator('[data-lg-section-id="' + id + '"]');
  const first = screen(fixture.journey.first.public_id);
  await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
  await first.locator("[data-lg-continue]").click();
  const contact = screen(fixture.contact.public_id);
  await contact.locator('input[type="email"]').fill(email);
  await contact.locator("[data-lg-continue]").click();
  const checkout = screen(fixture.checkout.public_id);
  await expect(checkout.locator('[data-l10-element="payment"]')).toBeVisible();
  await expect.poll(() => checkout.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
    .toBe(themes[fixture.scheme].page_bg);
  return { contact, checkout, pay: checkout.locator("[data-lg-pay-confirm]"), slot: contact.locator('[data-lg-error-for="member_mail"]') };
}

async function refuseOnce(request: APIRequestContext, status: number) {
  expect((await request.post(MOCK_URL + "/__fail", { data: { path_prefix: "/app/auth/register", status, count: 1 } })).status()).toBe(204);
}

// Leave the browser request intercepted until the card is visible or its register deadline expires.
async function delayRegistration(page: Page) {
  let capture!: (route: Route) => void;
  const intercepted = new Promise<Route>(resolve => { capture = resolve; });
  let first = true;
  await page.route(registerUrl, route => {
    if (!first || route.request().method() !== "POST") return route.fallback();
    first = false;
    capture(route);
  });
  return { intercepted };
}

async function checkoutRefusal(page: Page, view: Awaited<ReturnType<typeof openCheckout>>) {
  const [reply] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/dyn/pay/stripe/intent"),
    view.pay.click(),
  ]);
  expect(reply.status()).toBe(401);
  expect(await reply.json()).toMatchObject({ error: { code: "ACCOUNT_MISSING" } });
}

async function expectEmailFailure(view: Awaited<ReturnType<typeof openCheckout>>) {
  await expect(view.contact).toBeVisible();
  await expect(view.checkout).toBeHidden();
  await expect(view.slot).toBeVisible();
  await expect(view.slot).toHaveAttribute("role", "alert");
  await expect(view.slot).toHaveText(failedMessage);
  await expect(view.contact.getByText(failedMessage, { exact: true })).toHaveCount(1);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(scheme + " sign-up and checkout", () => {
    let fixture: Awaited<ReturnType<typeof seed>>;
    test.beforeAll(async ({ request }) => { fixture = await seed(request, scheme); });
    for (const width of [390, 1280]) {
      test.describe(width + "px", () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 },
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA, colorScheme: scheme });

        test("refused registration returns to the email alert and Continue registers again", async ({ page, request }) => {
          await refuseOnce(request, 503);
          const view = await openCheckout(page, fixture);
          await checkoutRefusal(page, view);
          await expectEmailFailure(view);
          const [retry] = await Promise.all([
            page.waitForResponse(r => r.url() === registerUrl && r.request().method() === "POST"),
            view.contact.locator("[data-lg-continue]").click(),
          ]);
          expect(retry.ok()).toBe(true);
          expect(retry.request().postDataJSON()).toMatchObject({ email });
          await expect(view.checkout).toBeVisible();
        });

        test("an existing account receives a sign-in link", async ({ page, request }) => {
          await refuseOnce(request, 409);
          const [reset, view] = await Promise.all([
            page.waitForResponse(r => r.url() === MOCK_URL + "/app/auth/forgot-password" && r.request().method() === "POST"),
            openCheckout(page, fixture),
          ]);
          expect(reset.ok()).toBe(true);
          expect(reset.request().postDataJSON()).toEqual({ email });
          await expect.poll(() => page.evaluate(() =>
            (window as Window & { __LG_DYN_READY__?: Record<string, unknown> }).__LG_DYN_READY__?.["ready:already_customer"])).toBe(true);
          await checkoutRefusal(page, view);
          await expect(view.checkout.getByRole("alert").filter({ hasText: /sign in/i })).toBeVisible();
          await expect(view.slot).toBeHidden();
        });

        test("the mounted card reads the pending order with the slow registration's token", async ({ page }) => {
          const { intercepted } = await delayRegistration(page);
          const bearers: (string | null)[] = [];
          await page.route(statusUrl, async route => {
            if (route.request().method() !== "GET") return route.fallback();
            bearers.push(await route.request().headerValue("authorization"));
            const response = await route.fetch({ maxRedirects: 0 });
            if (!response.ok()) return route.fulfill({ response });
            const body = await response.json();
            body.data.pendingPayproOrder = { orderId: "order-14" };
            await route.fulfill({ response, json: body });
          });
          const view = await openCheckout(page, fixture);
          const register = await intercepted;
          expect(bearers).toEqual([]);
          const response = await register.fetch({ maxRedirects: 0 });
          expect(response.ok()).toBe(true);
          const body = await response.json();
          // The independent account and payment stand-ins issue and accept different fixture tokens.
          body.data.accessToken = L10_ACCOUNT_TOKEN;
          await register.fulfill({ response, json: body });
          const hold = view.checkout.getByRole("alert").filter({ hasText: "Order order-14" });
          await expect(hold).toBeVisible();
          expect(bearers).toEqual(["Bearer " + L10_ACCOUNT_TOKEN]);
          await expect(view.pay).toHaveCount(0);
        });

        test("an unanswered registration releases checkout into the email retry at 15 seconds", async ({ page }) => {
          await page.clock.install();
          const { intercepted } = await delayRegistration(page);
          const view = await openCheckout(page, fixture);
          const pending = await intercepted;
          try {
            await view.pay.click();
            await expect(view.pay).toHaveAttribute("aria-busy", "true");
            await page.clock.fastForward(15_000);
            await expectEmailFailure(view);
          } finally {
            await pending.abort().catch(() => { /* The register deadline may already have cancelled the intercepted request. */ });
          }
        });
      });
    }
  });
}
