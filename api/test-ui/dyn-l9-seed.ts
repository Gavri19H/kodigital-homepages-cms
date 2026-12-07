import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

// Wire fixtures for the two sibling lanes. The quote, placements, themes, A/B
// assignment and answers all use the CMS. No provider or signing key is needed.
export interface Product {
  id: string;
  key: string;
  name: string;
  kind: "subscription" | "one_time";
  addon: boolean;
  regular_cents: number;
  first_cents?: number;
  interval: { unit: "week" | "month" | "once"; count: number };
}

interface PriceList {
  id: string;
  key: string;
  name: string;
  kind: "sale" | "extra" | "code";
  label?: string;
  ends_at?: string;
  items: Array<{ product: string; price_cents: number }>;
}

export interface WalkOffer {
  offer: { id: string; name: string; provider: "stripe"; mode: "test"; wallets: { apple_pay: boolean; google_pay: boolean } };
  currency: { code: string; display: string; rate: number; decimals: number };
  products: Product[];
  price_lists: PriceList[];
  applied: { sale?: string; code?: { code: string; kind: "discount" | "referral"; list?: string } };
  arm: "only_one";
  ticket: string;
}

export const auction = { id: "lga_01J00000000000000000000001", name: "Walk plan auction" };
export const offer = { id: "lgpo_01J00000000000000000000001", name: "Walk membership" };

function subscription(key: string, name: string, weeks: number, cents: number, id: string): Product {
  // The first period costs the regular amount outside a sale (CO-10).
  return { key, name, id, kind: "subscription", addon: false, regular_cents: cents, first_cents: cents,
    interval: { unit: "week", count: weeks } };
}

function addon(key: string, name: string, cents: number, id: string): Product {
  return { key, name, id, kind: "one_time", addon: true, regular_cents: cents, interval: { unit: "once", count: 1 } };
}

export const week = subscription("one_week", "1-Week", 1, 1590, "lgpi_01J00000000000000000000001");
export const four = subscription("four_week", "4-Week", 4, 2999, "lgpi_01J00000000000000000000002");
export const twelve = subscription("twelve_week", "12-Week", 12, 7790, "lgpi_01J00000000000000000000003");
export const bundle = addon("reset_bundle", "Reset Bundle", 2795, "lgpi_01J00000000000000000000004");
export const sleep = { ...addon("sleep_reset", "Sleep Reset", 1695, "lgpi_01J00000000000000000000005"), first_cents: 1295 };
export const belly = addon("belly_reset", "Belly Reset", 1495, "lgpi_01J00000000000000000000006");

const saleList: PriceList = {
  id: "lgpr_01J00000000000000000000001", key: "black_friday", name: "Black Friday", kind: "sale",
  label: "SAVE {%}", ends_at: "2099-12-01T00:00:00.000Z",
  items: [{ product: week.key, price_cents: 620 }, { product: four.key, price_cents: 1169 }, { product: twelve.key, price_cents: 2999 }],
};
export const exitList: PriceList = {
  id: "lgpr_01J00000000000000000000002", key: "exit_discount", name: "Exit discount", kind: "extra",
  items: [{ product: week.key, price_cents: 492 }, { product: four.key, price_cents: 929 }, { product: twelve.key, price_cents: 2399 }],
};

