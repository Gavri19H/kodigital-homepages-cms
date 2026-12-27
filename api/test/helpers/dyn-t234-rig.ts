// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types; the exports are typed for the tests.
// T234: Launch, Activation as a person sees it (over the T117 world), a second window ("there") and a cut answer.
// Everything on the screen is found by its visible words and its place; an element belongs to the site its own label names,
// else to the one whose name alone stands with it in the smallest box around both, else to the nearest name above it.
import type { Page } from "playwright";
import { pick, settle, startWorld, type World } from "./dyn-t117-editor";
import { EDITOR } from "./t02-nothing-lost";
// This file isn't type-checked: a name that isn't exported there would be undefined here without a word (EDITOR once was: no request was seen).
for (const [name, x] of Object.entries({ EDITOR, pick, settle, startWorld })) if (typeof x === "undefined") throw new Error(`dyn-t234-rig: ${name} is undefined`);

export const LINE = "Changed in another window. Copy your change, reload, then save again.";
/** A write that switches a site On. */
export const ON = (s: { method: string; body: string | null }): boolean => s.method !== "DELETE" && /"enabled"\s*:\s*(true|1)\b/.test(s.body ?? "");
export const UNSURE = "Save not confirmed. Try again.";
export type Site = "East" | "West";
/** What is stored of a site: on or off, address, Analytics ID, and the raw line for "exactly". */
export interface Stored { on: boolean; address: string; id: string; raw: string }
export interface Change { on?: boolean; address?: string; id?: string }
/** `tag`: the If-Match header it went out with, only to read in a report. */
export interface Sent { method: string; path: string; body: string; status: number; tag: string }
export interface Rig {
  w: World; page: Page; sent: Sent[]; questions: string[];
  stored(site: Site): Stored; send(site: Site, change: Change): Promise<void>;
  /** Stores `change` immediately before the first statement of the next request that changes the store. */
  meanwhile(site: Site, change: Change, then: (s: Stored) => void): { done(): boolean };
  /** The answer to the next write is cut off after it was stored. */
  cutNext(): Promise<void>; wasCut(): Promise<string>;
  /** The next write never arrives: nothing is stored. It stands in `sent` with status -1. */
  loseNext(): void;
  /** While on, every write that switches a site On gets the check's own 409 (asked once of a funnel without pages) and isn't stored. */
  refuse(on: boolean, status?: number): Promise<void>;
  reload(): Promise<void>; close(): Promise<void>;
}

