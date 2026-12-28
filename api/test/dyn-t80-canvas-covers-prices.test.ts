// T80. The admin router and public worker share the same published quote.
// Only the card company and the little tree are fixtures.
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
  return { editor, edit, ready, progress, sectionReplies, charges, canvas, visit, traffic, side: () => side, cut: () => { cut = true; }, cuts: () => cuts,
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
async function colour(p: Page, name: string) {
  const field = p.locator('[data-insp-control="part-addon-offer/style/' + name + '"]');
  await openParents(field);
  const code = field.locator("[data-insp-hex]");
  await code.waitFor({ state: "visible" });
  return code;
}
const option = (p: Page, name: string) => p.locator('[data-insp-option="' + name + '"]:visible').first();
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
// Oak uses the default Navy theme. Resolve its Accent independently of the text being tested.
const accent = "rgb(232, 93, 38)";
async function emphasis(view: View, bold: boolean) {
  const at = view.getByText(line, { exact: true }).filter({ visible: true }).first();
  await at.waitFor();
  const spans = await at.evaluate((e: Obj) => {
    const doc = e.ownerDocument, walker = doc.createTreeWalker(e, 4);
    const result: { char: string; bold: boolean; color: string }[] = [];
    for (let t; (t = walker.nextNode());) {
      const s = doc.defaultView.getComputedStyle(t.parentElement);
      for (const char of t.data.replace(/\s/g, "")) result.push({ char, bold: Number(s.fontWeight) >= 600, color: s.color });
    }
    return result;
  });
  expect(spans.map(s => s.char).join("")).toBe("Pickaplan");
  expect(spans.filter(s => s.bold).map(s => s.char).join("")).toBe(bold ? "plan" : "");
  expect(spans.filter(s => s.color === accent).map(s => s.char).join("")).toBe(bold ? "plan" : "");
}
async function highlight(lab: Lab, twice: boolean) {
  const p = lab.editor;
  await selectPart(p, "plans_words", "Content");
  await p.locator("[data-p06-highlight-how]:visible").selectOption("colour");
  await p.locator("[data-p06-highlight-colour]:visible").selectOption("accent");
  const field = p.locator('[data-insp-control="part-text/content/text"]:visible textarea');
  await field.focus();
  await field.press("End");
  for (let i = 0; i < 4; i++) await field.press("Shift+ArrowLeft");
  expect(await field.evaluate((e: Obj) => e.value.slice(e.selectionStart, e.selectionEnd))).toBe("plan");
  const press = p.locator("[data-p06-highlight-add]:visible");
  if (!twice) lab.cut();
  await press.click();
  if (twice) await press.click();
}
async function expectPlans(view: View) {
  const all = cards(view);
  await all.filter({ hasText: "Twelve" }).waitFor();
  expect(await all.count()).toBe(2);
  expect(await view.getByText(/Reset Bundle|Sleep Reset|Belly Reset/).filter({ visible: true }).count()).toBe(0);
  for (const [i, words] of [["Four", "$24.99"], ["Twelve", "$77.90"]].entries()) {
    const row = all.nth(i);
    const text = await row.innerText();
    expect(text).toContain(words[0]);
    expect(text.match(/\$\d+(?:\.\d+)?/g)).toEqual([words[1]]);
    expect(await picked(row)).toBe(i === 0);
  }
}
async function checkCover(view: View, pattern: Pattern) {
  const c = view.locator("[data-lg-scratch-cover]:visible");
  await c.waitFor();
  await c.scrollIntoViewIfNeeded();
  expect(await c.getAttribute("aria-label")).toBe("Try");
  // Ignore the caption when checking the background, including on a one-line card.
  // A star has much narrower arms than a disc or a square of the same diameter.
  const pixels = await c.evaluate((el: Obj) => {
    const w = el.width, h = el.height;
    const data = el.getContext("2d").getImageData(0, 0, w, h).data;
    const ink = (x: number, y: number) => {
      const at = (y * w + x) * 4;
      return Math.abs(232 - data[at]) + Math.abs(93 - data[at+1]) + Math.abs(38 - data[at+2]) > 10;
    };
    let center = 0, background = 0, light = 0, diagonal = 0, vertical = 0, stars = 0;
    const rows = new Set<number>();
    const points = [[-3,0],[3,0],[0,3],[0,-3]];
    for (let y = 1; y < h-1; y++) for (let x = 1; x < w-1; x++) {
      if (Math.abs(x - w/2) < 40) {
        const at = (y*w+x)*4;
        if (data[at+1] > 230 && data[at+2] > 230) center++;
        continue;
      }
      if (!ink(x,y)) {
        if (data[(y*w+x)*4+3] === 255) background++;
        continue;
      }
      light++;
      if (x < 5 || y < 5 || x >= w-5 || y >= h-5) continue;
      if (ink(x+4,y-4)) diagonal++;
      if (ink(x,y-4)) vertical++;
      if (points.every(([dx,dy]) => ink(x+dx!,y+dy!)) &&
          [-3,3].every(dx => !ink(x+dx,y-3) && !ink(x+dx,y+3))) {
        stars++;
        rows.add(y);
      }
    }
    return { w, h, background, center, light, stars, rows: rows.size, slope: (diagonal-vertical)/Math.max(1,light) };
  });
  expect(pixels.background).toBeGreaterThan((pixels.w - 82)*(pixels.h - 2)*.45);
  expect(pixels.center).toBeGreaterThan(10);
  if (pattern === "Plain") expect(pixels.light).toBe(0);
  if (pattern === "Stripes") expect(pixels.slope).toBeGreaterThan(.1);
  if (pattern === "Sparkles") {
    expect(pixels.stars).toBeGreaterThan(2);
    expect(pixels.rows).toBeGreaterThanOrEqual(Math.max(1, Math.floor(pixels.h / 24)));
    expect(pixels.slope).toBeLessThan(.1);
  }
}
async function scratchAll(page: Page, view: View) {
  const c = view.locator("[data-lg-scratch-cover]:visible");
  await c.scrollIntoViewIfNeeded();
  const box = (await c.boundingBox())!;
  const sent: string[] = [];
  const record = (r: import("playwright").Request) => { sent.push(r.url() + (r.postData() ?? "")); };
  page.on("request", record);
  const edge = Math.min(3, box.height / 3);
  await page.mouse.move(box.x + edge, box.y + edge);
  await page.mouse.down();
  const scale = box.width / await c.evaluate((e: Obj) => e.width);
  for (let y = edge, right = true; y < box.height; y += 14 * scale, right = !right)
    await page.mouse.move(box.x + (right ? box.width - edge : edge), box.y + y, { steps: Math.ceil(box.width / (18 * scale)) });
  await page.mouse.up();
  await expect.poll(() => c.evaluate((e: Obj) => e.ownerDocument.defaultView.getComputedStyle(e).opacity)).toBe("0");
  await view.getByText("You win", { exact: true }).waitFor();
  await page.waitForTimeout(850); // Include the page’s delayed event flush.
  page.off("request", record);
  expect(sent.filter(s => /strokes?|pointer|coordinates|"(x|y)":/.test(s))).toEqual([]);
}
async function prices(view: View, decimals: boolean, subset = [0,1,2], custom = true) {
  const all = cards(view);
  await all.filter({ hasText: "Sleep Reset" }).waitFor();
  expect(await all.count()).toBe(3);
  for (const i of subset) {
    const row = all.nth(i), text = await row.innerText();
    expect(text).toContain(catalogue[i+2]!.name);
    expect(text.match(/\$\d+(?:\.\d+)?/g)?.sort()).toEqual([ (i ? "$24" : "$30") + (decimals ? ".00" : ""), ...(i ? [] : ["$50"]) ]);
    const crossed = row.locator("s:visible,del:visible");
    if (i) {
      expect(text).not.toContain("%");
      expect(await row.evaluate((e: Obj) => [...e.querySelectorAll("*")].some(n =>
        n.getClientRects().length && e.ownerDocument.defaultView.getComputedStyle(n).textDecorationLine.includes("line-through")))).toBe(false);
      expect(await crossed.count()).toBe(0);
    } else {
      expect(await crossed.innerText()).toContain("$50");
      expect(await crossed.evaluate((e: Obj) => e.ownerDocument.defaultView.getComputedStyle(e).textDecorationLine)).toContain("line-through");
      if (!custom) continue;
      expect(text.match(/\d+%/g)).toEqual(["40%"]);
      const badge = row.getByText("40% OFF", { exact: true });
      expect(await badge.evaluate((e: Obj) => {
        const s = e.ownerDocument.defaultView.getComputedStyle(e);
        return [s.color, s.backgroundColor];
      })).toEqual(["rgb(194, 65, 12)", "rgb(255, 237, 213)"]);
    }
  }
}
const replies = (lab: Lab) => lab.traffic.filter(r => r.path === "/lg/dyn/l8/offer" && r.status >= 200 && r.status < 300);
function checkReplies(lab: Lab) {
  const products = replies(lab).flatMap(r => {
    const answer = JSON.parse(r.body);
    expect(answer.test_visit).toBe(true);
    expect(answer.currency).toMatchObject({ code: "USD", display: "USD" });
    return answer.products;
  });
  for (const item of catalogue.slice(2))
    expect([...new Set(products.filter(p => p.name === item.name).map(p => p.regular_cents))]).toEqual([item.cents]);
}

for (const width of [390, 1280]) {
  describe.sequential("T80.1 Plans " + width, () => {
    let lab: Lab, visitor: Page;
    beforeAll(async () => { lab = await open(width, false); await lab.edit("Plans"); visitor = await lab.visit(); }, 30000);
    afterAll(async () => lab?.close());
    it("1 Four picked, then Twelve", async () => {
      for (const view of [lab.canvas, visitor]) await expectPlans(view);
    }, 15000);
    it("2 just an empty box beside Send tips", async () => {
      for (const view of [lab.canvas, visitor]) {
        const box = view.getByRole("checkbox", { name: tip });
        await box.waitFor();
        expect(await box.isChecked()).toBe(false);
        expect(await view.getByRole("checkbox").count()).toBe(1);
        expect(await view.locator("button:visible").filter({ hasText: /^\s*(Yes|No|Send tips)\s*$/ }).count()).toBe(0);
        await view.getByText(tip, { exact: true }).filter({ visible: true }).first().waitFor();
      }
    }, 15000);
    it("3 lbs on the left, kg picked on the right", async () => {
      for (const view of [lab.canvas, visitor]) {
        const lbs = view.locator("[data-l2-units]:visible button").filter({ hasText: /^lbs$/ }), kg = view.locator("[data-l2-units]:visible button").filter({ hasText: /^kg$/ });
        expect((await lbs.boundingBox())!.x).toBeLessThan((await kg.boundingBox())!.x);
        expect(await kg.getAttribute("aria-pressed")).toBe("true");
        expect(await lbs.getAttribute("aria-pressed")).toBe("false");
      }
    }, 15000);
    it("4 saved counter plus bar", async () => {
      try { await lab.progress(); } finally { await lab.edit("Plans"); }
      visitor = await lab.visit();
      for (const view of [lab.canvas, visitor]) {
        await view.locator("[data-lg-dyn-counter]:visible").filter({ hasText: /^2\s*\/\s*5$/ }).waitFor();
        await view.locator("[data-lg-progress-track]:visible [data-lg-progress-fill]:visible").waitFor();
      }

      const p = lab.editor;
      const key = width === 390 ? "phone" : "desktop";
      await p.locator("[data-preview-show]").click();
      try {
        const size = p.locator('[data-overlay-show="' + key + '"]');
        if (await size.isVisible()) await size.click();
        const preview = p.frameLocator('[data-overlay-page="' + key + '"] iframe');
        await expectPlans(preview);
        await preview.locator("[data-lg-dyn-counter]:visible").filter({ hasText: /^2\s*\/\s*5$/ }).waitFor();
        await preview.locator("[data-lg-progress-fill]:visible").waitFor();
      } finally { await p.locator("[data-overlay-close]").click(); }
    }, 40000);
    it("5 twice, one phrase, unsaved", async () => {
      await highlight(lab, true);
      await vi.waitFor(() => emphasis(lab.canvas, true), { timeout: 6000 });
      expect(await lab.editor.locator("[data-p06-row-how]:visible, [data-p06-row-how] + [data-choice-bar]:visible").count()).toBe(1);
    }, 20000);
    it("6 saved accent and emphasis", async () => {
      await saveSection(lab);
      await lab.ready();
      visitor = await lab.visit();
      for (const view of [lab.canvas, visitor]) await emphasis(view, true);
    }, 30000);
    it("7 cut only the highlighted drawing", async () => {
      const p = lab.editor;
      await selectPart(p, "plans_words", "Content");
      await p.getByRole("button", { name: "Remove plan", exact: true }).first().click();
      await saveSection(lab);
      await lab.ready();
      await emphasis(lab.canvas, false);
      await highlight(lab, false);
      const failure = p.locator("[data-studio-canvas-preview-error]:visible").filter({ hasText: "Preview failed to update" });
      await failure.waitFor();
      expect(lab.cuts()).toBe(1);
      expect(await failure.count()).toBe(1);
      await failure.getByRole("button", { name: "Retry", exact: true }).waitFor();
      await emphasis(lab.canvas, false);
    }, 30000);
    it("8 retry paints unsaved highlight", async () => {
      await lab.editor.getByRole("button", { name: "Retry", exact: true }).click();
      await lab.editor.locator("[data-studio-canvas-preview-error]").waitFor({ state: "hidden" });
      await vi.waitFor(() => emphasis(lab.canvas, true), { timeout: 6000 });
    }, 15000);
    it("9 untitled fold shows its tree immediately", async () => {
      for (const view of [lab.canvas, visitor]) {
        const img = view.locator('img[src*="tree"]:visible');
        await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate((e: Obj) => e.naturalWidth)).toBeGreaterThan(0);
        expect(await view.locator("[data-lg-fold-toggle]:visible").count()).toBe(0);
      }
    }, 15000);
  });

  describe.sequential("T80.2 Prize " + width, () => {
    async function prize(pattern: Pattern, scratch: boolean) {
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
        await lab.ready();
        await selectPart(p, "cover", "Style");
        expect(await choice.getAttribute("aria-pressed")).toBe("true");
        const {tab, preview} = await play(p);
        const visitor = await lab.visit();
        for (const view of [preview, visitor]) await checkCover(view, pattern);
        if (scratch) {
          await scratchAll(tab, preview);
          await scratchAll(visitor, visitor);
        }
      } finally { await lab.close(); }
    }
    for (const [index, pattern] of layers.entries()) {
      it(index + 1 + " reload and read " + pattern, () => prize(pattern, false), 30_000);
      it("4 scratch " + pattern + " locally", () => prize(pattern, true), 30_000);
    }
  });

  describe.sequential("T80.3 Extras " + width, () => {
    let lab: Lab, visitor: Page;
    beforeAll(async () => { lab = await open(width, false); }, 30000);
    afterAll(async () => lab?.close());
    let preview: FrameLocator;
    async function compare(decimals: boolean, subset?: number[], custom = true) {
      await lab.edit("Extras");
      lab.traffic.length = 0;
      await prices(lab.canvas, decimals, subset, custom);
      preview = (await play(lab.editor)).preview;
      await prices(preview, decimals, subset, custom);
      expect(lab.traffic.filter(t => t.path === "/lg/dyn/l8/offer")).toEqual([]);
      visitor = await lab.visit(true);
      await prices(visitor, decimals, subset, custom);
      checkReplies(lab);
    }
    it("1 show regular prices to cents", async () => compare(true, undefined, false), 40000);
    const colours = [["badge-colour", "#FFEDD5"], ["badge-text-colour", "#C2410C"]] as const;
    it("2 keep both colours and hide decimals", async () => {
      await lab.edit("Extras");
      const p = lab.editor;
      await selectPart(p, "extras", "Style");
      for (const [label, value] of colours) await (await colour(p, label)).fill(value);
      await option(p, "Hide decimals").click();
      await saveSection(lab);
      await lab.ready();
      await selectPart(p, "extras", "Style");
      for (const [label, value] of colours) expect((await (await colour(p, label)).inputValue()).toUpperCase()).toBe(value);
      expect(await option(p, "Hide decimals").getAttribute("aria-pressed")).toBe("true");
    }, 30000);
    it("3 $30, $50 crossed and exactly 40% off", async () => compare(false, [0]), 40000);
    it("4 $24 each, no saving", async () => {
      for (const view of [preview, visitor]) await prices(view, false, [1,2]);
      await lab.edit("Extras");
      await prices(lab.canvas, false, [1,2]);
    }, 20000);
    it("5 two picks, one selection, no further payment", async () => {
      const all = cards(visitor), start = lab.traffic.length, sent = lab.side().sent.length;
      const attempted: string[] = [];
      visitor.on("request", r => { if (r.url().includes("/pay/")) attempted.push(r.url()); });
      for (let i = 0; i < 2; i++) {
        await all.filter({ hasText: "Sleep Reset" }).click();
        await expect.poll(() => picked(all.nth(1))).toBe(true);
      }
      await visitor.waitForTimeout(850); // Include the page’s delayed event flush.
      await quiet(visitor);
      expect(attempted).toEqual([]);
      expect(await all.locator("input[type=radio]:checked").count()).toBe(1);
      expect(await all.nth(1).locator("input[type=radio]").isChecked()).toBe(true);
      expect(await Promise.all((await all.all()).map(picked))).toEqual([false,true,false]);
      expect(lab.traffic.slice(start).filter(r => r.path.includes("/pay/"))).toEqual([]);
      expect(lab.side().sent.slice(sent).filter(r => r.line.startsWith("POST"))).toEqual([]);
      expect(lab.charges()).toMatchObject([{ cents: 2499, currency: "usd" }]);
    }, 15000);
    it("6 restore cents without losing the comparison or colours", async () => {
      await lab.edit("Extras");
      await selectPart(lab.editor, "extras", "Style");
      await option(lab.editor, "Show decimals").click();
      await saveSection(lab);
      await compare(true);
    }, 40000);
  });
}
