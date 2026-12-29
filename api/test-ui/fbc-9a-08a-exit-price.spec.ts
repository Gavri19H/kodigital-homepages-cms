import { fileURLToPath } from "node:url";
import { test } from "./payment-gate";
import { expect, type APIRequestContext } from "@playwright/test";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { settingsUrl } from "./dyn-l7-seed";
import { createAuction, L8_API, putMembers, type Provider, type SavedOffer } from "./dyn-l8-seed";
import { assignTheme, checkoutSection, goalAnswers, seedJourney, textSection } from "./dyn-l9-seed";
import { FIRST_CHARGE_CENTS, installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PLANS, L10_PROFILE, startL10Mock } from "./dyn-l10-mock";
import { seedProductOffer } from "./dyn-l10-seed";
import { MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, saveKey } from "./dyn-l11-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const audit = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A3/shots/", import.meta.url);
const money = (cents: number) => "$" + (cents / 100).toFixed(2);
const regular = L10_PLANS.primary.price;
const discounted = FIRST_CHARGE_CENTS;
const listKey = "exit_offer";
let payments: Awaited<ReturnType<typeof startL10Mock>>;
let analytics: Awaited<ReturnType<typeof startPartnerMock>>;

test.use({ baseURL: ORIGIN, serviceWorkers: "block", trace: "off", contextOptions: { reducedMotion: "reduce" }, locale: "en-US",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test"] } });
test.describe.configure({ timeout: 120_000 });
test.beforeAll(async () => { payments = await startL10Mock(); analytics = await startPartnerMock(); });
test.afterAll(async () => { await payments?.close(); await analytics?.close(); });

async function seedArm(request: APIRequestContext, provider: Provider) {
  const seed = await seedProductOffer(request, { row: "B10 exit price", provider, forcedPayPro: provider === "paypro" });
  const path = L8_API + "/offers/" + seed.id;
  const { split: _split, ...doc } = await json<SavedOffer & { split: unknown }>(await request.get(path), "read the seeded payment offer");
  const weekly = doc.price_lists.find(list => list.id === seed.saleId)!;
  const saved = await json<SavedOffer>(await request.put(path, { data: { ...doc, price_lists: [
    { key: listKey, name: "Exit offer", kind: "extra", items: weekly.items },
  ] } }), "offer the stand-in coupon on Claim");
  return { seed, list: saved.price_lists[0]!, picked: saved.products.find(p => p.id === seed.primaryId)!,
    initial: saved.products.find(p => p.id === seed.renewalId)! };
}

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const stripe = await seedArm(request, "stripe");
  const paypro = await seedArm(request, "paypro");
  const finish = await textSection(request, "Your membership");
  const journey = await seedJourney(request, [finish]);
  const quote = await json<{ id: number }>(await request.get(LG_API + "/quotes/" + journey.quoteId), "read the quote for the split");
  const split = await createAuction(request, quote.id);
  await putMembers(request, split.public_id, [stripe, paypro].map(arm => ({ offer: arm.seed.id, share: 50 })));
  const paywall = await checkoutSection(request, { source: { auction: split.public_id }, picked_first: stripe.initial.key,
    products: [stripe.initial.key, stripe.picked.key], price_shown: "total", texts: { pay: "Pay {amount}" } });
  await json(await request.put(LG_API + "/variants/" + journey.variantId, { data: { sections: [paywall, finish].map((s, position) => ({
    section_id: s.id, position,
  })) } }), "place the split checkout on the paywall");
  const popup = await createSection(request, "Your exit offer", [
    { type: "ContinueButton", question_id: "claim", props: { label: "Claim", dyn: { button_action: { do: "price_list", list: listKey } } } },
  ], { display_mode: "popup", continue_mode: "button", continue_placement: "inside_unit" });
  await json(await request.put(settingsUrl(journey.quoteId), { data: { rules: [{ id: "exit_offer", popup: popup.public_id,
    where: [paywall.public_id], trigger: { kind: "leave" }, shape: "sheet_card", once: false }] } }), "show the exit offer on leave");
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Exit price " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#335D72", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the checkout theme");
  await assignTheme(request, journey, item.id);
  const amp = connector("amplitude");
  const preset = PRESETS.amplitude.defaultCells.popup_converted!.find(c => c.event === "exit_intent_converted")!;
  const report = cell(amp, preset.event, preset.fields, { rules: { ...preset.rules, screens: [paywall.public_id] } });
  await json(await request.put(connectorsPath({ quotePublicId: journey.quoteId }), { data: area([amp], { popup_converted: [report] }) }), "save the Walk converted event");
  await saveKey(request, amp.id, "api_key", "local-fixture");
  return { stripe, paypro, journey, paywall };
}

for (const scheme of ["light", "dark"] as const) {
  test.describe("Exit offer in the " + scheme + " theme", () => {
    let seeded: Awaited<ReturnType<typeof fixture>>;
    test.beforeAll(async ({ request }) => { seeded = await fixture(request, scheme); });
    for (const width of [390, 1280]) {
      test.describe(width + "px", () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme, userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        for (const provider of ["stripe", "paypro"] as const) {
          test(provider + " Claim reports the price shown at checkout", async ({ page, request }, info) => {
            const { journey, paywall } = seeded;
            const arm = seeded[provider];
            expect((await request.post(L10_MOCK_BASE + "/__reset")).ok()).toBe(true);
            expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
            payments.expectStripeKey(seeded.stripe.seed.stripeSecretKey);
            await installStripeStub(page, payments);
            await page.addInitScript(account => { Object.assign(window, { __LG_DYN_ACCOUNT__: account }); }, {
              userId: L10_PROFILE.id, email: L10_PROFILE.email, accessToken: L10_ACCOUNT_TOKEN,
            });
            // The hosted stand-in prices the coupon carried by the actual minted URL. Opening it ends the payment proof.
            await page.route("https://store.payproglobal.com/**", route => {
              const params = new URL(route.request().url()).searchParams;
              const price = params.get("coupon-code-to-add") === "L10_WEEKLY" ? discounted : regular;
              return route.fulfill({ contentType: "text/html", body: `<output aria-label="PayPro amount">${money(price)}</output>` });
            });
            const link = await json<{ url: string; warning?: string }>(await request.post(L8_API + "/test-link", { data: {
              quote: journey.quoteId, site: journey.siteId, mark: true, force: arm.seed.id,
            } }), "sign the test link for this arm");
            expect(link.warning).toBeUndefined();
            const url = new URL(link.url);
            expect(url.hostname).toBe(journey.host);
            expect(url.pathname).toBe("/lg/" + journey.slug);
            expect(url.searchParams.has("lg_test")).toBe(true);
            const answer = page.waitForResponse(r => new URL(r.url()).pathname === "/lg/dyn/l8/offer" && r.ok());
            expect((await page.goto(shellUrl(journey.host, journey.slug, url.search)))?.ok()).toBe(true);
            await ready(page);
            const first = page.locator(`[data-lg-section-id="${journey.first.public_id}"]`);
            await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
            await first.locator("[data-lg-continue]").click();
            expect(await (await answer).json()).toMatchObject({ offer: { id: arm.seed.id, provider }, arm: "forced" });
            const checkout = page.locator(`[data-lg-section-id="${paywall.public_id}"]`);
            const plan = checkout.locator(`[data-l9-plan="${arm.picked.key}"]`);
            await plan.click();
            await expect(plan).toHaveAttribute("aria-checked", "true");
            await expect(plan.locator("[data-l9-price]")).toHaveText(money(regular));
            if (width === 390) await page.locator('[data-frame-region="back"] [data-lg-back]').click();
            else await page.evaluate(() => document.dispatchEvent(new MouseEvent("mouseleave", { clientY: 0 })));
            const dialog = page.getByRole("dialog");
            const claim = dialog.getByRole("button", { name: "Claim", exact: true });
            await expect(claim).toBeVisible();
            await info.attach("J2-05 exit pop-up reference", { path: fileURLToPath(new URL("J2-05-exit-popup.png", audit)), contentType: "image/png" });
            await info.attach("Exit pop-up", { body: await page.screenshot(), contentType: "image/png" });
            const [prepared] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/lg/dyn/pay/prepare" &&
              r.request().postDataJSON()?.price_list_id === arm.list.id), claim.click()]);
            expect(await prepared.json()).toMatchObject({ provider, amountCents: discounted, currency: "usd" });
            await expect(dialog).toBeHidden();
            await expect(plan.locator("[data-l9-price]")).toHaveText(money(discounted));
            await expect(plan.locator("[data-l9-crossed]")).toHaveText(money(regular));
            await info.attach("J4-06 after Claim reference", { path: fileURLToPath(new URL("J4-06-after-claim.png", audit)), contentType: "image/png" });
            await info.attach("After Claim", { body: await page.screenshot(), contentType: "image/png" });
            const receipts = async () => {
              const log = await json<MockRequest[]>(await request.get(MOCK_URL + "/__requests"), "read the Amplitude stand-in");
              return log.filter(r => r.path === "/amp/2/httpapi").flatMap(r => r.body.events).filter(e => e.event_type === "exit_intent_converted");
            };
            await expect.poll(receipts, { timeout: 15_000 }).toEqual([expect.objectContaining({ event_properties: expect.objectContaining({
              exitPrice: discounted / 100, originalPrice: regular / 100, test: true,
            }) })]);
            await info.attach("Converted event", { body: JSON.stringify(await receipts(), null, 2), contentType: "application/json" });
            if (provider === "stripe") return;
            const pay = checkout.getByRole("button", { name: "Pay " + money(discounted), exact: true });
            const [mint] = await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === "/lg/dyn/pay/paypro/mint"), pay.click()]);
            expect(mint.ok()).toBe(true);
            expect(mint.request().postDataJSON()).toMatchObject({ offer_id: arm.seed.id, product_id: arm.picked.id, price_list_id: arm.list.id });
            const frame = checkout.locator('iframe[src^="https://store.payproglobal.com/"]');
            const params = new URL((await frame.getAttribute("src"))!).searchParams;
            expect(params.get("products[1][id]")).toBe(arm.picked.provider_ref);
            expect(params.get("coupon-code-to-add")).toBe("L10_WEEKLY");
            await expect(frame.contentFrame().getByLabel("PayPro amount")).toHaveText(money(discounted));
            await info.attach("PayPro amount", { body: await page.screenshot(), contentType: "image/png" });
          });
        }
      });
    }
  });
}
