// T312: Save of a lead offer whose answer is lost, late or a refusal. The page, the presses and one reading of every sentence.
// Written from the order alone. The world with its other window is dyn-t253.ts, unchanged; things are found by the words a person sees.
import type { Page } from "playwright";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { API, EDITOR, type Obj } from "./t02-nothing-lost";
import { typeOver, until, type Case } from "./dyn-t03-rows";
import { noteBreak } from "./cms-design";
import { check, LINE, notWhole, openWorld, settle, type Width, type World } from "./dyn-t253";

export { LINE };
export type Button = "Save" | "Save a new version" | "Save the reading";
export const BUTTONS: readonly Button[] = ["Save", "Save a new version", "Save the reading"];
export const WIDTHS: readonly Width[] = [390, 1280], T = 165_000;
export const HALF = "Offer saved. What it sends: Save not confirmed. Try again.", NOT = "Save not confirmed. Try again.";
export const unconfirmed = (b: Button) => b === "Save" ? HALF : NOT;
export const N = JSON.stringify;
export const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
const RED = "rgb(192, 57, 43)";

/* ---------- the page ---------- */
export type Fate = "" | "not" | "stored"; // of the request of What it sends: runs; broken off before the server has it; stored, then broken off
interface Write { method: string; path: string; status: number; done: boolean }
export interface Desk {
  p: Page; w: World; width: Width; log: Write[];
  fate: { version: Fate; check: boolean; after: null | (() => Promise<unknown>); hold: number; lostChecks: string[] };
  loads: () => number; go: () => Promise<void>; asks: () => Promise<boolean>;
}
const again = async <R>(p: Page, read: () => Promise<R>): Promise<R> => {
  for (let i = 0; ; i++) try { return await read(); } catch (e) { if (i === 4 || !/context was destroyed|navigat|detached/i.test(String(e))) throw e; await p.waitForLoadState("load").catch(() => {}); }
};
/** The offer's page in a world of its own; `row` = columns of the offer set before the page is opened. */
export async function atDesk(width: Width, row: Obj | null, body: (d: Desk) => Promise<void>) {
  const w = await openWorld();
  try {
    if (row) set(w, row);
    const p = await w.kit.open(width, width === 390 ? 844 : 900), log: Write[] = [], of = new Map<unknown, Write>();
    const fate: Desk["fate"] = { version: "", check: false, after: null, hold: 0, lostChecks: [] };
    // The CMS's font comes from the whole worker on the admin address, as in dyn-t253.ts.
    await p.route(u => u.origin === EDITOR, async route => {
      const r = route.request(), at = new URL(r.url()), method = r.method();
      if (r.resourceType() === "font") {
        const res = await app.fetch(new Request(at.href, { headers: r.headers() }), { ...w.kit.env, ADMIN_HOST: at.hostname } as never, ctxCapture().ctx);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      if (!at.pathname.startsWith(`${API}/offers`)) return route.fallback();
      if (method === "GET" && fate.check) { fate.lostChecks.push(at.pathname.replace(API, "").replace(w.id, "<offer>")); return route.abort().catch(() => {}); }
      if (method === "GET" || /preview|sample-answers/.test(at.pathname)) return route.fallback();
      if (fate.hold) await nap(fate.hold);
      if (method === "POST" && /\/payload-schemas$/.test(at.pathname) && fate.version) {
        const how = fate.version; fate.version = "";
        if (how === "stored") { // the server gets the very request and stores it; only its answer is lost
          const { "content-length": _, host: __, ...headers } = r.headers();
          await w.kit.send("POST", at.pathname.slice(API.length), JSON.parse(r.postData() ?? "{}"), headers);
          await fate.after?.(); fate.after = null;
        }
        return route.abort().catch(() => {});
      }
      return route.fallback();
    });
    let loads = 0, asked = false; p.on("load", () => { loads++; });
    p.removeAllListeners("dialog"); let stay = false;
    p.on("dialog", d => { if (d.type() === "beforeunload") { asked = true; void (stay ? d.dismiss() : d.accept()).catch(() => {}); } else void d.accept().catch(() => {}); });
    p.on("request", r => { const u = new URL(r.url()); if (!u.pathname.startsWith(API) || r.method() === "GET" || /preview|sample-answers/.test(u.pathname)) return; const e = { method: r.method(), path: u.pathname, status: 0, done: false }; log.push(e); of.set(r, e); });
    p.on("response", r => { const e = of.get(r.request()); if (e) { e.status = r.status(); e.done = true; } });
    p.on("requestfailed", r => { const e = of.get(r); if (e) e.done = true; });
    const d: Desk = { p, w, width, log, fate, loads: () => loads,
      async go() { await p.goto(`${EDITOR}/admin/leadgen/offers/${w.id}/edit`); await until(p, p.locator("button, [role=tab]").filter({ hasText: /^\s*Card\s*$/ }).filter({ visible: true }).first(), () => nap(100)); await p.waitForTimeout(900); },
      /** Does leaving the page ask first? Asked = the person stays. Not asked = the page is loaded anew. */
      async asks() { asked = false; stay = true; const was = loads; await p.evaluate("setTimeout(() => location.reload(), 0)").catch(() => {});
        for (const end = Date.now() + 4000; Date.now() < end && !asked && loads === was;) await nap(50); await nap(asked ? 200 : 900); stay = false; return asked; } };
    await d.go(); await body(d);
  } finally { await w.close(); }
}
export function set(w: World, row: Obj) { const keys = Object.keys(row); w.kit.database.prepare(`UPDATE leadgen_offers SET ${keys.map(k => `${k} = ?`).join(", ")} WHERE public_id = ?`).run(...keys.map(k => row[k]), w.id); }
export const offer = (w: World): Obj => w.kit.database.prepare("SELECT * FROM leadgen_offers WHERE public_id = ?").get(w.id) as Obj;
/** Everything stored of the offer, to compare letter for letter. */
export const whole = (w: World): string => N([offer(w), w.kit.database.prepare("SELECT * FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY id").all(offer(w).id), w.kit.database.prepare("SELECT * FROM leadgen_offer_payload_schemas WHERE offer_id = ? ORDER BY id").all(offer(w).id)]);
export const placement = (w: World): string => String((w.kit.database.prepare("SELECT label FROM leadgen_offer_placements WHERE offer_id = ? ORDER BY id").get(offer(w).id) as Obj)?.label ?? "");
/** The newest version: both Field labels, the reading of the reply, how many versions there are. */
export function kept(w: World) { const s = w.stored(), j = JSON.parse(String((w.kit.database.prepare("SELECT carrier_parse_json AS j FROM leadgen_offer_payload_schemas WHERE id = ?").get(s.newest) as Obj).j ?? "{}"));
  return { count: s.count, zip: s.zip, city: s.city, reading: String(j?.fields?.provider_id ?? ""), used: s.inUse === s.newest }; }

/* ---------- a person's steps ---------- */
export async function tab(p: Page, name: string) { await p.locator("button, [role=tab], a").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).filter({ visible: true }).first().click({ timeout: 4000 }); await p.waitForTimeout(250); }
/** Marks the visible box that belongs to these words (its aria-label, its label, or the words that stand nearest before it). */
const mark = (p: Page, name: string, key: string) => p.evaluate(`(() => { const name = ${N(name)}, tidy = t => (t || "").replace(/\\s+/g, " ").trim(), seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1;
  const is = t => tidy(t) === name || tidy(t) === name + " per click" || tidy(t) === name + " *", css = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea";
  document.querySelectorAll('[data-t312="${key}"]').forEach(e => e.removeAttribute("data-t312"));
  const boxes = [...document.querySelectorAll(css)].filter(seen); let hit = boxes.find(e => is(e.getAttribute("aria-label")));
  if (!hit) for (const e of [...document.querySelectorAll("body *")]) { if (e.matches("option, script, style, button, summary") || !seen(e) || !is([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "))) continue;
    for (let up = e, i = 0; up && i < 6 && !hit; up = up.parentElement, i++) hit = boxes.find(b => up.contains(b) && (e.contains(b) || e.compareDocumentPosition(b) & 4)); if (hit) break; }
  if (hit) hit.setAttribute("data-t312", ${N(key)}); return !!hit; })()`) as Promise<boolean>;
