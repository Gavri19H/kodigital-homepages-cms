import { chooseOption, exitControl, panelTrace } from "./helpers/shop-panel";
// T52.1. Fresh store and private windows in every case. The editor and the visitor
// use their own routers over the same store. No provider or payment is needed to claim.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Page, Request as BrowserRequest } from "playwright";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { API, EDITOR, openKit, VISITOR } from "./helpers/t02-nothing-lost";
import { operator } from "./helpers/t37-operator";
import { openPlace } from "./helpers/quote-tabs";

type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
beforeEach(async () => {
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  kit = await openKit({ seedOffers: false, usVisitor: true });
  vi.mocked(globalThis.fetch).mockImplementation(async input => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname === "/v1/prices/price_four") return Response.json({
      id: "price_four", object: "price", active: true, livemode: false, currency: "usd", type: "recurring",
      unit_amount: 2499, recurring: { interval: "week", interval_count: 4 }, product: "prod_four",
    });
    if (pathname === "/v1/coupons/half") return Response.json({
      id: "half", object: "coupon", valid: true, livemode: false, currency: "usd", amount_off: 1250, duration: "once",
    });
    return Response.json({ error: "Unknown stand-in request" }, { status: 404 });
  });
});
afterEach(async () => {
  try { await kit.close(); } finally { kit.database.close(); vi.unstubAllEnvs(); }
}, 30_000);

