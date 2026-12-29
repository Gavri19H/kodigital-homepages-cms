// T455.1, cases 3 to 5: one funnel of three screens on the rig of T11.1 (real admin routes, real visitor routes, two made-up
// partners), walked in a real browser. The boxes stand on the second screen, or on the first one ("place" 1). Partner two gets
// the lead with every answer, so what is SENT can be laid beside what is stored and what the visitor saw.
import { chromium, type Browser, type Locator, type Page } from "playwright";
import admin from "../../src/admin/router";
import { startRig, type Rig } from "./dyn-t11-rig";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { ctxCapture } from "./leadgen-analytics-harness";

export type Obj = Record<string, any>;
export type Engine = "older" | "newer";
export type Width = 390 | 1280;
export const ENGINES: Engine[] = ["newer", "older"], WIDTHS: Width[] = [390, 1280];
const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
// The headless browser's own name is refused by the site's guard against robots (403 at the auction): no end ever comes.
const DESK = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
const LEAD = "https://partner-two.example/lead", END = "We will call you", ARGS = ["--host-resolver-rules=MAP *.localhost 127.0.0.1"];
const N = (x: unknown) => { const s = JSON.stringify(x) ?? "nothing"; return s.length > 420 ? s.slice(0, 420) + "…" : s; };

export const ask = (type: string, key: string, answer_type: string, props: Obj = {}, more: Obj = {}) =>
  ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required: false, props: { label: "Your " + key, ...props }, ...more });
export const choices = (...labels: string[]) => labels.map((label) => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }));

/** Every check of a trial prints its line; the trial fails at its end with all that was wrong. */
export class Checks {
  wrong: string[] = [];
  constructor(readonly name: string, readonly engine: Engine, readonly width: Width) {}
  private line(what: string, wanted: string, saw: string, verdict: string) { process.stdout.write(`T455 | ${this.name} | ${what}, ${this.engine} engine ${this.width} | wanted ${wanted} | saw ${saw} | ${verdict}\n`); }
  is(what: string, saw: unknown, wanted: unknown) { this.that(what, JSON.stringify(saw) === JSON.stringify(wanted), saw, N(wanted)); }
  that(what: string, ok: boolean, saw: unknown, wanted: string) {
    this.line(what, wanted, N(saw), ok ? "ok" : `WRONG: ${what}`);
    if (!ok) this.wrong.push(`${what}: wanted ${wanted}, saw ${N(saw)}`);
  }
  record(what: string, saw: unknown) { this.line("RECORD " + what, "-", N(saw), "ok"); }
}
export async function trial(name: string, engine: Engine, width: Width, body: (c: Checks) => Promise<void>) {
  const c = new Checks(name, engine, width);
  try { await body(c); } catch (e) { c.that("the walk reaches its end", false, String(e).slice(0, 700), "no stop on the way"); }
  finally { await closeVisits(); }
  if (c.wrong.length) throw new Error(`${c.wrong.length} wrong\n` + c.wrong.join("\n"));
}

let rig: Rig, plain: Browser, keeping: Browser | undefined, keepingFails = "", made = 0, offer: Promise<{ id: number; placement: number }> | undefined;
const funnels: Record<string, Promise<string>> = {}, open = new Set<Visit>();
const FIELDS: Record<string, string> = { one: "string", three: "string", txt: "string", zip: "string", blank: "string", car: "string", num: "number", numblank: "number", lvl: "number", calm: "number", sum: "number", cnt: "number", amt_min: "number", amt_max: "number" };

