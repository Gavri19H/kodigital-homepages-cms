import { afterSave } from "./helpers/hand-save-navigation";
import { it, vi } from "vitest";
import { planChoice } from "./helpers/event-plan-choice";
import {
  EDITOR,
  SECTIONS,
  button,
  editSection,
  field as named,
  go,
  next,
  openStage,
  press,
  put,
  seen,
  unfold,
  yesNo,
  words as textPart,
  type Stage,
  type Tab,
} from "./helpers/t39-stage";
import { openPlace, activityOfMore, type QuotePlace } from "./helpers/quote-tabs";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { saveSection } from "./helpers/dyn-look-section-save";
import { chromium, type Browser, type Page, type Locator } from "playwright";
import worker from "../src/index";
import admin from "../src/admin/router";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PriceSide, PLAN, THANKS } from "./helpers/t07-checkout";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Row = Record<string, any>;
const editor = "https://editor.invalid/admin/leadgen",
  site = "https://walk.example";
const source = "funnel_source";
const note = "Set funnel_source under Static labels. A label with this name here is not used.";
const letters = "Letters, hyphens, apostrophes";
const refusal = "The order must be 1 or higher.";
const email = () => "buyer-" + crypto.randomUUID() + "@example.org";
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
const click = (p: Page, name: string) => p.getByText(name, { exact: true }).filter({ visible: true }).first().click();
const selected = (box: Locator) => box.locator("option:checked").textContent();

// The inspector moves whole forms between tabs. Open the tab and any
// collapsed groups containing the actual control, using their own buttons.
async function reveal(control: Locator) {
  await control.waitFor({ state: "attached" });
  const page = control.page();
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if (await tab.count()) {
    const label = await tab.getAttribute("data-insp-tab");
    const button = page.locator('[data-insp-tab-btn="' + label + '"]:visible');
    if ((await button.getAttribute("aria-selected")) !== "true") await button.click();
  }
  const groups = control.locator("xpath=ancestor::details");
  for (const group of await groups.all()) {
    if ((await group.getAttribute("open")) === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor({ state: "visible" });
  return control;
}
type Exchange = { method: string; path: string; body: string; status?: number };
class Cards extends PriceSide {
  sent: { path: string; form: URLSearchParams; id: string }[] = [];
  purchase?: { customers: string; subscriptions: string; payment_intents: string };
  constructor() {
    super([
      {
        appId: "100000000000000000000001",
        ref: "price_fixture4",
        introRef: "unused",
        weeks: 4,
        name: PLAN,
        price: { regular: 2499 },
      },
    ]);
  }
  override async answer(req: Request) {
    const path = new URL(req.url).pathname;
    const post = req.method === "POST";
    const form = post ? new URLSearchParams(await req.clone().text()) : undefined;
    const reply = await super.answer(req);
    if (!reply.ok) return reply;
    const result: Row = await reply.json();
    if (form) this.sent.push({ path, form, id: result.id });
    if (post && path === "/v1/subscriptions") {
      // Detach the intent from PriceSide's shared subscription metadata
      // before the very first read or browser confirmation.
      const pi = result.latest_invoice.payment_intent;
      this.browser("read", pi.client_secret, false).paymentIntent!.metadata = {};
      this.purchase = { customers: result.customer, subscriptions: result.id, payment_intents: pi.id };
    }
    // The current invoice shape exposes the intent via payments.data and
    // confirmation_secret. PriceSide also includes a legacy direct field.
    for (const row of result.object === "list" ? result.data : [result]) {
      const invoice = row.object === "invoice" ? row : row.latest_invoice;
      if (invoice) delete invoice.payment_intent;
    }
    return Response.json(result);
  }
}
const stripeScript = String.raw`
window.Stripe = () => {
  const secrets = new WeakMap();
  const confirm = o => window.cards("pay", o.clientSecret || secrets.get(o.elements));
  const read = secret => window.cards("read", secret);
  return {
    elements(options) {
      const parts = {};
      const elements = {
        submit: async () => ({}), update() {}, fetchUpdates: async () => ({}),
        getElement: type => parts[type] || null,
        create(type) {
          const events = {};
          const emit = (name, body) => (events[name] || []).forEach(fn => fn(body));
          let el;
          return parts[type] = {
            on(name, fn) { (events[name] ||= []).push(fn); return this; },
            once(name, fn) { return this.on(name, fn); }, update() {}, off() {}, focus() {},
            destroy() { el?.remove(); }, unmount() { el?.remove(); },
            mount(root) {
              el = document.createElement("div");
              if (type === "payment") el.textContent = "Test card";
              (typeof root === "string" ? document.querySelector(root) : root).append(el);
              setTimeout(() => {
                emit("ready", {});
                if (type === "payment") emit("change", { complete: true, empty: false, value: { type: "card" } });
              });
            }
          };
        }
      };
      secrets.set(elements, options?.clientSecret);
      return elements;
    },
    createPaymentMethod: async () => ({ paymentMethod: { id: "pm_fixture", type: "card", card: { funding: "credit" } } }),
    createConfirmationToken: async () => ({ confirmationToken: { id: "ctoken_fixture" } }),
    confirmPayment: confirm, confirmSetup: confirm, confirmCardPayment: secret => confirm({clientSecret:secret}),
    handleNextAction: o => read(o.clientSecret), retrievePaymentIntent: read, retrieveSetupIntent: read
  };
};`;
function execution() {
  const jobs: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(task: Promise<unknown>) {
      jobs.push(task);
    },
    passThroughOnException() {},
    props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } },
  };
  return { ctx: ctx as never, jobs };
}

type Width = 390 | 1280;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Check = (ok: unknown, why: string) => void;
type Action = (r: Reading, check: Check) => Promise<void>;
type Step = (screen: string, actions: Record<string, Action>) => Promise<void>;
const clean = (v: unknown) =>
  String(v instanceof Error ? v.message : v)
    .replaceAll("|", "/")
    .replace(/\s+/g, " ")
    .trim();
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function poll(test: () => Promise<unknown>, why: string, ms = 4000) {
  for (const end = Date.now() + ms; ;) {
    if (await test()) return;
    if (Date.now() >= end) throw Error(why);
    await pause(100);
  }
}

// A step can repeat one operation on several inputs. Keep each input's readings
// together by index, even when an earlier interaction or observation failed.
async function walk(task: string, width: Width, run: (step: Step) => Promise<void>) {
  const failures: string[] = [];
  const step: Step = async (screen, actions) => {
    const errors: string[] = [],
      rows: Reading[] = [];
    for (const [action, act] of Object.entries(actions)) {
      const r: Reading = { save: null, panel: null, store: null, canvas: null, visitor: null };
      rows.push(r);
      const check: Check = (ok, why) => {
        if (!ok) errors.push(action + " " + clean(why).slice(0, 200));
      };
      try {
        await act(r, check);
      } catch (e) {
        check(false, clean(e));
      }
    }
    const result: Row = {};
    for (const k of Object.keys(rows[0]!) as (keyof Reading)[]) {
      const values = rows.map((x) => x[k] ?? null);
      result[k] = values.length === 1 || values.every((x) => x === null) ? values[0] : values;
    }
    if (errors.length) {
      result.ERROR = errors.join(", ").slice(0, 500);
      failures.push(screen + " " + result.ERROR);
    }
    const prefix = ["HAND", task, screen, width, Object.keys(actions).join(" then ")].map(clean).join("|") + "|";
    const json = () => JSON.stringify(result).replaceAll("|", "\\u007c");
    if (prefix.length + json().length > 2890) {
      for (const key of Object.keys(result)) {
        const s = JSON.stringify(result[key]);
        if (s.length > 365) result[key] = s.slice(0, 340) + "…";
      }
    }
    if (prefix.length + json().length > 2950) {
      for (const key of Object.keys(result)) {
        if (typeof result[key] === "string") result[key] = clean(result[key]).slice(0, 175);
      }
    }
    process.stdout.write(prefix + json() + "\n");
  };
  try {
    await run(step);
  } catch (e) {
    await step("Test setup", {
      "open editor": async () => {
        throw e;
      },
    });
  }
  if (failures.length) throw Error(failures.join("\n").slice(0, 1600));
}

