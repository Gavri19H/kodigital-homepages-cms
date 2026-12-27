/**
 * T29: a dynamic funnel with a checkout, its real editor page, its real visitor pages, and three stand-in companies
 * (card company, PayPro, app account) that write down every request. No real address is ever called: an unknown one is
 * blocked, noted in `unknown`, and turns the test red. This part is the contract between the cases and the set-up.
 */

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import publicRouter from "../../src/public/router";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { PriceSide, READER } from "./t07-checkout";
import { addSite, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export type Company = "card" | "paypro" | "app";

/** One request a stand-in received. `fields` holds query, form and JSON body flattened, e.g. ["line_items[0][price]", "price_x"]. */
export interface Told {
  company: Company;
  method: string;
  path: string;
  fields: [string, string][];
}

/** A charge the card company really took (or refused). */
export interface Charge {
  cents: number;
  currency: string;
  outcome: "paid" | "declined";
}

export interface SaveAnswer {
  saved: boolean;
  /** Text the editor shows after Save, whole page. */
  page: string;
  /** Text standing inside the block of the plan or field the refusal belongs to. */
  at: string;
}

/** The offer in the real editor page; `plan` is the plan's name as the editor shows it. */
export interface OfferEditor {
  readonly page: Page;
  type(plan: string, field: "App plan ID" | "Intro price id (Stripe)", value: string): Promise<void>;
  read(plan: string, field: "App plan ID" | "Intro price id (Stripe)"): Promise<string>;
  planSource(value: "This offer" | "App account"): Promise<void>;
  /** Adds an extra offer: 'Add-on' on, every 4 weeks, 'Add-on route' None. */
  addExtra(name: string, cents: number, appPlanId: string): Promise<void>;
  plans(): Promise<string[]>;
  save(blockOf: string): Promise<SaveAnswer>;
  reload(): Promise<void>;
  close(): Promise<void>;
}

/** The funnel in the real editor page, for the Price country an answer sets. */
export interface FunnelEditor {
  priceCountry(answer: string): Promise<string>;
  typePriceCountry(answer: string, value: string): Promise<void>;
  save(answer: string): Promise<SaveAnswer>;
  reload(): Promise<void>;
  close(): Promise<void>;
}

export interface Visitor {
  /** Picks an answer of the question on screen and waits for the next screen. */
  pick(answer: string): Promise<void>;
  /** Fills in the email screen and waits until the checkout can be used. */
  email(): Promise<void>;
  atCheckout(): Promise<void>;
  reload(): Promise<void>;
  backToFirst(): Promise<void>;
  card(kind: "good" | "declined"): Promise<void>;
  /** The pay button's text as it stands there. */
  payText(): Promise<string>;
  planText(): Promise<string>;
  totalText(): Promise<string>;
  /** The text directly at the pay button (nothing else between), with its distance in pixels. */
  atButton(text: string): Promise<{ visible: boolean; distance: number }>;
  pay(text: string): Promise<void>;
  /** Two real presses on the same spot; the time between them in ms. */
  payTwice(text: string): Promise<number>;
  /** While the company has not answered: is there anything a visitor can press to pay? */
  payable(): Promise<boolean>;
  thankYou(): Promise<void>;
  /** Waits for PayPro's page and gives its address. */
  atPayPro(): Promise<URL>;
  /** Waits for this button and presses it. */
  press(text: string): Promise<void>;
  /** Waits until the page shows a message to the visitor, gives the whole visible text. */
  message(): Promise<string>;
  visible(text: string): Promise<boolean>;
  /** Waits until the screen after the extra offer is there. */
  afterExtra(): Promise<void>;
  picture(name: string): Promise<void>;
  close(): Promise<void>;
}

export interface Shop {
  told: Told[];
  unknown: string[];
  charges(): Charge[];
  /** PayPro orders: how often a visitor was sent to PayPro's order page. */
  payproOrders(): Told[];
  /** PayPro addresses our own server handed out: each one is an order of its own, whether or not the visitor got there. */
  payproAddresses(): string[];
  /** Purchases our own server recorded as paid. */
  purchases(): Promise<number>;
  /** Times the app account was asked to sell the extra offer. */
  extraAsked(): Told[];
  /** Resolves when the card company holds a request it has not answered yet. */
  companyBusy(company: Company): Promise<void>;
  /** The app account's next answers for the extra offer. */
  extraAnswers(status: number, body: unknown): void;
  /** What the store holds, byte for byte, read through the real route. */
  storedOffer(offer: "stripe" | "paypro"): Promise<string>;
  storedFunnel(): Promise<string>;
  offerEditor(offer: "stripe" | "paypro"): Promise<OfferEditor>;
  funnelEditor(): Promise<FunnelEditor>;
  /** `signedIn`: a buyer known to the app account who has paid plan A by card and stands at the extra offer. */
  visitor(offer: "stripe" | "paypro", options?: { signedIn?: boolean }): Promise<Visitor>;
  /** Forgets what was written down so far. */
  fresh(): void;
  close(): Promise<void>;
}

export interface ShopOptions {
  /** Single active Stripe offer, with the email buyer even when Plan A has an app ID. */
  priceRepair?: {
    width: 390 | 1280;
    withAppId: boolean;
    save(body: string, match: string | null, run: () => Promise<Response>): Promise<Response | null>;
  };
  payText?: string;
  /** Milliseconds every company takes to answer a payment. */
  slow?: number;
  /** Buyer identity App account, plan A and the extra offer with App plan IDs, screen with the extra offer. */
  appAccount?: boolean;
  /** Screen 1 asks 'Where do you live?', one rate row GB / GBP / 0.80. */
  priceCountry?: boolean;
}

/**
 * What the card company was told to sell, word for word: the plan's own price ID ($24.99 in US dollars there) and every
 * field of any payment request that would change its amount or currency. The stand-in charges by the price ID alone.
 */
export function sold(told: Told[]): string[] {
  return told.filter((request) => request.company === "card" && request.method === "POST").flatMap((request) =>
    request.fields.filter(([key]) => /\[price\]$|^price$|amount|currency|coupon|discount|price_data|quantity|trial/i.test(key) && !key.startsWith("metadata"))
      .map(([key, value]) => `${request.path} ${key}=${value}`));
}
export const PLAN_A_SOLD = ["/v1/subscriptions items[0][price]=price_t29plana"];

/** Names and values of plan and price IDs that were sent empty. */
export function emptyIds(told: Told[]): string[] {
  return told.flatMap((request) =>
    request.fields
      .filter(([key, value]) => /plan|price|product/i.test(key) && !/cents|amount|currency|label|name|text/i.test(key) && value.trim() === "")
      .map(([key]) => `${request.company} ${request.method} ${request.path}: ${key} is empty`),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The set-up. The worker and the editor run for real on a local port; only the three companies are stand-ins. The card
// company's memory and the app account are t07-checkout.ts's PriceSide, here with a card that can be refused.

type Fields = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const HOST = "shop.t29.test", EDITOR = "editor.t29.test", APP = "https://app-account.example.com", PAYPRO = "https://store.payproglobal.com";
const CARDS = "https://api.stripe.com", BUYER = { id: "000000000000000000000001", token: "fixture-buyer" };
const ADMIN = "/api/admin/leadgen", FIRST = "Where do you live?", THANKS = "Your plan is on its way.", LAST = "That is all.";
const PLAN = { appId: "100000000000000000000001", ref: "price_t29plana", introRef: "price_t29unused", name: "Plan A", weeks: 4, price: { regular: 2499 } };
const EXTRA = { appId: "100000000000000000000003", ref: "price_t29extra", introRef: "price_t29extraunused", name: "Extra B", weeks: 4, price: { regular: 999 } };
export const WIDTH = Number(process.env.T29_WIDTH ?? 390);
const PICTURES = process.env.T29_PICTURES;
const WAIT = Number(process.env.T29_WAIT ?? 90_000);

function flat(value: unknown, at = ""): [string, string][] {
  if (Array.isArray(value)) return value.flatMap((one, index) => flat(one, `${at}[${index}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, one]) => flat(one, at ? `${at}.${key}` : key));
  return value === null || value === undefined ? [] : [[at, String(value)]];
}
function readFields(url: URL, body: string): [string, string][] {
  const query = [...url.searchParams];
  if (!body) return query;
  try { return [...query, ...flat(JSON.parse(body))]; } catch { return [...query, ...new URLSearchParams(body)]; }
}

/** One buyer's three companies. A refused card leaves its payment open, as the real card company does. */
class Companies extends PriceSide {
  readonly declined: Charge[] = [];
  override browser(operation: "read" | "pay", secret: string, wallet: boolean, card = "good") {
    const intent = [...(this as unknown as Fields).intents.values()].find((row: Fields) => row.client_secret === secret);
    if (operation === "pay" && intent && ["requires_confirmation", "requires_payment_method"].includes(intent.status)) {
      if (card === "bad") {
        const error = { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." };
        intent.status = "requires_payment_method";
        intent.last_payment_error = error;
        this.declined.push({ cents: intent.amount, currency: intent.currency, outcome: "declined" });
        return { error: { ...error, payment_intent: intent } } as never;
      }
      intent.status = "requires_confirmation";
    }
    return super.browser(operation, secret, wallet);
  }
}

// The card company's script in the page: one line to type a card into, and the calls a checkout uses. "4242" is a good
// card, "0002" one that is refused.
const cardScript = `
window.Stripe = function () {
  const own = new WeakMap(); let typed = "";
  const make = first => {
    const made = {};
    const elements = {
      create(kind) {
        const heard = {}, fire = (name, detail) => (heard[name] || []).forEach(fn => fn(detail));
        let root;
        const element = {
          on(name, fn) { (heard[name] ||= []).push(fn); return element; }, once(name, fn) { return element.on(name, fn); },
          off() { return element; }, update() {}, focus() {}, blur() {}, clear() {}, collapse() {},
          unmount() { root?.remove(); }, destroy() { root?.remove(); },
          mount(target) {
            root = document.createElement("div");
            if (kind === "payment") {
              const line = document.createElement("input");
              line.placeholder = "Card number"; line.dataset.standInCard = ""; line.style.cssText = "width:100%;box-sizing:border-box;padding:12px";
              typed = "";
              line.oninput = () => { typed = line.value; fire("change", { complete: typed.length === 4, empty: !typed, value: { type: "card" } }); };
              root.append(line);
            }
            (typeof target === "string" ? document.querySelector(target) : target).append(root);
            setTimeout(() => {
              const none = { applePay: false, googlePay: false, paypal: false };
              fire("ready", {});
              if (kind === "expressCheckout") fire("availablepaymentmethodschange", { paymentMethods: Object.fromEntries(Object.entries(none).map(([name, available]) => [name, { available }])) });
              if (kind === "payment") fire("change", { complete: false, empty: true, value: { type: "card" } });
            }, 0);
          },
        };
        return made[kind] = element;
      },
      getElement: kind => made[kind] ?? null, update(next) { Object.assign(own.get(elements), next); },
      fetchUpdates: async () => ({}),
      submit: async () => typed.length === 4 ? {} : { error: { type: "validation_error", message: "Your card number is incomplete." } },
    };
    own.set(elements, { ...first });
    return elements;
  };
  const read = secret => window.__standInCards("read", secret, "");
  const confirm = options => window.__standInCards("pay", options.clientSecret ?? own.get(options.elements)?.clientSecret, typed);
  return {
    elements: make, confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: secret => confirm({ clientSecret: secret }),
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    handleNextAction: ({ clientSecret }) => read(clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read,
  };
};`;

function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown; until: number }>();
  const get = async (key: string, options?: unknown) => {
    const row = rows.get(key);
    if (!row || row.until <= Date.now()) return null;
    const type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return type === "json" ? JSON.parse(row.value) : type === "arrayBuffer" ? new TextEncoder().encode(row.value).buffer : row.value;
  };
  return {
    get, getWithMetadata: async (key: string, options?: unknown) => ({ value: await get(key, options), metadata: rows.get(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown; expirationTtl?: number }) => {
      rows.set(key, { value: String(value), metadata: options?.metadata, until: options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : Infinity });
    },
    delete: async (key: string) => { rows.delete(key); },
    list: async (options?: { prefix?: string }) => ({ keys: [...rows.keys()].filter(key => key.startsWith(options?.prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  };
}

const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

export async function openShop(options: ShopOptions = {}): Promise<Shop> {
  const repair = options.priceRepair;
  if (repair) vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  const plans = repair ? [{ ...PLAN, appId: "app_plan_a" }, { ...EXTRA, appId: "app_plan_b" }] : [PLAN, EXTRA];
  const appOrigin = (origin: string) => origin === APP || (repair && origin === "https://second.example.com");
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const sqlite = createDb();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t29-fixture", CACHE: memoryKv(),
    ...(repair && { CLOUDFLARE_CF_FETCH_ENABLED: "false" }) } as unknown as Env;
  const context = { waitUntil() {}, passThroughOnException() {}, props: {} } as never;
  const told: Told[] = [], unknown: string[] = [], trouble: string[] = [], addresses: string[] = [];
  let side = new Companies(plans), extraReply: { status: number; body: unknown } | undefined, pressed = false, serial = 0, attemptsBefore = 0;

  // ---- the companies: who waits, and until when
  const waiting: Record<Company, number> = { card: 0, paypro: 0, app: 0 };
  const heldBy: Array<{ company: Company; go(): void }> = [];
  let release: (() => void) | undefined, looking: Promise<void> | undefined;
  async function think(company: Company) {
    if (!options.slow || !pressed) return;
    waiting[company]++;
    for (const one of heldBy.splice(0)) one.company === company ? one.go() : heldBy.push(one);
    await new Promise(done => setTimeout(done, options.slow));
    await looking; // a test that is looking at the waiting page is given the time it needs
    waiting[company]--;
  }
  async function answer(real: Request): Promise<Response> {
    const url = new URL(real.url), body = real.method === "GET" || real.method === "HEAD" ? "" : await real.clone().text();
    const company: Company | undefined = url.origin === CARDS ? "card" : appOrigin(url.origin) ? "app" : url.origin === PAYPRO ? "paypro" : undefined;
    if (!company) { unknown.push(`${real.method} ${url.origin}${url.pathname}`); return Response.json({ error: "Unknown address" }, { status: 599 }); }
    told.push({ company, method: real.method, path: url.pathname, fields: readFields(url, body) });
    if (company === "paypro") return new Response("");
    if (real.method === "POST" || company === "app") await think(company);
    if (company === "app" && url.pathname === "/stripe/subscription/special") {
      if (!extraReply) { unknown.push("the extra offer was asked for without an answer being set"); return Response.json({ success: false }, { status: 500 }); }
      return Response.json(extraReply.body, { status: extraReply.status });
    }
    const target = company === "app" ? new URL(side.home + url.pathname + url.search) : url;
    return side.answer(new Request(target, { method: real.method, headers: real.headers, ...(body && { body }) }));
  }
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => answer(new Request(input, init)));

  const ask = async (path: string, init: RequestInit) => admin.request(path, init, env as never, context);
  async function send(method: string, path: string, body?: unknown): Promise<Fields> {
    const reply = await ask(ADMIN + path, { method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    const text = await reply.text();
    if (reply.status >= 300) throw new Error(`SET-UP: ${method} ${path}: ${reply.status} ${text.slice(0, 600)}`);
    return JSON.parse(text);
  }

  // ---- the offers and the funnels, through the editor's own routes
  addSite(sqlite, "t29", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t29', ?, 'active')").run(HOST);
  const product = (row: typeof PLAN, key: string) => ({ key, name: row.name, kind: "subscription", addon: row === EXTRA, regular_cents: row.price.regular,
    interval: { unit: "week", count: row.weeks }, period: { unit: "week", count: row.weeks }, labels: [],
    ...(repair?.withAppId && { app_plan_id: "app_plan_a" }),
    ...(options.appAccount && { app_plan_id: row.appId, ...(row === EXTRA && { addon_route: "special" }) }) });
  async function makeOffer(provider: "stripe" | "paypro") {
    const row = (one: typeof PLAN, key: string) => ({ ...product(one, key), provider_ref: provider === "stripe" ? one.ref : "9900004", ...(one === PLAN && { plan_type_label: "4_week" }) });
    const offer = await send("POST", "/dyn/l8/offers", {
      name: repair ? "Shop" : provider + " shop", provider, mode: "live", status: "active", products: [row(PLAN, "new_1"), ...(options.appAccount ? [row(EXTRA, "new_2")] : [])],
      price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
        currency: options.priceCountry ? { code: "USD", show: "visitor", rates: [{ country: "GB", currency: "GBP", rate: 0.8, decimals: 2 }] } : { code: "USD", show: "offer", rates: [] } },
      label_settings: { static: { origin: "fixture" } },
      payment_settings: { identity: options.appAccount ? "app_account" : "email", plan_source: "offer", app_api_base: APP, ltv: { enabled: false },
        ...(provider === "paypro" && { paypro: { delivery: "redirect" } }) },
    });
    const keys: Record<string, string> = provider === "stripe"
      ? { stripe_secret_key: ["sk", "live", "fixture"].join("_"), stripe_publishable_key: ["pk", "live", "fixture"].join("_") }
      : { app_internal_key: "fixture-internal", paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" };
    for (const [slot, value] of Object.entries(keys)) await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id }, slot, value);
    const saved = await send("GET", "/dyn/l8/offers/" + offer.id);
    return { id: String(offer.id), keys: Object.fromEntries(saved.products.map((one: Fields) => [one.name, one.key])) as Record<string, string> };
  }
  const screen = async (name: string, components: unknown[], mode = "button") => send("POST", "/sections", { section_name: name, activity: "quote_funnel",
    vertical: "life", headline_text: name, status: "active", continue_mode: mode, content_json: { components } });
  const words = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
  const go = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  let question = "";
  async function makeFunnel(slug: "stripe" | "paypro") {
    const offer = await makeOffer(slug);
    const email = () => screen("Your email " + slug, [{ type: "EmailInputQuestion", question_id: "t29_email", question_key: "email", internal_field: "email", answer_type: "string",
      required: true, props: { label: "Your email" } }, go("t29_go")]);
    const checkout = await screen("Choose your plan " + slug, [{ type: "Checkout", question_id: "t29_checkout", props: { source: { offer: offer.id }, mode: "buy",
      show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", products: [offer.keys["Plan A"]], picked_first: offer.keys["Plan A"],
      ...(options.payText && { texts: { pay: options.payText, pay_amount: options.payText } }) } }]);
    const rest = [checkout];
    if (options.appAccount) rest.push(await screen("One more thing", [{ type: "Checkout", question_id: "t29_extra", props: { source: { offer: offer.id }, mode: "one_tap",
      show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "theme", price_shown: "total", products: [offer.keys["Extra B"]],
      texts: { button: "Add the extra", skip: "No thanks" } } }]));
    rest.push(await screen("Thank you " + slug, [words("t29_thanks", options.appAccount ? LAST : THANKS)]));
    let first = [];
    if (options.priceCountry) {
      const asked = await screen(FIRST, [{ type: "ButtonAnswerGroup", question_id: "t29_country", question_key: "country", internal_field: "country", answer_type: "enum", required: true,
        props: { label: FIRST, auto_advance: true, dyn: { answer_sets: { uk: [{ var: "ready:price_country", value: "GB" }] } } },
        choices: [["UK", "uk"], ["US", "us"]].map(([label, value]) => ({ label, value, analytics_id: "country_" + value })) }], "auto_advance");
      question = String(asked.public_id);
      first = [asked, await email()];
    } else first = [await email()];
    const quote = await send("POST", "/quotes", { quote_name: "Shop " + slug, activity: "quote_funnel", verticals: ["life"] });
    await send("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [...first.slice(1), ...rest].map((one, position) => ({ section_id: one.id, position })) });
    await send("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first[0]!.id, position: 0 }] });
    // Put on the site directly: the checks before publishing aren't part of this batch.
    const { id } = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
    sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t29', ?, 1, ?)").run(id, slug);
    return offer.id;
  }
  const offers = { stripe: await makeFunnel("stripe"), paypro: repair || options.appAccount || options.priceCountry ? "" : await makeFunnel("paypro") };

  // ---- one local port for the visitor's site and the editor
  const server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, String(value));
    const body = chunks.length ? { body: Buffer.concat(chunks) } : {}, host = incoming.headers.host!;
    try {
      let reply: Response;
      const path = incoming.url!.split("?")[0]!;
      const asset = repair && host.startsWith(EDITOR) && path.startsWith("/lg/runtime/");
      if (asset) {
        const router = path.includes("/lgfonts/") ? leadgenPublicRouter : publicRouter;
        reply = await router.request(incoming.url!, { method: incoming.method, headers }, env as never, context);
      } else if (host.startsWith(EDITOR)) {
        const run = () => ask(incoming.url!, { method: incoming.method, headers, ...body });
        if (repair && incoming.method !== "GET" && path === ADMIN + "/dyn/l8/offers/" + offers.stripe) {
          const result = await repair.save(Buffer.concat(chunks).toString(), headers.get("if-match"), run);
          if (!result) {
            // A close before the response starts can make Chromium repeat the PUT itself.
            outgoing.writeHead(200, { "Content-Type": "application/json", "Content-Length": 2, Connection: "close" });
            outgoing.end("{");
            return;
          }
          reply = result;
        } else reply = await run();
      } else {
        headers.set("CF-Connecting-IP", "192.0.2." + (10 + serial % 200));
        const request = new Request(`http://${host}${incoming.url}`, { method: incoming.method, headers, ...body });
        Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        reply = await worker.fetch(request as never, env as never, context);
        if (/json/.test(reply.headers.get("content-type") ?? "")) addresses.push(...(await reply.clone().text()).match(/https:\/\/store\.payproglobal\.com[^"\\]*/g) ?? []);
        if (reply.status >= 400) trouble.push(`${incoming.method} ${incoming.url!.split("?")[0]} ${reply.status} ${(await reply.clone().text()).slice(0, 200)}`);
      }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => name !== "strict-transport-security" && name !== "content-security-policy"));
      outgoing.end(Buffer.from(await reply.arrayBuffer()));
    } catch (error) {
      trouble.push(`crashed ${incoming.url} ${String(error)}`);
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  const browser: Browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.t29.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=http://*.t29.test"] });

  async function openPage(): Promise<Page> {
    const tab = await browser.newContext({ viewport: { width: repair?.width ?? WIDTH, height: repair?.width === 390 ? 844 : 900 },
      ...(repair && { userAgent: READER, timezoneId: "America/New_York" }), locale: "en-US", serviceWorkers: "block" });
    const page = await tab.newPage();
    page.setDefaultTimeout(repair ? 6000 : WAIT);
    page.on("pageerror", error => trouble.push("page error " + error.message));
    await tab.route(/^https?:\/\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.hostname === HOST || url.hostname === EDITOR) return route.continue();
      if (url.hostname === "js.stripe.com") return route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.origin === PAYPRO) {
        told.push({ company: "paypro", method: request.method(), path: url.pathname, fields: readFields(url, request.postData() ?? "") });
        return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>PayPro</title><h1>The PayPro stand-in</h1>" });
      }
      if (!appOrigin(url.origin)) { unknown.push(`browser ${request.method()} ${url.origin}${url.pathname}`); return route.abort(); }
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const reply = await answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
      return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
    });
    return page;
  }
  const picture = async (page: Page, name: string) => {
    if (PICTURES) await page.screenshot({ path: `${PICTURES}/${name}-${WIDTH}.png`, fullPage: true });
  };
  /** Waits for something that has a name; says what stood there when it never came. */
  async function until<T>(page: Page, name: string, look: () => Promise<T | undefined | false>): Promise<T> {
    const end = Date.now() + (repair ? 8000 : WAIT);
    while (Date.now() < end) { const found = await look().catch(() => undefined); if (found) return found; await page.waitForTimeout(50); }
    throw new Error(`Never came: ${name}. The page says: ${plain(await page.locator("body").innerText().catch(() => "")).slice(0, 700)} | ${trouble.slice(-6).join(" ; ")} | ${unknown.join(" ; ")}`);
  }

  async function visitor(slug: "stripe" | "paypro", who: { signedIn?: boolean } = {}): Promise<Visitor> {
    const page = await openPage(), mail = `buyer${++serial}@example.com`;
    // PayPro sells to a buyer of the app only, whatever 'Buyer identity' says; the app hands its account to the page like this.
    if (who.signedIn || slug === "paypro") {
      await page.addInitScript(account => { (globalThis as unknown as Fields).__LG_DYN_ACCOUNT__ = account; }, { accessToken: BUYER.token, userId: BUYER.id, email: mail });
    }
    await page.exposeFunction("__standInCards", async (operation: "read" | "pay", secret: string, typed: string) => {
      if (operation === "pay") await think("card");
      return side.browser(operation, secret, false, typed === "0002" ? "bad" : "good");
    });
    const payButton = page.locator('[data-lg-pay-confirm="true"]').filter({ visible: true });
    const button = (text: string) => page.getByRole("button", { name: text, exact: true }).filter({ visible: true });
    const choice = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first();
    const usable = async () => await payButton.count() === 1 && await payButton.isEnabled();
    const me: Visitor = {
      ...({ page } as object),
      async pick(answer) { await choice(answer).click(); await until(page, "the email screen", () => page.locator("input[type=email]:visible").isVisible()); },
      async email() {
        const field = page.locator("input[type=email]:visible");
        await field.waitFor();
        await field.fill(mail);
        await button("Continue").click();
        await field.waitFor({ state: "hidden" });
      },
      async atCheckout() { await until(page, "a pay button that can be pressed", usable); },
      async reload() { await page.reload(); },
      async backToFirst() {
        await until(page, "screen 1 again", async () => {
          if (await choice("US").count()) return true;
          const before = plain(await page.locator("body").innerText());
          await page.evaluate(() => (globalThis as unknown as Fields).history.back());
          await until(page, "the screen before", async () => plain(await page.locator("body").innerText()) !== before);
          return (await choice("US").count()) > 0;
        });
      },
      async card(kind) {
        const line = page.locator("[data-stand-in-card]:visible");
        await line.waitFor();
        await line.fill(kind === "good" ? "4242" : "0002");
        await until(page, "a pay button that can be pressed", usable);
      },
      async payText() { await until(page, "the pay button", usable); return plain(await payButton.innerText()); },
      async planText() { return plain(await page.locator(".l9-plans:visible").innerText()); },
      async totalText() { return plain(await page.locator("[data-l9-total]:visible, .l9-total:visible").first().innerText()); },
      async atButton(text) {
        return page.evaluate(wanted => {
          const doc = (globalThis as unknown as Fields).document, pay = [...doc.querySelectorAll('[data-lg-pay-confirm="true"]')].find((one: Fields) => one.checkVisibility()) as Fields;
          const box = pay.getBoundingClientRect(), seen = (one: Fields) => one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && one.getBoundingClientRect().height > 1;
          const leaves = [...doc.querySelectorAll("body *")].filter((one: Fields) => !one.children.length && one.textContent.trim() && seen(one) && !pay.contains(one) && !/SCRIPT|STYLE/.test(one.tagName)) as Fields[];
          const gap = (one: Fields) => { const at = one.getBoundingClientRect(); return Math.max(0, box.top - at.bottom, at.top - box.bottom); };
          const at = leaves.find(one => one.textContent.trim() === wanted);
          if (!at) return { visible: false, distance: Infinity };
          const nearer = leaves.some(one => one !== at && (one.getBoundingClientRect().top < box.top) === (at.getBoundingClientRect().top < box.top) && gap(one) < gap(at));
          return { visible: true, distance: nearer ? Infinity : gap(at) };
        }, text);
      },
      async pay(text) { pressed = true; await button(text).click(); },
      async payTwice(text) {
        const box = await (async () => { await button(text).scrollIntoViewIfNeeded(); return button(text).boundingBox(); })();
        const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
        await page.mouse.move(x, y);
        pressed = true;
        const from = Date.now();
        const first = page.mouse.click(x, y);
        await new Promise(done => setTimeout(done, 120)); // a finger's time, not a wait
        const between = Date.now() - from, second = page.mouse.click(x, y);
        await Promise.all([first, second]);
        return between;
      },
      async payable() {
        // The company has asked for time and does not answer before this look is over.
        const can = await payButton.count() > 0 && await payButton.first().isEnabled();
        const box = await payButton.first().boundingBox().catch(() => null);
        if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await picture(page, "waiting");
        release?.();
        return can;
      },
      async thankYou() { await page.getByText(THANKS).filter({ visible: true }).waitFor(); },
      async atPayPro() { await page.waitForURL(url => url.origin === PAYPRO); return new URL(page.url()); },
      async press(text) { await button(text).click(); },
      async message() {
        const alert = page.getByRole("alert").filter({ visible: true, hasText: /\w/ });
        await until(page, "a message to the visitor", async () => await alert.count() > 0);
        return plain(await page.locator("body").innerText());
      },
      async visible(text) { return await page.getByText(text, { exact: true }).filter({ visible: true }).count() > 0; },
      async afterExtra() { await page.getByText(LAST).filter({ visible: true }).waitFor(); },
      picture: name => picture(page, name),
      async close() { await page.context().close(); },
    };
    pressed = false;
    await page.goto(`http://${HOST}:${port}/lg/${slug}`);
    if (who.signedIn) {
      await me.email();
      await me.atCheckout();
      await me.card("good");
      await payButton.click();
      await button("Add the extra").waitFor();
      await until(page, "the extra offer's button", () => button("Add the extra").isEnabled());
    }
    return me;
  }

  const shop: Shop = {
    told, unknown, visitor,
    charges: () => [...side.declined, ...side.charges.map(one => ({ cents: one.cents, currency: one.currency, outcome: "paid" as const }))],
    payproOrders: () => told.filter(one => one.company === "paypro"),
    payproAddresses: () => addresses,
    async purchases() {
      return (sqlite.prepare("SELECT COUNT(*) AS n FROM leadgen_dyn_pay_attempts WHERE status = 'succeeded' AND rowid > ?").get(attemptsBefore) as { n: number }).n;
    },
    extraAsked: () => told.filter(one => one.path === "/stripe/subscription/special"),
    async companyBusy(company) {
      looking = new Promise(done => { release = () => { looking = undefined; done(); }; });
      if (!waiting[company]) await new Promise<void>((done, fail) => {
        const clock = setTimeout(() => fail(new Error(`The ${company} company was never asked. ${trouble.slice(-5).join(" ; ")}`)), WAIT);
        heldBy.push({ company, go() { clearTimeout(clock); done(); } });
      });
    },
    extraAnswers(status, body) { extraReply = { status, body }; },
    storedOffer: async offer => JSON.stringify(await send("GET", "/dyn/l8/offers/" + offers[offer])),
    storedFunnel: async () => JSON.stringify(await send("GET", "/sections/" + question)),
    offerEditor: async offer => openOfferEditor(await openPage(), offers[offer]),
    funnelEditor: async () => openFunnelEditor(await openPage()),
    fresh() {
      told.length = 0; addresses.length = 0; unknown.length = 0; trouble.length = 0; pressed = false; extraReply = undefined;
      side = new Companies(plans);
      attemptsBefore = (sqlite.prepare("SELECT COALESCE(MAX(rowid), 0) AS n FROM leadgen_dyn_pay_attempts").get() as { n: number }).n;
    },
    async close() {
      release?.();
      await browser.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals();
      if (repair) vi.unstubAllEnvs();
      vi.restoreAllMocks();
      sqlite.close();
    },
  };
  return shop;

  /** Presses Save and waits for the server's answer, or for the page's own refusal without one. */
  async function pressSave(page: Page, path: string, name: string, where: () => Promise<string>): Promise<SaveAnswer> {
    let status = 0;
    const heard = (reply: { url(): string; status(): number; request(): { method(): string } }) => {
      if (reply.request().method() !== "GET" && new URL(reply.url()).pathname === ADMIN + path) status = reply.status();
    };
    page.on("response", heard);
    await page.locator("button:visible").filter({ hasText: /^\s*Save\s*$/ }).first().click();
    const body = page.locator("body");
    const forAll = page.locator("button:visible").filter({ hasText: /^\s*Save for all\s*$/ });
    const said = await until(page, `an answer to Save (${name})`, async () => {
      // A screen a live funnel uses asks once more, and a person says yes.
      if (await forAll.count()) { await forAll.click(); return undefined; }
      const text = plain(await body.innerText());
      return /could not save|can.t be saved|not saved/i.test(text) || status >= 400 ? "refused" : status >= 200 && status < 300 && !/Saving/.test(text) ? "saved" : undefined;
    });
    if (said === "refused") await until(page, "the refusal in words", async () => /could not save|can.t be saved|not saved|enter a|needs its/i.test(plain(await body.innerText())));
    page.off("response", heard);
    await picture(page, `editor-${name}-${said}`);
    return { saved: said === "saved", page: plain(await body.innerText()), at: await where() };
  }
  async function openOfferEditor(page: Page, id: string): Promise<OfferEditor> {
    const tab = (name: string) => page.locator("button:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().click();
    const names = () => page.locator("[data-l8-product] [name=product_name]").evaluateAll(all => all.map(one => (one as unknown as Fields).value as string));
    /** The plan's own block, with its 'More' open. */
    async function block(plan: string) {
      await tab("Plans");
      const at = (await names()).indexOf(plan);
      if (at < 0) throw new Error(`No plan "${plan}" in the editor.`);
      const row = page.locator("[data-l8-product]").nth(at), more = row.locator("summary").filter({ hasText: "More" });
      if (!await row.getByLabel("App plan ID", { exact: true }).isVisible()) await more.click();
      await row.getByLabel("App plan ID", { exact: true }).waitFor();
      return row;
    }
    const ready = async () => {
      await page.locator("button[data-insp-host-save]").waitFor();
      if (repair) await page.locator("[data-l8-product] [name=product_name]:visible").first().waitFor();
      else await page.waitForLoadState("networkidle");
    };
    await page.goto(`http://${EDITOR}:${port}/admin/leadgen/dyn/l8/offers/${id}`);
    await ready();
    return {
      page,
      async type(plan, label, value) { await (await block(plan)).getByLabel(label, { exact: true }).fill(value); },
      async read(plan, label) { return (await block(plan)).getByLabel(label, { exact: true }).inputValue(); },
      async planSource(value) {
        await tab("Payment");
        await page.getByRole("group", { name: "Plan source" }).getByText(value, { exact: true }).click();
      },
      async addExtra(name, cents, appPlanId) {
        await tab("Plans");
        await page.locator("button:visible").filter({ hasText: /^\s*Add product\s*$/ }).click();
        await page.locator("[data-l8-product] [name=product_name]").last().fill(name);
        const row = await block(name);
        await row.getByLabel("Regular price", { exact: true }).fill((cents / 100).toFixed(2));
        await row.locator("label").filter({ hasText: /^\s*Add-on\s*$/ }).click();
        if (!await row.locator("[name=addon]").isChecked()) throw new Error("'Add-on' did not turn on.");
        await row.getByLabel("Provider price or product ID", { exact: true }).fill("price_t29extra");
        const found = [await row.getByLabel("Billing period", { exact: true }).inputValue(), await row.locator("[name=unit]").inputValue(), await row.locator("[name=addon_route]").inputValue()];
        if (found.join() !== "4,week,") throw new Error("A new extra offer is not every 4 weeks without a route: " + found.join());
        if (appPlanId) await row.getByLabel("App plan ID", { exact: true }).fill(appPlanId);
      },
      plans: names,
      async save(plan) {
        const row = page.locator("[data-l8-product]").nth((await names()).indexOf(plan));
        return pressSave(page, "/dyn/l8/offers/" + id, "offer", async () => plain(await row.innerText()));
      },
      async reload() { await page.reload(); await ready(); },
      async close() { await page.context().close(); },
    };
  }
  async function openFunnelEditor(page: Page): Promise<FunnelEditor> {
    const box = (value: string) => page.locator(`[data-l2="sets-value"][data-var="ready:price_country"][data-value="${value.toLowerCase()}"]`);
    const ready = async () => {
      await page.waitForLoadState("networkidle");
      if (!await box("UK").isVisible()) await page.locator(".studio-outline-name:visible").filter({ hasText: "Choice" }).click();
      await box("UK").waitFor();
    };
    await page.goto(`http://${EDITOR}:${port}/admin/leadgen/sections/${question}/edit`);
    await ready();
    return {
      priceCountry: value => box(value).inputValue(),
      async typePriceCountry(value, text) { await box(value).fill(text); await box(value).blur(); },
      save: value => pressSave(page, "/sections/" + question, "country", async () => plain(await box(value).locator("xpath=ancestor::fieldset[1]").innerText())),
      async reload() { await page.reload(); await ready(); },
      async close() { await page.context().close(); },
    };
  }
}
