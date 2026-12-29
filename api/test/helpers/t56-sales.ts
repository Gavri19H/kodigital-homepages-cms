import { fixtureRevision } from "./variables-fixture";
import { planChoice } from "./event-plan-choice";
// All traffic ends in process. Chromium uses the admin and public routers over
// the same migrated database. Only the payment and ad platforms are stand-ins.
import { chromium, type Browser, type Page, type Locator } from "playwright";
import { vi } from "vitest";
import worker from "../../src/index";
import admin from "../../src/admin/router";
import { findDoubleCountWarnings, parseDoubleCountRequest } from "../../src/admin/conversions/native-routes";
import { vaultPut } from "../../src/leadgen/dyn-vault";
import { addSite, createDb, env } from "./x06-a2-sqlite";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { cardScript, memoryKv, PriceSide, READER } from "./t07-checkout";
import { openPlace } from "./quote-tabs";

type Row = Record<string, any>;
const site = "https://club.example", editor = "https://editor.invalid";
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const facebookScript = `(() => {
  const f = window.fbq;
  const take = args => window.recordFacebook(Array.from(args));
  f.callMethod = function () { take(arguments); };
  for (const args of (f.queue || []).splice(0)) take(args);
})();`;

class Cards extends PriceSide {
  requests: { method: string; path: string; form: URLSearchParams }[] = [];
  paid?: string;
  constructor() {
    super([{ appId: "100000000000000000000001", ref: "price_fixture4", introRef: "unused",
      name: "Four", weeks: 4, price: { regular: 2499 } }]);
  }

  override async answer(request: Request) {
    const url = new URL(request.url);
    const form = new URLSearchParams(await request.clone().text());
    this.requests.push({ method: request.method, path: url.pathname + url.search, form });
    const reply = await super.answer(request);
    if (!reply.ok) return reply;
    const result: Row = await reply.json();
    // As in T38, separate the payment's metadata from the subscription's
    // and expose the Clover invoice payments list without the legacy field.
    for (const obj of result.object === "list" ? result.data : [result]) {
      const invoice = obj.object === "invoice" ? obj : obj.latest_invoice;
      if (!invoice) continue;
      if (url.pathname === "/v1/subscriptions" && request.method === "POST") {
        this.browser("read", invoice.payment_intent.client_secret, false).paymentIntent!.metadata = {};
      }
      delete invoice.payment_intent;
    }
    return Response.json(result);
  }

  paymentUpdates() {
    return this.requests.filter(r => this.paid && r.method === "POST" && r.path === "/v1/payment_intents/" + this.paid)
      .map(({ form }) => Object.fromEntries([...form].flatMap(([key, value]) => {
        const match = /^metadata\[([^\]]+)\]$/.exec(key);
        return match ? [[match[1]!, value]] : [];
      })));
  }
}