async function canvas(p: Page, width: Width) {
  const toggle = p.locator('[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]:visible').first();
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
  const iframe = p.locator("#lg-studio-canvas-frame");
  await iframe.waitFor({ state: "attached" });
  await pause(400);
  let last = "",
    result: Row | undefined;
  // The frame disallows scripts. Wait outside it, and don't count two empty paints.
  await poll(
    async () => {
      const f = await (await iframe.elementHandle())?.contentFrame();
      const shot = await f
        ?.evaluate(() => {
          const doc = (globalThis as any).document;
          const visible = (q: string) =>
            [...doc.querySelectorAll(q)].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width);
          return {
            text: doc.body.innerText.replace(/\s+/g, " ").trim().slice(0, 170),
            parts: visible("[data-question-id],[data-lg-dyn-id]")
              .map((e) => e.dataset.questionId || e.dataset.lgDynId)
              .slice(0, 9),
            media: visible("video,img")
              .map((e) => (e.currentSrc || e.src || "").split("/").pop().slice(-48))
              .slice(0, 3),
          };
        })
        .catch(() => null);
      if (!shot || !(shot.text || shot.parts.length || shot.media.length)) {
        last = "";
        return false;
      }
      result = shot;
      const match = last === JSON.stringify(shot);
      last = JSON.stringify(shot);
      return match;
    },
    "no stable canvas",
    5500,
  );
  return result!;
}
const heading = (p: Page) => p.locator("body").innerText().then(clean);
const hostSave = (p: Page) => p.locator("[data-insp-host-save]:visible").first();
async function submit(p: Page, target: Locator, route: RegExp) {
  const [res] = await Promise.all([
    p.waitForResponse((r) => r.request().method() !== "GET" && route.test(r.url())),
    target.click(),
  ]);
  return res.status();
}
async function shop(task: string, width: Width, step: Step, rulesOnly = false) {
  let browser: Browser, page: Page, db: SqliteDb, bindings: ReturnType<typeof env>, quote: Row;
  let country: string, side: Cards, greetings: Row[], lose: boolean, hold: Promise<void> | undefined;
  let log: Exchange[];
  const writes = (path: RegExp) => log.filter((r) => !["GET", "HEAD"].includes(r.method) && path.test(r.path));

  async function api(method: string, path: string, data?: Row): Promise<Row> {
    const { ctx, jobs } = execution();
    const r = await admin.request(
      "/api/admin/leadgen" + path,
      { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) },
      bindings,
      ctx,
    );
    await Promise.all(jobs);
    const body = await r.text();
    if (!r.ok) throw Error(path + " " + r.status + " " + body.slice(0, 500));
    return body ? JSON.parse(body) : {};
  }

  async function windowFor(adminPage: boolean) {
    const context = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      locale: "en-US",
      serviceWorkers: "block",
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + browser.version() + " Safari/537.36",
    });
    const p = await context.newPage();
    p.setDefaultTimeout(task === "T38.4" ? 15_000 : 3500);
    if (task === "T38.4") p.setDefaultNavigationTimeout(15_000);
    p.on("dialog", (d) => d.accept());
    await p.exposeFunction("cards", (op: "read" | "pay", secret: string) => side.browser(op, secret, false));
    await context.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname + url.search;
      if (!adminPage && req.resourceType() === "script" && url.hostname.startsWith("js.stripe."))
        return route.fulfill({ contentType: "application/javascript", body: stripeScript });
      if (url.origin !== (adminPage ? new URL(editor).origin : site)) return route.abort();
      const method = req.method(),
        body = req.postData();
      const record: Exchange = { path, method, body: body ?? "" };
      log.push(record);
      const headers = new Headers(await req.allHeaders());
      headers.set("CF-Connecting-IP", "192.0.2.38");
      const { ctx, jobs } = execution();
      const request = new Request(url, { method, headers, body });
      Object.defineProperty(request, "cf", {
        value: country === "US" ? { country, regionCode: "NY", region: "New York" } : { country },
      });
      const reply =
        path === "/api/admin/conversions/double-count-check"
          ? Response.json({ warnings: [] })
          : adminPage
            ? await admin.request(path, { method, headers, body }, bindings, ctx)
            : await worker.fetch(request as never, bindings as never, ctx);
      await Promise.all(jobs);
      record.status = reply.status;
      if (lose && method === "POST" && path.endsWith("/payload-schemas") && reply.ok) {
        lose = false;
        return route.abort("connectionreset");
      }
      if (hold && method === "POST" && path.endsWith("/rules")) await hold;
      const out = new Headers(reply.headers);
      if (!adminPage) out.delete("content-security-policy");
      const cookies = reply.headers.getSetCookie();
      const responseHeaders = Object.fromEntries(out);
      if (cookies.length) responseHeaders["set-cookie"] = cookies.join("\n");
      await route.fulfill({ status: reply.status, headers: responseHeaders, body: Buffer.from(await reply.arrayBuffer()) });
    });
    return p;
  }

  async function open(path: string) {
    // The same address with a # is no new page for Chromium, so it is loaded again.
    const res = (await page.goto(editor + path)) ?? (await page.reload());
    if (!res?.ok()) throw Error(path + " " + res?.status());
  }
  async function lead(dynamic: boolean, name = "Walk") {
    return api("POST", "/offers", {
      offer_name: name,
      provider: name,
      activity: "quote_funnel",
      vertical: "life",
      conversion_tracking_method: "s2s_postback",
      placements: ["default"],
      calls_provider_api: dynamic,
      cap_enabled: false,
      offer_type: "cpc",
      ...(dynamic ? { bid_source: "response" } : { bid_source: "static", static_bid_value: 5 }),
    });
  }

  const screenIds: Record<string, string> = {};
  async function screen(name: string, components: Row[]) {
    const created = await api("POST", "/sections", {
      section_name: name,
      activity: "quote_funnel",
      vertical: "life",
      headline_text: name,
      status: "active",
      continue_mode: "button",
      content_json: { components },
    });
    screenIds[name] = created.public_id;
    return created;
  }
  const words = (text: string) => ({ type: "TextBlock", question_id: "message", props: { role: "body", text } });
  async function publish(screens: Row[], names = false) {
    const first = await screen("About you", [
      ...(names ? [{ type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"] } }] : []),
      {
        type: "EmailInputQuestion",
        question_id: "q_email",
        question_key: "email",
        internal_field: "email",
        answer_type: "string",
        required: true,
        props: { label: "Email" },
      },
      { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
    ]);
    const funnel = quote.funnels[0];
    await api("PUT", "/variants/" + funnel.variants[0].public_id, {
      sections: screens.map(({ id }, position) => ({ section_id: id, position })),
    });
    await api("PUT", "/quotes/" + quote.public_id + "/shared-page", {
      name: "First",
      sections: [{ section_id: first.id, position: 0 }],
    });
    if (names)
      await api("PUT", "/funnels/" + funnel.public_id + "/frame", {
        frame_config_json: { version: 1, template: "centered", back: { position: "beside_progress" } },
      });
    db.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled,slug) VALUES ('walk',?,1,'join')").run(quote.id);
  }
  async function visitor(test: boolean) {
    const p = await windowFor(false);
    const token = test
      ? await mintTestToken((await testVisitSecret(bindings))!, quote.id, { test: true }, Math.floor(Date.now() / 1000))
      : "";
    await p.goto(site + "/lg/join" + (test ? "?lg_test=" + encodeURIComponent(token) : ""));
    await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await p.locator("input[type=email]:visible").fill(email());
    return p;
  }
  async function product() {
    const interval = { unit: "week", count: 4 };
    const { id } = await api("POST", "/dyn/l8/offers", {
      name: "Walk",
      provider: "stripe",
      mode: "test",
      status: "active",
      products: [
        {
          key: "new_1",
          name: PLAN,
          kind: "subscription",
          addon: false,
          regular_cents: 2499,
          interval,
          period: interval,
          provider_ref: "price_fixture4",
          labels: [],
        },
      ],
      price_lists: [],
      codes: { from_link: false, items: [] },
      settings: {
        wallets: { apple_pay: false, google_pay: false },
        currency: { code: "USD", show: "offer", rates: [] },
        labels: [],
        ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
      },
      label_settings: { static: {} },
      payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
    });
    for (const [kind, prefix] of [
      ["secret", "sk"],
      ["publishable", "pk"],
    ] as const) {
      await vaultPut(
        bindings.DB,
        bindings,
        { kind: "product_offer", id },
        "stripe_" + kind + "_key",
        [prefix, "test", "fixture"].join("_"),
      );
    }
    const doc = await api("GET", "/dyn/l8/offers/" + id);
    await publish([
      await screen("Checkout", [
        {
          type: "Checkout",
          question_id: "checkout",
          props: {
            source: { offer: id },
            mode: "buy",
            show: { plans: true, summary: true, payment: true, guarantee: false },
            plans_look: "theme",
            price_shown: "total",
            picked_first: doc.products[0].key,
          },
        },
      ]),
      await screen("Thank you", [words(THANKS)]),
    ]);
    return id;
  }
  const offerRoute = /\/dyn\/l8\/offers\//;

  async function surname() {
    const offer = await lead(true),
      path = "/offers/" + offer.id + "/edit";
    const preset = field(page, "Free text pattern preset");
    const active = () => {
      const row = db
        .prepare(
          "SELECT s.version, s.schema_json FROM leadgen_offers o JOIN leadgen_offer_payload_schemas s ON s.id=o.active_payload_schema_id WHERE o.id=? OR o.public_id=?",
        )
        .get(offer.id, offer.id) as Row;
      if (!row) return null;
      const n = JSON.parse(row.schema_json).root.children.find((n: Row) => n.name === "surname");
      return { version: row.version, name: n?.name, pattern: n?.free_text_pattern };
    };
    async function edit(add = false) {
      await open(path);
      await page.locator('[data-insp-tab-btn="What it sends"]:visible').first().click();
      if (add) {
        await (await reveal(page.locator("#lg-pb-add-field"))).click();
        const name = await reveal(field(page, "Field name"));
        await name.fill("surname");
        await name.press("Tab");
        await (await reveal(page.locator('[data-pb-field="required"]'))).uncheck();
        await (await reveal(page.locator('[data-pb-field="free_text"]'))).check();
      } else await (await reveal(page.locator('[data-pb-select="surname"]'))).click();
      await reveal(preset);
    }
    const version =
      (n: number, lost = false): Action =>
      async (r, check) => {
        await edit(n === 1);
        r.panel = { before: await selected(preset) };
        if (n === 1) {
          await preset.click();
          await page.keyboard.press("Escape");
          r.panel.options = await preset.locator("option").allTextContents();
          await preset.selectOption({ label: letters });
        }
        const start = log.length;
        lose = lost;
        try {
          await click(page, "Save a new version");
          await poll(
            async () => new RegExp("(Version |Active schema: v)" + n + "\\b", "i").test(await heading(page)),
            "version not acknowledged",
          ).catch((e) => check(false, e.message));
        } finally {
          lose = false;
        }
        const replies = log.slice(start);
        r.save = {
          status: replies.filter((x) => x.method === "POST" && x.path.endsWith("/payload-schemas")).map((x) => x.status),
          reread: replies
            .slice(replies.findIndex((x) => x.method === "POST" && x.path.endsWith("/payload-schemas")) + 1)
            .some((x) => x.method === "GET" && /\/offers\/[^/?]+(?:\/payload-schemas)?$/.test(x.path) && x.status === 200),
        };
        r.store = active();
        r.panel.message = (await heading(page)).match(/(?:active schema: v|version )\d+|[^.]{0,40}invalid pattern[^.]{0,40}/gi);
        check(r.save.status.length === 1 && r.save.status[0] < 300 && (!lost || r.save.reread), "version write or recovery");
        check(r.store?.version === n && r.store.pattern === "letters_hyphen_apostrophe", "active surname pattern");
        await edit();
        r.panel.reopened = await selected(preset);
        check(r.panel.reopened === letters, "reopened choice");
      };
    await step("Lead offer What it sends", {
      "Field surname, Free text, Letters hyphens apostrophes, Save a new version": version(1),
      "reopen and Save a new version unchanged": version(2),
    });
    await step("Surname output preview", {
      "Try a value for nine names": async (r, check) => {
        await edit();
        const sample = await reveal(field(page, "Sample input value")),
          before = log.length;
        r.panel = {};
        for (const [i, value] of [
          "Anne-Marie",
          "O'Neil",
          "D’Arcy",
          "Mary Ann",
          "Anne--Marie",
          "O’-Neil",
          "Ann2",
          "Ann,Lee",
          "Éva",
        ].entries()) {
          await sample.fill(value);
          const out = (r.panel[value] = await page.locator("[data-pb-outputformat-preview]").innerText());
          check(
            i < 4 ? out === value + " → " + JSON.stringify(value) : /invalid/i.test(out) && /field omitted/i.test(out),
            value,
          );
        }
        r.save = log.slice(before).filter((x) => x.method !== "GET").length;
        r.store = active();
        check(!r.save, "preview wrote");
      },
      "Save a new version and lose reply": version(3, true),
    });
  }

  async function buy(r: Reading, check: Check, price?: string, label?: string) {
    side = new Cards();
    const from = log.length,
      p = await visitor(true);
    try {
      await click(p, "Continue");
      await p.getByText("Test card").waitFor();
      const pay = p.locator(".lg-dyn-pay-submit:visible").first();
      await pay.waitFor();
      const v = (r.visitor = {
        card: clean(await p.locator("[data-l9-plan]:visible").first().innerText()),
        total: clean(await p.locator("[data-l9-total]:visible").first().innerText()),
        pay: clean(await pay.innerText()),
        beside: await p.locator(".lg-dyn-pay-charge:visible:has(+ .lg-dyn-pay-submit)").allInnerTexts(),
      });
      if (price) {
        const d = price.replace(".", "\\.");
        const amount =
          price === "USD" ? /\$24\.99(?!\d)/ : new RegExp("(KWD\\s*" + d + "(?![.\\d])|(?<![.\\d])" + d + "\\s*KWD)");
        check(
          [v.card, v.total, v.pay].every((t) => amount.test(t)),
          "converted price " + price,
        );
        check(price === "USD" || /\$24\.99\s*USD/.test(v.beside.join()), "charge beside Pay");
      }
      await pay.click();
      await p
        .getByText(THANKS)
        .first()
        .waitFor({ timeout: 6000 })
        .catch(() => check(false, "no thanks"));
      r.visitor.charges = side.charges;
      check(side.charges.length === 1 && side.charges[0]?.cents === 2499 && side.charges[0]?.currency === "usd", "charge");
      if (label) {
        const sent = log.slice(from).filter((x) => x.method === "POST");
        r.visitor.client = sent
          .filter((x) => x.path.endsWith("/pay/stripe/intent"))
          .map((x) => JSON.parse(x.body).labels?.funnel_source);
        check(
          r.visitor.client.includes("join") && !sent.some((x) => /"(north|south|joinv4|harbour)"/.test(x.body)),
          "browser labels",
        );
        check(!!side.purchase, "missing subscription");
        for (const [object, id] of Object.entries(side.purchase ?? {})) {
          const values = side.sent
            .filter((x) => x.id === id && x.path.startsWith("/v1/" + object))
            .flatMap((x) => x.form.getAll("metadata[funnel_source]"));
          r.visitor[object] = values;
          check(values.length && values.every((x) => x === label), object + " source");
        }
      }
    } finally {
      await p.context().close();
    }
  }

  async function checkoutCanvas(r: Reading, check: Check) {
    const id = screenIds.Checkout;
    await open("/sections/" + id + "/edit?quote_id=" + quote.public_id);
    r.canvas = await canvas(page, width).catch((e) => {
      check(false, clean(e));
      return null;
    });
  }

  async function decimals() {
    country = "KW";
    const path = "/dyn/l8/offers/" + (await product());
    const row = page.locator("[data-l8-rate]"),
      box = row.locator('[name="decimals"]');
    const currency = row.locator('[name="currency"]'),
      rate = row.locator('[name="rate"]');
    const change =
      (digits: string, price: string, code = "KWD"): Action =>
      async (r, check) => {
        await open(path);
        if (!(await row.count())) {
          await (await reveal(page.locator('label:has(input[name="show_prices"][value="visitor"])'))).click();
          await click(page, "Add rate");
          await field(page, "Country").fill("KW");
        }
        await reveal(currency);
        if ((await currency.inputValue()) !== code) {
          if (code === "USD") await box.fill("4");
          await currency.fill(code);
          await rate.fill(code === "USD" ? "1" : "0.31");
          await rate.press("Tab");
        }
        if (code !== "USD" && (await box.inputValue()) !== digits) await box.fill(digits);
        const count = writes(offerRoute).length;
        if (!price) {
          await hostSave(page).click();
          await pause(450);
          r.panel = {
            typed: await box.inputValue(),
            message: await page.locator("[data-insp-host-status]").first().innerText(),
            focused: await box.evaluate((e) => e === e.ownerDocument.activeElement),
          };
          r.save = { writes: writes(offerRoute).length - count };
          check(!r.save.writes && r.panel.typed === digits && /0 to 4/.test(r.panel.message), "local refusal");
        } else {
          r.save = await submit(page, hostSave(page), offerRoute);
          check(r.save < 300, "save refused");
        }
        await page.reload();
        r.store = (await api("GET", path)).settings.currency.rates[0];
        await reveal(box);
        r.panel = {
          ...r.panel,
          digits: await box.inputValue(),
          currency: await currency.inputValue(),
          disabled: await box.isDisabled(),
          why: await page.locator("[data-l8-own-currency]:visible").allInnerTexts(),
        };
        const expected = price ? digits : "4";
        check(
          r.panel.digits === expected && r.panel.disabled === (code === "USD") && (code !== "USD" || r.panel.why.length),
          "decimal box",
        );
        check(r.store?.currency === code && String(r.store?.decimals ?? "") === expected, "stored decimals");
        await checkoutCanvas(r, check);
        await buy(r, check, price || "7.7469");
      };
    await step("Visitor currency in Kuwait", {
      "Add KW KWD 0.31, Decimals 0, Save and Pay": change("0", "8"),
      "1 Save and Pay": change("1", "7.7"),
      "2 Save and Pay": change("2", "7.75"),
    });
    await step("Converted card total and Pay", {
      "3 Save and Pay": change("3", "7.747"),
      "4 Save and Pay": change("4", "7.7469"),
      "clear Save and Pay": change("", "7.747"),
    });
    await step("Currency you charge in", {
      "4 USD 1 Save and Pay": change("4", "USD", "USD"),
      "KWD 0.31 Save and Pay": change("4", "7.7469"),
    });
    await step("Invalid decimals", {
      "-1 Save": change("-1", ""),
      "5 Save": change("5", ""),
      "1.5 Save": change("1.5", ""),
    });
  }

  async function labels() {
    const path = "/dyn/l8/offers/" + (await product());
    const purchase = page.locator("[data-l8-label]"),
      plan = page.locator("[data-l8-product-label]");
    const fixed = field(page, "Static label value");
    const add = async (kind: string) => (await reveal(page.locator('[data-l8-action="add-' + kind + '"]').first())).click();
    async function north() {
      await add("label");
      await purchase.getByLabel("Value from").selectOption({ label: "Fixed text" });
      await purchase.getByLabel("Value", { exact: true }).fill("north");
      for (const target of ["Customer", "Subscription", "Payment"]) await purchase.getByLabel(target).check();
      await purchase.getByLabel("Label name").fill(source);
    }
    async function notes() {
      const out: Row = {};
      if (await fixed.count()) {
        await reveal(fixed);
        out.static = [await field(page, "Static label name").inputValue(), await fixed.inputValue()];
      }
      for (const [name, row] of [
        ["purchase", purchase],
        ["product", plan],
      ] as const) {
        if (!(await row.count())) continue;
        const box = await reveal(row.getByLabel("Label name"));
        out[name] = [
          await box.inputValue(),
          await row.getByLabel("Value", { exact: true }).inputValue(),
          (await row.locator("[data-l8-label-note]:visible").allInnerTexts()).join(),
        ];
      }
      return out;
    }
    const record =
      (which: string, want: string): Action =>
      async (r, check) => {
        await open(path);
        if (which === "all") {
          await add("static-label");
          await field(page, "Static label name").fill(source);
          await fixed.fill("joinv4");
          await north();
          await add("product-label");
          await plan.getByLabel("Value", { exact: true }).fill("south");
          await plan.getByLabel("Label name").fill(source);
        } else if (which === "remove") {
          await (await reveal(purchase.getByText("Remove label"))).click();
        } else {
          if (!(await purchase.count())) await north();
          await reveal(fixed);
          if (which === "change") await fixed.fill(want);
          else await click(page, "Remove static label");
        }
        const before = await notes();
        r.panel = { before };
        r.save = await submit(page, hostSave(page), offerRoute);
        check(r.save < 300, "offer save");
        await page.reload();
        const doc = await api("GET", path);
        r.store = { fixed: doc.label_settings.static, purchase: doc.settings.labels, product: doc.products[0].labels };
        const after = (r.panel.reopened = await notes());
        for (const values of [before, after]) {
          check(values.product?.join() === [source, "south", note].join(), "product note");
          check(
            which === "remove" ? !values.purchase : values.purchase?.join() === [source, "north", note].join(),
            "purchase note",
          );
          check(want === "join" ? !values.static : values.static?.join() === [source, want].join(), "static source");
        }
        await checkoutCanvas(r, check);
        await buy(r, check, undefined, want);
      };
    await step("Purchase and product labels", {
      "funnel_source joinv4 north south Save and Pay": record("all", "joinv4"),
      "Remove label Save and Pay": record("remove", "joinv4"),
    });
    await step("Static labels", {
      "restore north and change to harbour Save and Pay": record("change", "harbour"),
      "Remove static label Save and Pay": record("none", "join"),
    });
  }

  async function eventsAndRules() {
    const dialog = () => page.locator("[data-l11-cell][open]");
    async function edit() {
      await open("/quotes/" + quote.id + "/edit?screen=scr-event-plan#tab=dyn-connectors");
      const plan = page.locator('[data-insp-screen="scr-event-plan"]:visible');
      await plan.waitFor();
      if ((await plan.getAttribute("aria-pressed")) !== "true") await plan.click();
      const entry = page.locator('[data-insp-entry="scr-event-plan"]:visible');
      await entry.locator('[data-l11-cell-key="hello"]:visible').click();
      await dialog().waitFor();
    }
    const eventPath = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
    if (!rulesOnly) await step("Event plan on Welcome", {
      "greeting given Variable Answers About you First name Save cell and Save": async (r, check) => {
        const welcome = await screen("Welcome", [words("Welcome")]);
        await publish([welcome], true);
        const id = crypto.randomUUID(),
          path = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
        const { revision } = await api("GET", path);
        await api("PUT", path, {
          revision,
          v: 1,
          connectors: [
            {
              kind: "web",
              name: "Amplitude",
              id,
              preset: "amplitude",
              web: { url: "https://amplitude.example/events", method: "POST", headers: [], body: "json" },
            },
          ],
          plan: [
            {
              moment: "screen_seen",
              cells: [
                {
                  key: "hello",
                  connector_id: id,
                  op: "event",
                  event: "greeting",
                  fields: [],
                  rules: { screens: [welcome.public_id] },
                },
              ],
            },
          ],
        });
        await vaultPut(bindings.DB, bindings, { kind: "connector", id }, "api_key", "local-fixture");
        await edit();
        await dialog().locator("[data-l11-add-field]").click();
        await dialog().locator('[name="field_name"]').fill("given");
        await dialog().locator("[data-l11-cell-field] summary").click();
        await planChoice(dialog(), "group", "Event field");
        await planChoice(dialog(), "source_kind", "Variable");
        await dialog().locator("[data-dyn-var-target]:visible").click();
        const options = page
          .locator("#lg-dyn-var-picker [data-dyn-var-list] fieldset")
          .filter({ has: page.getByText("Answers", { exact: true }) })
          .locator("button:visible");
        await options.first().waitFor();
        const answers = await options.evaluateAll((nodes) => nodes.map((n: Row) => ({
          label: (n.querySelector(".var-name") ?? n.firstChild).textContent.split(" · ")[0].trim(),
          screen: n.querySelector(".var-screen")?.textContent.trim(),
          id: n.getAttribute("data-dyn-var-id"),
        })));
        const first = answers.findIndex(a => a.label === "First name" && (!a.screen || a.screen === "About you"));
        const byKey = answers.findIndex(a => a.id === "answer:first_name");
        // Keep the order test's fallback for observing delivery, and report the missing label.
        const index = first >= 0 ? first : byKey >= 0 ? byKey : answers.findIndex(a => a.label === "About you");
        r.panel = { answers, choice: answers[index]?.label };
        check(first >= 0, "First name absent in Answers for About you: " + answers.map(a => a.label).join(", "));
        if (index < 0) throw Error("No About you answer to select");
        await options.nth(index).click();
        const spans = () => dialog().locator('[name="variable"]').getAttribute("data-dyn-spans");
        const picked = await spans();
        r.panel.picked = picked;
        check(picked?.includes("answer:first_name"), "selected answer is not first_name");
        await dialog().locator("[data-l11-apply-cell]").click();
        r.save = await submit(page, hostSave(page), /\/connectors$/);
        await pause(500);
        r.store = (await api("GET", eventPath)).plan
          .find((m: Row) => m.moment === "screen_seen")
          ?.cells.find((c: Row) => c.key === "hello")?.fields;
        await edit();
        r.panel.field = await dialog().locator('[name="field_name"]').inputValue();
        r.panel.reopened = await spans();
        await dialog().locator('[aria-label="Inserted variables"]').getByText(r.panel.choice, { exact: true })
          .filter({ visible: true }).first().waitFor();
        check(
          r.save < 300 && r.panel.field === "given" && picked?.includes("answer:") && picked === r.panel.reopened,
          "saved answer variable",
        );
        const about = screenIds["About you"];
        await open("/sections/" + about + "/edit?quote_id=" + quote.public_id);
        r.canvas = await canvas(page, width);
      },
      "Ann Lee Continue Back May Continue": async (r, check) => {
        const p = await visitor(false);
        const boxes = p.locator("input[data-name-field]:visible");
        await boxes.nth(1).fill("Lee");
        const ids = new Set<string>();
        r.visitor = [];
        for (const name of ["Ann", "May"]) {
          if (name === "May") await p.locator("[data-lg-back]:visible").first().click();
          await boxes.first().fill(name);
          await click(p, "Continue");
          await p.getByText("Welcome", { exact: true }).first().waitFor();
          await poll(async () => greetings.some((g) => !ids.has(g.insert_id)), "no new greeting", 15_000).catch((e) =>
            check(false, e.message),
          );
          const fresh = greetings.filter((g) => !ids.has(g.insert_id));
          r.visitor.push({
            page: (await heading(p)).slice(0, 70),
            events: fresh.map((g) => [g.insert_id, g.event_properties?.given]),
          });
          check(
            new Set(fresh.map((g) => g.insert_id)).size === 1 &&
              fresh.every((g) => g.insert_id && g.event_properties?.given === name),
            "greeting for " + name,
          );
          fresh.forEach((g) => ids.add(g.insert_id));
        }
        await p.context().close();
      },
    });

    if (!rulesOnly) return;
    async function bucket(name: string, legacy = false) {
      const offer = await lead(false, name);
      const placement = (await api("GET", "/offers/" + offer.id)).placements[0].id;
      const auction = await api("POST", "/auctions", { auction_name: name, quote_id: quote.id, auction_type: "static" });
      const path = "/auctions/" + auction.public_id;
      await api("PUT", path + "/offers", { offers: [{ offer_placement_id: placement }] });
      const share = (await api("GET", path + "/buckets")).items[0].shares[0].public_id;
      if (legacy) {
        // The starting copy predates positive orders. Its own rule is never
        // used in the new-rule exercise or changed directly after opening.
        await api("POST", path + "/rules", {
          rule_level: "carrier",
          action: "exclude",
          enabled: false,
          share_id: share,
          carrier_match_json: { carrier_names: ["Acme"] },
          conditions_json: { groups: [] },
          priority: 1,
        });
        db.prepare(
          "UPDATE leadgen_auction_rules SET priority=-5 WHERE auction_id=(SELECT id FROM leadgen_auctions WHERE public_id=?)",
        ).run(auction.public_id);
      }
      return { path, share };
    }
    type Bucket = Awaited<ReturnType<typeof bucket>>;
    const current = await bucket("Walk");
    let old: Bucket | undefined;
    db.prepare("CREATE TEMP TABLE rule_writes(operation TEXT)").run();
    for (const op of ["INSERT", "UPDATE", "DELETE"])
      db.prepare(
        "CREATE TEMP TRIGGER count_rule_" +
          op +
          " AFTER " +
          op +
          " ON leadgen_auction_rules BEGIN INSERT INTO rule_writes VALUES ('" +
          op +
          "'); END",
      ).run();
    const changes = () =>
      db
        .prepare("SELECT operation FROM rule_writes ORDER BY rowid")
        .all()
        .map((x) => (x as Row).operation);
    const order = page.locator("#lg-r-priority"),
      on = page.locator("#lg-r-enabled");
    async function rule(b: Bucket, add = false) {
      await open(b.path.replace("/auctions/", "/auction/") + "/edit");
      await (await reveal(page.locator("[data-bucket-edit]").first())).click();
      await (await reveal(page.locator("#lg-bk-form [data-bk-share-open]").first())).click();
      await page.waitForURL((u) => u.searchParams.get("share") === b.share);
      await (await reveal(page.locator(add ? "#lg-a-share-add-rule" : "[data-edit-rule]").first())).click();
      await reveal(order);
      if (!add) return;
      await page.locator('[data-chips-for="lg-r-level"] [data-insp-option="carrier"]').click();
      await page.locator('[data-chips-for="lg-r-action"] [data-insp-option="exclude"]').click();
      const companies = page.locator("#lg-r-company-input");
      await companies.fill("Acme");
      await companies.press("Enter");
      await page.locator("#lg-r-from-offer").selectOption({ label: "Any offer" });
      await on.uncheck();
    }
    const attempt =
      (which: Bucket | "old", value: string, add = false): Action =>
      async (r, check) => {
        const b = which === "old" ? (old ??= await bucket("Early", true)) : which;
        await rule(b, add);
        const before = changes().length,
          from = log.length;
        const send = page.locator("#lg-a-rule-add"),
          accepted = value === "1" || value === "On";
        if (value === "On") await on.check();
        else await order.fill(value);
        if (value === "1") {
          let release!: () => void;
          hold = new Promise<void>((resolve) => {
            release = resolve;
          });
          await afterSave(page, async () => {
            try {
              await send.dblclick({ delay: 35 });
              await poll(
                async () =>
                  log
                    .slice(from)
                    .filter((x) => x.method === "POST" && x.path.endsWith("/rules"))
                    .some((x) => x.status && x.status < 300),
                "no insert", 15_000,
              );
            } finally {
              release();
              hold = undefined;
            }
          });
          r.save = log
            .slice(from)
            .filter((x) => x.method === "POST" && x.path.endsWith("/rules"))
            .map((x) => x.status);
          check(r.save.filter((v: number) => v < 300).length === 1, "duplicate insert");
        } else {
          const sendRule = () => submit(page, send, /\/rules(?:\/[^/?]+)?$/);
          r.save = accepted ? await afterSave(page, sendRule) : await sendRule();
          if (!accepted) await page.locator("#lg-a-rule-msg:visible").filter({ hasText: /\S/ }).waitFor();
          if (!accepted) {
            r.panel = { typed: await order.inputValue(), refusal: await page.locator("#lg-a-rule-msg").innerText() };
            check(
              r.save >= 400 && r.save < 500 && r.panel.typed === value && r.panel.refusal.includes(refusal),
              "order refusal",
            );
          } else check(r.save < 300, "On refused");
        }
        const got = await api("GET", b.path + "/rules?share=" + b.share);
        const rows = (got.items ?? got.rules).map((x: Row) => [x.priority, x.enabled]);
        r.store = { rows, writes: changes().slice(before) };
        check(r.store.writes.join() === (!accepted ? "" : add ? "INSERT" : "UPDATE"), "rule writes");
        if (add && !accepted) {
          await open(b.path.replace("/auctions/", "/auction/") + "/edit?share=" + b.share);
          r.panel.reopenedRules = await page.locator("[data-edit-rule]").count();
          check(rows.length === 0 && !r.panel.reopenedRules, "added invalid rule");
        } else {
          await rule(b);
          r.panel = { ...r.panel, order: await order.inputValue(), on: await on.isChecked() };
          const want = b === old ? -5 : 1;
          check(
            rows.length === 1 && rows[0][0] === want && r.panel.order === String(want) && r.panel.on === (b === old),
            "reopened rule",
          );
        }
      };
    await step("Auction share Companies Hide Acme", {
      "Add rule 0": attempt(current, "0", true),
      "Add rule -1": attempt(current, "-1", true),
      "Add rule 1 twice during slow reply": attempt(current, "1", true),
    });
    await step("Edit rule", {
      "Save changes 0": attempt(current, "0"),
      "Save changes -1": attempt(current, "-1"),
      "old -5 On Save changes": attempt("old", "On"),
      "Save changes -4": attempt("old", "-4"),
    });
  }
  browser = await chromium.launch();
  db = createDb();
  try {
    const store = new Map<string, string>();
    const get = async (k: string, opts?: string | { type?: string }) => {
      const v = store.get(k);
      return v == null ? null : (typeof opts === "string" ? opts : opts?.type) === "json" ? JSON.parse(v) : v;
    };
    bindings = Object.assign(env(db), {
      LEADGEN_CONFIG_SIGNING_KEY: "local-fixture",
      CLOUDFLARE_CF_FETCH_ENABLED: "false",
      CACHE: {
        get,
        getWithMetadata: async (k: string) => ({ value: await get(k), metadata: null }),
        put: async (k: string, v: string) => {
          store.set(k, String(v));
        },
        delete: async (k: string) => {
          store.delete(k);
        },
        list: async ({ prefix = "" } = {}) => ({
          keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
          list_complete: true,
        }),
      },
    });
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    bindings.DB.prepare = (sql: string) => {
      const s = prepare(sql);
      if (/^\s*SELECT/i.test(sql)) s.run = s.all.bind(s);
      return s;
    };
    country = "US";
    log = [];
    greetings = [];
    side = new Cards();
    lose = false;
    hold = undefined;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (new URL(req.url).hostname === "amplitude.example") {
        const batch: Row = await req.json();
        greetings.push(...batch.events.filter((e: Row) => e.event_type === "greeting"));
        return Response.json({ code: 200 });
      }
      return side.answer(req);
    });
    addSite(db, "walk", "Walk", "health");
    db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('walk','walk.example','active')").run();
    quote = await api("POST", "/quotes", { quote_name: "Walk", activity: "quote_funnel", verticals: ["life"] });
    await markNewerEngine(db, quote.funnels[0].public_id);
    page = await windowFor(true);
    if (task === "T38.1") await surname();
    else if (task === "T38.2") await decimals();
    else if (task === "T38.3") await labels();
    else await eventsAndRules();
  } finally {
    await browser.close();
    vi.unstubAllGlobals();
    db?.close();
  }
}

