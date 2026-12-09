import { randomUUID } from "node:crypto";
import { expect, test, type Frame, type Locator, type Page, type Response, type TestInfo } from "@playwright/test";
import { ready } from "./leadgen-rework-acceptance-helpers";

// Conductor fixture: an HTTPS signed link to an Email screen, then a Checkout with
// an immediately payable Stripe test plan, PayPal and Google Pay. Register the
// sandbox domain with Stripe. Use a PayPal sandbox buyer and a dedicated Google
// test-card-suite account with only the test Visa 4242. FBC_STRIPE_TEST_STORAGE_STATE
// can supply those signed-in sessions.
// https://docs.stripe.com/payments/paypal/accept-a-payment#test-your-integration
// https://docs.stripe.com/google-pay#test-the-integration
// https://developers.google.com/pay/api/web/guides/resources/test-card-suite
const publishableKey = process.env.STRIPE_TEST_PUBLISHABLE_KEY ?? "";
const secretKey = process.env.STRIPE_TEST_SECRET_KEY ?? "";
test.skip(process.env.FBC_STRIPE_TEST !== "1" || !/^pk_test_[A-Za-z0-9]+$/.test(publishableKey) ||
  !/^sk_test_[A-Za-z0-9]+$/.test(secretKey), "Requires FBC_STRIPE_TEST=1 and both Stripe test keys.");
test.use({ channel: "chrome", headless: false, locale: "en-US", viewport: { width: 1280, height: 800 },
  storageState: process.env.FBC_STRIPE_TEST_STORAGE_STATE, trace: "off", video: "off" });
test.describe.configure({ retries: 0, timeout: 180_000 });

function signedLink(): URL {
  const value = process.env.FBC_STRIPE_TEST_URL;
  if (!value) throw new Error("Set FBC_STRIPE_TEST_URL to the signed sandbox funnel link.");
  const url = new URL(value);
  if (url.protocol !== "https:" || !/^\/lg\/[^/]+$/.test(url.pathname) || !url.searchParams.get("lg_test")) {
    throw new Error("Expected an HTTPS /lg/<slug> link with lg_test.");
  }
  return url;
}

function paymentReply(url: URL, path: string) {
  return (response: Response) => response.url() === url.origin + "/lg/dyn/pay/" + path &&
    response.request().method() === "POST" && response.ok();
}

async function openCheckout(page: Page, url: URL) {
  expect((await page.goto(url.href))?.ok()).toBe(true);
  await ready(page);
  const screen = page.locator("#lg-funnel-root [data-lg-section-id]:visible").filter({ has: page.locator('input[type="email"]') });
  const email = "fbc-" + randomUUID() + "@example.test";
  await screen.locator('input[type="email"]').fill(email);
  const isPrepare = paymentReply(url, "prepare");
  const [reply] = await Promise.all([
    // An email-identity offer prepares twice. Check the reply that supplies the mounted form.
    page.waitForResponse(async r => isPrepare(r) &&
      (r.request().postDataJSON().email === email || (await r.json()).identity === "app_account")),
    page.locator("#lg-funnel-root [data-lg-continue]:visible").click(),
  ]);
  const prepared = await reply.json();
  expect(prepared.provider).toBe("stripe");
  expect(prepared.mode).toBe("test");
  expect(prepared.publishableKey === publishableKey, "Checkout must use the supplied sandbox publishable key").toBe(true);
  expect(prepared.wallets).toMatchObject({ paypal: true, google_pay: true });
  expect(prepared.amountCents).toBeGreaterThan(0);
  expect((await reply.request().headerValue("x-lg-test")) === url.searchParams.get("lg_test")).toBe(true);
  // prepare accepted this offer ticket's signature. L8 sets t only after verifying the test link.
  const { ticket } = reply.request().postDataJSON();
  expect(JSON.parse(Buffer.from(ticket.split(".")[0], "base64url").toString()).t).toBe(true);
}

function frameTree(frame: Frame): Frame[] {
  return [frame, ...frame.childFrames().flatMap(frameTree)];
}

// Stripe can nest a payment button in the provider's own frame. Authorization can
// open in a pop-up, an embedded sheet or the original tab after a redirect.
async function findControl(frames: () => Frame[], select: (frame: Frame) => Locator | undefined, description: string) {
  let found: { frame: Frame; control: Locator } | undefined;
  await expect.poll(async () => {
    for (const frame of frames()) {
      const control = select(frame)?.filter({ visible: true }).first();
      if (control && await control.isVisible()) {
        found = { frame, control };
        return true;
      }
    }
    return false;
  }, { message: description, timeout: 60_000 }).toBe(true);
  return found!;
}

type Method = "PayPal" | "Google Pay";
function buttonOrLink(frame: Frame, name: RegExp) {
  return frame.getByRole("button", { name }).or(frame.getByRole("link", { name }));
}

