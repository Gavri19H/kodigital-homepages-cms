// @ts-nocheck -- EYES runs inside the page, and this build has no DOM types; what is exported is typed for the tests.
// T227: the one table of the CMS, read as a person sees it. The set-ups (nine connections; the draft Spring with Start, Red and Blue),
// the reading of card, heads and names, and the reader of the thin lines, which looks at the points of a one-to-one picture, never at styles.
import { inflateSync } from "node:zlib";
import type { Page } from "playwright";
import { C, enter, js, LONG as W60, spoil, startWorld, until, type World } from "./dyn-t129-page";
import { keep, shoot } from "./dyn-t142-page";
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export { js, keep, shoot, until, W60, type World };
export const ALL = ["Pine", "Fern", "Moss", "Adler", "Lime", "Loom", "Oak", "Post", "Rose"];
export const REFUSED = "Check the funnel.", LONGEST = "Changed in another window. Copy your change, reload, then save again.";
export type Finding = { rule: string; says: string };

/* ---------- eyes ---------- */
const EYES = String.raw`window.T227 = (() => {
  const seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const q = (s, root) => [...(root || document).querySelectorAll(s)].filter(seen), flat = t => (t || "").replace(/\s+/g, " ").trim();
  const T = "table, [role=table], [role=grid]", BOX = "input:not([type=hidden]), select, textarea";
  const heads = t => q("thead th, thead td, th[scope=col], [role=columnheader]", t).filter(e => e.closest(T) === t);
  const kinds = { connections: h => /^name$/i.test(h[0]) && /^kind$/i.test(h[1]) && /^state$/i.test(h[2]), plan: h => /^moment\b/i.test(h[0] || "") };
  const table = place => q(T).find(t => kinds[place](heads(t).map(h => flat(h.innerText)))) || null;
  const plus = () => q("[data-l11-add]").find(e => /connection/i.test(e.innerText)) || q("button, a").find(e => /^\+ ?Connection$/.test(flat(e.innerText))) || null;
  const css = e => getComputedStyle(e);
  const hex = c => { const m = (c.match(/[\d.]+/g) || []).map(Number); return m[3] === 0 ? "none" : "#" + m.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, "0")).join("").toUpperCase(); };
  const card = e => { for (let x = e && e.parentElement; x && x !== document.body; x = x.parentElement) { const s = css(x); if (["Top", "Right", "Bottom", "Left"].every(k => parseFloat(s["border" + k + "Width"]) > 0) && parseFloat(s.borderTopLeftRadius) > 0) return x; } return null; };
  const scroller = e => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/auto|scroll/.test(css(x).overflowX + css(x).overflowY)) return x; return null; };
  const rect = e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
  /** The first drawn words in there (a menu's sign or an arrow is none): where they stand and how they look. */
  const word = e => { const walk = document.createTreeWalker(e, 4); for (let n; (n = walk.nextNode());) { if (!n.data.trim() || /^[\u22EF\u2026+\u25B6\u25B8\u25BE\u25BC\s]+$/.test(n.data) || !seen(n.parentElement)) continue; const g = document.createRange(); g.selectNodeContents(n); const r = [...g.getClientRects()].filter(r => r.width > 0); if (!r.length) continue;
      const s = css(n.parentElement), p = n.parentElement; return { text: flat(n.data), left: Math.min(...r.map(r => r.left)), right: Math.max(...r.map(r => r.right)), top: r[0].top, bottom: r[r.length - 1].bottom, lines: new Set(r.map(r => Math.round(r.top))).size, size: s.fontSize, weight: s.fontWeight, ink: hex(s.color), caps: s.textTransform, gap: parseFloat(s.letterSpacing) || 0, high: parseFloat(s.lineHeight) || r[0].height, dots: s.textOverflow, cut: p.scrollWidth > p.clientWidth + 1, title: (p.closest("[title]") || {}).title || "" }; } return null; };
  const cells = r => [...r.children].filter(e => e.matches("td, th, [role=cell], [role=rowheader], [role=gridcell]") && seen(e));
  const rowsAt = t => q("tr, [role=row]", t).filter(r => r.closest(T) === t && !heads(t).some(h => r.contains(h)));
  const kind = r => q(BOX, r).length || q("button", r).some(b => /^(cancel|save cell)$/i.test(flat(b.innerText))) ? "open" : cells(r).length < 2 && (cells(r).some(c => (c.colSpan || 1) > 1 || c.hasAttribute("aria-colspan")) || r.closest(T).querySelector("[data-l11-moment]") && !r.matches("[data-l11-moment]")) ? "group" : "name";
  const inside = c => { const s = css(c); return [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat); };
  const cardOf = e => { const c = card(e); if (!c) return null; const s = css(c), b = c.getBoundingClientRect(), kids = [...c.children].filter(seen).map(rect), edge = parseFloat(s.borderTopWidth);
    return { ...rect(c), ground: hex(s.backgroundColor), line: ["Top", "Right", "Bottom", "Left"].map(k => hex(s["border" + k + "Color"]) + " " + s["border" + k + "Width"]), corner: s.borderTopLeftRadius, pad: inside(c), room: [Math.min(...kids.map(k => k.top)) - b.top - edge, Math.min(...kids.map(k => k.left)) - b.left - edge] }; };
  const look = place => { const t = table(place); if (!t) return null; const H = heads(t), box = scroller(t), w = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: innerHeight }, clip = { ...w };
    for (let x = t.parentElement; x && x !== document.body; x = x.parentElement) if (/auto|scroll|hidden|clip/.test(css(x).overflowX + css(x).overflowY)) { const b = x.getBoundingClientRect(), l = b.left + x.clientLeft, u = b.top + x.clientTop; clip.left = Math.max(clip.left, l); clip.top = Math.max(clip.top, u); clip.right = Math.min(clip.right, l + x.clientWidth); clip.bottom = Math.min(clip.bottom, u + x.clientHeight); }
    const under = Math.max(...H.map(h => h.getBoundingClientRect().bottom));
    const rows = rowsAt(t).map(r => { const b = rect(r), xs = [.1, .35, .6, .9].map(f => Math.max(b.left, clip.left) + f * (Math.min(b.right, clip.right) - Math.max(b.left, clip.left))), L = cells(r);
      return { ...b, kind: kind(r), text: flat(r.innerText).slice(0, 60), free: xs.every(x => { const e = document.elementFromPoint(x, b.bottom - 2); return !!e && t.contains(e) && !H.some(h => h.contains(e)); }), first: L[0] ? { ...rect(L[0]), pad: inside(L[0]), word: word(L[0]) } : null, cells: L.map(c => ({ ...rect(c), word: word(c), text: flat(c.innerText).slice(0, 80) })) }; });
    return { place, clip, under, table: rect(t), box: box && { ...rect(box), scroll: box.scrollTop, most: box.scrollHeight - box.clientHeight, side: box.scrollLeft, wide: box.scrollWidth - box.clientWidth },
      heads: H.map(h => ({ ...rect(h), text: flat(h.innerText), pad: inside(h), word: word(h), front: (e => !!e && (h.contains(e) || e.contains(h)))(document.elementFromPoint(Math.max(h.getBoundingClientRect().left, clip.left) + 8, (h.getBoundingClientRect().top + under) / 2)) })), rows, card: cardOf(t) }; };
  /** The arrow at the end of a row, as a letter or painted behind an element. */
  const arrow = r => { for (const e of [...q("*", r)].reverse()) { const n = [...e.childNodes].find(n => n.nodeType === 3 && /[\u25B6\u25B8\u25BE\u25BC]/.test(n.data)); if (n) { const g = document.createRange(), i = n.data.search(/[\u25B6\u25B8\u25BE\u25BC]/); g.setStart(n, i); g.setEnd(n, i + 1); const b = g.getBoundingClientRect(), s = css(e); return { sign: n.data[i], left: b.left, right: b.right, top: b.top, bottom: b.bottom, size: s.fontSize, ink: hex(s.color) }; }
      for (const at of ["::after", "::before"]) { const s = getComputedStyle(e, at), m = /[\u25B6\u25B8\u25BE\u25BC]/.exec(s.content); if (m) { const b = e.getBoundingClientRect(), w = parseFloat(s.width) || 8; return { sign: m[0], left: at === "::after" ? b.right - w : b.left, right: at === "::after" ? b.right : b.left + w, top: b.top, bottom: b.bottom, size: s.fontSize, ink: hex(s.color) }; } } } return null; };
  const arrows = place => { const t = table(place); return t ? rowsAt(t).map(arrow) : []; };
  const button = re => q("button, a, [role=button]").find(e => re.test(flat(e.innerText))) || null;
  /** What stands under the rows: + Connection, the list's Save, Site connections. */
  const foot = () => { const t = table("connections"), p = plus(), c = p && cardOf(p), from = p && p.getBoundingClientRect(), S = q("button").filter(e => /^save$/i.test(flat(e.innerText)) && p && (p.compareDocumentPosition(e) & 4 || e.matches("[data-l11-save]"))).sort((a, b) => Math.abs(a.getBoundingClientRect().top - from.top) - Math.abs(b.getBoundingClientRect().top - from.top))[0], site = q("*").find(e => [...e.childNodes].some(n => n.nodeType === 3 && /^\s*Site connections\b/i.test(n.data)));
    const look = e => e && { ...rect(e), text: flat(e.innerText), ground: hex(css(e).backgroundColor), edge: parseFloat(css(e).borderTopWidth) && css(e).borderTopStyle !== "none" ? hex(css(e).borderTopColor) : "none", ink: hex(css(e).color) };
    return { card: c, under: t ? rect(t) : null, plus: look(p), save: look(S), site: look(site) }; };
  const outline = (e, deep) => !e || deep < 0 ? "" : [...(e ? [e] : [])].map(x => "<" + x.tagName.toLowerCase() + [...x.attributes].filter(a => /^(class|role|data-|aria-|title)/.test(a.name)).map(a => " " + a.name + "=" + a.value.slice(0, 40)).join("") + ">" + (x.children.length ? [...x.children].slice(0, 5).map(c => outline(c, deep - 1)).join("") : flat(x.textContent).slice(0, 30))).join("\n");
  const reads = () => flat(document.body.innerText).slice(0, 900);
  return { arrow, arrows, button, foot, seen, q, flat, heads, table, plus, card, scroller, word, cells, rowsAt, kind, cardOf, look, outline, reads, rect, css, hex };
})();`;
export interface Word { text: string; left: number; right: number; top: number; bottom: number; lines: number; size: string; weight: string; ink: string; caps: string; gap: number; high: number; dots: string; cut: boolean; title: string }
export interface Rect { left: number; right: number; top: number; bottom: number }
export interface Row extends Rect { kind: "name" | "group" | "open"; text: string; free: boolean; first: (Rect & { pad: number[]; word: Word | null }) | null; cells: (Rect & { word: Word | null; text: string })[] }
export interface Card extends Rect { ground: string; line: string[]; corner: string; pad: number[]; room: number[] }
export interface Look { place: string; clip: Rect; under: number; table: Rect; box: (Rect & { scroll: number; most: number; side: number; wide: number }) | null; heads: (Rect & { text: string; pad: number[]; word: Word | null; front: boolean })[]; rows: Row[]; card: Card | null }
export type Place = "connections" | "plan";
export const look = (p: Page, place: Place) => js<Look | null>(p, `T227.look("${place}")`);

