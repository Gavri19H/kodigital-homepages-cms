// The checkout of batch T64: T20's shop with offer Club, bought with an email address and no app account, under a sale.
// The card company is T20's stand-in with coupons; nothing leaves this machine.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { cardScript, memoryKv } from "./t07-checkout";
import type { Coupon, Fields } from "./t20-card-company";
import { Side } from "./t20-shop";
import { addSite, call, createDb, env as sqliteEnv, type SqliteDb } from "./x06-a2-sqlite";

const HOST = "club.t92b.test";
export const THANKS = "Your plan is on its way.";
export const COUPON = "two";
const plan = (name: string, weeks: number, cents: number) => ({ appId: name, ref: "price_" + name, introRef: "price_none_" + name, name, weeks, price: { regular: cents } });
const PLANS = [plan("A", 1, 699), plan("B", 4, 2499)];

export class ClubSide extends Side {
  readonly spring: Coupon;
  couponReply?: (read: number) => Response | Promise<Response> | undefined; reads = 0; declines = 0;
  /** The first good answer to this request happens, and its reply stops halfway, once. */
  cut: RegExp | undefined;
  cutAt = "";
  /** How long the card company thinks about the buyer's card, in milliseconds. */
  hold = 0;
  /** What the card company answers in the page, one after the other, in place of the usual. */
  answers: ((intent: Fields, charge: () => unknown) => unknown)[] = [];
  quote = "";
  constructor(products = ["prod_A"]) {
    const coupon = { cents: 200, products, uses: 0 };
    super(PLANS, new Map([[COUPON, coupon]]));
    this.spring = coupon;
  }
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), line = request.method + " " + url.pathname;
    if (url.origin === "https://api.stripe.com" && line === "GET /v1/coupons/" + COUPON) {
      // docs.stripe.com/api/coupons/object: applies_to comes only when a request expands it.
      this.reads++;
      const own = await this.couponReply?.(this.reads); if (own) return own;
      const whole = [...url.searchParams].some(([name, value]) => name.startsWith("expand") && value === "applies_to");
      return Response.json({ id: COUPON, object: "coupon", valid: true, duration: "forever", duration_in_months: null, currency: "usd", amount_off: this.spring.cents, percent_off: null,
        max_redemptions: null, redeem_by: null, times_redeemed: this.spring.uses, metadata: {}, ...(whole && this.spring.products.length === 1 && { applies_to: { products: this.spring.products } }) });
    }
    // docs.stripe.com/api/subscriptions/search: nothing carries a new attempt's mark.
    if (url.origin === "https://api.stripe.com" && line === "GET /v1/subscriptions/search") return Response.json({ object: "search_result", data: [], has_more: false, next_page: null, url: "/v1/subscriptions/search" });
    const reply = await super.answer(request);
    if (!this.cut?.test(line) || !reply.ok) return reply;
    this.cut = undefined; this.cutAt = line;
    const text = new TextEncoder().encode(await reply.text());
    let sent = false;
    return new Response(new ReadableStream({ pull(stream) {
      if (sent) stream.error(new TypeError("terminated")); else { sent = true; stream.enqueue(text.slice(0, text.length >> 1)); }
    } }), { status: reply.status, headers: { "content-type": "application/json" } });
  }
}

export interface Club { page: Page; side: ClubSide; /** The page's own requests: address, status, answer. */ posts: string[]; email: string; close(): Promise<void> }
export interface Sold {
  spring: boolean; trialDays: number; text: string; width?: number; two?: boolean; ends?: string; wallet?: boolean; plans?: boolean; coupon?: ClubSide["couponReply"];
  /** What the coupon is limited to; A alone if not said. */
  couponOff?: string[];
  hasTouch?: boolean;
  /** The plan both Checkouts sell; B if not said. */
  sells?: "A" | "B";
  /** Include Text and Continue on all three screens. */
  fullScreens?: boolean;
}

let browser: Browser | undefined, visits = 0;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
async function ok(sqlite: SqliteDb, method: string, path: string, body?: unknown) {
  const { status, json } = await call(sqlite, method, "/api/admin/leadgen" + path, body);
  if (status >= 300) throw new Error(`${method} ${path}: ${status} ${JSON.stringify(json).slice(0, 600)}`);
  return json as Fields;
}

