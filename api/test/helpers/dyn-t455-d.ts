// T455.2-9, -10, -12: what moves between visitor screens. The rig of T11 (its database, its admin routes, its visitor server,
// used unchanged), funnels and partners of these cases' own, and a visitor whose eyes, presses, events and leads are written down.
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import { startRig } from "./dyn-t11-rig";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";
import { ctxCapture } from "./leadgen-analytics-harness";

export type Obj = Record<string, any>;
export type Engine = "older" | "newer";
export type End = "last page" | "thank you" | "offers";
export type Width = 390 | 1280;
export interface Rect { x: number; y: number; w: number; h: number }
/** What a person sees now. screen: the visible "SCREEN x" names; "end" when none is there and the funnel is through. */
export interface View { screen: string; words: string[]; shown: string[]; back: boolean; places: Record<string, number[]>; url: string }
export interface Sent { to: string; body: Obj }

export const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
export const THANKS = "We will call you", CARDS = ["Harborline Cover", "Fernhill Mutual"];
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
// Without a name of its own the browser calls itself headless, and the page's guard refuses such a visitor's end as a robot (403).
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const FIELDS = ["pick_one", "pick_two", "how_many", "note"];

/* ---------- the lines of a case ---------- */
export class Lines {
  private bad: string[] = [];
  constructor(private name: string, private width: number) {}
  private put(what: string, want: unknown, saw: unknown, right: boolean) {
    const s = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v) ?? "nothing").slice(0, 420);
    process.stdout.write(`T455 | ${this.name} | ${what} ${this.width} | wanted ${s(want)} | saw ${s(saw)} | ${right ? "ok" : "WRONG: " + what}\n`);
    if (!right) this.bad.push(`${what}: wanted ${s(want)}, saw ${s(saw)}`);
  }
  is(what: string, want: unknown, saw: unknown) { this.put(what, want, saw, JSON.stringify(want) === JSON.stringify(saw)); }
  ok(what: string, want: string, right: boolean, saw: unknown) { this.put(what, want, saw, right); }
  note(what: string, saw: unknown) { process.stdout.write(`T455 | ${this.name} | NOTE ${what} ${this.width} | ${(typeof saw === "string" ? saw : JSON.stringify(saw) ?? "nothing").slice(0, 1200)}\n`); }
  notHere(why: string) { process.stdout.write(`T455 | ${this.name} | NOT HERE: ${why} ${this.width}\n`); }
  /** One part of the case; a step that breaks is a wrong line of its own and the other parts still run. */
  async part(what: string, work: () => Promise<void>) {
    try { await work(); } catch (e) { this.put(what + ": every step can be made", "yes", String(e).split("\n")[0]!, false); }
  }
  end() { if (this.bad.length) throw new Error(`${this.bad.length} wrong\n` + this.bad.join("\n")); }
}

/* ---------- the parts of a screen ---------- */
export const title = (name: string): Obj => ({ type: "QuestionHeadline", question_id: "h_" + name, props: { text: "SCREEN " + name } });
export const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
export const go: Obj = { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } };
export const pick = (key: string, answers: string[], movesOn: boolean): Obj => ({
  type: "ButtonAnswerGroup", question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "enum", required: true,
  props: { label: "Pick one", auto_advance: movesOn }, choices: answers.map((label) => ({ label, value: label.toLowerCase().replace(/\W+/g, "_"), analytics_id: label.toLowerCase().replace(/\W+/g, "_") })) });
export const box = (type: "NumberInputQuestion" | "FreeTextQuestion", key: string): Obj => ({
  type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type: type === "NumberInputQuestion" ? "number" : "string", required: true, props: { label: "Your answer" } });
/** back: the place of Back; "off" is a funnel that has no Back at all. */
export interface Plan {
  /** A pop-up that opens as soon as screen `on` (0 is the first) is entered while this condition holds. */ popup?: { on: number; when: Obj; components: Obj[] };
  engine: Engine; screens: Obj[][]; back?: string; fallback?: boolean; end?: End; moments?: boolean;
  /** Progress is remembered for a new tab. */ remember?: boolean;
  /** Links that open a screen (0 is the first), and for whom. */ links?: { on: number; who: "anyone" | "returning" }[];
  /** Funnel B: this answer opens it. */ other?: { field: string; value: string; screens: Obj[][] } }