export const EYES = String.raw`window.T234 = (() => {
  const S = ["East", "West"];
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1 && s.clipPath !== "inset(50%)"; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/[▸▾›]/g, " ").replace(/\s+/g, " ").trim();
  const root = () => [...document.querySelectorAll('[data-panel="activation"]')].find(seen) || document.body;
  const box = e => { const g = document.createRange(); g.selectNodeContents(e); const a = g.getBoundingClientRect(); return a.height ? a : e.getBoundingClientRect(); };
  const NAMES = () => window.T234names || {};
  const head = site => [...root().querySelectorAll("*")].filter(e => seen(e) && !e.closest("option, select, svg, output, a") && own(e) === (NAMES()[site] || site)).sort((a, b) => box(a).top - box(b).top)[0];
  const names = e => { const L = [e.getAttribute("aria-label"), e.title, e.placeholder, ...[...(e.labels || [])].map(l => l.innerText)]; for (const id of (e.getAttribute("aria-labelledby") || "").split(" ")) if (id) L.push(document.getElementById(id)?.innerText);
    return L.filter(Boolean).map(t => t.replace(/\s+/g, " ").trim()); };
  const before = e => { for (let p = e, i = 0; p && i < 3 && p !== root(); p = p.parentElement, i++) { let s = p.previousSibling; while (s && !(s.textContent || "").trim()) s = s.previousSibling; if (s) return s.textContent.replace(/\s+/g, " ").trim(); } return ""; };
  const nm = s => NAMES()[s] || s, word1 = (t, s) => new RegExp("\\b" + nm(s) + "\\b").test(t);
  const heads = p => [...p.querySelectorAll("*")].filter(x => S.some(s => own(x) === nm(s)) && seen(x) && !x.closest("option, select, svg, output, a"));
  const siteOf = e => {
    const N = names(e), by = S.filter(s => N.some(t => word1(t, s))); if (by.length === 1) return by[0];
    for (let p = e; p && root().contains(p); p = p.parentElement) { const H = heads(p), has = S.filter(s => H.some(x => own(x) === nm(s))); if (has.length === 1) return has[0]; if (has.length > 1) break; }
    const b = e.getBoundingClientRect(), m = b.top + b.height / 2, H = heads(root()).filter(x => box(x).top - 6 <= m).sort((a, c) => box(c).top - box(a).top)[0];
    return H && root().contains(e) ? S.find(s => own(H) === nm(s)) : "";
  };
  const inside = (e, site) => siteOf(e) === site;
  const field = (site, word) => [...root().querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea")].filter(e => { if (!seen(e)) return false; const N = names(e); return [...N, before(e)].some(t => t.startsWith(word)) && inside(e, site); })[0];
  const toggle = site => [...root().querySelectorAll("input[type=checkbox], [role=switch], [role=checkbox]")].filter(e => (seen(e) || e.closest("label") && seen(e.closest("label"))) && inside(e, site))[0];
  const button = (site, word) => [...root().querySelectorAll("button, [role=button]")].filter(e => seen(e) && inside(e, site) && e.innerText.replace(/\s+/g, " ").trim() === word)[0];
  const is = e => e.type === "checkbox" ? e.checked : (e.getAttribute("aria-checked") || e.getAttribute("aria-pressed")) === "true";
  const mark = (e, key) => { document.querySelectorAll("[data-t234-" + key + "]").forEach(x => x.removeAttribute("data-t234-" + key)); if (e) e.setAttribute("data-t234-" + key, ""); return !!e; };
  const says = re => [...document.querySelectorAll("body *")].filter(e => seen(e) && !e.closest("script, style, option") && re.test(own(e)));
  const lines = site => root() && [...root().querySelectorAll("*")].filter(e => seen(e) && !e.closest("script, style, option, svg") && own(e) && inside(e, site)).map(own);
  const red = () => [...document.querySelectorAll("body *")].filter(e => seen(e) && own(e) && !e.closest("script, style, option, button") && (() => { const c = getComputedStyle(e).color.match(/[0-9.]+/g).map(Number); return c[0] > 140 && c[1] < 90 && c[2] < 90; })()).map(own);
  return { seen, own, root, box, head, siteOf, inside, field, toggle, button, is, mark, says, lines, red };
})();
(() => { const real = window.fetch; window.fetch = async function (input, init) {
  const method = String(init?.method || input?.method || "GET").toUpperCase(), url = String(input?.url || input), answer = await real.apply(this, arguments);
  if (!window.__t234cut || method === "GET" || /preview|check|validate|compare|\/plan\b/i.test(url)) return answer;
  window.__t234cut = false; const all = await answer.arrayBuffer(); window.__t234was = method + " " + url + " " + answer.status; // stored: the whole answer was here
  // Head, content-length and one byte arrive, then the connection breaks; dyn-t234-1-second compares it with a really cut answer.
  let n = 0; const head = new Headers(answer.headers); head.set("content-length", String(Math.max(2, all.byteLength)));
  const cut = new Response(new ReadableStream({ pull(c) { if (!n++) c.enqueue(new Uint8Array(all.slice(0, 1))); else return new Promise(go => setTimeout(() => { c.error(new TypeError("network error")); go(); }, 30)); } }, { highWaterMark: 0 }), { status: 200, headers: head });
  for (const [k, v] of Object.entries({ url: answer.url, type: answer.type, redirected: answer.redirected })) Object.defineProperty(cut, k, { value: v });
  return cut;
}; })();`;

