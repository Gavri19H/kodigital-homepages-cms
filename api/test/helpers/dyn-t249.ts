// T249: an auction's Offer rules, changed in another window. Written from the page of the order alone.
// Here = the auction's page in Chromium; there = the set-up's own send, without If-Match.
import type { Locator, Page } from "playwright";
import { EDITOR, next, openStage, words, type Obj, type Stage, type Tab } from "./t39-stage";
import { API } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { until } from "./dyn-t128-page";
import { LINE } from "./dyn-t228";
import { picture } from "./cms-design";

if (process.env.HAND_PICTURES) process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export { LINE, picture, until, type Page };
export const LOST = "Save not confirmed. Try again.";

/* ---------- pieces, unchanged from TEST-PIECES.md ---------- */
type Mine = (method: string, path: string) => boolean;
const N = JSON.stringify, nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export async function notWhole(item: Locator): Promise<string> { check(await item.count() === 1, "one element to measure", await item.count());
  return item.evaluate((e: any) => { const w = globalThis as any, d = w.document, r = e.getBoundingClientRect(), by: string[] = [];
    let left = Math.max(r.left, 0), top = Math.max(r.top, 0), right = Math.min(r.right, w.innerWidth), bottom = Math.min(r.bottom, w.innerHeight);
    for (let p = w.getComputedStyle(e).position === "fixed" ? null : e.parentElement; p && p !== d.body && p !== d.documentElement; p = p.parentElement) {
      const c = w.getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue;
      if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); }
      if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; }
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) by.push("not drawn");
    if (left > r.left + 1 || top > r.top + 1 || right < r.right - 1 || bottom < r.bottom - 1) by.push("cut by the window or a scrolling area");
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.matches("input, textarea")) by.push("its own words are cut");
    if (!by.length) for (const x of [r.left + 4, r.left + r.width / 2, r.right - 4]) for (const y of [r.top + 3, r.top + r.height / 2, r.bottom - 3]) {
      const hit = d.elementFromPoint(x, y);
      if (!hit || !e.contains(hit) && !hit.contains(e)) by.push("covered by " + (hit?.outerHTML.slice(0, 80) ?? "nothing")); }
    return by.length ? JSON.stringify({ by, left: r.left, top: r.top, right: r.right, bottom: r.bottom, window: [w.innerWidth, w.innerHeight] }) : "";
  }); }
export const lineCount = (item: Locator): Promise<number> => item.evaluate((e: any) => {
  const d = e.ownerDocument, walker = d.createTreeWalker(e, 4), lines: { top: number; bottom: number }[] = []; for (let n; (n = walker.nextNode());) {
    if (!n.data.trim() || n.parentElement.closest("svg") || !n.parentElement.checkVisibility()) continue;
    const range = d.createRange(); range.selectNodeContents(n);
    for (const b of range.getClientRects()) if (b.width > 0 && !lines.some(l => Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top) >= 1)) lines.push(b);
  } return lines.length; });
export type Way = "right" | "refused" | "lost" | "late";
export interface Asked { way: Way; path: string; body: string; match: string; status: number }
function cutReader() { const win = globalThis as any, real = win.fetch.bind(win); win.fetch = async (...args: any[]) => {
    const reply = await real(...args); if (!reply.headers.has("x-test-cut")) return reply; const bytes = new Uint8Array(await reply.arrayBuffer());
    let sent = false; return new win.Response(new win.ReadableStream({ pull(c: any) {
      if (!sent) { sent = true; c.enqueue(bytes); } else c.error(new TypeError("network error"));
    } }, { highWaterMark: 0 }), { status: reply.status, headers: reply.headers }); }; }
export async function answers(s: Stage, p: Tab, mine: Mine, refusal = () => Response.json({ error: "x".repeat(200) }, { status: 422 })) {
  const it = { way: "right" as Way, asked: [] as Asked[], release: () => {} }; await p.addInitScript(cutReader);
  await p.route(u => u.origin === EDITOR, async route => { const r = route.request(), u = new URL(r.url());
    if (!mine(r.method(), u.pathname)) return route.fallback(); const way = it.way, headers = await r.allHeaders(), body = r.postData() ?? "";
    it.way = "right"; // one press, one answer: the next Save is an ordinary one again
    const one: Asked = { way, path: u.pathname, body, match: headers["if-match"] ?? "", status: 0 };
    const held = way === "late" ? new Promise<void>(done => { it.release = done; }) : null;
    it.asked.push(one); p.sent.push({ method: r.method(), path: u.pathname + u.search, status: 0, body });
    const reply = way === "refused" ? refusal() : await s.ask(u.pathname + u.search, { method: r.method(), headers, body });
    const words = await reply.text(); one.status = p.sent.at(-1)!.status = reply.status; // from here on it is stored
    await held; const cut: Record<string, string> = way === "lost" ? { "x-test-cut": "1", "content-length": String(Buffer.byteLength(words)) } : {};
    await route.fulfill({ status: reply.status, headers: { ...Object.fromEntries(reply.headers), ...cut }, body: way === "lost" ? words.slice(0, 1) : words }).catch(() => {});
  }); return it; }
