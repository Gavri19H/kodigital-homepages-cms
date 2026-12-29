// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; the exports are typed for the tests.
// T317: the proven pieces, copied unchanged from T304 (dyn-t304-pieces.ts and the part of dyn-t304-rows.ts that finds a setting
// by its NAME on the screen and presses it). Nothing here knows a part or a setting.
import type { Locator, Page } from "playwright";
import { EDITOR, type Stage, type Tab } from "./t39-stage";
const N = JSON.stringify, SIDE = ".studio-cell-inspector", CANVAS = ".studio-cell-canvas";
export const UNITS = ["px", "×", "%"];
type At = Page | Locator;
type Mine = (method: string, path: string) => boolean;
const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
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
// 6 A SETTING BY ITS NAME
export interface Control { kind: "bar" | "list" | "box" | "other"; id: string; picked: string[]; aria: string[]; choices: string[]; value: string; spoken: string }
export interface Row {
  /** how many settings of this name stand in the open tab */ times: number; /** bars, lists and loose buttons under the name */ controls: number; /** boxes under the name */ boxes: number;
  /** the choice a person sees as picked; several joined with " + " */ picked: string; /** what the box says, null = no box in sight */ box: string | null;
  choices: string[]; /** every word under the name */ words: string; /** what is read aloud, one per control */ spoken: string[];
  /** the words beside the name that can be pressed: Reset */ tools: string[]; /** the grey dot before the name */ grey: boolean; /** red words under the control */ refused: string;
  computer: boolean | null; all: Control[]; top: number; bottom: number; left: number }

