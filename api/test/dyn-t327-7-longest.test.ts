// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T327-longest: launch-site, launch-status, screens-settings, lead-offer-sends at 390 and 1280. The longest text in every box with every
// option on, all at once, nothing saved: nothing cut, overlapping or alone on its own row. Then once more with ‘Changed in another window…’ standing.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { settle } from "./helpers/dyn-t117-editor";
import { LINE, open as openRow, see, set, startRig, tab } from "./helpers/dyn-t234-rig";
import { PRESS, openWorld, settle as still } from "./helpers/dyn-t253";
import { EDITOR, next, openStage, words as wordsPart } from "./helpers/t39-stage";

const N = JSON.stringify;
const BAR = '[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]';
type Text = "words" | "one word";

/* ---------- inside the page ---------- */
const LIB = String.raw`
const flat = t => (t || "").replace(/\s+/g, " ").trim();
const box = e => e.getBoundingClientRect();
const seen = e => { if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = box(e), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && !/^inset\((50|100)%\)$/.test(s.clipPath) && s.clip !== "rect(0px, 0px, 0px, 0px)"; };
const own = e => flat([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
const TYPED = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=color]):not([type=range]):not([type=date]):not([type=time]):not([type=datetime-local]), textarea";
const CONTROL = "button, input, select, textarea, a[href], [role=button], [role=switch], [role=tab], [role=radio]";
const boxes = () => [...R.querySelectorAll(TYPED)].filter(e => seen(e) && !e.disabled && !e.readOnly);
const nameOf = e => flat(e.getAttribute("aria-label") || (e.labels && e.labels[0] && e.labels[0].innerText) || (e.matches("button, a, [role]") && e.innerText) || own(e) || e.placeholder || e.id || e.tagName.toLowerCase()).slice(0, 45);
const isSearch = e => e.type === "search" || /search|filter|find/i.test((e.placeholder || "") + (e.getAttribute("aria-label") || ""));
const longest = (e, one) => {
  if (e.type === "number") return e.max || "999999999";
  const n = e.maxLength > 0 ? Math.min(e.maxLength, 4000) : 120, unit = one ? "Wonderfulmorning" : "Wonderful morning ";
  let t = unit.repeat(Math.ceil(n / unit.length)).slice(0, n); if (t.endsWith(" ")) t = t.slice(0, -1) + "s"; return t;
};
/** A ⋯ menu holds presses, no option: open, it lies over the page as it should, so it stays closed here. */
const isMenu = d => d.matches(".menu, .builder-pop") || !!d.querySelector("[role=menu]") || !!d.querySelector(".builder-pop") && !d.querySelector(".builder-pop input, .builder-pop select, .builder-pop textarea");
/** Every fold open again: a choice draws its part anew, with its folds closed. */
const folds = () => { let n = 0; for (let i = 0; i < 3; i++) for (const d of R.querySelectorAll("details:not([open])")) if (seen(d) && !isMenu(d)) { d.open = true; n++; } return n; };
/** One round of opening and switching on. Every thing is pressed once at most. Gives the names of what it pressed. */
function round() {
  const did = [], once = (e, how) => { if (e.dataset.longest) return; e.dataset.longest = "1"; did.push(how + " " + nameOf(e)); return true; };
  const skip = e => !!e.closest(BAR) || SKIP.test(flat(e.innerText));
  for (const d of R.querySelectorAll("details:not([open])")) if (seen(d) && !isMenu(d) && once(d, "fold")) d.open = true;
  for (const b of R.querySelectorAll("[aria-expanded=false]:not([aria-haspopup]):not(summary)")) if (seen(b) && !b.disabled && !skip(b) && once(b, "open")) b.click();
  for (const b of R.querySelectorAll("button")) if (seen(b) && !b.disabled && /^(more|show more)\b/i.test(flat(b.innerText)) && !b.hasAttribute("aria-haspopup") && b.getAttribute("aria-expanded") !== "true" && once(b, "more")) b.click();
  for (const c of R.querySelectorAll("input[type=checkbox]")) if (!c.checked && !c.disabled && (seen(c) || (c.closest("label") && seen(c.closest("label")))) && once(c, "on")) c.click();
  for (const c of R.querySelectorAll("[role=switch][aria-checked=false], [role=checkbox][aria-checked=false]")) if (seen(c) && !c.disabled && once(c, "on")) c.click();
  for (const s of R.querySelectorAll("select")) { if (!seen(s) || s.disabled || s.multiple || !once(s, "choice")) continue; const o = [...s.options].filter(x => !x.disabled && !x.hidden).sort((a, b) => flat(b.text).length - flat(a.text).length)[0]; if (o && !o.selected) { s.value = o.value; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); } }
  return did;
}
/** Puts the texts in without telling the page, so that a standing sentence stays. */
function quietly(one, empty) { return boxes().filter(e => !isSearch(e) && !(empty && e.value)).map(e => { const p = e.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, "value").set.call(e, longest(e, one)); return nameOf(e); }); }

function measure() {
  const out = [], add = (rule, what, wanted, saw) => { if (!out.some(f => f.rule === rule && f.what === what && f.saw === saw)) out.push({ rule, what, wanted, saw }); };
  const under = [], px = v => Math.round(v), up = (e, ok) => { for (let p = e; p && p !== document.documentElement; p = p.parentElement) if (ok(p)) return p; return null; };
  const rects = e => { const L = []; for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) { const g = document.createRange(); g.selectNodeContents(n); L.push(...[...g.getClientRects()].filter(r => r.width > 0.5 && r.height > 0.5)); } return L; };
  const scrolls = v => v === "auto" || v === "scroll", hides = v => v === "hidden" || v === "clip";
  const all = [...R.querySelectorAll("*")].filter(e => seen(e) && !e.closest("svg *, option, script, style, iframe"));
  const texts = all.filter(e => own(e) && !e.matches("textarea, select")).map(e => ({ e, L: rects(e) })).filter(t => t.L.length);
  const controls = all.filter(e => e.matches(CONTROL));
  const Rb = box(R), left = Math.max(0, Rb.left), right = Math.min(innerWidth, Rb.right);
  const told = (e, t) => { for (let p = e, i = 0; p && i < 4 && p !== R; p = p.parentElement, i++) if ([p.title, p.getAttribute("aria-label")].some(x => x && flat(x).includes(t))) return true; return false; };
  const sideways = e => up(e.parentElement, p => scrolls(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1 && p !== R && p !== document.body);

  // 1. cut
  for (const { e, L } of texts) {
    const t = own(e), l = Math.min(...L.map(r => r.left)), r = Math.max(...L.map(r => r.right)), a = Math.min(...L.map(r => r.top)), b = Math.max(...L.map(r => r.bottom)), n = '"' + t.slice(0, 45) + '"';
    let clipped = false, x = true, y = true;
    for (let p = e; p && p !== document.body && (x || y); p = p.parentElement) {
      const s = getComputedStyle(p); if (s.display === "inline" || s.display === "contents") continue;
      const q = box(p), over = x && hides(s.overflowX) ? Math.max(r - q.right, q.left - l) : 0, high = y && hides(s.overflowY) ? Math.max(b - q.bottom, q.top - a) - 2 : 0;
      if (over > 1 || high > 1) { clipped = true; const dots = s.textOverflow === "ellipsis" && !/flex|grid/.test(s.display) || Number(s.webkitLineClamp) > 0; // in a flex box the browser draws no '…'
        if (!dots || !told(e, t)) add("cut", n, dots ? "'…' with the whole text in a title or name" : "whole words, or '…' with the whole text in a title or name", "cut by " + px(Math.max(over, high)) + " px" + (dots ? ", '…' without title" : "") + " in a box of " + px(q.width) + "x" + px(q.height)); break; }
      if (scrolls(s.overflowX)) x = false; if (scrolls(s.overflowY)) y = false;
    }
    if (clipped) continue;
    const c = e.closest("button, [role=button], [role=tab], [role=radio], summary, td, th"); 
    if (c && R.contains(c) && getComputedStyle(c).display !== "inline") { const q = box(c), w = Math.max(r - q.right, q.left - l), h = Math.max(b - q.bottom, q.top - a) - 2; if ((w > 1 || h > 1) && !(sideways(e) && !sideways(c))) add("cut", n, "words inside their " + c.tagName.toLowerCase(), "words " + px(w > 1 ? w : h) + " px " + (w > 1 ? "wider" : "higher") + " than a box of " + px(q.width) + "x" + px(q.height)); }
    if ((r > right + 1 || l < left - 1) && !sideways(e)) add("cut", n, "inside the panel and the window", "words end " + px(Math.max(r - right, left - l)) + " px past the edge");
  }
  for (const c of controls) { const q = box(c); if ((q.right > right + 1 || q.left < left - 1) && !sideways(c)) add("cut", c.tagName.toLowerCase() + " " + nameOf(c), "inside the panel and the window", "ends " + px(Math.max(q.right - right, left - q.left)) + " px past the edge"); }
  const pen = document.createElement("canvas").getContext("2d");
  for (const s of controls.filter(e => e.tagName === "SELECT")) { const t = flat(s.selectedOptions[0] && s.selectedOptions[0].text), y = getComputedStyle(s); if (!t) continue; pen.font = y.fontWeight + " " + y.fontSize + " " + y.fontFamily;
    const has = s.clientWidth - parseFloat(y.paddingLeft) - parseFloat(y.paddingRight) - (y.appearance === "none" ? 0 : 16), need = pen.measureText(t).width; if (need > has + 1 && !told(s, t)) add("cut", "list " + nameOf(s) + ': "' + t.slice(0, 45) + '"', "the whole choice, or its text in a title or name", "words " + px(need) + " px, room " + px(has) + " px"); }
  if (document.documentElement.scrollWidth > innerWidth + 1) add("cut", "the page", "no sideways scrolling", document.documentElement.scrollWidth + " px wide in a window of " + innerWidth);
  if (R.scrollWidth > R.clientWidth + 1 && R.clientWidth) { const s = getComputedStyle(R).overflowX; if (s !== "visible") add("cut", "the panel", "no sideways scrolling", R.scrollWidth + " px wide in " + R.clientWidth); }

  // One of the page's own words broken inside, letters under each other. The typed word without a space has to break somewhere.
  for (const { e } of texts) for (const n of e.childNodes) if (n.nodeType === 3) for (const m of n.data.matchAll(/\p{L}{2,}/gu)) {
    if (/wonderful|morning/i.test(m[0])) continue; const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length);
    const rows = new Set([...g.getClientRects()].filter(q => q.width > 0.5).map(q => Math.round(q.top))).size; if (rows > 1) add("cut", 'the word "' + m[0] + '"', "in one piece", "broken over " + rows + " rows in a box of " + px(box(e).width) + "x" + px(box(e).height)); }

  // 2. overlapping. A text box counts with its inside when words lie over it: a unit or ▾ may stand in its own margin.
  const layer = e => up(e, p => /^(fixed|sticky)$/.test(getComputedStyle(p).position)), roll = e => up(e.parentElement, p => scrolls(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1);
  const cutTo = (r, e) => { let q = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (hides(s.overflowX) || hides(s.overflowY)) { const b = box(p); q = { left: Math.max(q.left, b.left), right: Math.min(q.right, b.right), top: Math.max(q.top, b.top), bottom: Math.min(q.bottom, b.bottom) }; } } return q; };
  const inner = e => { const r = box(e), s = getComputedStyle(e), f = k => parseFloat(s[k]) || 0; return { left: r.left + f("paddingLeft"), right: r.right - f("paddingRight"), top: r.top, bottom: r.bottom }; };
  const things = [...controls.map(e => ({ e, words: false, L: [cutTo(box(e), e)] })), ...texts.filter(t => !t.e.matches(CONTROL)).map(t => { const s = getComputedStyle(t.e), clip = hides(s.overflowX) || hides(s.overflowY) ? box(t.e) : null; return { e: t.e, words: true, L: t.L.map(r => cutTo(clip ? { left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right), top: Math.max(r.top, clip.top), bottom: Math.min(r.bottom, clip.bottom) } : r, t.e)).map(r => ({ ...r, top: r.top + 2, bottom: r.bottom - 2 })) }; })].map(t => ({ ...t, layer: layer(t.e), roll: roll(t.e), label: t.e.closest("label") }));
  const view = (t, r) => { if (!t.roll) return r; const b = box(t.roll); return { left: r.left, right: r.right, top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) }; };
  for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) {
    const a = things[i], b = things[j]; if (a.e.contains(b.e) || b.e.contains(a.e) || a.layer !== b.layer) continue;
    if (a.label && a.label === b.label && [a, b].some(t => t.e.matches("input[type=checkbox], input[type=radio]"))) continue;
    const typed = t => t.e.matches("input, select, textarea") && !t.e.matches("[type=checkbox], [type=radio]"), LA = typed(a) && b.words ? [inner(a.e)] : a.L, LB = typed(b) && a.words ? [inner(b.e)] : b.L;
    let worst = null; for (let p of LA) for (let q of LB) { if (a.roll !== b.roll) { p = view(a, p); q = view(b, q); } const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (w > 2 && h > 2 && (!worst || w * h > worst.w * worst.h)) worst = { w, h }; }
    if (worst) add("overlapping", '"' + nameOf(a.e) + '" and "' + nameOf(b.e) + '"', "nothing over another", "they cover each other by " + px(worst.w) + "x" + px(worst.h) + " px");
  }

  // 3. alone on its own row: small, in a row that breaks, below its neighbour, nobody beside it
  const line = e => { const r = box(e); return { top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 }; }, beside = (a, b) => a.mid > b.top && a.mid < b.bottom || b.mid > a.top && b.mid < a.bottom;
  for (const e of all) {
    const P = e.parentElement; if (!P || !R.contains(P)) continue; const r = box(e), t = flat(e.innerText || ""), n = t ? t.split(" ").length : 0; if (e.matches("br, input:not([type=checkbox]):not([type=radio]), select, textarea, td, th, tr, option, img, canvas") || !(t || e.matches("svg, button, [role=button], [role=switch], input")) || r.height > 45 || r.width > 100 || n > 2) continue;
    if (e.matches("button") ? r.width > 100 : n > 1) continue;
    const s = getComputedStyle(P), me = getComputedStyle(e), row = /flex/.test(s.display) ? /^row/.test(s.flexDirection) && s.flexWrap !== "nowrap" : /^(block|inline|inline-block|list-item|table-cell|flow-root)$/.test(s.display) && /^inline/.test(me.display); if (!row || /^(absolute|fixed)$/.test(me.position)) continue;
    const kids = [...P.children].filter(k => k !== e && seen(k) && !/^(absolute|fixed)$/.test(getComputedStyle(k).position) && (/flex/.test(s.display) || /^inline/.test(getComputedStyle(k).display))).map(k => ({ k, l: line(k) })), words = rects(P).map(q => ({ l: { top: q.top, bottom: q.bottom, mid: (q.top + q.bottom) / 2 } })), rest = [...kids, ...words], m = line(e);
    if (!rest.length || rest.some(k => beside(k.l, m)) || !rest.some(k => k.l.mid < m.mid)) continue;
    // A button under the sentence it belongs to, of two rows or more over the whole width: there is no row beside it to fall from. Told, not counted.
    const over = kids.filter(k => k.l.mid < m.mid).sort((a, b) => b.l.bottom - a.l.bottom)[0]; if (e.matches("button") && !words.length && over && !over.k.matches(CONTROL) && !over.k.querySelector(CONTROL) && new Set(over.k.childElementCount ? [] : rects(over.k).map(q => Math.round(q.top))).size > 1 && box(over.k).width > P.clientWidth * 0.8) { under.push(nameOf(e)); continue; }
    add("alone on its own row", (e.matches("button, [role=button]") ? "button " : "") + '"' + (nameOf(e) || e.tagName.toLowerCase()) + '"', "in the row of its label or box", "alone, " + px(r.width) + " px wide, " + px(m.top - Math.max(...rest.filter(k => k.l.mid < m.mid).map(k => k.l.bottom))) + " px under its neighbour");
  }
  for (const { e } of texts.filter(t => t.e.matches("label, legend, summary, button, [role=tab], [role=radio], th, .form-label") && !/wonderful/i.test(own(t.e)))) {
    const W = []; for (const n of e.childNodes) if (n.nodeType === 3) for (const m of n.data.matchAll(/\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const q = g.getBoundingClientRect(); if (q.width) W.push({ t: m[0], y: q.top }); }
    const z = W.at(-1); if (W.length > 1 && z.y > W[0].y + 5 && W.filter(w => Math.abs(w.y - z.y) < 5).length === 1) add("alone on its own row", '"' + own(e).slice(0, 45) + '"', "its words in one row", 'the word "' + z.t + '" alone in a row of its own');
  }

  const S = [...document.querySelectorAll("body *")].filter(e => seen(e) && !e.closest("script, style, option") && own(e) === LINE), rows = S.map(e => new Set(rects(e).map(r => Math.round(r.top / 4))).size);
  return { out, under, texts: texts.length, controls: controls.length, boxes: boxes().map(e => [nameOf(e), e.value.length, e.maxLength]), sentence: S.length, rows };
}`;
const PLANTS: [string, string][] = [
  ["cut", `<div style="width:60px;overflow:hidden;white-space:nowrap;font:12px Inter">planted words much too long</div>`],
  ["cut", `<div style="width:12px;overflow-wrap:anywhere;font:12px Inter">planted</div>`],
  ["cut", `<button type="button" title="planted words much too long" style="display:flex;justify-content:center;width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:12px Inter">planted words much too long</button>`],
  ["overlapping", `<div style="height:24px"><button type="button" style="width:80px;height:24px">Plant A</button><button type="button" style="width:80px;height:24px;margin-left:-50px">Plant B</button></div>`],
  ["alone on its own row", `<div style="display:flex;flex-wrap:wrap;width:200px"><span style="width:190px">Planted label</span><span>px</span></div>`],
  ["alone on its own row", `<div style="display:flex;flex-wrap:wrap;gap:6px;width:200px"><button type="button" style="width:90px">Plant A</button><button type="button" style="width:90px">Plant B</button><button type="button" style="width:60px">Plant C</button></div>`],
];

