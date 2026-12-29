// T75 public worker, with a log on its existing fetch stand-in.
// T75. All verdicts come from Chromium and the traffic at the other end.
// The admin API seeds the cases. Every external request ends here.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page, type Locator } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import admin from "../../src/admin/router";
import type { Env } from "../../src/env";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { addSite, createDb, env } from "./x06-a2-sqlite";
import { cardScript, PriceSide, READER, memoryKv } from "./t07-checkout";
import { saveSection } from "./dyn-look-section-save";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { loadSellSnapshot } from "./sell-snapshot";
type Row = Record<string, any>;
const editor = "https://studio.example";
const host = "shop.t75.test";
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP shop.t75.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t75.test"] });
}, 30000);
afterAll(async () => { await browser?.close(); });
const say = (row: string, data: unknown) => process.stdout.write("T75." + row + " " + JSON.stringify(data) + "\n");
const until = (read: () => Promise<unknown> | unknown) => expect.poll(read, { timeout: 12000 });
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release, arrived: false };
}
const paymentPack = /\/(?:l9|l10)[.-]|\/pay\/return\.js/;
const form = /\/l10-(checkout|form|stripe)[.-]/;
const stripe = (url: URL) => url.hostname.startsWith("js.stripe.");
const offerPath = /^\/lg\/dyn\/l8\/offer$/;
const prepare = "/lg/dyn/pay/prepare";
const intent = "/lg/dyn/pay/stripe/intent";
type Trace = { path: string; at: number; stage: string; body?: string };
type Options = { timed?: boolean; refuse?: boolean; country?: string; holds?: string[]; freeze?: boolean };
const offers = [
  { name: "Basic", ref: "price_Oak", regular: 2499 },
  { name: "Plus", ref: "price_Pine", regular: 1999 },
];