const EYES = String.raw`window.T304 = (() => {
  const seen = e => { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && !/^inset\((50|100)%\)$/.test(s.clipPath) && s.clip !== "rect(0px, 0px, 0px, 0px)"; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const text = e => (e.innerText || e.textContent || "").replace(/\s+/g, " ").trim();
  const box = e => e.getBoundingClientRect(), side = () => document.querySelector(${N(SIDE)});
  const PRESS = "button, a, select, input, textarea, summary, option, svg, [role=button], [role=tab], [role=radio], [role=option], [role=switch], [role=alert], [aria-expanded]";
  const segment = e => e.matches("button, [role=radio], [role=button]") || e.matches("label") && !!e.querySelector("input[type=radio]");
  const white = c => { const m = c.match(/[\d.]+/g).map(Number); return m[0] > 235 && m[1] > 235 && m[2] > 235; };
  const fold = e => e.closest("summary, [aria-expanded]");
  // the names of settings: small bold words of one look that nobody can press
  const names = () => [...side().querySelectorAll("*")].filter(e => own(e) && !e.closest(PRESS) && !(e.closest("label") && segment(e.closest("label"))) && seen(e) && (s => parseFloat(s.fontSize) <= 11.5 && Number(s.fontWeight) >= 600)(getComputedStyle(e)) && !/^rgb\(192, 57, 43\)/.test(getComputedStyle(e).color) && !UNIT.includes(own(e)) && own(e) !== "●");
  const UNIT = ["px", "×", "%", "x"];
  const heads = () => [...side().querySelectorAll("summary, [aria-expanded]")].filter(seen);
  const named = name => { const all = names().filter(e => own(e) === name), at = all[0]; if (at) { const s = side().getBoundingClientRect(), b = at.getBoundingClientRect(), low = Math.min(s.bottom, innerHeight), high = Math.max(s.top, 0);
    if (b.top < high + 4 || b.bottom + 110 > low) at.scrollIntoView({ block: "center" }); } return all; };
  const spoken = e => { const by = (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(id => id && document.getElementById(id)).filter(Boolean).map(text).join(" ");
    return by || e.getAttribute("aria-label") || (e.labels && [...e.labels].map(text).join(" ")) || e.getAttribute("title") || ""; };
  let count = Math.max(0, ...[...document.querySelectorAll("[data-t304-at]")].map(e => Number(e.getAttribute("data-t304-at")))); const tag = e => { if (!e.hasAttribute("data-t304-at")) e.setAttribute("data-t304-at", String(++count)); return e.getAttribute("data-t304-at"); };
  const area = at => { const b = box(at), later = [...names(), ...heads()].filter(e => e !== at && !e.contains(at) && !at.contains(e)).map(e => box(e)).filter(r => r.top >= b.bottom - 1).map(r => r.top);
    return { top: b.top - 6, line: b.bottom + 3, bottom: Math.min(box(side()).bottom, ...later), left: b.left }; };
  const row = name => { const all = named(name), at = all[0]; if (!at) return { times: 0, controls: 0, boxes: 0, picked: "", box: null, choices: [], words: "", spoken: [], tools: [], grey: false, refused: "", computer: null, all: [], top: 0, bottom: 0, left: 0 };
    const a = area(at), inside = [...side().querySelectorAll("*")].filter(e => { if (!seen(e)) return false; const r = box(e), y = (r.top + r.bottom) / 2; return y > a.top && y < a.bottom; });
    const under = inside.filter(e => (box(e).top + box(e).bottom) / 2 > a.line), beside = inside.filter(e => !under.includes(e));
    const press = under.filter(e => (e.matches("select, textarea, input:not([type=radio]):not([type=hidden])") || segment(e)) && !(e.parentElement.closest("button, [role=radio]")));
    const controls = [], bars = new Map();
    for (const e of press) {
      if (e.matches("select")) controls.push({ kind: "list", id: tag(e), picked: [...e.selectedOptions].map(o => o.text.trim()), aria: [], choices: [...e.options].filter(o => !o.disabled && !o.hidden).map(o => o.text.trim()), value: e.value, spoken: spoken(e) });
      else if (e.matches("input, textarea")) controls.push({ kind: "box", id: tag(e), picked: [], aria: [], choices: [], value: e.value, spoken: spoken(e) });
      else if (e.matches("[aria-haspopup]")) controls.push({ kind: "list", id: tag(e), picked: [text(e)], aria: [], choices: [], value: text(e), spoken: spoken(e) });
      else { const p = e.parentElement; if (!bars.has(p)) { const group = p.closest("[role=group], [role=radiogroup], fieldset"); const c = { kind: "bar", id: tag(p), picked: [], aria: [], choices: [], value: "", spoken: spoken(p) || (group ? spoken(group) : "") }; bars.set(p, c); controls.push(c); }
        const c = bars.get(p), t = text(e); tag(e); c.choices.push(t); if (white(getComputedStyle(e).color)) c.picked.push(t); const input = e.querySelector("input"); if (e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true" || input && input.checked) c.aria.push(t); }
    }
    for (const c of bars.values()) if (c.choices.length === 1) c.kind = "other";
    const choice = controls.filter(c => c.kind !== "box"), boxes = controls.filter(c => c.kind === "box");
    const screen = beside.find(e => e.matches("button, [role=button], [role=switch]") && !text(e));
    return { times: all.length, controls: choice.length, boxes: boxes.length, picked: choice.flatMap(c => c.picked).join(" + "), box: boxes.length ? boxes.map(b => b.value).join(" + ") : null, choices: choice.flatMap(c => c.choices), words: under.filter(e => own(e) && !e.closest("select")).map(own).join(" | "),
      spoken: controls.map(c => c.spoken), tools: beside.filter(e => e.matches("button, a, [role=button]") && text(e)).map(text),
      grey: beside.some(e => { const r = box(e), b = box(at); return !e.closest("button") && r.width >= 3 && r.width <= 14 && r.height >= 3 && r.height <= 20 && r.right <= b.right && r.left < b.left + 12 && (getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)" || own(e) === "●"); }),
      refused: under.filter(e => own(e) && getComputedStyle(e).color === "rgb(192, 57, 43)" && !e.matches("input")).map(own).join(" "),
      computer: screen ? screen.getAttribute("aria-pressed") === "true" || screen.getAttribute("aria-checked") === "true" : null, all: controls, /* from the panel's first name down: the panel may have been scrolled between two rows */ top: box(at).top - box(names()[0]).top, bottom: a.bottom - box(names()[0]).top, left: Math.min(box(at).left, ...beside.filter(e => own(e) === "●" && box(e).right <= box(at).left).map(e => box(e).left)) /* the grey dot is the row's first sign */ }; };
  const screenOf = name => { const at = named(name)[0], a = area(at); const e = [...side().querySelectorAll("button, [role=button], [role=switch]")].find(e => seen(e) && !text(e) && (y => y > a.top && y < a.line + 6)((box(e).top + box(e).bottom) / 2)); return e ? tag(e) : ""; };
  const toolOf = (name, word) => { const at = named(name)[0], a = area(at); const e = [...side().querySelectorAll("button, a, [role=button]")].find(e => seen(e) && text(e) === word && (y => y > a.top && y < a.line + 6)((box(e).top + box(e).bottom) / 2)); return e ? tag(e) : ""; };
  const segmentOf = (name, word) => { const c = row(name).all.find(c => c.kind === "bar" && c.choices.includes(word)); const p = c && document.querySelector('[data-t304-at="' + c.id + '"]'); const e = p && [...p.children].find(e => text(e) === word) ; return e ? tag(e) : ""; };
  // the smallest box that holds the whole row and no other setting
  const mark = name => { let e = named(name)[0]; if (!e) return false; const others = [...names(), ...heads()].filter(o => own(o) !== name); while (e.parentElement && e.parentElement !== side() && !others.some(o => e.parentElement.contains(o))) e = e.parentElement; e.setAttribute("data-t304-row", name); return true; };
  // the canvas: through frames and shadow roots
  const walk = root => [...root.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : []), ...(e.matches("iframe") && e.contentDocument ? walk(e.contentDocument) : [])]);
  const leaf = words => walk(document.querySelector(${N(CANVAS)})).filter(e => own(e) === words && e.checkVisibility());
  const drawn = words => { const all = leaf(words), e = all[0]; if (!e) return null; const s = e.ownerDocument.defaultView.getComputedStyle(e), chain = [e];
    while (chain.at(-1).parentElement && text(chain.at(-1).parentElement) === words) chain.push(chain.at(-1).parentElement);
    const solid = chain.filter(x => x.ownerDocument.defaultView.getComputedStyle(x).display !== "inline"), size = parseFloat(s.fontSize);
    return { times: all.length, size, weight: Number(s.fontWeight), family: s.fontFamily, line: s.lineHeight === "normal" ? 0 : Math.round(parseFloat(s.lineHeight) * 100) / 100, width: Math.min(...solid.map(x => x.offsetWidth)), height: Math.max(...solid.map(x => x.offsetHeight)), minHeights: solid.map(x => x.ownerDocument.defaultView.getComputedStyle(x).minHeight), maxWidths: solid.map(x => x.ownerDocument.defaultView.getComputedStyle(x).maxWidth) }; };
  const handle = () => { const e = walk(document.querySelector(${N(CANVAS)})).find(e => e.matches("[data-m04-height-handle]") && e.checkVisibility()); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), f = e.ownerDocument.defaultView.frameElement; let x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; if (f) { const b = f.getBoundingClientRect(), z = b.width / f.offsetWidth; x = b.left + x * z; y = b.top + y * z; } return { x, y }; };
  return { handle, seen, own, text, box, side, names, named, heads, row, area, screenOf, toolOf, segmentOf, mark, drawn, leaf, tag };
})()`;