export function walkOfferAnswer({ sale, exit }: { sale: "active" | "ended"; exit: boolean }): WalkOffer {
  return {
    offer: { ...offer, provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
    currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
    products: [week, four, twelve, bundle, sleep, belly],
    // §A omits expired sales. A configured extra is advertised until §G is
    // invoked, and remains available afterwards. Its presence never applies it.
    price_lists: [...(sale === "active" ? [saleList] : []), ...(exit ? [exitList] : [])],
    applied: sale === "active" ? { sale: saleList.key } : {},
    arm: "only_one", ticket: "walk-offer-test-ticket",
  };
}

export async function stubCheckoutSources(page: Page, answer: WalkOffer) {
  await page.route("**/api/admin/leadgen/dyn/l8/checkout-sources", async route => {
    expect(route.request().method()).toBe("GET");
    const { id, name, provider, mode } = answer.offer;
    await route.fulfill({ json: {
      auctions: [{ ...auction, offers: [id] }],
      offers: [{ id, name, provider, mode,
        products: answer.products.map(({ key, name, addon }) => ({ key, name, addon })),
        price_lists: answer.price_lists.map(({ key, name, kind }) => ({ key, name, kind })),
      }],
    } });
  });
}

export interface OfferRequest {
  quote: string;
  source: { auction: string } | { offer: string };
  visitor: string;
}

export interface PayRequest {
  offerId: string;
  planId: string;
  priceListId?: string;
  mode: "buy" | "one_tap";
  ticket: string;
  amountCents: number;
  currency: string;
  productKey: string;
  variantLabel: string;
  quote: string;
}

type Receipt = { transactionId: string; amount: number; currency: string; provider: "stripe" };
interface FakeHost {
  mount(el: HTMLElement, req: PayRequest, cb: { success(receipt: Receipt): void; fail(reason: string): void }): void;
}

export interface ProbeWindow extends Window {
  __LG_DYN__?: { payment?: FakeHost; actions: Record<string, (arg: { list: string }) => void> };
  __installL9PaymentHost(): void;
  __payReqs: PayRequest[];
  __moments: Array<{ name: string; props: Record<string, unknown> }>;
}

export async function installVisitorStubs(page: Page, answer: WalkOffer): Promise<OfferRequest[]> {
  const requests: OfferRequest[] = [];
  // Install the fake when Checkout executes its deferred L10 entry script.
  await page.route("**/lg/runtime/dyn/" + LG_DYN_PACKS.l10!.file, route => route.fulfill({
    contentType: "application/javascript", body: "window.__installL9PaymentHost();",
  }));
  await page.route("**/lg/dyn/l8/offer", async route => {
    expect(route.request().method()).toBe("POST");
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: answer });
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const visitor = window as unknown as ProbeWindow;
    visitor.__moments = [];
    visitor.__payReqs = [];
    for (const name of ["paywall_seen", "plan_picked", "checkout_opened", "code_applied",
      "purchase", "addon_viewed", "addon_accepted", "addon_declined"]) {
      window.addEventListener(name, event => {
        visitor.__moments.push({ name, props: (event as CustomEvent).detail });
      });
    }
    let transactions = 0;
    visitor.__installL9PaymentHost = () => {
      visitor.__LG_DYN__!.payment = {
        mount(el, req, cb) {
          visitor.__payReqs.push(structuredClone(req));
          const pay = document.createElement("button");
          pay.type = "button";
          pay.textContent = "Fake pay";
          pay.onclick = () => cb.success({
            transactionId: "tx_" + ++transactions, amount: req.amountCents / 100,
            currency: req.currency, provider: "stripe",
          });
          const decline = document.createElement("button");
          decline.type = "button";
          decline.textContent = "Fake decline";
          decline.onclick = () => cb.fail("declined");
          el.replaceChildren(pay, decline);
        },
      };
      window.dispatchEvent(new Event("lg-dyn:payment"));
    };
  });
  return requests;
}

export const allParts = { plans: true, summary: true, payment: true, guarantee: true };
export const plansOnly = { plans: true, summary: false, payment: false, guarantee: false };
export const guaranteeText = "Try your walking plan with a 30-day guarantee.";
export const goalAnswers = ["More energy", "Better sleep"] as const;

export function makeSection(request: APIRequestContext, title: string, components: unknown[]) {
  return createSection(request, title + " " + randomUUID().slice(0, 8), components,
    { headline_text: title, continue_mode: "button" });
}

export function checkoutSection(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  return makeSection(request, "Choose your walking plan", [{
    type: "Checkout", question_id: "walk_checkout_" + randomUUID().slice(0, 8),
    props: { source: { auction: auction.id }, mode: "buy", show: allParts, plans_look: "theme",
      picked_first: four.key, most_popular: twelve.key, price_shown: "per_day",
      texts: { guarantee: guaranteeText }, ...overrides },
  }]);
}

export function textSection(request: APIRequestContext, text: string) {
  return makeSection(request, text, [{ type: "TextBlock", question_id: "walk_text", props: { role: "body", text } }]);
}