export const KEY: Record<string, string> = { "Logo": "logo", "Fixed price (bid)": "price", "Price currency": "currency", "Fixed value": "value", "Offer name": "name", "Placement label": "place" };
const TAB: Record<string, string> = { "Logo": "Card", "Fixed price (bid)": "Card", "Price currency": "Card", "Fixed value": "Partner", "Offer name": "Partner", "Placement label": "Partner" };
const closed = 'details:not([open]) > summary';
/** The box by its words; its tab and the folds are opened when it isn't in sight. */
export async function box(d: Desk, name: string) {
  const { p } = d, key = KEY[name]!, it = p.locator(`[data-t312="${key}"]`); if (await again(p, () => mark(p, name, key))) return it;
  await tab(p, TAB[name]!);
  for (let i = 0; i < 12; i++) {
    if (await again(p, () => mark(p, name, key))) return it;
    const fold = p.locator(closed).filter({ visible: true }), n = await fold.count(); if (!n) { await p.waitForTimeout(250); continue; }
    const like = name === "Fixed value" ? fold.filter({ hasText: /Facebook/ }) : fold; await (await like.count() ? like : fold).first().click(); await p.waitForTimeout(250);
  }
  throw new Error(`set-up: no box '${name}' on the tab ${TAB[name]}: ${N((await p.locator("body").innerText()).slice(-500))}`);
}
export async function fill(d: Desk, name: string, words: string) { const b = await box(d, name); await b.scrollIntoViewIfNeeded(); await typeOver(d.p, b, words); check(await b.inputValue() === words, `set-up: '${name}' takes the words`, await b.inputValue()); return b; }
/** Shuts the fold that holds a box, when there is one. */
export async function shut(d: Desk, name: string): Promise<boolean> { const f = (await box(d, name)).locator("xpath=ancestor::details[1]/summary"); if (!await f.count()) return false; await f.first().click(); await d.p.waitForTimeout(250); return true; }
const label = (p: Page) => p.locator('[data-pb-field="label"]').filter({ visible: true }).first();
const reading = (p: Page) => p.locator('[data-parse-field="provider_id"] [data-parse-input]').filter({ visible: true }).first();
/** The box a button saves: zip's Field label under What it sends, or the partner's id under Reading the reply. */
export async function own(d: Desk, b: Button) {
  const { p } = d;
  if (b === "Save the reading") { const it = reading(p); await until(p, it, async () => { await tab(p, "Test"); for (const f of await p.locator('[data-parse-field="provider_id"]').first().locator("xpath=ancestor::details[not(@open)]/summary").all()) await f.click({ timeout: 1500 }); }); return it; }
  await until(p, p.locator('[data-pb-select="zip"]').first(), () => tab(p, "What it sends")); await until(p, label(p), () => p.locator('[data-pb-select="zip"]').filter({ visible: true }).first().click({ timeout: 2000 })); return label(p);
}
export async function type(d: Desk, b: Button, words: string) { const it = await own(d, b); await typeOver(d.p, it, words); await it.blur(); await d.p.waitForTimeout(250); check(await it.inputValue() === words, "set-up: the box takes the words", await it.inputValue()); }
const button = (p: Page, b: Button) => (b === "Save" ? p.locator("[data-insp-host-save]") : b === "Save the reading" ? p.locator('button:text-is("Save the reading"), #lg-parse-save') : p.locator(`button:text-is("${b}")`)).filter({ visible: true }).first();
/** One press, until everything it sent has its end and the page is at rest. */
export async function press(d: Desk, b: Button): Promise<string[]> {
  const from = d.log.length, was = d.loads(); if (!await button(d.p, b).click({ timeout: 5000 }).then(() => true, () => false)) return [`'${b}' can't be pressed`]; const mine = () => d.log.slice(from);
  for (const end = Date.now() + 2500; Date.now() < end && !mine().length;) await nap(50);
  for (let quiet = Date.now(), end = quiet + 12_000, n = 0; Date.now() < end && Date.now() - quiet < 1600; await nap(50)) { const now = mine().filter(e => e.done).length * 100 + mine().length + d.loads(); if (now !== n || mine().some(e => !e.done)) { n = now; quiet = Date.now(); } }
  if (d.loads() !== was) await d.p.waitForLoadState("load"); await again(d.p, () => settle(d.p));
  return mine().map(e => `${/\/payload-schemas$/.test(e.path) ? "version" : /\/offers\/[^/]+$/.test(e.path) ? "offer" : `${e.method} ${e.path.replace(API, "").replace(d.w.id, "<offer>")}`} ${e.status || "lost"}`);
}

