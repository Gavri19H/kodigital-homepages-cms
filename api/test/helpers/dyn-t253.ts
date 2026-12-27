// T253: one lead offer in a world of its own, its page (Here), a send past it (There), and one reading of LINE at both places.
// Written from the order alone, before any product code of it was read.
import type { Locator, Page } from "playwright";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { click, typeOver, until } from "./dyn-t03-rows";
import { LINE } from "./dyn-t228";

export { LINE };
export type Place = "a" | "b";
export type Width = 390 | 1280;
export const WIDTHS: readonly Width[] = [390, 1280], T = 110_000, OFFER = "Sample price";
export const PRESS: Record<Place, string> = { a: "[data-insp-host-save]", b: "#lg-schema-save" };
export const NAME: Record<Place, string> = { a: "Save on top", b: "Save a new version" };

/* ---------- pieces, unchanged from TEST-PIECES.md ---------- */
const N = JSON.stringify;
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

/* ---------- the world: an offer that asks its partner for a price, one placement, version 1 with zip and city ---------- */
const TAB = "What it sends";
const list = (labels: Obj) => ({ version: 1, root: { type: "object", children: ["zip", "city"].map(name =>
  ({ path: name, name, type: "string", source: "answer", internal_field: name, ...(labels[name] ? { label: labels[name] } : {}) })) } });
const READING = { carriers_path: "", fields: { provider_id: "result.a" } };
interface Sent { method: string; path: string; match: string; status: number }
/** One request in short: which of the offer's two sends it is, and its answer. */
const short = (e: Sent) => `${/\/payload-schemas$/.test(e.path) ? "version" : /\/offers\/[^/]+$/.test(e.path) && e.method !== "GET" ? "offer" : `${e.method} ${e.path}`} ${e.status}`;
export interface Stored { count: number; newest: number; inUse: number; zip: string; city: string }