async function lab(width: number, run: (s: Store) => Promise<void>, revised = false) {
  const db = createDb();
  for (const key of ["log", "info"] as const) vi.spyOn(console, key).mockImplementation(() => {});
  const bindings = { ...env(db), CACHE: memoryKv(), CLOUDFLARE_CF_FETCH_ENABLED: "false",
    LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID(), LEADGEN_OFFER_TOKEN_KEY: crypto.randomUUID() } as unknown as Env;
  // The SQLite helper's batch uses run(), even for statements returning rows.
  const statement = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const query = statement(sql);
    if (/^\s*SELECT/i.test(sql)) query.run = query.all.bind(query);
    return query;
  };
  const side = new PriceSide(offers.map(({ regular, ...row }, i) => ({ ...row, price: { regular }, weeks: 4,
    introRef: "unused" + i, appId: String(i + 1).padEnd(24, "0") })),
    revised ? { cents: 500, createReply: "normal" } : undefined);
  side.coupon("winter", 800);
  const amplitude: Row[] = [], bids: string[] = [], invoices: number[] = [], errors: string[] = [];
  const outbound: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
    outbound.push(request.method+" "+url.origin+url.pathname);
    if (/axon|applovin/.test(url.hostname)) errors.push("Unexpected server copy to AppLovin");
    if (url.hostname.includes("amplitude")) {
      amplitude.push(...(await request.json() as Row).events);
      return Response.json({ code: 200 });
    }
    if (/^bid[35]\.example$/.test(url.hostname)) {
      bids.push(url.hostname);
      return Response.json({ status: "accepted", link: url.origin + "/go" });
    }
    const creation = request.method === "POST" && url.pathname === "/v1/subscriptions";
    const reply = await side.answer(request);
    if (creation) {
      invoices.push((await reply.clone().json() as Row).latest_invoice.amount_due);
    }
    return reply;
  });
  addSite(db, "t75", "Example", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('t75',?,'active')").run(host);
  const pending = new Set<Promise<unknown>>();
  const ctx = { waitUntil(p: Promise<unknown>) { pending.add(p); void p.catch(e => errors.push(String(e))).finally(() => pending.delete(p)); },
    passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  const drain = async () => { while (pending.size) await Promise.allSettled([...pending]); };
  const ask = (path: string, method: string, headers: HeadersInit, body?: string) =>
    admin.request(path, { method, headers, body }, bindings, ctx as never);
  const api = async (method: string, path: string, body?: unknown): Promise<Row> => {
    const res = await ask("/api/admin/leadgen" + path, method, { "content-type": "application/json" }, JSON.stringify(body));
    const raw = await res.text();
    if (!res.ok) throw Error(method + " " + path + " " + res.status + " " + raw.slice(0, 600));
    return raw ? JSON.parse(raw) : {};
  };
  const held = new Map<string, ReturnType<typeof gate>[]>();
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const headers = new Headers();
      for (const [name, val] of Object.entries(incoming.headers)) if (val !== undefined) headers.set(name, String(val));
      headers.set("CF-Connecting-IP", headers.get("x-fixture-ip") ?? "192.0.2.75");
      const url = new URL("http://" + incoming.headers.host + incoming.url);
      const request = new Request(url, { method: incoming.method, headers, ...(chunks.length && { body: Buffer.concat(chunks) }) });
      Object.defineProperty(request, "cf", { value: { country: headers.get("cf-ipcountry") ?? "US", regionCode: "NY" } });
      const reply = await worker.fetch(request as never, bindings as never, ctx as never);
      const bytes = Buffer.from(await reply.arrayBuffer());
      const hold = held.get(url.pathname)?.shift();
      if (hold) { hold.arrived = true; await hold.wait; }
      outgoing.writeHead(reply.status, [...reply.headers].filter(([name]) => !["strict-transport-security", "content-security-policy"].includes(name)));
      outgoing.end(bytes);
    } catch (e) { errors.push(String(e)); outgoing.writeHead(500).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const origin = "http://" + host + ":" + (server.address() as AddressInfo).port;
  let visitor = 0;
  async function open(opts: Options = {}) {
    const number = visitor++;
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, locale: "en-US",
      hasTouch: true, deviceScaleFactor: width === 390 ? 2 : 1, userAgent: READER, serviceWorkers: "block",
      timezoneId: "America/New_York", extraHTTPHeaders: { "cf-ipcountry": opts.country ?? "US", "x-fixture-ip": (number < 250 ? "192.0.2." : "198.51.100.") + (1 + number % 250) } });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const trace: Trace[] = [], replies: Row[] = [], app: any[][] = [];
    const mark = (path: string, stage: string, body?: string) => trace.push({ path, stage, at: Date.now(), body });
    const stops = (opts.holds ?? []).map(path => {
      const stop = gate();
      held.set(path, [...held.get(path) ?? [], stop]);
      return stop;
    });
    page.on("dialog", d => void d.accept());
    page.on("pageerror", e => {
      // The editor's canvas is a sandboxed frame; Chromium's own words about it aren't ours.
      if (!/Service worker is disabled because the context is sandboxed/.test(e.message)) errors.push(e.message);
    });
    page.on("request", r => {
      const u = new URL(r.url());
      if (stripe(u) || r.resourceType() === "script" || u.pathname.includes("/dyn/"))
        mark(stripe(u) ? "stripe" : u.pathname, "request", r.postData() ?? undefined);
    });
    page.on("response", async r => {
      const path = new URL(r.url()).pathname;
      if (path === prepare || path === intent) mark(path, "headers", String(r.status()));
      if (offerPath.test(path) && !new URL(r.url()).search) replies.push({ status: r.status(), ...await r.json().catch(() => ({})) });
    });
    if (opts.timed) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 70, downloadThroughput: 1125000, uploadThroughput: 375000 });
    }
    if (opts.freeze) await page.clock.setFixedTime(new Date("2026-01-15T15:00:00Z"));
    await page.exposeFunction("__standInCards", (op: "pay" | "read", secret: string) => side.browser(op, secret, false));
    await page.exposeFunction("recordApp", (...args: any[]) => app.push(args));
    await page.addInitScript(`
      window.__standInCardInput = true;
      window.axon = (...args) => window.recordApp(...args);
      // A script can reuse a failed preload. Count the actual script insertions
      // independently of Chromium's request count.
      window.loads = [];
      new MutationObserver(records => {
        for (const r of records) for (const el of r.addedNodes) {
          if (el.tagName === "LINK" && el.rel === "preload" && el.as === "script" && new URL(el.href).hostname.startsWith("js.stripe.")) window.loads.push("preload");
          if (el.tagName === "SCRIPT" && el.src && new URL(el.src).hostname.startsWith("js.stripe.")) window.loads.push("script");
          if (el.querySelector?.('input[aria-label="Test card"]')) window.loads.push("card");
        }
      }).observe(document, { childList:true, subtree:true });
    `);
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url());
      if (url.origin === origin) return route.continue();
      if (url.origin === editor && url.pathname.startsWith("/lg/runtime/")) {
        const res = await worker.fetch(new Request(origin + url.pathname + url.search) as never, bindings as never, ctx as never);
        return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
      }
      if (url.origin === editor) {
        const response = await ask(url.pathname + url.search, r.method(), r.headers(), r.postData() ?? undefined);
        return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
      }
      if (stripe(url)) return opts.refuse ? route.abort() : route.fulfill({ contentType: "application/javascript", body: cardScript });
      if (url.hostname.includes("amplitude") && r.method() === "POST") amplitude.push(...r.postDataJSON().events);
      return route.fulfill({ contentType: "application/javascript", body: "", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    });
    const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).filter({ visible: true }).first();
    const email = "visit-" + crypto.randomUUID() + "@example.com";
    const box = page.locator("input:visible,textarea:visible").first();
    const card = page.getByLabel("Test card");
    const go = async (slug = "shop") => {
      const res = await page.goto(origin + "/lg/" + slug);
      expect(res?.status()).toBe(200);
      await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    };
    const next = () => button("Continue").tap();
    const toEmail = async () => { await go(); await next(); await box.waitFor(); };
    const pay = async () => {
      await box.fill(email);
      await box.press("Tab");
      if (opts.holds?.includes(prepare)) {
        await page.waitForTimeout(250);
        expect(trace.filter(t => t.path === "stripe" || form.test(t.path) || t.path === prepare)).toEqual([]);
        mark("Continue", "valid email");
      }
      await next();
      await page.getByText("Pay screen", { exact: true }).first().waitFor();
    };
    const enter = async () => { await toEmail(); await pay(); };
    const picture = async (name: string) => {
      if (process.env.HAND_PICTURES) await page.screenshot({ path: process.env.HAND_PICTURES + "/t75-" + name + "-" + width + ".png" });
    };
    return { page, go, next, toEmail, pay, enter, button, box, email, card, trace, replies, app, stops, picture,
      close: async () => { for (const stop of stops) stop.release(); await context.close(); } };
  }
  const publish = async (q: Row) => {
    await api("PUT", "/quotes/" + q.public_id + "/activation/t75", { enabled: true, slug: "shop" });
  };
  try {
    await run({ outbound, api, db, bindings, publish, open, side, amplitude, bids, invoices, drain, errors, width });
    await drain();
    expect(errors).toEqual([]);
  } finally {
    for (const c of browser.contexts()) await c.close();
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    await drain();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    db.close();
  }
}
type Store = { outbound: string[]; api: (method: string, path: string, body?: unknown) => Promise<Row>; db: ReturnType<typeof createDb>;
  bindings: Env; publish: (q: Row) => Promise<void>; open: (opts?: Options) => Promise<Visit>;
  side: PriceSide; amplitude: Row[]; bids: string[]; invoices: number[]; errors: string[]; width: number; drain: () => Promise<void> };
