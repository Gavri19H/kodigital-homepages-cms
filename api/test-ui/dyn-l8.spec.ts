import { randomBytes, randomUUID } from "node:crypto";
import { openPlace } from "../test/helpers/quote-tabs";
import { expect, test, type APIRequestContext, type Locator, type Page, type TestInfo } from "@playwright/test";
import {
  attachCheckout, createAuction, createProductOffer, L8_API, PAYPRO_EXCLUDED_US_STATES, putMembers, seedL8Quote,
  seedLeadgenParticipants, utcDay, VARIANT_FACT, walkLikeOffer,
  type Member, type OfferDoc, type OfferPriceList, type OfferProduct, type SavedOffer,
} from "./dyn-l8-seed";
import { CONTINUE_ONLY, createSection, json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

const L8_ADMIN = "/admin/leadgen/dyn/l8";
const desktop = { width: 1280, height: 800 };
const viewports = [{ width: 375, height: 812 }, desktop];
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.use({ viewport: desktop, timezoneId: "UTC" }); // datetime-local and the visitor's ISO dates
test.describe.configure({ timeout: 120_000 });

let adminRequest: APIRequestContext;
test.beforeEach(async ({ request }) => { adminRequest = request; });

type Quote = Awaited<ReturnType<typeof seedL8Quote>>;
type Scope = Locator | Page;
const field = (scope: Scope, label: string) => scope.getByLabel(label, { exact: true });
const button = (scope: Scope, name: string) => scope.getByRole("button", { name, exact: true });
const editorUrl = (id: string) => `${L8_ADMIN}/offers/${id}`;
const auctionUrl = (id: string) => `/admin/leadgen/auction/${id}/edit`;
const listKinds = { sale: "Sale until a date", extra: "Extra, applied by a button", code: "Code" };
const productKinds = { subscription: "Subscription", one_time: "One-time" };
const periodUnits = { week: "Weeks", month: "Months", once: "One time" };
const codeKinds = { discount: "Discount", referral: "Referral" };
const providers = { stripe: "Stripe", paypro: "PayPro" };
const modes = { test: "Test", live: "Live" };
const currencyModes = { offer: "Offer currency only", visitor: "Visitor's currency" };

interface OfferRequest {
  quote: string;
  source: { offer: string } | { auction: string };
  visitor: string;
  test?: string;
  force?: string;
  codes?: { discount?: string; referral?: string };
}

interface OfferAnswer {
  offer: Pick<SavedOffer, "id" | "name" | "provider" | "mode"> & { wallets: OfferDoc["settings"]["wallets"] };
  products: Array<Omit<OfferProduct, "provider_ref" | "labels"> & { id: string; key: string }>;
  price_lists: Array<Omit<OfferPriceList, "items"> & {
    id: string; key: string; items: Array<{ product: string; price_cents: number }>;
  }>;
  applied: { sale?: string; code?: { code: string; kind: string; list?: string } };
  currency: { code: string; display: string; rate: number; decimals: number };
  arm: "fixed" | "split" | "only_one" | "forced";
  ticket: string;
}

async function offerAnswer(
  visitorPage: Page, quote: Quote, source: OfferRequest["source"],
  options: Partial<Omit<OfferRequest, "quote" | "source">> = {},
) {
  const req: OfferRequest = { quote: quote.quotePublicId, source, visitor: randomUUID(), ...options };
  if ("auction" in source || (!req.test && !req.force)) await attachCheckout(adminRequest, quote, source);
  const response = await visitorPage.evaluate(async payload => {
    const res = await fetch("/lg/dyn/l8/offer", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    return {
      status: res.status, contentType: res.headers.get("content-type"), cacheControl: res.headers.get("cache-control"),
      body: res.ok ? await res.json() as OfferAnswer : null,
    };
  }, req);
  expect(response.status, "same-origin offer answer").toBe(200);
  return { ...response, body: response.body! };
}

async function openQuote(page: Page, quote: Quote, search = "") {
  const url = shellUrl(quote.host, quote.slug, search);
  expect((await page.goto(url))?.status(), "open the activated quote").toBe(200);
  expect(new URL(page.url()).origin).toBe(new URL(url).origin);
  await ready(page);
}

async function screenshot(page: Page, testInfo: TestInfo) {
  const { width, height } = page.viewportSize()!;
  await page.screenshot({ fullPage: true, path: testInfo.outputPath(`${testInfo.title.split(" ")[0]}-${width}x${height}.png`) });
}

async function visitBoth(
  admin: Page, quote: Quote, check: (visitor: Page) => Promise<void>,
  options: { evidence?: TestInfo; search?: string } = {},
) {
  for (const viewport of viewports) {
    const visitor = await admin.context().newPage();
    try {
      await visitor.setViewportSize(viewport);
      await openQuote(visitor, quote, options.search);
      await check(visitor);
      if (options.evidence) await screenshot(visitor, options.evidence);
    } finally {
      await visitor.close();
    }
  }
}

async function adminScreenshots(page: Page, testInfo: TestInfo) {
  // All operator actions use the desktop viewport. Also capture the resulting form at phone size.
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await screenshot(page, testInfo);
  }
}

async function submit(page: Page, control: Locator, method: string, path: string, status: number) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === method && new URL(r.url()).pathname === path),
    control.click(),
  ]);
  expect(response.status(), `${method} ${path}`).toBe(status);
  return response;
}