/* ---------- what is said ---------- */
interface R { x: number; y: number; r: number; b: number }
export interface Told { hits: (R & { alert: boolean; colour: string; size: string; weight: string; whole: boolean; text: string })[]; said: string[]; at: R | null }
/** Where `words` stand as drawn, every other message a person reads now, and the place of the button. */
export const hear = (d: Pick<Desk, "p">, words: string, b: Button): Promise<Told> => again(d.p, () => d.p.evaluate(`(() => { const words = ${N(words)}, tidy = t => (t || "").replace(/\\s+/g, " ").trim();
  const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1, box = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; };
  const all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script,style,template,option,svg,pre,[data-insp-changes]") && seen(e)), own = e => tidy([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const full = words ? all.filter(e => tidy(e.innerText) === words) : [], hits = full.filter(e => !full.some(o => o !== e && e.contains(o)));
  const said = new Set();
  for (const e of all) { if (hits.some(h => h.contains(e) || e === h) || e.closest("button, a, summary") && !e.closest("[role=alert], .toast, #toast-container")) continue; const t = own(e); if (!t) continue; const toast = e.closest("#toast-container > *, .toast");
    if (toast) said.add("corner: " + tidy(toast.innerText)); else if (e.closest("[role=alert], .form-error, .alert") || getComputedStyle(e).color === ${N(RED)}) said.add(t);
    else if (/^(Offer saved|Saved as|Schema not saved|Could not save|Save not confirmed|Please fix|Changed in another)|the reason is in the/.test(t)) said.add(t); }
  const css = ${N(b === "Save" ? "[data-insp-host-save]" : "button")}, name = ${N(b)}, knob = all.find(e => e.matches(css) && (css !== "button" || tidy(e.innerText) === name || name === "Save the reading" && e.id === "lg-parse-save"));
  return { hits: hits.map(e => { const s = getComputedStyle(e), r = box(e), o = document.elementFromPoint((r.x + r.r) / 2, (r.y + r.b) / 2); return { ...r, alert: !!e.closest("[role=alert]"), colour: s.color, size: s.fontSize, weight: s.fontWeight, text: tidy(e.innerText), whole: r.x >= 0 && r.y >= 0 && r.r <= innerWidth + 1 && r.b <= innerHeight + 1 && !!o && (e.contains(o) || o.contains(e)) }; }), said: [...said], at: knob ? box(knob) : null }; })()`) as Promise<Told>);
