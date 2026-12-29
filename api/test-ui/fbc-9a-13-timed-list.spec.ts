import { openPlace } from "../test/helpers/quote-tabs";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { createProductOffer } from "./dyn-l8-seed";
import { checkoutJourney, goalAnswers, textSection } from "./dyn-l9-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { IPHONE_UA, LG_API, ORIGIN, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, viewport: { width: 1280, height: 800 }, locale: "en-US",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.setTimeout(120_000);

type Journey = Awaited<ReturnType<typeof checkoutJourney>>;
const listName = "Timer discount";
const timerName = "Paywall 10 min";

function studioUrl(journey: Journey) {
  return "/admin/leadgen/sections/" + journey.checkout.public_id + "/edit?quote_id=" + journey.quoteId;
}

async function saveCheckout(page: Page, request: APIRequestContext, journey: Journey) {
  const id = journey.checkout.public_id;
  const before = await page.evaluate(() => performance.timeOrigin);
  await page.locator("#lg-section-save").click();
  // A clean PATCH immediately replaces the document. Read its real reply
  // before Chromium can discard the body along with the previous Studio.
  const path = LG_API + "/sections/" + id;
  let hasProblems: boolean | undefined;
  await page.route(path, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const reply = await route.fetch();
    if (reply.status() === 200) hasProblems = Boolean((await reply.json()).problems?.length);
    await route.fulfill({ response: reply });
  });
  try {
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === path),
      page.getByRole("button", { name: "Save for all", exact: true }).click(),
    ]);
    expect(saved.status()).toBe(200);
    expect(hasProblems).toBeDefined();
  } finally {
    await page.unroute(path);
  }
  // Only a clean save navigates. Wait for the new Studio document before reopening the part.
  if (hasProblems) {
    await expect(page.locator("[data-studio-save-problems]")).toBeVisible();
  } else {
    await page.waitForFunction(previous => performance.timeOrigin !== previous, before);
    await page.waitForLoadState("load");
  }
  const section = await fetchSectionDetail(request, id);
  const checkouts = section.content_json.components.filter(part => part.type === "Checkout");
  expect(checkouts).toHaveLength(1);
  return checkouts[0]!;
}

async function showDiscount(page: Page) {
  const plans = page.locator('[data-insp-entry="part-plan-cards"]:visible');
  await plans.locator('[data-insp-tab-btn="Content"]').click();
  const discount = '[data-insp-control="part-plan-cards/action/discount-while-a-timer-runs"]';
  const row = plans.locator(discount);
  const more = plans.locator(`details[data-part-fold="More"]:not([open]):has(${discount}) > summary`);
  if (await more.isVisible()) await more.click();
  await expect(row).toBeVisible();
  return row;
}

// A short list becomes a row of buttons when both captions fit.
function choice(row: Locator, name: string) {
  const select = row.getByRole("combobox", { name, exact: true });
  const buttons = row.getByRole("group", { name, exact: true });
  return {
    selected: select.locator("option:checked").or(buttons.locator('button[aria-pressed="true"]')),
    async pick(label: string) {
      const button = buttons.getByRole("button", { name: label, exact: true });
      await expect(select.or(button)).toBeVisible();
      if (await button.isVisible()) await button.click();
      else await select.selectOption({ label });
    },
  };
}

async function visitPrices(browser: Browser, journey: Journey, timerRunning: boolean) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", userAgent: IPHONE_UA });
  try {
    const page = await context.newPage();
    if (timerRunning) await page.clock.install();
    expect((await page.goto(shellUrl(journey.host, journey.slug)))?.status()).toBe(200);
    await ready(page);
    const first = page.locator(`[data-lg-section-id="${journey.first.public_id}"]`);
    await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
    await first.locator("[data-lg-continue]").click();
    const plan = page.locator(`[data-lg-section-id="${journey.checkout.public_id}"] [data-l9-plan]`);
    await expect(plan).toBeVisible();
    const price = plan.locator("[data-l9-price]");
    await expect(price).toHaveText(timerRunning ? "$18.00" : "$24.00");
    if (timerRunning) {
      await expect(plan.locator("[data-l9-crossed]")).toHaveText("$24.00");
      await page.clock.fastForward(601_000);
      await expect(price).toHaveText("$24.00");
    }
    await expect(plan.locator("[data-l9-crossed]")).toBeHidden();
  } finally {
    await context.close();
  }
}

