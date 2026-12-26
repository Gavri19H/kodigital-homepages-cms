// The set-up of batch T30: the real admin and the real visitor routes on one local port, one real browser, and stand-ins
// for the card company, the app account, PayPro's shop and Facebook's script. Every call to one of them is written down;
// every other address is refused. Built on the card company of t07-checkout.ts.
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../../src/public/leadgen/dynamic/shared/test-visit-server";
import { ctxCapture } from "./leadgen-analytics-harness";
import { PriceSide } from "./t07-checkout";
import { addSite, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export const HOST = "shop.t30.test";
export const BUYERS = [{ id: "000000000000000000000001", email: "buyer@example.com", token: "fixture-buyer" }, { id: "000000000000000000000002", email: "second.buyer@example.com", token: "fixture-second" }];
export const BUYER = BUYERS[0]!;
export interface Asked { at: number; method: string; url: string; body: string }
type Plan = ConstructorParameters<typeof PriceSide>[0][number];
export const plan = (n: number, name: string, weeks: number, cents: number): Plan =>
  ({ appId: "10000000000000000000000" + n, ref: "price_fixture" + n, introRef: "price_fixturefirst" + n, name, weeks, price: { regular: cents } });

/** T07's card company and app, with a list of what they were asked and an app that can tell of a plan paid through PayPro. */
export class Side extends PriceSide {
  readonly requests: Asked[] = [];
  /** The attempts PayPro has taken money for: the app tells of them. */
  payproPaid: { attemptId: string; at: string }[] = [];
  payproPlan = "";
  override async answer(request: Request): Promise<Response> {
    const url = new URL(request.url), second = BUYERS[1]!;
    this.requests.push({ at: Date.now(), method: request.method, url: request.url, body: request.method === "GET" ? "" : await request.clone().text() });
    if (url.origin === this.home && url.pathname === "/stripe/subscription/status" && this.payproPaid.length) {
      return Response.json({ success: true, data: { hasPrimarySubscription: true, isPremium: true, specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [],
        primarySubscription: { planId: this.payproPlan, status: "active", provider: "payproglobal", providerOrderId: "order-1" },
        payproMonetaryReceipts: this.payproPaid.map((one, i) => ({ attemptId: one.attemptId, orderId: "order-" + (i + 1), applied: true, at: one.at })) } });
    }
    if (/^partner-.*\.example$/.test(url.hostname)) return Response.json({ list: [{ name: "Harbor Cover", price: 5, link: "https://partner-one.example/go" }] });
    if (url.origin === this.home && request.headers.get("Authorization") === "Bearer " + second.token) {
      if (url.pathname === "/users/profile") return Response.json({ success: true, data: { user: { id: second.id, email: second.email } } });
      const headers = new Headers(request.headers);
      headers.set("Authorization", "Bearer " + BUYER.token);
      if (request.method === "GET") return super.answer(new Request(request.url, { headers }));
    }
    if (url.origin === this.home && request.method !== "GET" && url.pathname !== "/stripe/plans") return Response.json({ success: true, data: {} }, { status: 202 });
    return super.answer(request);
  }
  /** The purchases the card company was asked to make. */
  purchases() { return this.requests.filter(one => one.method === "POST" && new URL(one.url).pathname === "/v1/subscriptions").map(one => Object.fromEntries(new URLSearchParams(one.body))); }
}

const cardScript = `window.Stripe = function () {
  const own = new WeakMap(), make = first => { const made = {}, elements = {
    create(kind) { const heard = {}, fire = (n, d) => (heard[n] || []).forEach(fn => fn(d)); let root;
      const el = { on(n, fn) { (heard[n] ||= []).push(fn); return el; }, once(n, fn) { return el.on(n, fn); }, off() { return el; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {},
        unmount() { root?.remove(); }, destroy() { root?.remove(); }, mount(t) { root = document.createElement("div"); if (kind === "payment") root.textContent = "Test card";
          (typeof t === "string" ? document.querySelector(t) : t).append(root); setTimeout(() => { fire("ready", kind === "expressCheckout" ? { availablePaymentMethods: undefined } : {});
            if (kind === "payment") fire("change", { complete: true, empty: false, value: { type: "card" } }); }, 0); } };
      return made[kind] = el; },
    getElement: kind => made[kind] ?? null, update(next) { Object.assign(own.get(elements), next); }, fetchUpdates: async () => ({}), submit: async () => ({}) };
    own.set(elements, { ...first }); return elements; };
  const confirm = o => window.__standInCards("pay", o.clientSecret ?? own.get(o.elements)?.clientSecret), read = s => window.__standInCards("read", s);
  return { elements: make, confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: s => confirm({ clientSecret: s }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    handleNextAction: ({ clientSecret }) => read(clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read }; };`;

/** Facebook's script: takes what waits in the page's queue and every later call, and only writes them down. */
const facebookScript = `(() => { const f = window.fbq; if (!f) return; const take = a => window.__standInFacebook(JSON.stringify(Array.from(a)));
  f.callMethod = function () { take(arguments); }; for (const a of (f.queue || []).splice(0)) take(a); })();`;

function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown; until: number }>();
  const get = async (key: string, how?: unknown) => {
    const row = rows.get(key);
    if (!row || row.until <= Date.now()) return null;
    const type = typeof how === "string" ? how : (how as Obj | undefined)?.type;
    return type === "json" ? JSON.parse(row.value) : type === "arrayBuffer" ? new TextEncoder().encode(row.value).buffer : row.value;
  };
  return { get, getWithMetadata: async (key: string, how?: unknown) => ({ value: await get(key, how), metadata: rows.get(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, o?: Obj) => { rows.set(key, { value: String(value), metadata: o?.metadata, until: o?.expirationTtl ? Date.now() + o.expirationTtl * 1000 : Infinity }); },
    delete: async (key: string) => { rows.delete(key); },
    list: async (o?: Obj) => ({ keys: [...rows.keys()].filter(key => key.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }) };
}

export interface Visit { page: Page; context: BrowserContext; errors: string[]; facebook: { at: number; call: unknown[] }[]; paypro: { url: URL; frame: boolean }[]; refused: string[] }
export type Rig = Awaited<ReturnType<typeof startRig>>;
export const isCardScript = (url: URL) => url.hostname === "js.stripe.com";
interface VisitorOptions {
  hasTouch?: boolean;
  confirm?(secret: string): Promise<unknown>;
}

export async function startRig(plans: Plan[]) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const db = createDb(), side = new Side(plans);
  const env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "t30-fixture", DEV_BYPASS_AUTH: "true", ADMIN_HOST: "admin.t30.test", CACHE: memoryKv() } as unknown as Env;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(db, "t30", "Shop", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t30', ?, 'active')").run(HOST);
  const context = () => { const { ctx, promises } = ctxCapture(); Object.assign(ctx, { props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } }); return { ctx, promises }; };

  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = context();
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json", "X-Look-Version": "1" }, body: body === undefined ? undefined : JSON.stringify(body) }, env, ctx);
    await Promise.all(promises);
    const words = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${words.slice(0, 900)}`);
    return words ? JSON.parse(words) : {};
  }

  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined && name !== "connection") headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.7");
    const request = new Request(`http://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York", city: "Albany", postalCode: "12207", timezone: "America/New_York" } });
    const { ctx, promises } = context();
    try {
      const reply = await worker.fetch(request as never, env as never, ctx as never);
      const kept: [string, string][] = [...reply.headers].filter(([name]) => !["strict-transport-security", "content-security-policy", "set-cookie"].includes(name));
      const cookies = reply.headers.getSetCookie();
      outgoing.writeHead(reply.status, { ...Object.fromEntries(kept), ...(cookies.length && { "set-cookie": cookies }) });
      outgoing.end(Buffer.from(await reply.arrayBuffer()));
    } catch (error) { outgoing.writeHead(500).end(String(error)); }
    await Promise.allSettled(promises);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const editor = `http://admin.t30.test:${(server.address() as AddressInfo).port}`;
  const origin = `http://${HOST}:${(server.address() as AddressInfo).port}`;
  const browser: Browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.t30.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=" + origin] });

  /** A browser of its own: `signedIn` = the page finds the buyer's app account. */
  async function visitor(width = 390, signedIn: boolean | typeof BUYER = true, options: VisitorOptions = {}): Promise<Visit> {
    const own = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US", hasTouch: options.hasTouch,
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });
    const page = await own.newPage(), visit: Visit = { page, context: own, errors: [], facebook: [], paypro: [], refused: [] };
    page.setDefaultTimeout(10_000);
    page.on("pageerror", error => visit.errors.push(error.message));
    await own.route(/^https?:\/\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin || url.origin === editor) return route.continue();
      if (isCardScript(url)) return route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.hostname === "connect.facebook.net") return route.fulfill({ contentType: "application/javascript", body: facebookScript });
      if (url.hostname === "store.payproglobal.com") {
        visit.paypro.push({ url, frame: request.frame() !== page.mainFrame() });
        return route.fulfill({ contentType: "text/html", body: "<!doctype html><body style='font:16px sans-serif'><p>PayPro's checkout stands here</p>" });
      }
      if (/(^|\.)facebook\.com$/.test(url.hostname)) visit.facebook.push({ at: Date.now(), call: ["image", url.search] });
      if (url.origin !== side.home) { visit.refused.push(url.origin + url.pathname); return route.abort(); }
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
      return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
    });
    await page.exposeFunction("__standInCards", (operation: "read" | "pay", secret: string) =>
      operation === "pay" && options.confirm ? options.confirm(secret) : side.browser(operation, secret, false));
    await page.exposeFunction("__standInFacebook", (call: string) => { visit.facebook.push({ at: Date.now(), call: JSON.parse(call) }); });
    const buyer = signedIn === true ? BUYER : signedIn;
    if (buyer) await page.addInitScript(account => { (globalThis as unknown as Obj).__LG_DYN_ACCOUNT__ = account; }, { accessToken: buyer.token, userId: buyer.id, email: buyer.email });
    return visit;
  }

  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });
  const screen = (name: string, components: unknown[], more: Obj = {}) => api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components }, ...more });
  /** A quote with one funnel: `first` opens it, `rest` follow. Put on the site under `slug` directly: the checks before publishing are not part of this batch. */
  async function quote(slug: string, first: Obj, rest: Obj[]) {
    const made = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
    const funnel = made.funnels[0], variant = funnel.variants[0].public_id as string;
    await api("PUT", "/variants/" + variant, { sections: rest.map((one, position) => ({ section_id: one.id, position })) });
    await api("PUT", `/quotes/${made.public_id}/shared-page`, { name: "First", sections: [{ section_id: first.id, position: 0 }] });
    const { id } = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(made.public_id) as { id: number };
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t30', ?, 1, ?)").run(id, slug);
    const mark = async () => encodeURIComponent(await mintTestToken((await testVisitSecret(env))!, id, { test: true }, Math.floor(Date.now() / 1000)));
    return { id: made.public_id as string, row: id, funnel: funnel.public_id as string, variant, address: `${origin}/lg/${slug}`, test: async () => `${origin}/lg/${slug}?lg_test=${await mark()}` };
  }
  const product = (one: Plan, key: string, more: Obj = {}) => ({ key, name: one.name, kind: "subscription", addon: false, regular_cents: one.price.regular, interval: { unit: "week", count: one.weeks },
    period: { unit: "week", count: one.weeks }, app_plan_id: one.appId, provider_ref: one.ref, labels: [], ...more });
  async function offer(name: string, provider: "stripe" | "paypro", products: Obj[], more: Obj = {}, payment: Obj = {}) {
    const saved = await api("POST", "/dyn/l8/offers", { name, provider, mode: "live", status: "active", products, price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "app_account", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false }, ...payment }, ...more });
    const mode = more.mode === "test" ? "test" : "live";
    const keys: Obj = provider === "stripe" ? { stripe_secret_key: ["sk", mode, "fixture"].join("_"), stripe_publishable_key: ["pk", mode, "fixture"].join("_") }
      : { app_internal_key: "fixture-internal", paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" };
    for (const [slot, value] of Object.entries(keys)) await vaultPut(env.DB, env, { kind: "product_offer", id: saved.id }, slot, value as string);
    return api("GET", "/dyn/l8/offers/" + saved.id);
  }
  return { db, env, side, origin, editor, api, visitor, words, go, screen, quote, product, offer,
    async stop() { await browser.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); vi.unstubAllGlobals(); vi.restoreAllMocks(); db.close(); } };
}