/** Email, Pay, Thanks in a new private window, open on Email. */
export async function openClub({ spring, trialDays, text, width = 390, couponOff, hasTouch = false, fullScreens, two, sells = "B", ends, wallet, plans = true, coupon }: Sold): Promise<Club> {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t92b-fixture", CACHE: memoryKv() } as unknown as Env;
  const side = new ClubSide(couponOff), posts: string[] = [];
  side.couponReply = coupon;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(sqlite, "t92b", "Club", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t92b', ?, 'active')").run(HOST);
  const sell = async (name: string) => { const offer = await ok(sqlite, "POST", "/dyn/l8/offers", {
    name, provider: "stripe", mode: "test", status: "active",
    products: PLANS.map((one, i) => ({ key: "new_" + (i + 1), name: one.name, kind: "subscription", addon: false, regular_cents: one.price.regular,
      interval: { unit: "week", count: one.weeks }, period: { unit: "week", count: one.weeks }, provider_ref: one.ref, labels: [],
      ...(one.name === "A" && { renews_into: "new_2", ...(trialDays && { trial_days: trialDays }) }) })),
    price_lists: spring ? [{ key: "new_9", name: "Spring", kind: "sale", ...(ends && { ends_at: ends }), items: [{ product: "new_1", price_cents: 499, provider_ref: COUPON }] }] : [],
    codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: !!wallet, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const [slot, value] of Object.entries({ stripe_secret_key: "sk_test_fixture", stripe_publishable_key: "pk_test_fixture" })) {
    for (const one of [offer]) await vaultPut(env.DB, env, { kind: "product_offer", id: one.id }, slot, value);
  }
  return offer; };
  const offer = await sell(two ? "North" : "Club"), south = two ? await sell("South") : undefined;
  const kept = await ok(sqlite, "GET", "/dyn/l8/offers/" + offer.id);
  const [a, b] = PLANS.map(one => kept.products.find((row: Fields) => row.name === one.name));
  if ((a.trial_days ?? 0) !== trialDays || a.renews_into !== b.key || (kept.price_lists?.length ?? 0) !== (spring ? 1 : 0)) throw new Error("The offer wasn't kept as sent: " + JSON.stringify(kept));

  const screen = async (name: string, components: unknown[]) => (await ok(sqlite, "POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id as number;
  const words = (id: string, value: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: value } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const first = await screen("Email", [
    ...(fullScreens ? [words("club_intro", "Enter your email to join Club.")] : []),
    { type: "EmailInputQuestion", question_id: "club_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Your email" } },
    go("club_go")]);
  const screens = [await screen("Pay", [words("club_text", text), { type: "Checkout", question_id: "club_checkout", props: { source: { offer: offer.id }, mode: "buy",
    show: { plans, summary: false, payment: true, guarantee: false }, plans_look: "cards", price_shown: "total", products: [two && sells === "B" ? b.key : a.key] } },
    ...(south ? [{ type: "Checkout", question_id: "club_south", props: { source: { offer: south.id }, mode: "buy", show: { plans, summary: false, payment: true, guarantee: false }, plans_look: "cards", price_shown: "total", products: [(await ok(sqlite, "GET", "/dyn/l8/offers/" + south.id)).products.find((row: Fields) => row.name === sells).key] } }] : []),
    ...(fullScreens ? [go("club_next")] : [])]),
    await screen("Thanks", [words("club_thanks", THANKS), ...(fullScreens ? [go("club_end")] : [])])];
  const quote = await ok(sqlite, "POST", "/quotes", { quote_name: "Club", activity: "quote_funnel", verticals: ["life"] });
  await ok(sqlite, "PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: screens.map((section_id, position) => ({ section_id, position })) });
  await ok(sqlite, "PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first, position: 0 }] });
  const { id: quoteId } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t92b', ?, 1, 'club')").run(quoteId);

  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers(), path = incoming.url!.split("?")[0]!;
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.7");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never);
      const body = Buffer.from(await reply.arrayBuffer());
      if (incoming.method === "POST") posts.push(`${path} ${reply.status} ${body.toString().slice(0, 300)}`);
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(body);
    } catch (error) { posts.push("crashed " + path + " " + String(error)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t92b.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t92b.test"] });
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", hasTouch,
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.route(/^https?:\/\//, route => {
    const { hostname } = new URL(route.request().url());
    if (hostname === HOST) return route.continue();
    return hostname === "js.stripe.com" ? route.fulfill({ contentType: "application/javascript",
      body: cardScript.replace("confirmCardPayment:", "confirmCardSetup: secret => confirm({ clientSecret: secret }), confirmCardPayment:") }) : route.abort();
  });
  await page.exposeFunction("__standInCards", async (what: "read" | "pay", secret: string) => {
    if (what === "pay" && side.hold) await new Promise(done => setTimeout(done, side.hold));
    if (what === "pay" && side.declines) { side.declines--; return { error: { type: "card_error", code: "card_declined", message: "Your card was declined." } }; }
    const own = what === "pay" && side.answers.shift();
    if (own) { const { paymentIntent, setupIntent } = side.browser("read", secret, false) as Fields; return own(structuredClone(paymentIntent ?? setupIntent), () => side.browser(what, secret, false)); }
    return side.browser(what, secret, false);
  });
  await page.exposeFunction("__standInSheet", () => {});
  await page.exposeFunction("__bought", () => { posts.push("PURCHASE"); });
  await page.addInitScript(() => { const g = globalThis as any; g.addEventListener("purchase", () => g.__bought()); }); // eslint-disable-line @typescript-eslint/no-explicit-any
  page.on("request", request => { if (request.method() === "POST") try { side.quote ||= request.postDataJSON()?.quote_id ?? ""; } catch { /* Not JSON. */ } });
  page.on("pageerror", error => posts.push("page error " + error.message));
  const visit = await mintTestToken((await testVisitSecret(env))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));
  await page.goto(`http://${HOST}:${(server.address() as AddressInfo).port}/lg/club?lg_test=${encodeURIComponent(visit)}`);
  return { page, side, posts, email: `buyer${++visits}-${Date.now()}@example.com`,
    async close() {
      await context.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      sqlite.close();
    } };
}