type Funnel = Awaited<ReturnType<Stage["funnel"]>>;
async function tab(s: Stage, width: Width) {
  const p = await s.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(15_000);
  p.setDefaultNavigationTimeout(15_000);
  return p;
}
const writesSince = (p: Tab, start: number) =>
  p.sent
    .slice(start)
    .filter((x) => !/preview|check-save|\/plan$/.test(x.path))
    .map((x) => x.method + " " + x.status);
async function place(p: Page, q: Funnel, name: QuotePlace) {
  await go(p, q.edit);
  await openPlace(p, name);
  await pause(400);
}
async function sectionCanvas(p: Page, width: Width, id: string, quote: string) {
  await go(p, editSection(id, quote));
  return canvas(p, width);
}
async function layers(p: Page) {
  const rows = p.locator("[data-outline-row]:visible");
  if (!(await rows.count())) await p.locator('[data-rail-tab="layers"]:visible').first().click();
  await rows.first().waitFor();
  return rows;
}
async function pickPart(p: Page, id: string) {
  await layers(p);
  await p
    .locator('[data-outline-qid="' + id + '"] [data-outline-row]:visible')
    .first()
    .click();
  await pause(350);
}
async function flow(s: Stage, p: Tab, width: Width, step: Step) {
  const welcome = await s.section("Welcome", [textPart("Good to see you."), next()]);
  const q = await s.funnel("Walk", welcome, [await s.section("Second", [textPart("The second page."), next(2)])]);
  s.link("one", q.id, "walk");
  s.link("two", q.id, null);
  s.link("three", q.id, "walk", false);
  const store = () => {
    const row = s.db
      .prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area LIKE '%flow%'")
      .get(s.rowId("leadgen_quotes", q.id)) as Row;
    return row && JSON.parse(row.json);
  };
  const remember = p.locator('input[name="remember"]:visible'),
    days = p.locator("#l12-days");
  const save = p.locator("[data-l12-save]:visible");
  const status = () =>
    p
      .locator("[data-l12-status]:visible")
      .allInnerTexts()
      .then((x) => x.join());
  const urls = () =>
    p
      .locator("input:visible, textarea:visible")
      .evaluateAll((l: any[]) => l.map((e) => e.value as string).filter((v) => /^https:\/\/(one|two|three)\.test\/lg/.test(v)));
  const screenLinks = () => urls().then((all) => all.filter((x) => x.includes("lg_screen=")));
  const path = (u: string) => new URL(u).origin + new URL(u).pathname;
  function pair(list: string[], check: Check) {
    check(list.map(path).sort().join() === "https://one.test/lg/walk,https://two.test/lg", "active addresses");
    check(new Set(list.map((u) => new URL(u).search)).size === 1 && new URL(list[0]!).search.length > 1, "same mark");
  }
  async function classic(ready = true) {
    await go(p, q.edit + "&inspector=1");
    if (!(await save.isVisible())) await press(p, "Flow");
    await save.waitFor();
    if (ready) await poll(async () => (await days.inputValue()) === "45", "45 days not loaded", 15_000);
  }
  async function modern(id: string) {
    await place(p, q, "dyn-flow");
    const screen = p.locator('[data-insp-screen="' + id + '"]:visible').first();
    if ((await screen.isVisible()) && (await screen.getAttribute("aria-pressed")) !== "true") await screen.click();
    await pause(350);
  }
  async function make() {
    await press(p, "Make a test link");
    const tests = () => urls().then((all) => all.filter((u) => u.includes("lg_test=")));
    await poll(async () => (await tests()).length >= 2, "missing test links", 15_000);
    await pause(250);
    return tests();
  }
  async function visit(url: string) {
    const v = await tab(s, width);
    try {
      await v.goto(url);
      await v.getByText("Good to see you.").first().waitFor();
      const where = path(v.url()),
        first = (await heading(v)).slice(0, 60);
      await press(v, "Continue");
      await v.getByText("The second page.").first().waitFor();
      await pause(1200);
      return {
        where,
        first,
        known: await v.evaluate(() => (globalThis as any).__LG_DYN_READY__?.["ready:test_visit"]),
        token: v.sent.some((x) => /"test":\s*"[\w-]+\.[\w-]+"/.test(x.body)),
      };
    } finally {
      await v.context().close();
    }
  }
  const clipboard = () => p.evaluate(() => (globalThis as any).__copied as string[]);
  const copyScreens =
    (classicMode: boolean): Action =>
    async (r, check) => {
      if (classicMode) await classic();
      else {
        await modern("fn-visits");
        const links = p.locator('[data-insp-tab-btn="Links to a screen"]:visible');
        if (!(await links.isVisible())) await p.locator('[data-insp-screen="fn-visits"]:visible').click();
        await links.click();
        await p.locator('[data-l12-part="links"]:visible').waitFor();
      }
      const groups = p.locator("[data-l12-site-links] .form-group:visible");
      await groups.first().waitFor();
      r.panel = [];
      r.store = await screenLinks();
      pair(r.store, check);
      for (let i = 0; i < 2; i++) {
        const g = groups.nth(i),
          refuse = i === Number(classicMode);
        if (refuse)
          await p.evaluate(() => {
            (globalThis as any).__refuse = 1;
          });
        await press(g, "Copy link");
        if (!refuse) await g.locator("[data-l12-copied]").filter({ hasText: /copied/i }).waitFor();
        else await pause(180);
        const message = await g.locator("[data-l12-copied]").innerText();
        const copied = (await clipboard()).includes(await g.locator("input").inputValue());
        r.panel.push({ refuse, message, copied });
        check(copied !== refuse && /copied/i.test(message) !== refuse, "copy feedback");
      }
      r.store = store();
    };
  let initial = "";
  await step("Flow and test links", {
    "Remember progress 45 Add Welcome Anyone Save flow settings": async (r, check) => {
      await classic(false);
      await poll(async () => await remember.isEnabled(), "Flow did not load");
      await remember.check();
      await days.fill("45");
      await press(p, "Add a link");
      await put(p, "Screen", "Welcome");
      await put(p, "Who can open it", "Anyone");
      r.save = await submit(p, save, /l12\/flow/);
      await pause(350);
      r.store = store();
      initial = JSON.stringify(r.store);
      await classic();
      r.panel = [await days.inputValue(), await screenLinks()];
      check(r.save < 300 && initial.includes("45") && initial.includes(welcome), "stored Flow");
      r.canvas = await sectionCanvas(p, width, welcome, q.id);
    },
    "Test links Make a test link Copy link for both and visit both": async (r, check) => {
      await modern("scr-test-links");
      const list = await make();
      r.panel = { sites: list.map(path), sameMark: new Set(list.map((x) => new URL(x).search)).size === 1, copies: [] };
      pair(list, check);
      r.visitor = [];
      for (const [i, url] of list.entries()) {
        if (i > 1) break;
        const links = p.locator('[data-insp-entry="scr-test-links"]:visible');
        const copy = links.getByRole("button", { name: "Copy link", exact: true }).nth(i);
        await copy.click();
        await poll(async () => (await clipboard()).at(-1) === url && /\bCopied\b/i.test(await seen(p)), "Copy link feedback missing", 15_000);
        const copied = (await clipboard()).at(-1) === url;
        const message = (await seen(p)).split("\n").filter((t) => /\bCopied\b/i.test(t));
        r.panel.copies.push([copied, message]);
        check(copied && message.length, "Copy " + path(url));
        const got = await visit(url),
          plain = await visit(path(url));
        r.visitor.push({ ...got, plain: [plain.known, plain.token] });
        check(!plain.known && !plain.token, "ordinary visit marked as test");
        check(got.where === path(url) && got.known && got.token, "test visit " + path(url));
      }
    },
  });
  await step("Links to a screen", {
    "Classic Flow Make a test link twice Remember progress off on": async (r, check) => {
      await classic();
      const offer = await named(p, "Force a product offer").boundingBox(),
        makeBox = await button(p, "Make a test link").boundingBox();
      const gap = Math.round(makeBox!.y - offer!.y - offer!.height);
      await make();
      const list = await make();
      await remember.uncheck();
      const off = !(await days.isVisible()) || !(await days.isEditable());
      await remember.check();
      r.panel = { gap, sites: list.map(path), off, on: await days.isEditable(), days: await days.inputValue() };
      r.store = store();
      pair(list, check);
      check(gap >= 4 && off && r.panel.on && r.panel.days === "45", "gap or days");
    },
    "Visits and links Copy link refuse first": copyScreens(false),
    "Classic Copy link refuse second": copyScreens(true),
  });
  const fault =
    (inside: boolean): Action =>
    async (r, check) => {
      if (inside) {
        await classic();
        await days.fill("12");
      }
      const start = p.sent.length;
      let fail!: () => void,
        hit = 0;
      const gate = new Promise<void>((_, reject) => {
        fail = () => reject(Error("D1_ERROR: storage is not reachable"));
      });
      gate.catch(() => {});
      s.hook.gate = (x) => {
        if (
          /l12\/flow/.test(x.path) &&
          /^\s*select/i.test(x.sql) &&
          /leadgen_dyn_quote_settings/.test(x.sql) &&
          /flow/.test(x.sql + x.binds.join()) &&
          (!inside || (x.method === "PUT" && !hit))
        ) {
          hit++;
          if (inside) throw Error("D1_ERROR: storage is not reachable");
          return gate;
        }
      };
      r.panel = {};
      try {
        if (!inside) {
          await classic(false);
          await poll(async () => hit, "no read held");
          r.panel.heldDisabled = await save.isDisabled();
          fail();
        } else await save.click();
        await poll(async () => /reload/i.test(await status()), "no reload advice").catch((e) => check(false, e.message));
        r.panel.message = await status();
        r.panel.disabled = await save.isDisabled();
        r.save = { failedReads: hit, writes: writesSince(p, start) };
        check(hit && /settings/i.test(r.panel.message) && /reload/i.test(r.panel.message), "failed read");
        check(
          inside ? hit === 1 && r.save.writes.length === 1 : r.panel.disabled && r.panel.heldDisabled && !r.save.writes.length,
          "save guard",
        );
      } finally {
        s.hook.gate = null;
        fail();
      }
      r.store = store();
      check(JSON.stringify(r.store) === initial, "changed Flow");
      await classic();
      r.panel.after = [await days.inputValue(), await screenLinks()];
      pair(r.panel.after[1], check);
    };
  await step("Classic Flow read failures", {
    "open with read held and failed": fault(false),
    "12 days Save flow settings fail first read inside PUT": fault(true),
  });
}

