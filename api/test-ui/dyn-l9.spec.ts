import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { ACTION_APPLY_PRICE_LIST } from "../src/public/leadgen/dynamic/shared/actions";
import {
  allParts, assignTheme, auction, belly, bundle, checkoutJourney, checkoutSection, exitList, four,
  goalAnswers, guaranteeText, installVisitorStubs, makeSection, makeTheme, offer, plansOnly, seedArms,
  seedJourney, sleep, stubCheckoutSources, textSection, twelve, walkOfferAnswer, week,
  type Journey, type OfferRequest, type ProbeWindow, type Product, type WalkOffer,
} from "./dyn-l9-seed";
import { activateQuoteOnSite, fetchSectionDetail } from "./leadgen-e-seed";
import { json, LG_API, ready, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";
import { uploadPng } from "./listicles-p6-seed";

const desktop = { width: 1280, height: 800 };
const viewports = [{ width: 375, height: 812 }, desktop];
const locale = "en-US";
test.use({ viewport: desktop, locale, launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 180_000 });

const activeSale = walkOfferAnswer({ sale: "active", exit: true });
const inspector = (page: Page) => page.locator('[data-dyn-group="checkout"]');
const screen = (page: Page, id: string) => page.locator('[data-lg-section-id="' + id + '"]');
const plan = (root: Locator, product: Product) => root.locator('[data-l9-plan="' + product.key + '"]');
const select = (group: Locator, name: string) => group.getByRole("combobox", { name, exact: true });
const partNames = ["Plans", "Order summary", "Payment", "Guarantee line"];
const sourceAuction = "Auction · " + auction.name;
const sourceOffer = "Offer · " + offer.name;

test.beforeEach(async ({ page }) => { await stubCheckoutSources(page, activeSale); });

async function photograph(page: Page, subject: string) {
  const size = page.viewportSize()!;
  await test.info().attach(subject + "-" + size.width + "x" + size.height, {
    body: await page.screenshot(), contentType: "image/png",
  });
}

async function openStudio(page: Page, sectionId: string, quoteId: string, questionId?: string) {
  const params = new URLSearchParams({ quote_id: quoteId });
  if (questionId) {
    // The Studio uses q and tab to reopen the selected component after Save.
    params.set("q", questionId);
    params.set("tab", "content");
  }
  await page.goto("/admin/leadgen/sections/" + sectionId + "/edit?" + params);
  await expect(page.locator("#lg-section-save")).toBeVisible();
}

async function openCheckout(page: Page, sectionId: string, quoteId: string) {
  await openStudio(page, sectionId, quoteId);
  await page.frameLocator("#lg-studio-canvas-frame").locator('#lg-studio-canvas-render [data-component-type="Checkout"]').click();
  await page.locator('[data-studio-inspector-tab="content"]').click();
  await expect(inspector(page)).toBeVisible();
  return inspector(page);
}

async function library(page: Page) {
  const group = page.locator('[data-library-group="dynamic"]');
  const toggle = group.locator("[data-library-group-toggle]");
  await expect(toggle).toContainText("Dynamic");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  return group;
}

async function addCheckout(page: Page) {
  const group = await library(page);
  await group.getByRole("button", { name: "Add Checkout", exact: true }).click();
  await expect(inspector(page)).toBeVisible();
  return inspector(page);
}

async function saveStudio(page: Page, sectionId: string) {
  await photograph(page, "studio");
  const [saved] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === LG_API + "/sections/" + sectionId && r.request().method() === "PATCH"),
    page.locator("#lg-section-save").click(),
  ]);
  expect(saved.status(), "Save the section").toBe(200);
  await saved.finished();
}

async function savedCheckout(request: APIRequestContext, sectionId: string) {
  const section = await fetchSectionDetail(request, sectionId);
  const checkouts = section.content_json.components.filter(node => node.type === "Checkout");
  expect(checkouts, "one persisted Checkout").toHaveLength(1);
  expect(checkouts[0]!.props).toBeDefined();
  return checkouts[0]!.props!;
}

interface Visitor {
  page: Page;
  journey: Journey;
  answer: WalkOffer;
  requests: OfferRequest[];
  variantLabel: string;
}

async function visit<T>(browser: Browser, journey: Journey, viewport: typeof desktop, answer: WalkOffer,
  drive: (visitor: Visitor) => Promise<T>): Promise<T> {
  const context = await browser.newContext({ viewport, locale });
  try {
    const page = await context.newPage();
    const requests = await installVisitorStubs(page, answer);
    const response = await page.goto(shellUrl(journey.host, journey.slug));
    expect(response?.status()).toBe(200);
    await ready(page);
    await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", journey.quoteId);
    const variantLabel = await page.locator('script#lg-config[type="application/json"]').evaluate(el =>
      JSON.parse(el.textContent!).variant_label as string);
    expect(variantLabel).toEqual(expect.any(String));
    return await drive({ page, journey, answer, requests, variantLabel });
  } finally {
    await context.close();
  }
}

