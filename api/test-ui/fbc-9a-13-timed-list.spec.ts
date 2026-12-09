import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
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
  const [saved] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === LG_API + "/sections/" + id),
    page.locator("#lg-section-save").click(),
  ]);
  expect(saved.status()).toBe(200);
  const section = await fetchSectionDetail(request, id);
  const checkouts = section.content_json.components.filter(part => part.type === "Checkout");
  expect(checkouts).toHaveLength(1);
  return checkouts[0]!;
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
  const library = page.locator('[data-library-group="dynamic"]');
  const toggle = library.locator("[data-library-group-toggle]");
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  await library.getByRole("button", { name: "Add Checkout", exact: true }).click();
  const checkout = page.locator('[data-dyn-group="checkout"]');
  await checkout.getByRole("combobox", { name: "Offer from", exact: true }).selectOption("offer:" + offer.id);
  await checkout.getByRole("checkbox", { name: "Payment", exact: true }).uncheck();
  const fields = checkout.getByRole("group", { name: "Discount while a timer runs", exact: true });
  const list = fields.getByLabel("Price list", { exact: true });
  const timer = fields.getByLabel("Timer", { exact: true });
  const warning = fields.getByText("Pick a timer", { exact: true });
  const [variables] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === LG_API + "/dyn/variables"),
    list.selectOption({ label: listName }),
  ]);
  expect(variables.ok()).toBe(true);
  const catalogue = await variables.json() as { groups: Array<{ items: Array<{ id: string }> }> };
  expect(catalogue.groups.flatMap(g => g.items).filter(item => item.id.startsWith("timer:"))).toEqual([]);
  await expect(timer.locator("option:checked")).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();

  const pending = await saveCheckout(page, request, journey);
  expect(pending.props?.timed_list).toEqual({ list: listKey });
  const reopen = studioUrl(journey) + "&q=" + encodeURIComponent(pending.question_id) + "&tab=content";
  await page.goto(reopen);
  await expect(list.locator("option:checked")).toHaveText(listName);
  await expect(timer.locator("option:checked")).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();
  await visitPrices(browser, journey, false);

  // The current quote editor registers the Values tools under the Variables tab.
  await page.goto("/admin/leadgen/quotes/" + journey.quoteId + "/edit");
  await page.getByRole("button", { name: "Variables", exact: true }).click();
  const values = page.locator("[data-l1-vars]");
  await values.getByRole("button", { name: "New timer", exact: true }).click();
  await values.getByLabel("Timer name", { exact: true }).fill(timerName);
  await values.getByLabel("Starts when", { exact: true }).selectOption(journey.checkout.public_id);
  await values.getByLabel("Minutes", { exact: true }).fill("10");
  await values.getByRole("button", { name: "Save timer", exact: true }).click();
  await values.getByRole("button", { name: "Save variables", exact: true }).click();
  await expect(values.locator("[data-l1-status]")).toHaveText("Saved");

  await page.goto(reopen);
  await expect(timer.locator("option:checked")).toHaveText("Waiting for a timer");
  await expect(warning).toBeVisible();
  await visitPrices(browser, journey, false);
  const [timerId] = await timer.selectOption({ label: timerName });
  expect(timerId).toMatch(/^t\d+$/);
  await expect(warning).toBeHidden();
  const paired = await saveCheckout(page, request, journey);
  expect(paired.props?.timed_list).toEqual({ list: listKey, timer: timerId });
  await page.goto(reopen);
  await expect(list.locator("option:checked")).toHaveText(listName);
  await expect(timer.locator("option:checked")).toHaveText(timerName);
  await expect(warning).toBeHidden();
  await visitPrices(browser, journey, true);
});
