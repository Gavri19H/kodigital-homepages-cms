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
  /** The first drawn words in there: where they stand and how they look. */
  const word = e => { const walk = document.createTreeWalker(e, 4); for (let n; (n = walk.nextNode());) { if (!n.data.trim() || !seen(n.parentElement)) continue; const g = document.createRange(); g.selectNodeContents(n); const r = [...g.getClientRects()].filter(r => r.width > 0); if (!r.length) continue;
      const s = css(n.parentElement), p = n.parentElement; return { text: flat(n.data), left: Math.min(...r.map(r => r.left)), right: Math.max(...r.map(r => r.right)), top: r[0].top, bottom: r[r.length - 1].bottom, lines: new Set(r.map(r => Math.round(r.top))).size, size: s.fontSize, weight: s.fontWeight, ink: hex(s.color), caps: s.textTransform, gap: parseFloat(s.letterSpacing) || 0, high: parseFloat(s.lineHeight) || r[0].height, dots: s.textOverflow, cut: p.scrollWidth > p.clientWidth + 1, title: (p.closest("[title]") || {}).title || "" }; } return null; };
  const cells = r => [...r.children].filter(e => e.matches("td, th, [role=cell], [role=rowheader], [role=gridcell]") && seen(e));
  const rowsAt = t => q("tr, [role=row]", t).filter(r => r.closest(T) === t && !heads(t).some(h => r.contains(h)));
  const kind = r => q(BOX, r).length || q("button", r).some(b => /^(cancel|save cell)$/i.test(flat(b.innerText))) ? "open" : cells(r).length < 2 && cells(r).some(c => (c.colSpan || 1) > 1 || c.hasAttribute("aria-colspan")) ? "group" : "name";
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
  const outline = (e, deep) => !e || deep < 0 ? "" : [...(e ? [e] : [])].map(x => "<" + x.tagName.toLowerCase() + [...x.attributes].filter(a => /^(class|role|data-|aria-|title)/.test(a.name)).map(a => " " + a.name + "=" + a.value.slice(0, 40)).join("") + ">" + (x.children.length ? [...x.children].slice(0, 5).map(c => outline(c, deep - 1)).join("") : flat(x.textContent).slice(0, 30))).join("\n");
  const reads = () => flat(document.body.innerText).slice(0, 900);
  return { seen, q, flat, heads, table, plus, card, scroller, word, cells, rowsAt, kind, cardOf, look, outline, reads, rect, css, hex };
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
export function edgeFaults(img: Img, what: string, bottom: number, from: number, to: number, colours = THIN): string[] {
  const y0 = Math.round(bottom) - 3, band = [0, 1, 2, 3, 4], runs: { at: string; a: number; b: number }[] = [];
  for (let x = Math.ceil(from) + 1; x < Math.floor(to) - 1; x++) { const at = band.filter(i => near(img.at(x, y0 + i), colours)).join(); const last = runs.at(-1); if (last?.at === at) last.b = x; else runs.push({ at, a: x, b: x }); }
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
  if (g.under <= g.clip.bottom) out.push(...edgeFaults(img, "under the heads", g.under, from, to, UNDER_HEADS));
  g.rows.forEach((r, i) => { const whole = r.top >= g.under - 1.5 || r.kind === "open" && r.bottom > g.under + 8;
    if (!whole || r.bottom > g.clip.bottom + .6 || r.bottom < g.clip.top || !r.free) return;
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
      if (o.plan) { const buy = [{ name: "transaction_id", source: { const: "Order1" } }]; a.plan = [{ moment: "quote_started", cells: [cell("start", "Pine", "Start", [{ name: "Colour", source: { const: "Gold" } }], { op: "event" })] }, { moment: "purchase", cells: [cell("red", "Adler", "Red", buy), cell("blue", "Adler", "Blue", buy)] }]; }
      else if (!have.includes("Oak")) a.plan = [];
    });
    if (width === 390) { const c = await w.page.context().newCDPSession(w.page); await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); }
    await w.page.addInitScript(EYES); w.gets = [];
    w.page.on("request", r => { if (r.method() === "GET" && /\/api\/admin\//.test(r.url())) w.gets.push(new URL(r.url()).pathname); });
    if (o.keysRefused) await w.page.route(u => /vault|\/keys?\b/.test(u.pathname), r => r.request().method() === "GET" ? r.fulfill({ status: 503, contentType: "application/json", body: "{}" }) : r.fallback());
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