async function saveExisting(page: Page, offer: SavedOffer) {
  await submit(page, button(page, "Save offer"), "PUT", `${L8_API}/offers/${offer.id}`, 200);
  await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
}

async function rowAt(scope: Scope, attribute: string, add: string, index = 0) {
  const rows = scope.locator(`[${attribute}]`);
  if (await rows.count() <= index) await button(scope, add).click();
  const row = rows.nth(index);
  await expect(row).toBeVisible();
  return row;
}

// Keep each typed value and its post-reload assertion together. Locators resolve
// against the new document on reload, including for dynamically added form rows.
function trackedEdits() {
  const checks: Array<() => Promise<void>> = [];
  return {
    async fill(scope: Scope, label: string, value: string | number) {
      const control = field(scope, label);
      if (await control.evaluate(el => el.tagName === "SELECT")) await control.selectOption(String(value));
      else await control.fill(String(value));
      if (typeof value === "number") {
        checks.push(() => expect.poll(async () => {
          const saved = await control.inputValue();
          return saved.trim() === "" ? null : Number(saved);
        }, { message: label }).toBe(value));
      } else {
        checks.push(() => expect(control).toHaveValue(value));
      }
    },
    async select(scope: Scope, name: string, label: string) {
      const select = field(scope, name);
      const selected = select.getByRole("option", { name: label, exact: true, selected: true, includeHidden: true });
      if (await select.isEnabled()) await select.selectOption({ label });
      else await expect(selected).toHaveCount(1); // A one-time item can already have its period fixed.
      checks.push(() => expect(selected).toHaveCount(1));
    },
    async toggle(scope: Scope, label: string, checked: boolean) {
      const control = field(scope, label);
      await control.setChecked(checked);
      checks.push(() => expect(control).toBeChecked({ checked }));
    },
    async verify() {
      for (const check of checks) await check();
    },
  };
}

function editorOffer(): OfferDoc {
  const doc = walkLikeOffer("stripe");
  doc.name = "Walk plans";
  const trial = doc.products.find(p => p.kind === "subscription" && p.interval.count === 1)!;
  const renewal = doc.products.find(p => p.key === trial.renews_into)!;
  const addon = doc.products.find(p => p.addon)!;
  doc.products = [trial, { ...renewal, renews_into: undefined }, addon];
  for (const list of doc.price_lists) list.items = list.items.filter(item => doc.products.some(p => p.key === item.product));
  return doc;
}

async function enterOffer(page: Page, doc: OfferDoc) {
  const form = page.locator("#l8-offer");
  const edit = trackedEdits();
  await edit.fill(form, "Offer name", doc.name);
  await edit.toggle(form, providers[doc.provider], true);
  await edit.toggle(form, modes[doc.mode], true);
  const productCards = form.locator("[data-l8-product]");
  for (const [i, product] of doc.products.entries()) {
    const card = await rowAt(form, "data-l8-product", "Add product", i);
    await edit.fill(card, "Product name", product.name);
    await edit.select(card, "Kind", productKinds[product.kind]);
    await edit.toggle(card, "Add-on", product.addon);
    await edit.fill(card, "Regular price", product.regular_cents / 100);
    if (product.first_cents !== undefined) await edit.fill(card, "First price", product.first_cents / 100);
    await edit.select(card, "Period unit", periodUnits[product.interval.unit]);
    if (product.interval.unit !== "once") await edit.fill(card, "Billing period", product.interval.count);
    if (product.trial_days !== undefined) await edit.fill(card, "Trial days", product.trial_days);
    await edit.fill(card, "Provider price or product ID", product.provider_ref);
    for (const [j, label] of product.labels.entries()) {
      const row = await rowAt(card, "data-l8-product-label", "Add product label", j);
      await edit.fill(row, "Label name", label.name);
      await edit.fill(row, "Value", label.text);
    }
  }
  for (const [i, product] of doc.products.entries()) {
    if (product.renews_into) {
      const target = doc.products.find(p => p.key === product.renews_into)!;
      await edit.select(productCards.nth(i), "Renews into", target.name);
    }
  }
  for (const [i, list] of doc.price_lists.entries()) {
    const card = await rowAt(form, "data-l8-pricelist", "Add price list", i);
    await edit.fill(card, "List name", list.name);
    await edit.select(card, "List kind", listKinds[list.kind]);
    if (list.label) await edit.fill(card, "Badge text", list.label);
    if (list.starts_at) await edit.fill(card, "Starts", list.starts_at.slice(0, 16));
    if (list.ends_at) await edit.fill(card, "Ends", list.ends_at.slice(0, 16));
    for (const item of list.items) {
      const { name } = doc.products.find(p => p.key === item.product)!;
      await edit.fill(card, `Price for ${name}`, item.price_cents / 100);
      await edit.fill(card, `Coupon or price ID for ${name}`, item.provider_ref);
    }
  }
  await edit.toggle(form, "Codes from the link", doc.codes.from_link);
  for (const [i, code] of doc.codes.items.entries()) {
    const row = await rowAt(form, "data-l8-code", "Add code", i);
    await edit.fill(row, "Code", code.code);
    await edit.select(row, "Code kind", codeKinds[code.kind]);
    if (code.list !== undefined) await edit.select(row, "Price list", doc.price_lists.find(l => l.key === code.list)!.name);
  }
  const { wallets, currency, labels, ltv } = doc.settings;
  await edit.toggle(form, "Apple Pay", wallets.apple_pay);
  await edit.toggle(form, "Google Pay", wallets.google_pay);
  await edit.toggle(form, currencyModes[currency.show], true);
  await edit.fill(form, "Offer currency", currency.code);
  for (const [i, rate] of currency.rates.entries()) {
    const row = await rowAt(form, "data-l8-rate", "Add rate", i);
    await edit.fill(row, "Country", rate.country);
    await edit.fill(row, "Currency", rate.currency);
    await edit.fill(row, "Rate", rate.rate);
    await edit.fill(row, "Decimals", rate.decimals);
  }
  for (const [i, label] of labels.entries()) {
    const row = await rowAt(form, "data-l8-label", "Add label", i);
    await edit.fill(row, "Label name", label.name);
    if ("text" in label.source) {
      await edit.select(row, "Value from", "Fixed text");
      await edit.fill(row, "Value", label.source.text);
    } else {
      expect(label.source.fact).toBe(VARIANT_FACT.id);
      await edit.select(row, "Value from", VARIANT_FACT.label);
    }
    for (const [target, title] of [["customer", "Customer"], ["subscription", "Subscription"], ["payment", "Payment"]] as const) {
      await edit.toggle(row, title, label.on.includes(target));
    }
  }
  await edit.toggle(form, "Use the value forecast", ltv.enabled);
  if (ltv.url !== undefined) await edit.fill(form, "Forecast address", ltv.url);
  await edit.fill(form, "Cache seconds", ltv.cache_seconds);
  await edit.fill(form, "Wait at most (ms)", ltv.timeout_ms);
  return edit;
}

