// T80 supplies real Studio, Play and visitor sessions for the T5 and L9 components.
import { row } from "./helpers/dyn-t480-rows";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { openParents } from "./helpers/part-style";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page, type Locator, type FrameLocator } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import worker from "../src/index";
import { vaultPut } from "../src/leadgen/dyn-vault";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
import { cardScript, memoryKv, READER } from "./helpers/t07-checkout";
import { Side } from "./helpers/t20-shop";
import { openPlace } from "./helpers/quote-tabs";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
type View = Page | FrameLocator;
const host = "oak.t80.test", tree = "tree.svg";
const catalogue = [
  { name: "Short", cents: 2499, weeks: 4 }, { name: "Long", cents: 7790, weeks: 12 },
  { name: "Reset Bundle", cents: 3000, weeks: 0 }, { name: "Sleep Reset", cents: 2400, weeks: 0 },
  { name: "Belly Reset", cents: 2400, weeks: 0 },
].map((p, i) => ({ ...p, price: { regular: p.cents }, appId: String(i + 1), ref: "price_oak" + i, introRef: "price_unused" + i }));
const layers = ["Stripes", "Sparkles", "Plain"] as const;
type Pattern = typeof layers[number];
const tip = "Send tips", line = "Pick a plan";
const reader = (width: number) => ({ viewport: { width, height: 940 }, locale: "en-US", userAgent: READER });
let browser: Browser, serial = 0;
beforeAll(async () => {
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.t80.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.t80.test"] });
});
afterAll(async () => { await browser?.close(); });

