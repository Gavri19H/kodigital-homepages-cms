// Set-up of T79.1: one invented funnel (Email on the shared first page, then Pay and Thanks), the real worker behind a real
// HTTPS server, a real browser, and stand-ins for the app account and the PayPro shop (T29's Side). The shop's page posts one
// ORDER_STATUS, URL-encoded, to the site's /lg/dyn/pay/paypro/return in the window it stands in.
// How views are counted: every frame puts `t79=main|frame` on the address of its own /lg/track requests; the server writes the
// mark and the events down in one line and takes the mark off again. A /lg/track request without a mark is an error, so a count
// of zero can't come from a request that was missed. Nothing leaves this machine: every other address is refused.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from "playwright";
import { expect, vi } from "vitest";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import worker from "../../src/index";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { ctxCapture } from "./leadgen-analytics-harness";
import { hasBrowser, Side, type Fields } from "./t29-shop";
import { addSite, createDb, env as sqliteEnv } from "./x06-a2-sqlite";

export { hasBrowser };
export const PAY = "Pay $24.99", THANKS = "Your plan is on its way.", GO = "Continue";
export const STATUS = { Processed: "completed", Declined: "declined", Waiting: "waiting", Review: "review" } as const;
export type Status = keyof typeof STATUS;
const HOST = "shop.t79.test", PAYPRO = "store.payproglobal.com", API = "/api/admin/leadgen", RETURN = "/lg/dyn/pay/paypro/return", BLANK = "/t79-blank";
const TOKEN = "fixture-buyer", BUYER = { id: "000000000000000000000001", email: "buyer@example.com" };
export const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export async function until(what: () => boolean | Promise<boolean>, ms = 12_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await what()) return true;
  return false;
}

/** One request at the site's server. `from`: the window that sent it, for /lg/track its own mark, for a page where it is shown. */
export interface Line { at: number; what: "page" | "track" | "attempt" | "pay" | "return"; from: "main" | "frame" | "?"; path: string; status: number; ms: number; views: string[]; events: string[]; location: string }

/** Every object with an event_id in a tracking body: [name of the event, event_id]. */
function eventsOf(text: string): [string, string][] {
  const found: [string, string][] = [];
  const walk = (one: unknown) => {
    if (!one || typeof one !== "object") return;
    const row = one as Fields;
    if (typeof row.event_id === "string") found.push([Object.values(row).includes("quote_view") ? "quote_view" : String(row.event_type ?? row.type ?? row.event ?? row.name ?? "?"), row.event_id]);
    for (const value of Object.values(row)) walk(value);
  };
  try { walk(JSON.parse(text)); } catch { /* not JSON: the caller sees a request without events */ }
  return found;
}

// In every window of the site: its mark on the address of its tracking requests.
const MARK = `(() => { if (location.hostname !== ${JSON.stringify(HOST)}) return;
  const mark = top === self ? "main" : "frame";
  const to = address => { const url = new URL(address, location.href); if (url.pathname !== "/lg/track") return address; url.searchParams.set("t79", mark); return url.href; };
  const ask = window.fetch, beacon = navigator.sendBeacon, open = XMLHttpRequest.prototype.open;
  window.fetch = function (input, init) { return typeof input === "object" && "url" in input ? ask.call(this, to(input.url) === input.url ? input : new Request(to(input.url), input), init) : ask.call(this, to(String(input)), init); };
  navigator.sendBeacon = function (address, data) { return beacon.call(navigator, to(String(address)), data); };
  XMLHttpRequest.prototype.open = function (method, address, ...more) { return open.call(this, method, to(String(address)), ...more); };
})()`;
// In the main window, before the page's own scripts: writes every message down, and holds the returned one back from the page's
// listeners while __t79.hold is on. __t79.deliver() hands them the same event object, so source and origin are the original ones.
const HOLD = `(() => { if (top !== self || location.hostname !== ${JSON.stringify(HOST)}) return;
  const box = window.__t79 = { hold: false, heard: [], held: [], presses: [], deliver() { this.hold = false; const all = this.held.splice(0); for (const [fn, event] of all) fn(event); return all.length; } };
  const add = window.addEventListener, drop = window.removeEventListener, twins = new Map();
  const said = event => { try { return JSON.stringify(event.data) ?? ""; } catch { return ""; } };
  const returned = event => /"(completed|declined|waiting|review|returned)"/.test(said(event));
  add.call(window, "message", event => { box.heard.push({ data: said(event), origin: event.origin, returned: returned(event) }); });
  add.call(window, "pointerdown", event => { box.presses.push([event.timeStamp, event.clientX, event.clientY]); }, true);
  window.addEventListener = function (type, fn, options) {
    if (type !== "message" || !fn) return add.call(this ?? window, type, fn, options);
    const call = event => typeof fn === "function" ? fn.call(window, event) : fn.handleEvent(event);
    const twin = event => { if (box.hold && returned(event)) box.held.push([call, event]); else call(event); };
    twins.set(fn, twin); return add.call(window, type, twin, options);
  };
  window.removeEventListener = function (type, fn, options) { return drop.call(this ?? window, type, type === "message" && twins.get(fn) || fn, options); };
})()`;