const offersPath = "/dyn/l8/offers";
async function fixture(exitOnB = false) {
  const { send } = kit;
  const quote = await send("POST", "/quotes", {
    quote_name: "Plans", funnel_name: "Plans", activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const id = String(quote.public_id), funnel = quote.funnels[0];
  async function offer(name: string, list?: "Exit" | "Spare") {
    const saved = await send("POST", offersPath, {
      name, provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
      products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: 2499,
        interval: { unit: "week", count: 4 }, provider_ref: "price_four", labels: [] }],
      price_lists: list ? [{ key: "new_2", name: list, kind: "extra",
        items: [{ product: "new_1", price_cents: 1249, provider_ref: "half" }] }] : [],
      codes: { from_link: false, items: [] },
    });
    const owner = { kind: "product_offer", id: String(saved.id) } as const;
    for (const [slot, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
      await vaultPut(kit.env.DB, kit.env as Env, owner, `test_stripe_${slot}_key`, [prefix, "test", "StandIn000000000000000000"].join("_"));
    }
    return saved;
  }
  const A = await offer("A", "Exit"), B = await offer("B", exitOnB ? "Exit" : undefined);
  const C = await offer("C", "Spare"), D = await offer("D");
  async function split(name: string, first: string, second: string) {
    const result = await send("POST", "/auctions", { auction_name: name, quote_id: Number(quote.id), status: "active" });
    const auction = String(result.public_id);
    await send("PUT", `/dyn/l8/auctions/${auction}/members`, { members: [first, second].map(offer => ({ offer, share: 50 })) });
    return auction;
  }
  const main = await split("Main", A.id, B.id);
  await split("Other", C.id, D.id);

  async function screen(name: string, parts: unknown[], popup = false) {
    const key = name.toLowerCase();
    const components = [
      { type: "TextBlock", question_id: key + "_text", props: { role: "body", text: name } },
      ...parts,
      ...(popup ? [] : [{ type: "ContinueButton", question_id: key + "_next", props: { label: "Continue" } }]),
    ];
    return send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
      vertical: "life", status: "active", continue_mode: "button", content_json: { components }, ...(popup && { display_mode: "popup" }) });
  }
  const email = await screen("Email", [{ type: "EmailInputQuestion", question_id: "ask_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }]);
  const paywall = await screen("Paywall", [{ type: "Checkout", question_id: "checkout", props: {
    source: { auction: main }, mode: "buy", plans_look: "theme", price_shown: "total",
    show: { plans: true, summary: false, payment: false, guarantee: false },
  } }]);
  const thanks = await screen("Thanks", []);
  const claim = { do: "price_list", list: A.price_lists[0].key, close_popup: true };
  const popup = await screen("Leaving", [{ type: "ContinueButton", question_id: "claim",
    props: { label: "Claim", dyn: { button_action: claim } } }], true);
  const shared = `/quotes/${id}/shared-page`;
  if (!(await send("GET", shared)).shared_page) await send("POST", shared, {});
  await send("PUT", shared, { name: "Email", slots: [{ kind: "fixed", section_id: email.public_id }] });
  await send("PUT", `/variants/${funnel.variants[0].public_id}`, {
    pages: [paywall, thanks].map(s => ({ name: s.section_name, slots: [{ kind: "fixed", section_id: s.public_id }] })),
  });
  const move = `/dyn/looks-move/${funnel.public_id}`;
  const { token } = await send("GET", move + "/compare");
  await send("POST", move, { token });
  await send("PUT", "/dyn/l7/settings?quote=" + id, { rules: [{
    id: "exit", popup: popup.public_id, where: [paywall.public_id], trigger: { kind: "leave_pointer" }, once: true,
  }] });
  kit.live({ id });
  return { id, funnel: String(funnel.public_id), popup: String(popup.public_id), A, B, C };
}

const gaps = (page: Page) => page.locator('[data-insp-control="part-exit-offer/content/offers-in-the-split-without-this-price-list"]:visible');
const picker = (page: Page) => page.locator('[data-insp-control="part-exit-offer/content/price-list-claim-applies"] select:visible');
const rows = (page: Page) => gaps(page).locator("ul > li:visible").allInnerTexts();
const covered = "Every offer in the split has this price list.";
const unknown = "The split could not be checked.";

for (const [row, label, expected] of [
  [1, "Exit is missing on B alone", ["B"]],
  [2, "changing to Spare immediately shows both Main offers", ["A", "B"]],
  [3, "Spare survives save and reload", ["A", "B"]],
  [4, "removing the last Spare still leaves both Main offers uncovered", ["A", "B"]],
  [5, "Exit on both Main offers covers the split", [covered]],
  [6, "a refused choices request leaves coverage unknown", [unknown]],
] as const) {
  it(`T52.1/${row} ${label}`, async () => {
    const shop = await fixture(row === 5);
    const page = await kit.open(1280, 1000), op = operator(page, EDITOR);
    let refused = 0;
    if (row === 6) kit.rule.refuse = ({ method, path }) => {
      if (method !== "GET" || path.split("?")[0] !== API + "/dyn/l8/checkout-sources") return null;
      refused++;
      return Response.json({ error: "Choices refused" }, { status: 403 });
    };
    async function openExit() {
      await page.locator('[data-outline-view="part-exit-offer"]:visible').click();
      await exitControl(page, "content/price-list-claim-applies");
      await picker(page).waitFor().catch(async error => { await panelTrace(page); throw error; });
      await op.settle();
    }
    await op.screen(shop.popup, shop.id);
    await openExit();
    expect(await picker(page).inputValue()).toBe(shop.A.price_lists[0].key);
    if (row >= 2 && row <= 4) {
      await picker(page).selectOption({ label: "Spare" });
      await op.settle();
      const spare = shop.C.price_lists[0].key;
      expect(await picker(page).inputValue()).toBe(spare);
      if (row >= 3) {
        await op.saveScreen();
        const reload = async () => {
          await page.reload();
          await op.settle();
          await openExit();
          expect(await picker(page).inputValue(), "Claim kept Spare").toBe(spare);
        };
        await reload();
        if (row === 4) {
          const changed = await kit.send("PUT", offersPath + "/" + shop.C.id, { ...shop.C, price_lists: [] });
          expect(changed.price_lists).toEqual([]);
          await reload();
        }
      }
    }
    if (row === 6) expect(refused).toBeGreaterThan(0);
    // Each missing offer occupies one row, followed by the warning and possible remedy.
    // Keep duplicates and unexpected messages so neither can pass as an exact list.
    await expect.poll(async () => (await rows(page)).map(text => row <= 4 ? text.split("·")[0]!.trim() : text.trim()).sort(),
      { timeout: 4000, message: (await rows(page)).join(" | ") }).toEqual(expected);
    if (row === 1) expect((await rows(page))[0]).toContain("Claim would change nothing");
  }, 60_000);
}

async function testLink(shop: Awaited<ReturnType<typeof fixture>>, offer: "A" | "B") {
  const editor = await kit.open(1280, 1000), op = operator(editor, EDITOR);
  await op.board(shop.id, shop.funnel);
  await openPlace(editor, "dyn-flow");
  // T120 opens Test links from Progress.
  const test = editor.locator('[data-insp-screen="scr-test-links"]:visible');
  if (await test.getAttribute("aria-pressed") !== "true") await test.click();
  const force = editor.locator('[data-insp-entry="scr-test-links"]:visible [data-insp-control$="/force-a-product-offer"] select');
  await chooseOption(force, offer).catch(async error => { await panelTrace(editor); throw error; });
  expect(await force.inputValue()).toBe(shop[offer].id);
  await op.sends(() => op.button("Make a test link").click(), /\/dyn\/l8\/test-link$/);
  const links = editor.locator('[data-insp-control$="/test-link"] input:visible, #l12-test-link:visible');
  const link = new URL(await links.first().inputValue());
  expect(link.origin).toBe(VISITOR);
  expect(link.searchParams.get("lg_test")).toBeTruthy();
  return link.href;
}

const prices = (page: Page) => page.locator("[data-l9-plan]:visible")
  .filter({ has: page.locator("[data-l9-name]:visible", { hasText: /^Four$/ }) })
  .locator("[data-l9-price]:visible").allInnerTexts();

function priceRequest(request: BrowserRequest) {
  const url = new URL(request.url());
  // The report of a reached checkout also goes to /offer. It sends the visit, not a price lookup.
  return url.pathname === "/lg/dyn/l8/offer" && !url.searchParams.has("reached");
}

for (const [row, offer, clicks, total] of [
  [7, "A", 1, "$12.49"],
  [8, "B", 1, "$24.99"],
  [9, "A", 2, "$12.49"],
] as const) {
  it(`T52.1/${row} forced ${offer}, ${clicks} Claim click(s) leave Four at ${total}`, async () => {
    const shop = await fixture(), url = await testLink(shop, offer);
    const page = await kit.open(1280, 900);
    await page.setExtraHTTPHeaders({ "user-agent": (await page.evaluate<string>("navigator.userAgent")).replace("HeadlessChrome", "Chrome") });
    // The checkout can preload before the email is entered.
    const answers: unknown[] = [], requests: string[] = [];
    page.on("response", async response => {
      if (priceRequest(response.request())) answers.push(await response.json().catch(() => response.status()));
    });
    await page.goto(url);
    await page.locator("input[type=email]:visible").fill(`visit-${crypto.randomUUID()}@example.com`);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect.poll(() => prices(page), { timeout: 10_000 }).toEqual(["$24.99"]);
    await expect.poll(() => answers.at(-1)).toMatchObject({ arm: "forced", offer: { id: shop[offer].id } });
    page.on("request", request => { if (priceRequest(request)) requests.push(request.url()); });
    await page.mouse.move(640, 360);
    await page.mouse.move(640, -10, { steps: 8 });
    const claim = page.getByRole("button", { name: "Claim", exact: true });
    await claim.waitFor();
    // One physical double-click at the button, even if the first click starts closing it.
    await claim.click({ clickCount: clicks });
    await claim.waitFor({ state: "hidden" });
    await expect.poll(() => prices(page)).toEqual([total]);
    await page.waitForLoadState("networkidle");
    expect(await prices(page)).toEqual([total]);
    expect(requests).toEqual([]);
  }, 60_000);
}
