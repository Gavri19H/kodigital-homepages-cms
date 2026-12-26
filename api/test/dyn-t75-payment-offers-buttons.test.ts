// T75. All verdicts come from Chromium and the traffic at the other end.
// The admin API seeds the cases. Every external request ends here.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page, type Locator } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
import { cardScript, PriceSide, READER, memoryKv } from "./helpers/t07-checkout";
import { saveSection } from "./helpers/dyn-look-section-save";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { loadSellSnapshot } from "./helpers/sell-snapshot";

/*
 * Single-line negative controls on this tree, one per row. Paths below are
 * relative to src/public/leadgen/dynamic unless prefixed with src/.
 * Rebuild the generated browser packs after changing a client source.
 *
 * 1.1 registry.ts:436                       seed first with "l10-form"
 * 1.2 l10/client/pack.ts:254                call preloadStripe unconditionally
 * 1.3 l10/client/pack.ts:242                drop the paywall listener
 * 1.4 l10/client/pack-form.ts:79            omit the second prepare
 * 1.5 l10/client/pack.ts:254                omit the startup preload
 * 1.6 registry.ts:436                       seed first with "l10"
 * 2.1 l9/client/pack.ts:592                 omit plan_type
 * 2.2 l7/client/popup.ts:418                omit popup_shown
 * 2.3 l7/client/popup.ts:560                omit popup_closed
 * 2.4 l7/client/popup.ts:437                omit popup_converted
 * 2.5 l9/client/summary.ts:56               keep the unmodified label
 * 2.6 l10/client/stripe.ts:79               remove the last retry delay
 * 2.7 l11/client/core.ts:220                keep the failure latch set
 * 2.8 l10/client/stripe.ts:287              leave Pay at the original amount
 * 2.9 l10/client/stripe.ts:444              omit confirmation for the card
 * 3.1 src/admin/leadgen/dynamic/l8/auction-handlers.ts:185 reject share <= 0
 * 3.2 src/admin/leadgen/dynamic/l8/auction-handlers.ts:177 allow all zeros
 * 3.3 l8/split.ts:13                        return the zero-share candidate
 * 3.4 l8/resolve.ts:151                     allow the sole zero-share offer
 * 3.5 l8/resolve.ts:50                      always use US
 * 3.6 l8/resolve.ts:148                     return null when all shares are zero
 * 3.7 src/admin/leadgen/auctions-handlers.ts:1259 force enabled to true
 */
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
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init), url = new URL(request.url);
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
    await run({ api, db, bindings, publish, open, side, amplitude, bids, invoices, drain, errors, width });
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
type Store = { api: (method: string, path: string, body?: unknown) => Promise<Row>; db: ReturnType<typeof createDb>;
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
async function quote(s: Store) {
  const q = await s.api("POST", "/quotes", { quote_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active" });
  await markNewerEngine(s.db, q.funnels[0].public_id);
  const welcome = await section(s, "Welcome");
  await s.api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: welcome.id, position: 0 }] });
  return { q, variant: q.funnels[0].variants[0].public_id as string };
}
async function product(s: Store, n: number, winter: boolean) {
  const { name, regular, ref } = offers[n]!;
  const period = { unit: "week", count: 4 };
  const saved = await s.api("POST", "/dyn/l8/offers", {
    name: ref.slice(6), provider: "stripe", mode: "live", status: "active",
    products: [{ key: "new_1", name, kind: "subscription", addon: false, regular_cents: regular, interval: period, period, provider_ref: ref, labels: [] }],
    price_lists: winter ? [{ key: "new_9", name: "Winter discount", kind: "extra", items: [{ product: "new_1", price_cents: 1699, provider_ref: "winter" }] }] : [],
    codes: { from_link: false, items: [] }, settings: { wallets: { apple_pay: false, google_pay: false, paypal: false },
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
async function connections(s: Store, q: Row, pay: Row) {
  const at = "/dyn/l11/quotes/" + q.public_id + "/connectors", now = await s.api("GET", at);
  const amp = crypto.randomUUID(), app = crypto.randomUUID();
  const value = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
  await s.api("PUT", at, { v: 1, revision: now.revision,
    connectors: [{ id: amp, name: "Counts", kind: "web", preset: "amplitude", web: { method: "POST", url: "https://amplitude.example/events", headers: [], body: "json" } },
      { id: app, name: "Items", kind: "applovin", applovin: { event_key: "fixture" } }],
    plan: [...Object.entries(events).map(([moment, event]) => ({ moment, cells: [{ key: "cell-" + moment, connector_id: amp, event,
      rules: { how_often: "always", ...(moment.startsWith("popup") && { screens: [pay.public_id] }) },
      fields: moment.startsWith("popup") ? [{ ...value("plan", "plan_type"), group: "event" }] : [] }] })),
    { moment: "paywall_seen", cells: [{ key: "view", event: "view_item", connector_id: app, rules: { how_often: "always" },
      fields: [value("value", "price"), value("currency", "currency"), value("items[0].price", "price"), value("items[0].item_id", "m_plan_id"),
        value("items[0].item_name", "m_plan_type"), { name: "items[0].quantity", source: { const: "1" } }] }] }] });
  await vaultPut(s.bindings.DB, s.bindings, { kind: "connector", id: amp }, "api_key", "fixture");
}
async function shop(s: Store, mode: "lazy" | "plain" | "events" | "pair") {
  const { q, variant } = await quote(s);
  const pair = mode === "pair", messages = mode === "events";
  const oak = await product(s, 0, messages);
  const pine = pair ? await product(s, 1, false) : undefined;
  const auction = pair ? await s.api("POST", "/auctions", { auction_name: "Pair", quote_id: q.id, status: "active" }) : undefined;
  const email = await section(s, "Email", [{ type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email",
    answer_type: "string", required: true, props: { label: "Email" } }]);
  const pay = await section(s, "Pay", mode === "plain" ? [] : [{ type: "Checkout", question_id: "q_checkout",
    props: { mode: "buy", source: auction ? { auction: auction.public_id } : { offer: oak.id }, plans_look: "theme", price_shown: "total",
      show: { plans: true, summary: !pair, payment: !pair, guarantee: false }, pay_look: { load_on_open: true } } }]);
  const own = [email, pay];
  if (!pair) own.push(await section(s, "Thanks"));
  if (messages) own.push(await section(s, "Exit", [{ type: "ContinueButton", question_id: "claim", props: { label: "Claim",
    dyn: { button_action: { do: "price_list", list: oak.price_lists[0].key, close_popup: true } } } }], { display_mode: "popup" }));
  await s.api("PUT", "/variants/" + variant, { sections: own.map((a, position) => ({ section_id: a.id, position })) });
  if (messages) {
    await s.api("PUT", "/dyn/l7/settings?quote=" + q.public_id, { rules: [{ id: "exit", popup: own.at(-1)!.public_id,
      trigger: { kind: "back_press" }, where: [pay.public_id], once: false }] });
    await connections(s, q, pay);
  }
  if (!pair) await s.publish(q);
  return { q, pay, oak, pine, auction };
}

const scripts = (v: Visit) => v.trace.filter(t => t.path === "stripe" || paymentPack.test(t.path));
const cards = (v: Visit) => scripts(v).filter(t => t.path === "stripe" || form.test(t.path));
async function quiet(v: Visit, ms = 650) {
  await v.page.waitForTimeout(ms);
  await v.page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
}
async function cold(s: Store, plain = false) {
  await shop(s, plain ? "plain" : "lazy");
  const row = plain ? "1.6" : "1.1";
  const samples: number[][] = [];
  for (let i = 0; i < (s.width === 390 ? 5 : 1); i++) {
    const v = await s.open({ timed: s.width === 390 });
    await v.go();
    await v.page.getByText("Welcome screen").first().waitFor();
    await quiet(v);
    expect(cards(v)).toEqual([]);
    expect(await v.card.count()).toBe(0);
    if (!i) {
      say(row + " Welcome", v.trace.map(t => t.path));
      if (!plain) await v.picture("welcome");
    }
    if (s.width === 390) samples.push(await v.page.evaluate<number[]>(`[performance.getEntriesByName("first-contentful-paint")[0].startTime,
      performance.getEntriesByType("navigation")[0].loadEventEnd]`));
    if (plain) {
      if (!i) {
        await v.next();
        await v.pay();
        await quiet(v);
        say("1.6 control", v.trace.map(t => t.path));
      }
      expect(scripts(v)).toEqual([]);
    }
    await v.close();
  }
  if (samples.length === 5) for (const [i, name] of ["FCP", "load"].entries()) {
    const ms = samples.map(x => x[i]!).sort((a,b) => a-b);
    expect(ms.every(x => x > 0)).toBe(true);
    say(row + " " + name, { day: new Date().toISOString().slice(0,10), ms, median: ms[2], range: [ms[0], ms[4]] });
  }
}
async function loading(s: Store, row: number) {
  await shop(s, "lazy");
  const v = await s.open({ holds: [prepare, prepare] });
  try {
    await v.toEmail();
    for (let i = 0; i < 2; i++) {
      const button = v.button("Continue");
      await button.scrollIntoViewIfNeeded();
      const rect = (await button.boundingBox())!;
      await v.page.touchscreen.tap(rect.x + rect.width/2, rect.y + rect.height/2);
      await quiet(v);
      expect(await v.page.getByText("Email screen", { exact: true }).isVisible()).toBe(true);
      expect(await v.box.inputValue()).toBe("");
      expect(cards(v)).toEqual([]);
    }
    say("1.2 Email", scripts(v));
    if (row === 2) return;
    expect(v.trace.filter(t => t.path === prepare)).toEqual([]);
    await v.pay();
    const [first, second] = v.stops;
    await until(() => first!.arrived).toBe(true);
    await until(() => cards(v).map(t => t.path)).toEqual(["stripe"]);
    await quiet(v, 250);
    expect(cards(v).map(t => t.path)).toEqual(["stripe"]);
    expect(await v.card.count()).toBe(0);
    expect(await v.page.evaluate("window.loads")).toEqual(["preload"]);
    expect(v.trace.filter(t => t.path === prepare && t.stage === "headers")).toEqual([]);
    say("1.3 held", v.trace.filter(t => cards(v).includes(t) || offerPath.test(t.path) || t.path === prepare || t.path === "Continue")
      .map(({ path, stage, at }) => [path, stage, at]));
    if (row === 3) return;
    first!.release();
    await until(() => second!.arrived).toBe(true);
    await until(() => cards(v).some(t => t.path.includes("/l10-form."))).toBe(true);
    const calls = v.trace.filter(t => t.path === prepare && t.stage === "request");
    expect(calls).toHaveLength(2);
    expect(JSON.parse(calls[0]!.body!)).not.toHaveProperty("email");
    expect(JSON.parse(calls[1]!.body!).email).toBe(v.email);
    expect(v.trace.filter(t => t.path === prepare && t.stage === "headers").map(t => t.body)).toEqual(["200"]);
    expect(v.trace.findIndex(t => form.test(t.path))).toBeGreaterThan(v.trace.findIndex(t => t.path === prepare && t.stage === "headers"));
    await quiet(v, 200);
    expect(await v.page.evaluate("window.loads")).not.toContain("card");
    expect(await v.card.count()).toBe(0);
    second!.release();
    await v.card.waitFor();
    expect(v.trace.filter(t => t.path === prepare && t.stage === "headers").map(t => t.body)).toEqual(["200","200"]);
    expect(cards(v).some(t => t.path.includes("/l10-stripe."))).toBe(true);
    say("1.4 card " + Date.now(), v.trace.filter(t => cards(v).includes(t) || offerPath.test(t.path) || t.path === prepare).map(({ path, stage, at }) => [path, stage, at]));
  } finally { await v.close(); }
}
async function countEvents(s: Store, v: Visit, expected: string[]) {
  await until(() => s.amplitude.length).toBeGreaterThanOrEqual(expected.length);
  await quiet(v, 1500);
  await s.drain();
  say("2 deliveries", s.amplitude.map(e => [e.event_type, e.event_properties?.plan]));
  expect(s.amplitude.map(e => e.event_type).sort()).toEqual([...expected].sort());
  for (const event of s.amplitude) if (event.event_type.startsWith("exit_intent_")) expect(event.event_properties.plan).toBe("4_week");
}
async function exitCase(s: Store, row: number) {
  await shop(s, "events");
  const v = await s.open();
  await v.enter();
  await v.card.waitFor();
  if (row === 1) {
    await quiet(v, 1500);
    await s.drain();
    expect(s.amplitude).toEqual([]);
    const views = v.app.filter(a => a.includes("view_item"));
    say("2.1 view_item", views.map(a => a.at(-1)?.items?.[0]?.item_name));
    expect(views).toHaveLength(1);
    expect(views[0]!.at(-1).items[0].item_name).toBe("4_week");
    return;
  }
  await quiet(v, 500);
  await v.page.evaluate("history.back()");
  await v.button("Claim").waitFor();
  await quiet(v, 500);
  if (row === 2) return countEvents(s, v, ["exit_intent_shown"]);
  await v.button(row === 3 ? /close/i : "Claim").tap();
  await v.button("Claim").waitFor({ state: "hidden" });
  if (row !== 5) return countEvents(s, v, ["exit_intent_shown", row === 3 ? "exit_intent_dismissed" : "exit_intent_converted"]);
  const summary = v.page.locator("[data-l9-summary]:visible");
  await until(() => summary.innerText()).toContain("Winter discount (32%)");
  const text = await summary.innerText();
  say("2.5 summary", text);
  expect(text.match(/discount/gi)).toHaveLength(1);
  expect(text).toContain("−$8.00");
  await v.picture("winter");
}
async function failure(s: Store, retry: boolean) {
  await shop(s, "events");
  const v = await s.open({ refuse: true });
  await v.enter();
  const again = v.button(/try again/i);
  await again.waitFor();
  await countEvents(s, v, ["stripe_load_failed"]);
  const requests = () => v.trace.filter(t => t.path === "stripe");
  const loads = () => v.page.evaluate<string[]>("window.loads");
  say("2.6 refused", { requests: requests(), loads: await loads() });
  expect(await loads()).toEqual(["preload","script","script","script"]);
  expect(requests().length).toBeGreaterThanOrEqual(3);
  if (retry) {
    await again.tap();
    await until(async () => (await loads()).length).toBeGreaterThan(4);
    await again.waitFor();
    await countEvents(s, v, ["stripe_load_failed", "stripe_retry_clicked", "stripe_load_failed"]);
  }
}
async function reprice(s: Store, confirm: boolean) {
  await shop(s, "events");
  const v = await s.open({ holds: [intent] });
  const pay = v.page.locator(".lg-dyn-pay-submit:visible:enabled");
  const total = v.page.locator("[data-l9-total]:visible");
  try {
    await v.enter();
    await v.card.fill("fixture");
    await pay.tap({ trial: true });
    await until(() => pay.innerText()).toContain("$24.99");
    expect(await total.innerText()).toContain("$24.99");
    await pay.scrollIntoViewIfNeeded();
    const b = (await pay.boundingBox())!;
    const tap = () => v.page.touchscreen.tap(b.x + b.width/2, b.y + b.height/2);
    await tap();
    await until(() => v.stops[0]!.arrived).toBe(true);
    await tap();
    expect(s.invoices).toEqual([2999]);
    v.stops[0]!.release();
    await until(() => pay.innerText()).toContain("$29.99");
    await quiet(v);
    expect(s.side.charges).toEqual([]);
    say("2.8 revised", { total: await total.innerText(), pay: await pay.innerText(), invoices: s.invoices, charges: s.side.charges });
    if (!confirm) {
      await until(() => total.innerText()).toContain("$29.99");
      await v.picture("revised");
      return;
    }
    await pay.tap();
    await v.page.getByText("Thanks screen").first().waitFor();
    await quiet(v);
    expect(s.side.charges).toEqual([{ way: "card", cents: 2999, currency: "usd" }]);
    expect(s.side.confirmations).toBe(1);
    say("2.9 charged", s.side.charges);
  } finally { await v.close(); }
}

async function shares(s: Store, row: number) {
  const { q, oak, pine, auction } = await shop(s, "pair");
  // These are the named Save shares / Save participating offers forms.
  const { page, picture } = await s.open();
  await page.goto(editor + "/admin/leadgen/dyn/l8/auctions/" + auction!.public_id + "?inspector=1");
  const inputs = page.locator("#l8-members input:visible");
  for (const id of [oak.id, pine!.id]) {
    await page.locator("#l8-product-offer").selectOption({ value: id });
    await page.locator("#l8-add").click();
    await page.locator('[data-l8-member="' + id + '"]').waitFor();
  }
  async function save(a: number, b: number) {
    await inputs.nth(0).fill(String(a));
    await inputs.nth(1).fill(String(b));
    const result = page.waitForResponse(r => r.url().endsWith("/members") && r.request().method() === "PUT");
    await page.getByRole("button", { name: "Save shares" }).click();
    expect((await result).ok()).toBe(Boolean(a || b));
    await page.locator("#l8-message").filter({ hasText: a || b ? /Saved/ : /share above 0.*at least one/i }).waitFor();
    await page.reload();
    await inputs.nth(1).waitFor();
    expect(await inputs.evaluateAll(es => es.map((e: any) => Number(e.value)))).toEqual(a ? [100,0] : [0,100]);
  }
  const rule = async () => {
    await page.getByLabel(/rule offer/i).selectOption({ label: "Oak" });
    await page.locator('[data-l8-rule-action="exclude"]').click();
    const conditions = page.locator("#l8-r-cond-mount");
    await conditions.getByRole("button", { name: /add condition/i }).first().click();
    await conditions.getByLabel("Field", { exact: true }).first().selectOption("country");
    await conditions.getByLabel("Condition", { exact: true }).first().selectOption("eq");
    await conditions.getByLabel("Value", { exact: true }).first().fill("US");
    await page.locator("#l8-add-rule").click();
    await page.locator("#l8-message").filter({ hasText: "Rule added" }).waitFor();
  };
  const visitors = new Set<string>();
  const visit = async (which: number, country = "US") => {
    const v = await s.open({ country });
    try {
      await v.enter();
      const body = v.page.locator("body");
      await until(() => body.innerText()).toMatch(which < 0 ? /offer isn[’\x27]t available/i : which ? /Plus/ : /Basic/);
      await until(() => v.replies.length).toBeGreaterThan(0);
      for (const reply of v.replies) {
        if (which < 0) expect(reply).toMatchObject({ status: 404, error: "no_offer" });
        else {
          expect(reply.status).toBe(200);
          expect(reply.offer.id).toBe(which ? pine!.id : oak.id);
          expect(reply.products.map((p: Row) => [p.name,p.regular_cents])).toEqual([[offers[which]!.name, offers[which]!.regular]]);
        }
      }
      const requests = v.trace.filter(t => offerPath.test(t.path) && t.body).map(t => JSON.parse(t.body!)).filter(r => !r.visit);
      expect(requests.length).toBeGreaterThan(0);
      const key = requests[0].visitor;
      expect(key).toBeTruthy();
      expect(visitors.has(key)).toBe(false);
      visitors.add(key);
      const words = await body.innerText();
      if (which !== 0) expect(words).not.toMatch(/Basic|\$24\.99/);
      if (which !== 1) expect(words).not.toMatch(/Plus|\$19\.99/);
      if (row !== 3) say("3." + row, { country, offers: v.replies.map(r => r.offer?.name ?? r.error), words });
      const plans = v.page.locator("[data-l9-plan]:visible");
      expect(await plans.count()).toBe(which < 0 ? 0 : 1);
      if (which >= 0) {
        const text = (await plans.innerText()).replace(/\s/g, "");
        expect(text).toContain(offers[which]!.name);
        expect(text).toContain(which ? "$19.99" : "$24.99");
      }
    } finally { await v.close(); }
  };
  if (row <= 3) await save(0,100);
  else await save(100,0);
  if (row > 2) await s.publish(q);
  if (row === 1) return picture("shares");
  if (row === 2) return save(0,0);
  if (row === 3) {
    for (let i = 0; i < 200; i++) await visit(1);
    await save(100,0);
    for (let i = 0; i < 200; i++) await visit(0);
    expect(visitors.size).toBe(400);
    say("3.3 visitors", { Pine: 200, Oak: 200 });
    return;
  }
  const zero = () => expect(s.db.prepare("UPDATE leadgen_dyn_auction_members SET share=0 WHERE auction_id=?").run(auction!.id).changes).toBe(2);
  if (row === 6) { zero(); await visit(0); }
  await rule();
  if (row === 6) zero();
  await visit(row === 4 ? -1 : row === 5 ? 0 : 1, row === 5 ? "CA" : "US");
}
async function lead(s: Store) {
  const { q, variant } = await quote(s);
  const participants: Row[] = [];
  for (const bid of [3,5]) {
    const name = "Partner" + bid, endpoint = "https://bid" + bid + ".example/lead";
    const offer = await s.api("POST", "/offers", { offer_name: name, provider: name, activity: "quote_funnel", vertical: "life",
      conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-" + bid], calls_provider_api: true,
      bid_source: "static", static_bid_value: bid, static_bid_currency: "USD", cap_enabled: false });
    await s.api("PATCH", "/offers/" + offer.id, { endpoint_production: endpoint, endpoint_staging: endpoint, request_method: "POST",
      static_brand_name: name, static_headline: name, static_subheadline: "Today" });
    await s.api("POST", "/offers/" + offer.id + "/payload-schemas", {
      schema_json: { version: 1, root: { type: "object", children: [{ path: "lead.goal", name: "goal", type: "string", required: true, source: "answer", internal_field: "goal" }] } },
      carrier_parse_json: { fields: { carrier_name: name, click_url: "{response:link}" } } });
    await s.api("POST", "/offers/" + offer.id + "/test", { environment: "production", sample_answers: { goal: "Try" } });
    const placement = (await s.api("GET", "/offers/" + offer.id)).placements[0].id;
    participants.push({ bid, placement, id: offer.id });
  }
  const goal = await section(s, "Goal", [{ type: "FreeTextQuestion", question_key: "goal", question_id: "q_goal", internal_field: "goal",
    answer_type: "string", required: true, props: { label: "What next?" } }], {
    selected_offers: participants.map(p => p.id), answer_maps: participants.map(p => ({ question_id: "q_goal", question_key: "goal", internal_field: "goal",
      answer_type: "string", offer_id: p.id, offer_payload_field_path: "lead.goal", provider_expected_type: "string", required_for_offer: true })) });
  const auction = await s.api("POST", "/auctions", { auction_name: "Lead", quote_id: q.id, status: "active", winner_logic: "highest_bid", floor_type: "percentage_of_max", floor_value: 0 });
  await s.api("PUT", "/auctions/" + auction.id + "/offers", { offers: participants.map((p, static_order) => ({
    offer_placement_id: p.placement, static_order, enabled: true })) });
  await s.api("PUT", "/variants/" + variant, { sections: [{ section_id: goal.id, position: 0 }], auction_id: auction.id });
  await s.publish(q);
  const { page } = await s.open();
  for (const enabled of [3,5]) {
    await page.goto(editor + "/admin/leadgen/auction/" + auction.public_id + "/edit?inspector=1");
    await page.locator('[data-tab="participating"]:visible').first().click();
    for (const p of participants) {
      await page.locator('[data-placement-id="' + p.placement + '"] [data-part-enabled]').setChecked(p.bid === enabled);
    }
    const saved = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/offers"));
    await page.locator("#lg-a-participating-save").click();
    expect((await saved).ok()).toBe(true);
    await s.drain();
    s.bids.length = 0;
    const v = await s.open();
    await v.go();
    await v.next();
    await v.box.fill("Explore");
    await v.next();
    await v.page.locator("a.lg-banner:visible").filter({ hasText: "Partner" + enabled }).first().waitFor();
    await quiet(v);
    expect(await v.page.locator("body").innerText()).not.toContain("Partner" + (8 - enabled));
    say("3.7 calls", s.bids);
    expect(s.bids).toEqual(["bid" + enabled + ".example"]);
    await v.close();
  }
}

async function pictureScreen(s: Store, fit: boolean) {
  loadSellSnapshot(s.db);
  const id = fit ? 17 : 16;
  const q = s.db.prepare("SELECT * FROM leadgen_quotes WHERE id=?").get(id) as Row;
  const funnel = s.db.prepare("SELECT * FROM leadgen_funnels WHERE quote_id=?").get(id) as Row;
  await markNewerEngine(s.db, funnel.id);
  const theme = readFileSync(new URL("./fixtures/prod-config-fixture/kv/lg-funnel-themes.json", import.meta.url), "utf8");
  await s.bindings.CACHE.put("lg-funnel-themes", theme);
  // Isolate the picture from checkout, experiments and outbound connections.
  s.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=?").run(id);
  s.db.prepare("DELETE FROM leadgen_site_quotes WHERE quote_id=?").run(id);
  const walk = s.db.prepare("SELECT * FROM leadgen_sections WHERE id=109").get() as Row;
  const dateFile = new URL("./fixtures/t75/walkfit/date.json", import.meta.url);
  // The committed Walk-fit ends before the date screen. Exercise the same two-button
  // arrangement even there, but never certify the missing original from this example.
  const dateOriginal = fit && existsSync(dateFile);
  const screen = fit ? await s.api("POST", "/sections", dateOriginal ? JSON.parse(readFileSync(dateFile, "utf8")) : {
    section_name: "Date", headline_text: "Choose a date", activity: walk.activity, vertical: walk.vertical, status: "active", continue_mode: "button",
    content_json: { components: [
      { type: "DateQuestion", question_id: "question_a", question_key: "date", internal_field: "answer_a", answer_type: "string", required: true },
      { type: "ContinueButton", question_id: "next_date", props: { label: "Continue" } },
      { type: "ContinueButton", question_id: "skip_date", props: { label: "Skip this question", dyn: { button_action: { do: "skip" } } } },
    ] },
  }) : walk;
  const parts: Row[] = (typeof screen.content_json === "string" ? JSON.parse(screen.content_json) : screen.content_json).components;
  const targets = parts.filter(p => p.type === "ContinueButton" && (fit ? p.props?.label === "Skip this question" :
    ["App Store", "Google Play"].includes(p.props?.label) || p.props?.label === "Copy" && JSON.stringify(p.props).includes("account_email")));
  const start = await section(s, "Start", [], { activity: walk.activity, vertical: walk.vertical });
  for (const v of s.db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id=?").all(funnel.id) as Row[]) {
    await s.api("PUT", "/variants/" + v.public_id, { sections: [{ section_id: screen.id, position: 0 }] });
  }
  await s.api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "Picture", sections: [{ section_id: start.id, position: 0 }] });
  // Keep a local copy of the original activation. Walk 43 has only external
  // links and copy buttons, so a new publication fails the dead-end check.
  s.db.prepare("INSERT INTO leadgen_site_quotes(site_id,quote_id,enabled,slug) VALUES ('t75',?,1,'shop')").run(id);
  return { screen, targets, quoteId: q.public_id, dateOriginal };
}

type Clip = { x: number; y: number; width: number; height: number };
async function pixels(page: Page, first: Buffer, second: Buffer, clips: Clip[]) {
  // Compare decoded RGBA, at the original device coordinates. Never crop the
  // second image around the new box, which would hide a shift or smaller edge.
  return page.evaluate(async ({ images, clips }) => {
    const w = globalThis as Row;
    const pair = await Promise.all(images.map(async png => {
      const img = new w.Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = w.document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return ctx;
    }));
    return clips.map(({ x, y, width, height }) => {
      const [a,b] = pair.map(ctx => {
        if (x < 0 || y < 0 || x+width > ctx.canvas.width || y+height > ctx.canvas.height) throw Error("Button outside picture");
        return ctx.getImageData(x,y,width,height).data;
      });
      let count = 0;
      for (let i=0; i<a.length; i+=4) if (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2] || a[i+3] !== b[i+3]) count++;
      return count;
    });
  }, { images: [first.toString("base64"), second.toString("base64")], clips });
}

async function panel(page: Page, qid: string, entry: string, tab: string) {
  const layer = page.locator('[data-outline-qid="' + qid + '"] [data-outline-row]').first();
  await layer.waitFor({ state: "attached" });
  const root = page.locator('[data-insp-entry="' + entry + '"]:visible').first();
  for (let tries = 0; tries < 15; tries++) {
    if (await layer.isVisible()) await layer.click();
    else await layer.evaluate((e: Row) => e.click());
    const view = page.locator('[data-outline-view="' + entry + '"]').first();
    if (await view.count()) await view.evaluate((e: Row) => e.click());
    await page.waitForTimeout(160);
    if (await root.isVisible()) break;
  }
  await root.waitFor();
  if (entry === "part-checkout") {
    await page.waitForFunction('document.querySelector("[data-preview-in]")?.value');
    await page.waitForTimeout(1200);
    for (const name of ["Content","After","Action"]) {
      const tabButton = root.locator('[data-insp-tab-btn="' + name + '"]:visible').first();
      if (await tabButton.count()) await tabButton.click();
      const field = root.locator('[data-insp-control$="/load-the-payment-form-only-when-this-screen-opens"]').first();
      if (!await field.isVisible()) {
        const summary = field.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
        if (await summary.count()) await summary.click();
      }
      if (await field.isVisible()) return root;
    }
  }
  const tabButton = root.locator('[data-insp-tab-btn="' + tab + '"]:visible').first();
  if (await tabButton.count()) await tabButton.click();
  else await root.getByText(tab, { exact: true }).filter({ visible: true }).first().click();
  return root;
}

async function buttons(s: Store, fit: boolean) {
  const { screen, targets, quoteId } = await pictureScreen(s, fit);
  expect(targets.map(p => p.props.label)).toEqual(fit ? ["Skip this question"] : ["App Store", "Google Play", "Copy"]);
  const { page, picture } = await s.open();
  const url = editor + "/admin/leadgen/sections/" + screen.public_id + "/edit?quote_id=" + quoteId;
  const scale = s.width === 390 ? 2 : 1;
  const capture = async () => {
    const v = await s.open({ freeze: true });
    try {
      await v.page.addInitScript('window.__LG_DYN_READY__={"ready:account_email":"buyer@example.com"}');
      await v.go();
      await v.next();
      const locators = targets.map(p => v.page.locator('button[data-question-id="' + p.question_id + '"]:visible'));
      for (const target of locators) await target.waitFor();
      await v.page.evaluate("document.fonts.ready.then(()=>window.scrollTo(0,0))");
      await quiet(v, 1000);
      const clips = await Promise.all(locators.map(async el => {
        const b = (await el.boundingBox())!;
        const x = Math.floor(b.x * scale), y = Math.floor(b.y * scale);
        return { x, y, width: Math.ceil((b.x+b.width)*scale)-x, height: Math.ceil((b.y+b.height)*scale)-y };
      }));
      const snap = () => v.page.screenshot({ animations: "disabled", fullPage: true });
      const png = await snap();
      await quiet(v, 400);
      expect(await pixels(v.page, png, await snap(), clips), "settled buttons").toEqual(clips.map(() => 0));
      await v.picture(fit ? "date" : "app");
      return { png, clips };
    } finally { await v.close(); }
  };
  const before = await capture();
  for (const part of targets) {
    const read = async () => {
      await page.goto(url);
      const root = await panel(page, part.question_id, "part-button", "Style");
      const width = root.locator('[data-insp-control="part-button/style/width"]');
      await width.locator("[data-insp-option]").first().waitFor();
      // An older button has no width of its own stored: then neither choice is pressed.
      const current = await width.locator("[data-insp-option][aria-pressed=true]").evaluateAll((e: any) => e[0]?.dataset.inspOption ?? "");
      expect(["", "Fits the text", "Full width"]).toContain(current);
      return { width, current };
    };
    const { current, width } = await read();
    if (process.env.HAND_PICTURES) {
      await picture("editor-" + part.question_id);
      const preview = page.locator("#lg-studio-canvas-frame:visible");
      if (await preview.count()) await preview.first().screenshot({
        path: process.env.HAND_PICTURES + "/t75-preview-" + part.question_id + "-" + s.width + ".png",
      });
    }
    const other = current === "Full width" ? "Fits the text" : "Full width";
    await width.locator('[data-insp-option="' + other + '"]').click();
    await saveSection(page);
    const reopened = await read();
    expect(reopened.current).toBe(other);
    // Untouched, neither choice is pressed (listed for the editor): then the choice that draws the untouched button.
    const at = targets.indexOf(part), wide = before.clips[at]!.width > before.clips[at]!.height * 5;
    const back = current || (wide ? "Full width" : "Fits the text");
    if (back !== other) {
      await reopened.width.locator('[data-insp-option="' + back + '"]').click();
      await saveSection(page);
    }
    expect((await read()).current).toBe(back);
  }
  const restored = await capture();
  expect(restored.clips).toEqual(before.clips);
  const diff = await pixels(page, before.png, restored.png, before.clips);
  say(fit ? "4.1 restored" : "4.2 restored", { width: s.width, clips: before.clips, diff });
  expect(diff).toEqual(targets.map(() => 0));
}

for (const width of [390,1280]) describe("T75 " + width, () => {
  const check = (title: string, fn: (s: Store) => Promise<void>, timeout = 60000, revised = false) =>
    it(title, () => lab(width, fn, revised), timeout);
  check("1.1 cold Welcome", cold);
  for (const [i, text] of ["required Email twice", "Pay before headers", "form and card after replies"].entries())
    check("1." + (i+2) + " " + text, s => loading(s,i+2));
  check("1.5 switch off", async s => {
    const { q, pay } = await shop(s, "lazy");
    const edit = await s.open();
    const toggle = async () => {
      await edit.page.goto(editor + "/admin/leadgen/sections/" + pay.public_id + "/edit?quote_id=" + q.public_id);
      const root = await panel(edit.page, "q_checkout", "part-checkout", "Action");
      const field = root.locator('[data-insp-control$="/load-the-payment-form-only-when-this-screen-opens"]:visible').first();
      const input = field.locator('input[type="checkbox"]');
      await input.waitFor({ state: "attached" });
      return input;
    };
    const on = await toggle();
    expect(await on.isChecked()).toBe(true);
    if (await on.isVisible()) await on.uncheck();
    else await on.locator("xpath=ancestor::label[1]").click();
    await saveSection(edit.page);
    expect(await (await toggle()).isChecked()).toBe(false);
    await edit.picture("switch");
    await edit.close();
    const v = await s.open();
    await v.go();
    await v.page.getByText("Welcome screen", { exact: true }).waitFor();
    await until(() => cards(v).some(t => t.path === "stripe")).toBe(true);
    expect(await v.card.count()).toBe(0);
  });
  check("1.6 plain control", s => cold(s, true));
  for (const [i, text] of ["view_item", "shown", "dismissed", "converted", "discount"].entries())
    check("2." + (i+1) + " " + text, s => exitCase(s, i+1));
  check("2.6 failed load", s => failure(s,false));
  check("2.7 retry", s => failure(s,true));
  check("2.8 revised total", s => reprice(s,false), 60000,true);
  check("2.9 one confirmation", s => reprice(s,true), 60000,true);
  for (const [i, text] of ["zero saves", "all zero refused", "200 each way", "US exclusion", "Canada", "legacy all zero"].entries())
    check("3." + (i+1) + " " + text, s => shares(s,i+1), i === 2 ? 1200000 : 60000);
  check("3.7 only enabled lead", lead);
  // Open: an older button has no way back to its untouched width (S0:BUTTON-WIDTH-NO-BACK). T75_4=1 runs these.
  if (process.env.T75_4) {
    check("4.1 Walk-fit date", s => buttons(s,true));
    check("4.2 Walk Get the app", s => buttons(s,false), 120000);
  }
});