export const gap = (a: R, b: R) => Math.round(Math.hypot(Math.max(0, a.x - b.r, b.x - a.r), Math.max(0, a.y - b.b, b.y - a.b)));
/** `words` once, an alert in T253's red, whole in sight, at the pressed button, and nothing else beside them. [] = right. */
export function atButton(t: Told, words: string, b: Button, before: readonly string[]): string[] {
  const bad: string[] = [], others = t.said.filter(s => !before.includes(s)), h = t.hits[0];
  if (t.hits.length !== 1) bad.push(`'${words}' stands ${t.hits.length} times`);
  if (others.length) bad.push(`also said: ${N(others)}`);
  if (h) { if (!h.alert) bad.push("the line is no alert"); if (h.colour !== RED || h.size !== "11.5px" || h.weight !== "600") bad.push(`drawn ${h.colour} ${h.size} ${h.weight}, not as T253's line`);
    if (!h.whole) bad.push(`the line isn't in sight: ${[h.x, h.y, h.r, h.b].map(Math.round)}`);
    // Save a new version stands in a row that breaks at 390: the line is under the whole row.
    const far = t.at ? gap(h, t.at) : -1; if (far < 0 || far > (b === "Save" ? 60 : 110)) bad.push(`the line stands ${far} px from '${b}'`); }
  return bad;
}
/** The line whole, not over 'Offer ⋯' or Save, no sideways scrolling: at any width of the window. */
export async function fits(d: Desk, words: string): Promise<string[]> {
  const { p } = d, t = await hear(d, words, "Save"), h = t.hits[0]; if (t.hits.length !== 1 || !h) return [`'${words}' stands ${t.hits.length} times`];
  const bad: string[] = [], it = p.getByText(words, { exact: true }).filter({ visible: true }).last(), cut = await it.count() ? await notWhole(it) : h.whole ? "" : "not in sight"; if (cut) bad.push(`the line isn't whole: ${cut}`);
  for (const [name, at] of [["Offer ⋯", p.locator("button, summary").filter({ hasText: /^\s*Offer ⋯\s*$/ }).filter({ visible: true }).first()], ["Save", button(p, "Save")]] as const) {
    if (!await at.count()) { bad.push(`'${name}' isn't in sight`); continue; } const q = (await at.boundingBox())!;
    if (h.x < q.x + q.width - 1 && h.r > q.x + 1 && h.y < q.y + q.height - 1 && h.b > q.y + 1) bad.push(`the line lies over '${name}'`); const hid = await notWhole(at); if (hid) bad.push(`'${name}' isn't whole: ${hid}`); }
  const wide = await p.evaluate("document.documentElement.scrollWidth - innerWidth") as number; if (wide > 0) bad.push(`the page scrolls ${wide} px sideways`);
  return bad;
}
/** Does the focus stand on this button? "" = yes. */
export const focusOn = async (d: Desk, b: Button): Promise<string> => await button(d.p, b).evaluate((e: any) => e.ownerDocument.activeElement === e) ? "" : `the focus is on ${await d.p.evaluate("document.activeElement.outerHTML.slice(0, 90)")}`;
/** Nothing red or half said that wasn't there before. */
export const calm = (t: Told, before: readonly string[]) => t.said.filter(s => !before.includes(s) && !(/^corner: .*\bsaved\b/i.test(s) && !/not saved|not confirmed/i.test(s)) && !/^Saved as|^Offer saved\.?$/.test(s));
export const said = async (d: Desk) => (await hear(d, "", "Save")).said;