async function usage(s: Stage, p: Tab, width: Width, step: Step) {
  await s.send("POST", "/offers", {
    offer_name: "Cover",
    provider: "Cover",
    activity: "Buyers",
    vertical: "finance",
    conversion_tracking_method: "s2s_postback",
    offer_type: "cpc",
    placements: ["pl-39"],
    calls_provider_api: true,
    bid_source: "response",
    cap_enabled: false,
  });
  const page = (name: string, body: string, n: number, popup = false) =>
    s.section(name, [textPart(body), next(n)], { activity: "Readers", ...(popup ? { display_mode: "popup" } : {}) });
  const welcome = await page("Welcome", "Good to see you.", 1),
    wait = await page("Wait", "One moment, please.", 3, true);
  const spring = await s.funnel("Spring", welcome, [await page("Second", "The second page.", 2)], "Readers");
  s.link("spring", spring.id, null);
  await s.send("POST", "/quotes", {
    quote_name: "Long ago",
    funnel_name: "Long ago",
    activity: "Old",
    verticals: ["finance"],
    status: "active",
  });
  const site = () => s.db.prepare("SELECT activity, site_activity FROM sites WHERE id='spring'").get() as Row;
  const popup = () =>
    (
      s.db
        .prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND json LIKE ?")
        .all(s.rowId("leadgen_quotes", spring.id), "%" + wait + "%") as Row[]
    ).map((x) => JSON.parse(x.json));
  async function menu(name: string) {
    await button(p.locator('tr[data-entity-name="' + name + '"]'), "More actions for " + name).click();
  }
  const usageOf =
    (name: string): Action =>
    async (r, check) => {
      await go(p, SECTIONS);
      const item = p.getByRole("menuitem", { name: "Usage", exact: true });
      const before = (await seen(p)).split("\n");
      const added = async () => {
        const now = (await seen(p)).split("\n");
        for (const word of before) {
          const index = now.indexOf(word);
          if (index >= 0) now.splice(index, 1);
        }
        return clean(now.join(" "));
      };
      await menu(name);
      await item.click();
      await poll(async () => /Spring|not used|could not load/i.test(await added()), "Usage did not load for " + name, 15_000);
      const line = await added();
      r.panel = { line };
      r.store = popup();
      check(
        name === "Wait"
          ? /Pop-up of quote Spring/i.test(line) && !/shared first page/i.test(line) && line.match(/Spring/g)?.length === 1
          : /Spring › shared first page/i.test(line),
        "usage owner",
      );
      await menu(name);
      await item.click();
      await poll(async () => !(await added()).includes(line), "Usage stayed open", 15_000);
      r.panel.closed = !(await added()).includes(line);
      check(r.panel.closed, "Usage stayed open");
    };
  await step("Spring pop-up and Sections", {
    "Add a pop-up rule Wait Time on a screen 2 Once per visitor Save": async (r, check) => {
      await place(p, spring, "dyn-popups");
      await press(p, "Add a pop-up rule");
      await put(p, "Open", "Wait");
      await put(p, "When", "Time on a screen");
      await put(p, "Seconds", "2");
      await put(p, "How often", "Once per visitor");
      r.save = await submit(p, p.locator("[data-l7-save]:visible"), /l7|popups/);
      await place(p, spring, "dyn-popups");
      await named(p, "Open").waitFor();
      r.panel = {
        open: await selected(named(p, "Open")),
        when: await selected(named(p, "When")),
        seconds: await named(p, "Seconds").inputValue(),
        often: await selected(named(p, "How often")),
        every: /Every screen/.test(await heading(p)),
      };
      r.store = popup();
      check(r.save < 300 && r.store.length && r.panel.every && r.panel.seconds === "2", "saved pop-up");
      r.canvas = await sectionCanvas(p, width, welcome, spring.id);
    },
    "Wait Usage twice": usageOf("Wait"),
    "Welcome Usage twice": usageOf("Welcome"),
    "visit Spring": async (r, check) => {
      const v = await tab(s, width);
      try {
        await v.goto("https://spring.test/lg");
        const first = v.getByText("Good to see you."),
          pop = v.getByText("One moment, please.");
        await first.waitFor();
        const start = Date.now();
        await pause(1200);
        const early = await pop.isVisible();
        await pop.waitFor();
        r.visitor = { early, ms: Date.now() - start, onWelcome: !!(await first.count()), text: await pop.innerText() };
        check(!early && r.visitor.ms > 1500 && r.visitor.ms < 4000 && r.visitor.onWelcome, "timing");
      } finally {
        await v.context().close();
      }
    },
  });
  await step("Spring pop-up and Sections", {
    "Wait Delete confirm and read alert": async (r, check) => {
      await go(p, SECTIONS);
      await menu("Wait");
      // Stage accepts native dialogs. The second window alone contains the refusal.
      const [confirmation, alert, status] = await Promise.all([
        p.waitForEvent("dialog", { predicate: d => d.type() === "confirm", timeout: 15_000 }),
        p.waitForEvent("dialog", { predicate: d => d.type() === "alert", timeout: 15_000 }),
        submit(p, button(p, "Delete"), /sections\//),
      ]);
      r.save = status;
      r.panel = { asked: confirmation.message(), refusal: alert.message() };
      check(/Spring/.test(r.panel.refusal), "refusal does not name Spring: " + r.panel.refusal);
      await go(p, SECTIONS);
      await p.locator('tr[data-entity-name="Wait"]').waitFor();
      r.panel.kept = await p.locator('tr[data-entity-name="Wait"]').isVisible();
      r.store = s.db.prepare("SELECT status FROM leadgen_sections WHERE public_id=?").get(wait);
      check(r.save >= 400 && r.panel.kept && r.store?.status === "active", "delete not refused");
    },
  });
  const choices = (f: Locator) =>
    f
      .locator("option")
      .allTextContents()
      .then((l) => l.map(clean));
  const options = (list: string[]) =>
    list
      .filter((x) => /^(buyers|readers|old)$/i.test(x))
      .sort()
      .join()
      .toLowerCase();
  const stored = (name: string) => s.db.prepare("SELECT activity FROM leadgen_quotes WHERE quote_name=?").get(name) as Row;
  let summer = "",
    names: string[] = [];
  const create =
    (name: string): Action =>
    async (r, check) => {
      await go(p, EDITOR + "/admin/leadgen/quotes/new");
      await p.locator("#lg-q-name").fill(name);
      const vertical = p.locator("#lg-q-verticals");
      if ((await vertical.evaluate((e) => e.tagName)) === "SELECT") await vertical.selectOption("finance");
      else await vertical.locator('button[value="finance"]').click();
      const choice = p.locator("#lg-q-activity");
      await choice.click();
      await p.keyboard.press("Escape");
      const offered = await choices(choice);
      r.panel = { offered };
      if (name === "Summer") {
        names = offered;
        check(options(names) === "buyers,readers", "offered activities");
        await choice.selectOption({ label: "Buyers" });
      } else {
        await choice.selectOption("__new__");
        await p.locator("#lg-q-activity-new").fill("Walkers");
      }
      r.save = await afterSave(p, () => submit(p, p.locator("#lg-quote-new-save"), /\/quotes$/));
      await p.waitForURL(/quotes\/[^/]+\/edit/);
      if (name === "Summer") summer = p.url();
      r.store = stored(name);
      check(r.store?.activity === (name === "Summer" ? "Buyers" : "Walkers"), "new activity");
      await p.reload();
      await pause(600);
      const pick = await activityOfMore(p);
      r.panel.selected = await selected(pick);
      r.panel.settings = await choices(pick);
      check(r.panel.selected?.trim() === r.store?.activity, "activity after reload");
      if (name === "Summer") check(options(r.panel.settings) === options(names), "Settings choices");
    };
  await step("New funnel and Settings activity", {
    "Autumn Add a new activity Walkers Create funnel": create("Autumn"),
    "Summer Buyers Create funnel": create("Summer"),
    "Activity Readers Save confirm and add section": async (r, check) => {
      if (!summer) throw Error("Summer did not open");
      await go(p, summer);
      await (await activityOfMore(p)).selectOption({ label: "Readers" });
      const start = p.sent.length;
      await p.locator("#lg-variant-save").click();
      await poll(async () => stored("Summer")?.activity === "Readers", "Readers save").catch((e) => check(false, e.message));
      await pause(450);
      r.save = writesSince(p, start);
      r.store = { summer: stored("Summer"), site: site() };
      await go(p, summer);
      r.panel = { selected: await selected(await activityOfMore(p)) };
      await go(p, summer);
      await p.locator("[data-shared-page-card]").hover();
      await button(p, /^[+＋] ?section$/i).click();
      await p.getByText(/^Welcome\b/).filter({ visible: true }).first().waitFor();
      r.panel.welcome =
        !!(await p
          .getByText(/^Welcome\b/)
          .filter({ visible: true })
          .count()) || (await p.locator("select:visible option").allTextContents()).some((x) => /^Welcome\b/.test(x.trim()));
      check(r.panel.welcome && r.panel.selected?.trim() === "Readers", "Welcome under Readers");
      check(site().activity === "main" && site().site_activity === "main", "site activity");
    },
  });
}

/** Where the ball of a colour stands in a picture of this place: 0..1 from the left, null when there is none. */
async function ball(p: Page, at: Locator, colour: "red" | "blue"): Promise<number | null> {
  const shot = (await at.screenshot({ animations: "allow", timeout: 5000 })).toString("base64");
  return p.evaluate(
    async ([b64, col]) => {
      const g = globalThis as any,
        bits = Uint8Array.from(g.atob(b64), (x: string) => x.charCodeAt(0)),
        im = await g.createImageBitmap(new g.Blob([bits], { type: "image/png" }));
      const can = new g.OffscreenCanvas(im.width, im.height),
        x2 = can.getContext("2d");
      x2.drawImage(im, 0, 0);
      const d = x2.getImageData(0, 0, im.width, im.height).data;
      let n = 0,
        sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
        if (col === "red" ? r > 190 && gr < 90 && b < 90 : b > 190 && r < 90 && gr < 90) {
          n++;
          sum += (i / 4) % im.width;
        }
      }
      return n > 30 ? Math.round((sum / n / im.width) * 100) / 100 : null;
    },
    [shot, colour] as const,
  );
}
async function watch(p: Page, at: Locator, colour: "red" | "blue", ms: number) {
  const out: Array<number | null> = [],
    end = Date.now() + ms;
  while (Date.now() < end) {
    out.push(await ball(p, at, colour));
    await p.waitForTimeout(120);
  }
  return out;
}
const moves = (l: Array<number | null>) => {
  const n = l.filter((x): x is number => x !== null);
  return n.length > 2 && Math.max(...n) - Math.min(...n) > 0.15;
};
const still = (l: Array<number | null>) => {
  const n = l.filter((x): x is number => x !== null);
  return !n.length || Math.max(...n) - Math.min(...n) < 0.03;
};
const loud = (p: Page) =>
  p.evaluate(
    () =>
      [...(globalThis as any).document.querySelectorAll("video,audio")].filter(
        (v: any) => !v.paused && !v.muted && v.volume > 0,
      ).length,
  );