export async function startWorld() { rig = await startRig(); plain = await chromium.launch({ args: ARGS }); }
export async function stopWorld() { await closeVisits(); await keeping?.close(); await plain?.close(); await rig?.stop(); }
async function closeVisits() { for (const v of open) await v.page.context().close().catch(() => {}); open.clear(); }
/** A browser that keeps a left page in memory: the whole Chromium; the small headless one never does. */
async function keeper(): Promise<Browser> {
  if (!keeping && !keepingFails) try { keeping = await chromium.launch({ channel: "chromium", args: ARGS, ignoreDefaultArgs: ["--disable-back-forward-cache"] }); } catch (e) { keepingFails = String(e).slice(0, 160); }
  return keeping ?? plain;
}

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
  await Promise.all(promises);
  const text = await res.text();
  if (!res.ok) throw new Error(`set-up: ${method} ${path}: ${res.status} ${text.slice(0, 700)}`);
  return text ? JSON.parse(text) : {};
}
const partner = () => offer ??= (async () => {
  const o = await api("POST", "/offers", { offer_name: "Receiver T455", provider: "Receiver", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["pl-receiver-t455"], calls_provider_api: true, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  await api("PATCH", "/offers/" + o.id, { endpoint_production: LEAD, endpoint_staging: LEAD, request_method: "POST", static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: END, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } });
  await api("POST", `/offers/${o.id}/payload-schemas`, {
    schema_json: { version: 1, root: { type: "object", children: Object.entries(FIELDS).map(([f, type]) => ({ path: "lead." + f, name: f, type, required: false, source: "answer", internal_field: f })) } },
    carrier_parse_json: { carriers_path: "carriers", fields: { carrier_name: "name", bid: "bid" } }
  });
  await api("POST", `/offers/${o.id}/test`, { environment: "production", sample_answers: { one: "x", three: "y" } });
  return { id: o.id, placement: (await api("GET", "/offers/" + o.id)).placements[0].id };
})();

/** `boxes` on screen `place`; a text question before it (place 2) and one after it. */
async function make(engine: Engine, boxes: Obj[], place: 1 | 2): Promise<string> {
  const slug = `t455b-${++made}`, to = await partner();
  const screen = (name: string, components: Obj[]) => api("POST", "/sections", {
    section_name: `${slug} ${name}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Screen " + name, continue_mode: "button",
    content_json: { components: [...components, { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }] }, selected_offers: [to.id],
    answer_maps: components.filter((q) => FIELDS[q.internal_field]).map((q) => ({ question_id: q.question_id, question_key: q.question_key, internal_field: q.internal_field, answer_type: q.answer_type, offer_id: to.id, offer_payload_field_path: "lead." + q.internal_field, provider_expected_type: FIELDS[q.internal_field], required_for_offer: false }))
  });
  const text = (key: string) => [ask("FreeTextQuestion", key, "string", {}, { required: true })];
  const all = [...(place === 2 ? [await screen("first", text("one"))] : []), await screen("boxes", boxes), await screen("last", text("three"))];
  const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
  const auction = await api("POST", "/auctions", { auction_name: "Split " + slug, quote_id: q.id, status: "active" });
  await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: to.placement, static_order: 0, enabled: true }] });
  const f = q.funnels[0], variant = "/variants/" + f.variants[0].public_id;
  await api("PUT", variant, { sections: all.slice(1).map((s, position) => ({ section_id: s.id, position })) });
  await api("PATCH", variant, { auction_id: auction.id }).catch(() => api("PUT", variant, { auction_id: auction.id }));
  await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: all[0]!.id }] });
  if (engine === "older") await markOlderEngine(rig.bindings.DB, f.public_id);
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  return slug;
}

/** What a person sees of one question: the text or place of every box and handle, the sentences and labels, what is marked. */
export interface Look { values: string[]; now: string[]; words: string; marked: string[]; list: string; track: string }
const LOOK = (ids: string[]) => `(() => { const out = {};
  for (const id of ${JSON.stringify(ids)}) {
    const q = document.querySelector('[data-lg-question="' + id + '"]'); if (!q) { out[id] = null; continue; }
    const all = [q, ...q.querySelectorAll("*")], seen = (e) => e.checkVisibility({ checkVisibilityCSS: true });
    const boxes = all.filter((e) => /^(INPUT|SELECT)$/.test(e.tagName) && seen(e)), rails = boxes.filter((e) => e.type === "range"), list = q.querySelector("[data-lg-other-panel]");
    const picked = (e) => e.selectedOptions[0] ? e.selectedOptions[0].textContent.trim() : "";
    out[id] = { values: boxes.map((e) => e.tagName === "SELECT" ? picked(e) : e.value), now: rails.map((e) => e.getAttribute("aria-valuenow") || ""), words: q.innerText.replace(/\\s+/g, " ").trim(),
      marked: all.filter((e) => seen(e) && (e.getAttribute("aria-checked") === "true" || e.getAttribute("aria-pressed") === "true")).map((e) => e.textContent.trim()),
      list: !list ? "none" : !seen(list) ? "closed" : "open: " + picked(list), track: rails.length ? all.map((e) => e.getAttribute("style") || "").join("|") : "" };
  } return out; })()`;
const STORED = `(() => { const out = {}; for (const key of Object.keys(sessionStorage)) { try { for (const [name, a] of Object.entries(JSON.parse(sessionStorage[key]).answers || {})) out[name] = a.value + " " + a.answer_source; } catch {} } return Object.fromEntries(Object.entries(out).sort()); })()`;
const WHERE = (box: string) => `(() => { const seen = (e) => { if (!e || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.right > 0 && r.left < innerWidth; };
  for (const [name, id] of [["first", "q_one"], ["last", "q_three"], ["boxes", ${JSON.stringify(box)}]]) if ([...document.querySelectorAll('[data-lg-question="' + id + '"]')].some(seen)) return name;
  return document.body && document.body.innerText.includes(${JSON.stringify(END)}) ? "end" : "none"; })()`;

export interface Told { answers: Record<string, string[]>; defaults: string[]; continues: number; errors: number }
export class Visit {
  all: Obj[] = []; asked = 0; refused: string[] = [];
  private last = Date.now(); private began = rig.everything().length; private hold = false; private let_ = () => {}; private gate = Promise.resolve();
  constructor(readonly page: Page, readonly engine: Engine, readonly width: Width, readonly url: string, readonly ids: string[]) {}

  static async open(engine: Engine, width: Width, boxes: Obj[], o: { place?: 1 | 2; keeps?: boolean } = {}): Promise<Visit> {
    const place = o.place ?? 2, slug = await (funnels[engine + place + JSON.stringify(boxes)] ??= make(engine, boxes, place));
    const from = o.keeps ? await keeper() : plain;
    const ctx = await from.newContext(width === 390 ? { viewport: { width, height: 844 }, userAgent: PHONE, hasTouch: true, isMobile: true } : { viewport: { width, height: 900 }, userAgent: DESK });
    await ctx.route("https://partner-*.example/**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "{}" }));
    await ctx.route("http://elsewhere.localhost/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Elsewhere</title><p>Another site</p>" }));
    const page = await ctx.newPage(), v = new Visit(page, engine, width, `${rig.origin}/lg/${slug}`, boxes.map((b) => b.question_id));
    open.add(v); page.setDefaultTimeout(8000);
    page.on("response", (r) => { if (r.status() >= 400) v.refused.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    page.on("request", (r) => { const path = new URL(r.url()).pathname; if (r.method() === "POST") v.last = Date.now(); if (path === "/lg/track") try { v.all.push(...JSON.parse(r.postData() ?? "{}").events); } catch { v.all.push({ event_type: "a track nobody can read" }); } });
    await ctx.route("**/lg/runtime/**", async (r) => { if (MAIN[engine].test(new URL(r.request().url()).pathname)) { v.asked++; if (v.hold) await v.gate; } await r.fallback(); });
    const res = await page.goto(v.url, { waitUntil: "commit" });
    if (res?.status() !== 200) throw new Error("set-up: visitor page " + res?.status());
    await v.started();
    if (place === 2) { await v.type(v.box("one"), "Start"); await v.goOn("boxes"); }
    await v.at("boxes");
    return v;
  }
  async until(what: string, done: () => boolean | Promise<boolean>, ms = 9000) {
    const end = Date.now() + ms;
    while (!await done()) { if (Date.now() > end) throw new Error(`${what} did not come; screen ${await this.where()}; refused ${N(this.refused)}; the page says ${N(await this.page.evaluate("document.body.innerText.replace(/\\s+/g, ' ').slice(0, 260)").catch(() => "nothing"))}`); await this.page.waitForTimeout(40); }
  }
  where = () => (this.page.evaluate(WHERE(this.ids[0]!)) as Promise<string>).catch(() => "none");
  at = (screen: string) => this.until("screen " + screen, async () => await this.where() === screen).then(() => this.page.waitForTimeout(450));
  /** The script's first word on the page that stands there now. */
  async started(not?: string) { await this.until("the script's first word", () => this.all.some((e) => e.event_type === "section_view" && e.page_view_id !== not)); await this.page.waitForTimeout(500); }
  box = (field: string) => this.page.locator(`input[data-lg-field="${field}"], [data-lg-field="${field}"] input:not([type="range"]), input[data-lg-question="q_${field}"], [data-lg-question="q_${field}"] input:not([type="range"])`).first();
  rail = (field: string) => this.page.locator(`input[type="range"][data-lg-field="${field}"], [data-lg-field="${field}"] input[type="range"], [data-lg-question="q_${field}"] input[type="range"]`).first();
  button = (words: string) => this.page.locator("button:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).first();
  press = (what: Locator) => this.width === 390 ? what.tap() : what.click();
  /** Real keys in place of what stands there; "" empties the box. Then the field is left by a press on the page's margin. */
  async type(box: Locator, keys: string) {
    await this.press(box); await this.page.keyboard.press("ControlOrMeta+a");
    if (keys) await this.page.keyboard.type(keys, { delay: 20 }); else await this.page.keyboard.press("Delete");
    if (this.width === 390) await this.page.touchscreen.tap(4, 840); else await this.page.mouse.click(4, 896);
    await this.page.waitForTimeout(600);
  }
  async goOn(to: string) { await this.press(this.button("Continue")); await this.at(to); }
  async back() { await this.press(this.page.locator("[data-lg-back]:visible").first()); await this.at("boxes"); }
  look = () => this.page.evaluate(LOOK(this.ids)) as Promise<Record<string, Look>>;
  stored = () => this.page.evaluate(STORED) as Promise<Record<string, string>>;
  async quiet() { const from = Date.now(); while (Date.now() - from < 8000 && (Date.now() - from < 700 || Date.now() - this.last < 1200)) await this.page.waitForTimeout(50); }
  /** Does `move`; gives back what the page told from then on. After a new load the old page's late words are left out. */
  async during(move: () => Promise<unknown>, newPage = false): Promise<Obj[]> {
    await this.quiet();
    const n = this.all.length, was = this.all.at(-1)?.page_view_id;
    await move();
    if (newPage) await this.started(was);
    await this.at("boxes"); await this.quiet();
    return this.all.slice(n).filter((e) => !newPage || e.page_view_id !== was);
  }
  reload = () => this.during(() => this.page.reload({ waitUntil: "commit" }), true);
  /** Really to another address, and the browser's Back; this browser loads the page anew. */
  awayAndBack = () => this.during(async () => { await this.page.goto("http://elsewhere.localhost/"); await this.page.goBack({ waitUntil: "commit" }); }, true);
  /** The same where the browser may keep the page: "" when the very same page came back, else the browser's reason. */
  async awayAndBackKept(): Promise<string> {
    if (keepingFails) return "no whole Chromium here: " + keepingFails;
    await this.quiet(); await this.page.evaluate("window.t455 = 1");
    await this.page.goto("http://elsewhere.localhost/");
    await this.page.evaluate("history.back()").catch(() => {});
    const home = new URL(this.url).pathname;
    await this.until("the page after Back", async () => await this.page.evaluate("location.pathname").catch(() => "") === home);
    await this.page.waitForTimeout(1200);
    if (await this.page.evaluate("window.t455 === 1")) return "";
    return "the browser loaded it anew: " + N(await this.page.evaluate("(performance.getEntriesByType('navigation')[0] || {}).notRestoredReasons || 'no reason given'"));
  }
  /** The two events a browser sends when it puts a page away and brings it back; the page itself stays. */
  keptByHand = () => this.during(() => this.page.evaluate(`for (const name of ["pagehide", "pageshow"]) dispatchEvent(new PageTransitionEvent(name, { persisted: true }))`));
  /** A reload with the main script held back; what `meanwhile` does happens before it runs. */
  reloadHeld = (meanwhile: () => Promise<unknown>) => this.during(async () => {
    this.asked = 0; this.hold = true; this.gate = new Promise((done) => { this.let_ = done; });
    await this.page.reload({ waitUntil: "commit" });
    await this.until("the held script's request", () => this.asked > 0); await this.at("boxes");
    await meanwhile(); this.hold = false; this.let_();
  }, true);
  /** The last screen answered, the end reached: every lead partner two got in this visit. */
  async finish(): Promise<Obj[]> {
    await this.at("last"); await this.type(this.box("three"), "Done"); await this.press(this.button("Continue"));
    await this.until("the end", async () => /end|none/.test(await this.where()), 20_000); await this.quiet();
    return this.leads();
  }
  leads = (): Obj[] => rig.everything().slice(this.began).filter((r) => r.partner === 2).map((r) => { try { return JSON.parse(r.body).lead ?? {}; } catch { return { unreadable: r.body.slice(0, 200) }; } });
  told(events = this.all): Told {
    const answers: Record<string, string[]> = {};
    for (const e of events) if (e.event_type === "answer_change") (answers[e.internal_field] ??= []).push(`${e.answer_value_normalized} ${e.answer_source}`);
    return { answers: Object.fromEntries(Object.entries(answers).sort()), defaults: events.filter((e) => e.event_type === "answer_default_applied").map((e) => `${e.internal_field} ${e.answer_value_normalized}`).sort(), continues: events.filter((e) => e.event_type === "continue_click").length, errors: events.filter((e) => /error|invalid/.test(String(e.event_type))).length };
  }
}
/** The same answers told, each value once, however often it was told: for laying a visit beside an ordinary one. */
export const once = (t: Told) => Object.fromEntries(Object.entries(t.answers).map(([f, all]) => [f, [...new Set(all)]]));
