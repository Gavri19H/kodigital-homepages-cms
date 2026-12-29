import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "./payment-gate";
import { expect, type APIRequestContext } from "@playwright/test";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { L8_API, type SavedOffer } from "./dyn-l8-seed";
import { assignTheme, goalAnswers, makeSection, seedJourney, textSection } from "./dyn-l9-seed";
import { installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PLANS, L10_PROFILE, startL10Mock } from "./dyn-l10-mock";
import { seedProductOffer } from "./dyn-l10-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, PORT, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

const timerCents = 1699;
const seconds = 60;
const coupon = "coupon_b12_timer";
const audit = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/", import.meta.url);
const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
let payments: Awaited<ReturnType<typeof startL10Mock>>;

test.use({ baseURL: ORIGIN, serviceWorkers: "block", trace: "off", video: "on", locale: "en-US", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test"] } });
test.describe.configure({ timeout: 120_000 });

// As in the after-payment spec, verify the local Worker's provider binding before opening any checkout.
function usesPaymentMock(pid: string): boolean {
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
  expect(listeners.every(usesPaymentMock), "Point the local Worker's DYN_STRIPE_API_BASE at the Stripe stand-in").toBe(true);
  payments = await startL10Mock();
});
test.afterAll(async () => { await payments?.close(); });

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const offer = await seedProductOffer(request, { row: "B12 checkout total" });
  const path = L8_API + "/offers/" + offer.id;
  const { split: _split, ...doc } = await json<SavedOffer & { split: unknown }>(await request.get(path), "read the mock offer");
  const plan = doc.products.find(product => product.id === offer.renewalId)!;
  // J3's offer displays the regular price. The mock app owns its lower first charge.
  delete plan.first_cents;
  const saved = await json<SavedOffer>(await request.put(path, { data: { ...doc, price_lists: [{
    key: "timer_discount", name: "Timer discount", kind: "extra", label: "Timer saving",
    items: [{ product: plan.key, price_cents: timerCents, provider_ref: coupon }],
  }] } }), "save the regular and timer offer prices");
  const list = saved.price_lists[0]!;
  const checkout = await makeSection(request, "Checkout", [{ type: "Checkout", question_id: "b12_checkout", props: {
    source: { offer: offer.id }, mode: "buy", products: [plan.key], price_shown: "total", timed_list: { timer: "t1", list: list.key },
    plan_cards_look: { tap_action: "picks_opens_checkout" }, items: { [plan.key]: { note: "Discount reserved for {{v:s1}}" } },
    dyn: { vars: { spans: { s1: { var: "timer:t1", format: "mmss" } } } },
    texts: { pay: "Pay {amount}" },
  } }]);
  const receipt = await textSection(request, "Your membership");
  const journey = await seedJourney(request, [checkout, receipt]);
  await expect(await request.put(l1SettingsUrl(journey.quoteId), { data: { v: 1, calcs: [], samples: {},
    timers: [{ id: "t1", label: "Time left", start: checkout.public_id, seconds }] } })).toBeOK();
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "B12 " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#335D72", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the checkout theme");
  await assignTheme(request, journey, item.id);
  const link = await json<{ url: string }>(await request.post(L8_API + "/test-link", { data: {
    quote: journey.quoteId, site: journey.siteId, mark: true,
  } }), "sign the checkout test visit");
  const signed = new URL(link.url);
  expect(signed.hostname).toBe(journey.host);
  expect(signed.pathname).toBe("/lg/" + journey.slug);
  expect(signed.searchParams.get("lg_test")).toBeTruthy();
  return { journey, checkout, receipt, list, offer, url: shellUrl(journey.host, journey.slug, signed.search) };
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(scheme + " checkout", () => {
    let seeded: Awaited<ReturnType<typeof fixture>>;
    test.beforeAll(async ({ request }) => { seeded = await fixture(request, scheme); });
    for (const width of [390, 1280]) {
      test.describe(width + "px", () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("charges the total shown after the timer ends", async ({ page, request }, info) => {
          const { journey, checkout, receipt, list, offer, url } = seeded;
          await expect(await request.post(L10_MOCK_BASE + "/__reset")).toBeOK();
          payments.expectStripeKey(offer.stripeSecretKey);
          await expect(await request.post(L10_MOCK_BASE + "/stripe/v1/coupons", {
            headers: { Authorization: "Bearer " + offer.stripeSecretKey },
            form: { id: coupon, amount_off: L10_PLANS.renewal.price - timerCents, currency: "usd", duration: "once" },
          })).toBeOK();
          await installStripeStub(page, payments);
          await page.addInitScript(account => { Object.assign(window, { __LG_DYN_ACCOUNT__: account }); },
            { accessToken: L10_ACCOUNT_TOKEN, userId: L10_PROFILE.id, email: L10_PROFILE.email });
          await page.clock.install();
          expect((await page.goto(url))?.ok()).toBe(true);
          await ready(page);
          expect(await page.evaluate(() => sessionStorage.getItem("lgd:test"))).toBe(new URL(url).searchParams.get("lg_test"));
          const screen = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
          const first = screen(journey.first.public_id);
          await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
          const prepare = (listId?: string) => page.waitForResponse(res =>
            new URL(res.url()).pathname === "/lg/dyn/pay/prepare" && res.request().postDataJSON()?.price_list_id === listId);
          const [timed] = await Promise.all([prepare(list.id), first.locator("[data-lg-continue]").click()]);
          expect(await timed.json()).toMatchObject({ amountCents: timerCents, currency: "usd" });
          const wall = screen(checkout.public_id);
          const total = wall.locator("[data-l9-total] [data-l9-amount]");
          const pay = wall.locator("button[data-lg-pay-confirm=true]");
          const discount = wall.locator("[data-l9-discount] [data-l9-label]");
          await expect(total).toHaveText("$16.99");
          await expect(pay).toHaveText("Pay $16.99");
          await expect.poll(() => wall.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
            .toBe(palettes[scheme].page_bg);
          await expect.soft(discount).toHaveText("Timer discount (32%)");
          await expect(wall.locator("[data-l9-badge]")).toHaveText("Timer saving");
          await expect(wall.locator("[data-l9-crossed], .l9-arrow")).toHaveCount(2);
          await expect(wall.locator("[data-l9-note]")).toHaveText(/^Discount reserved for (?!00:00)\d{2}:\d{2}$/);
          await info.attach("Timer running", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
          const card = wall.locator("[data-l9-plan]");
          if (width === 390) await card.click();
          else await card.press(scheme === "light" ? "Enter" : "Space");
          const slot = wall.locator("[data-l9-pay]");
          await expect.poll(() => slot.evaluate(el => el === document.activeElement || el.contains(document.activeElement))).toBe(true);
          await expect(slot).toBeInViewport();

          const [regular] = await Promise.all([prepare(), page.clock.fastForward(seconds * 1000)]);
          expect(await regular.json()).toMatchObject({ amountCents: L10_PLANS.renewal.firstChargePrice, currency: "usd" });
          await expect(wall.locator("[data-l9-plan] [data-l9-price]")).toHaveText("$24.99");
          await expect(wall.locator("[data-l9-badge], [data-l9-crossed], .l9-arrow")).toHaveCount(0);
          await expect(wall.locator("[data-l9-note]")).toBeHidden();
          await expect(discount).toHaveCount(0);
          await expect(pay).toHaveText("Pay $12.99");
          await expect.soft(total).toHaveText("$12.99");
          const shown = await total.innerText();
          await info.attach("Checkout at zero", { body: await page.screenshot(), contentType: "image/png" });
          await info.attach("Checkout at zero full page", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
          for (const ref of ["A3/shots/J3-07-timer-ended.png", "A2/cmp-walk/39-00.png", "A2/cmp-wf/13-full-00.png", "A2/cmp-wf/14-checkout-viewport-00.png"]) {
            await info.attach(ref, { path: fileURLToPath(new URL(ref, audit)), contentType: "image/png" });
          }
          const [finalized] = await Promise.all([page.waitForResponse(res =>
            new URL(res.url()).pathname === "/lg/dyn/pay/stripe/finalize"), pay.click()]);
          expect(await finalized.json()).toMatchObject({ amountCents: L10_PLANS.renewal.firstChargePrice, currency: "usd" });
          expect(await finalized.request().headerValue("x-lg-test")).toBe(new URL(url).searchParams.get("lg_test"));
          const paid = payments.paidInvoiceCents();
          expect(paid).toBe(L10_PLANS.renewal.firstChargePrice);
          expect(shown).toBe("$" + (paid! / 100).toFixed(2));
          await expect(screen(receipt.public_id)).toBeVisible();
        });
      });
    }
  });
}
