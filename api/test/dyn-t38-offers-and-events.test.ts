import { planChoice } from "./helpers/event-plan-choice";
// Mutation guide for 1f9698ac4. Change one line per run and restore it.
// Paths under src/admin/leadgen unless prefixed by D (src/public/leadgen/dynamic).
// T38.1 ui-payload-builder.ts
//   1 L615 remove that option.
//   2 L4001 store 'digits' in place of the chosen value.
//   3 L3679 select 'none' when filling the editor from the saved node.
//   4 L3161 show the lowercased output.
//   5 L3088 skip the rejection.
//   6 L4916 skip verifyAfterLostResponse in the catch.
// T38.2
//   1 D/l8/resolve.ts:229 ignore rate.decimals.
//   2 D/l10/server/flows.ts:104 replace priceId with an unknown price.
//   3 dynamic/l8/ui-offer-settings.ts:108 omit disabled.
//   4 dynamic/l8/ui-offer-script.ts:563 omit decimals from the submitted rate.
//   5 dynamic/l8/ui-offer-script.ts:850 bypass reportValidity().
// T38.3
//   1 dynamic/l8/ui-offer-script.ts:400 keep the note hidden.
//   2 dynamic/l8/ui-offer-settings.ts:116 hide the server-rendered note.
//   3 D/l10/server/labels.ts:81 use checkout[key] even for funnel_source.
//   4 D/l10/server/labels.ts:115 remove the guard against overwriting system keys.
//   5 D/l10/server/flows.ts:54 force 'joinv4'.
//   6 D/l10/client/common.ts:193 send 'other' in place of 'join'.
// T38.4
//   1 dynamic/l11/plan-script.ts:652 set the variable source to fixed text.
//   2 D/l1/client/resolve.ts:78 use the last recorded field instead of primary for Name.
//   3 D/l11/shared/presets.ts:235 give every greeting the same insert_id.
//   4 auctions-handlers.ts:1920 enforce only on edit.
//   5 ui-auctions.ts:3031 omit the button lock.
//   6 auctions-handlers.ts:1920 enforce only on create.
//   7 auctions-handlers.ts:1920 remove the unchanged-priority exception.
//
// T38. No listener. Chromium requests go to the real routers. Outbound fetch
// terminates at a fresh card company or the recording event receiver.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { chromium, type Browser, type Page, type Locator } from "playwright";
import worker from "../src/index";
import admin from "../src/admin/router";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { PriceSide, PLAN, THANKS } from "./helpers/t07-checkout";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { reads, readsFirst } from "./helpers/reads-first";

type Row = Record<string, any>;
const editor = "https://editor.invalid/admin/leadgen", site = "https://walk.example";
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
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if (await tab.count()) {
    const label = await tab.getAttribute("data-insp-tab");
    const button = page.locator('[data-insp-tab-btn="' + label + '"]:visible');
    if (await button.getAttribute("aria-selected") !== "true") await button.click();
  }
  const groups = control.locator("xpath=ancestor::details");
  for (const group of await groups.all()) {
    if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor({ state: "visible" });
  return control;
}
let browser: Browser, page: Page, db: SqliteDb, bindings: ReturnType<typeof env>, quote: Row;
let country: string, side: Cards, greetings: Row[], lose: boolean, hold: Promise<void> | undefined;
type Exchange = { method: string; path: string; body: string; status?: number };
let log: Exchange[];
const writes = (path: RegExp) => log.filter(r => !["GET", "HEAD"].includes(r.method) && path.test(r.path));

class Cards extends PriceSide {
  sent: { path: string; form: URLSearchParams; id: string }[] = [];
  purchase?: { customers: string; subscriptions: string; payment_intents: string };
  constructor() {
    super([{ appId: "100000000000000000000001", ref: "price_fixture4", introRef: "unused", weeks: 4, name: PLAN, price: { regular: 2499 } }]);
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
  const ctx = { waitUntil(task: Promise<unknown>) { jobs.push(task); }, passThroughOnException() {}, props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  return { ctx: ctx as never, jobs };
}
async function api(method: string, path: string, data?: Row): Promise<Row> {
  const { ctx, jobs } = execution();
  const r = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" },
    body: JSON.stringify(data) }, bindings, ctx);
  await Promise.all(jobs);
  const body = await r.text();
  if (!r.ok) throw Error(path + " " + r.status + " " + body.slice(0, 500));
  return body ? JSON.parse(body) : {};
}