async function open(width: number, scratch: boolean, target?: Pattern) {
  const db = createDb(), bindings = Object.assign(env(db), { CACHE: memoryKv(), CLOUDFLARE_CF_FETCH_ENABLED: "false",
    LEADGEN_OFFER_TOKEN_KEY: crypto.randomUUID(), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() });
  db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES (?,?,'image/svg+xml')").run(tree, tree);
  addSite(db, "oak", "Oak", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('oak', ?, 'active')").run(host);
  const side = new Side(catalogue);
  let chargeStart = 0;
  const charges = () => side.cardCompany.charges.slice(chargeStart);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const res = await side.answer(req);
    if (!new URL(req.url).pathname.startsWith("/v1/prices/") || !res.ok) return res;
    const data = await res.json() as Obj;
    return catalogue.slice(2).some(p => p.ref === data.id) ? Response.json({ ...data, type: "one_time", recurring: null }) : Response.json(data);
  });
  const tasks = new Set<Promise<unknown>>();
  const ctx = { waitUntil(p: Promise<unknown>) { tasks.add(p); }, props: {}, passThroughOnException() {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } };
  async function api(method: string, path: string, data?: unknown): Promise<Obj> {
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data) }, bindings, ctx as never);
    const raw = await res.text();
    if (!res.ok) throw Error(method + " " + path + " " + res.status + " " + raw.slice(0, 1000));
    return raw ? JSON.parse(raw) : {};
  }
  const sections: Record<string, Obj> = {};
  async function screen(name: string, text: string, ...parts: Obj[]) {
    const id = name.toLowerCase();
    sections[name] = await api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
      status: "active", continue_mode: "button", content_json: { components: [
        { type: "TextBlock", question_id: id + "_words", props: { role: "body", text } }, ...parts,
        { type: "ContinueButton", question_id: id + "_next", props: { label: "Continue" } },
      ] } });
  }
  const question = (type: string, key: string, answer_type: string, props: Obj) =>
    ({ type, question_id: "q_" + key, internal_field: key, question_key: key, answer_type, required: false, props });
  await screen("Welcome", "Welcome to Oak", ...(scratch ? [] : [question("EmailInputQuestion", "email", "string", { label: "Email" })]));
  if (scratch) {
    await screen("Prize", "Your prize", { type: "Stack", question_id: "cover",
      props: { dyn: { scratch: { cover: "accent", text: "Try", under_cover: "text",
        // Plain is the absent default. Start it on Stripes so Save must change the stored cover.
        ...(target === "Plain" ? { cover_pattern: "stripes" } : {}) } } },
      children: [{ type: "TextBlock", question_id: "gift", props: { role: "body", text: "You win" } }] });
  } else {
    const offer = await api("POST", "/dyn/l8/offers", {
      name: "Oak", provider: "stripe", mode: "test", status: "active",
      products: catalogue.map(({ weeks, cents, name, ref }, i) => ({
        key: "new_" + (i + 1), name, kind: weeks ? "subscription" : "one_time", addon: !weeks, regular_cents: cents, provider_ref: ref, labels: [],
        ...(weeks ? { period: { unit: "week", count: weeks }, interval: { unit: "week", count: weeks } } : { interval: { unit: "once", count: 1 } }),
        ...(i === 1 && { renews_into: "new_1" }),
      })),
      price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
        labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer" },
    });
    for (const [slot, value] of Object.entries({ test_stripe_publishable_key: "pk_test_" + crypto.randomUUID(), test_stripe_secret_key: "sk_test_" + crypto.randomUUID() }))
      await vaultPut(bindings.DB, bindings, { kind: "product_offer", id: offer.id }, slot, value);
    const { products } = await api("GET", "/dyn/l8/offers/" + offer.id);
    const keys = catalogue.map(p => products.find((s: Obj) => s.name === p.name).key as string);
    const checkout = (id: string, props: Obj) => ({ type: "Checkout", question_id: id, props: { source: { offer: offer.id },
      mode: id === "extras" ? "one_tap" : "buy", show: { plans: id !== "pay", payment: id === "pay", summary: id !== "extras", guarantee: false },
      plans_look: "cards", price_shown: "total", ...props } });
    await screen("Plans", line, checkout("plans", { products: keys.slice(0, 2), picked_first: keys[1] }),
      question("TwoButtonYesNo", "tips", "boolean", { yesLabel: tip, noLabel: "No", dyn: { tick_box: { must_tick: false } } }),
      question("NumberInputQuestion", "weight", "number", { label: "Weight", dyn: { units: { pair: "kg_lbs", start: "a", switch_order: "ba" } } }),
      { type: "Stack", question_id: "fold", props: { dyn: { show_as: { mode: "collapsible" } } },
        children: [{ type: "ImageBlock", question_id: "tree", props: { source: "media", logoMediaId: tree, alt: "Tree" } }] });
    await screen("Checkout", "Place your order", checkout("pay", {}));
    await screen("Extras", "Choose an extra", checkout("extras", { products: keys.slice(2), items: { [keys[2]!]: { compare_at_cents: 5000 } } }));
  }
  await screen("Done", "All done");
  const quote = await api("POST", "/quotes", { quote_name: "Oak", funnel_name: "Oak", activity: "quote_funnel", verticals: ["life"], status: "active" });
  const f = quote.funnels[0], q = "/quotes/" + quote.public_id;
  await api("PUT", "/variants/" + f.variants[0].public_id, { pages: Object.values(sections).slice(1).map(s => ({ slots: [{ kind: "fixed", section_id: s.id }] })) });
  await api((await api("GET", q + "/shared-page")).shared_page ? "PUT" : "POST", q + "/shared-page", { name: "First", sections: [{ section_id: sections.Welcome!.id, position: 0 }] });
  await api("PUT", "/funnels/" + f.public_id + "/frame", { frame_config_json: { version: 1, template: "centered", progress: { style: "hidden" }, section_slot: { continue_placement: "below_unit" } } });
  await api("PUT", q + "/activation/oak", { enabled: true, slug: "oak" });
  const quoteId = (db.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(quote.public_id) as { id: number }).id;
  const traffic: { path: string; status: number; body: string }[] = [];
  let cut = false, cuts = 0;
  const sectionReplies: {url:string; status:number; body:string}[] = [];
  const server = createServer(async (incoming, out) => {
    try {
      const chunks: Buffer[] = [];
      for await (const b of incoming) chunks.push(b);
      const body = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [k, v] of Object.entries(incoming.headers)) if (v !== undefined) headers.set(k, String(v));
      headers.set("CF-Connecting-IP", "192.0.2.17");
      const req = new Request("http://" + incoming.headers.host + incoming.url, { headers, method: incoming.method, ...(body.length && { body }) });
      Object.defineProperty(req, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const path = new URL(req.url).pathname;
      const res = path.endsWith(tree) ? new Response('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path fill="brown" d="M45 60h10v36H45z"/><path fill="green" d="M50 2L5 70h90Z"/></svg>', { headers: { "content-type": "image/svg+xml" } })
        : /^\/(api\/)?admin/.test(path) ? await admin.fetch(req as never, bindings, ctx as never)
        : await worker.fetch(req as never, bindings as never, ctx as never);
      const bytes = Buffer.from(await res.arrayBuffer());
      // Record the handler's exact bytes before the reload can evict the response.
      if (req.method === "PATCH" && path.includes("/leadgen/sections/"))
        sectionReplies.push({url:req.url, status:res.status, body:bytes.toString()});
      const request = body.toString();
      if (path.startsWith("/lg/dyn/") && !new URL(req.url).searchParams.has("reached"))
        traffic.push({ path, status: res.status, body: path === "/lg/dyn/l8/offer" ? bytes.toString() : "" });
      const drawing = cut && res.ok && path === "/api/admin/leadgen/sections/preview" && JSON.parse(request);
      if (drawing?.studio_canvas && !drawing.runtime && JSON.parse(drawing.content_json).components.some((part: Obj) =>
        part.question_id === "plans_words" && part.props.dyn?.highlight?.words?.includes("plan"))) {
        cuts++; cut = false;
        out.writeHead(res.status, { "content-type": res.headers.get("content-type")!, "content-length": bytes.length });
        out.write(bytes.subarray(0, Math.floor(bytes.length / 2)), () => setTimeout(() => incoming.socket.destroy(), 50));
        return;
      }
      out.writeHead(res.status, [...res.headers].filter(([k]) => !["strict-transport-security", "content-security-policy"].includes(k)));
      out.end(bytes);
    } catch (e) { out.writeHead(500).end(String(e)); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://" + host + ":" + (server.address() as AddressInfo).port;
  async function window() {
    const page = await (await browser.newContext(reader(width))).newPage();
    page.setDefaultTimeout(6000);
    page.on("dialog", d => d.accept());
    await page.context().route(/^https?:/, route => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      return route.request().resourceType() === "script" && u.hostname.startsWith("js.") ? route.fulfill({ contentType: "application/javascript", body: cardScript }) : route.abort();
    });
    return page;
  }
  const editor = await window();
  const canvas = editor.frameLocator("#lg-studio-canvas-frame");
  async function edit(name: string) {
    await editor.goto(origin + "/admin/leadgen/sections/" + sections[name]!.public_id + "/edit?quote_id=" + quote.public_id + "&funnel=" + f.public_id);
    await ready();
  }
  async function ready() {
    // ready() also runs in beforeAll, where expect.poll isn't allowed.
    for (let i = 0; i < 120 && await editor.locator("[data-preview-in]").inputValue() !== f.public_id; i++) await editor.waitForTimeout(50);
    expect(await editor.locator("[data-preview-in]").inputValue()).toBe(f.public_id);
    expect(await editor.locator("[data-preview-frame]").isChecked()).toBe(true);
    const size = editor.locator('[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]');
    if (await size.getAttribute("aria-pressed") !== "true") await size.click();
    await canvas.locator("#lg-studio-canvas-render").waitFor();
    await quiet(editor);
  }
  async function progress() {
    await editor.goto(origin + "/admin/leadgen" + q + "/edit?funnel=" + f.public_id);
    await quiet(editor);
    await openPlace(editor, "templates");
    await editor.locator('[data-tplbox-pick="progress"]:visible').first().click();
    await editor.locator('[data-insp-entry="theme-progress"] select[data-progress-list]:visible').first().selectOption("Counter + bar");
    const [saved] = await Promise.all([
      editor.waitForResponse(r => r.request().method() === "PUT" && r.url().includes("/" + f.public_id + "/frame")),
      editor.locator("#lg-variant-save").click(),
    ]);
    expect(saved.ok(), await saved.text()).toBe(true);
    await quiet(editor);
  }
  let visitor: Page | undefined;
  async function visit(extras = false) {
    await visitor?.close();
    chargeStart = side.cardCompany.charges.length;
    visitor = await window();
    const page = visitor;
    await page.exposeFunction("__standInCards", (op: "pay" | "read", secret: string) => side.browser(op, secret, false));
    const token = await mintTestToken((await testVisitSecret(bindings))!, quoteId, { test: true }, Math.floor(Date.now() / 1000));
    traffic.length = 0;
    const main = await page.goto(origin + "/lg/oak?lg_test=" + encodeURIComponent(token));
    expect(main?.status()).toBe(200);
    const email = "visit" + ++serial + "@example.com";
    if (!scratch) await page.locator("input[type=email]:visible").fill(email);
    const next = page.getByRole("button", { name: "Continue", exact: true });
    await next.click();
    await page.getByText(scratch ? "Your prize" : line, { exact: true }).filter({ visible: true }).first().waitFor();
    if (extras) {
      await cards(page).filter({ hasText: "Four" }).waitFor();
      await next.click();
      await page.getByText("Test card", { exact: true }).waitFor();
      await page.locator(".lg-dyn-pay-submit:visible").click();
      await cards(page).filter({ hasText: "Sleep Reset" }).waitFor();
      expect(side.sent.some(s => new URLSearchParams(s.body).get("email") === email)).toBe(true);
      expect(charges()).toMatchObject([{ cents: 2499, currency: "usd", price: catalogue[0]!.ref }]);
    }
    return page;
  }
  return { stored: (name: string) => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(sections[name]!.public_id) as Obj).content_json), editor, edit, ready, progress, sectionReplies, charges, canvas, visit, traffic, side: () => side, cut: () => { cut = true; }, cuts: () => cuts,
    async close() {
      await visitor?.close(); await editor.context().close();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      await Promise.allSettled(tasks);
      vi.unstubAllGlobals(); db.close();
    } };
}
type Lab = Awaited<ReturnType<typeof open>>;

