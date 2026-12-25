import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { ACTION_APPLY_PRICE_LIST, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { L8_API } from "./dyn-l8-seed";
import { goalAnswers, makeSection, seedJourney } from "./dyn-l9-seed";
import { L10_MOCK_BASE } from "./dyn-l10-mock";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { BANK_TOKEN, startBank, type Bank, type Price } from "./ts-p8-bank";

// 28.B P8: on every payment way the offer page lists, the stand-in card company receives what the page shows beside
// the pay button and what the offer says. SHARD=i/n runs a part, TS_OUT=<file> keeps the list.
test.use({ locale: "en-US", trace: "off", video: "off", serviceWorkers: "block", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
test.describe.configure({ timeout: 600_000 });

const SAME = "X105 (12): the page shows and charges the same currency and amount";
const PLAN = "28.B P8, X105 (12)";
const NEVER_MORE = "X93 (8): never charged more than the pay button showed; a new price needs a new press";
const CONVERTED = "X106 (2), X108 (3): the button shows the card's price, the charged amount and currency stand beside it";
type Answer = "RIGHT" | "WRONG" | "NOT CHECKED" | "TOO SLOW";
interface Row { setting: string; start: string; value: string; width: number | null; place: string; expected: string; got: string; line: string; answer: Answer; why?: string; ms: number }
const rows: Row[] = [];
function add(row: Row) {
  rows.push(row);
  const text = JSON.stringify({ script: "ts-p8-price", ...row });
  console.log("TS|" + text);
  if (process.env.TS_OUT) appendFileSync(process.env.TS_OUT, text + "\n");
}
const fmt = (cents: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100) + " " + currency.toUpperCase();
const amounts = (text: string | null | undefined) => text?.match(/[$€£¥]\s?[\d,.]*\d/g) ?? [];

const PRICES = { regular: 2999, first: 1799, weekly: 1099, list: 899, once: 1495, onceFirst: 1295, coach: 995, sleep: 1695 };
type Situation = { name: string; provider: "stripe" | "paypro"; plan?: "week" | "four"; list?: string; trial?: number; currency?: string; converted?: true; returning?: true; fallback?: true; delivery?: string };

interface Lists { providers: string[]; wallets: string[]; kinds: string[]; routes: string[]; deliveries: string[] }
let lists: Lists;
let bank: Bank;
test.beforeAll(async ({ browser, baseURL }) => {
  bank = await startBank();
  const page = await browser.newPage();
  await page.goto(baseURL + "/admin/leadgen/dyn/l8/offers/new");
  // The product's own lists, as the offer page offers them.
  lists = await page.evaluate(() => {
    const roots = [document, ...[...document.querySelectorAll("template")].map(el => el.content)];
    const values = (css: string) => [...new Set(roots.flatMap(root => [...root.querySelectorAll<HTMLInputElement>(css)]).map(el => el.value).filter(Boolean))];
    return {
      providers: values('input[name="provider"]'), kinds: values('select[name="list_kind"] option'), routes: values('select[name="addon_route"] option'),
      deliveries: values('select[name="paypro_delivery"] option'),
      wallets: [...document.querySelectorAll<HTMLInputElement>('[data-l8-issue-path="settings.wallets"] input[type="checkbox"]')].map(el => el.name),
    };
  });
  await page.close();
  for (const [name, list] of Object.entries(lists)) expect(list.length, "the offer page lists " + name).toBeGreaterThan(0);
});
test.afterAll(async () => {
  await bank?.close();
  const count = (answer: Answer) => rows.filter(row => row.answer === answer).length;
  console.log("TS|" + JSON.stringify({ script: "ts-p8-price", right: count("RIGHT"), wrong: count("WRONG"), not_checked: count("NOT CHECKED"), too_slow: count("TOO SLOW"),
    ways: [...new Set(rows.filter(row => row.answer === "RIGHT" || row.answer === "WRONG").map(row => row.setting))] }));
  // At the very end: a flag, or a payment that could not be walked, is never a green run.
  expect(rows.filter(row => row.answer === "WRONG" || row.answer === "TOO SLOW" || !row.place)
    .map(row => `${row.setting} / ${row.start} / ${row.place ? `${row.place}: ${row.expected}, got ${row.got}` : "not reached: " + row.why}`), "flags").toEqual([]);
  expect(count("RIGHT"), "something was checked").toBeGreaterThan(0);
});

async function saveOffer(request: APIRequestContext, s: Situation, card?: Offer) {
  const id = () => randomUUID().replaceAll("-", "").slice(0, 24);
  const currency = s.currency ?? "USD";
  const ref = (name: string) => `${s.provider}_${name}_${id()}`;
  const plan = (key: string, name: string, weeks: number, cents: number, first?: number) => ({
    key, name, kind: "subscription", addon: false, regular_cents: cents, ...(first !== undefined && { first_cents: first }),
    interval: { unit: "week", count: weeks }, app_plan_id: card?.products.find(row => row.name === name)?.app_plan_id ?? id(), provider_ref: ref("plan"), labels: [], ...(s.trial && { trial_days: s.trial }),
  });
  const extra = (key: string, name: string, cents: number, more: object) => ({
    key, name, kind: "one_time", addon: true, regular_cents: cents, interval: { unit: "once", count: 1 }, app_plan_id: id(), provider_ref: ref("addon"), labels: [], ...more,
  });
  const products = [
    { ...plan("new_1", "One week", 1, PRICES.weekly), renews_into: "new_2" },
    plan("new_2", "Four weeks", 4, PRICES.regular, PRICES.first),
    extra("new_3", "Walking guide", PRICES.once, {}),
    extra("new_4", "Reset guide", PRICES.once + 100, { first_cents: PRICES.onceFirst }),
    ...lists.routes.map((route, i) => extra("new_" + (5 + i), "Route " + route, i ? PRICES.sleep : PRICES.coach, { addon_route: route, paypro_variant: i ? "sleep" : "bundle" })),
  ];
  const coupon = ref("coupon");
  const response = await request.post(L8_API + "/offers", { data: {
    name: "P8 " + s.name + " " + id(), provider: s.provider, mode: "test", status: "active", products,
    price_lists: s.list ? [{ key: "new_20", name: "Lower price", kind: s.list, items: [{ product: s.plan === "week" ? "new_1" : "new_2", price_cents: PRICES.list, provider_ref: coupon }] }] : [],
    codes: { from_link: s.list === "code", items: s.list === "code" ? [{ code: "CODE1", kind: "discount", list: "new_20" }] : [] },
    settings: {
      wallets: Object.fromEntries(lists.wallets.map(name => [name, true])), labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
      currency: { code: currency, show: s.converted ? "visitor" : "offer", rates: s.converted ? [{ country: "JP", currency: "JPY", rate: 155, decimals: 0 }] : [] },
    },
    payment_settings: {
      identity: "app_account", plan_source: "offer", app_api_base: L10_MOCK_BASE + "/app", ltv: { enabled: false },
      ...(s.provider === "paypro" && { paypro: { delivery: s.delivery ?? "iframe" } }), ...(card && { fallback_offer_id: card.id }),
    },
    label_settings: { static: {} },
  } });
  if (!response.ok()) return { refused: response.status() + " " + (await response.text()).slice(0, 200) };
  const saved = await response.json() as { id: string; products: Array<{ id: string; key: string; name: string }>; price_lists: Array<{ key: string }> };
  for (const slot of ["stripe_secret_key", "stripe_publishable_key", "paypro_secret_key", "paypro_signing_key", "app_internal_key"]) {
    await request.put(`${LG_API}/dyn/vault/product_offer/${saved.id}/${slot}`, { data: { value: "stand-in-" + id() } });
  }
  // The card company's own catalogue, written from the offer as an operator would copy it.
  for (const product of products) {
    const first = "first_cents" in product ? product.first_cents as number : undefined;
    const price: Price = { cents: product.regular_cents, first, currency: currency.toLowerCase() };
    bank.prices.set(product.provider_ref, price);
    bank.prices.set(product.app_plan_id, price);
  }
  const chosen = products[s.plan === "week" ? 0 : 1]!;
  bank.coupons.set(coupon, chosen.regular_cents - PRICES.list);
  return { id: saved.id, chosen, products, key: (name: string) => saved.products.find(row => row.name === name)!.key, listKey: saved.price_lists[0]?.key };
}
type Offer = Exclude<Awaited<ReturnType<typeof saveOffer>>, { refused: string }>;

async function seed(request: APIRequestContext, offer: Offer, addons: string[], extraList: boolean) {
  const part = (id: string, props: object) => [{ type: "Checkout", question_id: id, props: { source: { offer: offer.id }, price_shown: "total", ...props } }];
  const email = await makeSection(request, "Your email", [
    { type: "EmailInputQuestion", question_id: "p8_email", question_key: "contact", internal_field: "member_mail", required: true, props: { label: "Email address" } },
    { type: "ContinueButton", question_id: "p8_email_continue", props: { label: "Continue" } },
  ]);
  const checkout = await makeSection(request, "Membership", part("p8_checkout", {
    mode: "buy", products: [offer.key(offer.chosen.name)], texts: { pay: "Pay {amount}" }, plan_cards_look: { line_under_button: "Then {renews_at}" },
  }));
  // An extra list counts only in a funnel whose own button applies it.
  const claim = extraList ? await makeSection(request, "A lower price", [{ type: "ContinueButton", question_id: "p8_claim", props: { label: "Claim",
    dyn: { button_action: { do: "price_list", list: offer.listKey } } } }]) : undefined;
  const extras = [];
  for (const [i, name] of addons.entries()) extras.push(await makeSection(request, name, part("p8_addon_" + i, { mode: "one_tap", products: [offer.key(name)] })));
  const done = await makeSection(request, "Your membership", [
    { type: "TextBlock", question_id: "p8_done", props: { role: "body", text: "Your membership" } },
    { type: "ContinueButton", question_id: "p8_done_continue", props: { label: "Continue" } },
  ]);
  const journey = await seedJourney(request, [email, checkout, ...(claim ? [claim] : []), ...extras, done]);
  const link = await json<{ url: string }>(await request.post(L8_API + "/test-link", { data: { quote: journey.quoteId, site: journey.siteId, mark: true } }), "sign the test visit");
  return { email, claim, checkout, extras, done, first: journey.first, url: shellUrl(journey.host, journey.slug, new URL(link.url).search) };
}
type Funnel = Awaited<ReturnType<typeof seed>>;
const screen = (page: Page, section: { public_id: string }) => page.locator(`[data-lg-section-id="${section.public_id}"]`);
const LONG = { timeout: 15_000 };
const PRESS = 'button[data-lg-pay-confirm="true"]';

async function open(page: Page, funnel: Funnel, s: Situation, offer: Offer) {
  bank.newBuyer(s.returning && { planId: offer.chosen.app_plan_id, ref: offer.chosen.provider_ref });
  await bank.serve(page);
  await page.addInitScript(({ account, readyKey, country, code }) => {
    if (window !== window.top) return;
    Object.assign(window, { __LG_DYN_ACCOUNT__: account });
    if (country) (window as unknown as Record<string, unknown>)[readyKey] = { "ready:price_country": country };
    if (code) for (const store of [sessionStorage, localStorage]) store.setItem("lg_dyn_link_codes", JSON.stringify({ discount: code }));
  }, { account: { accessToken: BANK_TOKEN, userId: bank.buyer().id, email: bank.buyer().email }, readyKey: DYN_READY_GLOBAL,
    country: s.converted && "JP", code: s.list === "code" && "CODE1" });
  await page.goto(funnel.url);
  await ready(page);
  const first = screen(page, funnel.first);
  await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
  await first.locator("[data-lg-continue]").click();
  const contact = screen(page, funnel.email);
  await contact.locator('input[type="email"]').fill(bank.buyer().email);
  await contact.locator("[data-lg-continue]").click();
  const wall = screen(page, funnel.checkout);
  const press = wall.locator(PRESS);
  const wait = wall.getByText("Too many payment attempts");
  await expect(press.or(wait).first()).toBeVisible(LONG).catch(async error => { throw new Error("no pay button, the page says: " + (await visible(wall)).replace(/\s+/g, " ").slice(0, 300) + " " + error); });
  // All visitors of this run share one address, which may start 30 payments a minute: do as the page says.
  if (await wait.isVisible()) await expect(async () => {
    if (await wait.isVisible()) await wall.getByRole("button", { name: "Try again" }).click();
    await expect(press).toBeVisible({ timeout: 4000 });
  }).toPass({ intervals: [10_000], timeout: 75_000 });
  if (funnel.claim) {
    // What a Claim button does while the paywall shows, as in an exit pop-up.
    await page.evaluate(({ action, list }) => (window as unknown as { __LG_DYN__: { actions: Record<string, (arg: object) => void> } }).__LG_DYN__.actions[action]!({ list }),
      { action: ACTION_APPLY_PRICE_LIST, list: offer.listKey });
    // A page that keeps the old price goes on and is flagged by its rows.
    await expect(wall.locator("[data-l9-total] [data-l9-amount]")).toContainText((PRICES.list / 100).toFixed(2)).catch(() => {});
    await expect(press).toBeVisible(LONG);
  }
  return wall;
}

const received = async (before: number) => {
  await expect.poll(() => bank.charges().length, { message: "the card company receives a payment", timeout: 12_000 }).toBeGreaterThan(before);
  return bank.charges().at(-1)!;
};
const visible = async (at: Locator) => await at.count() && await at.first().isVisible() ? (await at.first().innerText()).trim() : "";

async function buy(page: Page, funnel: Funnel, s: Situation, offer: Offer, way: string, width: number, start: number) {
  const wall = await open(page, funnel, s, offer);
  const currency = s.currency ?? "USD";
  const plan = offer.chosen;
  const cents = s.trial && s.provider === "stripe" ? 0 : s.list ? PRICES.list : "first_cents" in plan ? plan.first_cents! as number : plan.regular_cents;
  const setting = `${s.provider}: ${way}`;
  const row = (place: string, expected: string, got: string, line: string, answer?: Answer, why?: string) =>
    add({ setting, start: s.name, value: plan.name, width, place, expected, got, line, answer: answer ?? (expected === got ? "RIGHT" : "WRONG"), why, ms: Date.now() - start });
  const only = (text: string) => amounts(text).map(sum => sum.replace(/\s/g, "") + " " + currency).join(" + ") || "nothing";
  const plannable = !s.returning && !s.fallback;

  if (s.fallback) {
    // The buyer says that PayPro does not show; the page offers the card of the fallback offer instead.
    await wall.locator(PRESS).click();
    await wall.getByRole("button", { name: "Checkout not showing?" }).click();
    await expect(wall.locator('[data-bank="payment"]')).toBeVisible();
  }
  const press = wall.locator(PRESS);
  const total = wall.locator("[data-l9-total] [data-l9-amount]");
  const renewalLine = await visible(wall.locator("[data-l9-renewal]"));
  if (s.converted) {
    const card = await visible(wall.locator("[data-l9-plan] [data-l9-price]"));
    row("pay button", "Pay " + card, await visible(press), CONVERTED);
    const near = await press.evaluate(el => (el.closest<HTMLElement>("[data-l9-pay]") ?? el.parentElement!).innerText.replace((el as HTMLElement).innerText, ""));
    const real = fmt(cents, currency);
    row("beside the pay button", real, amounts(near).includes(real.split(" ")[0]!) ? real : near.replace(/\s+/g, " ").slice(0, 120), CONVERTED);
  } else if (plannable) {
    row("total", fmt(cents, currency), only(await visible(total)), PLAN);
    row("pay button", fmt(cents, currency), only(await visible(press)), PLAN);
    if (!s.trial) row("plan card", fmt(cents, currency), only(await visible(wall.locator("[data-l9-plan] [data-l9-price]"))), PLAN);
  }
  const wallet = way !== "card" && way !== "embedded" && !lists.deliveries.includes(way);
  const camel = way.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase());
  const sheet = wall.locator(wallet ? '[data-bank="expressCheckout"]' : '[data-bank="payment"]');
  let shown = "";
  let approved = "";
  let charge: Awaited<ReturnType<typeof received>> | undefined;
  // A changed price is shown first and needs a second press; more presses than that are a fault of their own.
  for (let presses = 0; presses < 2 && !charge; presses++) {
    shown = only(await visible(press));
    if (s.provider === "stripe" || s.fallback) {
      const target = wallet ? sheet.locator(`[data-wallet="${camel}"]`) : press;
      await expect(target).toBeEnabled();
      await target.click();
      approved = await sheet.getAttribute("data-sheet") ?? "";
      const changed = wall.locator(".lg-dyn-pay-total");
      const before = amounts(await visible(changed)).join();
      await expect.poll(async () => bank.charges().length > 0 || amounts(await visible(changed)).join() !== before, { timeout: 12_000 }).toBe(true);
      charge = bank.charges()[0];
      if (!charge) await expect(press).toBeEnabled();
    } else {
      await press.click();
      await (s.delivery === "redirect" ? page : wall.frameLocator('iframe[src^="https://store.payproglobal.com/"]')).getByRole("button", { name: "Pay with PayPro" }).click();
      charge = await received(0);
    }
  }
  if (!charge) return row("card company", fmt(cents, currency), "no payment after two presses", NEVER_MORE);
  const got = fmt(charge.cents, charge.currency);
  if (plannable) row("card company", fmt(cents, currency), got, PLAN);
  else row("card company", "", got, "", "NOT CHECKED", "the contract names no price for this buyer; only shown = charged is checked");
  if (!s.converted) row("card company = pay button", shown, got, plannable ? SAME : NEVER_MORE);
  if (wallet) row("payment sheet of the wallet", got, fmt(Number(approved.split(" ")[0]), approved.split(" ")[1] ?? currency), SAME);
  if (charge.by === "paypro" && !charge.told) row("total told to PayPro", "", "", "", "NOT CHECKED", "the CMS sends PayPro the product and the coupon, no total");
  if (charge.told) row("total told to PayPro", got, fmt(Number(charge.told.split(" ")[0]), charge.told.split(" ")[1]!), SAME);
  if (charge.by === "stripe") {
    await expect(screen(page, funnel.claim ?? funnel.extras[0] ?? funnel.done)).toBeVisible({ timeout: 25_000 });
    const next = bank.renewal();
    row("renewal at the card company", fmt(PRICES.regular, currency), next ? fmt(next.cents, next.currency) : "nothing", PLAN);
  } else row("renewal at PayPro", "", "", "", "NOT CHECKED", "PayPro takes the renewal from its own catalogue; nothing is sent");
  if (plannable && !s.converted) row("renewal line on the page", fmt(PRICES.regular, currency), only(renewalLine), PLAN);
}


async function addons(page: Page, funnel: Funnel, s: Situation, offer: Offer, names: string[], width: number) {
  for (const [i, name] of names.entries()) {
    const start = Date.now();
    const product = offer.products.find(entry => entry.name === name)!;
    const cents = "first_cents" in product ? product.first_cents as number : product.regular_cents;
    const setting = `${s.provider}: add-on, ${"addon_route" in product ? "route " + String(product.addon_route) : "saved card"}`;
    const row = (place: string, expected: string, got: string, line: string) =>
      add({ setting, start: s.name, value: name, width, place, expected, got, line, answer: expected === got ? "RIGHT" : "WRONG", ms: Date.now() - start });
    try {
      const wall = screen(page, funnel.extras[i]!);
      await expect(wall.locator("[data-l9-add]")).toBeEnabled();
      const price = wall.locator("[data-l9-plan] [data-l9-price]");
      await expect(price.first()).toHaveText(/\d/);
      const shown = amounts(await visible(price)).join(" + ") + " USD";
      row("price above the button", fmt(cents, "USD"), shown, PLAN);
      const before = bank.charges().length;
      await wall.locator("[data-l9-add]").click();
      if (s.provider === "paypro") await wall.frameLocator('iframe[src^="https://store.payproglobal.com/"]').getByRole("button", { name: "Pay with PayPro" }).click();
      const charge = await received(before);
      row("card company", shown, fmt(charge.cents, charge.currency), SAME);
      if (funnel.extras[i + 1]) await expect(screen(page, funnel.extras[i + 1]!)).toBeVisible({ timeout: 25_000 });
    } catch (error) {
      unreached(setting, name, width, start, error);
      if (!await screen(page, funnel.extras[i + 1] ?? funnel.done).isVisible()) await screen(page, funnel.extras[i]!).locator("[data-l9-skip]").click({ timeout: 3000 }).catch(() => {});
    }
  }
}
function unreached(setting: string, start: string, width: number, from: number, error: unknown) {
  const why = String(error instanceof Error ? error.message : error).replace(/\u001b\[\d+m/g, "").replace(/\s+/g, " ").replace(/.*"problems":/, "").replace(/\{[^{}]*"severity":"warning"[^{}]*\},?/g, "").slice(0, 400);
  add({ setting, start, value: "", width, place: "", expected: "", got: "", line: "", answer: "NOT CHECKED", why, ms: Date.now() - from });
}

// The offer page fills in the names; a new entry in one of its lists is walked without a change here.
const situations = (): Situation[] => lists.providers.flatMap(name => {
  const provider = name as Situation["provider"];
  const stripe = provider === "stripe";
  return [
    { name: "regular price", provider, plan: "week" as const },
    { name: "first payment", provider },
    ...lists.kinds.map(list => ({ name: "price list: " + list, provider, list })),
    { name: "price in the visitor's currency", provider, converted: true as const },
    { name: "offer in EUR", provider, currency: "EUR" },
    ...(stripe ? [{ name: "free trial", provider, trial: 7 }, { name: "returning buyer", provider, returning: true as const }]
      : [...lists.deliveries.slice(1).map(delivery => ({ name: "delivery: " + delivery, provider, delivery })), { name: "card instead of PayPro", provider, fallback: true as const }]),
  ];
});

const [part, parts] = (process.env.SHARD ?? "0/1").split("/").map(Number) as [number, number];
const only = process.env.ONLY;
test("the charged price equals the shown price on every payment way", async ({ browser, request }) => {
  for (const [index, s] of situations().entries()) {
    if (index % parts !== part || only && !(s.provider + ": " + s.name).includes(only)) continue;
    const start = Date.now();
    let offer: Awaited<ReturnType<typeof saveOffer>>;
    let funnel: Funnel;
    const names = s.name === "regular price" ? ["Walking guide", "Reset guide", ...lists.routes.map(route => "Route " + route)].slice(s.provider === "paypro" ? 2 : 0) : [];
    try {
      const card = s.fallback && await saveOffer(request, { ...s, provider: "stripe" });
      offer = await saveOffer(request, s, card && "id" in card ? card as Offer : undefined);
      if ("refused" in offer && s.currency && s.provider === "paypro") {
        add({ setting: "paypro", start: s.name, value: s.currency, width: null, place: "saving the offer", expected: "refused, or charged in this currency", got: "refused, or charged in this currency",
          line: "X105 (12): a PayPro offer in a currency PayPro doesn't charge can't be saved", answer: "RIGHT", ms: Date.now() - start });
        continue;
      }
      if ("refused" in offer) throw new Error("offer not saved: " + offer.refused);
      funnel = await seed(request, offer, names, s.list === "extra");
    } catch (error) { unreached(s.provider, s.name, 0, start, error); continue; }
    const ways = s.provider === "stripe" ? ["card", ...lists.wallets] : [s.fallback ? "card" : s.delivery ?? lists.deliveries[0]!];
    for (const [i, way] of ways.entries()) {
      const width = (i + index) % 2 ? 1280 : 390;
      const from = Date.now();
      const context = await browser.newContext({ viewport: { width, height: 844 }, locale: "en-US" });
      const page = await context.newPage();
      try {
        await buy(page, funnel, s, offer, way, width, from);
        if (names.length && i === 0) await addons(page, funnel, s, offer, names, width);
      } catch (error) { unreached(`${s.provider}: ${way}`, s.name, width, from, error); }
      await context.close();
    }
  }
});