function execution() {
  const jobs: Promise<unknown>[] = [];
  const ctx = { waitUntil(task: Promise<unknown>) { jobs.push(task); }, passThroughOnException() {}, props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  return { ctx: ctx as never, jobs };
}

type Event = { from: "browser" | "server"; name: string; pixel: string; id?: string };
type Exchange = { method: string; path: string; body: string; status?: number };
const connection = (x: Exchange) => x.method === "PUT" && /\/quotes\/[^/]+\/connectors$/.test(x.path);

export async function startSales() {
  const browser = await chromium.launch();
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  let shop: ReturnType<typeof store> | undefined;
  async function empty() {
    await shop?.close();
    shop = store(browser);
    return shop;
  }
  async function fresh(checkoutName = "Checkout") {
    const shop = await empty();
    await shop.setup(checkoutName);
    return shop;
  }
  return {
    empty, fresh,
    async close() {
      try { await shop?.close(); } finally {
        vi.unstubAllEnvs();
        await browser.close();
      }
    },
  };
}
export type Store = ReturnType<typeof store>;

function store(browser: Browser) {
  const db = createDb();
  const bindings = Object.assign(env(db), { LEADGEN_CONFIG_SIGNING_KEY: "local-fixture",
    CLOUDFLARE_CF_FETCH_ENABLED: "false", CACHE: memoryKv() });
  // D1 batch SELECTs return their rows.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const s = prepare(sql);
    if (/^\s*SELECT/i.test(sql)) s.run = s.all.bind(s);
    return s;
  };
  const cards = new Cards();
  const log: Exchange[] = [], errors: string[] = [];
  const calls: unknown[][] = [], server: Exchange[] = [], events: Event[] = [];
  let editUrl: string, boardUrl: string, area: string;
  let delayPayment = false, delaySave = false, pending = 0, saveWaiting = false;
  const saves = () => log.filter(connection);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname.startsWith("graph.")) {
      const body = await req.text();
      server.push({ path: url.pathname, method: req.method, body });
      const data = JSON.parse(body).data as Row[];
      for (const e of data) events.push({ from: "server", name: e.event_name,
        pixel: url.pathname.split("/").at(-2)!, id: e.event_id });
      return Response.json({ events_received: data.length });
    }
    return cards.answer(req);
  });

  async function api(method: string, path: string, data?: Row): Promise<Row> {
    const { ctx, jobs } = execution();
    const res = await admin.request("/api/admin/leadgen" + path, { method,
      headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, bindings)) }, body: JSON.stringify(data) }, bindings, ctx);
    await Promise.all(jobs);
    const body = await res.text();
    if (!res.ok) throw Error(path + " " + res.status + " " + body.slice(0, 400));
    return body ? JSON.parse(body) : {};
  }

  async function setup(checkoutName = "Checkout") {
    addSite(db, "club", "Club", "health");
    db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('club','club.example','active')").run();
    const q = await api("POST", "/quotes", { quote_name: "Club", activity: "quote_funnel", verticals: ["life"], status: "active" });
    const funnel = q.funnels[0];
    await markNewerEngine(db, funnel.public_id);
    editUrl = editor + "/admin/leadgen/quotes/" + q.public_id + "/edit";
    boardUrl = editUrl + "?funnel=" + funnel.public_id;
    area = "/dyn/l11/quotes/" + q.public_id + "/connectors";
    const interval = { unit: "week", count: 4 };
    const { id } = await api("POST", "/dyn/l8/offers", { name: "Club", provider: "stripe", mode: "test", status: "active",
      products: [{ key: "new_1", name: "Four", kind: "subscription", addon: false, regular_cents: 2499,
        interval, period: interval, provider_ref: "price_fixture4", labels: [] }],
      price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
        labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: {} }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
    for (const [kind, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
      await vaultPut(bindings.DB, bindings, { kind: "product_offer", id }, "stripe_" + kind + "_key", [prefix, "test", "fixture"].join("_"));
    }
    async function screen(name: string, part?: Row) {
      const key = name.toLowerCase();
      const components = [
        { type: "TextBlock", question_id: key + "_line", props: { role: "body", text: name + " screen" } },
        ...(part ? [part] : []),
        { type: "ContinueButton", question_id: key + "_next", props: { label: "Continue" } },
      ];
      return (await api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life",
        headline_text: name, status: "active", continue_mode: "button", content_json: { components } })).id;
    }
    const first = await screen("Email", { type: "EmailInputQuestion", question_id: "q_email", question_key: "email",
      internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } });
    const buy = await screen(checkoutName, { type: "Checkout", question_id: "buy", props: {
      source: { offer: id }, mode: "buy", plans_look: "theme", price_shown: "total",
      show: { plans: true, summary: false, payment: true, guarantee: false } } });
    const thanks = await screen("Thanks");
    await api("PUT", "/variants/" + funnel.variants[0].public_id, {
      pages: [buy, thanks].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
    await api("PUT", "/quotes/" + q.public_id + "/shared-page", { name: "First", sections: [{ section_id: first, position: 0 }] });
    await api("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: { version: 1, template: "centered",
      progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    await api("PUT", "/dyn/l12/flow?quote_id=" + q.public_id, { v: 1, ads: {}, codes: true });
    db.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled,slug) VALUES ('club',?,1,'join')").run(q.id);
  }

  async function windowFor(operator = false) {
    const context = await browser.newContext({ viewport: { width: operator ? 1280 : 390, height: 900 },
      locale: "en-US", timezoneId: "America/New_York", hasTouch: true, serviceWorkers: "block", userAgent: READER });
    const p = await context.newPage();
    p.setDefaultTimeout(10_000);
    const pixels = new Set<string>();
    await p.exposeFunction("recordFacebook", (args: any[]) => {
      calls.push(args);
      const [verb, target] = args;
      if (verb === "init") pixels.add(target);
      if (!/^track/.test(verb)) return;
      const single = verb.includes("Single");
      for (const pixel of single ? [target] : pixels.size ? pixels : ["unknown"]) {
        events.push({ from: "browser", pixel, name: single ? args[2] : target, id: args[single ? 4 : 3]?.eventID });
      }
    });
    await p.exposeFunction("__standInCards", (op: "pay" | "read", secret: string, wallet: boolean) => {
      const result = cards.browser(op, secret, wallet);
      if (op === "pay" && result.paymentIntent?.status === "succeeded") cards.paid = result.paymentIntent.id;
      return result;
    });
    await context.route("**/*", async route => {
      pending++;
      const r = route.request(), url = new URL(r.url()), path = url.pathname;
      const x: Exchange = { method: r.method(), path, body: r.postData() ?? "" };
      log.push(x);
      try {
        if (url.hostname.startsWith("js.stripe.")) return await route.fulfill({ contentType: "application/javascript",
          body: "window.__standInCardInput = true;\n" + cardScript });
        if (url.hostname.startsWith("connect.facebook.")) return await route.fulfill({ contentType: "application/javascript", body: facebookScript });
        if (/(^|\.)facebook\./.test(url.hostname)) {
          const data = new URLSearchParams(url.search || x.body);
          calls.push(["image", data.toString()]);
          events.push({ from: "browser", pixel: data.get("id")!, name: data.get("ev")!, id: data.get("eid") ?? undefined });
          return await route.fulfill({ status: 204 });
        }
        if (url.origin !== (operator ? editor : site)) return await route.abort();
        const headers = new Headers(await r.allHeaders());
        headers.set("CF-Connecting-IP", "192.0.2.56");
        headers.set("CF-IPCountry", "US");
        const { ctx, jobs } = execution();
        const init = { method: x.method, headers, body: r.postData() };
        const request = new Request(url, init);
        Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        // Run the actual conversions check against Banner without an external admin identity.
        const res = path === "/api/admin/conversions/double-count-check"
          ? Response.json({ warnings: await findDoubleCountWarnings(bindings.DB, "local", parseDoubleCountRequest(JSON.parse(x.body))) })
          : operator ? await admin.request(path + url.search, init, bindings, ctx)
          : await worker.fetch(request as never, bindings as never, ctx);
        const body = Buffer.from(await res.arrayBuffer());
        await Promise.all(jobs);
        x.status = res.status;
        if (delayPayment && path.endsWith("/pay/stripe/intent")) {
          delayPayment = false;
          await wait(2000);
        }
        if (delaySave && connection(x)) {
          delaySave = false;
          saveWaiting = true;
          await wait(2000);
          saveWaiting = false;
        }
        const out = Object.fromEntries(res.headers);
        delete out["content-security-policy"];
        const cookies = res.headers.getSetCookie();
        if (cookies.length) out["set-cookie"] = cookies.join("\n");
        await route.fulfill({ status: res.status, headers: out, body }).catch(() => {});
      } catch (e) {
        errors.push(path + " " + String(e));
        await route.abort().catch(() => {});
      } finally { pending--; }
    });
    return p;
  }

  async function quiet() {
    const until = Date.now() + 10_000;
    do {
      const count = calls.length + server.length + log.length + cards.requests.length;
      await wait(1250);
      if (!pending && count === calls.length + server.length + log.length + cards.requests.length) {
        if (errors.length) throw Error(errors.join("\n"));
        return;
      }
    } while (Date.now() < until);
    throw Error("Traffic did not settle: " + pending + " in flight");
  }

  async function visit(paths: readonly string[], reload: boolean) {
    const p = await windowFor();
    const email = p.locator("input[type=email]:visible").first();
    const loaded = async () => {
      await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      await email.waitFor();
    };
    for (const path of paths) {
      await p.goto(site + "/lg/join" + path);
      await loaded();
    }
    if (reload) { await p.reload(); await loaded(); }
    return { p, email };
  }

  async function pay(paths: readonly string[], action: string, beforeCheckout?: (p: Page) => Promise<void>) {
    const start = events.length, since = log.length, before = server.length;
    const { p, email } = await visit(paths, action === "reload");
    try {
      await beforeCheckout?.(p);
      const address = "buyer-" + crypto.randomUUID().slice(0, 12) + "@example.com";
      const pay = p.locator(".lg-dyn-pay-submit:visible:enabled");
      const card = p.getByLabel("Test card", { exact: true });
      const next = async () => {
        await email.fill(address);
        await p.getByRole("button", { name: "Continue", exact: true }).first().tap();
        await card.waitFor();
        await pay.waitFor();
      };
      await next();
      if (action === "back") {
        await p.locator("[data-lg-back]:visible").first().tap();
        await email.waitFor();
        await next();
      }
      await card.fill("4242 4242 4242 4242");
      if (action === "double") {
        delayPayment = true;
        await pay.tap({ trial: true });
        const again = await center(pay);
        await p.touchscreen.tap(again.x, again.y);
        await wait(80);
        await p.touchscreen.tap(again.x, again.y);
      } else await pay.tap();
      await p.getByText("Thanks screen", { exact: true }).first().waitFor();
      await quiet();
      if (delayPayment) throw Error("The first payment reply was never held");
      const envelopes = log.slice(since).filter(x => x.path === "/lg/dyn/events" && x.method === "POST")
        .map(x => JSON.parse(x.body).envelope).filter(e => e.moment === "purchase");
      return { charges: cards.charges, updates: cards.paymentUpdates(), subscriptions: cards.paidSubscriptions,
        envelopes, events: events.slice(start), requests: server.slice(before) };
    } catch (error) {
      throw Error(String(error) + " | " + (await p.locator("body").innerText()).slice(-400)
        + " | " + cards.calls.join(", ") + " | " + errors.join(", "));
    } finally { await p.context().close(); }
  }

  async function settings(p: Page) {
    await p.goto(boardUrl);
    await p.waitForLoadState("networkidle");
    const tab = p.locator('[data-insp-tab-btn="Settings"]:visible').first();
    await tab.click();
    await p.locator("[data-fs-fold=tracking] > summary:visible").click(); // T133: rare settings stand in folds
    const box = p.locator("#lg-funnel-meta-pixel:visible");
    await box.waitFor();
    return box;
  }

  async function draft(pixel: string) {
    const p = await windowFor(true);
    const box = await settings(p);
    await box.fill(pixel);
    p.once("dialog", d => d.accept());
    const [patch] = await Promise.all([
      p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/funnels/")),
      p.locator("[data-funnel-settings-save]:visible").click(),
    ]);
    if (!patch.ok()) throw Error(await patch.text());
    await p.waitForLoadState("networkidle");
    if (await (await settings(p)).inputValue() !== pixel) throw Error("Funnel pixel did not save");
    const banner = await api("POST", "/offers", { offer_name: "Banner", provider: "Banner", activity: "quote_funnel",
      vertical: "life", conversion_tracking_method: "s2s_postback", placements: ["default"], calls_provider_api: false,
      cap_enabled: false, offer_type: "cpc", bid_source: "static", static_bid_value: 1 });
    await api("PATCH", "/offers/" + banner.id, { clickout_meta_conversion: true, clickout_meta_dataset_id: pixel,
      clickout_meta_event_name: "Purchase", clickout_meta_value_multiplier: 1, clickout_meta_value: 1 });
    await p.goto(editUrl + "#tab=dyn-connectors");
    await openPlace(p, "dyn-connectors");
    await p.locator("[data-l11-add]:visible").click();
    await p.locator('[data-l11-choice="facebook_server"]:visible').click();
    const form = p.locator("[data-l11-editor]");
    await form.locator('[name="name"]').fill("Facebook");
    await form.locator('[name="pixel_id"]').fill(pixel);
    for (const name of ["browser", "server"]) await form.locator('[name="' + name + '"]').check();
    const token = form.locator('[name="capi_token"]');
    await token.fill("local-test-token");
    const [key] = await Promise.all([
      p.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/capi_token")),
      form.getByRole("button", { name: "Save key", exact: true }).first().click(),
    ]);
    if (!key.ok()) throw Error("Access token was refused");
    await quiet();
    const warning = (await form.locator('[aria-live]:visible, [role=status]:visible').allInnerTexts()).join(" ");
    const grid = p.locator('[data-l11-moment="purchase"]');
    async function purchase() {
      await form.locator("[data-l11-done]").click();
      await form.waitFor({ state: "hidden" });
      await p.locator("[data-insp-screen=scr-event-plan]:visible").click();
      await grid.locator('[aria-label^="Add cell for Purchase and Facebook"]').click();
      const dialog = p.locator("[data-l11-cell][open]");
      await dialog.locator('[name="event"]').fill("Purchase");
      for (const [name, variable] of [["value", "amount"], ["currency", "currency"]] as const) {
        await dialog.locator("[data-l11-add-field]").click();
        const row = dialog.locator("[data-l11-cell-field]").last();
        await row.locator('[name="field_name"]').fill(name);
        await row.locator("summary").click();
        await planChoice(row, "group", "Custom data");
        await planChoice(row, "source_kind", "Variable");
        await row.locator("[data-dyn-var-target]").click();
        const picker = p.locator("#lg-dyn-var-picker");
        await picker.locator('input[type="search"]').fill(variable);
        await picker.getByRole("button", { name: new RegExp("^Event " + variable + "\\b", "i") }).first().click();
        await picker.waitFor({ state: "hidden" });
      }
      await dialog.locator("[data-l11-apply-cell]").click();
      await dialog.waitFor({ state: "hidden" });
    }
    const save = p.locator("[data-l11-save]:visible");
    const questions: { text: string; sent: number }[] = [];
    let agree = false;
    p.on("dialog", async d => {
      if (d.type() !== "confirm") return d.accept();
      questions.push({ text: d.message(), sent: saves().length });
      if (agree) await d.accept(); else await d.dismiss();
    });
    // The editor uses both native confirms and in-page studio dialogs.
    async function answerModal() {
      const modal = p.locator('dialog[open]:visible, [role=dialog]:visible').filter({
        has: p.getByRole("button", { name: "Cancel", exact: true }),
      }).last();
      if (!await modal.isVisible()) return;
      questions.push({ text: await modal.innerText(), sent: saves().length });
      const buttons = modal.getByRole("button");
      if (agree) await buttons.filter({ hasNotText: /cancel/i }).first().click();
      else await modal.getByRole("button", { name: "Cancel", exact: true }).click();
    }
    async function press(accept: boolean) {
      const start = questions.length;
      agree = accept;
      delaySave = accept;
      const point = await center(save);
      await save.tap();
      let repeated = false;
      const until = Date.now() + 6000;
      do {
        await answerModal();
        if (accept && saveWaiting && !repeated) {
          await p.touchscreen.tap(point.x, point.y);
          repeated = true;
        }
        if (!accept && (questions.length > start || saves().length)) break;
        if (repeated && !saveWaiting) break;
        await wait(50);
      } while (Date.now() < until);
      await quiet();
      return { questions: questions.slice(start), saves: saves().map(x => x.status), repeated };
    }
    async function visibleDraft() {
      // The list and the Event plan are two tabs over one draft.
      await p.locator("[data-insp-screen=scr-connections]:visible").click();
      const name = await p.locator("[data-l11-name]:visible").allInnerTexts();
      await p.locator("[data-insp-screen=scr-event-plan]:visible").click();
      const purchase = await grid.locator("[data-l11-cell-key]:visible").allInnerTexts();
      return { name, purchase, enabled: await save.isEnabled() };
    }
    return {
      warning, purchase, press, visibleDraft,
      keyWrites: log.filter(x => x.method === "PUT" && x.path.endsWith("/capi_token")).length,
      async afterCancel() {
        const start = events.length;
        const { p: visitor } = await visit([""], false);
        try {
          await quiet();
          return { events: events.slice(start), saves: saves().length };
        } finally { await visitor.context().close(); }
      },
      async reload() {
        await p.reload();
        await p.locator("[data-l11-add]:visible").waitFor();
        const visible = await visibleDraft();
        const stored = await api("GET", area);
        const funnelPixel = await (await settings(p)).inputValue();
        return { visible, stored, funnelPixel };
      },
    };
  }

  // Send a captured visitor request through the same worker and wait for nested background sends too.
  async function send(request: Request) {
    const { ctx, jobs } = execution();
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    const reply = await worker.fetch(request as never, bindings as never, ctx);
    while (jobs.length) await Promise.all(jobs.splice(0));
    return reply;
  }

  return {
    setup, pay, draft, api, db, windowFor, visit, send, cards, server, editor,
    get editUrl() { return editUrl; },
    async close() {
      for (const context of browser.contexts()) await context.close();
      vi.unstubAllGlobals();
      db.close();
    },
  };
}

async function center(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box) throw Error("Missing tap target " + control);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