/* ---------- one screen ---------- */
interface Screen {
  page: Page; root: string; skip?: RegExp; bare?: boolean;
  /** The screen again as a person finds it, nothing typed. */
  again(): Promise<void>;
  /** After everything was opened: the part that must stand open. */
  back?(): Promise<void>;
  /** Another window stored something; one own change; one press on Save: refused. */
  refuse(): Promise<void>;
  writes(): number; close(): Promise<void>;
  /** At rest, where the words of helpers/dyn-t117-editor aren't in the page: its settle would wait its whole 7.5 s each time. */
  rest?(): Promise<void>;
  /** The panel scrolls inside itself: its picture needs a higher window. */
  tall?: boolean;
  /** How many rows the sentence may take, where it isn't 2 at 390 and 1 at 1280. */
  rows?: number;
}
async function longest(screen: string, width: 390 | 1280, start: (width: 390 | 1280) => Promise<Screen>): Promise<void> {
  const name = `T327-longest-${screen}`, wrong: string[] = [];
  const say = (what: string, wanted: string, saw: unknown, ok: boolean) => { const t = `T327 | ${name} | ${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").slice(0, 400)} | `; process.stdout.write(`\n${t}${ok ? "ok" : `WRONG: ${what}`}\n`); if (!ok) wrong.push(`${what}: ${String(typeof saw === "string" ? saw : N(saw)).slice(0, 200)}`); };
  const note = (what: string, x: unknown) => process.stdout.write(`\n[${name} ${width} ${what}] ${(N(x) ?? "").slice(0, 900)}\n`);
  const s = await start(width), { page } = s;
  page.on("dialog", q => { void q.accept().catch(() => {}); });
  const run = (x: string): Promise<any> => page.evaluate(`(() => { const LINE = ${N(LINE)}, BAR = ${N(BAR)}, SKIP = ${s.skip ?? /^$/}, R = ${s.root}; if (!R) throw new Error("the screen's root isn't there: " + ${N(s.root)}); ${LIB}\nreturn (${x}); })()`);
  const rest = async () => { if (s.rest) return s.rest(); await settle(page).catch(() => {}); await page.waitForTimeout(250); };
  const everything = async () => { const did: string[] = []; for (let i = 0; i < 6; i++) { const now = await run("round()"); if (!now.length) break; did.push(...now); await rest(); } await s.back?.(); await run("round()"); await rest(); return did; };
  const type = async (kind: Text) => {
    const one = kind === "one word"; await run("folds()"); const n = Number(await run("boxes().length"));
    for (let i = 0; i < Math.min(n + 10, 60); i++) {
      const t = await run(`(() => { document.querySelectorAll("[data-longest-box]").forEach(e => e.removeAttribute("data-longest-box")); const e = boxes()[${i}]; if (!e) return null; if (isSearch(e)) return { search: nameOf(e) }; e.setAttribute("data-longest-box", ""); return { name: nameOf(e), text: longest(e, ${one}) }; })()`);
      if (!t) break; if (t.search) { note("a search box stays empty, its words would hide the rows", t.search); continue; }
      const at = page.locator("[data-longest-box]"); await at.fill(t.text, { timeout: 4000 }).catch(e => say(`typing into ${t.name}`, "the box takes the longest text", String(e.message).split("\n")[0], false)); await at.blur({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(40);
    }
    await rest(); await run("folds()"); await run(`quietly(${one}, true)`);
  };
  const look = async (state: string) => {
    await page.mouse.move(1, 1); await rest();
    const m = await run("measure()"); note(`${state}: measured`, { texts: m.texts, controls: m.controls, boxes: m.boxes, "buttons under their own sentence, not counted": m.under });
    say(`${state}: there is something to measure`, "words and controls", { texts: m.texts, controls: m.controls, boxes: m.boxes.length }, m.texts > 0 && m.controls > 0 && (!!s.bare || m.boxes.length > 0));
    for (const rule of ["cut", "overlapping", "alone on its own row"]) {
      const L = m.out.filter(f => f.rule === rule); if (!L.length) say(`${state}: ${rule}`, "nothing", "nothing", true);
      for (const f of L.slice(0, 25)) say(`${state}: ${rule}: ${f.what}`, f.wanted, f.saw, false); if (L.length > 25) note(`${state}: ${rule}: more`, L.length - 25);
    }
    // The panel scrolls inside itself: for its picture alone the window is made as high as the panel, after the measuring.
    const dir = process.env.D2_PICS; if (dir) { mkdirSync(dir, { recursive: true }); const size = page.viewportSize()!, high = s.tall ? Math.min(6000, size.height + Number(await run("Math.round(box(R).height > innerHeight ? box(R).height - innerHeight : Math.max(0, ...[...R.querySelectorAll('*')].map(e => e.scrollHeight - e.clientHeight).filter(n => n < 6000)))"))) : 0;
      if (high) { await page.setViewportSize({ width: size.width, height: high }); await page.waitForTimeout(200); }
      await page.screenshot({ path: join(dir, `longest-${screen}-${state.replace(/\W+/g, "-")}-${width}.png`), fullPage: true }).catch(e => note("no picture", String(e.message).slice(0, 200))); if (high) await page.setViewportSize(size); }
    return m;
  };
  try {
    const from = s.writes(), did = await everything(); note("opened, switched on, chosen", did);
    if (s.bare && !Number(await run("boxes().length"))) process.stdout.write(`\nT327 | ${name} | NOT HERE: this screen has no text box ${width}\n`);
    await type("words"); await everything(); await run("folds()"); await run("quietly(false, true)"); await look("words");
    if (Number(await run("boxes().length"))) { await type("one word"); await look("one word"); }
    say("nothing was saved on the way", "0 writes", `${s.writes() - from} writes`, s.writes() === from);
    for (const [i, [rule, html]] of PLANTS.entries()) {
      const before = (await run("measure()")).out.filter(f => f.rule === rule).length; await run(`(R.insertAdjacentHTML("beforeend", ${N(`<div id="longest-plant">${html}</div>`)}), 1)`);
      const after = (await run("measure()")).out.filter(f => f.rule === rule).length; await run(`(document.getElementById("longest-plant").remove(), 1)`); say(`planted against '${rule}' (${i + 1})`, "noticed", after > before ? "noticed" : "not noticed", after > before);
    }
    // Once more with the sentence: first with every option on, and if that Save is stopped before it is sent, with one plain change.
    const stands = async () => { for (let i = 0; i < 25; i++) { if (await run(`[...document.querySelectorAll("body *")].some(e => own(e) === LINE && seen(e))`)) return true; await page.waitForTimeout(150); } return false; };
    let there = false;
    for (const full of [true, false]) {
      await s.again(); if (full) await everything();
      try { await s.refuse(); } catch (e) { note(`the refused Save, options on: ${full}`, String(e.message).slice(0, 400)); }
      there = await stands(); if (there) { note("the sentence came with every option on", full); break; }
    }
    say("the sentence stands after a refused Save", LINE, there ? LINE : "no such sentence", there);
    await run("folds()");
    await run("quietly(false)"); const m = await look("with the sentence");
    if (there) { say("with the sentence: how often", "once", m.sentence, m.sentence === 1); const most = s.rows ?? (width === 390 ? 2 : 1); say("with the sentence: its rows", `at most ${most}`, m.rows, m.rows.every(n => n <= most)); }
  } catch (e) { say("every step could be done", "done", String(e.message ?? e).slice(0, 700), false); } finally { await s.close(); }
  if (wrong.length) throw new Error(`${wrong.length} WRONG // ${wrong.join(" // ").slice(0, 6000)}`);
}

/* ---------- the four screens (openers after 9f0cfaa64, 47743ba6b, af4969475) ---------- */
const YES = /^(Publish anyway|Turn off|Set to Draft|Switch to Draft|Change to Draft|Archive|Continue|Yes.*)$/;
/** Nothing moves and the page's words stand still. */
async function atRest(page: Page): Promise<void> { let was = ""; for (let i = 0; i < 20; i++) { await still(page); const now = String(await page.evaluate("document.body.innerText + document.querySelectorAll('body *').length")); if (now === was) return; was = now; await page.waitForTimeout(150); } }
/** One press, its question answered with yes at most once, until its write is answered. */
async function pressAt(page: Page, css: string, done: () => boolean, rest: (p: Page) => Promise<unknown> = settle) {
  await page.locator(css).first().click({ timeout: 5000 });
  for (let i = 0; i < 40 && !done(); i++) { const yes = page.getByRole("button", { name: YES }).filter({ visible: true }).first(); if (await yes.count()) { await yes.click({ timeout: 3000 }).catch(() => {}); break; } await page.waitForTimeout(100); }
  for (let i = 0; i < 60 && !done(); i++) await page.waitForTimeout(100); await rest(page);
}
const launchRoot = "window.T234 && T234.root()";
async function launchSite(width: 390 | 1280): Promise<Screen> {
  const r = await startRig(width), { page } = r; await openRow(page, "East");
  return { page, root: launchRoot, skip: /^West\b/, writes: () => r.sent.length, close: () => r.close(),
    async again() { await r.reload(); await openRow(page, "East"); }, back: () => openRow(page, "East"),
    async refuse() {
      await r.send("East", { address: "other" }); await set(page, "East", { address: "next" }); const from = r.sent.length;
      if (!await see(page, `T234.mark(T234.button("East", "Save"), "save")`)) throw new Error("no Save in East's row");
      await pressAt(page, "[data-t234-save]", () => r.sent.slice(from).some(x => x.status)); await openRow(page, "East");
    } };
}
async function launchStatus(width: 390 | 1280): Promise<Screen> {
  const r = await startRig(width), { page } = r, go = async (p: Page) => { if (!await tab(p, "Status")) throw new Error("no tab Status"); }; await go(page);
  const press = async (p: Page, state: string, done: () => boolean) => { await p.locator(BAR).locator("button, [role=radio]").filter({ visible: true, hasText: new RegExp(`^\\s*${state}\\s*$`) }).first().evaluate((e: any) => { document.querySelectorAll("[data-longest-state]").forEach(x => x.removeAttribute("data-longest-state")); e.setAttribute("data-longest-state", ""); }, undefined, { timeout: 5000 }); await pressAt(p, "[data-longest-state]", done); };
  return { page, root: launchRoot, bare: true, writes: () => r.sent.length, close: () => r.close(),
    async again() { await r.reload(); await go(page); },
    async refuse() {
      // The server's own 412, given at once as in "launch-status-conflict" of dyn-t327-4: here only the look counts. It stays until the sentence stands (Draft may read and send once more by itself), then everything goes through again.
      const { rule } = r.w.kit, from = r.sent.length;
      rule.refuse = (q: { method: string; path: string }) => q.method !== "GET" && /\/activation\//.test(q.path) ? new Response(JSON.stringify({ ok: false, error: LINE }), { status: 412, headers: { "content-type": "application/json" } }) : null;
      try { await press(page, "Draft", () => r.sent.slice(from).some(x => x.status)); await page.getByText(LINE, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 4000 }).catch(() => {}); } finally { rule.refuse = null; }
    } };
}
const PANEL = "[data-funnel-settings]", SAVE = `${PANEL} [data-funnel-settings-save]`;
async function settings(width: 390 | 1280): Promise<Screen> {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, hasTouch: width === 390, usVisitor: true }), close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const first = await s.section("Details", [wordsPart("Details", 1), next(1)], { activity: "Insurance", vertical: "Home" });
    const q = await s.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", status: "draft", activity: "Insurance", verticals: ["Home"] }), version = q.funnels[0].variants[0].public_id;
    await s.pages(version, [first]); await s.send("PUT", `/variants/${version}`, { lander_headline: "Good morning" });
    for (const auction_name of ["Local", "Wide"]) await s.send("POST", "/auctions", { auction_name, quote_id: q.id, auction_type: "static" });
    const page: Page = await s.open(width, width === 390 ? 844 : 900); let writes = 0, answers = 0, turn = 0;
    const own = (u: string) => /\/api\/admin\/leadgen\/(variants|funnels)\/[^/]+(\/theme)?$/.test(new URL(u).pathname);
    page.on("request", a => { if (a.method() !== "GET" && own(a.url())) writes++; }); page.on("response", a => { if (a.request().method() !== "GET" && own(a.url())) answers++; });
    await page.route(/double-count-check/, a => a.fulfill({ status: 200, contentType: "application/json", body: '{"warnings":[]}' }));
    const show = async () => { await page.locator("[data-insp-tab-btn]").filter({ hasText: /^\s*Settings\s*$/ }).filter({ visible: true }).first().click({ timeout: 10000 }); await page.locator(SAVE).waitFor({ state: "visible", timeout: 8000 }); };
    await page.goto(`${EDITOR}/admin/leadgen/quotes/${q.public_id}/edit`, { timeout: 15000 }); await show();
    return { page, root: `document.querySelector(${N(PANEL)})`, writes: () => writes, close, rest: () => atRest(page), rows: 2, // its panel is 290 px wide at 1280 too
      async again() { await page.reload({ timeout: 15000 }); await show(); },
      async refuse() {
        await s.send("PUT", `/variants/${version}`, { lander_headline: `There ${++turn}` });
        await page.evaluate(`(() => { for (let d = document.getElementById("lg-lander-headline").closest("details"); d; d = d.parentElement.closest("details")) d.open = true; })()`);
        await page.locator("#lg-lander-headline").fill("Here", { timeout: 5000 }); const from = answers; await pressAt(page, SAVE, () => answers > from, atRest);
      } };
  } catch (e) { await close(); throw e; }
}
async function leadSends(width: 390 | 1280): Promise<Screen> {
  const w = await openWorld();
  try {
    const h = await w.here(width);
    return { page: h.p, root: `document.querySelector("[data-builder]")`, writes: () => h.log.filter(e => e.method !== "GET" && !/preview|check|validate/i.test(e.path)).length, close: () => w.close(),
      again: () => h.reload(), back: () => h.zip(),
      rest: () => atRest(h.p), tall: true,
      async refuse() { await h.type("Here"); await w.there(); await h.press(PRESS.b); } };
  } catch (e) { await w.close(); throw e; }
}

const SCREENS = { "launch-site": launchSite, "launch-status": launchStatus, "screens-settings": settings, "lead-offer-sends": leadSends } as const;
for (const width of [390, 1280] as const) describe(`${width}px`, () => { for (const [screen, start] of Object.entries(SCREENS)) it(`T327-longest-${screen} ${width}`, { timeout: 80_000 }, () => longest(screen, width, start)); });