async function films(s: Stage, p: Tab, width: Width, step: Step) {
  s.site("films");
  s.library("films");
  const first = await s.section("Film", [{ type: "ImageBlock", question_id: "i_film", props: {} }, next(1)]);
  const when = (value: boolean): Row => ({ conditional: { when: "ready", op: "eq", value } });
  const bars = (n: number): Row => ({
    type: "Visual",
    question_id: `c_bars${n}`,
    props: {
      ...defaultVisualProps("bars"),
      bars: { direction: "across", shares: false, items: [{ label: "Miles", value: { num: 10 } }] },
    } as Row,
    ...when(n === 1),
  });
  const stars = (n: number): Row => ({
    type: "Rating",
    question_id: `r_stars${n}`,
    props: { stars: 5, show: "stars" },
    ...when(n === 1),
  });
  const other = await s.section("Ready", [yesNo("Ready?", "ready"), bars(1), bars(2), stars(1), stars(2), next(2)]);
  const q = await s.funnel("Films", first, [other]);
  s.link("films", q.id, null);
  const tiles = p.locator("[data-media-pick]:visible");
  const tile = (name: string) => tiles.filter({ hasText: name }).first();
  const show = p.locator('[data-insp-control="part-picture/content/show"]:visible');
  const videoFile = "part-picture/content/video-and-moving-picture/video-file";
  const muted = p.locator('[data-insp-control$="/sound-off-plays-by-itself"] input[type=checkbox]');
  async function picture() {
    await go(p, editSection(first, q.id));
    await pickPart(p, "i_film");
    if (!(await show.count())) await p.locator('[data-insp-tab-btn="Content"]:visible').first().click();
    await show.waitFor();
  }
  async function library(video: boolean) {
    await picture();
    await press(show, video ? "Video" : "Picture");
    if (video) {
      await unfold(p, videoFile);
      if (!(await muted.isChecked())) await muted.check();
      await press(p, "Choose video");
      await poll(
        async () => (await tiles.count()) || (await button(p, "Upload and library").isVisible()),
        "video library did not open",
      );
      if (!(await tiles.count())) await press(p, "Upload and library");
    } else {
      const library = button(p, /^library$/i);
      if (!(await library.isVisible())) await button(p, /choose|change|replace|picture/i).click();
      await library.click();
    }
    await tiles.first().waitFor();
    await p.mouse.move(2, 2);
    return tiles.allInnerTexts();
  }
  const motion =
    (name: string, keyboard: boolean): Action =>
    async (r, check) => {
      const colour = name === "red-ball" ? "red" : "blue";
      if (!(await tile(name).isVisible())) await library(true);
      const t = tile(name),
        focused = () => t.evaluate((e) => e.contains(e.ownerDocument.activeElement));
      await p.mouse.move(2, 2);
      r.panel = { before: still(await watch(p, t, colour, 500)) };
      if (keyboard) {
        for (let i = 0; i < 90 && !(await focused()); i++) await p.keyboard.press("Tab");
        if (!(await focused())) throw Error("Tab missed " + name);
      } else await t.hover();
      await pause(200);
      const a = await watch(p, t, colour, 1400);
      await pause(1700);
      const b = await watch(p, t, colour, 1400);
      Object.assign(r.panel, {
        first: a,
        later: b,
        loud: await loud(p),
        other: await ball(p, t, colour === "red" ? "blue" : "red"),
      });
      if (keyboard) await p.keyboard.press("Tab");
      else await p.mouse.move(2, 2);
      await pause(300);
      r.panel.stopped = still(await watch(p, t, colour, 850));
      check(
        r.panel.before && moves(a) && moves(b) && !r.panel.loud && r.panel.other === null && r.panel.stopped,
        "silent motion, repeat or stop",
      );
    };
  await step("Video library", {
    "Picture Show Video Muted autoplay Choose video Upload and library": async (r, check) => {
      r.panel = await library(true);
      check(
        r.panel.length === 2 && ["red-ball", "blue-ball"].every((n) => r.panel.some((x: string) => x.includes(n))),
        "video tiles",
      );
      r.store = s.db.prepare("SELECT filename,mime_type FROM media WHERE site_id='films' ORDER BY filename").all();
    },
    "hover red and leave": motion("red-ball", false),
    "hover blue and leave": motion("blue-ball", false),
    "Tab red and leave": motion("red-ball", true),
    "Tab blue and leave": motion("blue-ball", true),
  });
  await step("Film picture", {
    "pick blue Save and confirm": async (r, check) => {
      if (!(await tile("blue-ball").isVisible())) await library(true);
      await tile("blue-ball").click();
      await pause(450);
      const start = p.sent.length;
      await saveSection(p);
      r.save = writesSince(p, start);
      r.store = s.stored(first)[0]?.props;
      await picture();
      await unfold(p, videoFile);
      r.panel = {
        show: await show.locator('[aria-pressed="true"]').allInnerTexts(),
        muted: await muted.isChecked(),
        file: await p.locator('[data-insp-control="' + videoFile + '"]').innerText(),
      };
      r.canvas = await canvas(p, width);
      check(JSON.stringify(r.store).includes("blue-ball") && r.panel.muted, "saved video");
    },
    "visit Film": async (r, check) => {
      const v = await tab(s, width);
      try {
        await v.goto("https://films.test/lg");
        const film = v.locator("video:visible").first();
        await film.waitFor();
        await pause(400);
        const blue = await watch(v, film, "blue", 2100);
        r.visitor = { blue, red: await ball(v, film, "red"), loud: await loud(v) };
        check(moves(blue) && r.visitor.red === null && !r.visitor.loud, "blue playback");
      } finally {
        await v.context().close();
      }
    },
    "Show Picture Library": async (r, check) => {
      r.panel = await library(false);
      check(r.panel.some((name: string) => name.includes("still-picture")) &&
        !r.panel.some((name: string) => /(?:red|blue)-ball/.test(name)), "picture tiles");
      await p.keyboard.press("Escape");
    },
  });

  const ids = ["c_bars1", "c_bars2", "r_stars1", "r_stars2"];
  const picks = p.locator("[data-canvas-hidden-pick]:visible");
  const original = JSON.stringify(s.stored(other));
  const choose =
    (i: number): Action =>
    async (r, check) => {
      const start = p.sent.length;
      const selectedIds = () =>
        p
          .locator(
            "[data-outline-qid]:has(> .studio-outline-line [aria-pressed=true]),[data-outline-qid]:has(> [aria-pressed=true]),[data-outline-qid].is-selected",
          )
          .evaluateAll((l) => l.map((e) => e.getAttribute("data-outline-qid")));
      const rows = (await layers(p)).filter({ hasText: /bar chart|\bstars?\b/i });
      await rows.nth(i).click();
      await pause(400);
      r.panel = { layer: await selectedIds() };
      await p.locator('[data-insp-tab-btn="Show when"]:visible,[data-insp-tab-btn="Action"]:visible').first().click();
      const rule = p.locator('[data-insp-control$="/show-when"]:visible').first();
      r.panel.rule = await rule.evaluate(
        (e: any) =>
          [...e.querySelectorAll("select,input")]
            .filter((x) => x.checkVisibility())
            .map((x) => (x.tagName === "SELECT" ? x.selectedOptions[0]?.textContent.trim() : x.value))
            .join(" ") || e.innerText,
      );
      check(
        r.panel.layer.includes(ids[i]) &&
          /Ready\?/.test(r.panel.rule) &&
          (i % 2 ? /\bNo$/ : /\bYes$/).test(r.panel.rule.trim()),
        "layer or rule",
      );
      r.save = writesSince(p, start);
      r.store = { same: original === JSON.stringify(s.stored(other)), rule: s.stored(other)[i + 1]?.conditional };
      check(
        !r.save.length && r.store.same,
        "selection changed content or opened wrong part",
      );
    };
  await step("Ready hidden parts", {
    "reload Layers": async (r, check) => {
      await go(p, editSection(other, q.id));
      await p.reload();
      await pause(600);
      const labels = (await (await layers(p)).allInnerTexts()).map(clean).filter((x) => /bar chart|\bstars?\b/i.test(x));
      r.panel = { labels };
      r.canvas = await canvas(p, width);
      check(
        labels.length === 4 && [0, 2].every((i) => labels[i + 1] === labels[i] + " · no. 2"),
        "pair names",
      );
    },
    "first Bar chart in Layers": choose(0),
    "second Bar chart in Layers": choose(1),
    "first Stars in Layers": choose(2),
    "second Stars in Layers": choose(3),
    "Classic Studio press each hidden part under the canvas": async (r, check) => {
      await go(p, editSection(other, q.id) + "&inspector=1");
      await picks.first().waitFor();
      const start = p.sent.length;
      r.panel = { buttons: await picks.allInnerTexts(), opened: [] };
      check(r.panel.buttons.length === 4, "four Classic buttons");
      const debug = p.locator("[data-studio-debug-id]");
      for (const [i, id] of ids.entries()) {
        await picks.nth(i).click();
        await poll(async () => (await debug.textContent()) === id, "Classic selection " + id, 15_000);
        r.panel.opened.push(await debug.textContent());
      }
      r.save = writesSince(p, start);
      r.store = { same: original === JSON.stringify(s.stored(other)) };
      check(!r.save.length && r.store.same, "Classic selection changed content");
    },
    "visit Continue Yes No": async (r, check) => {
      const v = await tab(s, width);
      try {
        await v.goto("https://films.test/lg");
        await press(v, "Continue");
        r.visitor = {};
        for (const [i, answer] of ["Yes", "No"].entries()) {
          await v.getByText(answer, { exact: true }).filter({ visible: true }).first().click();
          await pause(500);
          r.visitor[answer] = await v
            .locator("[data-question-id]:visible,[data-lg-dyn-id]:visible")
            .evaluateAll((l) => l.map((e) => e.getAttribute("data-question-id") || e.getAttribute("data-lg-dyn-id")));
          check(
            [ids[i], ids[i + 2]].every((id) => r.visitor[answer].includes(id)),
            "visible pair " + answer,
          );
        }
      } finally {
        await v.context().close();
      }
    },
  });
}