async function windowFor(adminPage: boolean) {
  const context = await browser.newContext({
    viewport: { width: adminPage ? 1280 : 390, height: 900 }, locale: "en-US", serviceWorkers: "block",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + browser.version() + " Safari/537.36",
  });
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  p.on("dialog", d => d.accept());
  await p.exposeFunction("cards", (op: "read" | "pay", secret: string) => side.browser(op, secret, false));
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
    if (!adminPage && req.resourceType() === "script" && url.hostname.startsWith("js.stripe.")) return route.fulfill({ contentType: "application/javascript", body: stripeScript });
    if (url.origin !== (adminPage ? new URL(editor).origin : site)) return route.abort();
    const method = req.method(), body = req.postData();
    const record: Exchange = { path, method, body: body ?? "" };
    log.push(record);
    const headers = new Headers(await req.allHeaders());
    headers.set("CF-Connecting-IP", "192.0.2.38");
    const { ctx, jobs } = execution();
    const request = new Request(url, { method, headers, body });
    Object.defineProperty(request, "cf", { value: country === "US" ? { country, regionCode: "NY", region: "New York" } : { country } });
    const reply = path === "/api/admin/conversions/double-count-check" ? Response.json({ warnings: [] })
      : adminPage ? await admin.request(path, { method, headers, body }, bindings, ctx)
      : await worker.fetch(request as never, bindings as never, ctx);
    await Promise.all(jobs);
    record.status = reply.status;
    if (lose && method === "POST" && path.endsWith("/payload-schemas") && reply.ok) {
      lose = false;
      return route.abort("connectionreset");
    }
    if (hold && method === "POST" && path.endsWith("/rules")) await hold;
    const out = new Headers(reply.headers);
    out.delete("content-security-policy");
    const cookies = reply.headers.getSetCookie();
    const responseHeaders = Object.fromEntries(out);
    if (cookies.length) responseHeaders["set-cookie"] = cookies.join("\n");
    await route.fulfill({ status: reply.status, headers: responseHeaders, body: Buffer.from(await reply.arrayBuffer()) });
  });
  return p;
}

beforeAll(async () => { browser = await chromium.launch(); }, 15000);
afterAll(async () => { await browser?.close(); });
beforeEach(async () => {
  db = createDb();
  const store = new Map<string, string>();
  const get = async (k: string, opts?: string | { type?: string }) => {
    const v = store.get(k);
    return v == null ? null : (typeof opts === "string" ? opts : opts?.type) === "json" ? JSON.parse(v) : v;
  };
  bindings = Object.assign(env(db), { LEADGEN_CONFIG_SIGNING_KEY: "local-fixture", CLOUDFLARE_CF_FETCH_ENABLED: "false",
    CACHE: { get, getWithMetadata: async (k: string) => ({ value: await get(k), metadata: null }),
      put: async (k: string, v: string) => { store.set(k, String(v)); }, delete: async (k: string) => { store.delete(k); },
      list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } });
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    const s = prepare(sql);
    if (/^\s*SELECT/i.test(sql)) s.run = s.all.bind(s);
    return s;
  };
  country = "US"; log = []; greetings = []; side = new Cards(); lose = false; hold = undefined;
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
});
afterEach(async () => {
  for (const context of browser.contexts()) await context.close();
  vi.unstubAllGlobals();
  db.close();
});

async function open(path: string) {
  // The same address with a # is no new page for Chromium, so it is loaded again.
  const res = await page.goto(editor + path) ?? await page.reload();
  expect(res?.status(), path).toBe(200);
}
async function save(button: string, path: RegExp) {
  const [response] = await Promise.all([page.waitForResponse(r => r.request().method() !== "GET" && path.test(r.url())), click(page, button)]);
  expect(response.ok(), await response.text()).toBe(true);
}
async function lead(dynamic: boolean) {
  return api("POST", "/offers", { offer_name: "Walk", provider: "Walk", activity: "quote_funnel", vertical: "life",
    conversion_tracking_method: "s2s_postback", placements: ["default"], calls_provider_api: dynamic,
    cap_enabled: false, offer_type: "cpc", ...(dynamic ? { bid_source: "response" } : { bid_source: "static", static_bid_value: 5 }) });
}

