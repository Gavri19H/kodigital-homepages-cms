import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { assignTheme, goalAnswers, makeSection, seedJourney, textSection } from "./dyn-l9-seed";
import { installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PLANS, L10_PROFILE, startL10Mock } from "./dyn-l10-mock";
import { seedProductOffer } from "./dyn-l10-seed";
import { installPixelStubs, startPartnerMock } from "./dyn-l11-mock";
import { IPHONE_UA, json, LG_API, ORIGIN, PORT, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", trace: "off", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
test.describe.configure({ timeout: 120_000 });

let payments: Awaited<ReturnType<typeof startL10Mock>>;
let partners: Awaited<ReturnType<typeof startPartnerMock>>;
const specialUrl = L10_MOCK_BASE + "/app/stripe/subscription/special";
const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};

// The browser stub covers Stripe.js. The Worker's Stripe client must also point at the stand-in.
function workerUsesStandIn(pid: string): boolean {
  while (/^\d+$/.test(pid) && pid !== "0" && pid !== "1") {
    const line = execFileSync("ps", ["-ww", "-p", pid, "-o", "ppid=", "-o", "command="], { encoding: "utf8" }).trim();
    const [parent, ...args] = line.split(/\s+/);
    if (args.includes("dev") && args.some(arg => arg.split("/").includes("wrangler") || arg.endsWith("/wrangler.js"))) {
      const bindings = args.map((arg, i) => args[i - 1] === "--var" ? arg : arg.startsWith("--var=") ? arg.slice(6) : "")
        .filter(value => value.startsWith("DYN_STRIPE_API_BASE:"));
      return !args.some(arg => ["--remote", "--remote=true", "-r"].includes(arg)) &&
        bindings.length === 1 && bindings[0] === "DYN_STRIPE_API_BASE:" + L10_MOCK_BASE + "/stripe";
    }
    if (!parent || parent === pid) break;
    pid = parent;
  }
  return false;
}

test.beforeAll(async () => {
  const listeners = execFileSync("lsof", ["-nP", "-t", "-iTCP:" + PORT, "-sTCP:LISTEN"], { encoding: "utf8" }).trim().split(/\s+/);
  expect(listeners.every(workerUsesStandIn), "The local Worker's Stripe binding must target the L10 stand-in").toBe(true);
  payments = await startL10Mock();
  partners = await startPartnerMock();
});
test.afterAll(async () => { await Promise.all([payments?.close(), partners?.close()]); });

async function seedCheckout(request: APIRequestContext, provider: "paypro" | "stripe", scheme: keyof typeof palettes) {
  const stripe = await seedProductOffer(request, { row: "B9", provider: "stripe" });
  const main = provider === "stripe" ? stripe : await seedProductOffer(request, { row: "B9", provider });
  const checkout = await makeSection(request, "Membership", [{
    type: "Checkout", question_id: "b9_primary", props: { source: { offer: main.id }, mode: "buy" },
  }]);
  // A separately configured Stripe add-on exercises the existing app charge after either primary.
  const addon = await makeSection(request, "Add coaching", [{
    type: "Checkout", question_id: "b9_addon", props: { source: { offer: stripe.id }, mode: "one_tap", texts: { skip: "Skip" } },
  }]);
  const done = await textSection(request, "Membership details");
  const journey = await seedJourney(request, [checkout, addon, done]);
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "B9 " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#315D69", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the checkout theme");
  await assignTheme(request, journey, item.id);
  const link = await json<{ url: string }>(await request.post(LG_API + "/dyn/l8/test-link", {
    data: { quote: journey.quoteId, site: journey.siteId, mark: true },
  }), "mint the signed test visit");
  const url = new URL(link.url);
  expect(url.hostname).toBe(journey.host);
  expect(url.pathname).toBe("/lg/" + journey.slug);
  expect(url.searchParams.has("lg_test")).toBe(true);
  return { stripe, checkout, addon, done, journey, url: shellUrl(journey.host, journey.slug, url.search) };
}