// A live section asks who should see the change. Reload explicitly when the response includes warnings.
async function saveSection({editor:p, sectionReplies}: Lab) {
  await p.locator("#lg-section-save").click();
  const all = p.locator("[data-insp-save-all]:visible");
  await all.waitFor();
  const loaded = waitForSectionSaved(p).then(() => true, () => false);
  const start = sectionReplies.length;
  const [saved] = await Promise.all([
    p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/leadgen/sections/")),
    all.click(),
  ]);
  const captured = sectionReplies.slice(start).filter(reply => reply.url === saved.url());
  expect(captured.map(reply => reply.status)).toEqual([saved.status()]);
  const raw = captured[0]!.body;
  if (!saved.ok()) throw Error("Section save failed " + saved.status() + " " + raw.slice(0, 500));
  if (JSON.parse(raw).problems?.length) await p.reload();
  else if (!await loaded) throw Error("Section save was not confirmed");
}

const cards = (view: View) => view.locator("[data-l9-plan]:visible,[data-l9-preview-plan]:visible");
const picked = (row: Locator) => row.evaluate((el: Obj) => el.hasAttribute("data-picked") || el.getAttribute("aria-checked") === "true");
async function selectPart(p: Page, id: string, tab: string) {
  await p.locator('[data-outline-qid="' + id + '"] [data-outline-row]:visible').first().click();
  await p.locator('[data-insp-tab-btn="' + tab + '"]:visible').first().click();
  const control = id === "plans_words" ? "[data-p06-highlight-how]"
    : id === "cover" ? '[data-insp-control="part-scratch/style/cover-pattern"]'
    : '[data-insp-control="part-addon-offer/style/whole-amounts"]';
  const target = p.locator('[data-insp-tab="' + tab + '"]:visible ' + control);
  await target.waitFor({ state: "attached" });
  await openParents(target);
}
// Play's own button stands on the developer page of the section, in a tab beside the editor.
// The canvas frame loads itself again, after which Chromium may never report the page as idle.
const quiet = (p: Page) => p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
async function play(p: Page) {
  const at = new URL(p.url()), funnel = at.searchParams.get("funnel")!;
  const tab = await p.context().newPage();
  tab.setDefaultTimeout(6000);
  await tab.setViewportSize(p.viewportSize()!);
  await tab.goto(at.origin + "/admin/leadgen/developer?section=" + at.pathname.split("/").at(-2) + "&quote_id=" + at.searchParams.get("quote_id"));
  await tab.locator('[data-preview-in] option[value="' + funnel + '"]').waitFor({ state: "attached" });
  await tab.locator("[data-preview-in]").evaluate((el: Obj, id) => {
    if (el.value !== id) { el.value = id; el.dispatchEvent(new (globalThis as Obj).Event("change", { bubbles: true })); }
  }, funnel);
  await quiet(tab);
  await tab.locator("[data-play-screen]").click();
  return {tab, preview:tab.frameLocator(".studio-play-surface iframe").frameLocator("iframe[srcdoc]")};
}

