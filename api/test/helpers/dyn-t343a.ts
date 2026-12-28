// T343.1, trial A. First the proven pieces of TEST-PIECES.md, unchanged and in their order; below the line OWN what no piece does.
import type { Locator, Page } from "playwright";
import { EDITOR, type Stage, type Tab } from "./t39-stage";
type At = Page | Locator;
type Mine = (method: string, path: string) => boolean;
const N = JSON.stringify, nap = (ms: number) => new Promise(r => setTimeout(r, ms));
export function check(ok: unknown, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(what + " — saw " + N(saw)); }
// 1 OPEN
export const settle = (p: Page) => p.evaluate(`(async () => { await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
export async function openAt(s: Stage, url: string, width: number, ready: string, before?: (p: Tab) => Promise<unknown>): Promise<Tab> {
  const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15000);
  await before?.(p); // answers() goes here: its script must be in the page before the page loads
  await p.goto(url); await p.locator(ready).filter({ visible: true }).first().waitFor(); await settle(p); return p; }
export async function openTab(p: Page, tabs: string, name: string) { const tab = await byName(p, name, tabs);
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click(); await settle(p);
  check(await tab.getAttribute("aria-selected") === "true", "tab " + name + " is open", await tab.getAttribute("aria-selected")); }
// 2 NAMES
export async function byName(area: At, name: string, css = "button, a, summary, [role=button], [role=tab], [role=menuitem]") {
  const all = area.locator(css), names = await all.evaluateAll((es: any[]) => es.map(e => {
    const out: string[] = [], walker = e.ownerDocument.createTreeWalker(e, 4);
    for (let n; (n = walker.nextNode());) if (n.data.trim() && !n.parentElement.closest("svg, [aria-hidden=true]") &&
      n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push(n.data);
    return out.join(" ").replace(/\s+/g, " ").trim(); })); const hit = names.flatMap((n, i) => n === name ? [i] : []);
  check(hit.length === 1, `one "${name}" in sight`, names.filter(Boolean)); return all.nth(hit[0]!); }
// 3 PLACES
export async function toTop(inner: Locator) {
  await inner.evaluate((e: any) => { for (let up = e; up; up = up.parentElement) up.scrollTop = 0; e.ownerDocument.defaultView.scrollTo(0, 0); });
  await settle(inner.page()); }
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
export async function withoutMessages<T>(p: Page, read: () => Promise<T>): Promise<T> { const css = "[role=alert], [role=status], .form-error";
  await p.evaluate(`window.__hid = [...document.querySelectorAll(${N(css)})].map(e => [e, e.getAttribute("style")]); for (const [e] of window.__hid) e.style.setProperty("display", "none", "important")`);
  await settle(p); try { return await read(); }
  finally { await p.evaluate(`for (const [e, s] of window.__hid) s === null ? e.removeAttribute("style") : e.setAttribute("style", s)`); await settle(p); }
}
// 4 MESSAGES AND THE DOT
export const line = (at: At, words: string) => at.getByText(words, { exact: true }).filter({ visible: true });
export async function stands(it: Locator, ms = 5000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count() !== 1;) await nap(40); const first = await it.count();
  await nap(500); await settle(it.page()); const then = await it.count();
  return first === 1 && then === 1 ? "" : `the line stood ${first} times, half a second later ${then} times. The page: ${(await it.page().locator("body").innerText()).slice(0, 600)}`;
}
export async function gone(it: Locator, ms = 1000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count();) await nap(50); const left = await it.count();
  await nap(500); await settle(it.page()); const back = await it.count();
  return left ? `after ${ms} ms the line still stands ${left} times` : back ? "the line came back" : ""; }
export async function dot(p: Page, wanted: boolean, ms = 2000): Promise<string> {
  const read = () => p.locator(".studio-unsaved").evaluateAll((es: any[]) => es.filter(e =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0)
    .map(e => (globalThis as any).getComputedStyle(e).backgroundColor + " " + e.getBoundingClientRect().width));
  const right = (d: string[]) => wanted ? d.length === 1 && d[0] === "rgb(196, 122, 0) 6" : !d.length;
  if (!wanted) await nap(400); // the page draws the dot about 300 ms after the change: none yet is no proof
  let seen = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(seen);) { await nap(40); seen = await read(); }
  return right(seen) ? "" : `${wanted ? "one orange dot" : "no dot"} expected, saw ${N(seen)}`; }
// 5 THE SAVE AND ITS ANSWER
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
export async function pressAndHear(p: Page, press: Locator, mine: Mine, said: Locator): Promise<string> { let heard = false;
  const answer = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname), { timeout: 10_000 }).finally(() => { heard = true; });
  const [res] = await Promise.all([answer, press.click().then(async () => { // a screen in a live funnel asks first
    const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
    for (; !heard; await nap(50)) if (await all.count()) return all.click(); })]);
  await Promise.race([res.finished().catch(() => null), nap(3000)]); // an answer cut on the wire never "finishes"
  return stands(said); }
export const writes = (p: Tab) => p.sent.filter(w => !/preview|\/plan\b|check-save|double-count|compare/.test(w.path));
export function countRows(s: Stage, table: string) { s.db.exec(`CREATE TEMP TABLE IF NOT EXISTS test_writes(t TEXT);
    CREATE TEMP TRIGGER IF NOT EXISTS test_u_${table} AFTER UPDATE ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;
    CREATE TEMP TRIGGER IF NOT EXISTS test_i_${table} AFTER INSERT ON ${table} BEGIN INSERT INTO test_writes VALUES('${table}'); END;`);
  return () => Number((s.db.prepare("SELECT count(*) AS n FROM test_writes WHERE t = ?").get(table) as { n: number }).n); }
export async function otherWindow(s: Stage, url: string, width: number, ready: string, mine: Mine, change: (p: Tab) => Promise<unknown>, save: (p: Tab) => Promise<unknown>) {
  const p = await openAt(s, url, width, ready); try { const n = writes(p).length; await change(p); await save(p);
    const own = writes(p).slice(n).filter(w => mine(w.method, w.path));
    check(own.length === 1 && own[0]!.status === 200, "the other window saved once", own); } finally { await p.context().close(); } }
// ---------------------------------------------------------------- OWN: what no piece does
import { appendFileSync, mkdirSync } from "node:fs";
import { editSection, next, openStage, words as body } from "./t39-stage";
export const API = "/api/admin/leadgen", TITLE = "Save for every funnel?", FIRST = "A short plan for every day.", NEXT = "A short plan for every single day.";
export const WIDE = [390, 641, 768, 900, 1024, 1280];
export const START_WORDS = /Not saved yet|Changes are still unsaved|Choose Save for all/;
const HEAD = { type: "TextBlock", question_id: "t_head", props: { role: "heading", text: "Walk off the weight" } };
type Funnel = Awaited<ReturnType<Stage["funnel"]>>;
export interface World { s: Stage; p: Tab; id: string; url: string; funnels: Funnel[]; a: Awaited<ReturnType<typeof answers>>; mine: Mine; wrong: string[]; width: number; row: string; note(t: string): void }
export interface Want { funnels?: number; parts?: any[]; before?: (s: Stage, id: string, funnels: Funnel[]) => Promise<unknown>; names?: string[] }
export const button = (label: string, more: any = {}) => ({ type: "ContinueButton", question_id: "b_next1", props: { label, ...more } });
/** One section "Walk height" with a title, a text and a button, in as many LIVE funnels as asked. No browser yet. */
export async function setUp({ funnels = 1, parts, before, names = ["Walk challenge", "Forest and garden club for the whole year"] }: Want = {}) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try {
    const first = await s.section("First screen", [body("Welcome"), next(2)]);
    const id = await s.section("Walk height", parts ?? [HEAD, body(FIRST), next()]);
    const made: Funnel[] = [];
    for (let i = 0; i < funnels; i++) { const f = await s.funnel(names[i]!, first, [id]); s.link(`site${i}`, f.id, `walk${i}`); made.push(f); }
    await before?.(s, id, made); return { s, id, made };
  } catch (e) { await s.close(); throw e; } }
const FOCUSLOG = `(() => { if (top !== self) return; Error.stackTraceLimit = 40; const ids = new WeakMap(), out = window.__fl = []; let n = 0;
  const id = e => { if (!e) return "nothing"; if (e === document) return "document"; if (e === window) return "window"; if (!ids.has(e)) ids.set(e, ++n); return "#" + ids.get(e) + " " + (e.tagName || "?").toLowerCase() + (e.id ? "[" + e.id + "]" : "") + " ‘" + (e.innerText || e.getAttribute?.("aria-label") || e.name || "").replace(/\\s+/g, " ").trim().slice(0, 24) + "’" + (e.isConnected ? "" : " GONE") + (e.disabled ? " disabled" : ""); };
  const stack = () => (new Error().stack || "").split("\\n").slice(1).filter(l => !/node_modules|<anonymous>:\\d+:\\d+\\)?$|UtilityScript/.test(l)).slice(0, 6).map(l => l.trim().replace(/https?:\\/\\/[^/]+/, "")).join(" < ");
  const put = (what, st = true) => out.push(performance.now().toFixed(1) + " " + what + (st ? " :: " + stack() : "")), plus = e => e.nodeType === 1 && e.matches("button, [role=button], summary, a") && (e.textContent || "").trim() === "{+}";
  window.__flStep = t => put("STEP " + t + ": active " + id(document.activeElement) + ", window focused " + document.hasFocus(), false);
  for (const t of ["focusin", "focusout"]) addEventListener(t, e => put(t + " " + id(e.target) + ", other " + id(e.relatedTarget)), true);
  for (const t of ["mousedown", "click", "keydown"]) addEventListener(t, e => put(t + (t === "keydown" ? " " + e.key : "") + " trusted " + e.isTrusted + " detail " + e.detail + " on " + id(e.target) + ", active " + id(document.activeElement)), true);
  for (const [o, k] of [[HTMLElement.prototype, "focus"], [HTMLElement.prototype, "blur"], [HTMLDialogElement.prototype, "showModal"], [HTMLDialogElement.prototype, "close"]]) { const real = o[k]; o[k] = function (...a) { put("CALL " + k + " " + id(this) + ", active before " + id(document.activeElement)); const back = real.apply(this, a); put("  after " + k + ": active " + id(document.activeElement), false); return back; }; }
  const d = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, "disabled"); Object.defineProperty(HTMLButtonElement.prototype, "disabled", { ...d, set(v) { if (this.id === "lg-section-save") put("SET disabled=" + v + " " + id(this)); d.set.call(this, v); } });
  new MutationObserver(all => { for (const m of all) { if (m.type === "attributes") { if (m.target.id === "lg-section-save") put("seen: disabled now " + m.target.disabled + " " + id(m.target), false); continue; }
    for (const [w, l] of [["out of", m.removedNodes], ["into", m.addedNodes]]) for (const x of l) if (x.nodeType === 1) for (const e of [x, ...x.querySelectorAll("*")]) if (plus(e) || e.id === "lg-section-save") put("seen: " + id(e) + " " + w + " the page", false); } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] }); })()`;
export const flStep = (p: Page, t: string) => p.evaluate(`window.__flStep(${JSON.stringify(t)})`);
/** The same, with its editor open. */
export async function world(row: string, width: number, want: Want = {}): Promise<World> {
  const { s, id, made } = await setUp(want);
  try {
    const mine: Mine = (m, path) => m === "PATCH" && path === `${API}/sections/${id}`, url = editSection(id, made[0]?.id); let a!: World["a"];
    const p = await openAt(s, url, width, "[data-outline-row=part]", async p => { await p.addInitScript(FOCUSLOG); a = await answers(s, p, mine); });
    await nap(900); await settle(p);
    return { s, p, id, url, funnels: made, a, mine, wrong: [], width, row, note: t => console.log(`T343a ${row} ${width}px: ${t}`) };
  } catch (e) { await s.close(); throw e; } }
/** A button that opens a screen which is deleted afterwards: the store takes both in this order. */
export async function deadButton(s: Stage, id: string) {
  const gone = await s.section("Old screen", [body("Old", 9), next(9)]);
  await s.send("PATCH", `/sections/${id}`, { content_json: JSON.stringify({ components: [HEAD, body(FIRST), button("Continue", { dyn: { button_action: { do: "popup_open", popup: gone } } })] }) });
  await s.send("DELETE", `/sections/${gone}`); }
/** A step that says "" is right; everything else is kept and the case goes on. */
export async function step(w: World, what: string, go: () => Promise<unknown>): Promise<boolean> {
  try { const said = await go(); if (typeof said === "string" && said) { w.wrong.push(`${what}: ${said}`); return false; } return true; } catch (e) { w.wrong.push(`${what}: ${(e as Error).message.slice(0, 700)}`); return false; } }
export const photo = async (w: World, name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w.p.screenshot({ path: `${dir}/t343a-${name}-${w.width}.png` }).catch(() => {}); } };
export function plantLine(after: string, width: number, heard: string) { const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(`${dir}/BROKEN.md`, `${after} | PLANTED ${width} | red: ${heard.replace(/\s+/g, " ").slice(0, 300)}\n`); } }

/** The part is picked in Layers by its words; its text box by the name that stands over it. */
export async function pick(p: Page, says: string) {
  const row = () => p.locator("[data-outline-row=part]").filter({ hasText: says, visible: true }).first();
  if (!await row().count()) { await (await byName(p, "Layers")).click(); await settle(p); } await row().click(); await nap(350); await settle(p); }
export const textBox = (p: Page) => p.getByRole("textbox", { name: /^Text\b/ }).or(p.getByLabel("Text", { exact: true })).filter({ visible: true }).first();
export async function change(p: Page, to = NEXT, from = FIRST) { await pick(p, from.slice(0, 12)); const box = textBox(p); await box.fill(to); await box.press("Tab"); const d = await dot(p, true); return d && "after the change: " + d; }
export const save = (p: Page) => byName(p, "Save");
export const stored = (w: World) => String((w.s.db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(w.id) as any).c);
export const has = (w: World, words: string) => stored(w).includes(words);

/** THE WINDOW, read from what is drawn: around "Save for all" the thing that floats. null = nothing asks. */
const WINDOW = String.raw`(() => {
  const css = e => getComputedStyle(e), box = e => e.getBoundingClientRect(), seen = e => { const r = box(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const words = e => (e.innerText || "").replace(/\s+/g, " ").trim(), press = r => [...r.querySelectorAll("button, [role=button], a[href], summary")].filter(seen);
  const hex = c => { const m = c.match(/[\d.]+/g) || []; return m.length > 3 && +m[3] === 0 ? "none" : "#" + m.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase(); };
  const all = press(document).filter(b => words(b) === "Save for all"); if (!all.length) return null;
  let q = all[0]; while (q && q !== document.body && !q.matches("dialog, [role=dialog], [role=alertdialog]") && css(q).position !== "fixed") q = q.parentElement;
  if (!q || q === document.body) { q = all[0].parentElement; while (q.parentElement && !/Cancel/.test(words(q))) q = q.parentElement; }
  const keys = press(q), texts = [], w = document.createTreeWalker(q, 4);
  for (let n; (n = w.nextNode());) { let e = n.parentElement; if (!n.data.trim() || !seen(e) || e.closest("button, [role=button], a[href], summary, svg, style, script")) continue; while (e !== q && css(e).display.startsWith("inline") && e.parentElement !== q) e = e.parentElement; if (!texts.includes(e)) texts.push(e); }
  let card = all[0].parentElement; while (card !== q && !(hex(css(card).backgroundColor) !== "none" && texts.every(t => card.contains(t)))) card = card.parentElement;
  for (const x of document.querySelectorAll("[data-t343-w]")) x.removeAttribute("data-t343-w"); card.setAttribute("data-t343-w", "");
  const place = e => { const r = box(e), s = css(e), cut = []; if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) cut.push("its words are cut at the side"); if (e.scrollHeight > e.clientHeight + 2 && e.clientHeight) cut.push("its words are cut below");
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) cut.push("outside the page's window"); const c = box(card); if (r.left < c.left || r.right > c.right || r.top < c.top || r.bottom > c.bottom) cut.push("outside the question");
    for (const [x, y] of [[r.left + 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.right - 4, r.bottom - 4]]) { const h = document.elementFromPoint(x, y); if (!h || !card.contains(h)) { cut.push("covered by " + (h ? h.outerHTML.slice(0, 60) : "nothing")); break; } }
    return { says: words(e), left: r.left, right: r.right, top: r.top, bottom: r.bottom, cut, letters: s.fontSize + " " + s.fontWeight + " " + hex(s.color), ground: hex(s.backgroundColor) }; };
  const r = box(card), s = css(card), d = q.closest("dialog") || q, f = document.activeElement;
  const lines = [...document.querySelectorAll("body *")].filter(e => !card.contains(e) && !e.contains(card) && seen(e) && !e.children.length && /Save for all|still unsaved|Not saved yet|Used in \d+ live/.test(words(e))).map(words);
  return { texts: texts.map(place), keys: keys.map(place), card: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, ground: hex(s.backgroundColor), line: s.borderTopWidth + " " + s.borderTopStyle + " " + hex(s.borderTopColor), corner: s.borderTopLeftRadius, scrolls: card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1 },
    modal: d.matches(":modal"), focus: f && f !== document.body ? words(f) || f.outerHTML.slice(0, 80) : "nothing", inside: card.contains(f), lines, page: [document.documentElement.scrollWidth, innerWidth, innerHeight],
    windows: [...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog]")].filter(e => seen(e) && !e.contains(q) && !q.contains(e) && /Cancel/.test(words(e))).map(words) };
})()`;
interface Piece { says: string; left: number; right: number; top: number; bottom: number; cut: string[]; letters: string; ground: string }
export interface Seen { texts: Piece[]; keys: Piece[]; card: any; modal: boolean; focus: string; inside: boolean; lines: string[]; page: number[]; windows: string[] }
/** The editor loads itself anew after a stored save: in that instant nothing asks. */
export const look = (p: Page) => (p.evaluate(WINDOW) as Promise<Seen | null>).catch(e => { if (/context was destroyed|navigat/i.test(String(e))) return null; throw e; });
/** Presses Save and waits for the question or for the page's own new load, whichever comes; "asked" or "". */
export async function pressSave(p: Page): Promise<string> { let loaded = false; const load = p.waitForEvent("load", { timeout: 10_000 }).then(() => { loaded = true; }, () => { loaded = true; });
  await (await save(p)).click(); while (!loaded) { if (await look(p)) return "asked"; await nap(60); } await load; await settle(p); return ""; }
export async function asks(p: Page, ms = 12_000): Promise<Seen> { for (const end = Date.now() + ms; ;) { if (await look(p)) { await nap(250); await settle(p); const s = await look(p); if (s) return s; } if (Date.now() > end) throw new Error("no question opened; the page: " + (await p.locator("body").innerText()).slice(0, 400)); await nap(60); } }
export async function shut(p: Page, ms = 3000): Promise<string> { let s = await look(p); for (const end = Date.now() + ms; s && Date.now() < end; s = await look(p)) await nap(40); return s ? "the question still stands: " + N([...s.texts, ...s.keys].map(x => x.says)) : ""; }
export const askSave = async (p: Page) => { await (await save(p)).click(); return asks(p); };
export const key = async (p: Page, name: string) => byName(p.locator("[data-t343-w]"), name);
/** Everything wrong with the open question, all at once. `also` = the warnings that have to stand in it. */
export function judge(s: Seen, funnels: number, open: string[] = [], also: RegExp[] = []): string {
  const bad: string[] = [], is = (what: string, saw: unknown, want: unknown) => { if (N(saw) !== N(want)) bad.push(`${what} is ${N(saw)}, not ${N(want)}`); }, near = (what: string, saw: number, want: number, by = 1) => { if (!(Math.abs(saw - want) <= by)) bad.push(`${what} is ${Math.round(saw * 10) / 10}, not ${want}`); };
  const c = s.card, W = s.page[1]!, title = s.texts[0], used = `Used in ${funnels} live funnel${funnels === 1 ? "" : "s"}`;
  is("the title", title?.says, TITLE); is("the things to press", s.keys.map(k => k.says), [used, "Cancel", "Edit a copy", "Save for all"]);
  const rest = s.texts.slice(1).map(t => t.says), told = rest.join(" | ");
  if (!open.length && !also.length && rest.length) bad.push("more words in the window: " + N(rest));
  for (const name of open) if (!told.includes(name)) bad.push(`the funnel ${N(name)} isn't in the window: ${N(rest)}`);
  for (const re of also) if (!re.test(told)) bad.push(`no warning ${re} in the window: ${N(rest)}`);
  for (const l of s.lines) if (!(also.length && !START_WORDS.test(l))) bad.push("a second line stands outside the window: " + N(l)); for (const x of s.windows) bad.push("a second window: " + N(x));
  if (!s.modal) bad.push("the page behind isn't held off (no window of its own)"); if (c.scrolls) bad.push("the window scrolls or cuts");
  near("the window's width", c.right - c.left, Math.min(360, W - 32)); near("the window's middle from the left", (c.left + c.right) / 2, W / 2); near("the window's middle from the top", (c.top + c.bottom) / 2, s.page[2]! / 2);
  is("the window's ground", c.ground, "#FFFFFF"); is("the window's line", c.line, "1px solid #E4E8EF"); is("the window's corner", c.corner, "9px");
  if (title) { is("the title's letters", title.letters, "13px 700 #1A1F36"); near("the title from the window's top line", title.top - c.top - 1, 16, 2); near("the title from the left line", title.left - c.left - 1, 16); }
  const by = (n: string) => s.keys.find(k => k.says === n), a = by("Cancel"), b = by("Edit a copy"), d = by("Save for all");
  if (a && b && d) { near("the gap Cancel to Edit a copy", b.left - a.right, 6); near("the gap Edit a copy to Save for all", d.left - b.right, 6); near("Edit a copy's top against Cancel's", b.top, a.top); near("Save for all's top against Cancel's", d.top, a.top); near("the buttons from the window's line below", c.bottom - 1 - d.bottom, 16);
    is("Cancel's letters", a.letters, "11.5px 600 #1B3A5C"); is("Edit a copy's letters", b.letters, "11.5px 600 #1B3A5C"); is("Save for all's letters", d.letters, "11.5px 600 #FFFFFF"); is("Save for all's ground", d.ground, "#1B3A5C"); is("Edit a copy's ground", b.ground, "#FFFFFF"); }
  for (const x of [...s.texts, ...s.keys]) if (x.cut.length) bad.push(`${N(x.says.slice(0, 60))}: ${x.cut.join(", ")}`);
  if (s.page[0]! > W) bad.push(`the page is ${s.page[0]} wide in a window of ${W}`); return bad.join("; "); }
export async function focusOn(p: Page, name: string, ms = 1500): Promise<string> { const read = () => p.evaluate(`(() => { const e = document.activeElement; return !e || e === document.body ? "nothing" : (e.innerText || e.getAttribute("aria-label") || e.outerHTML.slice(0, 80)).replace(/\\s+/g, " ").trim(); })()`) as Promise<string>;
  let on = await read(); for (const end = Date.now() + ms; on !== name && Date.now() < end; on = await read()) await nap(50); return on === name ? "" : `the focus is on ${N(on)}, not on ${N(name)}`; }
export const saves = (w: World) => w.p.sent.filter(x => w.mine(x.method, x.path.split("?")[0]!)).length;