/** A picture for the eye, only where the run keeps pictures. */
export async function picture(page: Page, name: string, full = true) {
  const folder = process.env.HAND_PICTURES;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, fullPage: full });
}

/** The Checkout part of a section in the section editor, opened from its quote as the operator does; the part is picked in Layers. */
export async function openCheckout(page: Page, rig: Rig, section: string, quote: string) {
  await page.goto(`${rig.editor}/admin/leadgen/sections/${section}/edit?quote_id=${quote}`);
  const list = page.locator("#l9-timed-list");
  for (let i = 0; i < 40 && !await list.isVisible(); i++) {
    // Pressed by script: at 390 Layers stands behind its own tab, and Layers is not what is asked here.
    await page.locator('[data-outline-qid="shop_checkout"] [data-outline-row]').first().evaluate((el: Obj) => el.click());
    await page.waitForTimeout(150);
  }
  await list.waitFor();
  // The quote stands picked in the preview bar.
  await page.waitForFunction(() => (globalThis as Obj).document.querySelector("[data-preview-in]")?.value);
  // The lists of the panel are filled from the server a moment later.
  await page.waitForTimeout(1200);
}
/** What a list shows as picked. */
export const picked = (page: Page, id: string) => page.locator(id).evaluate((el: Obj) => String(el.options[el.selectedIndex]?.text ?? ""));
/** The words a person can see on the page. */
export const seen = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