/** How the visitor comes to the funnel: the address typed, or a link pressed on a page of another site or of this one. */
export type Came = "typed" | "other site" | "same site";

/* ---------- in the page ---------- */
const EYES = `(() => {
  const mine = window.__t455 = { frames: [], clicks: [], downs: [], shift: 0 };
  const seen = (e) => { if (!e || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth; };
  const place = (e) => { const r = e.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  const clean = (e) => (e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim();
  const screenOf = (e) => (/SCREEN (\\w+)/.exec(e.closest("[data-lg-section]")?.textContent ?? "") ?? [])[1] ?? "no screen";
  const what = (e) => { if (!e || !e.closest) return "nothing"; const c = e.closest("[data-lg-choice]") ?? e.closest("label"); if (c) return "answer " + clean(c) + " on " + screenOf(c);
    const b = e.closest("button,a"); return b ? "button " + clean(b) + " on " + screenOf(b) : "no control on " + screenOf(e); };
  mine.under = (x, y) => what(document.elementFromPoint(x, y));
  mine.focused = () => what(document.activeElement);
  mine.choices = () => [...document.querySelectorAll("[data-lg-choice]")].filter(seen).map((e) => { const r = e.getBoundingClientRect(); return { text: clean(e), x: r.x, y: r.y, w: r.width, h: r.height }; });
  mine.see = () => {
    const words = [], places = {}, screens = new Set();
    if (!document.body) return { screen: "nothing", words, shown: [], back: false, places, url: location.href };
    const walk = document.createTreeWalker(document.body, 4);
    while (walk.nextNode()) {
      const t = walk.currentNode.data.replace(/\\s+/g, " ").trim(), e = walk.currentNode.parentElement;
      if (!t || /SCRIPT|STYLE|TEMPLATE|NOSCRIPT|OPTION/.test(e.tagName) || !seen(e)) continue;
      words.push(t); places["words " + t] = place(e);
      const m = /SCREEN (\\w+)/.exec(t); if (m) screens.add(m[1]);
    }
    for (const r of ["header", "progress", "footer"]) { const e = document.querySelector('[data-frame-region="' + r + '"]'); if (seen(e)) places[r] = place(e); }
    const card = [...document.querySelectorAll(".lg-question-card,[data-lg-section]")].find(seen); if (card) places.card = place(card);
    const shown = [...document.querySelectorAll("input:not([type=radio]):not([type=checkbox]):not([type=hidden]),textarea")].filter(seen).map((e) => e.value);
    const picked = [...document.querySelectorAll("input:checked")].map((e) => e.closest("[data-lg-choice]") ?? e.closest("label") ?? e.labels?.[0]).filter(seen);
    for (const e of new Set([...picked, ...[...document.querySelectorAll('[aria-checked="true"],[aria-pressed="true"],[aria-selected="true"]')].filter(seen)])) shown.push(clean(e));
    const through = document.querySelector('[data-lg-complete="1"]') && !document.querySelector('[data-lg-auction="pending"]');
    return { screen: [...screens].join("+") || (through ? "end" : "nothing"), words, shown: [...new Set(shown)], back: [...document.querySelectorAll("[data-lg-back]")].some(seen), places, url: location.href };
  };
  addEventListener("click", (e) => { if (!e.isTrusted) return; const one = { at: performance.now(), on: what(e.target) }; mine.clicks.push(one);
    // Kept in the tab, so that it can still be read once the page is left.
    if (mine.keep) sessionStorage.t455 = JSON.stringify([...JSON.parse(sessionStorage.t455 ?? "[]"), { ...one, screen: mine.see().screen }]); }, true);
  addEventListener("pointerdown", (e) => { if (e.isTrusted) mine.downs.push({ at: performance.now(), on: what(e.target) }); }, true);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) mine.shift += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
  let was = "";
  const look = () => {
    requestAnimationFrame(look);
    if (!document.body || mine.frames.length > 400) return;
    const s = mine.see(); if (!s.places.card || !/^\\w+$/.test(s.screen) || s.screen === "nothing") return;
    const head = s.places["words SCREEN " + s.screen] ?? [];
    const now = JSON.stringify([s.screen, s.places.card[1], head[1], s.back]);
    if (now !== was) { was = now; mine.frames.push({ at: Math.round(performance.now()), screen: s.screen, card: s.places.card[1], head: head[1], back: s.back }); }
  };
  requestAnimationFrame(look);
})()`;
export interface Frame { at: number; screen: string; card: number; head: number; back: boolean }