async function locks(s: Stage, p: Tab, width: Width, step: Step, shared: boolean) {
  const make = (name: string) => s.section(name, [yesNo(name, name.toLowerCase()), next()], { activity: "Insurance" });
  const sections = { Door: await make("Door"), Red: await make("Red"), Blue: await make("Blue") };
  const q = await s.funnel("Car & home", sections.Door, [sections.Red], "Insurance");
  s.link("cars", q.id, null);
  if (shared) {
    const other = await s.funnel("Second house", await make("Hall"), [sections.Blue], "Insurance");
    s.link("house", other.id, null);
  }
  const id = s.rowId("leadgen_funnels", q.funnel),
    quoteId = s.rowId("leadgen_quotes", q.id);
  const versions = () =>
    s.db
      .prepare("SELECT public_id,traffic_allocation_bp AS bp FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY id")
      .all(id) as Row[];
  const data = () => ({
    quote: (s.db.prepare("SELECT quote_name FROM leadgen_quotes WHERE id=?").get(quoteId) as Row).quote_name,
    status: (
      s.db.prepare("SELECT status FROM leadgen_funnel_ab_tests WHERE funnel_id=? ORDER BY id DESC LIMIT 1").get(id) as Row
    )?.status,
    shares: versions().map((v) => v.bp),
    on: !!(s.db.prepare("SELECT enabled FROM leadgen_site_quotes WHERE quote_id=?").get(quoteId) as Row)?.enabled,
    other: s.db.prepare("SELECT site_id FROM leadgen_site_quotes WHERE enabled=1 AND quote_id<>?").all(quoteId),
  });
  async function ab(selector: string) {
    await place(p, q, "ab");
    const from = p.sent.length;
    await afterSave(p, async loaded => {
      await p.locator(selector + ":visible").first().click();
      const confirm = button(p.locator("dialog[open]:visible,[role=dialog]:visible").last(), /stop|start|yes|continue|save/i);
      if (await Promise.race([loaded.then(() => false), confirm.waitFor().then(() => true)])) await confirm.click();
    });
    return writesSince(p, from);
  }
  const start = "[data-start-experiment]",
    stop = "[data-stop-experiment]";
  async function firstStop(r: Reading, check: Check) {
    r.save = [];
    for (const control of ["#lg-create-experiment", start, "#lg-add-variant"]) r.save.push(...(await ab(control)));
    const b = versions()[1];
    if (!b) throw Error("second variant missing");
    // Only the initial content of B. Allocation and lifecycle use the A/B tab.
    await s.pages(b.public_id, [sections.Blue]);
    if (data().shares.join() !== "5000,5000") {
      await place(p, q, "ab");
      const inputs = p.locator("[data-alloc-input]:visible");
      for (let i = 0; i < 2; i++) await inputs.nth(i).fill("50");
      await inputs.last().press("Tab");
      r.save.push(await submit(p, p.locator("#lg-save-allocations"), /allocations|shares/));
    }
    r.save.push(...(await ab(stop)));
    r.store = data();
    check(r.store.status !== "running" && r.store.shares.join() === "5000,5000", "stopped equal shares");
  }
  async function visit(off: boolean) {
    const v = await tab(s, width);
    try {
      const res = await v.goto("https://cars.test/lg");
      if (off)
        return {
          status: res?.status(),
          door: await v.getByText("Door", { exact: true }).count(),
          text: (await heading(v)).slice(0, 60),
        };
      await v.getByText("Door", { exact: true }).first().waitFor();
      await v.getByText("Yes", { exact: true }).filter({ visible: true }).first().click();
      await press(v, "Continue");
      return await v
        .getByText(/^(Red|Blue)$/)
        .filter({ visible: true })
        .first()
        .innerText();
    } finally {
      await v.context().close();
    }
  }
  const inspect =
    (state: "running" | "stopped" | "off"): Action =>
    async (r, check) => {
      const off = state === "off";
      r.store = data();
      r.panel = {};
      r.canvas = {};
      r.visitor = [];
      check(r.store.on !== off && (r.store.status === "running") === (state === "running"), "site or A/B state");
      for (let i = 0; i < (state === "stopped" ? 3 : 1); i++) {
        const got = await visit(off).catch((e) => {
          check(false, clean(e));
          return null;
        });
        r.visitor.push(got);
        check(
          off ? got && typeof got === "object" && !got.door : state === "running" ? !!got : got === "Red",
          "served version",
        );
      }
      for (const [name, section] of Object.entries(sections)) {
        try {
          await go(p, SECTIONS);
          await p
            .locator('a[href*="' + section + '/edit"]:visible')
            .first()
            .click();
          await p.waitForLoadState("load");
          await pause(650);
          await pickPart(p, "q_" + name.toLowerCase());
          const input = p.locator('[data-insp-control$="/save-the-answer-as"] input').filter({ visible: true }).first();
          for (const tabName of ["Action", "Content"]) {
            if (await input.isVisible()) break;
            const tab = p.locator('[data-insp-tab-btn="' + tabName + '"]:visible').first();
            if (!(await tab.isVisible())) continue;
            await tab.click();
            const more = p.locator('details:not([open]) > summary:visible').filter({ hasText: /^\s*More\b/i }).first();
            if (!(await input.isVisible()) && await more.isVisible()) await more.click();
            if (!(await input.isVisible())) {
              const control = p.locator('[data-insp-entry]:visible [data-insp-control$="/save-the-answer-as"] input').first();
              if (await control.count()) await reveal(control);
            }
          }
          await input.waitFor();
          const value = await input.inputValue(),
            edit = await input.isEditable(),
            unlock = await button(p, /^Unlock/).isVisible();
          const count = (await heading(p)).match(/Used in \d+ live funnels?/i)?.[0] ?? "";
          r.panel[name] = { value, edit, unlock, count };
          const locked = !off && (name !== "Blue" || state === "running" || shared);
          check(
            value === name.toLowerCase() &&
              edit !== locked &&
              unlock === locked &&
              (!locked || count === "Used in 1 live funnel"),
            name + " lock",
          );
          r.canvas[name] = await canvas(p, width);
        } catch (e) {
          check(false, name + " " + clean(e));
        }
      }
    };
  if (shared) {
    await step("Blue shared with another live quote", {
      "Create Start Add variant Stop at equal shares": firstStop,
      "visit and reopen Door Red Blue": inspect("stopped"),
    });
    return;
  }
  const title = p.locator("[data-quote-settings-title]:visible").first();
  const menu = async () => {
    const toggle = p.locator('.lg-editor-head summary[title="Settings"]:visible').first();
    if (!(await title.isVisible())) await toggle.click();
    await title.waitFor();
    return toggle;
  };
  await step("Lead quote Settings", {
    "Create Start Add variant Stop at equal shares": firstStop,
    "Settings Rename funnel Boat Save": async (r, check) => {
      await go(p, q.edit);
      const toggle = await menu();
      const status = await p
        .getByText(/^(active|live|published)$/i)
        .filter({ visible: true })
        .first()
        .boundingBox();
      const box = await toggle.boundingBox();
      r.panel = {
        title: await title.innerText(),
        role: await title.getAttribute("role"),
        gap: box && status && Math.round(Math.abs(status.y + status.height / 2 - box.y - box.height / 2)),
      };
      check(
        /Car & home/.test(r.panel.title) &&
          !/funnel/i.test(r.panel.title) &&
          r.panel.role === "heading" &&
          r.panel.gap != null &&
          r.panel.gap < 30,
        "Settings heading or position",
      );
      await p.locator("#lg-quote-rename").click();
      await p.locator('[data-insp-control="fn-board/name/name"] input:visible').fill("Boat");
      const from = p.sent.length;
      await p.locator("#lg-variant-save").click();
      await poll(async () => data().quote === "Boat", "name not stored", 15_000).catch((e) => check(false, e.message));
      await p.locator("#lg-variant-save:enabled").waitFor({ state: "attached" });
      r.save = writesSince(p, from);
      r.store = data();
      await menu();
      r.panel.now = await title.innerText();
      await go(p, q.edit);
      await menu();
      r.panel.reopened = await title.innerText();
      check(
        [r.panel.now, r.panel.reopened].every((x) => /Boat/.test(x) && !/funnel/i.test(x)),
        "Boat heading",
      );
    },
    "visit and open Door Red Blue after Stop": inspect("stopped"),
  });
  await step("A/B test and site link", {
    "Start A/B test": async (r, check) => {
      r.save = await ab(start);
      await place(p, q, "ab");
      r.panel = await p.locator("[data-ab-status]:visible").allInnerTexts();
      r.store = data();
      check(r.store.status === "running", "restart");
    },
    "visit and open three names": inspect("running"),
    "Stop A/B test Deactivate cars Turn off": async (r, check) => {
      r.save = await ab(stop);
      await place(p, q, "activation");
      const from = p.sent.length;
      const site = p.locator('[data-site-id="cars"]:visible').first();
      const summary = site.locator("summary").first();
      if ((await summary.isVisible()) && !(await site.locator("[data-deactivate]").isVisible())) await summary.click();
      await site.locator("[data-deactivate]").click();
      await afterSave(p, () => press(p, "Turn off"));
      await poll(async () => !data().on, "site still on", 15_000);
      r.save.push(...writesSince(p, from));
      r.store = data();
      await place(p, q, "activation");
      r.panel = await site.locator("[data-site-state]").allInnerTexts();
      check(!r.store.on, "deactivate");
    },
    "visit and reopen names with link off": inspect("off"),
  });
}