async function bothWidths(browser: Browser, journey: Journey, subject: string, drive: (v: Visitor) => Promise<void>,
  answer = activeSale) {
  for (const viewport of viewports) {
    await test.step(subject + " at " + viewport.width + "×" + viewport.height, () =>
      visit(browser, journey, viewport, answer, async visitor => {
        await drive(visitor);
        await photograph(visitor.page, subject);
      }));
  }
}

async function answerGoal({ page, journey }: Visitor, choice: string = goalAnswers[0]) {
  const first = screen(page, journey.first.public_id);
  await first.getByRole("radio", { name: choice, exact: true }).click();
  await first.locator("[data-lg-continue]").click();
  await expect(first).toBeHidden();
}

async function readyCheckout(page: Page, section: Created, mode = "buy") {
  const root = screen(page, section.public_id).locator("[data-l9-checkout]");
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute("data-l9-mode", mode);
  await expect(root).toHaveAttribute("data-l9-state", "ready");
  return root;
}

// Independent §B oracle. All list comparisons, percentages and units use
// offer-currency cents. Conversion and display rounding happen exactly once.
function money(cents: number, { currency }: WalkOffer) {
  return new Intl.NumberFormat(locale, { style: "currency", currency: currency.display,
    minimumFractionDigits: currency.decimals, maximumFractionDigits: currency.decimals,
  }).format(cents * currency.rate / 100);
}

function expectedPrice(answer: WalkOffer, product: Product, extraKey?: string) {
  function item(key: string | undefined) {
    const list = answer.price_lists.find(list => list.key === key);
    const match = list?.items.find(row => row.product === product.key);
    return list && match ? { list, cents: match.price_cents } : undefined;
  }
  const sale = item(answer.applied.sale);
  const code = item(answer.applied.code?.list);
  const lower = sale && code ? (sale.cents <= code.cents ? sale : code) : sale ?? code;
  const applied = item(extraKey) ?? lower;
  const cents = applied?.cents ?? product.first_cents ?? product.regular_cents;
  const saved = product.regular_cents - cents;
  const pct = saved > 0 ? Math.floor(saved * 100 / product.regular_cents) : 0;
  const { count, unit } = product.interval;
  const days = unit === "week" ? count * 7 : count * 30;
  const weeks = unit === "week" ? count : count * 4.345;
  return {
    cents, list: applied?.list, total: money(cents, answer),
    crossed: saved > 0 ? money(product.regular_cents, answer) : undefined,
    pct: pct + "%", saved: money(saved, answer), badge: applied?.list.label?.replace("{%}", pct + "%"),
    perDay: money(unit === "once" ? cents : cents / days, answer),
    perWeek: money(unit === "once" ? cents : cents / weeks, answer),
  };
}

async function picked(root: Locator, product: Product) {
  await expect(root.locator('[data-l9-plan][aria-checked="true"]')).toHaveCount(1);
  await expect(plan(root, product)).toHaveAttribute("aria-checked", "true");
}

async function planPrices(root: Locator, answer: WalkOffer, extraKey?: string) {
  const subscriptions = answer.products.filter(product => !product.addon);
  await expect(root.locator("[data-l9-plan]")).toHaveCount(subscriptions.length);
  for (const product of subscriptions) {
    const row = plan(root, product);
    const p = expectedPrice(answer, product, extraKey);
    await expect(row).toBeVisible();
    await expect(row).toHaveRole("radio");
    await expect(row).toContainText(product.name);
    const price = row.locator("[data-l9-price]");
    await expect(price).toBeVisible();
    await expect(price).toHaveText(p.total);
    const crossed = row.locator("[data-l9-crossed]");
    if (p.crossed) {
      await expect(crossed).toBeVisible();
      await expect(crossed).toHaveText(p.crossed);
    } else await expect(crossed).toBeHidden();
    const badge = row.locator("[data-l9-badge]");
    if (p.badge) {
      await expect(badge).toBeVisible();
      await expect(badge).toHaveText(p.badge);
    } else await expect(badge).toBeHidden();
    await expectUnit(row, p.perDay, "day");
  }
}

async function expectUnit(row: Locator, formatted: string, unit: "day" | "week") {
  const label = row.locator("[data-l9-unit]");
  await expectAmount(label, formatted);
  await expect(label).toContainText(new RegExp(unit, "i"));
}

async function expectAmount(line: Locator, formatted: string) {
  await expect(line).toBeVisible();
  await expect.poll(async () => (await line.innerText()).match(/\$[\d,.]+/g)).toEqual([formatted]);
}

async function summary(root: Locator, answer: WalkOffer, product: Product, extraKey?: string) {
  const p = expectedPrice(answer, product, extraKey);
  const box = root.locator("[data-l9-summary]");
  await expect(box).toBeVisible();
  const line = box.locator("[data-l9-line]");
  await expectAmount(line.filter({ hasText: product.name }), money(product.regular_cents, answer));
  const discount = line.filter({ hasText: p.list!.name + " discount (" + p.pct + ")" });
  await expectAmount(discount, p.saved);
  await expect(discount).toContainText("−" + p.saved);
  const total = box.locator("[data-l9-total]");
  await expect(total).toContainText("Total today:");
  await expectAmount(total, p.total);
}