async function overlay(p: Page, width: number, test: (view: FrameLocator) => Promise<void>) {
      const key = width === 390 ? "phone" : "desktop";
      await p.locator("[data-preview-show]").click();
      try {
        const size = p.locator('[data-overlay-show="' + key + '"]');
        if (await size.isVisible()) await size.click();
        const preview = p.frameLocator('[data-overlay-page="' + key + '"] iframe');

    await test(preview);
  } finally { await p.locator("[data-overlay-close]").click(); }
}

for (const width of [390,1280]) {
  describe("piece 1", () => {
    row(7, width, "open Long as default, compare both drawings and visitor summary", async c => {
      const lab = await open(width, false);
      try {
        await lab.edit("Plans");
        const props = lab.stored("Plans").components.find((part: Obj) => part.question_id === "plans").props;
        c.is("saved default", props.picked_first, props.products[1]);
        const check = async (where: string, view: View) => {
          const all = cards(view);
          await all.filter({hasText:"Long"}).waitFor();
          c.is(where+" card count", await all.count(), 2);
          for (const name of ["Short","Long"]) c.is(where+" selected "+name, await picked(all.filter({hasText:name})), name==="Long");
          const summary = view.locator("[data-l9-summary]:visible,[data-l9-preview-summary]:visible");
          c.is(where+" order summary", (await summary.allInnerTexts()).join(" ").match(/Short|Long/g), ["Long"]);
        };
        await check("canvas", lab.canvas);
        await overlay(lab.editor,width,view => check("Preview",view));
        await check("visitor", await lab.visit());
      } finally { await lab.close(); }
    });
  });
  describe("piece 2", () => {
    row(12,width,"change cover to Stripes, save and compare cover edges",async c => {
      const pattern = "Stripes";
      const lab = await open(width, true, pattern);
      try {
        const p = lab.editor;
        await lab.edit("Prize");
        await selectPart(p, "cover", "Style");
        const cover = p.locator('[data-insp-control="part-scratch/style/cover-pattern"]:visible');
        const choice = cover.locator(`[data-insp-option="${pattern}"]:visible`);
        expect(await choice.getAttribute("aria-pressed")).toBe("false");
        await choice.click();
        await saveSection(lab);

        await p.reload();
        await lab.ready();
        await selectPart(p, "cover", "Style");
        expect(await choice.getAttribute("aria-pressed")).toBe("true");
        const {tab, preview} = await play(p);
        const visitor = await lab.visit();

        const part = lab.stored("Prize").components.find((n: Obj) => n.question_id === "cover");
        c.is("reloaded cover",part.props.dyn.scratch.cover_pattern,"stripes");
        const check = async (where:string, view:View) => {
          const host = view.locator('[data-question-id="cover"]:visible,[data-lg-dyn-id="cover"]:visible').first();
          await host.waitFor();
          const edges = await host.evaluate((el:Obj) => {
            const layer = el.querySelector("[data-lg-scratch-cover]");
            if (!layer) return "missing cover";
            const a=el.getBoundingClientRect(), b=layer.getBoundingClientRect();
            if (!b.width || !b.height || (globalThis as any).getComputedStyle(layer).opacity==="0") return "invisible";
            return ["left","top","right","bottom"].map(k=>Math.round(b[k]-a[k]));
          });
          c.is(where+" cover minus card edges",edges,[0,0,0,0]);
        };
        try {
          await check("canvas",lab.canvas);
          await overlay(p,width,v=>check("Preview",v));
          await check("Play",preview);
          await check("visitor",visitor);
        } finally { await tab.close(); }
      } finally { await lab.close(); }
    });
  });
}