/** A refused box: the sentence once under it and once at Save, no other red words, marked, focused, in sight. */
export interface Boxed { invalid: string | null; focus: boolean; insight: string; value: string; at: R; hint: string; needs: number; has: number }
export const boxed = async (d: Desk, name: string): Promise<Boxed | null> => {
  const key = KEY[name]!; if (!await again(d.p, () => mark(d.p, name, key))) return null; // not in sight at all: its tab or fold is shut
  return d.p.evaluate(`(() => { const e = document.querySelector('[data-t312="${key}"]'), r = e.getBoundingClientRect(), s = getComputedStyle(e), c = document.createElement("canvas").getContext("2d"), bad = []; c.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
    if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push("outside the window: " + [r.left, r.top, r.right, r.bottom].map(Math.round));
    else for (const x of [r.left + 5, (r.left + r.right) / 2, r.right - 5]) for (const y of [r.top + 4, (r.top + r.bottom) / 2, r.bottom - 4]) { const o = document.elementFromPoint(x, y); if (!o || o !== e && !e.contains(o) && !e.parentElement.contains(o)) bad.push("covered by " + (o ? o.outerHTML.slice(0, 70) : "nothing")); }
    return { invalid: e.getAttribute("aria-invalid"), focus: document.activeElement === e, insight: bad[0] || "", value: e.value, at: { x: r.left, y: r.top, r: r.right, b: r.bottom }, hint: e.placeholder || "", needs: Math.round(c.measureText(e.placeholder || "").width), has: Math.round(e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)) }; })()`) as Promise<Boxed>; };
/** Of two boxes in sight, the one that comes first in the page. */
export async function first(d: Desk, one: string, two: string): Promise<string> { await box(d, one); await box(d, two); await box(d, one); check(await boxed(d, two), `set-up: '${one}' and '${two}' are open together`, null);
  return await d.p.evaluate(`!!(document.querySelector('[data-t312="${KEY[one]}"]').compareDocumentPosition(document.querySelector('[data-t312="${KEY[two]}"]')) & 4)`) ? one : two; }