const CHANGES = /^\s*(insert|update|delete|replace)\b/i;
/** env.DB with an ear for the first statement that changes the store. */
export function listen(env: any, before: () => Promise<void>): void {
  const db = env.DB, INNER = Symbol("inner"), SQL = Symbol("sql");
  const wrap = (st: any, sql: string): any => new Proxy(st, { get(t, k) {
    if (k === INNER) return t; if (k === SQL) return sql; const v = t[k]; if (typeof v !== "function") return v;
    if (k === "bind") return (...a: unknown[]) => wrap(t.bind(...a), sql);
    if (["run", "all", "first", "raw"].includes(String(k))) return async (...a: unknown[]) => { if (CHANGES.test(sql)) await before(); return t[k](...a); };
    return v.bind(t);
  } });
  env.DB = new Proxy(db, { get(t, k) {
    const v = t[k]; if (typeof v !== "function") return v;
    if (k === "prepare") return (sql: string) => wrap(t.prepare(sql), sql);
    if (k === "batch") return async (L: any[]) => { if (L.some(s => CHANGES.test(s[SQL] ?? ""))) await before(); return t.batch(L.map(s => s[INNER] ?? s)); };
    if (k === "exec") return async (sql: string) => { if (CHANGES.test(sql)) await before(); return t.exec(sql); };
    return v.bind(t);
  } });
}

export const see = async (page: Page, x: string): Promise<any> => page.evaluate(`(() => { ${x.includes("return ") ? x : "return " + x} })()`);
export async function until(page: Page, x: string, what: string, ms = 8000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await see(page, x).catch(() => false)) return; await page.waitForTimeout(100); }
  throw new Error(`${what}: not seen in ${ms} ms; the page says ${JSON.stringify(await see(page, "[...T234.root().querySelectorAll('*')].filter(e => T234.seen(e) && T234.own(e)).map(T234.own)")).slice(0, 1200)}`);
}

/** The page's own list of tabs under Activation; "Per site" is there only while Analytics ID has a tab of its own. */
export async function tab(page: Page, word: string): Promise<boolean> {
  const at = page.locator("button, [role=tab]").filter({ visible: true, hasText: new RegExp(`^\\s*${word}\\s*$`) }).first();
  if (!await at.count()) return false; await at.click(); await settle(page); return true;
}
/** Launch, Activation, Sites. */
export async function toSites(page: Page): Promise<void> { await pick(page, "Launch", "Activation"); if (!await tab(page, "Sites")) throw new Error("no tab Sites under Launch, Activation"); }
/** The site's row stands open: its Save is there to see. Pressed is its own name, only when it is closed. */
export async function open(page: Page, site: Site): Promise<void> {
  if (await see(page, `!!T234.field("${site}", "Address")`)) return;
  // Not on the tab Sites (Per site, or the question before publishing): there first, as a person would.
  const at = page.locator("button, [role=tab]").filter({ visible: true, hasText: /^\s*Sites\s*$/ }).first();
  if (!await at.count()) throw new Error("no tab Sites; " + await words(page));
  if (!await at.evaluate((e: any) => [e.getAttribute("aria-selected"), e.getAttribute("aria-pressed")].includes("true"))) { await at.click(); await settle(page); }
  if (await see(page, `!!T234.field("${site}", "Address")`)) return;
  if (!await see(page, `T234.mark(T234.head("${site}"), "head")`)) throw new Error(`no row ${site} under Sites; ${JSON.stringify(await see(page, "T234.root().innerText")).slice(0, 900)}`);
  await page.locator("[data-t234-head]").click(); await until(page, `!!T234.field("${site}", "Address")`, `${site}'s row opens and shows Address`);
}
const BOX = { address: "Address", id: "Analytics ID" } as const;
async function boxOf(page: Page, site: Site, key: "address" | "id") {
  await open(page, site);
  if (!await see(page, `T234.mark(T234.field("${site}", "${BOX[key]}"), "box")`)) {
    if (key === "id") await tab(page, "Per site");
    if (!await see(page, `T234.mark(T234.field("${site}", "${BOX[key]}"), "box")`)) throw new Error(`no box ${BOX[key]} for ${site}; ${JSON.stringify(await see(page, "T234.root().innerText")).slice(0, 900)}`);
  }
  return page.locator("[data-t234-box]");
}
export async function set(page: Page, site: Site, change: Change): Promise<void> {
  if (change.on !== undefined) { await open(page, site); if (!await see(page, `T234.mark(T234.toggle("${site}"), "switch")`)) throw new Error(`no switch for ${site}`);
    if (await see(page, `T234.is(T234.toggle("${site}"))`) !== change.on) { const s = page.locator("[data-t234-switch]"); await s.click({ timeout: 3000 }).catch(() => s.evaluate((e: any) => (e.closest("label") ?? e).click())); await until(page, `T234.is(T234.toggle("${site}")) === ${change.on}`, `${site}'s switch goes ${change.on ? "on" : "off"}`); } }
  for (const key of ["address", "id"] as const) if (change[key] !== undefined) { const b = await boxOf(page, site, key); await b.fill(change[key]!); }
}
/** Switch and boxes as they stand on the screen now. */
export async function shown(page: Page, site: Site): Promise<Required<Change>> {
  await open(page, site); const on = await see(page, `T234.is(T234.toggle("${site}"))`), address = await (await boxOf(page, site, "address")).inputValue(), id = await (await boxOf(page, site, "id")).inputValue();
  await open(page, site); return { on, address, id };
}
export const words = async (page: Page): Promise<string> => String(await see(page, "T234.root().innerText")).replace(/\s+/g, " ").slice(0, 1500);

