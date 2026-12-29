// T343, test part B (New funnel, New section). First the proven pieces of builds/TEST-PIECES.md, unchanged; below the line what is this part's own.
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
export async function stands(it: Locator, ms = process.env.GITHUB_ACTIONS === "true" ? 15000 : 5000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count() !== 1;) await nap(40); const first = await it.count();
  await nap(500); await settle(it.page()); const then = await it.count();
  return first === 1 && then === 1 ? "" : `the line stood ${first} times, half a second later ${then} times. The page: ${(await it.page().locator("body").innerText()).slice(0, 600)}`;
}
export async function gone(it: Locator, ms = 1000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end && await it.count();) await nap(50); const left = await it.count();
  await nap(500); await settle(it.page()); const back = await it.count();
  return left ? `after ${ms} ms the line still stands ${left} times` : back ? "the line came back" : ""; }
export async function dot(p: Page, wanted: boolean, ms = 2000): Promise<string> {
  const readNow = () => p.locator(".studio-unsaved").evaluateAll((es: any[]) => es.filter(e =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0)
    .map(e => (globalThis as any).getComputedStyle(e).backgroundColor + " " + e.getBoundingClientRect().width));
  // The first Save moves the page to the new section's address: read again on the page that comes.
  const read = async (): Promise<Awaited<ReturnType<typeof readNow>>> => { for (let i = 0; ; i++) try { return await readNow(); } catch (e) { if (i > 20 || !/Execution context was destroyed/.test(String(e))) throw e; await p.waitForTimeout(150); } };
  const right = (d: string[]) => wanted ? d.length === 1 && d[0] === "rgb(196, 122, 0) 6" : !d.length;
  if (!wanted) await nap(400); // the page draws the dot about 300 ms after the change: none yet is no proof
  let seen = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(seen);) { await nap(40); seen = await read(); }
  return right(seen) ? "" : `${wanted ? "one orange dot" : "no dot"} expected, saw ${N(seen)}`; }
// 5 THE SAVE AND ITS ANSWER
export type Way = "right" | "refused" | "lost" | "late";
export interface Asked { way: Way; path: string; body: string; match: string; key?: string; status: number }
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
    const one: Asked = { way, path: u.pathname, body, match: headers["if-match"] ?? "", key: headers["idempotency-key"], status: 0 };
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

/* ---------- this part's own ---------- */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
/** The page's words of a case that stopped are printed by `run`; this prints one short line for the log. */
export const log = (what: string) => console.log("T343B " + what);
/** A fault was planted: what is heard now and was not heard before must be there, and goes into BROKEN.md. */
export function planted(after: string, what: string, width: number, before: string[], now: string[]): string {
  const heard = now.filter(x => !before.includes(x)), one = `${after} | ${what} ${width} | red: ${heard.join(" / ").slice(0, 260)}`;
  log("BROKEN " + (heard.length ? one : one + "NOTHING")); const dir = process.env.DESIGN_PICS;
  if (heard.length && dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), one + "\n"); }
  return heard.length ? "" : `planted, but not seen: ${after}, ${what}`; }
/** The next writes of this kind never reach the server (the line is dead before it), or no request at all does while `all` is on. */
export async function deadLine(p: Tab, mine: Mine) { const it = { next: 0, all: false, tried: 0 };
  await p.route(u => u.origin === EDITOR && /^\/api\//.test(u.pathname), async route => { const r = route.request(), own = mine(r.method(), new URL(r.url()).pathname);
    if (own && (it.next || it.all)) it.tried++;
    if (it.all || own && it.next && it.next--) return route.abort("connectionfailed"); return route.fallback(); }); return it; }
/** Rectangle and look of one element, as painted. */
export const look = (it: Locator) => it.evaluate((e: any) => { const r = e.getBoundingClientRect(), s = (globalThis as any).getComputedStyle(e), n = Math.round;
  return { x: n(r.left), right: n(r.right), y: n(r.top), bottom: n(r.bottom), mid: n(r.top + r.height / 2), high: n(r.height), wide: n(r.width), font: `${s.fontSize}/${s.fontWeight}`, family: s.fontFamily.split(",")[0], color: s.color, back: s.backgroundColor, edge: `${s.borderTopWidth} ${s.borderTopColor}`, round: s.borderTopLeftRadius }; });
export type Look = Awaited<ReturnType<typeof look>>;
/** What differs in these measures, 1 px and nothing else forgiven. */
export function unlike(what: string, is: Look, as: Look, keys: (keyof Look)[]): string[] {
  return keys.flatMap(k => { const a = is[k], b = as[k]; return a === b || typeof a === "number" && Math.abs(a - Number(b)) <= 1 ? [] : [`${what}, ${k}: ${a}, not ${b}`]; }); }
/** A text line drawn once at this place: under a box, or beside / below a button. */
export async function under(p: Page, words: string, box: Locator, name: string, gap = [-1, 14]): Promise<string[]> { const it = line(p, words), n = await it.count();
  if (n !== 1) return [`‘${words}’ under ${name}: stands ${n} times`]; const a = await look(it), b = await look(box);
  return a.y - b.bottom >= gap[0]! && a.y - b.bottom <= gap[1]! && Math.abs(a.x - b.x) <= 14 ? [] : [`‘${words}’ isn't under ${name}: line ${a.x},${a.y}, box ${b.x},${b.bottom}`]; }
/** Waits until the write that is held back has reached the server: only then can it be let go. */
export async function reached(p: Page, a: { asked: unknown[] }) { for (let i = 0; i < 100 && !a.asked.length; i++) await p.waitForTimeout(40); check(a.asked.length, "the first press sent something", a.asked.length); await p.waitForTimeout(150); }