function memoryKv() {
  const rows = new Map<string, { value: string; metadata: unknown }>();
  const get = async (key: string, options?: unknown) => {
    const value = rows.get(key)?.value, type = typeof options === "string" ? options : (options as { type?: string } | undefined)?.type;
    return value === undefined ? null : type === "json" ? JSON.parse(value) : type === "arrayBuffer" ? new TextEncoder().encode(value).buffer : value;
  };
  return {
    get, getWithMetadata: async (key: string, options?: unknown) => ({ value: await get(key, options), metadata: rows.get(key)?.metadata ?? null, cacheStatus: null }),
    put: async (key: string, value: string, options?: { metadata?: unknown }) => { rows.set(key, { value: String(value), metadata: options?.metadata }); },
    delete: async (key: string) => { rows.delete(key); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...rows.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "", cacheStatus: null }),
  };
}

let browser: Browser | undefined, tls: { key: Buffer; cert: Buffer } | undefined;
export async function closeBrowser() { await browser?.close(); browser = undefined; }
/** A certificate of this run's own, for HTTPS on this machine. */
function certificate() {
  if (tls) return tls;
  const dir = mkdtempSync(join(tmpdir(), "t79-")), key = join(dir, "key.pem"), cert = join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=" + HOST, "-addext", "subjectAltName=DNS:" + HOST, "-keyout", key, "-out", cert], { stdio: "ignore" });
  tls = { key: readFileSync(key), cert: readFileSync(cert) };
  rmSync(dir, { recursive: true, force: true });
  return tls;
}