export interface Journey {
  first: Created;
  siteId: string;
  host: string;
  slug: string;
  quoteId: string;
  funnelId: string;
  variantId: string;
}

export async function seedJourney(rawRequest: APIRequestContext, screens: Created[], shared?: Created): Promise<Journey> {
  const request = retryingRequest(rawRequest);
  const tag = "dyn-l9-" + randomUUID();
  const host = tag + ".e2e.test";
  const siteId = await seedActiveSite(rawRequest, host, tag);
  const first = shared ?? await makeSection(request, "Your walking goal", [{
    type: "ButtonAnswerGroup", question_id: "walk_goal", question_key: "walking_goal",
    internal_field: "walking_goal", answer_type: "enum", required: true, props: { label: "Your walking goal" },
    choices: goalAnswers.map((label, i) => ({ label, value: label, analytics_id: "walk_goal_" + i })),
  }]);
  const quote = await json<{ public_id: string; funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }> }>(
    await request.post(LG_API + "/quotes", { data: { quote_name: tag, activity: "quote_funnel", verticals: ["life"] } }),
    "create walking quote",
  );
  const funnelId = quote.funnels[0]!.public_id;
  const variantId = quote.funnels[0]!.variants[0]!.public_id;
  await json(await request.put(LG_API + "/variants/" + variantId, {
    data: { sections: screens.map((section, position) => ({ section_id: section.id, position })) },
  }), "put each screen on its own page");
  // The frame supplies real Continue and Back controls. A screen with one
  // conditional question therefore has no unconditional content node.
  await json(await request.put(LG_API + "/funnels/" + funnelId + "/frame", { data: {
    frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false } },
  } }), "set walking quote navigation");
  await seedSharedFirstPage(request, quote.public_id, [first.id]);
  const slug = "walk-checkout";
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return { first, host, siteId, slug, quoteId: quote.public_id, funnelId, variantId };
}

export async function checkoutJourney(request: APIRequestContext, checkout?: Created) {
  const section = checkout ?? await checkoutSection(request);
  return { ...await seedJourney(request, [section]), checkout: section };
}

export async function seedArms(request: APIRequestContext, journey: Journey, checkout: Created) {
  const experiment = await json<Created>(await request.post(LG_API + "/funnels/" + journey.funnelId + "/experiments",
    { data: { name: "Walking plan lengths" } }), "create walking experiment");
  await json(await request.post(LG_API + "/experiments/" + experiment.public_id + "/start"), "start walking experiment");
  const fork = await json<Created>(await request.post(LG_API + "/variants/" + journey.variantId + "/fork"), "fork control");
  const { items } = await json<{ items: Array<{ public_id: string; variant_label: string; traffic_allocation_bp: number }> }>(
    await request.get(LG_API + "/funnels/" + journey.funnelId + "/variants"), "read the assigned A/B labels and shares",
  );
  expect(items.map(arm => arm.traffic_allocation_bp)).toEqual([5000, 5000]);
  const arms = [journey.variantId, fork.public_id].map((id, index) => ({
    id, label: items.find(arm => arm.public_id === id)!.variant_label, product: index === 0 ? four : twelve,
  }));
  const { usage } = await json<{ usage: { variants: Array<{ variant_public_id: string; variant_label: string }> } }>(
    await request.get(LG_API + "/sections/" + checkout.public_id + "/usage"), "confirm both arms share the Checkout",
  );
  expect(usage.variants.map(row => [row.variant_public_id, row.variant_label]).sort())
    .toEqual(arms.map(arm => [arm.id, arm.label]).sort());
  return arms;
}

export async function makeTheme(request: APIRequestContext) {
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Walk " + randomUUID().slice(0, 8),
    roles: { brand_primary: "#145245", accent: "#A32768", success: "#418231", error: "#A73223",
      page_bg: "#F7F5EF", card: "#FFFFFF", text: "#182326" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create an isolated walking theme");
  return item.id;
}

export async function assignTheme(request: APIRequestContext, journey: Journey, themeId: string) {
  await json(await request.put(LG_API + "/funnels/" + journey.funnelId + "/theme",
    { data: { theme_json: { theme_id: themeId } } }), "assign walking theme");
}