async function payment(v: Visitor, product: Product, mode: "buy" | "one_tap", count: number, extraKey?: string) {
  const read = () => v.page.evaluate(() => (window as unknown as ProbeWindow).__payReqs);
  await expect.poll(read, "PaymentHost mount count").toHaveLength(count);
  const req = (await read())[count - 1]!;
  const p = expectedPrice(v.answer, product, extraKey);
  expect(req).toMatchObject({ mode, offerId: v.answer.offer.id, planId: product.id, amountCents: p.cents,
    ticket: v.answer.ticket, currency: v.answer.currency.code, productKey: product.key,
    variantLabel: v.variantLabel, quote: v.journey.quoteId });
  expect(req.priceListId).toBe(p.list?.id);
}

function moments(page: Page, name: string) {
  return page.evaluate(name => (window as unknown as ProbeWindow).__moments.filter(m => m.name === name), name);
}

async function themeSettings(page: Page, themeId: string, look: "Cards" | "List", setBadge = false) {
  await page.goto("/admin/leadgen/themes?theme=" + themeId);
  await page.getByRole("tab", { name: "Checkout", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Checkout", exact: true }).locator('form[data-tm-dyn="checkout"]');
  await select(panel, "Plan cards").selectOption({ label: look });
  if (setBadge) {
    await select(panel, "Selected plan").selectOption({ label: "Filled" });
    await select(panel, "Badge colour").selectOption({ label: "Success" });
  }
  await photograph(page, "theme-" + look);
  const [saved] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === LG_API + "/themes/" + themeId && r.request().method() === "PATCH"),
    panel.getByRole("button", { name: "Save", exact: true }).click(),
  ]);
  expect(saved.status(), "Save Checkout theme settings").toBe(200);
}

async function authorArms(page: Page, request: APIRequestContext, journey: Journey & { checkout: Created }) {
  const arms = await seedArms(request, journey, journey.checkout);
  const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
  // Neither arm should pass by falling back to the non-experiment default.
  await select(group, "Picked first").selectOption({ label: week.name });
  for (const arm of arms) {
    const row = group.locator('[data-l9-variant="' + arm.label + '"]');
    await select(row, "Picked first for " + arm.label).selectOption({ label: arm.product.name });
  }
  await saveStudio(page, journey.checkout.public_id);
  expect((await savedCheckout(request, journey.checkout.public_id)).picked_first_by_variant)
    .toEqual(expect.arrayContaining(arms.map(arm => ({ label: arm.label, product: arm.product.key }))));
  return arms;
}

async function eachArm(browser: Browser, journey: Journey & { checkout: Created }, arms: Awaited<ReturnType<typeof seedArms>>,
  check?: (v: Visitor, root: Locator, product: Product) => Promise<void>) {
  let tries = 0;
  for (const viewport of viewports) {
    const seen = new Set<string>();
    while (seen.size < arms.length && tries < 20) {
      tries++;
      await visit(browser, journey, viewport, activeSale, async v => {
        const arm = arms.find(arm => arm.label === v.variantLabel);
        expect(arm, "serving one of the seeded labels in #lg-config").toBeDefined();
        await answerGoal(v);
        const root = await readyCheckout(v.page, journey.checkout);
        await picked(root, arm!.product);
        if (check) await check(v, root, arm!.product);
        if (!seen.has(v.variantLabel)) await photograph(v.page, "arm-" + v.variantLabel);
        seen.add(v.variantLabel);
      });
    }
    expect([...seen].sort(), "observed labels at " + viewport.width + "px after " + tries + " visits")
      .toEqual(arms.map(arm => arm.label).sort());
  }
}

test("CO-03 checkout shows plans, summary, payment and guarantee from the offer", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request, await textSection(request, "Membership"));
  await openStudio(page, journey.checkout.public_id, journey.quoteId);
  const group = await addCheckout(page);
  await select(group, "Offer from").selectOption({ label: sourceAuction });
  for (const name of partNames) await group.getByRole("checkbox", { name, exact: true }).check();
  await select(group, "Price shown").selectOption({ label: "Per day" });
  await select(group, "Most popular").selectOption({ label: twelve.name });
  await select(group, "Picked first").selectOption({ label: four.name });
  await group.getByLabel("Guarantee text", { exact: true }).fill(guaranteeText);
  await saveStudio(page, journey.checkout.public_id);
  await bothWidths(browser, journey, "exit-price-list", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    await planPrices(root, v.answer);
    await picked(root, four);
    await expect(root.locator("[data-l9-popular]:visible")).toHaveCount(1);
    const popular = plan(root, twelve).locator("[data-l9-popular]");
    await expect(popular).toBeVisible();
    await expect(popular).toHaveText("Most popular");
    await summary(root, v.answer, four);
    const pay = root.locator("[data-l9-pay]").getByRole("button", { name: "Fake pay" });
    await expect(pay).toBeVisible();
    await payment(v, four, "buy", 1);
    const guarantee = root.locator("[data-l9-guarantee]");
    await expect(guarantee).toBeVisible();
    await expect(guarantee).toHaveText(guaranteeText);
    await photograph(v.page, "sale-checkout");

    // Exercise the actual L9 action at the L4 boundary. A different list
    // must update all three consumers and detach the old provider mount.
    const previousMount = await pay.evaluateHandle(button => button.parentElement!);
    await v.page.evaluate(({ action, list }) => {
      (window as unknown as ProbeWindow).__LG_DYN__!.actions[action]!({ list });
    }, { action: ACTION_APPLY_PRICE_LIST, list: exitList.key });
    await planPrices(root, v.answer, exitList.key);
    await summary(root, v.answer, four, exitList.key);
    await payment(v, four, "buy", 2, exitList.key);
    await expect(pay).toBeVisible();
    expect(await previousMount.evaluate(host => host.isConnected)).toBe(false);
    await previousMount.dispose();
  });
});