function expectTypedOffer(answer: OfferAnswer, typed: OfferDoc, id: string, withCode: boolean) {
  expect(answer.offer).toMatchObject({
    id, name: typed.name, provider: typed.provider, mode: typed.mode, wallets: typed.settings.wallets,
  });
  expect(answer.currency.code).toBe(typed.settings.currency.code);
  expect(answer.products.map(p => p.name)).toEqual(typed.products.map(p => p.name));
  // Resolve permanent keys by the names the operator entered. Expected prices,
  // renewal targets, intervals, list contents and wallet settings all come from the form inputs.
  const savedKey = (temporary: string) => {
    const name = typed.products.find(p => p.key === temporary)!.name;
    const key = answer.products.find(p => p.name === name)!.key;
    expect(key).toBeTruthy();
    return key;
  };
  for (const [i, product] of typed.products.entries()) {
    const { kind, addon, regular_cents, interval } = product;
    expect(answer.products[i]).toMatchObject({
      kind, addon, regular_cents, interval,
      ...(product.first_cents !== undefined && { first_cents: product.first_cents }),
      ...(product.trial_days !== undefined && { trial_days: product.trial_days }),
      ...(product.renews_into && { renews_into: savedKey(product.renews_into) }),
    });
  }
  const lists = typed.price_lists.filter(l => withCode || l.kind !== "code");
  expect(answer.price_lists).toHaveLength(lists.length);
  for (const list of lists) {
    const saved = answer.price_lists.find(l => l.name === list.name);
    expect(saved).toMatchObject({ kind: list.kind, ...(list.label && { label: list.label }) });
    if (list.ends_at) expect(Date.parse(saved!.ends_at!)).toBe(Date.parse(list.ends_at));
    expect(saved!.items).toHaveLength(list.items.length);
    for (const item of list.items) {
      expect(saved!.items).toContainEqual(expect.objectContaining({ product: savedKey(item.product), price_cents: item.price_cents }));
    }
  }
}

test("CO-01 product offer editor saves every field and the offer answer returns it", async ({ page, request }, testInfo) => {
  const quote = await seedL8Quote(request);
  const typed = editorOffer();
  await page.goto(`${L8_ADMIN}/offers`);
  await page.getByRole("link", { name: "+ New product offer", exact: true }).click();
  const edits = await enterOffer(page, typed);
  const offersPath = `${L8_API}/offers`;
  let createdBody!: string;
  // The editor navigates on creation. Read the server's reply before delivering it to the page.
  await page.route(offersPath, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    createdBody = await response.text();
    await route.fulfill({ response });
  });
  try {
    await submit(page, button(page, "Save offer"), "POST", offersPath, 201);
  } finally {
    await page.unroute(offersPath);
  }
  const { id } = JSON.parse(createdBody) as SavedOffer;
  expect(id).toMatch(/^lgpo_/);
  await page.waitForURL(url => url.pathname === editorUrl(id));
  await page.reload();
  await edits.verify();
  await expect(page.locator("[data-l8-product]")).toHaveCount(typed.products.length);
  await expect(page.locator("[data-l8-pricelist]")).toHaveCount(typed.price_lists.length);
  await visitBoth(page, quote, async visitor => {
    const source = { offer: id };
    const plain = await offerAnswer(visitor, quote, source);
    expectTypedOffer(plain.body, typed, id, false);
    const coded = await offerAnswer(visitor, quote, source, { codes: { discount: typed.codes.items[0]!.code } });
    expectTypedOffer(coded.body, typed, id, true);
  }, { evidence: testInfo });
});

