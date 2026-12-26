// The visit of T105's tests: funnels made by the admin's own routes, a real browser on the real visitor routes, real taps at a
// place, every trusted click as the window got it, and the site's own events. It does and writes down; the tests judge.
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page, type Request as Asked } from "playwright";
import admin from "../../src/admin/router";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { startRig, type Rig } from "./dyn-t11-rig";
import { ctxCapture } from "./leadgen-analytics-harness";

type Obj = Record<string, any>;
export type Name = "Welcome" | "Red" | "Blue" | "Tea" | "Cake" | "End" | "Single" | "Many" | "Box";
export type Spot = readonly [number, number];
export interface Box { l: number; t: number; r: number; b: number }
/** One trusted click as the window got it, before any script of the page. */
export interface Hit { at: number; x: number; y: number; screen: string; control: string; key: boolean }
export interface Funnel { slug: string; sections: Record<string, string> }
const NAMES: Name[] = ["Welcome", "Red", "Blue", "Tea", "Cake", "End"], OTHERS: Name[] = ["Single", "Many", "Box"];
export const WIDTHS = [390, 1280] as const;
export type Width = typeof WIDTHS[number];
const UA = {
  390: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  1280: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
};
export const T = 150_000, GAP = 80, TRIES = 8;
export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const say = (o: unknown) => JSON.stringify(o);

let rig: Rig, browser: Browser;
export let plain: Funnel, withoutButton: Funnel;
const track: Obj[] = [];
let lastTrack = 0;

/* ---------- the funnels ---------- */