vi.setConfig({ testTimeout: 60_000 }); // each case opens Chromium pages
describe("T38.1 surname", () => {
  let path: string;
  const pattern = () => field(page, "Free text pattern preset");
  async function reopen() {
    await open(path);
    await page.locator('[data-insp-tab-btn="What it sends"]').click();
    await page.locator('[data-pb-select="surname"]').click();
    await reveal(pattern());
    expect(await selected(pattern())).toBe(letters);
  }
  beforeEach(async () => {
    const offer = await lead(true);
    path = "/offers/" + offer.id + "/edit";
    await open(path);
    await page.locator('[data-insp-tab-btn="What it sends"]').click();
    await page.locator("#lg-pb-add-field").click();
    await (await reveal(field(page, "Field name"))).fill("surname");
    await field(page, "Field name").blur();
    expect(await field(page, "Field type").inputValue()).toBe("string");
    expect(await field(page, "Field value source").inputValue()).toBe("answer");
    await page.locator('[data-pb-field="required"]').uncheck();
    await page.locator('[data-pb-field="free_text"]').check();
    expect(await field(page, "Free text max length").inputValue()).toBe("");
    expect(await field(page, "Output format").inputValue()).toBe("");
  });
  // T327: the pattern of a picked field stands in its closed fold "More".
  const choose = async () => (await reveal(pattern())).selectOption({ label: letters });
  it("1 offers the named preset", async () => {
    await (await reveal(pattern())).click();
    await page.keyboard.press("Escape");
    expect(await pattern().locator("option").allTextContents()).toContain(letters);
  });
  async function version(n: number, lost = false) {
    lose = lost;
    if (lost) await click(page, "Save a new version");
    else await save("Save a new version", /payload-schemas/);
    // T356: the version line reads "Version N".
    await page.locator("#lg-payload-meta").filter({ hasText: new RegExp("^\\s*Version " + n + "\\s*$") }).waitFor();
    expect(await page.locator('[data-pb-select="surname"]').count()).toBe(1);
    expect(lose).toBe(false);
    const posted = writes(/payload-schemas/);
    expect(posted).toHaveLength(n);
    expect(posted.at(-1)?.status).toBeLessThan(300);
    const sent = JSON.parse(posted.at(-1)!.body).schema_json.root.children;
    expect(sent).toMatchObject([{ name: "surname", free_text_pattern: "letters_hyphen_apostrophe" }]);
    // The builder's own help says "does not match the pattern is INVALID at runtime"; only a message about the save counts.
    expect((await page.locator("body").innerText()).split("\n").filter(line => /invalid pattern|pattern is invalid/i.test(line) && !/INVALID at runtime/.test(line))).toEqual([]);
  }
  it("2 saves a new version in use", async () => { await choose(); await version(1); });
  it("3 saves again unchanged and reopens with the same preset", async () => {
    await choose(); await version(1); await reopen(); await version(2); await reopen();
  });
  for (const [row, examples] of [[4, ["Anne-Marie", "O'Neil", "D’Arcy", "Mary Ann"]], [5, ["Anne--Marie", "O’-Neil", "Ann2", "Ann,Lee", "Éva"]]] as const) {
    it(row + " previews each value locally", async () => {
      await choose();
      const start = log.length;
      for (const value of examples) {
        await (await reveal(field(page, "Sample input value"))).fill(value);
        const text = await page.locator("[data-pb-outputformat-preview]").innerText();
        if (row === 4) expect(text).toBe(value + " → " + JSON.stringify(value));
        else { expect(text, value).toContain("invalid"); expect(text, value).toContain("field omitted"); }
      }
      expect(log.slice(start).filter(x => x.method !== "GET")).toEqual([]);
    });
  }
  it("6 recovers the version after a lost reply", async () => {
    await choose(); const start = log.length; await version(1, true);
    const afterPost = log.slice(start).findIndex(x => x.method === "POST" && x.path.endsWith("/payload-schemas"));
    // T312 checks the newest schema on the same offer after the reply is lost.
    const postedPath = log[start + afterPost]!.path;
    expect(log.slice(start + afterPost + 1).some(x => x.method === "GET" && x.path === postedPath && x.status === 200)).toBe(true);
    await reopen();
  });
});