async function productAuction(request: APIRequestContext) {
  const quote = await seedL8Quote(request);
  const auction = await createAuction(request, quote.quoteId);
  const stripe = await createProductOffer(request, walkLikeOffer("stripe"));
  const paypro = await createProductOffer(request, walkLikeOffer("paypro"));
  return { quote, auction, stripe, paypro };
}

async function pickRecord(select: Locator, name: string) {
  // The name identifies the record even if the option also displays its provider.
  const option = select.getByRole("option", { name, includeHidden: true });
  await expect(option).toHaveCount(1);
  await select.selectOption({ label: await option.evaluate((el: HTMLOptionElement) => el.label) });
}

function visitorKeys(count: number, start: number) {
  // Repeatable, distinct UUIDs. The public answer decides which side of the split each gets.
  return Array.from({ length: count }, (_, i) =>
    `a1566ce1-a7d3-42d6-899a-${(start + i).toString(16).padStart(12, "0")}`);
}

async function sampleAuction(page: Page, quote: Quote, id: string, keys: string[]) {
  const winners = [];
  for (const visitor of keys) {
    const { body } = await offerAnswer(page, quote, { auction: id }, { visitor });
    winners.push({ id: body.offer.id, provider: body.offer.provider });
  }
  return winners;
}

async function setShares(page: Page, auctionId: string, members: Member[]) {
  for (const { offer, share } of members) {
    await field(page.locator(`[data-l8-member="${offer}"]`), "Share %").fill(String(share));
  }
  await submit(page, button(page, "Save shares"), "PUT", `${L8_API}/auctions/${auctionId}/members`, 200);
}

async function ruleCondition(page: Page, i: number, name: string, condition: string) {
  const fields = field(page, "Field");
  if (await fields.count() <= i) await button(page, "+ Add condition").click();
  await fields.nth(i).selectOption({ label: name });
  await field(page, "Condition").nth(i).selectOption({ label: condition });
}

async function addRegionRules(page: Page, auctionId: string, offer: SavedOffer) {
  const rulesPath = `${L8_API}/auctions/${auctionId}/rules`;
  const exclude = async () => {
    await pickRecord(field(page, "Rule offer"), offer.name);
    await page.getByRole("group", { name: "Rule", exact: true }).getByRole("button", { name: "Never for visitors who match" }).click();
  };
  await exclude();
  await ruleCondition(page, 0, "Country", "is (=)");
  await field(page, "Value").fill("US");
  await ruleCondition(page, 1, "State", "in list");
  const entry = field(page, "New value");
  for (const state of PAYPRO_EXCLUDED_US_STATES) {
    await entry.fill(state);
    await entry.press("Enter");
  }
  await submit(page, button(page, "Add rule"), "POST", rulesPath, 201);
  await page.reload();
  await expect(page.locator("[data-l8-rule]")).toHaveCount(1);

  await exclude();
  await ruleCondition(page, 0, "Region known", "is (=)");
  await field(page, "Answer").selectOption({ label: "No" });
  await submit(page, button(page, "Add rule"), "POST", rulesPath, 201);
  await page.reload();
  await expect(page.locator("[data-l8-rule]")).toHaveCount(2);
}

test("CO-07 split by percentage, region rules and a returning visitor keeps the same offer", async ({ page, request }, testInfo) => {
  test.setTimeout(240_000);
  const { quote, auction, stripe, paypro } = await productAuction(request);
  const id = auction.public_id;
  await page.goto(`${L8_ADMIN}/auctions/${id}`);
  await expect(page.getByRole("heading", { name: `${auction.auction_name} · Product offers`, exact: true })).toBeVisible();
  for (const member of [stripe, paypro]) {
    await pickRecord(field(page, "Product offer"), member.name);
    await button(page, "Add").click();
    await expect(field(page.locator(`[data-l8-member="${member.id}"]`), "Share %")).toBeVisible();
  }

  for (const [i, winner] of [stripe, paypro].entries()) {
    await setShares(page, id, [stripe, paypro].map(o => ({ offer: o.id, share: o.id === winner.id ? 100 : 0 })));
    const keys = visitorKeys(20, i * 20);
    await visitBoth(page, quote, async visitor => {
      const picks = await sampleAuction(visitor, quote, id, keys);
      expect(picks).toEqual(keys.map(() => ({ id: winner.id, provider: winner.provider })));
    });
  }

  await setShares(page, id, [stripe, paypro].map(o => ({ offer: o.id, share: 50 })));
  const keys = visitorKeys(40, 40);
  await visitBoth(page, quote, async visitor => {
    const first = await sampleAuction(visitor, quote, id, keys);
    expect(new Set(first.map(p => p.id))).toEqual(new Set([stripe.id, paypro.id]));
    await visitor.reload();
    await ready(visitor);
    const returning = await sampleAuction(visitor, quote, id, keys);
    expect(returning).toEqual(first);
  }, { evidence: testInfo });

  await setShares(page, id, [{ offer: stripe.id, share: 100 }, { offer: paypro.id, share: 0 }]);
  await addRegionRules(page, id, paypro);
  const regions = [
    ...PAYPRO_EXCLUDED_US_STATES.map(state => ({ country: "US", state, excludesPaypro: true })),
    { country: "US", state: "", excludesPaypro: true },
    { country: "", state: "NY", excludesPaypro: true },
    { country: "JP", state: "13", excludesPaypro: false },
    { country: "US", state: "NY", excludesPaypro: false },
    { country: "JP", state: "CA", excludesPaypro: false },
  ];
  for (const { country, state, excludesPaypro } of regions) {
    await field(page, "Country").fill(country);
    await field(page, "State or region").fill(state);
    await field(page, "Visitor key").fill(randomUUID());
    const result = await submit(page, button(page, "Try"), "POST", `${L8_API}/auctions/${id}/try`, 200);
    const preview = await result.json();
    expect(preview.offer).toMatchObject({ id: stripe.id, provider: stripe.provider });
    expect(preview.excluded).toEqual(excludesPaypro ? [{ offer: paypro.id, reason: "rule_exclude" }] : []);
    await expect(page.locator("[data-l8-try-result]")).toContainText(stripe.name);
  }
});

