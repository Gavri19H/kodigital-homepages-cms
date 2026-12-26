// T70.1. Only deliveries to the local Amplitude stand-in count, across the entire visit.
import { setTimeout as pause } from "node:timers/promises";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import worker from "../src/index";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { cardScript, memoryKv, PriceSide, READER } from "./helpers/t07-checkout";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const site = "https://spring.example";
const views = ["paywall_view", "paywall_viewed"];
const offerPath = "/lg/dyn/l8/offer";
const key = "local-amplitude-fixture";
type Delivery = { event_type: string; insert_id: string; event_properties?: { plan_type?: string } };
type Exchange = { from: "page" | "worker"; method: string; url: string; body: string; at: number; status?: number };

function bindingsFor(db: SqliteDb) {
  const bindings = Object.assign(env(db), { LEADGEN_CONFIG_SIGNING_KEY: "local-t70",
    CLOUDFLARE_CF_FETCH_ENABLED: "false", CACHE: memoryKv() });
  // As in the sales helper, batch SELECTs need their rows.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const statement = prepare(sql);
    if (/^\s*SELECT/i.test(sql)) statement.run = statement.all.bind(statement);
    return statement;
  };
  return bindings;
}

function execution() {
  const jobs: Promise<unknown>[] = [];
  const ctx = { waitUntil(task: Promise<unknown>) { jobs.push(task); }, passThroughOnException() {}, props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  return { ctx: ctx as never, async finish() { for (const job of jobs) await job; } };
}

async function publish(db: SqliteDb, bindings: ReturnType<typeof bindingsFor>, once: boolean) {
  async function api(method: string, path: string, data?: unknown) {
    const { ctx, finish } = execution();
    const res = await admin.request("/api/admin/leadgen" + path, { method,
      headers: { "content-type": "application/json" }, body: JSON.stringify(data) }, bindings, ctx);
    await finish();
    const body = await res.text();
    if (!res.ok) throw Error(method + " " + path + " " + res.status + " " + body.slice(0, 1500));
    return body ? JSON.parse(body) : {};
  }
  addSite(db, "spring", "Spring", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('spring','spring.example','active')").run();
  const q = await api("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "active" });
  const funnel = q.funnels[0];
  await markNewerEngine(db, funnel.public_id);
  const period = { unit: "week", count: 4 };
  const { id } = await api("POST", "/dyn/l8/offers", { name: "Spring", provider: "stripe", mode: "live", status: "active",
    products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: 2499,
      interval: period, period, provider_ref: "price_four", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  for (const [kind, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
    await api("PUT", "/dyn/vault/product_offer/" + id + "/live_stripe_" + kind + "_key", { value: [prefix, "live", "fixture"].join("_") });
  }

  async function screen(name: string, part?: object) {
    const slug = name.toLowerCase();
    const components = [
      { type: "TextBlock", question_id: slug + "_line", props: { role: "body", text: name + " screen" } },
      ...(part ? [part] : []),
      { type: "ContinueButton", question_id: slug + "_next", props: { label: "Continue" } },
    ];
    return (await api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life",
      headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id;
  }
  const goals = await screen("Goals", { type: "FreeTextQuestion", question_id: "q_goals", question_key: "goals",
    internal_field: "goals", answer_type: "string", required: true, props: { label: "What are your goals?" } });
  const email = await screen("Email", { type: "EmailInputQuestion", question_id: "q_email", question_key: "email",
    internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } });
  const plans = await screen("Plans", { type: "Checkout", question_id: "buy", props: {
    source: { offer: id }, mode: "buy", plans_look: "theme", price_shown: "total", plan_cards_look: { tap_action: "picks" },
    show: { plans: true, summary: false, payment: false, guarantee: false } } });
  const next = await screen("Next");
  await api("PUT", "/variants/" + funnel.variants[0].public_id, {
    pages: [email, plans, next].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
  await api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: goals, position: 0 }] });
  await api("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: { version: 1, template: "centered",
    progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });

  const path = "/dyn/l11/quotes/" + q.public_id + "/connectors";
  const connector_id = crypto.randomUUID();
  await api("PUT", path, { v: 1,
    connectors: [{ id: connector_id, kind: "web", preset: "amplitude", name: "Amplitude",
      web: { method: "POST", url: "https://amplitude.example/2/httpapi", headers: [], body: "json" } }],
    plan: [
      { moment: "paywall_seen", cells: views.map((event, i) => ({ key: "view-" + i, connector_id, event,
        rules: { how_often: once ? "session" : "always" }, fields: [] })) },
      { moment: "plan_picked", cells: [{ key: "picked", connector_id, event: "select_plan", rules: {},
        fields: [{ name: "plan_type", group: "event", source: { template: "{{v:p}}", spans: { p: { var: "ready:m_plan_type" } } } }] }] },
    ] });
  await api("PUT", "/dyn/vault/connector/" + connector_id + "/api_key", { value: key });
  await api("PUT", "/quotes/" + q.public_id + "/activation/spring", { enabled: true, slug: "plans" });
}

function traffic(bindings: ReturnType<typeof bindingsFor>, delay: boolean) {
  const log: Exchange[] = [], errors: string[] = [], deliveries: Delivery[] = [];
  const cards = new PriceSide([{ appId: "four", ref: "price_four", introRef: "unused", name: "Four", weeks: 4, price: { regular: 2499 } }]);
  let pending = 0, held: Exchange | undefined;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });

  async function partner(req: Request, x: Exchange) {
    const host = new URL(req.url).hostname;
    if (req.method === "OPTIONS") return new Response(null, { status: 204 });
    if (host.startsWith("js.stripe.")) return new Response(cardScript, { headers: { "content-type": "application/javascript" } });
    if (host === "amplitude.example") {
      const payload = JSON.parse(x.body);
      if (payload.api_key !== key) errors.push("Unexpected Amplitude key");
      deliveries.push(...payload.events);
      return Response.json({ code: 200, events_ingested: payload.events.length });
    }
    return cards.answer(req);
  }
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    pending++;
    try {
      const req = new Request(input, init);
      const x: Exchange = { from: "worker", method: req.method, url: req.url, body: await req.clone().text(), at: Date.now() };
      log.push(x);
      const res = await partner(req, x);
      x.status = res.status;
      return res;
    } catch (e) {
      errors.push(String(e));
      throw e;
    } finally { pending--; }
  });

  async function connect(context: BrowserContext) {
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url());
      const x: Exchange = { from: "page", method: r.method(), url: url.href, body: r.postData() ?? "", at: Date.now() };
      log.push(x);
      pending++;
      try {
        const headers = new Headers(await r.allHeaders());
        headers.set("CF-Connecting-IP", "192.0.2.70");
        headers.set("CF-IPCountry", "US");
        const req = new Request(url, { method: x.method, headers, body: r.postData() });
        Object.defineProperty(req, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const { ctx, finish } = execution();
        const res = url.origin === site ? await worker.fetch(req as never, bindings as never, ctx) : await partner(req, x);
        const body = Buffer.from(await res.arrayBuffer());
        await finish();
        x.status = res.status;
        const out = Object.fromEntries(res.headers);
        delete out["content-security-policy"];
        const cookies = res.headers.getSetCookie();
        if (cookies.length) out["set-cookie"] = cookies.join("\n");
        if (url.origin !== site) Object.assign(out, { "access-control-allow-origin": "*", "access-control-allow-headers": "*" });
        if (delay && url.pathname === offerPath && x.method === "POST" && res.ok) {
          // The successful response is ready. Only its delivery to Chromium is paused.
          held ??= x;
          pending--;
          try { await gate; } finally { pending++; }
        }
        await route.fulfill({ status: res.status, headers: out, body });
      } catch (e) {
        errors.push(url.pathname + " " + String(e));
        await route.abort().catch(() => {});
      } finally { pending--; }
    });
  }

  async function quiet() {
    let last = log.length, since = Date.now();
    const until = since + 8000;
    while (Date.now() < until) {
      await pause(50);
      if (errors.length) throw Error(errors.join("\n"));
      if (last !== log.length || pending) {
        last = log.length;
        since = Date.now();
      } else if (Date.now() - since >= 1250) return;
    }
    throw Error("Traffic did not settle");
  }
  function events() {
    const unique = new Map<string, Delivery>();
    for (const event of deliveries) {
      expect(event.insert_id).toBeTruthy();
      if (!unique.has(event.insert_id)) unique.set(event.insert_id, event);
    }
    return [...unique.values()];
  }
  return { connect, release, quiet, events, errors, held: () => held };
}

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 30_000);
afterAll(async () => { await browser?.close(); });