export async function openGround() {
  const rig = await startRig(), log: Sent[] = [], inner = globalThis.fetch;
  const answers: Record<string, Obj> = { "taker.example": { status: "ok" }, "nobody.example": { list: [] },
    "lister.example": { list: CARDS.map((name, i) => ({ name, price: 20 - i * 5, link: "https://lister.example/go/" + i })) } };
  const read = (s: string): Obj => { try { return JSON.parse(s); } catch { return { raw: s }; } };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const ask = new Request(input, init), host = new URL(ask.url).hostname;
    if (host === "moments.example" || answers[host]) { log.push({ to: host.split(".")[0]!, body: read(await ask.text()) }); return Response.json(answers[host] ?? { ok: true }); }
    return inner(input, init);
  });
  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
    await Promise.all(promises);
    const words = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${words.slice(0, 600)}`);
    return words ? JSON.parse(words) : {};
  }
  const offers: Partial<Record<End, Promise<{ id: number; placement: number }>>> = {};
  const offer = (end: End) => offers[end] ??= (async () => {
    const host = end === "offers" ? "lister" : end === "thank you" ? "taker" : "nobody", url = `https://${host}.example/lead`;
    const o = await api("POST", "/offers", { offer_name: host, provider: host, activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback", placements: ["pl-" + host], calls_provider_api: true, cap_enabled: false,
      ...(end === "thank you" ? { bid_source: "static", offer_type: "cpl", static_bid_value: 5, static_bid_currency: "USD" } : { bid_source: "response", offer_type: "cpc" }) });
    await api("PATCH", "/offers/" + o.id, { endpoint_production: url, endpoint_staging: url, request_method: "POST",
      ...(end === "thank you" && { static_logo_url: "/media/x.png", static_brand_name: "Receiver", static_headline: THANKS, static_subheadline: "Within a day", send_only_json: { display: "send_only", accept: { kind: "any_ok" } } }) });
    await api("POST", `/offers/${o.id}/payload-schemas`, {
      schema_json: { version: 1, root: { type: "object", children: FIELDS.map((f) => ({ path: "lead." + f, name: f, type: f === "how_many" ? "number" : "string", required: false, source: "answer", internal_field: f })) } },
      carrier_parse_json: { carriers_path: "list", fields: { carrier_name: "name", bid: "price", click_url: "link" } } });
    await api("POST", `/offers/${o.id}/test`, { environment: "production", sample_answers: { note: "x" } });
    return { id: o.id as number, placement: (await api("GET", "/offers/" + o.id)).placements[0].id as number };
  })();

  let made = 0;
  /** A funnel of these screens on the wanted engine; its address. Every quote opens with its shared first page: screen 1. */
  async function funnel(p: Plan): Promise<string> {
    const slug = "t455d-" + ++made, to = p.end && await offer(p.end), ids: number[] = [], names: string[] = [];
    for (const [i, components] of [...p.screens, ...p.other?.screens ?? []].entries()) {
      const s = await api("POST", "/sections", { section_name: `${slug} ${i + 1}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: `${slug} ${i + 1}`,
        continue_mode: components.some((c) => c.type === "ContinueButton") ? "button" : "auto_advance", content_json: { components }, selected_offers: to ? [to.id] : [],
        answer_maps: to ? components.filter((c) => c.internal_field).map((c) => ({ question_id: c.question_id, question_key: c.question_key, internal_field: c.internal_field, answer_type: c.answer_type, offer_id: to.id,
          offer_payload_field_path: "lead." + c.internal_field, provider_expected_type: c.answer_type === "number" ? "number" : "string", required_for_offer: false })) : [] });
      ids.push(s.id); names.push(s.public_id);
    }
    const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] }), f = q.funnels[0], v = f.variants[0].public_id;
    await api("PUT", "/variants/" + v, { sections: ids.slice(1, p.screens.length).map((section_id, position) => ({ section_id, position })) });
    let auctionOf: unknown;
    if (to) {
      const auction = await api("POST", "/auctions", { auction_name: "Auction " + slug, quote_id: q.id, status: "active" });
      auctionOf = auction.id;
      await api("PUT", `/auctions/${auction.id}/offers`, { offers: [{ offer_placement_id: to.placement, static_order: 0, enabled: true }] });
      await api("PATCH", "/variants/" + v, { auction_id: auction.id }).catch(() => api("PUT", "/variants/" + v, { auction_id: auction.id }));
    }
    let second: Obj | undefined;
    if (p.other) {
      const made = await api("POST", `/quotes/${q.public_id}/funnels`, { funnel_name: "Funnel B " + slug }); second = (made.public_id ? made : made.funnel) as Obj;
      const at = "/variants/" + second.variants[0].public_id;
      await api("PUT", at, { sections: ids.slice(p.screens.length).map((section_id, position) => ({ section_id, position })) });
      if (to) { const { auction_id } = await api("GET", "/variants/" + v).catch(() => ({}) as Obj), id = auction_id ?? auctionOf; await api("PATCH", at, { auction_id: id }).catch(() => api("PUT", at, { auction_id: id })); }
      await api("PUT", `/quotes/${q.public_id}/default-funnel`, { funnel_id: f.public_id });
      await api("POST", `/quotes/${q.public_id}/routing-rules`, { status: "active", match_mode: "all", priority: 1, rule_name: "opens B", conditions_json: { groups: [{ field: p.other.field, op: "eq", value: p.other.value }] }, target_funnel_id: second.public_id });
    }
    if (p.remember) await api("PUT", "/dyn/l12/flow?quote_id=" + q.public_id, { v: 1, remember: { days: 30 }, ...(p.links && { links: p.links.map((l, i) => ({ id: "link_" + i, section: names[l.on]!, who: l.who })) }) });
    for (const one of [f, ...second ? [second] : []]) await api("PUT", `/funnels/${one.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
      back: { style: p.back === "off" ? "hidden" : "text", position: p.back === "off" ? "in_card" : p.back ?? "in_card", label: "Back", history_fallback: p.fallback ?? false } } });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: ids.slice(0, 1).map((section_id) => ({ section_id })) });
    if (p.moments) {
      const id = "11111111-1111-4111-8111-111111111111", ready = (name: string, ref: string) => ({ name, source: { template: "{{v:a}}", spans: { a: { var: "ready:" + ref } } } });
      const at = `/dyn/l11/quotes/${q.public_id}/connectors`, now = await api("GET", at);
      await api("PUT", at, { v: 1, connectors: [{ id, name: "Moments", kind: "web", web: { method: "POST", url: "https://moments.example/m", headers: [], body: "json" } }],
        plan: ["screen_seen", "answer", "button_tapped", "quote_completed"].map((moment) => ({ moment, cells: [{ key: "cell-" + moment.replace(/_/g, "-"), connector_id: id, event: moment, rules: {}, fields: [{ name: "moment", source: { const: moment } },
          ...(moment === "answer" ? [ready("question", "m_question_key"), ready("given", "m_answer")] : [])] }] })), ...("revision" in now && { revision: now.revision }) });
    }
    for (const one of [f, ...second ? [second] : []]) await (p.engine === "older" ? markOlderEngine : markNewerEngine)(rig.bindings.DB, one.public_id);
    if (p.popup) {
      const box = await api("POST", "/sections", { section_name: slug + " pop-up", headline_text: slug + " pop-up", activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", display_mode: "popup", content_json: { components: p.popup.components } });
      await api("PUT", "/dyn/l7/settings?quote=" + q.public_id, { rules: [{ id: "on-entry", popup: box.public_id, trigger: { kind: "condition", condition: p.popup.when }, where: [names[p.popup.on]!], once: false, shape: "card" }] });
    }
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    return slug;
  }

  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
  const open = new Set<Visitor>();

  class Visitor {
    page!: Page; events: Obj[] = []; auctions = 0; errors: string[] = []; path: string[] = [];
    private from = log.length; private asked = 0; private lastTrack = 0; private lastPress = 0;
    private letGo: () => void = () => {};
    constructor(readonly engine: Engine, readonly width: Width) {}
    async start(slug: string, held: boolean, came: Came, earlier: boolean) {
      const phone = this.width < 768, gate = new Promise<void>((r) => { this.letGo = r; });
      const ctx = await browser.newContext({ viewport: { width: this.width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, userAgent: phone ? UA : DESKTOP });
      open.add(this);
      const page = this.page = await ctx.newPage(); page.setDefaultTimeout(8000);
      page.on("pageerror", (e) => this.errors.push(e.message));
      page.on("request", (r) => {
        const at = new URL(r.url()).pathname; if (r.method() !== "POST") return;
        if (at === "/lg/track") { this.lastTrack = Date.now(); this.events.push(...(read(r.postData() ?? "").events ?? [])); }
        if (/auction/.test(at)) this.auctions++;
      });
      await ctx.route(/^https:\/\/moments\.example\//, async (route) => {
        if (route.request().method() === "POST") log.push({ to: "moments", body: read(route.request().postData() ?? "") });
        await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, json: {} });
      });
      await ctx.route("**/before-the-funnel", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><p>START PAGE</p>" + (came === "typed" ? "" : `<a href="${rig.origin}/lg/${slug}">To the funnel</a>`) }));
      await page.route("**/lg/runtime/**", async (route) => {
        if (MAIN[this.engine].test(new URL(route.request().url()).pathname)) { this.asked++; if (held) await gate; }
        await route.fallback();
      });
      await page.addInitScript(EYES);
      if (earlier) { await ctx.route("**/long-before", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><p>LONG BEFORE</p>" })); await page.goto(rig.origin + "/long-before"); }
      await page.goto((came === "other site" ? "http://elsewhere.example" : rig.origin) + "/before-the-funnel");
      const link = page.locator("a");
      const answer = came === "typed" ? await page.goto(`${rig.origin}/lg/${slug}`, { waitUntil: "commit" })
        : (await Promise.all([page.waitForNavigation({ waitUntil: "commit" }), phone ? link.tap() : link.click()]))[0];
      if (answer?.status() !== 200) throw new Error("visitor page: " + answer?.status());
      await this.until("screen 1", async () => /^\w+$/.test((await this.see()).screen.replace("nothing", "+")));
      this.path.push((await this.see()).screen);
      await this.until("the main script of the " + this.engine + " engine", () => this.asked > 0);
      if (!held) await this.runs();
      return this;
    }
    /** The same visitor opens the funnel in a new tab; the page's script comes `late` ms after it is asked for. */
    async newTab(late: number) {
      const url = this.page.url(), page = await this.page.context().newPage(); page.setDefaultTimeout(8000); await page.addInitScript(EYES);
      let ran = false;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/lg/track") ran = true; });
      await page.route("**/lg/runtime/**", async (route) => { if (MAIN[this.engine].test(new URL(route.request().url()).pathname)) await sleep(late); await route.fallback(); });
      this.page = page; await page.goto(url, { waitUntil: "commit" });
      await this.until("the script's first word in the new tab", () => ran); return this.rests();
    }
    async until(what: string, done: () => boolean | Promise<boolean>, ms = 9000) { for (const end = Date.now() + ms; !await done();) { if (Date.now() > end) throw new Error(what + " did not come " + this.errors.join(" ")); await sleep(20); } }
    /** The script has started: it told that the first screen is seen. */
    async runs() { await this.until("the script's first word", () => this.events.some((e) => e.event_type === "section_view")); await sleep(300); }
    async release() { if (this.events.length) throw new Error("the script ran although it was held"); this.letGo(); await this.runs(); await sleep(300); }
    see = () => this.page.evaluate("window.__t455 ? window.__t455.see() : { screen: 'nothing', words: [], shown: [], places: {}, back: false, url: location.href }").catch(() => ({ screen: "nothing", words: [], shown: [], back: false, places: {}, url: this.page.url() })) as Promise<View>;
    /** The site the page says the visitor came from. */
    cameFrom = () => this.page.evaluate("document.referrer ? new URL(document.referrer).origin === location.origin ? 'same site' : 'other site' : 'typed'") as Promise<Came>;
    choices = () => this.page.evaluate("window.__t455.choices()") as Promise<(Rect & { text: string })[]>;
    under = (p: number[]) => this.page.evaluate(`window.__t455.under(${p[0]}, ${p[1]})`) as Promise<string>;
    clicks = () => this.page.evaluate("window.__t455.clicks") as Promise<{ at: number; on: string }[]>;
    frames = () => this.page.evaluate("window.__t455.frames") as Promise<Frame[]>;
    shift = () => this.page.evaluate("window.__t455.shift") as Promise<number>;
    /** What stands there once nothing has changed for `calm` ms. */
    async rests(calm = 700): Promise<View> {
      let now = await this.see(), since = Date.now();
      for (const end = Date.now() + 9000; Date.now() < end && (Date.now() - since < calm || now.screen === "nothing");) {
        await sleep(60); const next = await this.see();
        if (JSON.stringify(next) !== JSON.stringify(now)) { now = next; since = Date.now(); }
      }
      if (this.path.at(-1) !== now.screen) this.path.push(now.screen);
      return now;
    }
    async comes(screen: string) { await this.until("screen " + screen, async () => (await this.see()).screen === screen); if (this.path.at(-1) !== screen) this.path.push(screen); }
    async rect(words: string): Promise<Rect> {
      const b = this.page.locator("button, a, label, [data-lg-choice]").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).filter({ visible: true }).first();
      await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!; return { x: r.x, y: r.y, w: r.width, h: r.height };
    }
    /** One press of a finger or of the mouse at a place. */
    private async down(p: number[], n: number) {
      if (this.width < 768) return this.page.touchscreen.tap(p[0]!, p[1]!);
      const { mouse } = this.page; await mouse.down({ clickCount: n }); await mouse.up({ clickCount: n });
    }
    async at(p: number[]) { if (this.width >= 768) await this.page.mouse.move(p[0]!, p[1]!); this.lastPress = Date.now(); await this.down(p, 1); }
    async press(words: string) { const r = await this.rect(words); await this.at([r.x + r.w / 2, r.y + r.h / 2]); }
    /** The same place twice; what each press landed on and the time between them, as the page itself saw it. */
    async twice(p: number[], gap: number): Promise<string> {
      const before = (await this.clicks()).length;
      if (this.width >= 768) await this.page.mouse.move(p[0]!, p[1]!);
      const one = this.down(p, 1); await sleep(gap); this.lastPress = Date.now(); await Promise.all([one, this.down(p, 2)]);
      await sleep(80);
      const got = (await this.clicks()).slice(before);
      return got.map((c, i) => (i ? `+${Math.round(c.at - got[0]!.at)} ms ` : "") + c.on).join(", then ") || "no click came";
    }
    /** Two fingers at one place: the second goes down `gap` ms after the first and comes up `up` ms after the first. What the page saw. */
    async longSecond(p: number[], gap: number, up: number) {
      const count = (list: string) => this.page.evaluate(`window.__t455.${list}.length`) as Promise<number>, downs = await count("downs"), clicks = await count("clicks");
      const phone = this.width < 768, cdp = phone ? await this.page.context().newCDPSession(this.page) : undefined, { mouse } = this.page;
      if (!phone) await mouse.move(p[0]!, p[1]!);
      const began = Date.now(), until = (ms: number) => sleep(Math.max(0, began + ms - Date.now())), one = this.down(p, 1);
      await until(gap); const two = cdp ? cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p[0]!, y: p[1]! }] }) : mouse.down({ clickCount: 2 });
      await until(up); this.lastPress = Date.now(); await Promise.all([one, two, cdp ? cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) : mouse.up({ clickCount: 2 })]);
      await sleep(80);
      const saw = await this.page.evaluate(`[window.__t455.downs.slice(${downs}), window.__t455.clicks.slice(${clicks})]`) as { at: number; on: string }[][], first = saw[1]![0]?.at ?? 0;
      return { downs: saw[0]!.map((h) => ({ ms: Math.round(h.at - first), on: h.on })), clicks: saw[1]!.map((h) => ({ ms: Math.round(h.at - first), on: h.on })) };
    }
    focused = () => this.page.evaluate("window.__t455.focused()") as Promise<string>;
    /** The visitor's Tab key until this control has the focus; `wait` ms are given to the page to put it there itself. What has it then. */
    async tabTo(control: RegExp, wait = 0): Promise<string> {
      let now = await this.focused();
      for (const end = Date.now() + wait; !control.test(now) && Date.now() < end; now = await this.focused()) await sleep(5);
      for (let i = 0; i < 6 && !control.test(now); i++) { await this.page.keyboard.press("Tab"); now = await this.focused(); }
      return now;
    }
    /** So long after the last press. */
    async sincePress(ms: number) { await sleep(Math.max(0, this.lastPress + ms - Date.now())); }
    async types(value: string) {
      const b = this.page.locator("input:not([type=hidden]), textarea").filter({ visible: true }).first();
      if (this.width < 768) await b.tap(); else await b.click();
      await b.press("Control+a"); await b.press("Delete"); await b.pressSequentially(value, { delay: 12 });
    }
    async pressBack() { const b = this.page.locator("[data-lg-back]").filter({ visible: true }).first(); this.lastPress = Date.now(); if (this.width < 768) await b.tap(); else await b.click(); }
    /** The browser's own Back. */
    async browserBack() { await this.page.goBack({ waitUntil: "commit", timeout: 3000 }).catch(() => null); return this.rests(); }
    stored = (): Promise<Record<string, string>> => this.page.evaluate(`(() => { const out = {};
      for (const k of Object.keys(sessionStorage)) { try { for (const [n, a] of Object.entries(JSON.parse(sessionStorage[k]).answers ?? {})) out[n] = String(a.value); } catch {} }
      return Object.fromEntries(Object.entries(out).sort()); })()`);
    /** Everything told has gone out: the page collects its events for 800 ms before it sends them, so a shorter wait misses the last ones. */
    async quiet() { const t = Date.now(); while (Date.now() - t < 6000 && (Date.now() - t < 1500 || Date.now() - this.lastTrack < 1000)) await sleep(50); }
    /** The events as type, question and answer. */
    told(from = 0) { return this.events.slice(from).map((e) => [e.event_type, e.internal_field, e.answer_value_normalized].filter((x) => x !== undefined && x !== null && x !== "").join(" ")); }
    sent(): Sent[] { return log.slice(this.from); }
    /** Every request to a partner's own address (the moments' connection aside). */
    partners() { return this.sent().filter((s) => s.to !== "moments").map((s) => `${s.to}.example ${JSON.stringify(s.body.lead ?? s.body)}`); }
    leads() { return this.sent().filter((s) => s.to !== "moments").map((s) => s.body.lead ?? s.body); }
    moments() { return this.sent().filter((s) => s.to === "moments").map((s) => [s.body.moment, s.body.question, s.body.given].filter(Boolean).join(" ")); }
    async picture(name: string) { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await this.page.screenshot({ path: `${dir}/t455-${name}-${this.engine}-${this.width}.png` }); } }
    async close() { this.letGo(); open.delete(this); await this.page.context().close(); }
  }
  return {
    funnel, visit: (slug: string, engine: Engine, width: Width, held = false, came: Came = "typed", /** One more page lies in the history, before the page with the link. */ earlier = false) => new Visitor(engine, width).start(slug, held, came, earlier),
    async closeVisits() { await Promise.all([...open].map((v) => v.close().catch(() => undefined))); },
    async stop() { await browser.close(); await rig.stop(); }
  };
}
export type Ground = Awaited<ReturnType<typeof openGround>>;
export type Visitor = Awaited<ReturnType<Ground["visit"]>>;