test("PAY-01 forcing link reaches the PayPro offer while the split stays Stripe 100", async ({ page, request }, testInfo) => {
  const { quote, auction, stripe, paypro } = await productAuction(request);
  const members = [{ offer: stripe.id, share: 100 }, { offer: paypro.id, share: 0 }];
  await putMembers(request, auction.public_id, members);
  await page.goto(`/admin/leadgen/quotes/${quote.quotePublicId}/edit`);
  await openPlace(page, "dyn-flow");
  await page.locator('[data-panel="dyn-flow"] [data-insp-screen="scr-test-links"]').click();
  const flow = page.locator('[data-insp-entry="scr-test-links"]:visible');
  await pickRecord(flow.locator('[data-insp-control$="/force-a-product-offer"] select:visible'), paypro.name);
  const mark = flow.locator('[data-insp-control$="/mark-as-a-test-visit"]').getByRole("switch");
  await expect(mark).toBeChecked();
  const link = flow.locator('[data-insp-control$="/test-link"] [data-insp-input]:visible');
  const source = { auction: auction.public_id };

  for (const [param, otherParam, requestField] of [["lg_test", "lg_offer", "test"], ["lg_offer", "lg_test", "force"]] as const) {
    if (requestField === "force") await mark.uncheck();
    const make = flow.locator('[data-insp-action="test-link"]:visible').filter({ hasText: /^Make test link$/ });
    const response = await submit(page, make, "POST", `${L8_API}/test-link`, 200);
    await expect(link).toHaveJSProperty("readOnly", true);
    expect(response.request().postDataJSON()).toEqual({ quote: quote.quotePublicId, mark: requestField === "test", force: paypro.id });
    await expect.poll(async () => {
      const value = await link.inputValue();
      return value !== "" && new URL(value).searchParams.has(param);
    }).toBe(true);
    const url = new URL(await link.inputValue());
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe(quote.host);
    expect(url.pathname).toBe(new URL(shellUrl(quote.host, quote.slug)).pathname);
    expect(url.searchParams.has(otherParam)).toBe(false);

    await visitBoth(page, quote, async visitorPage => {
      const visitor = randomUUID();
      const token = new URL(visitorPage.url()).searchParams.get(param);
      expect(Boolean(token), "token from the landing URL").toBe(true);
      const forced = await offerAnswer(visitorPage, quote, source, { visitor, [requestField]: token! });
      expect(forced.body.offer).toMatchObject({ id: paypro.id, provider: paypro.provider });
      expect(forced.body.arm).toBe("forced");
      await openQuote(visitorPage, quote);
      const normal = await offerAnswer(visitorPage, quote, source, { visitor });
      expect(normal.body.offer).toMatchObject({ id: stripe.id, provider: stripe.provider });
      expect(normal.body.arm).not.toBe("forced");
    }, { search: url.search, evidence: requestField === "force" ? testInfo : undefined });

    const saved = await json<{ members: Member[] }>(await request.get(`${L8_API}/auctions/${auction.public_id}/members`), "shares after forcing");
    expect(saved.members).toHaveLength(members.length);
    for (const member of members) expect(saved.members).toContainEqual(expect.objectContaining(member));
  }
});

// Network traces record PUT bodies. Give the vault case its own recording settings.
const vaultTest = test.extend({ trace: "off", video: "off", screenshot: "off" });