export function countRows(s: Stage, table: string) { s.db.exec(`CREATE TEMP TABLE IF NOT EXISTS test_writes(t TEXT);
    CREATE TEMP TRIGGER IF NOT EXISTS test_u_${table} AFTER UPDATE ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;
    CREATE TEMP TRIGGER IF NOT EXISTS test_i_${table} AFTER INSERT ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;`);
  return () => Number((s.db.prepare("SELECT count(*) AS n FROM test_writes WHERE t = ?").get(table) as { n: number }).n); }

/* ---------- the world of one trial ---------- */
export const AUCTION = "Leads split";
const FUNNEL = "Fresh start";
export const LONG = "Everybody who comes from the winter campaign on Facebook";
interface Entry { method: string; path: string; body: string | null; match: string; status: number }
export interface Rule extends Obj { public_id: string; rule_name: string; rule_type: string; priority: number; status: string }

export async function world(o: { full?: boolean } = {}) {
  const s = await openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true });
  const shared = await s.section("First", [words("First"), next()]), own = await s.section("Plans", [words("Plans"), next()]);
  const q = await s.funnel(FUNNEL, shared, [own]);
  const auction = String((await s.send("POST", "/auctions", { auction_name: AUCTION, quote_id: s.rowId("leadgen_quotes", q.id), status: "active" })).public_id);
  const base = `/variants/${q.variant}/rules`;
  const make = (rule_name: string, rule_type: string, priority: number, status = "active") =>
    s.send("POST", base, { rule_name, rule_type, priority, status, match_mode: "all", conditions_json: { groups: [] } });
  const winter = String((await make("Winter", "eligibility", 1)).public_id), renters = String((await make("No renters", "disqualification", 3)).public_id);
  if (o.full) await make(LONG, "auction_entry", 7, "disabled");
  const rules = () => s.db.prepare("SELECT * FROM leadgen_funnel_rules ORDER BY id").all() as Rule[];
  const one = (id: string) => rules().find(r => r.public_id === id);
  return { s, quote: q.id, auction, winter, renters, rules, one, first: { winter: one(winter), renters: JSON.stringify(one(renters)) },
    there: (change: Obj) => s.send("PATCH", `${base}/${winter}`, change),
    close: async () => { try { await s.close(); } finally { s.db.close(); } } };
}
export type World = Awaited<ReturnType<typeof world>>;
export const short = (r?: Rule) => r ? [r.rule_name, r.rule_type, r.priority, r.status].join(", ") : "none";

/* ---------- here: the auction's page ---------- */
export const WINDOW = "#lg-frr-modal";
const drawn = (p: Page | Locator, css: string) => p.locator(css).filter({ visible: true });
export const row = (p: Page, name: string) => drawn(p, "[data-frr-row]").filter({ has: p.getByText(name, { exact: true }) });
export const inRow = (p: Page, name: string, button: string) => row(p, name).locator("button, a").filter({ hasText: new RegExp(`^\\s*${button}\\s*$`), visible: true });
export const inWindow = (p: Page, button: string) => drawn(p, WINDOW).locator("button").filter({ hasText: new RegExp(`^\\s*${button}\\s*$`), visible: true });
export const nameBox = (p: Page) => p.locator("#lg-frr-name");