async function screen(name: string, components: Row[]) {
  return api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components } });
}
const words = (text: string) => ({ type: "TextBlock", question_id: "message", props: { role: "body", text } });
async function publish(screens: Row[], names = false) {
  const first = await screen("About you", [
    ...(names ? [{ type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"] } }] : []),
    { type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } },
    { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
  ]);
  const funnel = quote.funnels[0];
  await api("PUT", "/variants/" + funnel.variants[0].public_id, { sections: screens.map(({ id }, position) => ({ section_id: id, position })) });
  await api("PUT", "/quotes/" + quote.public_id + "/shared-page", { name: "First", sections: [{ section_id: first.id, position: 0 }] });
  if (names) await api("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: { version: 1, template: "centered", back: { position: "beside_progress" } } });
  db.prepare("INSERT INTO leadgen_site_quotes (site_id,quote_id,enabled,slug) VALUES ('walk',?,1,'join')").run(quote.id);
}
async function visitor(test: boolean) {
  const p = await windowFor(false);
  await readsFirst(p);
  const token = test ? await mintTestToken((await testVisitSecret(bindings))!, quote.id, { test: true }, Math.floor(Date.now() / 1000)) : "";
  await p.goto(site + "/lg/join" + (test ? "?lg_test=" + encodeURIComponent(token) : ""));
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  await p.locator("input[type=email]:visible").fill(email());
  return p;
}
async function product() {
  const interval = { unit: "week", count: 4 };
  const { id } = await api("POST", "/dyn/l8/offers", { name: "Walk", provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: PLAN, kind: "subscription", addon: false, regular_cents: 2499, interval, period: interval, provider_ref: "price_fixture4", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: {} }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  for (const [kind, prefix] of [["secret", "sk"], ["publishable", "pk"]] as const) {
    await vaultPut(bindings.DB, bindings, { kind: "product_offer", id }, "stripe_" + kind + "_key", [prefix, "test", "fixture"].join("_"));
  }
  const doc = await api("GET", "/dyn/l8/offers/" + id);
  await publish([await screen("Checkout", [{ type: "Checkout", question_id: "checkout", props: { source: { offer: id }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: doc.products[0].key } }]),
    await screen("Thank you", [words(THANKS)])]);
  await open("/dyn/l8/offers/" + id);
}
const offerRoute = /\/dyn\/l8\/offers\//;
async function saveHost(path: RegExp) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PUT" && path.test(r.url())),
    page.locator("[data-insp-host-save]:visible").click(),
  ]);
  // The text of a good reply isn't needed, and after the event plan's save Chromium never hands it over.
  expect(response.ok(), response.ok() ? "" : await response.text()).toBe(true);
}
async function saveProduct() { await saveHost(offerRoute); await page.reload(); }
async function checkout(price?: string, pay = true) {
  side = new Cards();
  const since = log.length;
  const p = await visitor(true);
  await click(p, "Continue");
  await p.getByText("Test card").waitFor();
  const button = p.locator(".lg-dyn-pay-submit:visible");
  await button.waitFor();
  if (price) {
    const card = p.locator("[data-l9-plan]:visible");
    const total = p.locator("[data-l9-total]:visible");
    expect.soft(await card.innerText()).toContain(PLAN);
    expect.soft(await total.innerText()).toContain("Total today");
    expect.soft(await button.innerText()).toMatch(/pay/i);
    const amount = price === "USD" ? /\$24\.99(?!\d)/ : new RegExp("(?:KWD\\s*" + price.replace(".", "\\.") + "(?![\\d.])|(?<![\\d.])" + price.replace(".", "\\.") + "\\s*KWD)");
    for (const part of [card, total, button]) expect.soft(await part.innerText()).toMatch(amount);
    if (price !== "USD") {
      const charge = p.locator(".lg-dyn-pay-charge:visible:has(+ .lg-dyn-pay-submit)");
      expect.soft(await charge.allInnerTexts()).toEqual([expect.stringMatching(/\$24\.99\s*USD/)]);
    }
  }
  if (pay) {
    await button.click();
    await p.getByText(THANKS).waitFor();
  }
  await p.context().close();
  return { charges: side.charges.slice(), posted: log.slice(since).filter(x => x.method === "POST") };
}

describe("T38.2 decimals", () => {
  const decimals = () => field(page, "Decimals");
  async function rate(code: string, value: string) {
    await field(page, "Currency").fill(code);
    await field(page, "Rate").fill(value);
  }
  async function change(value: string) {
    await decimals().fill(value);
    await saveProduct();
    await reveal(decimals());
    expect(await decimals().inputValue()).toBe(value);
  }
  async function addRate() {
    country = "KW";
    await product();
    // The three choices are drawn as one bar; its radio buttons themselves are hidden, a person presses the words.
    await (await reveal(page.locator('label:has(input[name="show_prices"][value="visitor"])'))).click();
    expect(await field(page, "Visitor's currency").isChecked()).toBe(true);
    await click(page, "Add rate");
    await field(page, "Country").fill("KW");
    await rate("KWD", "0.31");
  }
  // One run of the six purchases supplies both rows. Running just row 2
  // also drives all six visits. Keep only the charge observations.
  let receipts: Awaited<ReturnType<typeof checkout>>["charges"][] | undefined;
  async function buySix() {
    await addRate();
    const all = [];
    for (const [digits, price] of [["0", "8"], ["1", "7.7"], ["2", "7.75"], ["3", "7.747"], ["4", "7.7469"], ["", "7.747"]] as const) {
      await change(digits);
      all.push((await checkout(price)).charges);
    }
    return all;
  }
  it("1 shows the exact price in all three places before paying", async () => {
    receipts = await buySix();
  }, 60000);
  it("2 charges USD once per visit regardless of display precision", async () => {
    const actual = receipts ?? await buySix();
    expect(actual).toEqual(Array.from({ length: 6 }, () => [{ way: "card", cents: 2499, currency: "usd" }]));
  }, 60000);
  async function dollars() { await addRate(); await change("4"); await rate("USD", "1"); await saveProduct(); }
  it("3 keeps but disables the choice for USD and explains why", async () => {
    await dollars();
    await reveal(decimals());
    expect(await decimals().inputValue()).toBe("4");
    expect(await decimals().isDisabled()).toBe(true);
    expect(await page.locator("[data-l8-own-currency]:visible").innerText()).toContain("currency you charge in");
    await checkout("USD", false);
  });
  it("4 restores editable precision when switching back", async () => {
    await dollars(); await reveal(decimals()); await rate("KWD", "0.31"); await saveProduct();
    await reveal(decimals());
    expect(await decimals().inputValue()).toBe("4");
    expect(await decimals().isEditable()).toBe(true);
    await checkout("7.7469", false);
  });
  it.each(["-1", "5", "1.5"])("5 refuses %s locally", async bad => {
    await addRate();
    await change("4");
    const count = writes(offerRoute).length;
    await decimals().fill(bad);
    await page.locator("[data-insp-host-save]").click();
    // The page itself stops the Save: the box has the focus, and its line stands on the page.
    await expect.poll(() => decimals().evaluate((el: Row) => el === el.ownerDocument.activeElement)).toBe(true);
    const line = "Decimals: enter a whole number from 0 to 4.";
    await page.getByText(line, { exact: true }).filter({ visible: true }).first().waitFor();
    await page.locator("[data-insp-host-status]").filter({ hasText: line }).waitFor();
    expect(await decimals().inputValue()).toBe(bad);
    await page.reload();
    await reveal(decimals());
    expect(await decimals().inputValue()).toBe("4");
    expect(writes(offerRoute)).toHaveLength(count);
  });
});

describe("T38.3 funnel_source", () => {
  const purchase = () => page.locator("[data-l8-label]");
  const plan = () => page.locator("[data-l8-product-label]");
  const fixed = () => field(page, "Static label value");
  const add = async (kind: string) => (await reveal(page.locator('[data-l8-action="add-' + kind + '"]'))).click();
  beforeEach(async () => {
    await product();
    await add("static-label");
    await field(page, "Static label name").fill(source);
    await fixed().fill("joinv4");
    await add("label");
    await purchase().getByLabel("Value from").selectOption({ label: "Fixed text" });
    await purchase().getByLabel("Value", { exact: true }).fill("north");
    for (const target of ["Customer", "Subscription", "Payment"]) await purchase().getByLabel(target).check();
    await add("product-label");
    await plan().getByLabel("Value", { exact: true }).fill("south");
    for (const row of [purchase(), plan()]) {
      const box = await reveal(row.getByLabel("Label name"));
      expect(await box.inputValue()).toBe("");
      await box.fill(source);
    }
  });
  async function notes() {
    for (const [row, value] of [[purchase(), "north"], [plan(), "south"]] as const) {
      const box = await reveal(row.getByLabel("Label name"));
      expect(await box.inputValue()).toBe(source);
      expect(await row.getByLabel("Value", { exact: true }).inputValue()).toBe(value);
      expect(await row.locator("[data-l8-label-note]:visible").innerText()).toBe(note);
    }
  }
  it("1 explains both names as typed", notes);
  it("2 keeps the three labels and the two notes", async () => {
    await saveProduct(); await notes();
    await reveal(fixed());
    expect(await field(page, "Static label name").inputValue()).toBe(source);
    expect(await fixed().inputValue()).toBe("joinv4");
  });
  for (const [row, want] of [[3, "joinv4"], [4, "joinv4"], [5, "harbour"], [6, "join"]] as const) {
    it(row + " sends only " + want + " to all three objects", async () => {
      await saveProduct();
      if (row === 4) await (await reveal(purchase().getByText("Remove label"))).click();
      if (row === 5 || row === 6) await reveal(fixed());
      if (row === 5) await fixed().fill(want);
      if (row === 6) await click(page, "Remove static label");
      if (row !== 3) await saveProduct();
      expect(await plan().getByLabel("Label name").inputValue()).toBe(source);
      expect(await plan().getByLabel("Value", { exact: true }).inputValue()).toBe("south");
      if (row === 4) expect(await purchase().count()).toBe(0);
      else {
        expect(await purchase().getByLabel("Label name").inputValue()).toBe(source);
        expect(await purchase().getByLabel("Value", { exact: true }).inputValue()).toBe("north");
      }
      if (row === 6) expect(await fixed().count()).toBe(0);
      else expect(await fixed().inputValue()).toBe(want);
      const { charges, posted } = await checkout();
      expect(charges).toEqual([{ way: "card", cents: 2499, currency: "usd" }]);
      const intent = posted.filter(r => r.path.endsWith("/pay/stripe/intent"));
      expect(intent.length).toBeGreaterThan(0);
      for (const r of intent) expect(JSON.parse(r.body).labels.funnel_source).toBe("join");
      for (const r of posted) expect(r.body).not.toMatch(/"(?:north|south|joinv4|harbour)"/);
      expect(side.purchase).toBeDefined();
      for (const [object, id] of Object.entries(side.purchase!)) {
        const values = side.sent.filter(x => x.id === id && x.path.startsWith("/v1/" + object))
          .flatMap(x => x.form.getAll("metadata[funnel_source]"));
        expect([...new Set(values)], object).toEqual([want]);
      }
    });
  }
});

describe("T38.4 event properties", () => {
  const dialog = () => page.locator("[data-l11-cell][open]");
  async function edit() {
    await open("/quotes/" + quote.id + "/edit?screen=scr-event-plan#tab=dyn-connectors");
    const plan = page.locator('[data-insp-screen="scr-event-plan"]:visible');
    await plan.waitFor();
    if (await plan.getAttribute("aria-pressed") !== "true") await plan.click();
    const entry = page.locator('[data-insp-entry="scr-event-plan"]:visible');
    await entry.locator('[data-l11-cell-key="hello"]:visible').click();
    await dialog().waitFor();
  }
  async function pick() {
    const welcome = await screen("Welcome", [words("Welcome")]);
    await publish([welcome], true);
    const id = crypto.randomUUID(), path = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
    const { revision } = await api("GET", path);
    await api("PUT", path, { revision, v: 1, connectors: [{ kind: "web", name: "Amplitude", id, preset: "amplitude",
        web: { url: "https://amplitude.example/events", method: "POST", headers: [], body: "json" } }],
      plan: [{ moment: "screen_seen", cells: [{ key: "hello", connector_id: id, op: "event", event: "greeting", fields: [],
        rules: { screens: [welcome.public_id] } }] }] });
    await vaultPut(bindings.DB, bindings, { kind: "connector", id }, "api_key", "local-fixture");
    await edit();
    expect(await dialog().locator('[name="event"]').inputValue()).toBe("greeting");
    expect(await dialog().locator('[name="how_often"]').inputValue()).toBe("always");
    expect(await dialog().locator('[name="amplitude_op"]').inputValue()).toBe("event");
    await dialog().locator("[data-l11-add-field]").click();
    await dialog().locator('[name="field_name"]').fill("given");
    await dialog().locator("[data-l11-cell-field] summary").click();
    await planChoice(dialog(), "group", "Event field");
    await planChoice(dialog(), "source_kind", "Variable");
    expect(await dialog().locator('[name="change"]').inputValue()).toBe("none");
    await dialog().locator("[data-dyn-var-target]").click();
    const options = page.locator("#lg-dyn-var-picker [data-dyn-var-list] fieldset")
      .filter({ has: page.getByText("Answers", { exact: true }) }).locator("button");
    await options.first().waitFor();
    const labels = await options.evaluateAll(nodes => nodes.map((n: Row) => n.firstChild.textContent.split(" · ")[0].trim()));
    const choice = labels.includes("First name") ? "First name" : "About you";
    if (choice === "About you") console.info("First name absent in Answers. Picking About you.", labels);
    expect(labels, "Name choices").toContain(choice);
    await options.nth(labels.indexOf(choice)).click();
    const spans = () => dialog().locator('[name="variable"]').getAttribute("data-dyn-spans");
    const picked = await spans();
    expect(picked).toContain("answer:");
    await dialog().locator("[data-l11-apply-cell]").click();
    await saveHost(/\/connectors$/);
    return { choice, picked };
  }
  it("1 saves and reopens the chosen variable", async () => {
    const { choice, picked } = await pick();
    await edit();
    expect(await dialog().locator('[name="field_name"]').inputValue()).toBe("given");
    expect(JSON.parse((await dialog().locator('[name="variable"]').getAttribute("data-dyn-spans"))!)).toEqual(JSON.parse(picked!));
    await dialog().locator('[aria-label="Inserted variables"]').getByText(choice, { exact: true }).filter({ visible: true }).first().waitFor();
  });
  for (const row of [2, 3]) it(row + " sends just the current first name on Welcome", async () => {
    await pick();
    const p = await visitor(false);
    expect(greetings).toEqual([]);
    const boxes = p.locator("input[data-name-field]:visible");
    await boxes.nth(0).fill("Ann"); await boxes.nth(1).fill("Lee");
    const ids = new Set<string>();
    for (const name of row === 2 ? ["Ann"] : ["Ann", "May"]) {
      if (name === "May") {
        await p.locator("[data-lg-back]:visible").first().click();
        await boxes.first().fill(name);
      }
      await reads(p);
      await click(p, "Continue");
      await p.getByText("Welcome", { exact: true }).first().waitFor();
      await expect.poll(() => greetings.some(g => !ids.has(g.insert_id)), { timeout: 5000 }).toBe(true);
      const next = greetings.filter(g => !ids.has(g.insert_id));
      expect(new Set(next.map(g => g.insert_id)).size).toBe(1);
      expect(next[0]!.insert_id).toBeTruthy();
      for (const event of next) expect(event.event_properties.given).toBe(name);
      ids.add(next[0]!.insert_id);
    }
  });
});

describe("T38.4 company rule", () => {
  let path: string, share: string;
  const order = () => page.locator("#lg-r-priority");
  const rules = async () => {
    const all = await api("GET", path + "/rules?share=" + share);
    return (all.items ?? all.rules) as Row[];
  };
  const changes = () => db.prepare("SELECT operation FROM rule_writes ORDER BY rowid").all().map(row => (row as Row).operation);
  async function reopen() {
    await open(path.replace("/auctions/", "/auction/") + "/edit");
    await (await reveal(page.locator("[data-bucket-edit]"))).click();
    await (await reveal(page.locator("#lg-bk-form [data-bk-share-open]"))).click();
    await page.waitForURL(url => url.searchParams.get("share") === share);
    await reveal(page.locator("#lg-a-share-add-rule"));
  }
  beforeEach(async () => {
    const offer = await lead(false);
    const placement = (await api("GET", "/offers/" + offer.id)).placements[0].id;
    const auction = await api("POST", "/auctions", { auction_name: "Walk", quote_id: quote.id, auction_type: "static" });
    path = "/auctions/" + auction.public_id;
    await api("PUT", path + "/offers", { offers: [{ offer_placement_id: placement }] });
    share = (await api("GET", path + "/buckets")).items[0].shares[0].public_id;
    db.prepare("CREATE TEMP TABLE rule_writes(operation TEXT)").run();
    for (const operation of ["INSERT", "UPDATE", "DELETE"]) {
      db.prepare("CREATE TEMP TRIGGER count_rule_" + operation + " AFTER " + operation +
        " ON leadgen_auction_rules BEGIN INSERT INTO rule_writes VALUES ('" + operation + "'); END").run();
    }
    await reopen();
    await click(page, "+ Add a rule");
    await reveal(page.locator("#lg-r-priority"));
    await page.locator('[data-chips-for="lg-r-level"] [data-insp-option="carrier"]').click();
    await page.locator('[data-chips-for="lg-r-action"] [data-insp-option="exclude"]').click();
    await page.locator("#lg-r-company-input").fill("Acme"); await page.locator("#lg-r-company-input").press("Enter");
    await page.locator("#lg-r-from-offer").selectOption({ label: "Any offer" });
    await page.locator("#lg-r-enabled").uncheck();
  });
  async function rejected(value: string, button: string) {
    const before = changes();
    await order().fill(value);
    const [reply] = await Promise.all([page.waitForResponse(r => r.url().includes("/rules") && r.request().method() !== "GET"), click(page, button)]);
    expect(reply.status()).toBeGreaterThanOrEqual(400);
    expect(reply.status()).toBeLessThan(500);
    expect(await reply.text()).toContain(refusal);
    await page.locator("#lg-a-rule-msg").filter({ hasText: refusal }).waitFor();
    expect(await order().inputValue()).toBe(value);
    expect(changes()).toEqual(before);
  }
  it.each(["0", "-1"])("4 refuses new order %s", async value => {
    await rejected(value, "Add rule");
    expect(await rules()).toEqual([]);
  });
  async function create() {
    await order().fill("1");
    await Promise.all([page.waitForEvent("load"), page.locator("#lg-a-rule-add").click()]);
    await (await reveal(page.locator("[data-edit-rule]"))).click();
    await reveal(order());
    expect(await order().inputValue()).toBe("1");
  }
  it("5 submits only once during a slow reply", async () => {
    await order().fill("1");
    let release!: () => void;
    hold = new Promise<void>(resolve => { release = resolve; });
    const button = page.getByRole("button", { name: "Add rule", exact: true });
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    await Promise.all([page.waitForEvent("load"), (async () => {
      try {
        await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 40 });
        await expect.poll(() => writes(/\/rules/).some(x => x.status)).toBe(true);
      } finally { release(); }
    })()]);
    expect(writes(/\/rules/)).toHaveLength(1);
    expect(changes()).toEqual(["INSERT"]);
    expect(await rules()).toMatchObject([{ priority: 1 }]);
    await (await reveal(page.locator("[data-edit-rule]"))).click();
    await reveal(order());
    expect(await order().inputValue()).toBe("1");
  });
  it.each(["0", "-1"])("6 refuses changed order %s", async value => {
    await create();
    await rejected(value, "Save changes");
    await reopen();
    await (await reveal(page.locator("[data-edit-rule]"))).click();
    await reveal(order());
    expect(await order().inputValue()).toBe("1");
  });
  it("7 preserves an old negative order only while unchanged", async () => {
    await create();
    db.prepare("UPDATE leadgen_auction_rules SET priority=-5 WHERE public_id=?").run((await rules())[0]!.public_id);
    await reopen();
    await (await reveal(page.locator("[data-edit-rule]"))).click();
    await reveal(order());
    expect(await order().inputValue()).toBe("-5");
    await page.locator("#lg-r-enabled").check();
    await Promise.all([page.waitForEvent("load"), page.locator("#lg-a-rule-add").click()]);
    await (await reveal(page.locator("[data-edit-rule]"))).click();
    await reveal(order());
    expect(changes()).toEqual(["INSERT", "UPDATE", "UPDATE"]); // includes the fixture downgrade
    expect(await page.locator("#lg-r-enabled").isChecked()).toBe(true);
    expect(await order().inputValue()).toBe("-5");
    await rejected("-4", "Save changes");
    expect(await rules()).toMatchObject([{ priority: -5 }]);
  });
});