vaultTest("SF-06 key fields are masked and never echoed", async ({ page, request }, testInfo) => {
  const keys = page.locator("[data-l8-keys]");
  const checkMasks = async (provider: OfferDoc["provider"], mode: OfferDoc["mode"]) => {
    const offer = await createProductOffer(request, { ...walkLikeOffer(provider), mode });
    await page.goto(editorUrl(offer.id));
    const rows = keys.locator("[data-l8-key]");
    await expect(rows.first()).toBeVisible();
    const masks = await rows.evaluateAll(elements => elements.map(row =>
      Array.from(row.querySelectorAll("input"), input => [input.type, input.autocomplete]),
    ));
    for (const inputs of masks) expect(inputs).toEqual([["password", "off"]]);
    return offer;
  };
  await checkMasks("paypro", "test");
  await checkMasks("paypro", "live");
  await checkMasks("stripe", "live");
  const stripeTest = await checkMasks("stripe", "test");
  const keyLabel = "Stripe secret key (test)";
  const input = field(keys, keyLabel);
  const row = keys.locator("[data-l8-key]").filter({ has: field(page, keyLabel) });
  const keyName = await row.getAttribute("data-l8-key");
  expect(keyName).toBeTruthy();
  const vault = `${LG_API}/dyn/vault/product_offer/${stripeTest.id}`;
  const keyPath = `${vault}/${keyName}`;
  const secret = randomBytes(20).toString("hex");
  const last4 = secret.slice(-4);
  await expect(input).toBeEditable();
  await input.focus();
  // Playwright includes the text of fill/type in the HTML report's step title.
  // Use the browser's native text edit and return only whether it succeeded.
  const entered = await input.evaluate((el: HTMLInputElement, value) =>
    document.execCommand("insertText", false, value) && el.value === value, secret);
  expect(entered, "entered the 40-character vault probe").toBe(true);
  await submit(page, button(row, "Save key"), "PUT", keyPath, 204);
  await expect.poll(async () => (await row.innerText()).includes(last4)).toBe(true);

  const html = await page.reload();
  expect(html?.status()).toBe(200);
  await expect.poll(async () => {
    const text = await row.innerText();
    return /\bSet\b/i.test(text) && !/\bNot set\b/i.test(text) && text.includes(last4) && !text.includes(secret.slice(-5));
  }, { message: "set status with only the last four characters" }).toBe(true);
  expect((await input.inputValue()) === "", "saved key input is empty").toBe(true);
  // Assert booleans so a regression never prints the key or a leaking response as a diff.
  expect((await html!.text()).includes(secret), "key in served HTML").toBe(false);
  expect((await page.content()).includes(secret), "key in hydrated HTML").toBe(false);
  const offerResponse = await request.get(`${L8_API}/offers/${stripeTest.id}`);
  const vaultResponse = await request.get(vault);
  expect(offerResponse.status()).toBe(200);
  expect(vaultResponse.status()).toBe(200);
  const offerJson = await offerResponse.json() as SavedOffer;
  expect(JSON.stringify(offerJson).includes(secret), "key in GET offer JSON").toBe(false);
  expect(offerJson.id).toBe(stripeTest.id);
  const vaultJson = await vaultResponse.json() as Array<{ name: string; last4: string }>;
  expect(JSON.stringify(vaultJson).includes(secret), "key in GET vault JSON").toBe(false);
  expect(vaultJson.some(k => k.name === keyName && k.last4 === last4), "vault reports the masked key").toBe(true);
  await adminScreenshots(page, testInfo);

  await submit(page, button(row, "Remove key"), "DELETE", keyPath, 204);
  await page.reload();
  await expect.poll(async () => /\bnot set\b/i.test(await row.innerText())).toBe(true);
  const cleared = await request.get(vault);
  expect(cleared.status()).toBe(200);
  expect((await cleared.json() as Array<{ name: string }>).some(k => k.name === keyName)).toBe(false);
});

test("CO-10 sale list shows until its end date only", async ({ page, request }, testInfo) => {
  const quote = await seedL8Quote(request);
  const doc = walkLikeOffer("stripe");
  const sale = doc.price_lists.find(l => l.kind === "sale")!;
  const tomorrow = sale.ends_at!;
  const badge = sale.label!;
  sale.ends_at = utcDay(-1);
  sale.label = "Ended sale";
  const offer = await createProductOffer(request, doc);
  const key = offer.price_lists.find(l => l.kind === "sale")!.key;
  const source = { offer: offer.id };
  await visitBoth(page, quote, async visitor => {
    const { body } = await offerAnswer(visitor, quote, source);
    expect(body.price_lists.filter(l => l.kind === "sale" || l.key === key)).toEqual([]);
    expect(body.applied).not.toHaveProperty("sale");
  });

  await page.goto(editorUrl(offer.id));
  const card = page.locator("[data-l8-pricelist]").filter({
    has: field(page, "List kind").getByRole("option", { name: listKinds.sale, selected: true, includeHidden: true }),
  });
  await field(card, "Ends").fill(tomorrow.slice(0, 16));
  await field(card, "Badge text").fill(badge);
  await saveExisting(page, offer);
  await visitBoth(page, quote, async visitor => {
    const { body } = await offerAnswer(visitor, quote, source);
    expect(body.applied.sale).toBe(key);
    const active = body.price_lists.find(l => l.key === key);
    expect(active).toMatchObject({ kind: sale.kind, label: badge });
    expect(Date.parse(active!.ends_at!)).toBe(Date.parse(tomorrow));
  }, { evidence: testInfo });
});