export async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
  await Promise.all(promises);
  const text = await res.text();
  if (!res.ok) throw new Error(`set-up: ${method} ${path}: ${res.status} ${text.slice(0, 1500)}`);
  return text ? JSON.parse(text) : {};
}
export const goOn = { type: "ContinueButton", question_id: "go", props: { label: "Continue" } };
export interface Screen { name: Name; parts: Obj[]; auto?: boolean }
/** The page's own funnel; `redHasButton` false leaves Red's Continue to the frame. */
const makeFunnel = (slug: string, redHasButton: boolean) => makeScreens(slug, NAMES.map((name) => {
  const key = name.toLowerCase(), auto = name === "Tea" || name === "Cake";
  return { name, auto, parts: auto ? [{ type: "TwoButtonYesNo", question_id: "q_" + key, question_key: key, internal_field: key, answer_type: "boolean", required: true, props: { label: name + "?", yesLabel: "Yes", noLabel: "No" } }] : name !== "Red" || redHasButton ? [goOn] : [] };
}));
/** Any funnel: the first screen on the quote's shared page, a line with its name on every one. */
export async function makeScreens(slug: string, screens: Screen[]): Promise<Funnel> {
  const made: Obj[] = [];
  for (const { name, parts, auto } of screens) made.push(await api("POST", "/sections", { section_name: `${slug} ${name}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: name, continue_mode: auto ? "auto_advance" : "button", content_json: { components: [{ type: "TextBlock", question_id: "line", props: { role: "body", text: name } }, ...parts] } }));
  const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] }), f = q.funnels[0];
  await api("PUT", "/variants/" + f.variants[0].public_id, { sections: made.slice(1).map((s, position) => ({ section_id: s.id, position })) });
  await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit", transition: "none" }, back: { style: "text", position: "below_card", label: "Back" } } });
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: made[0]!.id }] });
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  const sections: Record<string, string> = {};
  made.forEach((s, i) => { sections[String(s.public_id)] = screens[i]!.name; sections[String(s.id)] = screens[i]!.name; });
  return { slug, sections };
}

/* ---------- a visit ---------- */

/** Runs in every page before its scripts: which screen shows, and every trusted click on the window. */
const WATCH = `(() => {
  if (window !== top) return;
  const NAMES = ${say([...NAMES, ...OTHERS])}, seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const CONTROL = "[data-lg-continue],[data-lg-vgo],[data-lg-back],[data-lg-choice],button,a,label";
  const words = (e) => (e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim();
  window.t105Screen = () => {
    if (!document.body) return "";
    const walk = document.createTreeWalker(document.body, 4);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement, name = walk.currentNode.data.trim();
      if (!NAMES.includes(name) || /SCRIPT|STYLE|TEMPLATE|TITLE/.test(el.tagName) || !seen(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.width && b.right > 0 && b.left < innerWidth) return name;
    }
    return "";
  };
  window.t105Box = (label) => {
    const all = [...document.querySelectorAll(CONTROL)].filter((e) => words(e) === label && seen(e)).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
    return all.map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
  };
  // What is picked: the marks on the screen that shows, every ticked input also when hidden, and the answers the page keeps.
  window.t105Picked = () => {
    const marks = [...document.querySelectorAll('[data-lg-choice][aria-checked="true"],[data-lg-choice][aria-pressed="true"],[data-lg-choice][class*="selected"]')].filter(seen).map(words);
    const ticked = [...document.querySelectorAll("input:checked")].filter((e) => { const s = e.closest("[data-lg-section-id]"); return !s || seen(s); }).map((e) => e.type + " " + e.value);
    const kept = [];
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("lg:")) try { for (const [f, a] of Object.entries(JSON.parse(sessionStorage.getItem(k)).answers || {})) kept.push(f + "=" + JSON.stringify(a.value)); } catch { /* another store */ }
    return { marks, ticked, kept };
  };
  window.t105Hits = []; window.t105Trail = [];
  addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const c = e.target instanceof Element && e.target.closest(CONTROL);
    window.t105Hits.push({ at: e.timeStamp, x: e.clientX, y: e.clientY, screen: window.t105Screen(), control: c ? words(c) : "nothing", key: e.detail === 0 });
  }, true);
  const look = () => { const now = window.t105Screen(); if (now && window.t105Trail.at(-1) !== now) window.t105Trail.push(now); requestAnimationFrame(look); };
  look();
})()`;

export class Visit {
  errors: string[] = [];
  constructor(readonly ctx: BrowserContext, readonly page: Page, readonly funnel: Funnel, readonly width: Width) {}
  private ask<R>(code: string): Promise<R> { return this.page.evaluate(code) as Promise<R>; }
  screen() { return this.ask<string>("window.t105Screen()").catch(() => ""); }
  trail() { return this.ask<string[]>("window.t105Trail"); }
  hits() { return this.ask<Hit[]>("window.t105Hits"); }
  picked() { return this.ask<Picked>("window.t105Picked()"); }
  boxes(label: string) { return this.ask<Box[]>(`window.t105Box(${say(label)})`); }
  async box(label: string): Promise<Box> {
    const all = await this.boxes(label);
    if (all.length !== 1) throw new Error(`set-up: ${all.length} controls "${label}" on ${await this.screen()}: ${say(all)}`);
    return all[0]!;
  }
  async until(name: Name, ms = 10_000) {
    for (const end = Date.now() + ms; await this.screen() !== name; await pause(25))
      if (Date.now() > end) throw new Error(`${name} did not come; the visitor stands on "${await this.screen()}", saw ${say(await this.trail())}, clicks ${say(await this.hits())}, errors ${say(this.errors)}`);
  }
  /** A real tap at a place: a finger on the phone, the mouse on the wide page. */
  tap([x, y]: Spot) { return this.width === 390 ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y); }
  async twice(first: Spot, second: Spot, gap = GAP) {
    if (this.width === 1280) await this.page.mouse.move(...first);
    const one = this.tap(first);
    await pause(gap);
    await Promise.all([one, this.tap(second)]);
  }
  /** One tap on a control of a screen that has stood for more than a second. */
  async walk(label: string, to: Name) { await pause(1100); await this.tap(middle(await this.box(label))); await this.until(to); }
  /** Ends the visit; the site then has every event of it. */
  async count(): Promise<string[]> {
    await this.page.goto("about:blank");
    lastTrack = Date.now();
    while (Date.now() - lastTrack < 1500) await pause(100);
    const once = new Map(track.map((e) => [e.event_id, e]));
    const lines: Record<string, number> = {};
    for (const e of once.values()) if (e.event_type === "continue_click" || e.event_type === "answer_click") {
      const line = `${this.funnel.sections[String(e.section_id)] ?? "section " + e.section_id} ${e.event_type}${e.event_type === "answer_click" ? " " + e.answer_value_normalized : ""}`;
      lines[line] = (lines[line] ?? 0) + 1;
    }
    return Object.entries(lines).map(([line, n]) => `${n}x ${line}`).sort();
  }
  async picture(name: string) {
    const to = process.env.HAND_PICTURES;
    if (to) { mkdirSync(to, { recursive: true }); await this.page.screenshot({ path: `${to}/${name}-${this.width}.png` }); }
  }
}
export const middle = (b: Box): Spot => [(b.l + b.r) / 2, (b.t + b.b) / 2];

export async function open(funnel: Funnel, width: Width, hold?: Promise<void>): Promise<Visit> {
  track.length = 0;
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, userAgent: UA[width], locale: "en-US", ...(width === 390 && { hasTouch: true, isMobile: true }) });
  const page = await ctx.newPage(), v = new Visit(ctx, page, funnel, width);
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (e) => v.errors.push(String(e)));
  await ctx.addInitScript(WATCH);
  const isAttempt = (r: Asked) => new URL(r.url()).pathname === "/lg/attempt";
  if (hold) await page.route((u) => u.pathname === "/lg/attempt", async (route) => { await hold; await route.fallback().catch(() => {}); });
  const attempt = hold ? undefined : page.waitForEvent("requestfinished", { predicate: isAttempt, timeout: 15_000 });
  attempt?.catch(() => {});
  const res = await page.goto(`${rig.origin}/lg/${funnel.slug}`);
  if (res?.status() !== 200) throw new Error("set-up: visitor page " + res?.status());
  await attempt;
  await v.until("Welcome");
  await pause(400);
  return v;
}

/** Where both screens' controls stand, measured once by a slow walk: the place that lies in both, or their far ends. */
const measured = new Map<string, Promise<Record<string, Box[]>>>();
export const LABELS: Record<Name, string> = { Welcome: "Continue", Red: "Continue", Blue: "Continue", Tea: "Yes", Cake: "Yes", End: "", Single: "", Many: "", Box: "" };
export const places = (funnel: Funnel, width: Width) => {
  const key = funnel.slug + width;
  if (!measured.has(key)) measured.set(key, (async () => {
    const v = await open(funnel, width), all: Record<string, Box[]> = {};
    try {
      for (const [i, name] of NAMES.entries()) {
        await v.until(name);
        await pause(1100);
        all[name] = LABELS[name] ? await v.boxes(LABELS[name]) : [];
        if (name === "Tea") all["Tea No"] = await v.boxes("No");
        if (NAMES[i + 1]) await v.walk(LABELS[name], NAMES[i + 1]!);
      }
    } finally { await v.ctx.close(); }
    console.log(`PLACES ${key} ${say(all)}`);
    return all;
  })());
  return measured.get(key)!;
};
export const cut = (a: Box, b: Box): Box | null => { const c = { l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) }; return c.r - c.l > 4 && c.b - c.t > 4 ? c : null; };
export async function shared(funnel: Funnel, width: Width, one: Name, two: Name): Promise<Spot> {
  const all = await places(funnel, width), both = all[one]!.length === 1 && all[two]!.length === 1 && cut(all[one]![0]!, all[two]![0]!);
  if (!both) throw new Error(`set-up: no place lies in ${one}'s and in ${two}'s control: ${say(all)}`);
  return middle(both);
}

export interface Picked { marks: string[]; ticked: string[]; kept: string[] }
export interface Seen { stands: string; picked: Picked; trail: string[]; counted: string[]; hits: string[]; errors: string[] }
export const told = (hits: Hit[]) => hits.map((h) => `${Math.round(h.at)} ms ${h.key ? "key" : `${Math.round(h.x)},${Math.round(h.y)}`} on ${h.control} (${h.screen})`);
/** What the visitor has a good second and a half after the last press. */
export async function after(v: Visit, ms = 1500): Promise<Omit<Seen, "counted">> { await pause(ms); return { stands: await v.screen(), trail: await v.trail(), hits: told(await v.hits()), picked: await v.picked(), errors: v.errors }; }

/** `then` = what the visitor does a second after the pair, before it is looked at once more.
 *  Two taps 80 ms apart, the first on `one`'s control and the second on `two`'s, on a fresh visit each time until that is what the browser made of them. */
export async function pair(row: string, funnel: Funnel, width: Width, one: Name, two: Name, reach: (v: Visit) => Promise<void>, spots: () => Promise<readonly [Spot, Spot]>, then?: (v: Visit) => Promise<void>): Promise<Seen> {
  const [first, second] = await spots(), tries: string[] = [];
  for (let i = 0; i < TRIES; i++) {
    const v = await open(funnel, width);
    try {
      await reach(v);
      const before = (await v.hits()).length;
      await v.twice(first, second);
      const now = await after(v, then ? 1000 : 1500), [a, b, more] = (await v.hits()).slice(before);
      const good = a && b && !more && b.at - a.at >= 60 && b.at - a.at <= 160 && a.screen === one && a.control === LABELS[one] && b.screen === two && b.control === LABELS[two];
      if (!good) { tries.push(say(now.hits.slice(before))); continue; }
      await v.picture(`row-${row.replace(/\W+/g, "-")}`);
      if (then) await then(v);
      const seen = { ...(then ? await after(v) : now), counted: await v.count() };
      console.log(`ROW ${row} ${width} try ${i + 1}: ${say(seen)}`);
      return seen;
    } finally { await v.ctx.close(); }
  }
  throw new Error(`row ${row}: inconclusive, no pair hit ${one}'s and then ${two}'s control in ${TRIES} visits: ${tries.join(" | ")}`);
}
export const same = async (funnel: Funnel, width: Width, one: Name, two: Name) => { const at = await shared(funnel, width, one, two); return [at, at] as const; };
export const toRed = (v: Visit) => v.walk("Continue", "Red");
export const toTea = async (v: Visit) => { await toRed(v); await v.walk("Continue", "Blue"); await v.walk("Continue", "Tea"); };
export async function backToWelcome(v: Visit) { await toRed(v); await v.walk("Back", "Welcome"); await pause(1100); }
/** The rows that need no pair. */
export async function once(row: string, width: Width, does: (v: Visit) => Promise<void>): Promise<Seen> {
  const v = await open(plain, width);
  try { await does(v); const now = await after(v), seen = { ...now, counted: await v.count() }; console.log(`ROW ${row} ${width}: ${say(seen)}`); return seen; } finally { await v.ctx.close(); }
}

export async function start() {
  rig = await startRig();
  // The site's own route for events, with a copy of every batch it is sent.
  const router = leadgenPublicRouter as unknown as { fetch: (r: Request, ...more: unknown[]) => Promise<Response> }, own = router.fetch;
  router.fetch = async (r, ...more) => {
    if (new URL(r.url).pathname === "/lg/track") { const batch = JSON.parse(await r.clone().text()); track.push(...(batch.events ?? [batch])); lastTrack = Date.now(); }
    return own(r, ...more);
  };
  plain = await makeFunnel("t105-plain", true);
  withoutButton = await makeFunnel("t105-frame", false);
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
}
export async function stop() { await browser?.close(); await rig?.stop(); }
