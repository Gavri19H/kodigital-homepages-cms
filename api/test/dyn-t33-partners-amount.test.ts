// T33. The admin API supplies the fixtures. Only Chromium submits answers or makes payments.
// Single-line mutation targets at 2f3f04d0e, relative to src/public/leadgen/dynamic.
// Rebuild the affected browser packs after changing client code.
// 1.1 l11/client/emitters.ts:163  suppress the email_given emission
// 1.2 l11/client/emitters.ts:213  omit emailGiven for pending typed answers (no change event from the link)
// 1.3 l11/client/emitters.ts:160  drop the already-sent guard
// 1.4 l11/client/emitters.ts:158  accept abc as a valid email
// 2.1 l10/client/stripe.ts:310    report amount instead of predictedValue(prepared, amount)
// 2.2 l9/client/onetap.ts:52      label the extra purchase as a plan
// 2.3 l10/client/common.ts:200    return zero for a missing forecast
// 3.1 r6-p04/client/pack.ts:35    omit the visitor's mask
// 3.2 r6-p04/appearance.ts:80     set padding-inline-start to zero
// 3.3 ../../../admin/leadgen/inspector/widgets/r6/p04.ts:170  keep initial when None is selected

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { expect, test, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/env";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { leadgenIconSvg } from "../src/public/leadgen/components/icons.generated";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { PriceSide } from "./helpers/t07-checkout";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { reads, readsFirst } from "./helpers/reads-first";
import { studioControl } from "./helpers/part-style";
import { saveSection } from "./helpers/dyn-look-section-save";
import { startBoth, WIDTHS, type Obj } from "./helpers/dyn-look-editor-page";

const host = "shop.t33.test";
const pixel = "100000000000033";
const emailBox = '[data-lg-section]:visible input[type=email]:visible';
const pay = ".lg-dyn-pay-submit:visible";
const add = "[data-l9-add]:visible";
const button = (id: string, label: string) => ({ type: "ContinueButton", question_id: id, props: { label } });
const plan = (appId: string, ref: string, name: string, regular: number) =>
  ({ appId, name, ref, introRef: ref + "intro", weeks: 4, price: { regular } });
const main = plan("100000000000000000000001", "price_four", "Four weeks", 2499);
const extra = plan("100000000000000000000002", "price_more", "Coaching", 999);

async function api(db: SqliteDb, method: string, path: string, body?: unknown): Promise<Obj> {
  const out = await call(db, method, "/api/admin/leadgen" + path, body);
  if (out.status >= 300) throw Error(method + " " + path + " " + out.status + " " + JSON.stringify(out.json).slice(0, 500));
  return out.json;
}

async function connect(db: SqliteDb, bindings: Env, quote: string) {
  const path = "/dyn/l11/quotes/" + quote + "/connectors";
  const now = await api(db, "GET", path);
  const choices = (["amplitude", "loops", "facebook_server"] as const).map(key =>
    ({ id: crypto.randomUUID(), preset: PRESETS[key] }));
  const connectors = choices.map(({ id, preset }) => ({
    id, name: preset.label, kind: preset.kind, preset: preset.key,
    ...(preset.facebook ? { facebook: { ...preset.facebook, pixel_ids: [pixel] } }
      : { web: { ...preset.defaults, url: "https://" + preset.key + ".example/events" } }),
  }));
  const plan = DYN_MOMENTS.map(moment => ({ moment, cells: choices.flatMap(({ id, preset }) =>
    (preset.defaultCells[moment] ?? []).map(cell => ({ ...cell, key: crypto.randomUUID(), connector_id: id }))) }))
    .filter(row => row.cells.length);
  for (const { id, preset } of choices) {
    for (const { name } of preset.keyFields) if (name !== "test_event_code") {
      await vaultPut(bindings.DB, bindings, { kind: "connector", id }, name, crypto.randomUUID());
    }
  }
  await api(db, "PUT", path, { v: 1, revision: now.revision, connectors, plan });
}

async function publish(db: SqliteDb, bindings: Env, slug: string, fromLink = false) {
  const forecast = slug === "second" ? "c2" : "c1";
  const product = (p: typeof main, key: string) => ({ key, name: p.name, kind: "subscription", addon: p === extra,
    regular_cents: p.price.regular, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 },
    provider_ref: p.ref, app_plan_id: p.appId, labels: [], ...(p === main && { plan_type_label: "4_week" }) });
  const offers = "/dyn/l8/offers";
  const offer = await api(db, "POST", offers, {
    name: "Offer " + slug, provider: "stripe", mode: "live", status: "active", products: [product(main, "new_1"), product(extra, "new_2")],
    price_lists: [], codes: { from_link: false, items: [] }, label_settings: { static: {} },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false }, predicted_value_var: "calc:" + forecast },
  });
  for (const prefix of ["sk", "pk"]) await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id },
    prefix === "sk" ? "stripe_secret_key" : "stripe_publishable_key", [prefix, "live", "fixture"].join("_"));
  const at = offers + "/" + offer.id;
  const saved = await api(db, "GET", at);
  expect(saved.payment_settings.predicted_value_var).toBe("calc:" + forecast);
  const screen = async (name: string, components: Obj[]) => (await api(db, "POST", "/sections", { section_name: slug + " " + name,
    activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id;
  const question = await screen("Goal", [{ type: "FreeTextQuestion", question_id: "q_goal", internal_field: "goal",
    question_key: "goal", answer_type: "string", required: true, props: { label: "Your goal" } }, button("go", "Next")]);
  const email = await screen("Email", [{ type: "EmailInputQuestion", question_id: "q_email", internal_field: "email",
    question_key: "email", answer_type: "string", required: true, props: { label: "Your email" } }, button("go_email", "Continue")]);
  const checkout = (part: typeof main, buy: boolean) => screen(part.name, [{ type: "Checkout", question_id: buy ? "buy" : "more",
    props: { source: { offer: offer.id }, mode: buy ? "buy" : "one_tap", show: { plans: true, summary: buy, payment: buy, guarantee: false },
      plans_look: "theme", price_shown: "total", products: [saved.products.find((p: Obj) => p.name === part.name).key] } }]);
  const sections = [email, await checkout(main, true), await checkout(extra, false),
    await screen("Thanks", [{ type: "TextBlock", question_id: "done", props: { role: "body", text: "All done" } }])];
  const q = await api(db, "POST", "/quotes", { quote_name: "Shop " + slug, activity: "quote_funnel", verticals: ["life"] });
  await markNewerEngine(db, q.funnels[0].public_id);
  await api(db, "PUT", `/funnels/${q.funnels[0].public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" },
    section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  await api(db, "PUT", "/variants/" + q.funnels[0].variants[0].public_id, { sections: sections.map((section_id, position) => ({ section_id, position })) });
  await api(db, "PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: question, position: 0 }] });
  await api(db, "PUT", "/dyn/l1/variables?quote_id=" + q.public_id, { v: 1, calcs: [{ id: forecast, label: "Forecast", tree: { num: 93 } }], timers: [], samples: {} });
  await api(db, "PUT", "/dyn/l12/flow?quote_id=" + q.public_id, { v: 1,
    ...(fromLink && { prefill: [{ param: "mail", question: "answer:email" }] }) });
  await connect(db, bindings, q.public_id);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT 't33', id, 1, ? FROM leadgen_quotes WHERE public_id=?").run(slug, q.public_id);
  return async () => {
    delete saved.payment_settings.predicted_value_var;
    await api(db, "PUT", at, saved);
    expect((await api(db, "GET", at)).payment_settings.predicted_value_var).toBeFalsy();
  };
}

// A complete card field. Confirmation goes to the very same card company the worker used.
const card = `
window.Stripe = () => {
  const confirm = o => window.fixturePay(o.clientSecret || o.elements.secret);
  return {
    elements: options => {
      const fields = {};
      return { secret: options?.clientSecret, getElement: name => fields[name], submit: async () => ({}), update() {},
        create(name) {
          const listeners = {};
          return fields[name] = {
            on(k, fn) { (listeners[k] ??= []).push(fn); return this; }, off() {}, destroy() {}, unmount() {}, update() {}, focus() {},
            mount(el) {
              if (name === 'payment') (typeof el === 'string' ? document.querySelector(el) : el).textContent = 'Fixture card';
              setTimeout(() => {
                listeners.ready?.forEach(fn => fn({}));
                if (name === 'payment') listeners.change?.forEach(fn => fn({complete:true, empty:false, value:{type:'card'}}));
              }, 0);
            }
          };
        }
      };
    },
    createPaymentMethod: async () => ({paymentMethod:{id:'pm_fixture',type:'card',card:{funding:'credit'}}}),
    confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: secret => window.fixturePay(secret),
    retrievePaymentIntent: secret => window.fixtureRead(secret), retrieveSetupIntent: secret => window.fixtureRead(secret)
  };
};`;

const observe = `
window.calls = [];
window.openPosts = 0;
window.documentId = Math.random();
window.wallSeen = false;
window.addEventListener("paywall_seen", () => window.wallSeen = true);
window.sent = [];
function note(url, body) {
  if (new URL(url, location.href).pathname !== '/lg/dyn/events') return;
  const wall = window.wallSeen || [...document.querySelectorAll('[data-l9-plan],.lg-dyn-pay-submit')].some(el => el.getClientRects().length);
  const entry = {wall, at: performance.now()};
  window.sent.push(entry);
  if (body instanceof Blob) body.text().then(s => entry.data = JSON.parse(s));
  else if (typeof body === "string") entry.data = JSON.parse(body);
  return true;
}
const send = window.fetch;
window.fetch = function(url, init) {
  if (!note(url.url || url, init?.body)) return send.apply(this, arguments);
  window.openPosts++;
  return send.apply(this, arguments).finally(() => window.openPosts--);
};
const beacon = navigator.sendBeacon.bind(navigator);
navigator.sendBeacon = function(url, body) { note(url, body); return beacon(url, body); };
`;
const fb = `
(() => {
const queued = window.fbq?.queue || [];
window.fbq = (...args) => window.calls.push({at:performance.now(), args});
window.fbq.callMethod = window.fbq;
for (const args of queued) window.fbq(...args);
})();
`;

function cache() {
  const store = new Map<string, string>();
  async function get(key: string, how?: string | Obj) {
    const value = store.get(key) ?? null;
    return value && (how === "json" || typeof how === "object" && how.type === "json") ? JSON.parse(value) : value;
  }
  return { get, getWithMetadata: async (k: string, o?: Obj) => ({ value: await get(k, o), metadata: null }),
    put: async (k: string, v: string) => { store.set(k, String(v)); }, delete: async (k: string) => { store.delete(k); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}

async function visit(slug: string, work: (page: Page, side: PriceSide, read: () => Promise<ReturnType<typeof events>>, mail: string) => Promise<void>) {
  const db = createDb();
  let browser: Browser | undefined;
  const side = new PriceSide([main, extra]);
  const outbound: Obj[] = [], inbound: Obj[] = [], errors: string[] = [];
  const pending = new Set<Promise<unknown>>();
  const bindings = { ...env(db), CACHE: cache(), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() } as unknown as Env;
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const row: Obj = { at: Date.now(), path: url.pathname, receiver: url.hostname, method: req.method };
    outbound.push(row);
    row.body = await req.clone().text();
    if (row.path.startsWith("/v1/") && !row.body.startsWith("{")) return side.answer(req);
    if (row.body.startsWith("{")) row.data = JSON.parse(row.body);
    return Response.json({ success: true, code: 200, events_received: 1 });
  });
  const server = createServer(async (req, res) => {
    try {
      const parts: Buffer[] = [];
      for await (const chunk of req) parts.push(chunk);
      const body = Buffer.concat(parts);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, String(v));
      headers.set("CF-Connecting-IP", "192.0.2.33");
      const request = new Request("http://" + req.headers.host + req.url, { method: req.method, headers, ...(body.length && { body }) });
      Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const entry: Obj = { at: Date.now(), path: new URL(request.url).pathname, body: body.toString() };
      inbound.push(entry);
      const reply = await worker.fetch(request as never, bindings as never, { passThroughOnException() {}, props: {},
        waitUntil(p: Promise<unknown>) {
          pending.add(p);
          void p.catch(e => errors.push(String(e))).finally(() => pending.delete(p));
        } } as never);
      entry.status = reply.status;
      res.writeHead(reply.status, [...reply.headers].filter(([k]) => !["strict-transport-security", "content-security-policy"].includes(k)));
      res.end(Buffer.from(await reply.arrayBuffer()));
    } catch (e) { errors.push(String(e)); res.writeHead(500).end(); }
  });
  try {
    addSite(db, "t33", "Shop", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('t33', ?, 'active')").run(host);
    const clear = await publish(db, bindings, "first", slug === "link");
    if (["first", "second", "cleared"].includes(slug)) await publish(db, bindings, "second");
    if (slug === "cleared") await clear();
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    const origin = "http://" + host + ":" + (server.address() as AddressInfo).port;
    browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.t33.test 127.0.0.1",
      "--unsafely-treat-insecure-origin-as-secure=" + origin, "--no-proxy-server"] });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" });
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => errors.push(e.message));
    await page.exposeFunction("fixturePay", (secret: string) => side.browser("pay", secret, false));
    await page.exposeFunction("fixtureRead", (secret: string) => side.browser("read", secret, false));
    await page.addInitScript(observe);
    await readsFirst(page);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.pathname.endsWith("fbevents.js")) return route.fulfill({ contentType: "application/javascript", body: fb });
      if (url.hostname.startsWith("js.") && route.request().resourceType() === "script") return route.fulfill({ contentType: "application/javascript", body: card });
      return route.abort();
    });
    const mail = "buyer-" + crypto.randomUUID().slice(0, 8) + "@example.com";
    const read = async () => {
      // Drain even after the first navigation, when networkidle may already be set.
      await page.waitForFunction("window.openPosts === 0 && window.calls.some(c => c.args.includes('PageView'))");
      while (pending.size) await Promise.allSettled([...pending]);
      const { calls, sent } = await page.evaluate<{ calls: Obj[]; sent: Obj[] }>("({calls:window.calls, sent:window.sent})");
      return events(outbound, inbound, calls, sent);
    };
    await page.goto(origin + "/lg/" + (slug === "second" ? slug : "first") + (slug === "link" ? "?mail=" + encodeURIComponent(mail) : ""));
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await page.locator("input:visible, textarea:visible").first().fill("Learning");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.locator(emailBox).waitFor();
    await work(page, side, read, mail);
    expect(errors).toEqual([]);
  } catch (e) {
    throw Error(String(e) + "\n" + JSON.stringify({ errors, requests: inbound.map(r => [r.path, r.status]), partnerPaths: outbound.map(r => r.path), charges: side.charges }), { cause: e });
  } finally {
    await browser?.close();
    server.closeAllConnections();
    if (server.listening) await new Promise(done => server.close(done));
    await Promise.allSettled([...pending]);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    db.close();
  }
}

function events(out: Obj[], incoming: Obj[], calls: Obj[], sent: Obj[]) {
  const amp: Obj[] = out.filter(r => r.receiver === "amplitude.example").flatMap(r => r.data?.events ?? []);
  const graph: Obj[] = out.flatMap(r => r.data?.data ?? []);
  const pixelCalls = (event: string) => calls.filter(c => c.args[0] === "trackSingle" && c.args[1] === pixel && c.args[2] === event
    || c.args[0] === "track" && c.args[1] === event).map(c => c.args.slice(-2));
  return {
    loops: out.filter(r => r.receiver === "loops.example" && r.data?.eventName === "lead_captured").map(r => r.data),
    // The preset also identifies anonymous page views and quiz completion.
    started: amp.some(e => e.event_type === "page_view"),
    identifies: amp.filter(e => e.event_type === "$identify" && (e.user_properties?.$set?.email !== undefined || e.user_id?.includes("@"))),
    leads: amp.filter(e => e.event_type === "lead"),
    walls: amp.filter(e => e.event_type === "paywall_view"),
    browserLeads: pixelCalls("Lead"), serverLeads: graph.filter(e => e.event_name === "Lead"),
    browserSales: pixelCalls("Purchase"), sales: graph.filter(e => e.event_name === "Purchase"),
    sent, delivered: incoming.filter(r => r.path === "/lg/dyn/events" && r.status >= 200 && r.status < 300),
  };
}
type Trace = ReturnType<typeof events>;
function counts(t: Trace) {
  return [t.loops.length, t.identifies.length, t.leads.length, t.browserLeads.length, t.serverLeads.length];
}
function firstLead(t: Trace, mail: string) {
  expect(counts(t)).toEqual([1, 2, 1, 1, 0]);
  expect(t.loops[0].email).toBe(mail);
  const set = t.identifies.filter(e => e.user_properties?.$set?.email === mail);
  expect(set).toHaveLength(1);
  expect(t.walls.length).toBeGreaterThan(0);
  const view = Math.min(...t.walls.map(e => e.time));
  expect(Number.isFinite(view)).toBe(true);
  for (const e of [...t.identifies, ...t.leads]) {
    expect(e.time).toBeTypeOf("number");
    expect(e.time).toBeLessThanOrEqual(view);
  }
  const lead = t.sent.find(r => r.data?.envelope?.moment === "email_given");
  expect(lead?.wall).toBe(false);
  expect(lead?.data.envelope.props.email).toBe(mail);
  expect(lead?.data.envelope.test).not.toBe(true);
  expect(t.sent.indexOf(lead!)).toBeLessThan(t.sent.findIndex(r => r.data?.envelope?.moment === "paywall_seen"));
  expect(t.delivered.some(r => {
    const e = JSON.parse(r.body).envelope;
    return e.moment === "email_given" && e.props.email === mail && e.event_id === lead!.data.envelope.event_id;
  })).toBe(true);
}

async function proceed(page: Page, email?: string) {
  if (email) await page.locator(emailBox).pressSequentially(email);
  await reads(page);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator(pay).waitFor();
}

for (const [n, how] of ["typed", "link", "back", "invalid"].entries()) {
  test("T33.1." + (n + 1) + " " + how, async () => visit(how, async (page, _, read, mail) => {
    if (how === "invalid") {
      await page.locator(emailBox).pressSequentially("abc");
      const go = page.getByRole("button", { name: "Continue", exact: true });
      // Press even if validation has disabled the button. Commit the field on blur, too.
      await go.click({ force: true });
      await page.locator(emailBox).blur();
      await page.locator(emailBox).waitFor();
      const invalid = await read();
      expect(invalid.started).toBe(true);
      expect(invalid.sent.some(r => r.data?.envelope?.moment === "email_given")).toBe(false);
      expect(counts(invalid)).toEqual([0, 0, 0, 0, 0]);
      return;
    }
    if (how === "link") {
      expect(await page.locator(emailBox).inputValue()).toBe(mail);
      expect(counts(await read())).toEqual([0, 0, 0, 0, 0]);
    }
    await proceed(page, how === "link" ? undefined : mail);
    firstLead(await read(), mail);
    if (how === "back") {
      const documentId = await page.evaluate("window.documentId");
      await page.locator("[data-lg-back]:visible").first().click();
      expect(await page.locator(emailBox).inputValue()).toBe(mail);
      await proceed(page);
      firstLead(await read(), mail);
      expect(await page.evaluate("window.documentId")).toBe(documentId);
    }
  }), 25000);
}

function purchase(t: Trace, value: number) {
  expect(t.browserSales).toHaveLength(1);
  expect(t.sales).toHaveLength(1);
  const [params, options] = t.browserSales[0];
  expect(options.eventID).toEqual(expect.any(String));
  expect(options.eventID.trim()).not.toBe("");
  expect(t.sales[0]!.event_id).toBe(options.eventID);
  for (const data of [params, t.sales[0]!.custom_data]) expect(data).toMatchObject({ value, actual_amount: 24.99, currency: "USD" });
  return options.eventID;
}
for (const slug of ["first", "second", "cleared"]) {
  const rows = slug === "cleared" ? "T33.2.3" : "T33.2.1 and T33.2.2";
  test(rows + " " + slug, async () => visit(slug, async (page, side, read, mail) => {
    await proceed(page, mail);
    await page.getByText("Fixture card", { exact: true }).first().waitFor();
    await page.locator(pay).click();
    await page.locator(add).waitFor();
    expect(side.charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
    const id = purchase(await read(), slug === "cleared" ? 24.99 : 93);
    if (slug !== "cleared") {
      await page.locator(add).click();
      await page.getByText("All done", { exact: true }).waitFor();
      expect(side.charges.map(c => c.cents)).toEqual([2499, 999]);
      expect(side.charges[1]!.way).toBe("saved card");
      expect(purchase(await read(), 93)).toBe(id);
    }
  }), 30000);
}

// Compare glyphs in the coordinate system of the input, including actual text and available width.
function inspectAmount(_: null) {
  const w = globalThis as Obj, doc = w.document;
  const box = doc.querySelector('input[placeholder="Your amount"]');
  if (!box) return null;
  const b = box.getBoundingClientRect(), style = w.getComputedStyle(box);
  const root = box.closest(".lg-currency");
  if (!root || !b.width || !b.height || doc.fonts.status !== "loaded") return null;
  const visible = (e: Obj) => e.getClientRects().length && w.getComputedStyle(e).visibility === "visible" && +w.getComputedStyle(e).opacity > 0;
  const rect = (r: Obj) => ({
    x: Math.round(r.left - b.left), y: Math.round(r.top - b.top),
    width: Math.round(r.width), height: Math.round(r.height),
  });
  const signs = [...root.querySelectorAll(".lg-currency-prefix")].filter(visible).flatMap(el =>
    [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim() === "$").map(n => {
      const range = doc.createRange();
      range.selectNodeContents(n);
      return { ...rect(range.getBoundingClientRect()), color: w.getComputedStyle(el).color };
    }));
  const icons = [...root.querySelectorAll(".lg-amount-icon")].filter(visible).map(el => {
    const svg = el.querySelector("svg"), css = w.getComputedStyle(svg ?? el);
    const source = svg ?? new w.DOMParser().parseFromString(decodeURIComponent(css.maskImage.split(",").slice(1).join(",")
      .replace(/"\)$/, "")), "image/svg+xml").documentElement;
    return { ...rect((svg ?? el).getBoundingClientRect()), color: svg ? css.stroke : css.backgroundColor,
      namespace: source.namespaceURI, paths: [...source.querySelectorAll("path")].map(p => p.getAttribute("d")) };
  });
  const pen = doc.createElement("canvas").getContext("2d");
  const css = box.value ? style : w.getComputedStyle(box, "::placeholder");
  pen.font = css.fontWeight + " " + css.fontSize + " " + css.fontFamily;
  return { icons, signs, width: b.width, height: b.height, value: String(box.value),
    readableText: !!visible(box) && +css.opacity > 0 && !/transparent|, 0\)$/.test(css.color) && parseFloat(css.fontSize) > 0,
    left: parseFloat(style.paddingLeft) + box.clientLeft, right: parseFloat(style.paddingRight),
    text: pen.measureText(box.value || box.placeholder).width, scroll: box.scrollLeft };
}
type Drawing = NonNullable<ReturnType<typeof inspectAmount>>;
function readable(d: Drawing, home: boolean) {
  expect(d.readableText).toBe(true);
  expect(d.signs).toHaveLength(1);
  expect(d.icons).toHaveLength(home ? 1 : 0);
  const parts = [...d.icons, ...d.signs].sort((a, b) => a.x - b.x);
  let end = 0;
  for (const part of parts) {
    expect(part.color).not.toMatch(/transparent|, 0\)$/);
    expect(part.width).toBeGreaterThan(0);
    expect(part.height).toBeGreaterThan(0);
    expect(part.x).toBeGreaterThanOrEqual(end - 1);
    expect(part.y).toBeGreaterThanOrEqual(0);
    expect(part.y + part.height).toBeLessThanOrEqual(d.height + 1);
    end = part.x + part.width;
  }
  if (home) {
    const [a, b] = parts;
    expect(b!.x - a!.x - a!.width).toBeLessThanOrEqual(a!.width);
    expect(Math.abs(a!.y + a!.height / 2 - b!.y - b!.height / 2)).toBeLessThan(4);
  }
  expect(end).toBeLessThanOrEqual(d.left + 1);
  expect(d.scroll).toBe(0);
  expect(d.text).toBeLessThanOrEqual(d.width - d.left - d.right);
}
const amount = (home: boolean) => [{ type: "CurrencyInputQuestion", answer_type: "currency", question_id: "cash", question_key: "cash", internal_field: "cash",
  required: true, props: { currency: "$", placeholder: "Your amount", label: "Amount", ...(home && { dyn: { field_appearance: { icon: "home" } } }) } }, button("next", "Continue")];

// Computed geometry alone cannot distinguish an empty mask from a painted house.
async function painted(icon: Locator) {
  const png = await icon.screenshot({ animations: "disabled" });
  const contrast = await icon.page().evaluate(async encoded => {
    const w = globalThis as Obj;
    const bytes = Uint8Array.from(w.atob(encoded) as string, c => c.charCodeAt(0));
    const bitmap = await w.createImageBitmap(new w.Blob([bytes], { type: "image/png" }));
    const canvas = w.document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const pen = canvas.getContext("2d");
    pen.drawImage(bitmap, 0, 0);
    const samples = pen.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let min = 255, max = 0;
    for (let i = 0; i < samples.length; i += 4) {
      const light = (samples[i] + samples[i + 1] + samples[i + 2]) / 3;
      min = Math.min(min, light);
      max = Math.max(max, light);
    }
    return max - min;
  }, png.toString("base64"));
  expect(contrast).toBeGreaterThan(20);
}

async function chooseNone(editor: Page) {
  await editor.locator('[data-outline-qid="cash"]:visible [data-outline-row="part"]').first().click();
  const panel = editor.locator('[data-insp-entry="part-amount"]');
  await panel.locator('[data-insp-tab-btn="Content"]').click();
  const row = panel.locator('[data-insp-control="part-amount/content/icon-in-the-box"]');
  const icon = studioControl(row);
  await icon.reveal();
  expect(await row.locator("select").inputValue()).toBe("home");
  await icon.pick("None");
  expect(await row.locator("select").inputValue()).toBe("");
  await saveSection(editor); // in a live funnel Save asks first for whom the change is
}

for (const width of WIDTHS) {
  for (const row of [1, 2, 3]) test("T33.3." + row + " at " + width, async () => {
    const both = await startBoth();
    const draw = (place: "page" | "canvas") => both.measure(place, width, inspectAmount, null);
    try {
      if (row === 3) await both.show(amount(false));
      const before = row === 3 ? await draw("page") : null;
      await both.show(amount(true));
      const canvas = await draw("canvas");
      const page = await draw("page");
      if (row === 1) {
        readable(canvas, true);
        readable(page, true);
        expect(page.icons[0]!.namespace).toBe("http://www.w3.org/2000/svg");
        expect(page.icons[0]!.paths).toEqual([...leadgenIconSvg("home", 20).matchAll(/<path d="([^"]+)"/g)].map(m => m[1]));
        expect(page.icons).toEqual(canvas.icons);
        expect(page.signs).toEqual(canvas.signs);
        await painted(both.page.locator(".lg-amount-icon"));
        await painted(both.editor.frameLocator("#lg-studio-canvas-frame").locator(".lg-amount-icon"));
      } else if (row === 2) {
        const field = both.page.getByPlaceholder("Your amount");
        await field.pressSequentially("1234567");
        const typed = await both.page.evaluate(inspectAmount, null);
        expect(typed!.value.replace(/,/g, "")).toBe("1234567");
        readable(typed!, true);
        await both.page.getByRole("button", { name: "Continue", exact: true }).click();
        await field.waitFor({ state: "hidden" });
        expect(String(await both.page.evaluate("window.__LG_DYN__.vars('answer:cash')"))).toBe("1234567");
      } else {
        readable(page, true);
        await chooseNone(both.editor);
        const after = await draw("page");
        readable(after, false);
        expect(after).toEqual(before);
        readable(await draw("canvas"), false);
      }
    } finally { await both.stop(); }
  }, 40000);
}