test("CO-09 exit discount list is always offered and listed for buttons", async ({ page, request }, testInfo) => {
  const quote = await seedL8Quote(request);
  const offers: SavedOffer[] = [];
  for (const startDay of [-3, 2]) {
    const doc = walkLikeOffer("stripe");
    const extra = doc.price_lists.find(l => l.kind === "extra")!;
    extra.starts_at = utcDay(startDay);
    extra.ends_at = utcDay(startDay + 1);
    offers.push(await createProductOffer(request, doc));
  }
  const sources = await json<{
    offers: Array<{ id: string; price_lists: Array<Pick<OfferPriceList, "key" | "name" | "kind">> }>;
  }>(await request.get(`${L8_API}/checkout-sources`), "lists available for buttons");
  await visitBoth(page, quote, async visitor => {
    for (const offer of offers) {
      const { key, name, kind } = offer.price_lists.find(l => l.kind === "extra")!;
      const { body } = await offerAnswer(visitor, quote, { offer: offer.id });
      expect(body.price_lists).toContainEqual(expect.objectContaining({ key, name, kind }));
      const picker = sources.offers.find(o => o.id === offer.id);
      expect(picker?.price_lists).toContainEqual(expect.objectContaining({ key, name, kind }));
    }
  }, { evidence: testInfo });
});

test("FL-03 a code in the link applies its price list", async ({ page, request }, testInfo) => {
  const quote = await seedL8Quote(request);
  const doc = walkLikeOffer("stripe");
  const code = doc.codes.items[0]!;
  doc.codes = { from_link: false, items: [] };
  const offer = await createProductOffer(request, doc);
  const list = offer.price_lists.find(l => l.kind === "code")!;
  await page.goto(editorUrl(offer.id));
  await field(page, "Codes from the link").check();
  const row = await rowAt(page, "data-l8-code", "Add code");
  await field(row, "Code").fill(code.code);
  await field(row, "Code kind").selectOption({ label: codeKinds[code.kind] });
  await field(row, "Price list").selectOption({ label: list.name });
  await saveExisting(page, offer);

  const couponUrl = (value: string) => `?${new URLSearchParams({ coupon: value })}`;
  const search = couponUrl(code.code.toLowerCase());
  const answerFromLink = async (visitor: Page) => {
    const discount = new URL(visitor.url()).searchParams.get("coupon");
    expect(discount).toBeTruthy();
    return (await offerAnswer(visitor, quote, { offer: offer.id }, { codes: { discount: discount! } })).body;
  };
  const expectNoCode = (answer: OfferAnswer) => {
    expect(answer.applied).not.toHaveProperty("code");
    expect(answer.price_lists.map(l => l.key)).not.toContain(list.key);
  };
  await visitBoth(page, quote, async visitor => {
    const matched = await answerFromLink(visitor);
    expect(matched.applied.code).toMatchObject({ kind: code.kind, list: list.key });
    expect(matched.applied.code!.code.toUpperCase()).toBe(code.code.toUpperCase());
    expect(matched.price_lists).toContainEqual(expect.objectContaining({ kind: list.kind, key: list.key }));
    await openQuote(visitor, quote, couponUrl(`unknown-${code.code}`));
    expectNoCode(await answerFromLink(visitor));
  }, { search });

  await field(page, "Codes from the link").uncheck();
  await saveExisting(page, offer);
  await visitBoth(page, quote, async visitor => {
    expectNoCode(await answerFromLink(visitor));
  }, { search, evidence: testInfo });
});

test("DN-05 the auction splits visitors between Stripe and PayPro", async ({ page, request }, testInfo) => {
  const { quote, auction, stripe, paypro } = await productAuction(request);
  await putMembers(request, auction.public_id, [stripe, paypro].map(o => ({ offer: o.id, share: 50 })));
  const keys = visitorKeys(40, 1000);
  await visitBoth(page, quote, async visitor => {
    const picks = await sampleAuction(visitor, quote, auction.public_id, keys);
    let accounted = 0;
    for (const offer of [stripe, paypro]) {
      const count = picks.filter(p => p.id === offer.id && p.provider === offer.provider).length;
      const pct = 100 * count / keys.length;
      expect(pct, offer.provider).toBeGreaterThanOrEqual(20);
      expect(pct, offer.provider).toBeLessThanOrEqual(80);
      accounted += count;
    }
    expect(accounted).toBe(keys.length);
  }, { evidence: testInfo });
});