const under = (h: R, b: R) => h.y >= b.b - 2 && h.y - b.b <= 40 && h.x < b.r && h.r > b.x;
export interface Refusal { words: string; atSave?: string; alsoRed?: string[]; focus?: boolean; before: string[] }
export async function refusedAt(d: Desk, name: string, want: Refusal): Promise<string[]> {
  const bad: string[] = [], b = await boxed(d, name); const t = await hear(d, want.words, "Save"), atSave = want.atSave ?? want.words, near = t.hits.filter(h => t.at && gap(h, t.at) <= 60 && !(b && under(h, b.at)));
  if (!b) bad.push(`the box '${name}' isn't open in front of the person`);
  const low = b ? t.hits.filter(h => under(h, b.at)) : [];
  if (low.length !== 1) bad.push(`'${want.words}' stands ${low.length} times under '${name}'`); else if (!low[0]!.whole) bad.push(`the line under '${name}' isn't in sight`);
  if (atSave === want.words) { if (near.length !== 1) bad.push(`'${want.words}' stands ${near.length} times at Save`); else if (!near[0]!.alert || near[0]!.colour !== RED) bad.push(`the line at Save: alert ${near[0]!.alert}, ${near[0]!.colour}`); }
  else if (near.length) bad.push(`'${want.words}' stands at Save, not only the first box's line`);
  const all = atSave === want.words ? 2 : 1; if (t.hits.length !== all) bad.push(`'${want.words}' stands ${t.hits.length} times on the page, not ${all}`);
  const others = t.said.filter(s => !want.before.includes(s) && s !== want.words && !(want.alsoRed ?? []).includes(s)); if (others.length) bad.push(`also red: ${N(others)}`);
  if (b) { if (b.invalid !== "true") bad.push(`aria-invalid ${b.invalid}`);
    if (want.focus !== false) { if (!b.focus) bad.push(`the focus isn't in '${name}'`); if (b.insight) bad.push(`the box: ${b.insight}`); } }
  return bad;
}

/* ---------- faults planted by the test itself ---------- */
/** Right lines put there by the test, on a page that was refused nothing: at a button, and under a box. */
export const stage = (d: Desk, words: string, b: Button, name?: string) => d.p.evaluate(`(() => { const tidy = t => (t || "").replace(/\\s+/g, " ").trim(), knob = ${b === "Save" ? '[...document.querySelectorAll("[data-insp-host-save]")]' : `[...document.querySelectorAll("button")].filter(e => tidy(e.innerText) === ${N(b)} || ${b === "Save the reading"} && e.id === "lg-parse-save")`}.find(e => e.checkVisibility() && e.getBoundingClientRect().height);
  const put = (id, x, y, up) => { const e = document.createElement("p"); e.id = id; e.setAttribute("role", "alert"); e.textContent = ${N(words)}; e.style.cssText = "position:fixed;z-index:2147483647;margin:0;font:600 11.5px/1.45 Inter,sans-serif;color:#C0392B;background:#fff;max-width:340px"; document.body.append(e); const r = e.getBoundingClientRect(); e.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + "px"; e.style.top = (up && y + r.height > innerHeight ? up - r.height - 8 : y) + "px"; };
  ${name ? `const box = document.querySelector('[data-t312="${KEY[name]}"]'); box.scrollIntoView({ block: "center" }); box.focus(); box.setAttribute("aria-invalid", "true"); box.style.borderColor = "#C0392B"; const q = box.getBoundingClientRect(); put("staged-box", q.left, q.bottom + 5, 0);` : 'knob.scrollIntoView({ block: "center" });'}
  const k = knob.getBoundingClientRect(); put("staged", k.right, k.bottom + 8, k.top); })()`);
export const on = (d: Desk, js: string) => d.p.evaluate(`(() => { const line = document.getElementById("staged"), low = document.getElementById("staged-box"), box = document.querySelector("[data-t312][aria-invalid]"); ${js}; })()`);
/** One fault: heard with its own words, taken out again, silent again. */
export async function plant(c: Case, d: Desk, after: string, what: string, read: () => Promise<string[]>, put: () => unknown, undo: () => unknown, own: RegExp) {
  c.is(`${after}, before the plant`, await read(), []); await put(); await d.p.waitForTimeout(100); const red = await read(); await undo(); await d.p.waitForTimeout(100);
  c.ok(`${after}: planted '${what}' isn't heard`, red.some(r => own.test(r)), red); c.is(`${after}: '${what}' taken out again`, await read(), []);
  c.note(`${after} planted ${what}: ${red[0]}`); noteBreak(after, `PLANTED ${d.width} ${what}`, red.find(r => own.test(r)) ?? "NOT HEARD");
}