// Give the add-on its own declining stand-in intent after the primary has settled.
async function declineCoaching(page: Page, request: APIRequestContext, fixtureKey: string) {
  const intent = await json<{ client_secret: string }>(await request.post(L10_MOCK_BASE + "/stripe/v1/payment_intents", {
    headers: { Authorization: "Bearer " + fixtureKey }, form: { amount: L10_PLANS.special.price, customer: "cus_test" },
  }), "create a stand-in intent for coaching");
  await page.route(specialUrl, route => {
    if (route.request().method() !== "POST") return route.fallback();
    const reply = payments.browserIntent("decline", intent.client_secret);
    return route.fulfill({ status: 402, headers: { "access-control-allow-origin": "*" }, json: { success: false, ...reply } });
  });
}

for (const provider of ["paypro", "stripe"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(provider + " membership with a " + scheme + " theme", () => {
      let seeded: Awaited<ReturnType<typeof seedCheckout>>;
      test.beforeAll(async ({ request }) => { seeded = await seedCheckout(request, provider, scheme); });
      for (const width of [390, 1280]) {
        test.describe(width + "px", () => {
          test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
            userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
          test("Add to my plan explains the failed charge and Skip continues", async ({ page, request }) => {
            const { stripe, checkout, addon, done, journey, url } = seeded;
            expect((await request.post(L10_MOCK_BASE + "/__reset")).ok()).toBe(true);
            payments.expectStripeKey(stripe.stripeSecretKey);
            await installStripeStub(page, payments);
            await installPixelStubs(page);
            await page.addInitScript(account => {
              if (window === window.top) Object.assign(window, { __LG_DYN_ACCOUNT__: account });
            }, { userId: L10_PROFILE.id, email: L10_PROFILE.email, accessToken: L10_ACCOUNT_TOKEN });
            expect((await page.goto(url))?.ok()).toBe(true);
            await ready(page);
            expect(await page.evaluate(token => !!token && sessionStorage.getItem("lgd:test") === token,
              new URL(url).searchParams.get("lg_test"))).toBe(true);
            const screen = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
            const first = screen(journey.first.public_id);
            await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
            await first.locator("[data-lg-continue]").click();
            const primary = screen(checkout.public_id);
            if (provider === "paypro") {
              const [mint] = await Promise.all([
                page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/dyn/pay/paypro/mint"),
                primary.locator('button[data-lg-pay-confirm="true"]').click(),
              ]);
              expect(mint.status(), "PayPro primary mint in an eligible local region").toBe(200);
              await primary.frameLocator('iframe[src^="https://store.payproglobal.com/"]')
                .getByRole("button", { name: "Pay with PayPro" }).click();
            } else {
              await expect(primary.locator('[data-l10-element="payment"]')).toBeVisible();
              await primary.locator('button[data-lg-pay-confirm="true"]').click();
            }
            const offer = screen(addon.public_id);
            await expect(offer).toBeVisible();
            expect(await page.evaluate(id => JSON.parse(sessionStorage.getItem("lg-dyn-pay:" + id) ?? "null"), journey.quoteId))
              .toMatchObject({ succeeded: true, paymentMethod: provider === "paypro" ? "paypro" : "card" });
            await expect.poll(() => offer.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
              .toBe(palettes[scheme].page_bg);
            if (provider === "stripe") {
              expect(payments.paidInvoiceCents()).toBeGreaterThan(0);
              await declineCoaching(page, request, stripe.stripeSecretKey);
            }
            const [response] = await Promise.all([
              page.waitForResponse(r => r.url() === specialUrl && r.request().method() === "POST"),
              offer.getByRole("button", { name: "Add to my plan", exact: true }).click(),
            ]);
            expect(response.status()).toBe(402);
            expect(response.request().postDataJSON()).toMatchObject({ planId: L10_PLANS.special._id });
            const alert = offer.getByRole("alert");
            await expect(alert).toBeVisible();
            if (provider === "paypro") {
              expect(await response.json()).toEqual({ success: false, message: "No saved card." });
              await expect(alert).toHaveText("We couldn't charge this add-on because no card is saved. No purchase was made. Please continue with the skip button.");
            } else {
              expect(await response.json()).toMatchObject({ error: { type: "card_error", code: "card_declined" } });
              await expect(alert).toHaveText("Your payment was declined. Please try again.");
            }
            await offer.getByRole("button", { name: "Skip", exact: true }).click();
            await expect(screen(done.public_id)).toBeVisible();
          });
        });
      }
    });
  }
}
