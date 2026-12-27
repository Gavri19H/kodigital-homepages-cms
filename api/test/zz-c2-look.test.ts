// @ts-nocheck
// T80. The admin router and public worker share the same published quote.
// Only the card company and the little tree are fixtures.
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { openParents } from "./helpers/part-style";
import { mkdirSync } from "node:fs";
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


/*
 * Suggested single-line negative controls, one per row (relative to src).
 * A = admin/leadgen, D = public/leadgen/dynamic. Rebuild visitor assets after client edits.
 * T80.1
 * 1  A/studio/dynamic-preview.ts:42   use products[1]!.key as picked
 * 2  D/l2/client/tick-box.ts:248      append the caption alone
 * 3  D/l2/shared/units-math.ts:29     always return ["a", "b"]
 * 4  D/l6/progress-preview.ts:117      show n + 1
 * 5  A/inspector/widgets/r6/p06.ts:152  add the word with how: 'bold' regardless of the picker
 * 6  public/leadgen/components/presets.ts:5194  use black instead of design.color.accent
 * 7  A/ui-section-studio.ts:9597     omit showCanvasPreviewError()
 * 8  A/ui-section-studio.ts:9624     make Retry do nothing
 * 9  D/l3/client/collapsible.ts:201  hide the item before returning
 * T80.2
 * 1  D/l3/client/scratch.ts:162  end the strokes vertically above their start
 * 2  D/l3/client/scratch.ts:178  omit the fill
 * 3  D/l3/client/scratch.ts:228  enter the pattern branch for a missing pattern too
 * 4  D/l3/client/scratch.ts:309  leave opacity at 1
 * T80.3
 * 1  D/l8/resolve.ts:232        return "Unknown" for add-on names
 * 2  A/inspector/spec/offer-parts/part-addon-offer.ts:62  store false on Hide decimals
 * 3  D/l9/badge.ts:9            use fill for text
 * 4  D/l9/client/plans.ts:283   default missing comparisons to 5000
 * 5  D/l9/client/plans.ts:313   select products[0]! instead
 * 6  A/studio/dynamic-preview.ts:40  also hide decimals when badge_colour is set
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
type View = Page | FrameLocator;
const host = "oak.t80.test", tree = "tree.svg";
const catalogue = [
  { name: "Four", cents: 2499, weeks: 4 }, { name: "Twelve", cents: 7790, weeks: 12 },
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

async function open(width: number, scratch: boolean) {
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
      props: { dyn: { scratch: { cover: "accent", text: "Try", under_cover: "text" } } },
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
      mode: id === "extras" ? "one_tap" : "buy", show: { plans: id !== "pay", payment: id === "pay", summary: id === "pay", guarantee: false },
      plans_look: "cards", price_shown: "total", ...props } });
    await screen("Plans", line, checkout("plans", { products: keys.slice(0, 2), picked_first: keys[0] }),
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
    await editor.locator("[data-template-view=settings]:visible").first().click();
    await editor.locator("[data-insp-screen=theme-progress]:visible").first().click();
    await editor.locator('[data-insp-entry="theme-progress"] [data-insp-tab-btn="Style"]:visible').first().click();
    await option(editor, "Counter + bar").click();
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
  return { editor, edit, ready, progress, charges, canvas, visit, traffic, side: () => side, cut: () => { cut = true; }, cuts: () => cuts,
    async close() {
      await visitor?.close(); await editor.close();
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      await Promise.allSettled(tasks);
      vi.unstubAllGlobals(); db.close();
    } };
}
const quiet = (p: Page) => p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
type Lab = Awaited<ReturnType<typeof open>>;
// Everything the page needs above; expectations are printed so one run shows every row.
it.each([390, 1280])("look %i", async (width) => {
  const lab: Lab = await open(width, true), p = lab.editor;
  await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  let mode: "ok" | "500" | "half" = "ok", failed = 0;
  await p.route("**/api/admin/leadgen/sections/preview", async r => {
    if (mode === "ok") return r.fallback();
    failed++;
    if (mode === "500") return r.fulfill({ status: 500, body: "{}" });
    return r.fulfill({ status: 200, contentType: "application/json", body: '{"preview":{"css":"' });
  });
  const say = async (row: string) => console.log("LOOK", width, row, JSON.stringify(await p.evaluate(() => {
    const seen = (e: Element) => (e as HTMLElement).checkVisibility() && e.getBoundingClientRect().width > 2;
    const el = document.querySelector("[data-studio-canvas-preview-error]");
    const s = el?.firstElementChild && getComputedStyle(el.firstElementChild), b = el?.getBoundingClientRect(), g = el && getComputedStyle(el);
    const btn = el?.querySelector("button"), bs = btn && getComputedStyle(btn);
    const doc = (document.getElementById("lg-studio-canvas-frame") as HTMLIFrameElement).contentDocument!;
    const frame = document.getElementById("lg-studio-canvas-frame")!.getBoundingClientRect();
    const hit = b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return { messages: document.querySelectorAll("[data-studio-canvas-preview-error]").length,
      retries: [...document.querySelectorAll("button")].filter(x => x.textContent!.trim() === "Retry" && seen(x)).length,
      text: el?.textContent, look: s && [s.color, s.font, g!.backgroundColor, g!.boxShadow, g!.position], button: bs && [bs.color, bs.backgroundColor],
      box: b && [b.x, b.y, b.width, b.height].map(Math.round), frameTop: Math.round(frame.y), onTop: !!hit && el!.contains(hit),
      parent: el?.parentElement?.className, title: doc.querySelector("h1")?.textContent };
  })));
  try {
    await lab.edit("Welcome"); await say("start");
    await lab.canvas.locator("h1").first().click();
    const field = p.locator(':is([data-insp-control$="/content/headline"],[data-insp-control$="/content/question"]) :is(textarea,input,[contenteditable=true]):visible').first();
    await field.waitFor().catch(async () => console.log("LOOK no field", await p.evaluate(() => [...document.querySelectorAll("[data-insp-control]")].filter(e => (e as HTMLElement).checkVisibility()).map(e => e.getAttribute("data-insp-control")).join())));
    const type = async (t: string) => { await field.click(); await field.press("End"); await field.pressSequentially(t); };
    const settle = () => p.waitForTimeout(1500);
    const retry = async () => { await p.locator("[data-studio-canvas-preview-error] button").click(); await settle(); };
    const picture = (n: string) => p.screenshot({ path: process.env.HAND_PICTURES + "/" + n + "-" + width + ".png" });
    mkdirSync(process.env.HAND_PICTURES!, { recursive: true });
    mode = "500"; await type(" Hill"); await settle(); await say("R1 500"); await picture("failed");
    await retry(); await say("R5 once"); await retry(); await say("R5 twice");
    mode = "ok"; await retry(); await say("R3"); await picture("after");
    mode = "half"; await type("s"); await settle(); await say("R1 half");
    mode = "ok"; await type("t"); await settle(); await say("R4");
    mode = "500"; await p.reload(); await p.waitForTimeout(3500); await say("R6 opening"); await picture("opening");
    if (await p.locator("[data-studio-canvas-preview-error]").count()) { mode = "ok"; await retry(); await say("R6 retried"); }
    mode = "ok"; await p.goto(new URL("/admin/leadgen/sections/new", p.url()).href); await p.waitForTimeout(2500);
    await say("new start"); mode = "500";
    if (!await field.isVisible()) await lab.canvas.locator("h1").first().click({ timeout: 2000 }).catch(() => console.log("LOOK new: no h1"));
    await type("Fresh"); await settle(); await say("R6 new"); await picture("new");
    mode = "ok"; await retry(); await say("R6 new retried");
    console.log("LOOK failed answers", width, failed);
  } finally { await lab.close(); }
}, 60000);