async function expressButton(page: Page, method: Method) {
  const owner = page.locator('.lg-dyn-pay-express:visible iframe[src^="https://js.stripe.com/"]').first();
  await expect(owner).toBeVisible({ timeout: 30_000 });
  const root = await (await owner.elementHandle())?.contentFrame();
  if (!root) throw new Error("Missing Stripe Express Checkout frame.");
  await root.waitForURL(url => url.origin === "https://js.stripe.com", { waitUntil: "commit", timeout: 30_000 });
  const name = method === "PayPal" ? /paypal/i : /(?:google|\bg)\s*pay/i;
  const button = await findControl(() => frameTree(root), frame => buttonOrLink(frame, name), method + " in Stripe Express Checkout");
  return button.control;
}

async function payInSandbox(page: Page, method: Method, info: TestInfo) {
  await (await expressButton(page, method)).click();
  const approval = await findControl(() => page.context().pages().flatMap(tab => tab.frames()), frame => {
    const url = new URL(frame.url() || "about:blank");
    if (method === "Google Pay" && url.origin === "https://pay.google.com") {
      return frame.getByRole("button", { name: /^(?:pay(?:\s+[$€£\d].*)?|continue)$/i });
    }
    if (method === "PayPal" && url.protocol === "https:") {
      if (/(^|\.)stripe\.com$/.test(url.hostname)) {
        return buttonOrLink(frame, /^authorize test payment$/i);
      }
      if (/(^|\.)sandbox\.paypal\.com$/.test(url.hostname)) {
        return frame.getByRole("button", { name: /^(?:agree (?:and|&) (?:pay|continue|subscribe)|pay now|complete purchase)$/i });
      }
    }
  }, method + " sandbox authorization");
  const sheet = approval.frame.page();
  if (method === "Google Pay") {
    await sheet.setViewportSize({ width: 390, height: 844 });
    // Confirm only the test-card-suite instrument on the approval sheet.
    const instrument = approval.frame.getByText(/(?:[•·*…]+|ending in)\s*\d{4}\b/i).filter({ visible: true });
    await expect(instrument).toHaveCount(1);
    await expect(instrument).toContainText(/4242\b/);
  } else {
    await sheet.setViewportSize({ width: 1280, height: 800 });
  }
  await info.attach(method === "Google Pay" ? "google-pay-sheet-390" : "paypal-approval-1280",
    { body: await sheet.screenshot(), contentType: "image/png" });
  await approval.control.click();
}

for (const method of ["PayPal", "Google Pay"] as const) {
  test("Stripe sandbox completes " + method + " from the signed funnel", async ({ page }, info) => {
    const url = signedLink();
    await openCheckout(page, url);
    await expect(await expressButton(page, "PayPal")).toBeVisible();
    await expect(await expressButton(page, "Google Pay")).toBeVisible();
    await info.attach("payment-methods-1280", { body: await page.screenshot(), contentType: "image/png" });
    if (method === "Google Pay") await page.setViewportSize({ width: 390, height: 844 });
    const [created, finalized] = await Promise.all([
      page.waitForResponse(paymentReply(url, "stripe/intent"), { timeout: 120_000 }),
      page.waitForResponse(paymentReply(url, "stripe/finalize"), { timeout: 120_000 }),
      payInSandbox(page, method, info),
    ]);
    const intent = await created.json();
    const receipt = await finalized.json();
    expect(intent.type).toBe("payment");
    expect(intent.subscriptionId).toMatch(/^sub_/);
    expect(receipt.transactionId).toBe(intent.subscriptionId);
    expect(receipt.amountCents).toBeGreaterThan(0);
    const id = /^(pi_[A-Za-z0-9]+)_secret_/.exec(intent.clientSecret)?.[1];
    if (!id) throw new Error("Checkout did not return a Stripe PaymentIntent.");

    // Use the test secret only on Stripe's read API. The charge identifies the
    // actual wallet even though both buttons report digital_wallet to the CMS.
    const response = await fetch("https://api.stripe.com/v1/payment_intents/" + id + "?expand[]=latest_charge", {
      headers: { Authorization: "Bearer " + secretKey }, redirect: "error",
    });
    expect(response.status).toBe(200);
    const { livemode, status, amount_received, currency, latest_charge } = await response.json();
    expect({ livemode, status, amount_received, currency }).toEqual({ livemode: false, status: "succeeded",
      amount_received: receipt.amountCents, currency: receipt.currency.toLowerCase() });
    expect(latest_charge.livemode).toBe(false);
    expect(latest_charge.paid).toBe(true);
    const details = latest_charge.payment_method_details;
    expect(details.type).toBe(method === "PayPal" ? "paypal" : "card");
    if (method === "Google Pay") expect(details.card.wallet?.type).toBe("google_pay");
  });
}
