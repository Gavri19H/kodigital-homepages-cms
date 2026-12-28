// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T338-longest: the opened Style of a part with 'Alignment' in sight (panel-style: Card as on its picture, and Slider) and the same with every fold open (panel-folds: Card),
// at 390 and 1280. The longest text in every box with every option on, all at once, nothing saved: nothing cut, overlapping or alone on its own row.
// The measuring is that of dyn-t327-7-longest. What doesn't touch 'Alignment' is older than this order: printed with OLD, not red.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { openEditor, panel, style, toPanel, world } from "./helpers/dyn-t308-page";
import { settle } from "./helpers/dyn-t247-pieces";
import { ALIGN, findAlign, type Found } from "./helpers/dyn-t338-save";

const N = JSON.stringify;
const LINE = "Not saved. Try again.", BAR = "[data-no-bar]";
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
const isMenu = d => !FOLDS || d.matches(".menu, .builder-pop") || !!d.querySelector("[role=menu]") || !!d.querySelector(".builder-pop") && !d.querySelector(".builder-pop input, .builder-pop select, .builder-pop textarea");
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
  // A bar of choices: the choice that opens a box of its own, and of 'Alignment' the last one.
  for (const b of R.querySelectorAll("button")) if (seen(b) && !b.disabled && /^Custom\b/.test(flat(b.innerText)) && b.getAttribute("aria-pressed") !== "true" && once(b, "bar")) b.click();
  for (const c of R.querySelectorAll(ALIGN)) { const b = [...c.querySelectorAll("button")].filter(b => seen(b) && /^(Right|Stretch|Centre)$/.test(flat(b.innerText))).at(-1); if (b && b.getAttribute("aria-pressed") !== "true" && once(b, "bar")) b.click(); }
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
  // What is only scrolled away is not cut: from the box that scrolls it outwards nothing takes its height (else two things over each other above or below the window count as nothing).
  const cutTo = (r, e) => { let q = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, high = true; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (scrolls(s.overflowY) && p.scrollHeight > p.clientHeight + 1) high = false; if (hides(s.overflowX) || hides(s.overflowY)) { const b = box(p); q = { left: Math.max(q.left, b.left), right: Math.min(q.right, b.right), top: high ? Math.max(q.top, b.top) : q.top, bottom: high ? Math.min(q.bottom, b.bottom) : q.bottom }; } } return q; };
  const inner = e => { const r = box(e), s = getComputedStyle(e), f = k => parseFloat(s[k]) || 0; return { left: r.left + f("paddingLeft"), right: r.right - f("paddingRight"), top: r.top, bottom: r.bottom }; };
  const things = [...controls.map(e => ({ e, words: false, L: [cutTo(box(e), e)] })), ...texts.filter(t => !t.e.matches(CONTROL)).map(t => { const s = getComputedStyle(t.e), clip = hides(s.overflowX) || hides(s.overflowY) ? box(t.e) : null; return { e: t.e, words: true, L: t.L.map(r => cutTo(clip ? { left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right), top: Math.max(r.top, clip.top), bottom: Math.min(r.bottom, clip.bottom) } : r, t.e)).map(r => ({ ...r, top: r.top + 2, bottom: r.bottom - 2 })) }; })].map(t => ({ ...t, layer: layer(t.e), roll: roll(t.e), label: t.e.closest("label") }));
  const view = (t, r) => { if (!t.roll) return r; const b = cutTo(box(t.roll), t.roll); return { left: r.left, right: r.right, top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) }; };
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
async function longest(screen: string, entry: string, folds: boolean, width: 390 | 1280): Promise<void> {
  const name = `T338-longest-${screen}`, wrong: string[] = [];
  const say = (what: string, wanted: string, saw: unknown, ok: boolean, old = false) => { const t = `T338 | ${name} | ${entry} | ${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").slice(0, 400)} | `;
    process.stdout.write(`\n${!ok && old ? "OLD | " : ""}${t}${ok ? "ok" : old ? "OLD: " + what : "WRONG: " + what}\n`); if (!ok && !old) wrong.push(`${what}: ${String(typeof saw === "string" ? saw : N(saw)).slice(0, 200)}`); };
  const note = (what: string, x: unknown) => process.stdout.write(`\n[${name} ${entry} ${width} ${what}] ${(N(x) ?? "").slice(0, 900)}\n`);
  const w = await world([entry], width === 390);
  try {
    const one = w.parts.get(entry)!, page = await openEditor(w.s, one, width);
    page.on("dialog", q => { void q.accept().catch(() => {}); });
    const root = `document.querySelector(${N(panel)})`, control = `[...document.querySelectorAll(${N(ALIGN)})].find(e => e.getBoundingClientRect().height > 1)`;
    const run = (x: string, at = root): Promise<any> => page.evaluate(`(() => { const LINE = ${N(LINE)}, BAR = ${N(BAR)}, ALIGN = ${N(ALIGN)}, FOLDS = ${folds}, SKIP = /^(Reset|Remove|Delete|Save|Cancel)/, R = ${at}; if (!R) throw new Error("not on the screen: " + ${N(at)}); ${LIB}\nreturn (${x}); })()`);
    const rest = async () => { await settle(page).catch(() => {}); await page.waitForTimeout(250); };
    await style(page, one.q, false); await toPanel(page); await rest();
    // Where 'Alignment' itself lies in a fold, that fold is opened by hand, on both screens.
    const found = await page.evaluate(findAlign(panel, true)) as Found, missing = found.row === "missing";
    say("the control 'Alignment'", "on the Style tab", `${found.row}, ${missing ? found.name : found.folds ? "only after a press on " + found.folds : "in sight"}`, !missing);
    const did: string[] = []; for (let i = 0; i < 6; i++) { const now = await run("round()"); if (!now.length) break; did.push(...now); await rest(); }
    note("opened and switched on", did);
    const type = async (kind: Text) => {
      const one = kind === "one word"; await run("folds()"); const n = Number(await run("boxes().length"));
      for (let i = 0; i < Math.min(n + 10, 60); i++) {
        const t = await run(`(() => { document.querySelectorAll("[data-longest-box]").forEach(e => e.removeAttribute("data-longest-box")); const e = boxes()[${i}]; if (!e || isSearch(e)) return e ? { search: true } : null; e.setAttribute("data-longest-box", ""); return { name: nameOf(e), text: longest(e, ${one}) }; })()`);
        if (!t) break; if (t.search) continue;
        const at = page.locator("[data-longest-box]"); await at.fill(t.text, { timeout: 3000 }).catch(e => say(`typing into ${t.name}`, "the box takes the longest text", String(e.message).split("\n")[0], false, true)); await at.blur({ timeout: 1000 }).catch(() => {}); await page.waitForTimeout(40);
      }
      await rest(); await run("folds()"); await run(`quietly(${one}, true)`);
    };
    const RULES = ["cut", "overlapping", "alone on its own row"], ours = (f: any) => /alignment/i.test(f.what);
    const look = async (state: string) => {
      await page.mouse.move(1, 1); await rest();
      const m = await run("measure()"); note(state + ": measured", { texts: m.texts, controls: m.controls, boxes: m.boxes, "buttons under their own sentence, not counted": m.under });
      say(`${state}: there is something to measure`, "words and controls", { texts: m.texts, controls: m.controls, boxes: m.boxes.length }, m.texts > 0 && m.controls > 0);
      // The whole panel; then 'Alignment' alone, where every fault is this order's.
      const own = await run("measure()", control).catch(e => { say(`${state}: 'Alignment' is on the screen`, "in sight", String(e.message).split("\n")[0], false); return { out: [] }; });
      for (const rule of RULES) {
        const L = m.out.filter(f => f.rule === rule); if (!L.length) say(`${state}: ${rule}`, "nothing", "nothing", true);
        for (const f of L.slice(0, 25)) say(`${state}: ${rule}: ${f.what}`, f.wanted, f.saw, false, !ours(f));
        const A = own.out.filter(f => f.rule === rule && f.what !== "the page"); if (!A.length) say(`${state}: Alignment: ${rule}`, "nothing", "nothing", true);
        for (const f of A) say(`${state}: Alignment: ${rule}: ${f.what}`, f.wanted, f.saw, false);
      }
      // The panel scrolls inside itself: for its picture alone the window is made as high as the panel, after the measuring.
      const dir = process.env.D2_PICS; if (dir) { mkdirSync(dir, { recursive: true }); const size = page.viewportSize()!, high = Math.min(6000, size.height + Number(await run("Math.round(Math.max(0, box(R).height - innerHeight, ...[R, ...R.querySelectorAll('*')].map(e => e.scrollHeight - e.clientHeight).filter(n => n < 6000)))")));
        await page.setViewportSize({ width: size.width, height: high }); await page.waitForTimeout(200);
        await page.screenshot({ path: join(dir, `longest-${screen}${state === "words" ? "" : "-one-word"}-${width}.png`), fullPage: true }).catch(e => note("no picture", String(e.message).slice(0, 200))); await page.setViewportSize(size); }
    };
    await type("words"); await look("words");
    await type("one word"); await look("one word");
    // The measuring itself: each planted fault is seen.
    for (const [rule, html] of PLANTS) {
      const seen = await run(`(() => { const d = document.createElement("div"); d.id = "t338-plant"; d.innerHTML = ${N(html)}; R.prepend(d); try { const b = d.getBoundingClientRect(), at = " | the plant " + Math.round(b.width) + "x" + Math.round(b.height) + " at " + Math.round(b.left) + "," + Math.round(b.top) + " in a window of " + innerHeight, L = measure().out.filter(f => f.rule === ${N(rule)} && /plant|px/i.test(f.what)).map(f => f.what + ": " + f.saw + at); return { L, at }; } finally { d.remove(); } })()`);
      say(`planted: ${rule}`, "noticed", seen.L[0] ?? "nothing" + seen.at, seen.L.length > 0);
    }
  } finally { await w.close(); }
  if (wrong.length) throw new Error(wrong.join("\n"));
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  for (const [screen, entry, folds, more] of [["panel-style", "part-card", false, ""], ["panel-style", "part-slider", false, " Slider"], ["panel-folds", "part-card", true, ""]] as const)
    it(`T338-longest-${screen}${more} ${width}`, { timeout: folds ? 200_000 : 110_000 }, () => longest(screen + more.trim().toLowerCase().replace(/^(?=.)/, "-"), entry, folds, width));
});