test("EX-08 product offers are offers, never lead-gen offer rows", async ({ page, request }, testInfo) => {
  const leadgenTotal = async () => {
    const list = await json<{ paging: { total: number } }>(await request.get(`${LG_API}/offers`), "lead-gen offers total");
    expect(Number.isInteger(list.paging.total)).toBe(true);
    return list.paging.total;
  };
  const before = await leadgenTotal();
  const offer = await createProductOffer(request, walkLikeOffer("stripe"));
  expect(await leadgenTotal()).toBe(before);
  await page.goto("/admin/leadgen/offers");
  await page.getByRole("link", { name: "Product offers", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === `${L8_ADMIN}/offers`);
  await expect(page.getByRole("heading", { name: "Product offers", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: offer.name, exact: true })).toBeVisible();
  await adminScreenshots(page, testInfo);
});

test("DR-02 L8 adds no new part", async ({ page, request }, testInfo) => {
  const section = await createSection(request, `L8 library ${randomUUID()}`, CONTINUE_ONLY);
  await page.goto(`/admin/leadgen/sections/${section.public_id}/edit`);
  await page.locator('[data-rail-tab="add"]').click();
  const library = page.locator("[data-part-palette] .studio-parts");
  await expect(library.getByRole("searchbox", { name: "Search parts", exact: true })).toBeVisible();
  const group = library.locator("details[data-part-group]").filter({ has: page.locator('[data-part-id="part-checkout"]') });
  if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
  await expect(group.locator('button[data-part-id="part-checkout"]')).toBeVisible();
  // Include collapsed groups. The Add label now appears in the tile title.
  for (const name of ["Product offer", "Plan picker"]) {
    await expect(library.getByText(name, { exact: true })).toHaveCount(0);
    await expect(library.getByRole("button", { name: `Add ${name}`, exact: true, includeHidden: true })).toHaveCount(0);
    await expect(library.locator(`button[title="Add ${name}"]`)).toHaveCount(0);
  }
  await adminScreenshots(page, testInfo);
});

async function expectOptions(select: Locator, names: string[]) {
  await expect(select).toBeEnabled();
  for (const name of names) {
    await expect(select.getByRole("option", { name, exact: true, includeHidden: true })).toBeEnabled();
  }
}

test("DR-03 every option offers its whole range", async ({ page }, testInfo) => {
  await page.goto(editorUrl("new"));
  const form = page.locator("#l8-offer");
  const product = await rowAt(form, "data-l8-product", "Add product");
  await expectOptions(field(product, "Kind"), Object.values(productKinds));
  await field(product, "Kind").selectOption({ label: productKinds.subscription });
  const unit = field(product, "Period unit");
  await expectOptions(unit, [periodUnits.week, periodUnits.month]);
  await field(product, "Kind").selectOption({ label: productKinds.one_time });
  if (await unit.isEnabled()) await unit.selectOption({ label: periodUnits.once });
  await expect(unit.getByRole("option", { name: periodUnits.once, exact: true, selected: true, includeHidden: true })).toHaveCount(1);
  const list = await rowAt(form, "data-l8-pricelist", "Add price list");
  await expectOptions(field(list, "List kind"), Object.values(listKinds));
  await field(form, "Codes from the link").check();
  const code = await rowAt(form, "data-l8-code", "Add code");
  await expectOptions(field(code, "Code kind"), Object.values(codeKinds));
  for (const name of [...Object.values(providers), ...Object.values(modes), ...Object.values(currencyModes)]) {
    const radio = form.getByRole("radio", { name, exact: true });
    await expect(radio).toBeVisible();
    await expect(radio).toBeEnabled();
  }
  await adminScreenshots(page, testInfo);
});

test("DR-05 lead-gen settings have only the built-in winners and product offers have editable split shares", async ({ page, request }, testInfo) => {
  const { auction, stripe, paypro } = await productAuction(request);
  const id = auction.public_id;
  await seedLeadgenParticipants(request, id);
  const members = [{ offer: stripe.id, share: 100 }, { offer: paypro.id, share: 0 }];
  await putMembers(request, id, members);
  await page.goto(auctionUrl(id));
  const logic = field(page, "Winner logic");
  await expectOptions(logic, ["Highest bid", "Average bid", "Sum of bids"]);
  await expect(logic.locator("option")).toHaveCount(3);
  await adminScreenshots(page, testInfo);
  await page.getByRole("link", { name: "Product offers in this auction", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === `${L8_ADMIN}/auctions/${id}`);
  for (const { offer, share } of members) {
    const input = field(page.locator(`[data-l8-member="${offer}"]`), "Share %");
    await expect(input).toBeEditable();
    await expect(input).toHaveValue(String(share));
  }
  await expect(button(page, "Save shares")).toBeEnabled();
});

test("DR-01 L8 ships no visitor styling", async ({ page, request }, testInfo) => {
  const quote = await seedL8Quote(request);
  const offer = await createProductOffer(request, walkLikeOffer("stripe"));
  const l8Scripts: string[] = [];
  page.context().on("request", req => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith("/lg/runtime/dyn/l8.")) l8Scripts.push(path);
  });
  await visitBoth(page, quote, async visitor => {
    const response = await offerAnswer(visitor, quote, { offer: offer.id });
    expect(response.body.offer.id).toBe(offer.id);
    expect(response.contentType?.split(";")[0]?.trim()).toBe("application/json");
    expect(response.cacheControl).toMatch(/(?:^|,)\s*no-store\s*(?:,|$)/i);
    const declared = await visitor.evaluate(() => Array.from(document.scripts)
      .filter(script => script.src && new URL(script.src).pathname.startsWith("/lg/runtime/dyn/l8.")).length);
    expect(declared).toBe(0);
    expect(l8Scripts).toEqual([]);
  }, { evidence: testInfo });
});