type Visit = { page: Page; go: (slug?: string) => Promise<void>; next: () => Promise<void>; toEmail: () => Promise<void>;
  pay: () => Promise<void>; enter: () => Promise<void>; button: (name: string | RegExp) => Locator; box: Locator; email: string;
  card: Locator; trace: Trace[]; replies: Row[]; app: any[][]; stops: ReturnType<typeof gate>[]; picture: (name: string) => Promise<void>; close: () => Promise<void> };

async function section(s: Store, name: string, parts: Row[] = [], more: Row = {}) {
  const prefix = "q_" + name.toLowerCase();
  return s.api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", status: "active",
    headline_text: name, continue_mode: "button", content_json: { components: [
      { type: "TextBlock", question_id: prefix + "_text", props: { role: "body", text: name + " screen" } }, ...parts,
      { type: "ContinueButton", question_id: prefix + "_go", props: { label: "Continue" } },
    ] }, ...more });
}
async function quote(s: Store, parts: Row[] = []) {
  const q = await s.api("POST", "/quotes", { quote_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active" });
  await markNewerEngine(s.db, q.funnels[0].public_id);
  const welcome = await section(s, "Welcome", parts);
  await s.api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: welcome.id, position: 0 }] });
  return { q, welcome, variant: q.funnels[0].variants[0].public_id as string };
}
async function product(s: Store, n: number, winter: boolean) {
  const { name, regular, ref } = offers[n]!;
  const period = { unit: "week", count: 4 };
  const saved = await s.api("POST", "/dyn/l8/offers", {
    name: ref.slice(6), provider: "stripe", mode: "live", status: "active",
    products: [{ key: "new_1", name, kind: "subscription", addon: false, regular_cents: regular, interval: period, period, provider_ref: ref, labels: [] }],
    price_lists: winter ? [{ key: "new_9", name: "Winter discount", kind: "extra", items: [{ product: "new_1", price_cents: 1699, provider_ref: "winter" }] }] : [],
    codes: { from_link: true, items: [{code:"SUN",kind:"discount",list:"new_9"},{code:"LEE",kind:"referral"}] }, settings: { wallets: { apple_pay: false, google_pay: false, paypal: false },
      currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const [slot, prefix] of [["stripe_secret_key", "sk"], ["stripe_publishable_key", "pk"]] as const)
    await vaultPut(s.bindings.DB, s.bindings, { kind: "product_offer", id: saved.id }, slot, [prefix, "live", "fixture"].join("_"));
  return s.api("GET", "/dyn/l8/offers/" + saved.id);
}
const events: Record<string, string> = {
  payment_form_failed: "stripe_load_failed", payment_retried: "stripe_retry_clicked", popup_shown: "exit_intent_shown",
  popup_converted: "exit_intent_converted", popup_closed: "exit_intent_dismissed",
};
const scripts = (v: Visit) => v.trace.filter(t => t.path === "stripe" || paymentPack.test(t.path));
const cards = (v: Visit) => scripts(v).filter(t => t.path === "stripe" || form.test(t.path));
async function quiet(v: Visit, ms = 650) {
  await v.page.waitForTimeout(ms);
  await v.page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
}
export { lab, quote, section, product, quiet, type Store, type Visit };