/** SAVE: the row open, its Save, then Publish anyway or Turn off if asked, until the page's write is answered and the page stands still. */
export async function save(r: Rig, site: Site, o: { cut?: boolean; /** Answer a question once, never press it again after a failure. */ once?: boolean } = {}): Promise<Sent[]> {
  const { page } = r, from = r.sent.length; await open(page, site);
  if (!await see(page, `T234.mark(T234.button("${site}", "Save"), "save")`)) throw new Error(`no Save in ${site}'s row; ${await words(page)}`);
  await page.locator("[data-t234-save]").click();
  const end = Date.now() + 15_000; let quiet = Date.now(), was = "", pressed = 0;
  while (Date.now() < end) {
    const anyway = page.getByRole("button", { name: /^(Publish anyway|Turn off)$/ }).filter({ visible: true }).first();
    if (pressed < (o.once ? 1 : 3) && await anyway.count() && await anyway.isEnabled().catch(() => false)) {
      r.questions.push(String(await anyway.evaluate((e: any) => (e.closest("dialog, [role=dialog], [role=alertdialog], section, .card") ?? e.parentElement).innerText)).replace(/\s+/g, " ").trim());
      await anyway.click(); pressed++; quiet = Date.now(); await anyway.waitFor({ state: "hidden", timeout: 3000 }).catch(() => {}); continue;
    }
    const L = r.sent.slice(from), now = L.map(s => s.status).join(); if (now !== was) { was = now; quiet = Date.now(); }
    if (L.length && L.every(s => s.status) && Date.now() - quiet > 1400) break;
    await page.waitForTimeout(100);
  }
  if (r.sent.length === from) throw new Error(`Save in ${site}'s row sent nothing in 15 s; questions ${JSON.stringify(r.questions)}; ${await words(page)}`);
  if (o.cut) await until(page, "!!window.__t234was", "the cut answer");
  await settle(page); return r.sent.slice(from);
}

/** Under which name the store keeps the Analytics ID: proven by run 52148622597, stored under it the box shows G-OLD. */
const KEY = "ga4_measurement_id";
/** The helper's own send: the site as stored, with only `change` in it. */
async function sendSite(w: World, site: Site, change: Change, raw: string): Promise<void> {
  const x = JSON.parse(raw) as { enabled: number; slug: string | null; more: string | null } | null, more = JSON.parse(x?.more ?? "null") as Record<string, unknown> | null;
  await w.kit.send("PUT", `/quotes/${w.id}/activation/${site.toLowerCase()}`, { enabled: change.on ?? x?.enabled === 1, slug: change.address ?? x?.slug ?? null, settings_overrides: change.id === undefined ? more : { ...more, [KEY]: change.id } });
}