export async function here(w: World, width: number, before?: (p: Tab) => Promise<unknown>) {
  const p = await w.s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15_000);
  // The CMS's font comes from the whole worker on the admin address, as an operator's browser meets it (as in dyn-t117-editor).
  await p.route(u => u.origin === EDITOR, async route => {
    if (route.request().resourceType() !== "font") return route.fallback();
    const at = new URL(route.request().url()), res = await app.fetch(new Request(at.href, { headers: route.request().headers() }), { ...w.s.env, ADMIN_HOST: at.hostname } as never, ctxCapture().ctx);
    return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
  });
  await before?.(p);
  const log: Entry[] = [], byRequest = new Map<unknown, Entry>();
  p.on("request", r => { const u = new URL(r.url()); if (!u.pathname.startsWith(API) || /\/preview\b/.test(u.pathname)) return;
    const e = { method: r.method(), path: u.pathname, body: r.postData(), match: r.headers()["if-match"] ?? "", status: 0 }; log.push(e); byRequest.set(r, e); });
  p.on("response", r => { const e = byRequest.get(r.request()); if (e) e.status = r.status(); });
  const writes = (from = 0) => log.slice(from).filter(e => e.method !== "GET");
  let frozen = -1;
  /** After a refusal nothing leaves the page before the next press. */
  const quiet = () => { if (frozen >= 0) check(log.length === frozen, "a request after the 412, before the next press", log.slice(frozen)); };
  async function load() {
    quiet(); frozen = -1;
    if (p.url() === "about:blank") await p.goto(`${EDITOR}/admin/leadgen/auction/${w.auction}/edit?tab=rules&screen=scr-funnel-offer-rules`); else await p.reload();
    await drawn(p, "#lg-frr-quote").waitFor();
    const rest = () => p.waitForLoadState("networkidle"); await rest();
    await p.locator("#lg-frr-quote").selectOption(w.quote); await rest();
    await p.locator("#lg-frr-funnel").selectOption({ label: FUNNEL }); await rest();
    await p.locator("#lg-frr-variant").selectOption({ label: "A" }); await rest();
    await row(p, "No renters").waitFor(); await settle(p);
  }
  async function edit(name: string) { await inRow(p, name, "Edit").click(); await nameBox(p).waitFor();
    check(await until(p, () => nameBox(p).inputValue(), v => v === name, 3000) === name, "the window opened with " + name, await nameBox(p).inputValue()); await settle(p); }
  /** One press, one request, its answer. */
  async function send(press: () => Promise<unknown>, want: "412" | "stored") {
    quiet(); frozen = -1; const from = log.length; await press();
    const all = await until(p, () => writes(from), l => l.some(e => e.status), 6000);
    await p.waitForTimeout(400); const now = writes(from), status = now[0]?.status ?? 0;
    check(all.length && now.length === 1 && (want === "412" ? status === 412 : status >= 200 && status < 300), want === "412" ? "expected one request, refused with 412" : "expected one request, stored", now);
    if (want === "412") { frozen = log.indexOf(now[0]!) + 1; quiet(); }
  }
  return { p, w, log, writes, load, edit, send, quiet };
}
export type Here = Awaited<ReturnType<typeof here>>;

export async function withEvidence(p: Page, name: string, body: () => Promise<void>) {
  try { await body(); } catch (e) { await picture(p, "red-" + name).catch(bad => console.log("T249 | no picture:", String(bad).slice(0, 200))); throw e; } }

/* ---------- what stands there ---------- */
export interface Seen { count: number; hits: number; text: string; gap: number; between: string[]; inWindow: boolean; under: boolean; red: string[]; open: boolean; name: string;
  buttons: { name: string; left: number; right: number; top: number; bottom: number }[]; controls: string[];
  colour: string; size: number; weight: string; font: string; grounds: string[]; top: string[] }
/** `marked`: read the element that mark() found, whatever stands in it now. */
export const look = (p: Page, line: string, marked = false) => p.evaluate(`(() => {
  const line = ${N(line)}, seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const clean = t => (t || "").replace(/\\s+/g, " ").trim(), q = (css, root) => [...(root || document).querySelectorAll(css)].filter(seen), box = e => e.getBoundingClientRect();
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const rgb = c => { const m = c.match(/[\\d.]+/g).map(Number); return m[3] === 0 ? "" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  const all = q("body *").filter(e => !e.closest("option, script, style, svg"));
  const hits = all.filter(e => clean(e.innerText) === line && ![...e.children].some(c => seen(c) && clean(c.innerText) === line));
  const e = ${marked} ? q("[data-t249-line]")[0] : hits[0];
  const win = q("${WINDOW}")[0], name = document.querySelector("#lg-frr-name"), open = !!win && !!name && seen(name);
  const named = open ? q("button", win).filter(b => /^(Save rule|Cancel|Delete)$/.test(clean(b.innerText))) : [];
  const rows = q("[data-frr-row]"), winter = rows.find(r => q("*", r).some(x => own(x) === "Winter"));
  let gap = NaN, between = [], under = false, grounds = [], controls = [];
  const s = e && getComputedStyle(e);
  if (e) {
    const range = document.createRange(); range.selectNodeContents(e); const at = range.getBoundingClientRect();
    if (open && named.length) {
      const low = Math.max(...named.map(b => box(b).bottom)); gap = at.top - low; under = gap >= 0 && win.contains(e);
      let bar = named[0]; while (!named.every(b => bar.contains(b))) bar = bar.parentElement;
      controls = [...q("button, input, select, textarea, a", bar)].filter(c => !named.includes(c)).map(c => c.tagName + " " + (c.type || ""));
    } else if (winter) {
      gap = at.top - box(winter).bottom; under = gap >= -1;
      between = rows.filter(r => r !== winter && box(r).top >= box(winter).bottom - 1 && box(r).top < at.top).map(r => clean(r.innerText).slice(0, 40));
      controls = q("button, input, select, textarea, a", e.closest("tr") || e.parentElement).map(c => c.tagName + " " + (c.type || ""));
    }
    const stop = x => open ? x.contains(name) : x.contains(winter);
    for (let x = e; x && !stop(x); x = x.parentElement) { const g = rgb(getComputedStyle(x).backgroundColor); if (g && g !== "#ffffff") grounds.push(g); }
  }
  const first = document.querySelector("#lg-frr-quote"), above = x => !!first && !!(x.compareDocumentPosition(first) & 4);
  const top = [["Back", x => /^(\\W*Back\\b|‹ ?Auctions$)/.test(clean(x.innerText)) && x.matches("a, button")], [${N(AUCTION)}, x => own(x) === ${N(AUCTION)} || x.value === ${N(AUCTION)}],
    ["Save", x => x.matches("button, input[type=submit]") && /^Save\\b/.test(clean(x.innerText || x.value)) && !/^Save rule/.test(clean(x.innerText))]].filter(([, is]) => all.some(x => above(x) && is(x))).map(([n]) => n);
  return { count: clean(document.body.innerText).split(line).length - 1, hits: hits.length, text: e ? clean(e.innerText) : "", gap: Math.round(gap * 10) / 10, between, inWindow: !!e && open && win.contains(e), under,
    red: all.filter(x => own(x) && rgb(getComputedStyle(x).color) === "#c0392b").map(own), open, name: open ? name.value : "",
    buttons: named.map(b => { const r = box(b); return { name: clean(b.innerText), left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }), controls,
    colour: s ? rgb(s.color) : "", size: s ? parseFloat(s.fontSize) : 0, weight: s ? s.fontWeight : "", font: s ? s.fontFamily : "", grounds, top };
})()`) as Promise<Seen>;