async function addonJourney(request: APIRequestContext) {
  const buy = await checkoutSection(request);
  const extra = await checkoutSection(request, {
    mode: "one_tap", products: [bundle.key, sleep.key, belly.key], picked_first: bundle.key,
    most_popular: bundle.key, price_shown: "total",
  });
  const finish = await textSection(request, "Your walking plan is ready");
  return { ...await seedJourney(request, [buy, extra, finish]), buy, extra, finish };
}

async function buyThenOpenAddons(v: Visitor, journey: Awaited<ReturnType<typeof addonJourney>>) {
  await answerGoal(v);
  const buy = await readyCheckout(v.page, journey.buy);
  await payment(v, four, "buy", 1);
  await buy.getByRole("button", { name: "Fake pay" }).click();
  const root = await readyCheckout(v.page, journey.extra, "one_tap");
  await expect.poll(() => moments(v.page, "purchase")).toEqual([
    expect.objectContaining({ props: expect.objectContaining({ transaction_id: "tx_1", purchase_kind: "plan" }) }),
  ]);
  await payment(v, four, "buy", 1);
  return root;
}

test("CO-04 buy and one-tap modes call the payment host with their mode", async ({ request, browser }) => {
  const journey = await addonJourney(request);
  await bothWidths(browser, journey, "one-tap", async v => {
    const root = await buyThenOpenAddons(v, journey);
    await root.locator("[data-l9-add]").click();
    await payment(v, bundle, "one_tap", 2);
    await expect(root.locator('input[autocomplete^="cc-"], input[name*="card" i], iframe[title*="card" i]')).toHaveCount(0);
    await expect(root.getByRole("textbox", { name: /card number|security code|expiry/i })).toHaveCount(0);
    await root.getByRole("button", { name: "Fake decline" }).click();
    await expect(root.locator("[data-l9-add]")).toBeEnabled();
  });
  await bothWidths(browser, journey, "after-skip", async v => {
    const root = await buyThenOpenAddons(v, journey);
    await root.locator("[data-l9-skip]").click();
    await expect(screen(v.page, journey.finish.public_id)).toBeVisible();
    await expect.poll(() => moments(v.page, "addon_declined")).toHaveLength(1);
    expect(await moments(v.page, "addon_accepted")).toHaveLength(0);
    expect(await moments(v.page, "purchase")).toHaveLength(1);
    await payment(v, four, "buy", 1);
  });
});

test("CO-13 one-tap shows the offer's add-ons as choosable plans", async ({ page, request, browser }) => {
  const journey = await addonJourney(request);
  const media = await uploadPng(request, "walk-sleep-" + journey.extra.public_id + ".png");
  const group = await openCheckout(page, journey.extra.public_id, journey.quoteId);
  await select(group, "Mode").selectOption({ label: "One-tap add-on" });
  for (const product of [bundle, sleep, belly]) {
    await group.getByRole("checkbox", { name: "Show " + product.name, exact: true }).check();
  }
  await select(group, "Picked first").selectOption({ label: bundle.name });
  const row = group.locator('[data-l9-item="' + sleep.key + '"]');
  const name = "Sleep Reset guide";
  const note = "Build a bedtime routine for walking days.";
  const badge = "Evening edition";
  await row.getByLabel("Name shown", { exact: true }).fill(name);
  await row.getByLabel("Line under the name").fill(note);
  await row.getByLabel("Badge", { exact: true }).fill(badge);
  await row.getByRole("button", { name: "Choose picture" }).click();
  await page.locator('#lg-media-picker [data-media-pick="' + media.storage_key + '"]').click();
  await saveStudio(page, journey.extra.public_id);
  await bothWidths(browser, journey, "addon-purchased", async v => {
    const root = await buyThenOpenAddons(v, journey);
    await expect(root.locator("[data-l9-plan]")).toHaveCount(3);
    await expect(plan(root, bundle)).toContainText(bundle.name);
    await expect(plan(root, belly)).toContainText(belly.name);
    await picked(root, bundle);
    const single = plan(root, sleep);
    await expect(single).toContainText(name);
    await expect(single).toContainText(note);
    await expect(single.locator("[data-l9-price]")).toHaveText(expectedPrice(v.answer, sleep).total);
    await expect(single.locator("[data-l9-badge]")).toHaveText(badge);
    const picture = single.getByRole("img", { name, exact: true });
    await expect(picture).toBeVisible();
    expect(await picture.getAttribute("src")).toContain(media.storage_key);
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await single.click();
    await picked(root, sleep);
    await payment(v, four, "buy", 1);
    await photograph(v.page, "sleep-selected");
    await root.locator("[data-l9-add]").click();
    await payment(v, sleep, "one_tap", 2);
    await root.getByRole("button", { name: "Fake pay" }).click();
    await expect(screen(v.page, journey.finish.public_id)).toBeVisible();
    await expect.poll(() => moments(v.page, "addon_accepted")).toHaveLength(1);
    expect(await moments(v.page, "purchase")).toContainEqual(expect.objectContaining({
      props: expect.objectContaining({ purchase_kind: "addon", addon_key: sleep.key, transaction_id: "tx_2" }),
    }));
  });
});