/** Member cover; East On at join with G-OLD, stored by the helper's own send; West never switched on. */
export async function startRig(width: number): Promise<Rig> {
  const w = await startWorld(width), db = w.kit.database, page = w.page, sent: Sent[] = [], byRequest = new Map<unknown, Sent>();
  const WRITE = (q: { method: string; path: string }) => q.method !== "GET" && !/preview|check|validate|compare|\/plan\b/i.test(q.path);
  let no409 = "";
  let before: null | (() => Promise<void>) = null;
  listen(w.kit.env, async () => { const go = before; before = null; if (go) await go(); });
  await page.addInitScript({ content: EYES });
  page.on("request", q => { const at = new URL(q.url()), path = at.pathname + at.search; if (at.origin !== EDITOR || q.method() === "GET" || /preview|check|validate|compare|\/plan\b/i.test(path)) return;
    const s = { method: q.method(), path, body: q.postData() ?? "", status: 0, tag: q.headers()["if-match"] ?? "" }; sent.push(s); byRequest.set(q, s); });
  page.on("requestfailed", q => { const s = byRequest.get(q); if (s && !s.status) s.status = -1; });
  page.on("response", a => { const s = byRequest.get(a.request()); if (s) s.status = a.status(); });
  const raw = (site: Site) => db.prepare("SELECT enabled, slug, settings_overrides_json AS more FROM leadgen_site_quotes WHERE site_id = ?").get(site.toLowerCase()) as { enabled: number; slug: string | null; more: string | null } | undefined;
  const r: Rig = {
    w, page, sent, questions: [],
    stored: site => { const x = raw(site); return { on: x?.enabled === 1, address: x?.slug ?? "", id: /G-[A-Z0-9]+/.exec(x?.more ?? "")?.[0] ?? "", raw: JSON.stringify(x ?? null) }; },
    async send(site, change) { await sendSite(w, site, change, r.stored(site).raw); },
    meanwhile(site, change, then) { let done = false; before = async () => { await r.send(site, change); then(r.stored(site)); done = true; }; return { done: () => done }; },
    async cutNext() { await page.evaluate("window.__t234was = ''; window.__t234cut = true"); }, wasCut: () => page.evaluate("window.__t234was || ''") as Promise<string>,
    loseNext() { w.kit.rule.refuse = q => { if (!WRITE(q)) return null; w.kit.rule.refuse = null; return "lost"; }; },
    async refuse(on, status = 409) {
      if (!on) { w.kit.rule.refuse = null; return; }
      if (status === 409 && !no409) { const q = await w.kit.send("POST", "/quotes", { quote_name: "Empty", funnel_name: "Empty", activity: "quote_funnel", verticals: ["health"] });
        const a = await w.kit.ask(`/api/admin/leadgen/quotes/${q.public_id}/activation/west`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true, slug: "empty", settings_overrides: null }) });
        no409 = (await a.text()).replaceAll(String(q.public_id), w.id); if (a.status !== 409) throw new Error(`set-up: the check answered ${a.status}, not 409: ${no409.slice(0, 400)}`); }
      w.kit.rule.refuse = q => WRITE(q) && ON({ method: q.method, body: q.body }) ? new Response(status === 409 ? no409 : JSON.stringify({ ok: false, error: `Refused with ${status}.` }), { status, headers: { "content-type": "application/json" } }) : null;
    },
    async reload() { await page.goto("about:blank"); await page.goto(w.edit); await settle(page); await toSites(page); },
    close: () => w.close(),
  };
  await r.send("East", { on: true, address: "join", id: "G-OLD" });
  const now = r.stored("East"); if (!now.on || now.address !== "join" || now.id !== "G-OLD") throw new Error("set-up: East is not On at join with G-OLD: " + now.raw);
  await r.reload();
  const first = await shown(page, "East"); if (!first.on || first.address !== "join" || first.id !== "G-OLD") throw new Error("set-up: the page doesn't show East as stored: " + JSON.stringify(first) + "; stored " + r.stored("East").raw);
  await r.reload(); // looking opened East: every trial starts on a screen nobody has touched
  sent.length = 0; r.questions.length = 0; return r;
}
/** A picture for the hand of the reader, only on GitHub. */
export async function photo(page: Page, name: string): Promise<void> { const dir = process.env.HAND_PICTURES; if (dir) await page.screenshot({ path: `${dir}/t234-${name.toLowerCase().replace(/\W+/g, "-")}-${page.viewportSize()!.width}.png` }); }
/** The head line of each site: its name and the state read on the same line (On, Off). */
export const heads = (page: Page): Promise<Record<Site, { state: string; line: string } | null>> => see(page, `return Object.fromEntries(["East", "West"].map(s => { const h = T234.head(s); if (!h) return [s, null]; const b = T234.box(h), m = b.top + b.height / 2;
  const line = [...T234.root().querySelectorAll("*")].filter(e => T234.seen(e) && e !== h && T234.own(e) && !e.closest("svg, option") && Math.abs(T234.box(e).top + T234.box(e).height / 2 - m) < 10).map(T234.own); return [s, { state: line.find(t => /^(On|Off)$/.test(t)) ?? "", line: line.join(" ") }]; }))`);