/* ---------- the picture, point by point ---------- */
export interface Img { w: number; h: number; at(x: number, y: number): number[] }
export function decode(png: Buffer): Img {
  let w = 0, h = 0, n = 3; const parts: Buffer[] = [];
  for (let i = 8; i < png.length;) { const size = png.readUInt32BE(i), type = png.toString("latin1", i + 4, i + 8), d = png.subarray(i + 8, i + 8 + size); if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || d[12]) throw new Error("another kind of png"); n = d[9] === 6 ? 4 : 3; } if (type === "IDAT") parts.push(d); i += size + 12; }
  const raw = inflateSync(Buffer.concat(parts)), len = w * n, out = Buffer.alloc(h * len);
  for (let y = 0; y < h; y++) { const f = raw[y * (len + 1)]!; for (let x = 0; x < len; x++) {
    const v = raw[y * (len + 1) + 1 + x]!, a = x >= n ? out[y * len + x - n]! : 0, b = y ? out[(y - 1) * len + x]! : 0, c = x >= n && y ? out[(y - 1) * len + x - n]! : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    out[y * len + x] = v + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c); } }
  return { w, h, at: (x, y) => x < 0 || y < 0 || x >= w || y >= h ? [-1, -1, -1] : [...out.subarray((y * w + x) * n, (y * w + x) * n + 3)] };
}
const THIN = [[0xEE, 0xF1, 0xF6]], UNDER_HEADS = [...THIN, [0xE1, 0xE6, 0xEE], [0xE4, 0xE8, 0xEF]];
const near = (c: number[], of: number[][]) => of.some(o => o.every((v, i) => Math.abs(v - c[i]!) <= 2));
const hexOf = (c: number[]) => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase();
/** One lower edge: exactly one point high, at one height, through every column. An upright line of a point or two is no fault. */
export function edgeFaults(img: Img, what: string, bottom: number, from: number, to: number, colours = THIN, first = false): string[] {
  const y0 = Math.round(bottom) - 3, band = [0, 1, 2, 3, 4], runs: { at: string; a: number; b: number }[] = [];
  for (let x = Math.ceil(from) + 1; x < Math.floor(to) - 1; x++) { const all = band.filter(i => near(img.at(x, y0 + i), colours)), at = (first ? all.slice(0, 1) : all).join(); // first: what scrolls by just under the heads is no second line
    const last = runs.at(-1); if (last?.at === at) last.b = x; else runs.push({ at, a: x, b: x }); }
  const real = runs.filter(r => !(r.b - r.a < 2 && r.at === band.join())), one = real.filter(r => r.at.length === 1), out: string[] = [];
  if (!real.length) return [`${what}: nothing to read`];
  const width = (r: { a: number; b: number }) => r.b - r.a + 1, say = (r: { a: number; b: number }) => `x ${r.a} to ${r.b}`;
  const usual = [...new Set(one.map(r => r.at))].sort((a, b) => one.filter(r => r.at === b).reduce((n, r) => n + width(r), 0) - one.filter(r => r.at === a).reduce((n, r) => n + width(r), 0))[0];
  const none = real.filter(r => !r.at), thick = real.filter(r => r.at.length > 1), step = one.filter(r => r.at !== usual);
  if (none.length) out.push(`${what}: no line at ${none.slice(0, 4).map(say).join(", ")} (there: ${band.map(i => hexOf(img.at(none[0]!.a, y0 + i))).join(" ")}, y ${y0} to ${y0 + 4})`);
  if (thick.length) out.push(`${what}: a double or thick line at ${thick.slice(0, 4).map(say).join(", ")} (points ${thick[0]!.at} of y ${y0})`);
  if (step.length) out.push(`${what}: a step of ${Number(step[0]!.at) - Number(usual)} px at ${step.slice(0, 4).map(say).join(", ")}`);
  return out;
}
/** The rows whose lower edge stands free in the window now, and what is wrong with their lines. */
export function lineFaults(img: Img, g: Look): { read: string[]; out: string[] } {
  const from = Math.max(g.clip.left, g.table.left), to = Math.min(g.clip.right, g.table.right), read: string[] = [], out: string[] = [];
  if (g.under > 2 && g.under <= g.clip.bottom) out.push(...edgeFaults(img, "under the heads", g.under, from, to, UNDER_HEADS, !!g.box?.scroll));
  g.rows.forEach((r, i) => { const whole = r.top >= g.under - 1.5 || r.kind === "open" && r.bottom > g.under + 8;
    // A row's line lies on the pixel under it: a row that ends with the window's own edge is read at the next place. The last row has no next place.
    if (!whole || r.bottom > g.clip.bottom + (i === g.rows.length - 1 ? .6 : -1) || r.bottom < g.clip.top || !r.free) return;
    read.push(String(i)); out.push(...edgeFaults(img, `${r.kind === "name" ? "row" : r.kind === "group" ? "group" : "open settings"} “${r.text.slice(0, 24)}”`, r.bottom, from, to)); });
  return { read, out };
}
export const snap = async (p: Page) => { await p.evaluate("for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"); return decode(await p.screenshot({ scale: "css", caret: "hide" })); };