test("CO-05 picked first follows the A/B version", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const arms = await authorArms(page, request, journey);
  await eachArm(browser, journey, arms);
});

test("CO-06 has purchased drives skip rules and back stops at the purchase", async ({ page, request, browser }) => {
  const paywall = await checkoutSection(request, { show: plansOnly });
  const pay = await checkoutSection(request, { show: { plans: false, summary: true, payment: true, guarantee: false } });
  // Only this question belongs to screen A. The frame owns its Continue.
  const a = await makeSection(request, "Your walking schedule", [{
    type: "ButtonAnswerGroup", question_id: "schedule", question_key: "walking_schedule",
    internal_field: "walking_schedule", answer_type: "enum",
    choices: [
      { label: "Morning", value: "morning", analytics_id: "walk_morning" },
      { label: "Evening", value: "evening", analytics_id: "walk_evening" },
    ],
  }]);
  const b = await textSection(request, "Your next walk");
  const journey = await seedJourney(request, [pay, a, b], paywall);
  await openStudio(page, a.public_id, journey.quoteId, "schedule");
  await page.locator('[data-studio-inspector-tab="rules"]').click();
  await page.getByRole("button", { name: "+ Add a show/hide rule" }).click();
  const rule = page.locator("[data-rules-condition-fields]");
  await select(rule, "Depends on field").selectOption({ label: "Has purchased" });
  await select(rule, "Condition operator").selectOption("eq");
  const value = rule.getByRole("combobox", { name: /^(Choice|Boolean) value$/ });
  await value.selectOption("yes");
  await saveStudio(page, a.public_id);
  const saved = await fetchSectionDetail(request, a.public_id);
  expect(saved.content_json.components).toMatchObject([{
    question_id: "schedule", conditional: { when: "dyn:l9:has_purchased", op: "eq", value: "yes" },
  }]);

  // This control uses exactly the same gated screen and omits the payment
  // step. Its real Continue must skip A while the visitor is unpaid.
  const unpaid = await seedJourney(request, [a, b], paywall);
  await bothWidths(browser, unpaid, "unpaid-skip", async v => {
    await readyCheckout(v.page, paywall);
    await screen(v.page, paywall.public_id).locator("[data-lg-continue]").click();
    await expect(screen(v.page, b.public_id)).toBeVisible();
    await expect(screen(v.page, a.public_id)).toBeHidden();
    expect(await moments(v.page, "purchase")).toHaveLength(0);
  });
  await bothWidths(browser, journey, "purchase-guard-after-reload", async v => {
    const wall = await readyCheckout(v.page, paywall);
    await expect(wall.locator("[data-l9-pay]")).toBeHidden();
    await plan(wall, twelve).click();
    await screen(v.page, paywall.public_id).locator("[data-lg-continue]").click();
    const paymentRoot = await readyCheckout(v.page, pay);
    await expect(paymentRoot.locator("[data-l9-plan]")).toHaveCount(0);
    await summary(paymentRoot, v.answer, twelve);
    await payment(v, twelve, "buy", 1);
    await paymentRoot.getByRole("button", { name: "Fake pay" }).click();

    const screenA = screen(v.page, a.public_id);
    const back = v.page.locator("[data-lg-back]:visible");
    async function atA() {
      await expect(screenA.getByRole("radio", { name: "Morning" })).toBeVisible();
      await expect(screen(v.page, pay.public_id)).toBeHidden();
      await expect(screen(v.page, paywall.public_id)).toBeHidden();
      await expect(screen(v.page, b.public_id)).toBeHidden();
    }
    await atA();
    await back.click();
    await atA();
    await screenA.getByRole("radio", { name: "Morning" }).click();
    await screenA.locator("[data-lg-continue]").click();
    await expect(screen(v.page, b.public_id)).toBeVisible();
    await back.click();
    await atA();
    await v.page.reload();
    await ready(v.page);
    await atA();
    await back.click();
    await atA();
  });
});