export const js = <T>(p: Page, code: string): Promise<T> => p.evaluate(code);
export async function row(p: Page, name: string): Promise<Row> { await js(p, EYES); return js<Row>(p, `T304.row(${N(name)})`); }
/** Exactly one group under the name, and its box only while a unit is picked: "" or what is wrong. */
export const one = (r: Row): string => [r.times !== 1 && `the name stands ${r.times} times`, r.controls !== 1 && `${r.controls} controls under one name: ${N(r.all.map(c => [c.kind, c.picked, c.value]))}`,
  r.boxes !== (UNITS.includes(r.picked) ? 1 : 0) && `${r.boxes} boxes while ‘${r.picked}’ is picked`].filter(Boolean).join("; ");
/** What a person reads: "px 20", "Small", "Large + px 20" on a row with two controls. */
export const says = (r: Row): string => r.box === null ? r.picked : `${r.picked} ${r.box}`.trim();

export async function wait<T>(read: () => Promise<T>, right: (v: T) => boolean, ms = 4000): Promise<T> { let v = await read(); for (const end = Date.now() + ms; Date.now() < end && !right(v);) { await new Promise(r => setTimeout(r, 80)); v = await read(); } return v; }
const at = (p: Page, id: string) => p.locator(`[data-t304-at="${id}"]`);