/* ---------- set-ups ---------- */
export interface Setup { have?: string[]; plan?: "spring"; keysRefused?: boolean }
const cell = (key: string, of: string, event: string, fields: unknown[], more = {}) => ({ key, connector_id: C[of]!.id, event, rules: {}, fields, ...more });
/** A funnel of its own for each case, straight in the store; the page opens on Data. */
export async function world(width: number, o: Setup = {}): Promise<World & { gets: string[] }> {
  const have = o.plan ? ["Pine", "Adler"] : o.have ?? ALL, w = await startWorld(width, { have, rename: o.plan ? { Adler: "Shop" } : { Lime: W60 }, keys: have.includes("Pine") ? { Pine: "sample-key-0001" } : {} }) as World & { gets: string[] };
  try {
    if (have.length) spoil(w, a => {
      for (const c of a.connectors) if (c.id === C.Fern!.id) Object.assign(c.facebook, { browser: false, server: false });
      for (const m of a.plan) for (const x of m.cells) if (x.key === "oak-register") x.fields = x.fields.slice(0, 3); // a list of 27 names is T129's, not this order's
      if (o.plan) { const buy = [{ name: "transaction_id", source: { const: "Order1" } }]; a.plan = [{ moment: "quote_started", cells: [cell("start", "Pine", "Start", [{ name: "Colour", source: { const: "Gold" } }], { op: "event" })] }, { moment: "purchase", cells: [cell("red", "Adler", "Red", buy), cell("blue", "Adler", "Blue", buy)] }]; }
      else if (!have.includes("Oak")) a.plan = [];
    });
    if (width === 390) { const c = await w.page.context().newCDPSession(w.page); await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); }
    await w.page.addInitScript(EYES); w.gets = [];
    w.page.on("request", r => { if (r.method() === "GET" && /\/api\/admin\//.test(r.url())) w.gets.push(new URL(r.url()).pathname); });
    if (o.keysRefused) await w.page.route(u => /vault|\/keys?\b/.test(u.pathname) || /scr-connections$/.test(u.pathname) && u.searchParams.get("tab") === "App account", r => r.request().method() === "GET" ? r.fulfill({ status: 503, contentType: "application/json", body: "{}" }) : r.fallback());
    await enter(w); return w;
  } catch (e) { await w.close(); throw e; }
}
export async function inPlace<T>(width: number, place: Place, o: Setup, run: (w: World & { gets: string[] }, p: Page) => Promise<T>): Promise<T> {
  const w = await world(width, o); try { if (place === "plan") await toPlan(w.page); return await run(w, w.page); } finally { await w.close(); }
}
export async function toPlan(p: Page) {
  await p.locator('[data-insp-screen="scr-event-plan"]').filter({ visible: true }).first().click();
  if (!await until(p, () => js<boolean>(p, `!!T227.table("plan")`), Boolean, 6000)) throw new Error("no table with the head Moment; the page reads: " + await js<string>(p, "T227.reads()"));
  await p.evaluate("document.fonts.ready"); await p.waitForTimeout(300);
}

/* ---------- what each place must look like ---------- */
export const KINDS: Record<string, string> = { Pine: "Amplitude", Fern: "Facebook", Moss: "Google Analytics", Adler: "Google Ads", Lime: "AppLovin", Loom: "Loops", Oak: "App account", Rose: "Pixel", Post: "Web address" };
const INK = "#1A1F36", f1 = (n: number) => Math.round(n * 10) / 10, off = (a: number, b: number, by = 1) => Math.abs(a - b) > by;
export function cardFaults(c: Card | null): string[] {
  if (!c) return ["CARD: no card with a line and round corners around it"];
  const out: string[] = [], say = (what: string, seen: unknown) => out.push(`CARD: ${what}: ${JSON.stringify(seen)}`);
  if (c.ground !== "#FFFFFF") say("not white", c.ground);
  if (c.line.some(l => l !== "#E1E6EE 1px")) say("its line isn't 1 px #E1E6EE", c.line);
  if (c.corner !== "9px") say("its corners aren't 9", c.corner);
  if (c.pad.join() !== "10,12,10,12" && (off(c.room[0]!, 10) || off(c.room[1]!, 12))) say("not 10 by 12 inside", { padding: c.pad, room: c.room.map(f1) });
  return out;
}
export function headFaults(g: Look, names: string[]): string[] {
  const out: string[] = [], got = g.heads.map(h => h.text);
  names.forEach((n, i) => { if (got[i]?.toLowerCase() !== n.toLowerCase()) out.push(`HEADS: ${n} isn't head ${i + 1}: ${JSON.stringify(got)}`); });
  for (const h of g.heads) { const w = h.word; if (!w) continue; const bad: string[] = [];
    if (w.size !== "9.5px") bad.push(w.size); if (w.weight !== "700") bad.push("weight " + w.weight); if (w.caps !== "uppercase" && w.text !== w.text.toUpperCase()) bad.push("no capitals"); if (off(w.gap, .665, .03)) bad.push(`letter gap ${w.gap} px`); if (w.ink !== "#8A93A3") bad.push(w.ink);
    if (h.pad.join() !== "5,6,5,6") bad.push("inside " + h.pad.join(" ")); if (bad.length) out.push(`HEADS: “${w.text}” is ${bad.join(", ")}`); }
  return out;
}
export function nameFaults(g: Look): string[] {
  const out: string[] = [], head = g.heads[0]?.word, rows = g.rows.filter(r => r.kind === "name");
  for (const r of rows) { const w = r.first?.word, bad: string[] = []; if (!w) { out.push(`NAMES: a row without a name: “${r.text}”`); continue; }
    if (w.size !== "11.5px") bad.push(w.size); if (w.weight !== "600") bad.push("weight " + w.weight); if (w.ink !== INK) bad.push(w.ink);
    if (off(w.left - r.first!.left, 6, .7)) bad.push(`${f1(w.left - r.first!.left)} px from its cell's edge, not 6`); if (w.top - r.first!.top < 4.5) bad.push(`only ${f1(w.top - r.first!.top)} px over its letters`);
    if (head && off(w.left, head.left)) bad.push(`${f1(w.left - head.left)} px beside the left edge of its head`); if (bad.length) out.push(`NAMES: “${w.text.slice(0, 24)}” is ${bad.join(", ")}`); }
  return out;
}
/** Every row's line, the page moved on until each row has been read once. Only for a table that doesn't scroll by itself. */
export async function allLines(p: Page, place: Place): Promise<string[]> {
  const out = new Set<string>(), read = new Set<string>(); let g = (await look(p, place))!;
  for (let i = 0; i < 14; i++) {
    const r = lineFaults(await snap(p), g); r.out.forEach(x => out.add("LINES: " + x)); r.read.forEach(x => read.add(x));
    const next = g.rows.findIndex((_, n) => !read.has(String(n))); if (next < 0) return [...out];
    if (i === 13) break;
    await js(p, `(() => { const r = T227.rowsAt(T227.table("${place}"))[${next}]; r.style.scrollMarginBottom = "${40 + 40 * (i % 4)}px"; r.scrollIntoView({ block: "end" }); r.style.scrollMarginBottom = ""; })()`); await p.waitForTimeout(80); g = (await look(p, place))!;
  }
  return [...out, `LINES: the lower edge of ${g.rows.filter((_, n) => !read.has(String(n))).map(r => "“" + r.text.slice(0, 24) + "”").join(", ")} never stood free in the window`];
}
export interface Arrow extends Rect { sign: string; size: string; ink: string }
type Foot = { card: Card | null; under: Rect | null; plus: (Rect & { text: string; ground: string; edge: string; ink: string }) | null; save: (Rect & { text: string }) | null; site: Rect | null };
export const foot = (p: Page) => js<Foot>(p, "T227.foot()");
export const missing = async (p: Page, what: string) => [`${what}; the page reads: ${await js<string>(p, "T227.reads()")}`];
/** The connections: every row's words, state and arrow; with `open` that row's settings; else what stands under the rows. */
export async function connections(p: Page, o: { open?: string; refused?: boolean } = {}): Promise<string[]> {
  await p.evaluate("scrollTo(0, 0)"); const g = await look(p, "connections");
  if (!g) return [...cardFaults((await foot(p)).card), ...await missing(p, "HEADS: no table with the heads Name, Kind, State")];
  const out = [...cardFaults(g.card), ...headFaults(g, ["Name", "Kind", "State"]), ...nameFaults(g)], A = await js<(Arrow | null)[]>(p, `T227.arrows("connections")`), names = g.rows.map((r, i) => ({ r, a: A[i] })).filter(x => x.r.kind === "name"), head = g.heads.map(h => h.word);
  if (names.length !== ALL.length) out.push(`ROWS: ${names.length} rows instead of nine: ${JSON.stringify(names.map(x => x.r.text))}`);
  names.forEach(({ r, a }, i) => { const n = ALL[i]!, want = n === "Lime" ? W60 : n, [name, kind, state] = r.cells, w = name?.word, is = o.open === n; if (!name || !kind || !state) { out.push(`ROWS: ${n} has ${r.cells.length} cells`); return; }
    if (w?.text !== want) out.push(`NAMES: row ${i + 1} says “${w?.text}”, not “${want}”`);
    if (name.right - name.left <= Math.max(kind.right - kind.left, state.right - state.left)) out.push(`NAMES: Name isn't the widest column: ${[name, kind, state].map(c => f1(c.right - c.left)).join(", ")}`);
    if (n === "Lime" && w) { if (is ? w.cut || w.right > name.right + .5 : g.clip.right < 500 && !w.cut || w.cut && (w.dots !== "ellipsis" || w.title !== W60) || w.lines > 1) out.push(`NAMES: ${is ? "open, the long name must stand whole" : "the long name must end in … and stand whole in its title"}: ${JSON.stringify({ cut: w.cut, dots: w.dots, title: w.title.length, lines: w.lines, right: f1(w.right), cell: f1(name.right) })}`); }
    const says = o.refused && /Pine|Loom|Oak/.test(n) ? "Not checked" : /Loom|Oak/.test(n) ? "No key" : n === "Fern" ? "Off" : "On", text = state.text.replace(/[▶▸▾▼]/g, "").trim();
    if (text !== says) out.push(`STATE: ${n} says “${text}”, not “${says}”`); else if (says === "On" && state.word?.ink !== "#1F8A5B") out.push(`STATE: On of ${n} is ${state.word?.ink}`);
    if (kind.text !== KINDS[n]) out.push(`KIND: ${n} says “${kind.text}”, not “${KINDS[n]}”`);
    for (const [what, c, h] of [["KIND", kind, head[1]], ["STATE", state, head[2]]] as const) { const x = c.word; if (!x) continue; if (x.size !== "11.5px" || x.weight !== "400") out.push(`${what}: ${n} is ${x.size} ${x.weight}, not 11.5px 400`); if (off(x.left - c.left, 6, .7) || h && off(x.left, h.left)) out.push(`${what}: ${n} starts ${f1(x.left - c.left)} px in its cell and ${h ? f1(x.left - h.left) : "?"} px beside its head`); if (x.right > g.clip.right) out.push(`${what}: ${n} is cut at the right edge`); }
    if (!a) out.push(`ARROW: ${n} has none: “${r.text}”`); else { if (a.sign !== (is ? "▾" : "▸")) out.push(`ARROW: ${n} shows ${a.sign}`); if (a.size !== "10px" || a.ink !== "#6B7688") out.push(`ARROW: ${n}'s is ${a.size} ${a.ink}`); const first = names[0]!.a; if (first && off(a.left, first.left)) out.push(`ARROW: ${n}'s stands ${f1(a.left - first.left)} px beside the first`); if (state.word && a.left - state.word.right < 3) out.push(`ARROW: ${n}'s stands ${f1(a.left - state.word.right)} px from its state`); if (a.right > g.clip.right + .5) out.push(`ARROW: ${n}'s is cut at the right edge`); }
  });
  const at = g.rows.findIndex(r => r.kind === "open"), opened = g.rows[at];
  if (o.open) { const before = g.rows[at - 1]; if (!opened || !before?.text.startsWith((o.open === "Lime" ? W60 : o.open).slice(0, 20))) out.push(`OPEN: the settings aren't the row under ${o.open}: ${JSON.stringify(g.rows.map(r => r.kind + " " + r.text.slice(0, 20)))}`); else if (g.card && (opened.left < g.card.left || opened.right > g.card.right || Math.min(opened.bottom, g.clip.bottom) > g.card.bottom)) out.push("OPEN: the settings leave the card"); }
  else { if (opened) out.push("OPEN: settings stand open"); out.push(...footFaults(await foot(p))); }
  return [...out, ...await allLines(p, "connections")];
}
export function footFaults(f: Foot): string[] {
  const { card, plus, save, site, under } = f, seen = JSON.stringify({ card: card && [card.left, card.top, card.right, card.bottom].map(f1), plus, save, site }); if (!plus || !save) return [`FOOT: + Connection or Save is missing: ${seen}`];
  const out: string[] = [], inCard = (r: Rect) => card && r.left >= card.left && r.right <= card.right && r.top >= card.top && r.bottom <= card.bottom;
  if (!inCard(plus) || !inCard(save)) out.push("FOOT: + Connection and Save must stand in the card");
  if (under && plus.top < under.bottom - .5) out.push("FOOT: + Connection isn't under the rows");
  if (card && (plus.left - card.left > 26 || card.right - save.right > 20)) out.push("FOOT: + Connection must stand left and Save right");
  if (save.top > plus.bottom || plus.top > save.bottom) out.push("FOOT: + Connection and Save aren't on one line");
  if (plus.edge !== "none" || !/none|#FFFFFF/.test(plus.ground) || !/#2A5D93|#1B3A5C/.test(plus.ink)) out.push("FOOT: + Connection doesn't look like a link");
  if (!site || site.top < save.bottom) out.push("FOOT: Site connections doesn't follow under it");
  return out.map(x => `${x}: ${seen}`);
}
/** No connection: the card, no heads, no rows, no line over + Connection. */
export async function noConnection(p: Page): Promise<string[]> {
  await p.evaluate("scrollTo(0, 0)"); const f = await foot(p), out = [...cardFaults(f.card), ...footFaults(f)];
  if (await js<number>(p, `T227.q("th, [role=columnheader]", T227.card(T227.plus()) || undefined).filter(e => /^(name|kind|state)$/i.test(T227.flat(e.innerText))).length`)) out.push("HEADS: heads without a row");
  if (f.card && f.plus) { const img = await snap(p), a = Math.ceil(f.card.left) + 4, b = Math.floor(f.card.right) - 4; for (let y = Math.ceil(f.card.top) + 2; y < f.plus.top; y++) { let n = 0; for (let x = a; x < b; x++) if (near(img.at(x, y), UNDER_HEADS)) n++; if (n > 20) { out.push(`LINES: a line over + Connection at y ${y}`); break; } } }
  return out;
}
/** The Event plan: read at each place the table can be scrolled to. */
export async function eventPlan(p: Page, o: { open?: boolean; side?: boolean } = {}): Promise<string[]> {
  await p.evaluate("scrollTo(0, 0)"); const first = await look(p, "plan"); if (!first) return missing(p, "HEADS: no table with the head Moment");
  const out = new Set([...cardFaults(first.card), ...headFaults(first, ["Moment"]), ...nameFaults(first)]), read = new Set<string>(), been = new Set<string>();
  if (o.open && !first.rows.some(r => r.kind === "open")) out.add("OPEN: no open event in the table");
  if (o.side && !(first.box && first.box.wide > 0)) out.add("SCROLL: the table can't be scrolled right");
  for (const x of o.side ? [0, 99999] : [0]) for (const y of [0, 200, 500, ...(o.side ? [] : Array.from({ length: 16 }, (_, i) => 620 + 120 * i)), ...(o.side ? [] : [100, 330]), 99999]) {
    await js(p, `(() => { const b = T227.scroller(T227.table("plan")); if (b) b.scrollTo(${x}, ${y}); })()`); await p.waitForTimeout(60);
    const g = (await look(p, "plan"))!, at = `${Math.round(g.box?.side ?? 0)}/${Math.round(g.box?.scroll ?? 0)}`; if (been.has(at)) continue; been.add(at);
    const r = lineFaults(await snap(p), g); r.out.forEach(t => out.add(`LINES: scrolled ${at}: ${t}`)); r.read.forEach(n => read.add(n));
    if (!r.read.length && g.rows.length) out.add(`LINES: scrolled ${at}: no row stands whole in the table`);
    if (g.box && g.box.scroll > 0 && (off(g.heads[0]!.top, g.clip.top, 1.6) || !g.heads[0]!.front)) out.add(`SCROLL: scrolled ${at}: the heads don't stay on top: ${f1(g.heads[0]!.top)} in ${f1(g.clip.top)}`);
    if (g.box && g.box.side > 0) for (const c of [g.heads[0]!, ...g.rows.filter(r => r.kind === "name").map(r => r.first!)]) if (off(c.left, g.clip.left, 1.6)) { out.add(`SCROLL: scrolled ${at}: the first column doesn't stay left: ${f1(c.left)} in ${f1(g.clip.left)}`); break; }
  }
  const never = first.rows.filter((_, i) => !read.has(String(i))).map(r => r.text.slice(0, 24)); if (never.length) out.add("LINES: never whole at any place: " + never.join(", "));
  if (o.open) { const ground = await js<string>(p, `(() => { const t = T227.table("plan"), b = T227.q("button", t).find(b => /^save cell$/i.test(T227.flat(b.innerText))); for (let x = b && b.parentElement; x && x !== t; x = x.parentElement) { const h = T227.hex(getComputedStyle(x).backgroundColor); if (h !== "none") return h; } return "none"; })()`); if (ground !== "#F7F9FC") out.add(`GROUND: the open event stands on ${ground}, not #F7F9FC`); }
  await js(p, `(() => { const b = T227.scroller(T227.table("plan")); if (b) b.scrollTo(0, 0); })()`); return [...out];
}

/* ---------- ways through the screens ---------- */
const shownButton = (p: Page, re: RegExp) => p.locator("button, a, [role=button]").filter({ visible: true, hasText: re }).first();
export async function rowPoint(p: Page, name: string): Promise<{ row: Row; arrow: Arrow | null }> { const g = await look(p, "connections"), i = g?.rows.findIndex(r => r.first?.word?.text === name) ?? -1; if (i < 0) throw new Error((await missing(p, `no row ${name} in a table with the heads Name, Kind, State`))[0]); await js(p, `T227.rowsAt(T227.table("connections"))[${i}].scrollIntoView({ block: "nearest" })`); const h = (await look(p, "connections"))!; return { row: h.rows[i]!, arrow: (await js<(Arrow | null)[]>(p, `T227.arrows("connections")`))[i]! }; }
export async function sendingOnly(p: Page) { await shownButton(p, /^\s*Sending only\s*$/).click(); await p.waitForTimeout(250); }
export async function openStart(p: Page) { await shownButton(p, /^\s*Start\s*$/).click(); await shownButton(p, /^\s*Save cell\s*$/).waitFor({ timeout: 5000 }); await p.waitForTimeout(150); }
/** Red becomes Rose, then Save settings is refused; the longest refusal is written in by hand. */
export async function refusedSettings(p: Page, long: boolean) {
  await p.route(u => /\/connectors$/.test(u.pathname), r => r.request().method() === "PUT" ? r.fulfill({ status: 404, contentType: "text/plain", body: "x".repeat(200) }) : r.fallback());
  await shownButton(p, /^\s*Red\s*$/).click(); await p.locator('input[name="event"]').filter({ visible: true }).first().fill("Rose"); await shownButton(p, /^\s*Save cell\s*$/).click(); await shownButton(p, /^\s*Rose\s*$/).waitFor({ timeout: 5000 });
  await p.getByRole("button", { name: /\bSave settings\b/i }).or(p.locator('[title="Save settings" i]')).filter({ visible: true }).first().click();
  const line = p.getByText(REFUSED, { exact: true }).filter({ visible: true }).first(); await line.waitFor({ timeout: 6000 }); if (long) await line.evaluate((e: any, t) => { e.textContent = t; }, LONGEST); await p.waitForTimeout(150);
}

/* ---------- the faults put in on purpose ---------- */
/** A strip painted over the page where a line runs: its line gone, drawn one higher, or drawn twice. */
export async function plantLine(p: Page, place: Place, how: "gone" | "step" | "double", undo = false): Promise<void> {
  if (undo) { await js(p, `document.querySelectorAll("[data-t227-fault]").forEach(e => e.remove())`); return; }
  const g = (await look(p, place))!, r = g.rows.find(r => r.kind === "name" && r.free && r.top >= g.under - 1)!, y = Math.round(r.bottom), x = Math.max(r.left, g.clip.left) + 60;
  await js(p, `(() => { const add = (y, h, c) => { const e = document.createElement("div"); e.dataset.t227Fault = ""; e.style.cssText = "position:fixed!important;pointer-events:none!important;z-index:2147483647!important;left:${x}px!important;width:90px!important;top:" + y + "px!important;height:" + h + "px!important;background:" + c + "!important"; document.body.append(e); };
    ${how === "double" ? "" : `add(${y - 3}, 5, "#FFFFFF");`} ${how === "gone" ? "" : `add(${y - 3}, 1, "#EEF1F6");`} })()`);
}
/** Puts an important inline style (or words) on what the code finds, and gives back how to take it out. */
export async function plantStyle(p: Page, find: string, name: string, value: string): Promise<() => Promise<unknown>> {
  if (!await js<boolean>(p, `(() => { const L = [].concat(${find}).flatMap(e => e ? [e, ...e.querySelectorAll("*")] : []); L.forEach(e => { e.dataset.t227Old = e.getAttribute("style") || ""; e.style.setProperty("transition", "none", "important"); e.style.setProperty("${name}", "${value}", "important"); }); return L.length > 0; })()`)) throw new Error("nothing to plant a fault on: " + find);
  return () => js(p, `document.querySelectorAll("[data-t227-old]").forEach(e => { e.setAttribute("style", e.dataset.t227Old); delete e.dataset.t227Old; })`);
}