/** "" when the words stand once, where they belong, and nothing else turned red. */
export async function said(p: Page, line: string, place: "window" | "row", before: string[], name?: string): Promise<string> {
  const right = (o: Seen) => o.count === 1 && o.hits === 1 && o.under && (place === "window" ? o.inWindow : !o.inWindow && !o.between.length && o.gap <= 24) &&
    o.red.filter(r => r === line).length === 1 && o.red.every(r => r === line || before.includes(r)) && (name === undefined || o.open && o.name === name);
  const o = await until(p, () => look(p, line), right, 2500);
  return right(o) ? "" : `"${line}" once ${place === "window" ? "under the window's buttons" : "directly under Winter's row"}${name ? `, the name still ${name}` : ""}: saw ` +
    N({ count: o.count, gap: o.gap, between: o.between, inWindow: o.inWindow, red: o.red, before, open: o.open, name: o.name });
}
export async function silent(p: Page, before: string[]): Promise<string> { const o = await look(p, LINE), more = o.red.filter(r => !before.includes(r));
  return o.count || more.length ? "no LINE and no new red words expected, saw " + N({ count: o.count, more }) : ""; }
export const reds = async (p: Page) => (await look(p, LINE)).red;
export const mark = (p: Page, line: string) => p.evaluate(`(() => { const clean = t => (t || "").replace(/\\s+/g, " ").trim(), is = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && clean(e.innerText) === ${N(line)};
  const e = [...document.querySelectorAll("body *")].filter(e => is(e) && ![...e.children].some(is))[0]; e?.setAttribute("data-t249-line", ""); return !!e; })()`) as Promise<boolean>;

/* ---------- a planted fault, and out again ---------- */
/** In `code`: line, win, button(name), style(e, css), add(parent, html) and words(e, text); all of it is undone afterwards. */
export async function planted(p: Page, code: string, read: () => Promise<string>): Promise<string> {
  await p.evaluate(`(() => { const back = window.__t249 = [], line = document.querySelector("[data-t249-line]"), win = document.querySelector("${WINDOW}");
    const button = n => [...win.querySelectorAll("button")].find(b => b.checkVisibility() && b.innerText.trim() === n);
    const style = (e, css) => { const old = e.getAttribute("style"); back.push(() => old === null ? e.removeAttribute("style") : e.setAttribute("style", old));
      for (const one of css.split(";")) { const [k, v] = one.split(":"); if (v) e.style.setProperty(k.trim(), v.trim(), "important"); } };
    const add = (parent, html) => { const t = document.createElement("template"); t.innerHTML = html; const e = t.content.firstElementChild; parent.append(e); back.push(() => e.remove()); return e; };
    const words = (e, text) => { const old = [...e.childNodes]; back.push(() => e.replaceChildren(...old)); e.replaceChildren(text); };
    ${code} })()`);
  try { return await read(); } finally { await p.evaluate("for (const f of window.__t249.reverse()) f()"); }
}