test("Checkout keeps a timer discount through both Studio saves and uses regular prices until it is paired", async ({ page, request, browser }) => {
  const journey = await checkoutJourney(request, await textSection(request, "Membership plans"));
  const offer = await createProductOffer(request, {
    name: "Walking plan " + journey.quoteId, provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 2400,
      interval: { unit: "week", count: 4 }, provider_ref: "price_c26_plan", labels: [] }],
    price_lists: [{ key: "new_2", name: listName, kind: "extra",
      items: [{ product: "new_1", price_cents: 1800, provider_ref: "price_c26_discount" }] }],
    codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
  });
  const listKey = offer.price_lists[0]!.key;
  await page.goto(studioUrl(journey));
  await page.locator('[data-rail-tab="add"]').click();
  const group = page.locator("details[data-part-group]:visible").filter({ has: page.locator('[data-part-id="part-checkout"]') });
  if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
  await group.locator('[data-part-id="part-checkout"]:visible').click();
  const checkout = page.locator('[data-insp-entry="part-checkout"]:visible');
  await checkout.locator("#l9-source:visible").selectOption("offer:" + offer.id);
  const selected = page.locator("[data-outline-qid][data-outline-selected]:visible");
  const id = await selected.getAttribute("data-outline-qid");
  await checkout.getByRole("switch", { name: "Payment", exact: true }).uncheck();
  // Reopen the same part. With Payment off the inspector draws Plan cards.
  await page.locator("[data-outline-current-section]").click();
  await page.locator(`[data-outline-qid="${id}"] [data-outline-row="part"]`).click();
  const fields = await showDiscount(page);
  const list = choice(fields, "Price list");
  const timer = choice(fields, "Timer");
  const warning = fields.locator('[role="status"]').filter({ hasText: /^Pick a timer\b/ });
  const [variables] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === LG_API + "/dyn/variables"),
    list.pick(listName),
  ]);
  expect(variables.ok()).toBe(true);
  const catalogue = await variables.json() as { groups: Array<{ items: Array<{ id: string }> }> };
  expect(catalogue.groups.flatMap(g => g.items).filter(item => item.id.startsWith("timer:"))).toEqual([]);
  await expect(timer.selected).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();

  const pending = await saveCheckout(page, request, journey);
  expect(pending.props?.timed_list).toEqual({ list: listKey });
  const reopen = studioUrl(journey) + "&q=" + encodeURIComponent(pending.question_id) + "&tab=content";
  await page.goto(reopen);
  await showDiscount(page);
  await expect(list.selected).toHaveText(listName);
  await expect(timer.selected).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();
  await visitPrices(browser, journey, false);

  await page.goto("/admin/leadgen/quotes/" + journey.quoteId + "/edit");
  await openPlace(page, "dyn-variables");
  await page.locator('[data-insp-entry="fn-values"] [data-insp-tab-btn="Timer"]').click();
  const values = page.locator("[data-l1-vars]:visible");
  await values.getByRole("button", { name: "+ New timer", exact: true }).click();
  await values.getByLabel("Timer name", { exact: true }).fill(timerName);
  await values.getByLabel("Starts when", { exact: true }).selectOption(journey.checkout.public_id);
  await values.getByLabel("Minutes", { exact: true }).fill("10");
  await values.getByRole("button", { name: "Save timer", exact: true }).click();
  const timerRow = values.locator('[data-l1-row^="timer:"]:visible').filter({ hasText: timerName });
  await expect(timerRow).toHaveCount(1);
  const timerId = (await timerRow.getAttribute("data-l1-row"))!.slice("timer:".length);
  expect(timerId).toMatch(/^t\d+$/);
  const [stored] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === LG_API + "/dyn/l1/variables"),
    values.getByRole("button", { name: "Save values", exact: true }).click(),
  ]);
  expect(stored.ok()).toBe(true);
  await expect(values.locator("[data-l1-status]")).toHaveText("Saved");

  await page.goto(reopen);
  await showDiscount(page);
  await expect(timer.selected).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();
  await visitPrices(browser, journey, false);
  await timer.pick(timerName);
  await expect(timer.selected).toHaveText(timerName);
  await expect(warning).toBeHidden();
  const paired = await saveCheckout(page, request, journey);
  expect(paired.props?.timed_list).toEqual({ list: listKey, timer: timerId });
  await page.goto(reopen);
  await showDiscount(page);
  await expect(list.selected).toHaveText(listName);
  await expect(timer.selected).toHaveText(timerName);
  await expect(warning).toBeHidden();
  await visitPrices(browser, journey, true);
});