const tasks = {
  "T38.1": "Surname pattern",
  "T38.2": "Currency decimals",
  "T38.3": "Funnel source",
  "T38.4": "First name and auction order",
  "T39.1": "Test links and Flow",
  "T39.2": "Pop-up usage and activities",
  "T39.3": "Videos and hidden parts",
  "T39.4": "Quote Settings and live locks",
};
async function operate(task: string, width: Width, step: Step, shared = false) {
  if (task.startsWith("T38.")) return shop(task, width, step);
  {
    const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
    try {
      const p = await tab(s, width);
      if (task === "T39.1") await flow(s, p, width, step);
      else if (task === "T39.2") await usage(s, p, width, step);
      else if (task === "T39.3") await films(s, p, width, step);
      else await locks(s, p, width, step, shared);
    } finally {
      await s.close();
    }
  }
}
for (const width of [390, 1280] as const)
  for (const [task, name] of Object.entries(tasks)) {
    const title = ["HAND", task.split(".")[0], width, task, name].join(" ");
    if (task === "T38.4") {
      for (const rulesOnly of [false, true])
        it(title + (rulesOnly ? " rules" : " answers"), () =>
          walk(task, width, (step) => shop(task, width, step, rulesOnly)), 150_000);
    } else if (task === "T39.4") {
      for (const shared of [false, true])
        it(title + (shared ? " shared" : " alone"), () => walk(task, width, (step) => operate(task, width, step, shared)), 150_000);
    } else it(title, () => walk(task, width, (step) => operate(task, width, step)), task === "T38.4" || task.startsWith("T39.") ? 150_000 : 200_000);
  }