test("CO-10 sale badge shows until the end date", async ({ request, browser }) => {
  const journey = await checkoutJourney(request);
  for (const sale of ["active", "ended"] as const) {
    const answer = walkOfferAnswer({ sale, exit: true });
    await bothWidths(browser, journey, "sale-" + sale, async v => {
      await answerGoal(v);
      const root = await readyCheckout(v.page, journey.checkout);
      // The same subscriptions and regular amounts are used on either side
      // of the cutoff. The offer endpoint determines whether the sale exists.
      await planPrices(root, v.answer);
      const subscriptions = v.answer.products.filter(product => !product.addon);
      for (const attribute of ["badge", "crossed"]) {
        await expect(root.locator("[data-l9-" + attribute + "]:visible")).toHaveCount(sale === "active" ? subscriptions.length : 0);
      }
      if (sale === "ended") {
        for (const product of subscriptions) {
          await expect(plan(root, product).locator("[data-l9-price]")).toHaveText(money(product.regular_cents, v.answer));
        }
      }
      await payment(v, four, "buy", 1);
    }, answer);
  }
});

test("TH-04 theme checkout tab restyles the plans", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const theme = await makeTheme(request);
  await assignTheme(request, journey, theme);
  await themeSettings(page, theme, "List", true);
  await bothWidths(browser, journey, "theme-list", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    await expect(root).toHaveAttribute("data-l9-look", "list");
    expect(await root.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-checkout-selected").trim())).toBe("filled");
    const badge = plan(root, four).locator("[data-l9-badge]");
    await expect(badge).toBeVisible();
    const colours = await badge.evaluate(el => {
      // A CSS role may serialize as hex, rgb() or a var() reference. Resolve
      // it in the badge's scope so both sides are computed background colors.
      const role = "--lg-role-success";
      const token = getComputedStyle(el).getPropertyValue(role).trim();
      const sample = document.createElement("span");
      sample.style.backgroundColor = "var(" + role + ")";
      el.append(sample);
      const expected = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return { token, expected, actual: getComputedStyle(el).backgroundColor };
    });
    expect(colours.token).not.toBe("");
    expect(colours.expected).not.toBe("rgba(0, 0, 0, 0)");
    expect(colours.actual).toBe(colours.expected);
  });
  await themeSettings(page, theme, "Cards");
  await bothWidths(browser, journey, "theme-cards", async v => {
    await answerGoal(v);
    await expect(await readyCheckout(v.page, journey.checkout)).toHaveAttribute("data-l9-look", "cards");
  });
});

test("DR-08 the plan picker exists only inside Checkout", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
  await expect((await library(page)).getByRole("button", { name: "Add Checkout", exact: true })).toBeVisible();
  // Search all tiles, including the collapsed groups.
  await expect(page.locator('[data-library-group] [data-tile][aria-label*="plan" i]')).toHaveCount(0);
  await expect(select(group, "Plans look")).toBeVisible();
  await expect(select(group, "Picked first")).toBeVisible();
  await photograph(page, "plan-settings-in-checkout");
  await bothWidths(browser, journey, "plans-in-checkout", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    await expect(root.locator("[data-l9-plan]")).toHaveCount(3);
    await expect(v.page.locator("[data-l9-plan]")).toHaveCount(3);
  });
});

test("DR-01 two themes restyle the same Checkout and the part override wins", async ({ page, request, browser }) => {
  const shared = await checkoutSection(request);
  const themed = [];
  for (const look of ["Cards", "List"] as const) {
    const journey = await checkoutJourney(request, shared);
    const theme = await makeTheme(request);
    await assignTheme(request, journey, theme);
    await themeSettings(page, theme, look);
    themed.push({ journey, look });
  }
  async function checkLook(journey: Journey, look: string, subject: string) {
    await bothWidths(browser, journey, subject, async v => {
      await answerGoal(v);
      const root = await readyCheckout(v.page, shared);
      await expect(root).toHaveAttribute("data-l9-look", look.toLowerCase());
    });
  }
  for (const { journey, look } of themed) await checkLook(journey, look, "inherited-" + look);
  const group = await openCheckout(page, shared.public_id, themed[0]!.journey.quoteId);
  await select(group, "Plans look").selectOption({ label: "Tabs" });
  await saveStudio(page, shared.public_id);
  for (const { journey, look } of themed) await checkLook(journey, "Tabs", "override-on-" + look);
});

test("DR-02 Checkout is a new part in the Dynamic group", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request, await textSection(request, "Membership"));
  await openStudio(page, journey.checkout.public_id, journey.quoteId);
  const dynamic = await library(page);
  const tile = dynamic.getByRole("button", { name: "Add Checkout", exact: true });
  await expect(tile).toHaveCount(1);
  await expect(tile).toBeVisible();
  await photograph(page, "dynamic-library");
  await tile.click();
  await select(inspector(page), "Offer from").selectOption({ label: sourceOffer });
  await inspector(page).getByRole("checkbox", { name: "Plans", exact: true }).check();
  await saveStudio(page, journey.checkout.public_id);
  await bothWidths(browser, journey, "published-dynamic-part", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    await expect(root.locator("[data-l9-plan]")).toHaveCount(3);
  });
});