export async function openShop({ delivery = "iframe", width = 390 }: { delivery?: "iframe" | "redirect"; width?: number } = {}) {
  for (const name of ["log", "info", "warn"] as const) vi.spyOn(console, name).mockImplementation(() => {});
  const phone = width < 768, sqlite = createDb(), errors: string[] = [], lines: Line[] = [], start = Date.now();
  const env = { ...sqliteEnv(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "t79-fixture", LEADGEN_OFFER_TOKEN_KEY: "t79-fixture", CACHE: memoryKv() } as unknown as Env;
  const side = new Side([]);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => side.answer(new Request(input, init)));
  addSite(sqlite, "t79", "Shop", "health");
  sqlite.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t79', ?, 'active')").run(HOST);

  async function send(method: string, path: string, body?: unknown): Promise<Fields> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
    const res = await admin.request(API + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, env as never, ctx), text = await res.text();
    await Promise.all(promises);
    if (!res.ok) throw new Error(`SET-UP ${method} ${path}: ${res.status} ${text.slice(0, 700)}`);
    return JSON.parse(text) as Fields;
  }

  /* ---------- the offer ---------- */
  const offer = await send("POST", "/dyn/l8/offers", {
    name: "Four", provider: "paypro", mode: "live", status: "active",
    products: [{ key: "new_1", name: "A", kind: "subscription", addon: false, regular_cents: 2499, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "99000004", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 }, currency: { code: "USD", show: "offer", rates: [] } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "email", plan_source: "offer", app_api_base: side.home, ltv: { enabled: false }, paypro: { delivery } },
  });
  for (const [slot, value] of Object.entries({ app_internal_key: "fixture-internal", paypro_signing_key: "fixture-signing", paypro_secret_key: "fixture-secret" })) await vaultPut(env.DB, env, { kind: "product_offer", id: offer.id }, slot, value);
  const plan = (await send("GET", "/dyn/l8/offers/" + offer.id)).products[0].key as string;

  /* ---------- the screens: each with one text line and Continue ---------- */
  const screen = (name: string, line: string, more: unknown[] = []) => send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button",
    content_json: { components: [{ type: "TextBlock", question_id: `t79_${name.toLowerCase()}_line`, props: { role: "body", text: line } }, ...more, { type: "ContinueButton", question_id: `t79_${name.toLowerCase()}_go`, props: { label: GO } }] } });
  const email = await screen("Email", "Where do we send it?", [{ type: "EmailInputQuestion", question_id: "t79_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }]);
  const pay = await screen("Pay", "One plan, every four weeks.", [{ type: "Checkout", question_id: "t79_checkout", props: { source: { offer: offer.id }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: plan } }]);
  const thanks = await screen("Thanks", THANKS);
  const quote = await send("POST", "/quotes", { quote_name: "Shop", activity: "quote_funnel", verticals: ["life"], status: "active" }), funnel = String(quote.funnels[0].public_id);
  await send("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { sections: [pay, thanks].map((one, position) => ({ section_id: one.id, position })) });
  await send("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: email.id, position: 0 }] });
  await send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
  await send("POST", `/dyn/looks-move/${funnel}`, { token });
  const row = sqlite.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote.public_id) as { id: number };
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('t79', ?, 1, 'plans')").run(row.id);

  /* ---------- the site's server ---------- */
  const slow = { payment: 0 }, cardScript = { asked: 0 };
  const server = createServer(certificate(), async (incoming, outgoing) => {
    const chunks: Buffer[] = [], came = Date.now();
    for await (const chunk of incoming) chunks.push(chunk as Buffer);
    const url = new URL(`https://${incoming.headers.host}${incoming.url}`), path = url.pathname, text = Buffer.concat(chunks).toString();
    if (path === BLANK) { outgoing.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Blank</title><body></body>"); return; }
    const mark = url.searchParams.get("t79"), shown = incoming.headers["sec-fetch-dest"];
    url.searchParams.delete("t79");
    const what: Line["what"] | null = path === "/lg/track" ? "track" : path === "/lg/attempt" ? "attempt" : path === RETURN ? "return" : path.startsWith("/lg/dyn/pay/") ? "pay" : shown === "document" || shown === "iframe" ? "page" : null;
    const events = what === "track" ? eventsOf(text) : [];
    const line: Line = { at: came - start, what: what ?? "page", from: what === "track" ? (mark as Line["from"] | null) ?? "?" : shown === "iframe" ? "frame" : shown === "document" ? "main" : "?", path: `${incoming.method} ${what === "track" ? path : path + url.search}`, status: 0, ms: 0,
      views: events.filter(([name]) => name === "quote_view").map(([, id]) => id), events: events.map(([name]) => name), location: "" };
    if (what) lines.push(line);
    if (what === "track" && (!mark || !events.length)) errors.push(`a tracking request that wasn't understood: ${mark ?? "no mark"}, ${text.slice(0, 200)}`);
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined && !name.startsWith(":")) headers.set(name, String(value));
    headers.set("CF-Connecting-IP", "192.0.2.79");
    const request = new Request(what === "track" ? url.href : `https://${incoming.headers.host}${incoming.url}`, { method: incoming.method, headers, redirect: "manual", ...(chunks.length && { body: Buffer.concat(chunks) }) });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    try {
      const reply = await worker.fetch(request as never, env as never, { waitUntil() {}, passThroughOnException() {}, props: {} } as never), body = Buffer.from(await reply.arrayBuffer());
      line.status = reply.status; line.location = reply.headers.get("location") ?? "";
      if (what === "pay" && slow.payment) await wait(slow.payment);
      line.ms = Date.now() - came;
      if (reply.status >= 400) errors.push(`${incoming.method} ${path} ${reply.status} ${body.toString().slice(0, 300)}`);
      const cookies = reply.headers.getSetCookie();
      outgoing.writeHead(reply.status, { ...Object.fromEntries([...reply.headers].filter(([name]) => !/^(strict-transport-security|set-cookie|content-length|content-encoding)$/.test(name))), ...(cookies.length && { "set-cookie": cookies }) });
      outgoing.end(body);
    } catch (error) { errors.push("server crashed " + path + " " + String(error)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const site = `https://${HOST}:${(server.address() as AddressInfo).port}`, address = site + "/lg/plans";

  /* ---------- the visitor's window ---------- */
  browser ??= await chromium.launch({ args: ["--host-resolver-rules=MAP *.t79.test 127.0.0.1", "--disable-features=LocalNetworkAccessChecks"] });
  const contexts: BrowserContext[] = [];
  /** A fresh private window. */
  async function fresh(signedIn: boolean): Promise<Page> {
    const context = await browser!.newContext({ viewport: { width, height: phone ? 844 : 900 }, locale: "en-US", timezoneId: "America/New_York", isMobile: phone, hasTouch: phone, ignoreHTTPSErrors: true,
      userAgent: phone ? "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" });
    contexts.push(context);
    await context.route(/^https?:\/\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.hostname === HOST) return route.continue();
      if (url.hostname === PAYPRO) {
        side.write("PayPro", request.method(), url, request.postData() ?? "").status = 200; side.opened.push(url);
        return route.fulfill({ contentType: "text/html", body: `<!doctype html><meta name="viewport" content="width=device-width"><p>The stand-in shop</p><form method="post" action="${site}${RETURN}">${Object.keys(STATUS).map(one => `<button name="ORDER_STATUS" value="${one}">${one}</button> `).join("")}</form>` });
      }
      if (url.hostname === "js.stripe.com") { cardScript.asked++; return route.abort(); } // the page asks for it with PayPro too; nothing here needs it
      if (url.origin !== side.home) { errors.push("asked elsewhere " + url.origin); return route.abort(); }
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key", "access-control-allow-methods": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const reply = await side.answer(new Request(url, { method: request.method(), headers: request.headers(), body: request.postData() }));
      return route.fulfill({ status: reply.status, headers: { ...cors, "content-type": "application/json" }, body: await reply.text() }).catch(() => {});
    });
    await context.addInitScript(MARK);
    await context.addInitScript(HOLD);
    if (signedIn) await context.addInitScript(`if (location.hostname === ${JSON.stringify(HOST)}) window.__LG_DYN_ACCOUNT__ = ${JSON.stringify({ accessToken: TOKEN, userId: BUYER.id, email: BUYER.email })}`);
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on("pageerror", error => errors.push("page error " + error.message));
    return page;
  }
  const page = await fresh(true);
  const reads = async (of: Page = page) => (await of.locator("body").innerText()).replace(/[ \t\u00a0]+/g, " ");
  const named = (name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  /** Distinct quote views of one window, by event_id, among the lines from `from` on. */
  const views = (window: "main" | "frame", from = 0) => new Set(lines.slice(from).filter(one => one.what === "track" && one.from === window).flatMap(one => one.views)).size;
  return {
    page, side, errors, lines, slow, site, address, blank: site + BLANK, fresh, reads, named, views,
    /** The public link, up to the first screen and its first view (at most 5 s). */
    async open() { await page.goto(address); await named(GO).waitFor(); await until(() => views("main") > 0, 5000); },
    /** Email, Continue: up to the button that pays. */
    async toPay() {
      await page.locator("input:visible").first().fill(BUYER.email);
      await named(GO).click();
      await expect.poll(() => named(PAY).isEnabled().catch(() => false), { timeout: 15_000, message: "SET-UP: no button " + PAY }).toBe(true);
    },
    shopFrame: () => page.frames().find(one => one !== page.mainFrame() && one.url().includes(PAYPRO)) as Frame | undefined,
    /** Every message the main window got that names an outcome. */
    messages: async () => (await page.evaluate("window.__t79.heard") as { data: string; origin: string; returned: boolean }[]).filter(one => one.returned),
    /** One readable line per request, for a red case. */
    story: () => lines.map(one => `${one.at} ${one.from} ${one.what} ${one.path} ${one.status}${one.events.length ? " [" + one.events.join(",") + "]" : ""}${one.location ? " -> " + one.location : ""}`).join("\n"),
    async picture(name: string, of: Page = page) { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await of.screenshot({ path: `${dir}/${name}-${width}.png` }); } },
    async close() {
      for (const one of contexts) await one.close();
      server.closeAllConnections();
      await new Promise(done => server.close(done));
      vi.unstubAllGlobals(); vi.restoreAllMocks(); sqlite.close();
    },
  };
}
export type Shop = Awaited<ReturnType<typeof openShop>>;

export interface Returned { status: Status; before: number; frameViews: number; mainViews: number; messages: { data: string; origin: string }[]; delivered: number; location: string }
/** Email, Pay, and the shop's return inside the page: the message is held, three seconds pass, the views are counted. */
export async function returnInFrame(shop: Shop, status: Status, hold = true): Promise<Returned> {
  await shop.open(); await shop.toPay();
  await shop.page.evaluate(`window.__t79.hold = ${hold}`);
  const before = shop.lines.length;
  await shop.named(PAY).click();
  if (!await until(() => !!shop.shopFrame(), 15_000)) throw new Error("SET-UP: no shop in the page\n" + shop.story() + "\n" + shop.errors.join("\n"));
  await shop.shopFrame()!.getByRole("button", { name: status, exact: true }).click();
  if (!await until(() => shop.lines.some(one => one.what === "return" && one.status > 0), 10_000)) throw new Error("SET-UP: the return never reached the site\n" + shop.story());
  await until(async () => (await shop.messages()).length > 0, 8000);
  await wait(3000);
  return { status, before, frameViews: shop.views("frame"), mainViews: shop.views("main"), messages: await shop.messages(), delivered: 0, location: shop.lines.find(one => one.what === "return")!.location };
}
/** Hands the held message to the page's own listeners, as the event it was. */
export const deliver = async (shop: Shop) => shop.page.evaluate("window.__t79.deliver()") as Promise<number>;