export async function openFold(p: Page, name = "Size") {
  await js(p, EYES); const id = await js<string>(p, `(e => e ? T304.tag(e) : "")(T304.heads().find(e => T304.text(e).replace(/[^\\p{L} ]/gu, "").trim() === ${N(name)}))`); if (!id) throw new Error("no fold " + name);
  const open = () => js<boolean>(p, `(e => e.getAttribute("aria-expanded") === "true" || !!e.closest("details")?.open)(document.querySelector('[data-t304-at="${id}"]'))`);
  if (!await open()) await at(p, id).click(); if (!await wait(open, Boolean)) throw new Error("the fold " + name + " doesn't open"); await settle(p); }
export async function pick(p: Page, name: string, choice: string) {
  const r = await row(p, name), list = r.all.find(c => c.kind === "list" && c.choices.includes(choice)), bar = r.all.find(c => c.kind === "bar" && c.choices.includes(choice));
  if (list && !bar) await at(p, list.id).selectOption({ label: choice }); else { const id = await js<string>(p, `T304.segmentOf(${N(name)}, ${N(choice)})`); if (!id) throw new Error(`‘${name}’ doesn't offer ‘${choice}’: ${r.choices.join(" / ")}`); await at(p, id).click(); }
  await p.waitForTimeout(250); await settle(p); }
export async function type(p: Page, name: string, value: string) {
  const r = await row(p, name), box = r.all.filter(c => c.kind === "box").at(-1); if (!box) throw new Error(`‘${name}’ has no box in sight, it says ‘${says(r)}’`);
  await at(p, box.id).fill(value); await p.evaluate("document.activeElement?.blur()"); await p.waitForTimeout(250); await settle(p); }
export async function reset(p: Page, name: string) { await js(p, EYES); const id = await js<string>(p, `T304.toolOf(${N(name)}, "Reset")`); if (!id) throw new Error(`‘${name}’ has no Reset`); await at(p, id).click(); await p.waitForTimeout(250); await settle(p); }
export async function undo(p: Page) { await p.evaluate("document.activeElement?.blur()"); await p.keyboard.press("ControlOrMeta+z"); await p.waitForTimeout(350); await settle(p); }
/** The small screen button beside the name: the setting stands for the computer, or for the phone again. */
export async function place(p: Page, name: string, where: "phone" | "computer") {
  const r = await row(p, name); if (r.computer === null) throw new Error(`‘${name}’ has no screen button`); if (r.computer === (where === "computer")) return;
  await at(p, await js<string>(p, `T304.screenOf(${N(name)})`)).click(); const now = await wait(() => row(p, name), v => v.computer === (where === "computer")); if (now.computer !== (where === "computer")) throw new Error(`‘${name}’ doesn't go to the ${where}: ${await js(p, `document.querySelector('[data-t304-at="' + T304.screenOf(${N(name)}) + '"]')?.outerHTML.slice(0, 300)`)}`); await settle(p); }
/** The canvas as a phone or as a computer. */
export async function canvas(p: Page, as: "Phone" | "Desktop") { await p.locator(`[data-canvas-switch="${as === "Phone" ? "mobile" : "desktop"}"]`).filter({ visible: true }).first().click(); await p.waitForTimeout(500); await settle(p); }