test("DR-03 every option offers its whole range", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
  for (const [name, labels] of [
    ["Mode", ["Buy", "One-tap add-on"]],
    ["Plans look", ["From theme", "Cards", "List", "Tabs"]],
    ["Price shown", ["Per day", "Per week", "Total"]],
  ] as const) {
    const options = select(group, name).locator("option");
    await expect.poll(async () => (await options.allTextContents()).map(s => s.trim()).sort()).toEqual([...labels].sort());
  }
  for (const name of partNames) await expect(group.getByRole("checkbox", { name, exact: true })).toBeEnabled();
  await select(group, "Price shown").selectOption({ label: "Per week" });
  for (const name of ["Order summary", "Payment", "Guarantee line"]) {
    await group.getByRole("checkbox", { name, exact: true }).uncheck();
  }
  await saveStudio(page, journey.checkout.public_id);
  await bothWidths(browser, journey, "weekly-plans-only", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    for (const product of [week, four, twelve]) {
      await expectUnit(plan(root, product), expectedPrice(v.answer, product).perWeek, "week");
    }
    for (const attr of ["summary", "pay", "guarantee"]) await expect(root.locator("[data-l9-" + attr + "]")).toBeHidden();
  });
});

test("DR-04 offers, products and versions are picked, never typed", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const arms = await seedArms(request, journey, journey.checkout);
  const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
  for (const name of ["Offer from", "Picked first", "Most popular"]) {
    await expect(select(group, name)).toHaveJSProperty("tagName", "SELECT");
  }
  const sources = select(group, "Offer from");
  for (const label of [sourceAuction, sourceOffer]) await expect(sources.locator("option")).toContainText([label]);
  await sources.selectOption({ label: sourceOffer });
  for (const arm of arms) {
    const row = group.locator('[data-l9-variant="' + arm.label + '"]');
    const choices = select(row, "Picked first for " + arm.label);
    await expect(choices).toHaveJSProperty("tagName", "SELECT");
    await choices.selectOption({ label: arm.product.name });
  }
  // "Sign in invalid" and the other invalid-payment messages are editable copy.
  // Keep compound reference labels such as offerId and product_key in the check.
  await expect(group.getByLabel(/(?<!\binval)id|key/i).and(group.locator('input:not([type]), input[type="text"], textarea'))).toHaveCount(0);
  await saveStudio(page, journey.checkout.public_id);
  await bothWidths(browser, journey, "picked-offer-and-products", async v => {
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    const arm = arms.find(arm => arm.label === v.variantLabel)!;
    await picked(root, arm.product);
    expect(v.requests).toContainEqual(expect.objectContaining({ source: { offer: offer.id } }));
  });
});

test("DR-05 Checkout works in a lead-gen quote", async ({ request, browser }) => {
  const journey = await checkoutJourney(request);
  const quote = await json<{ activity: string }>(await request.get(LG_API + "/quotes/" + journey.quoteId), "read quote activity");
  expect(quote.activity).toBe("quote_funnel");
  await bothWidths(browser, journey, "lead-gen-checkout", async v => {
    await expect(screen(v.page, journey.checkout.public_id)).toBeHidden();
    await answerGoal(v);
    const root = await readyCheckout(v.page, journey.checkout);
    await expect(plan(root, four)).toBeVisible();
    await expect(root.locator("[data-l9-pay]").getByRole("button", { name: "Fake pay" })).toBeVisible();
    const paths = (await v.page.requests()).map(request => new URL(request.url()).pathname);
    expect(paths, "L9 visitor uses the fake PaymentHost").not.toContain("/lg/dyn/pay/prepare");
  });
});

test("VA-05 a variable inside a Checkout text", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
  const field = group.getByLabel("Guarantee text", { exact: true });
  const prefix = "Your walking goal is ";
  await field.fill(prefix);
  await field.press("End");
  const id = await field.getAttribute("id");
  expect(id).toBeTruthy();
  await group.getByRole("button", { name: "+ Variable", exact: true })
    .and(group.locator('[data-dyn-var-target="' + id + '"]')).click();
  const answers = page.getByRole("dialog", { name: "Insert a variable" }).getByRole("group", { name: "Answers", exact: true });
  const question = answers.getByRole("button");
  await expect(question).toHaveCount(1);
  await question.click();
  const span = (await field.inputValue()).match(/\{\{v:([^}]+)\}\}/);
  expect(span, "the picker inserted a variable span").not.toBeNull();
  await saveStudio(page, journey.checkout.public_id);
  expect(await savedCheckout(request, journey.checkout.public_id)).toMatchObject({
    dyn: { vars: { spans: { [span![1]!]: { var: "answer:walking_goal" } } } },
  });
  await bothWidths(browser, journey, "personalised-guarantee", async v => {
    const choice = v.page.viewportSize()!.width === desktop.width ? goalAnswers[1] : goalAnswers[0];
    await answerGoal(v, choice);
    const root = await readyCheckout(v.page, journey.checkout);
    await expect(root.locator("[data-l9-guarantee]")).toHaveText(prefix + choice);
  });
});