const cases = [
  [1, "one pair on entering Plans"],
  [2, "two taps on Four do not repeat either view"],
  [3, "one select_plan with the four-week type through Next"],
  [4, "a fresh pair after Back to Email and Continue"],
  [5, "a fresh pair on Back from Next"],
  [6, "a fresh pair on reloading Plans"],
  [7, "wait for the offer before sending either view"],
  [8, "Once per visit suppresses both views on return from Email"],
] as const;

for (const [row, name] of cases) it("T70.1." + row + " " + name, async () => {
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  const db = createDb();
  const bindings = bindingsFor(db);
  const network = traffic(bindings, row === 7);
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: "en-US",
    timezoneId: "America/New_York", hasTouch: true, serviceWorkers: "block", userAgent: READER });
  try {
    await publish(db, bindings, row === 8);
    await network.connect(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", e => network.errors.push(e.message));
    const screen = (s: string) => page.getByText(s + " screen", { exact: true }).waitFor();
    const go = () => page.getByRole("button", { name: "Continue", exact: true }).tap();
    const back = () => page.locator("[data-lg-back]:visible").first().tap();
    const four = page.getByText("Four", { exact: true });
    const check = async (count: number, where: string) => {
      await network.quiet();
      const seen = network.events().map(e => e.event_type).filter(e => views.includes(e)).sort();
      expect(seen, where).toEqual(Array(count).fill(views).flat().sort());
    };
    await page.goto(site + "/lg/plans", { waitUntil: "domcontentloaded" });
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await screen("Goals");
    await page.locator("input:visible, textarea:visible").first().fill("Stay active");
    await go();
    await screen("Email");
    await page.locator("input[type=email]:visible").fill("visit-" + crypto.randomUUID() + "@example.com");
    if (row === 7) await expect.poll(network.held, { timeout: 3000 }).toBeDefined();
    await check(0, "Before Plans");
    await go();
    await screen("Plans");
    if (row === 7) {
      await check(0, "Plans with the offer held");
      expect(await four.isVisible()).toBe(false);
      expect(Date.now() - network.held()!.at).toBeLessThan(10_000);
      network.release();
    }
    await four.waitFor();
    await check(1, "First appearance of Four");
    if (row === 2) {
      await four.tap();
      await four.tap();
      await screen("Plans");
      await check(1, "After both taps");
    }
    if (row === 3 || row === 5) {
      await four.tap();
      await check(1, "After picking Four");
      await go();
      await screen("Next");
      await check(1, "On Next");
      if (row === 3) {
        expect(network.events().filter(e => e.event_type === "select_plan").map(e => e.event_properties?.plan_type)).toEqual(["4_week"]);
      } else await back();
    }
    if (row === 4 || row === 8) {
      await back();
      await screen("Email");
      await check(1, "Back on Email");
      await go();
    }
    if (row === 6) await page.reload({ waitUntil: "domcontentloaded" });
    if ([4, 5, 6, 8].includes(row)) {
      await screen("Plans");
      await four.waitFor();
      await check(row === 8 ? 1 : 2, "Returning to Plans");
    }
  } finally {
    network.release();
    await context.close();
    db.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
}, 45_000);