export async function openWorld() {
  const kit = await openKit({ seedOffers: false });
  const id = String((await kit.send("POST", "/offers", { offer_name: OFFER, provider: "Sample", activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpc", calls_provider_api: true, bid_source: "response", request_method: "POST", endpoint_production: "https://partner.example/price", cap_enabled: false, placements: ["p1"] })).public_id);
  /** A send that names no version it read: the other window's, or the set-up's. */
  const put = (labels: Obj) => kit.send("POST", `/offers/${id}/payload-schemas`, { schema_json: list(labels), carrier_parse_json: READING });
  await put({});
  const rows = () => kit.database.prepare("SELECT s.id, s.schema_json AS j, o.active_payload_schema_id AS used FROM leadgen_offer_payload_schemas s JOIN leadgen_offers o ON o.id = s.offer_id WHERE o.public_id = ? ORDER BY s.version").all(id) as Obj[];
  const stored = (): Stored => { const all = rows(), last = all.at(-1)!, kids = JSON.parse(last.j).root.children as Obj[], label = (n: string) => String(kids.find(k => k.name === n)?.label ?? "");
    return { count: all.length, newest: last.id, inUse: last.used, zip: label("zip"), city: label("city") }; };
  /** There: only city's Field label, on top of what is stored now. */
  const there = async (city = "There") => { await put({ zip: stored().zip, city }); return stored(); };
  const swapNewest = (labels: Obj) => kit.database.prepare("UPDATE leadgen_offer_payload_schemas SET schema_json = ? WHERE id = ?").run(JSON.stringify(list(labels)), stored().newest);

  async function here(width: Width) {
    const p = await kit.open(width, width === 390 ? 844 : 900);
    // The CMS's font comes from the whole worker on the admin address, as an operator's browser meets it (as in dyn-t249).
    await p.route(u => u.origin === EDITOR, async route => {
      if (route.request().resourceType() !== "font") return route.fallback();
      const at = new URL(route.request().url()), res = await app.fetch(new Request(at.href, { headers: route.request().headers() }), { ...kit.env, ADMIN_HOST: at.hostname } as never, ctxCapture().ctx);
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    const log: Sent[] = [], of = new Map<unknown, Sent>();
    p.on("request", r => { const u = new URL(r.url()); if (!u.pathname.startsWith(API) || /\/preview\b/.test(u.pathname)) return;
      const e = { method: r.method(), path: u.pathname, match: r.headers()["if-match"] ?? "", status: 0 }; log.push(e); of.set(r, e); });
    p.on("response", r => { const e = of.get(r.request()); if (e) e.status = r.status(); });
    const label = p.locator('[data-pb-field="label"]').filter({ visible: true }).first();
    const tab = () => click(p, `[data-insp-tab-btn="${TAB}"]`);
    const zip = async () => { await until(p, p.locator('[data-pb-select="zip"]').first(), tab); await until(p, label, () => click(p, '[data-pb-select="zip"]')); };
    const load = async () => { await p.goto(`${EDITOR}/admin/leadgen/offers/${id}/edit`); await zip(); await p.waitForTimeout(400); };
    await load();
    return { p, log, zip, label,
      /** Types zip's Field label and leaves the box. */
      async type(words: string) { await zip(); await typeOver(p, label, words); await label.blur(); await p.waitForTimeout(250); check(await label.inputValue() === words, "set-up: zip's Field label takes the words", await label.inputValue()); },
      kept: async () => await label.count() ? label.inputValue() : "the box is gone",
      async reload() { await p.reload(); await zip(); await p.waitForTimeout(400); },
      /** One press: everything it sent, until the version's answer is in and the page is at rest. */
      async press(button: string) {
        const from = log.length; await p.locator(button).filter({ visible: true }).first().click({ timeout: 5000 });
        const version = () => log.slice(from).find(e => e.method === "POST" && /\/payload-schemas$/.test(e.path) && e.status);
        for (const end = Date.now() + 8000; Date.now() < end && !version();) await p.waitForTimeout(50);
        for (const end = Date.now() + 1500; version()?.status === 412 && Date.now() < end && !(await look(p)).count;) await p.waitForTimeout(50);
        await p.waitForTimeout(700); await settle(p);
        const mine = log.slice(from);
        return { sent: mine.map(short), says: mine.map(e => `${e.method} ${e.path.replace(API, "").replace(id, "<offer>")} [${e.match || "no If-Match"}] ${e.status}`).join(" > ") || "nothing sent", next: log.length };
      } };
  }
  return { kit, id, stored, there, swapNewest, here, close: () => kit.close() };
}
export type World = Awaited<ReturnType<typeof openWorld>>;
export type Here = Awaited<ReturnType<World["here"]>>;
/** A world for one trial, closed whatever happens. */
export async function inWorld(width: Width, body: (w: World, h: Here) => Promise<void>) { const w = await openWorld(); try { await body(w, await w.here(width)); } finally { await w.close(); } }

/** There's version is the newest one and the one in use, as There stored it. */
export function notTheirs(now: Stored, theirs: Stored): string { return N(now) === N(theirs) ? "" : `the store holds ${N(now)}, not There's ${N(theirs)}`; }

/* ---------- LINE, read in the page ---------- */
interface Box { left: number; top: number; right: number; bottom: number }
export interface Look { count: number; alert: boolean; font: string; size: string; weight: string; colour: string; ground: string; line: Box | null; save: Box | null; group: Box[]; said: string[]; height: number }
/** LINE as drawn, both places' buttons, and every message a person can read now (corner, alerts, state beside Save, red words). */
export const look = (p: Page): Promise<Look> => p.evaluate(`(() => {
  const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1, tidy = t => (t || "").replace(/\\s+/g, " ").trim();
  const box = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const own = e => tidy([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script,style,template,option,svg,pre") && seen(e)), LINE = ${N(LINE)};
  const hits = all.filter(e => own(e) === LINE), hit = hits[0], s = hit && getComputedStyle(hit);
  const first = q => all.find(e => e.matches(q)), save = first(${N(PRESS.a)}), sends = first(${N(PRESS.b)});
  const group = sends ? all.filter(e => e.matches("#lg-schema-save, #lg-schema-copy, [data-pb-open-test]") && (e === sends || Math.abs(box(e).top - box(sends).top) < 140)) : [];
  let ground = ""; for (let e = hit; e && !e.contains(save) && !e.contains(sends) && box(e).bottom - box(e).top < box(hit).bottom - box(hit).top + 24; e = e.parentElement) {
    const c = getComputedStyle(e); if (!/^rgba\\(.*, 0\\)$|^transparent$/.test(c.backgroundColor) || c.backgroundImage !== "none") ground = ground || c.backgroundColor + " " + c.backgroundImage; }
  const said = new Set();
  for (const e of all) { const words = own(e); if (e.closest("[data-insp-changes]")) continue;
    if (e.matches("#toast-container > *, .toast") && tidy(e.innerText)) said.add("corner: " + tidy(e.innerText));
    else if (words && (e.closest("[role=alert], [role=status], .form-error, .alert") || getComputedStyle(e).color === "rgb(192, 57, 43)") && !e.closest("#toast-container")) said.add(words);
    else if (/^(Offer saved|Schema not saved|Could not save)/.test(words)) said.add(words); }
  return { count: hits.length, alert: !!hit && !!hit.closest("[role=alert]"), font: s ? s.fontFamily : "", size: s ? s.fontSize : "", weight: s ? s.fontWeight : "", colour: s ? s.color : "", ground,
    line: hit ? box(hit) : null, save: save ? box(save) : null, group: group.map(box), said: [...said], height: innerHeight }; })()`) as Promise<Look>;

/** Where LINE stands and how far from the button: beside or under Save on top, under the row(s) of Save a new version. */
export function where(l: Look, place: Place): { side: "beside" | "under" | "elsewhere"; px: number } {
  const n = l.line, off = { side: "elsewhere", px: -1 } as const; if (!n) return off;
  const near = place === "a" ? l.save && [l.save] : l.group; if (!near?.length) return off;
  const left = Math.min(...near.map(b => b.left)), right = Math.max(...near.map(b => b.right)), top = Math.min(...near.map(b => b.top)), bottom = Math.max(...near.map(b => b.bottom));
  const one = (px: number) => Math.round(px * 10) / 10;
  if (n.top < bottom - 2 && n.bottom > top + 2 && (n.right <= left + 1 || n.left >= right - 1)) return { side: "beside", px: one(Math.max(left - n.right, n.left - right)) };
  return n.top >= bottom - 1 && n.left < right + 60 && n.right > left - 60 ? { side: "under", px: one(n.top - bottom) } : off;
}
export const told = (l: Look) => l.line ? `${N(where(l, "a"))} from Save on top, ${N(where(l, "b"))} from Save a new version, box ${[l.line.left, l.line.top, l.line.right, l.line.bottom].map(Math.round).join(",")}` : "no LINE";
/** Row 1's half: LINE once, an alert, alone, at the button just pressed. "" = as asked. */
export function heard(l: Look, place: Place, before: readonly string[]): string[] {
  const bad: string[] = [], at = where(l, place), others = l.said.filter(t => t !== LINE && !before.includes(t));
  if (l.count !== 1) bad.push(`LINE stands ${l.count} times`);
  if (l.count && !l.alert) bad.push("LINE is no alert");
  if (others.length) bad.push(`other messages: ${N(others)}`);
  if (l.count && (at.side === "elsewhere" || at.px > 60)) bad.push(`LINE isn't at ${NAME[place]}: ${told(l)}`);
  return bad;
}
/** The design's half: font, size, weight, colour, ground, lines, side, distance, whole in sight, the button in sight. */
export async function drawn(p: Page, l: Look, place: Place, width: Width): Promise<string[]> {
  if (l.count !== 1) return [];
  const bad: string[] = [], it = p.getByText(LINE, { exact: true }).filter({ visible: true }), at = where(l, place), lines = await lineCount(it);
  if (!/^["']?Inter["']?(,|$)/.test(l.font)) bad.push(`font ${l.font}`);
  if (l.size !== "11.5px" || l.weight !== "600") bad.push(`${l.size} ${l.weight}, not 11.5px 600`);
  if (l.colour !== "rgb(192, 57, 43)") bad.push(`colour ${l.colour}`);
  if (l.ground) bad.push(`a ground: ${l.ground}`);
  if (width === 1280 ? lines !== 1 : lines > 2) bad.push(`${lines} lines`);
  const side = place === "a" && width === 1280 ? "beside" : "under";
  if (at.side !== side || at.px < 3 || at.px > 16) bad.push(`${at.side} ${at.px} px, not ${side} 3 to 16 px`);
  const cut = await notWhole(it), button = await notWhole(p.locator(PRESS[place]).filter({ visible: true }).first());
  if (cut) bad.push(`LINE isn't whole in sight: ${cut}`); if (button) bad.push(`the button isn't in sight: ${button}`);
  return bad;
}
/** A right LINE put there by the test, on a page that was refused nothing: the ground for the planted faults, before and after the build alike. */
export const plantLine = (p: Page) => p.evaluate(`(() => { const row = document.querySelector("#lg-schema-save").parentElement, e = document.createElement("p"); e.id = "planted"; e.setAttribute("role", "alert"); e.textContent = ${N(LINE)};
  e.style.cssText = "margin:0;padding:0;background:none;border:0;font:600 11.5px/1.45 Inter,sans-serif;color:#C0392B;width:fit-content;max-width:100%";
  const low = Math.max(...[...document.querySelectorAll("#lg-schema-save, #lg-schema-copy, [data-pb-open-test]")].filter(b => b.checkVisibility() && Math.abs(b.getBoundingClientRect().top - row.getBoundingClientRect().top) < 140).map(b => b.getBoundingClientRect().bottom));
  row.after(e); e.style.position = "relative"; e.style.zIndex = "5"; e.style.top = (low + 8 - e.getBoundingClientRect().top) + "px"; e.scrollIntoView({ block: "center" }); })()`);