interface StructurePage { slots: Array<{ candidates: Array<{ section_id: string }> }> }
async function copyJourney(request: APIRequestContext, original: Journey & { checkout: Created }) {
  const copy = await json<{ public_id: string }>(await request.post(LG_API + "/quotes/" + original.quoteId + "/duplicate",
    { data: { copy_sections: true } }), "duplicate walking quote with its sections");
  expect(copy.public_id).not.toBe(original.quoteId);
  const structure = await json<{
    shared_page: StructurePage;
    funnels: Array<{ public_id: string; active_variant_public_id: string; active_variant_pages: StructurePage[] }>;
  }>(await request.get(LG_API + "/quotes/" + copy.public_id + "/structure"), "read the copy's own placements");
  const funnel = structure.funnels[0]!;
  const ids = (p: StructurePage) => p.slots.flatMap(slot => slot.candidates.map(c => c.section_id));
  const firstIds = ids(structure.shared_page);
  const checkoutIds = funnel.active_variant_pages.flatMap(ids);
  expect(firstIds).toHaveLength(1);
  expect(checkoutIds).toHaveLength(1);
  expect(firstIds[0]).not.toBe(original.first.public_id);
  expect(checkoutIds[0]).not.toBe(original.checkout.public_id);
  const first = await fetchSectionDetail(request, firstIds[0]!);
  const checkout = await fetchSectionDetail(request, checkoutIds[0]!);
  const slug = original.slug + "-copy";
  await activateQuoteOnSite(request, copy.public_id, original.siteId, slug);
  return { ...original, slug, quoteId: copy.public_id, funnelId: funnel.public_id,
    variantId: funnel.active_variant_public_id, first, checkout };
}

test("CP-01-c the copy carries Checkout settings and offer references", async ({ page, request, browser }) => {
  const original = await checkoutJourney(request, await checkoutSection(request, {
    source: { offer: offer.id }, products: [week.key, four.key, twelve.key],
    items: { [four.key]: { note: "A month of guided walks", summary_name: "Four weeks of walking" } },
  }));
  const before = await savedCheckout(request, original.checkout.public_id);
  expect(before).toMatchObject({ source: { offer: offer.id }, picked_first: four.key });
  const copy = await copyJourney(request, original);
  expect(await savedCheckout(request, copy.checkout.public_id)).toEqual(before);
  const group = await openCheckout(page, copy.checkout.public_id, copy.quoteId);
  await select(group, "Picked first").selectOption({ label: twelve.name });
  await saveStudio(page, copy.checkout.public_id);
  expect(await savedCheckout(request, copy.checkout.public_id)).toMatchObject({ source: before.source, picked_first: twelve.key });
  expect(await savedCheckout(request, original.checkout.public_id)).toEqual(before);
  for (const [journey, product] of [[original, four], [copy, twelve]] as const) {
    await bothWidths(browser, journey, "copy-isolation-" + product.key, async v => {
      await answerGoal(v);
      await picked(await readyCheckout(v.page, journey.checkout), product);
    });
  }
});

test("DN-05 the A/B test and the auction's offer reach the Checkout", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const arms = await authorArms(page, request, journey);
  await eachArm(browser, journey, arms, async (v, root, product) => {
    expect(v.requests.length).toBeGreaterThan(0);
    for (const body of v.requests) {
      expect(body).toMatchObject({ quote: journey.quoteId, source: { auction: auction.id }, visitor: expect.any(String) });
      expect(body.visitor.trim()).not.toBe("");
      expect(body.source).toEqual({ auction: auction.id });
    }
    await expect(plan(root, product)).toContainText(product.name);
    await payment(v, product, "buy", 1);
  });
});

function numbersIn(value: unknown): number[] {
  if (typeof value === "number") return [value];
  // Catch prices embedded in labels, formatted money and serialized JSON too.
  if (typeof value === "string") return (value.match(/\b\d+(?:\.\d+)?\b/g) ?? []).map(Number);
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(numbersIn) : [];
}

test("EX-08 Checkout stores references, not prices", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request);
  const cents = new Set([
    ...activeSale.products.flatMap(p => p.first_cents === undefined ? [p.regular_cents] : [p.regular_cents, p.first_cents]),
    ...activeSale.price_lists.flatMap(list => list.items.map(item => item.price_cents)),
  ]);
  for (const [label, source] of [[sourceAuction, { auction: auction.id }], [sourceOffer, { offer: offer.id }]] as const) {
    const group = await openCheckout(page, journey.checkout.public_id, journey.quoteId);
    await select(group, "Offer from").selectOption({ label });
    await select(group, "Picked first").selectOption({ label: week.name });
    await select(group, "Most popular").selectOption({ label: twelve.name });
    await saveStudio(page, journey.checkout.public_id);
    const { content_json } = await fetchSectionDetail(request, journey.checkout.public_id);
    const node = content_json.components.find(node => node.type === "Checkout");
    expect(node?.props?.source).toEqual(source);
    expect(node?.props).toMatchObject({ picked_first: week.key, most_popular: twelve.key });
    const prices = new Set([...cents].flatMap(price => [price, price / 100]));
    expect(numbersIn(content_json).filter(n => prices.has(n)), "fixture prices in the stored section").toEqual([]);
    await bothWidths(browser, journey, "referenced-" + Object.keys(source)[0], async v => {
      await answerGoal(v);
      const root = await readyCheckout(v.page, journey.checkout);
      await picked(root, week);
      expect(v.requests).toContainEqual(expect.objectContaining({ source }));
      await planPrices(root, v.answer);
    });
  }
});
