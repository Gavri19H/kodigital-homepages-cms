// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T215 DESIGN (builds/DESIGN.md), from the order page alone: the overlay Preview at 390 and 1280 as it opens, with a long name,
// with the scratch card open, with a page that can't be read and after it recovered; the three used screens go to USED.md.
// Beside each check stands its BREAK: the fault is put into the loaded page and the same check must say something new.
import { appendFileSync, mkdirSync } from "node:fs";
import { afterAll, describe, it } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { LINE, closeCard, look, pageIn, pressGift, shot, shown, stage, verdict } from "./helpers/dyn-t215-rig";

const LONG = "W".repeat(60), WORDY = "Here you can read in one long sentence what this bar does and why it is here";
const LETTERS = "Wrong answer of the server ".repeat(8).slice(0, 200);
const PC = "Phone and computer", PREVIEW = ["One place", "Words", "Controls", "Look", "Canvas", "Minimal", PC];

/** Sent over as text: what stands in the overlay, measured against the page's values. `o` = {screen, width, name, line}. */
const LIB = String.raw`
const seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
const plain = t => t.replace(/[^\p{L}\p{N} ]/gu, "").trim();
const called = e => e.getAttribute("aria-label") || (e.getAttribute("aria-labelledby") || "").split(/\s+/).map(i => i && document.getElementById(i)?.textContent).filter(Boolean).join(" ") || e.innerText?.trim() || e.title || "";
const hex = c => { const m = c.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
const groundAt = e => { for (let x = e; x; x = x.parentElement) if (hex(getComputedStyle(x).backgroundColor)) return x; return document.documentElement; };
const ground = e => hex(getComputedStyle(groundAt(e)).backgroundColor) || "#ffffff";
const range = e => { const g = document.createRange(); const t = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()); g.setStart(t[0], 0); g.setEnd(t[t.length - 1], t[t.length - 1].data.length); return g; };
const textBox = e => { const r = range(e).getBoundingClientRect(), b = e.getBoundingClientRect(), cut = getComputedStyle(e).overflowX !== "visible"; return { left: r.left, top: r.top, bottom: r.bottom, right: cut ? Math.min(r.right, b.right) : r.right }; };
const dlg = [...document.querySelectorAll("dialog, [role=dialog]")].filter(seen).find(d => /Preview/.test(called(d).slice(0, 80)) || /Replay/.test(d.innerText));
const all = dlg ? [...dlg.querySelectorAll("*")].filter(e => !e.closest("svg, script, style, option") && seen(e)) : [];
const KIND = "button, select, input, textarea, a[href], [role=button], [role=tab], [role=radio], [role=combobox], [role=switch], label:has(input)";
const ctls = all.filter(e => e.matches(KIND) && !e.parentElement.closest(KIND));
const say = e => { const t = plain(called(e)); return t || (/[×✕✖]/.test(e.textContent) ? "Close" : ""); };
const isList = e => e.matches("select, [role=combobox], [aria-haspopup=listbox]");
const isIt = (n, e) => n === "Theme list" ? isList(e) : !isList(e) && (n === "Close" ? /^Close( preview)?$/ : new RegExp("^" + n + "$")).test(say(e));
const ctl = n => ctls.find(e => isIt(n, e));
const NAMED = ["Theme list", "Both", "Phone", "Desktop", "Replay", "Close"], three = ["Both", "Phone", "Desktop"].map(ctl).filter(Boolean);
const box = () => { const l = NAMED.map(ctl).filter(Boolean); let b = l[0]; while (b && !l.every(x => b !== x && b.contains(x))) b = b.parentElement; return b; };
const words = all.filter(e => own(e) && !e.closest(KIND.replace(", label:has(input)", "")));
const nameAt = o => words.find(e => o.long ? /W{3}/.test(own(e)) : new RegExp("(^|\\W)" + o.name + "(\\W|$)").test(own(e)));
const themeAt = () => words.find(e => plain(own(e)) === "Theme"), titleAt = o => words.find(e => e !== nameAt(o) && plain(own(e)) === "Preview");
const lineAt = o => words.filter(e => own(e) === o.line);
const px = v => Math.round(v * 10) / 10;
function units(o) {
  const u = [], put = (n, r, name) => u.push({ n, name, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  if (titleAt(o)) put("the word Preview", textBox(titleAt(o)), true);
  if (nameAt(o)) put("the section's name", textBox(nameAt(o)), true);
  if (themeAt()) put("the word Theme", textBox(themeAt()));
  if (ctl("Theme list")) put("the Theme list", ctl("Theme list").getBoundingClientRect());
  if (three.length) { const r = three.map(e => e.getBoundingClientRect()); put("Both/Phone/Desktop", { left: Math.min(...r.map(x => x.left)), right: Math.max(...r.map(x => x.right)), top: Math.min(...r.map(x => x.top)), bottom: Math.max(...r.map(x => x.bottom)) }); }
  for (const n of ["Replay", "Close"]) if (ctl(n)) put(n, ctl(n).getBoundingClientRect());
  return u;
}
function rows(u) {
  const out = [];
  for (const x of [...u].sort((a, b) => a.top - b.top)) { const r = out.find(l => l.some(y => Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > Math.min(x.bottom - x.top, y.bottom - y.top) / 2)); r ? r.push(x) : out.push([x]); }
  return out.map(l => l.sort((a, b) => a.left - b.left));
}
function rings(o, f) {
  const texts = words.map(e => [e, textBox(e)]);
  for (const n of NAMED) {
    const e = ctl(n); if (!e) continue;
    const near = [e, e.parentElement, e.querySelector("input")].filter(Boolean), was = near.map(x => getComputedStyle(x).boxShadow), t = near.map(x => x.style.transition);
    near.forEach(x => x.style.transition = "none"); (e.matches("label") ? e.querySelector("input") : e).focus();
    let on = null, out = 0;
    near.forEach((x, i) => { const s = getComputedStyle(x); if (on) return;
      if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) { on = x; out = Math.max(0, parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset)); }
      else if (s.boxShadow !== "none" && s.boxShadow !== was[i]) { on = x; out = /inset/.test(s.boxShadow) ? 0 : Math.max(0, ...s.boxShadow.split(/,(?![^(]*\))/).map(v => { const l = v.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g) || []; return parseFloat(l[3] || 0); })); } });
    if (!on) f(PC, n + " shows no focus ring");
    else {
      const b = on.getBoundingClientRect(), r = { left: b.left - out, right: b.right + out, top: b.top - out, bottom: b.bottom + out };
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5) f(PC, "the focus ring of " + n + " is cut at the window's edge");
      for (let p = on.parentElement; p && p !== dlg.parentElement; p = p.parentElement) { const s = getComputedStyle(p); if (s.overflowX === "visible" && s.overflowY === "visible") continue; const c = p.getBoundingClientRect(); if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5) { f(PC, "the focus ring of " + n + " is cut by the box round it"); break; } }
      for (const [w, q] of texts) if (!on.contains(w) && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 0.5 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 0.5) f(PC, "the focus ring of " + n + " lies over the word " + own(w).slice(0, 20));
    }
    document.activeElement?.blur(); near.forEach((x, i) => x.style.transition = t[i]);
  }
}
function check(o) {
  const out = [], f = (rule, says) => { if (!out.some(x => x.says === says)) out.push({ rule, says }); };
  if (!dlg) return [{ rule: "Canvas", says: "no Preview stands there" }];
  const failed = o.screen === "preview-read", css = e => getComputedStyle(e);
  // Controls and One place: the six named ones, each once, and no other.
  for (const n of NAMED) { const c = ctls.filter(e => isIt(n, e)).length; if (!c) f("Controls", n + " is missing"); if (c > 1) f("One place", n + " stands there " + c + " times"); }
  for (const e of ctls) if (!NAMED.some(n => isIt(n, e))) f("Controls", "a control nobody named: " + (say(e) || e.tagName));
  if (three.length === 3 && !three.every(e => e.parentElement === three[0].parentElement)) f("Controls", "Both, Phone, Desktop are not one bar");
  for (const n of ["Preview", "Theme"]) { const c = words.filter(e => plain(own(e)) === n).length; if (c > 1) f("One place", "the word " + n + " stands there " + c + " times"); }
  // Words.
  const lines = lineAt(o), name = nameAt(o);
  for (const e of words) if (e !== name && !lines.includes(e) && plain(own(e)).split(/\s+/).filter(Boolean).length > 3) f("Words", "more than three words: " + own(e).slice(0, 60));
  if (failed && lines.length !== 1) f("Words", "the line '" + o.line + "' stands there " + lines.length + " times");
  if (!failed && lines.length) f("Words", "the line '" + o.line + "' stands there though every page was read");
  if (/Wrong answer/.test(dlg.innerText)) f("Words", "words of the server are shown");
  if (!themeAt()) f("Words", "the Theme list shows no name");
  // Look.
  const type = (e, n, size, weight) => { const s = css(e); if (Math.abs(parseFloat(s.fontSize) - size) > 0.05 || weight && s.fontWeight !== String(weight)) f("Look", n + " is " + s.fontSize + "/" + s.fontWeight + ", not " + size + "/" + (weight || "any")); if (!/^"?Inter\b/.test(s.fontFamily)) f("Look", n + " is not in Inter"); };
  if (themeAt()) type(themeAt(), "the word Theme", 10.5, 600);
  if (ctl("Theme list")) { type(ctl("Theme list"), "the Theme list", 11.5); if (ground(ctl("Theme list")) !== "#ffffff") f("Look", "the Theme list stands on " + ground(ctl("Theme list"))); }
  for (const e of three) type(e, say(e), 10.5, 600);
  const navy = three.filter(e => ground(e) === "#1b3a5c");
  if (navy.length !== 1) f("Look", navy.length + " of the three choices are navy, not one");
  for (const e of navy) if (hex(css(e).color) !== "#ffffff") f("Look", "the navy choice " + say(e) + " has words in " + hex(css(e).color));
  for (const e of three) if (!navy.includes(e) && ground(e) !== "#ffffff") f("Look", "the choice " + say(e) + " is " + ground(e) + ", not white");
  const re = ctl("Replay");
  if (re) { const s = css(re), p = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat).map(px).join(" "); if (p !== "5 12 5 12") f("Look", "Replay has " + p + " inside, not 5 by 12"); type(re, "Replay", 11.5, 600); if (ground(re) !== "#ffffff") f("Look", "Replay is " + ground(re) + ", not white"); }
  if (failed && lines[0]) { const s = css(lines[0]); type(lines[0], "the red line", 11.5, 600); if (hex(s.color) !== "#c0392b") f("Look", "the red line is " + hex(s.color)); if (ground(lines[0]) !== "#ffffff") f("Look", "the red line stands on " + ground(lines[0]) + ", not on white"); if (!lines[0].closest("[role=alert]")) f("Look", "the red line is no alert"); }
  // Canvas, as far as the overlay itself says it (the pages are read from outside).
  for (const e of words) if (e !== name && /^(Gift|Continue|Next|Help|Button|Group|Text|Row|Stack|Section)$/.test(plain(own(e)))) f("Canvas", "a part's name stands in the overlay: " + own(e));
  // Minimal: every named control stands in the window as it opens.
  for (const n of NAMED) { const e = ctl(n); if (!e) continue; const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) f("Minimal", n + " needs scrolling"); }
  // Phone and computer. The bar's own box has no room round it and is no edge: the edge is the overlay's dark ground, 3 px clear.
  { const d = dlg.getBoundingClientRect(); for (const e of [...ctls, ...words]) { const r = own(e) && !e.matches(KIND) ? textBox(e) : e.getBoundingClientRect(); if (r.left < d.left + 2.9 || r.right > d.right - 2.9) f(PC, (say(e) || own(e)).slice(0, 40) + " stands past the edge or on it: " + px(r.left) + " to " + px(r.right) + ", the overlay " + px(d.left) + " to " + px(d.right)); } }
  if (document.scrollingElement.scrollWidth > innerWidth + 1 || dlg.scrollWidth > dlg.clientWidth + 1) f(PC, "the screen scrolls sideways");
  for (const n of NAMED) { const e = ctl(n); if (!e) continue; const r = e.getBoundingClientRect(); if (r.left < 0 || r.right > innerWidth + 0.5) f(PC, n + " is cut at the window's edge"); if (!isList(e) && e.scrollWidth > e.clientWidth + 1) f(PC, "the words of " + n + " are cut"); }
  if (three.length === 3) { const r = three.map(e => e.getBoundingClientRect()); if (r.some(x => Math.abs(x.top - r[0].top) > 1 || Math.abs(x.height - r[0].height) > 1)) f(PC, "Both, Phone, Desktop have not one row and one height"); }
  const u = units(o), rw = rows(u);
  if (o.width > 900 && rw.length > 1) f(PC, "the bar has " + rw.length + " rows: " + rw.map(l => l.map(x => x.n).join(", ")).join(" / "));
  u.forEach((a, i) => u.slice(i + 1).forEach(b => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) f(PC, a.n + " and " + b.n + " lie over each other"); }));
  for (const l of rw) l.slice(1).forEach((b, i) => { const a = l[i], g = b.left - a.right; if (g < 2.9) f(PC, a.n + " and " + b.n + " stand " + px(g) + " px apart"); if (g > 16.1 && (!a.name && !b.name || a.name && b.name)) f(PC, "a hole of " + px(g) + " px between " + a.n + " and " + b.n); });
  rw.slice(1).forEach((l, i) => { const g = Math.min(...l.map(x => x.top)) - Math.max(...rw[i].map(x => x.bottom)); if (g < 2.9 || g > 16.1) f(PC, "row " + (i + 1) + " and row " + (i + 2) + " of the bar stand " + px(g) + " px apart"); });
  if (!name) f(PC, "the section's name does not stand in the bar");
  else if (!o.long) { if (name.scrollWidth > name.clientWidth + 1 && css(name).display !== "inline" || /…/.test(own(name))) f(PC, "the name " + o.name + " is not whole"); }
  else {
    const dots = /…$/.test(own(name)) || css(name).textOverflow === "ellipsis" && name.scrollWidth > name.clientWidth + 1;
    if (!dots) f(PC, "the long name does not end in …"); if (name.closest("[title]")?.title !== o.name) f(PC, "the title does not hold the whole long name");
    const l = rw.find(x => x.some(y => y.n === "the section's name")), i = l.findIndex(y => y.n === "the section's name"), b = box(), end = l[i + 1] ? l[i + 1].left : Math.min(innerWidth, b.getBoundingClientRect().right) - parseFloat(css(b).paddingRight), free = end - l[i].right;
    if (free > 16.1) f(PC, "behind the long name " + px(free) + " px stay free");
  }
  if (failed && lines[0]) {
    const e = lines[0], n = new Set([...range(e).getClientRects()].map(r => Math.round(r.top))).size, t = range(e).getBoundingClientRect(), g = groundAt(e).getBoundingClientRect();
    if (n > (o.width > 900 ? 1 : 2)) f(PC, "the red line has " + n + " rows");
    for (const [w, v] of [["above", t.top - g.top], ["below", g.bottom - t.bottom]]) if (v < 2.9 || v > 16.1) f(PC, px(v) + " px clear " + w + " the red line, not 3 to 16");
    if (t.left < 0 || t.right > innerWidth || e.scrollWidth > e.clientWidth + 1 && css(e).display !== "inline") f(PC, "the red line is cut");
    if (box() && t.top < box().getBoundingClientRect().bottom - 1 && !box().contains(e)) f(PC, "the red line lies over the bar");
  }
  rings(o, f);
  return out;
}
/** What the two faults about room are measured by, printed before and after they are put in. No rule reads it. */
function room(what, o) {
  const css = e => getComputedStyle(e), n = r => px(r.left) + " to " + px(r.right) + " by " + px(r.top) + " to " + px(r.bottom), tag = e => e.tagName.toLowerCase() + (e.getAttribute("role") ? "[" + e.getAttribute("role") + "]" : "");
  if (what === "edge") { const e = ctl("Close"); if (!e) return "no Close"; const s = css(e); return "Close " + n(e.getBoundingClientRect()) + ", " + s.position + " left " + s.left + " right " + s.right + ", transition " + s.transitionProperty + " " + s.transitionDuration + "; overlay " + n(dlg.getBoundingClientRect()); }
  const e = lineAt(o)[0]; if (!e) return "no line";
  const b = groundAt(e), g = b.getBoundingClientRect(), dark = ground(dlg), s = css(e);
  const near = [...dlg.querySelectorAll("*")].filter(x => seen(x) && !x.contains(b) && !b.contains(x) && (own(x) || hex(css(x).backgroundColor) && hex(css(x).backgroundColor) !== dark)).map(x => x.getBoundingClientRect()), mid = (g.top + g.bottom) / 2;
  const up = near.filter(r => (r.top + r.bottom) / 2 < mid).map(r => g.top - r.bottom), down = near.filter(r => (r.top + r.bottom) / 2 > mid).map(r => r.top - g.bottom);
  return "letters " + n(range(e).getBoundingClientRect()) + "; line " + tag(e) + " " + n(e.getBoundingClientRect()) + " padding " + s.padding + " margin " + s.margin + " own ground " + s.backgroundColor + "; white box " + (b === e ? "the line itself" : tag(b) + " padding " + css(b).padding) + " " + n(g) + "; box to the bar " + (up.length ? px(Math.min(...up)) : "?") + ", box to the pages " + (down.length ? px(Math.min(...down)) : "?");
}
/** The faults that are put in; each leaves its way back in window.__undo. */
function plant(what, o) {
  const css = (e, t) => { if (!e) return false; const was = e.getAttribute("style"); e.style.cssText += ";" + t; window.__undo = () => was === null ? e.removeAttribute("style") : e.setAttribute("style", was); return true; };
  const add = (at, e) => { if (!at) return false; at.after(e); window.__undo = () => e.remove(); return true; };
  const el = (tag, t, c = "") => { const e = document.createElement(tag); e.textContent = t; e.style.cssText = c; return e; };
  const re = ctl("Replay"), ln = lineAt(o)[0];
  // On the property that really places it: a thing with a place of its own hangs on its right, any other is moved from where it stands.
  const toEdge = e => {
    if (!e) return false; const s = getComputedStyle(e), by = Math.ceil(dlg.getBoundingClientRect().right - e.getBoundingClientRect().right);
    return css(e, "transition:none !important;" + (/absolute|fixed/.test(s.position) ? "left:auto !important;right:" + (parseFloat(s.right) - by) + "px !important" : "position:relative !important;right:auto !important;left:" + ((parseFloat(s.left) || 0) + by) + "px !important"));
  };
  // The room is taken from the line and from every box up to the white one it stands on.
  const tight = e => {
    if (!e) return false; const l = [], end = groundAt(e); for (let x = e; x; x = x.parentElement) { l.push([x, x.getAttribute("style")]); if (x === end) break; }
    for (const [x] of l) x.style.cssText += ";transition:none !important;display:block !important;line-height:1 !important;min-height:0 !important;padding:0 !important;margin:0 !important;height:" + (x === e ? "11px" : "auto") + " !important";
    window.__undo = () => { for (const [x, was] of l) if (was === null) x.removeAttribute("style"); else x.setAttribute("style", was); }; return true;
  };
  return ({ twice: () => add(re, re?.cloneNode(true)), wordy: () => add(re, el("span", o.wordy)), extra: () => add(re, el("button", "Reload")), size: () => css(ctl("Phone"), "font-size:14px !important"),
    dark: () => css(ctl("Desktop"), "background:#26304a !important"), inside: () => css(re, "padding:9px 20px !important"), part: () => add(re, el("span", "Gift")), down: () => css(re, "position:relative;top:2000px"),
    over: () => css(re, "position:relative;left:-30px"), edge: () => toEdge(ctl("Close")), hole: () => css(re, "margin-left:60px !important"), ring: () => css(re, "outline:none !important;box-shadow:none !important"),
    nameCut: () => css(nameAt(o), "display:inline-block;width:20px;overflow:hidden"), nameShort: () => css(nameAt(o), "display:inline-block;flex:none;width:40px;overflow:hidden"),
    title: () => { const e = nameAt(o)?.closest("[title]"); if (!e) return false; const t = e.title; e.title = "W"; window.__undo = () => e.title = t; return true; },
    lineOnce: () => add(ln, el("div", o.line)), lineBack: () => add(re, el("div", o.line, "color:#c0392b")), lineBlack: () => css(ln, "color:#1a1f36 !important"), lineGround: () => css(ln, "background:#1a1f36 !important"),
    lineRows: () => css(ln, "display:block;width:70px !important"), lineTight: () => tight(ln) }[what] || (() => false))();
}
`;
const run = (p, call: string, o: object) => p.evaluate(`(() => { const PC = "${PC}"; ${LIB}; const o = ${JSON.stringify(o)}; return ${call}; })()`);

/** The faults of each rule: a name = a fault of the overlay (LIB, plant); one with @ = a fault inside a page. */
const FAULTS: Record<string, [string, string][]> = {
  "One place": [["twice", "Replay a second time"]], Words: [["wordy", "a sentence of 16 words in the bar"]], Controls: [["extra", "a button Reload nobody named"]],
  Look: [["size", "Phone in 14 px"], ["dark", "Desktop dark instead of white"], ["inside", "Replay 9 by 20 inside"]], Canvas: [["part", "a part's name Gift in the bar"]], Minimal: [["down", "Replay 2000 px lower"]],
  [PC]: [["over", "Replay 30 px over its neighbour"], ["hole", "a hole of 60 px before Replay"], ["edge", "Close pushed onto the edge of the overlay"], ["ring", "Replay without a focus ring"]],
};
const MORE: Record<string, [string, string, string][]> = {
  "preview-both": [[PC, "nameCut", "Welcome cut at 20 px"], ["Canvas", "@name", "the name Button written into the page"]],
  "preview-gift": [["Canvas", "@cover", "the cover pushed out of the page"], ["Canvas", "@close", "Close pushed out of the page"]],
  "preview-read": [["Words", "lineOnce", "the red line twice"], ["Look", "lineBlack", "the red line in ink"], ["Look", "lineGround", "the red line on dark"], [PC, "lineRows", "the red line in 70 px"], [PC, "lineTight", "the red line without room round it"]],
  "preview-back": [["Words", "lineBack", "the red line left after recovery"], ["Canvas", "@name", "the name Button written into the page"]],
  "preview-long": [[PC, "nameShort", "the long name in 40 px"], [PC, "title", "a title that says only W"]],
};
/** What may stand in a page, and in the open card. */
const PAGE = /^(Welcome|Continue|Gift)$/, CARD = /^(Scratch to reveal|Your prize|Close|[×✕✖])$/i;
const X = /^(×|✕|Close.*)$/;

function used(line: string) { const dir = process.env.DESIGN_PICS; console.log(`USED ${line}`); if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(`${dir}/USED.md`, line + "\n"); } }

function screens(width: number) {
  let me = null, starting = null; const done: Record<string, Promise<Obj>> = {}, notes: string[] = [];
  const start = () => starting ??= stage(width).then(async m => { me = m; await m.p.addInitScript("globalThis.__name = f => f"); await m.load(); });
  const mark = (root: string, js: string) => me.p.evaluate(`(() => { for (const e of document.querySelectorAll('[data-t215="${root}"]')) e.removeAttribute("data-t215"); const e = (() => { ${js} })(); if (e) e.setAttribute("data-t215", "${root}"); return !!e; })()`);
  const at = (root: string) => `[data-t215="${root}"]`;
  const VIS = `const vis = q => [...document.querySelectorAll(q)].filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 1), round = l => { let b = l[0]; while (b && !l.every(x => b.contains(x))) b = b.parentElement; return b; };`;

  /** The numbers behind the helper's "stands past the edge": the thing's box and the box it leaves. */
  const told = async (root: string, says: string) => { const t = /stands past the edge: (.+)$/.exec(says)?.[1]; return !t ? says : says + await me.p.evaluate(`(() => { const R = document.querySelector(${JSON.stringify(root)}), e = [...R.querySelectorAll("*")].find(x => x.checkVisibility() && x.textContent.trim() === ${JSON.stringify(t)}); if (!e) return ""; const a = e.getBoundingClientRect(), b = R.getBoundingClientRect(), n = v => Math.round(v * 10) / 10; return " (it " + n(a.left) + " to " + n(a.right) + ", its box " + n(b.left) + " to " + n(b.right) + ", window " + innerWidth + ")"; })()`); };

  // ---- the overlay
  const opt = (screen: string) => ({ screen, width, name: screen === "preview-long" ? LONG : "Welcome", long: screen === "preview-long", line: LINE, wordy: WORDY });
  let chosen = 0;
  async function pages(screen: string): Promise<Finding[]> {
    const out: Finding[] = [], frames = shown(me.p.getByRole("dialog", { name: "Preview" }).locator("iframe")), n = await frames.count();
    if (screen === "preview-read") { for (let i = 0; i < n; i++) { const w = (await look(pageIn(me.p, i)).catch(() => ({ words: [] }))).words; if (w.length) out.push({ rule: "Canvas", says: `page ${i + 1} shows ${w.slice(0, 4).join(", ")} though nothing could be read` }); } return out; }
    if (n !== 2) out.push({ rule: "Canvas", says: `${n} pages stand there, not two` });
    for (let i = 0; i < n; i++) {
      const l = await look(pageIn(me.p, i)), open = screen === "preview-gift" && i === chosen, odd = l.words.filter(x => !PAGE.test(x) && !(open && CARD.test(x)));
      for (const w of ["Welcome", "Continue", "Gift"]) if (!open && !l.words.includes(w)) out.push({ rule: "Canvas", says: `page ${i + 1} does not show ${w}` });
      if (odd.length) out.push({ rule: "Canvas", says: `page ${i + 1} shows words a visitor never sees: ${odd.slice(0, 5).join(", ")}` });
      if (!open) { if (l.covers) out.push({ rule: "Canvas", says: `a cover stands in page ${i + 1}, which nobody pressed` }); continue; }
      if (l.covers !== 1) out.push({ rule: "Canvas", says: `the scratch card does not open in Preview: ${l.covers} covers after Gift was pressed` });
      else {
        if (!l.inside) out.push({ rule: "Canvas", says: "the cover does not lie inside the page" });
        const c = await shown(pageIn(me.p, i).getByRole("button", { name: X })).first().evaluate(e => { const r = e.getBoundingClientRect(), v = e.ownerDocument.defaultView; return r.left >= 0 && r.top >= 0 && r.right <= v.innerWidth + 1 && r.bottom <= v.innerHeight + 1; }, null, { timeout: 1500 }).catch(() => null);
        if (c !== true) out.push({ rule: "Canvas", says: c === null ? "the card shows no Close" : "Close of the card does not lie inside the page" });
      }
    }
    return out;
  }
  async function overlayCheck(screen: string): Promise<Finding[]> {
    const p = me.p, out: Finding[] = [...await run(p, "check(o)", opt(screen)), ...await pages(screen)];
    const bar = await run(p, `(() => { for (const e of document.querySelectorAll("[data-t215]")) e.removeAttribute("data-t215"); box()?.setAttribute("data-t215", "bar"); nameAt(o)?.setAttribute("data-t215", "name"); return !!box(); })()`, opt(screen));
    if (bar) for (const f of await judge(p, { root: at("bar"), content: at("name"), ownList: "select" })) if (!out.some(x => x.says === f.says) && !/stands past the edge/.test(f.says)) out.push({ rule: f.rule, says: `[judge] ${await told(at("bar"), f.says)}` });
    return out;
  }
  const push = async l => { if (!await l.count()) return false; await l.evaluate(e => { e.setAttribute("data-t215x", e.getAttribute("style") ?? ""); e.style.cssText += ";translate:900px 0 !important"; }); return true; };
  const pull = () => pageIn(me.p, 0).locator("[data-t215x]").evaluateAll(l => l.forEach(e => { e.setAttribute("style", e.getAttribute("data-t215x")); e.removeAttribute("data-t215x"); }));
  const write = b => { const e = b.ownerDocument.createElement("div"); e.id = "t215x"; e.textContent = "Button"; b.prepend(e); return true; };
  const inPage = {
    "@name": [() => pageIn(me.p, 0).locator("body").evaluate(write), () => pageIn(me.p, 0).locator("#t215x").evaluate(e => e.remove())],
    "@cover": [() => push(shown(pageIn(me.p, 0).getByLabel("Scratch to reveal").or(pageIn(me.p, 0).getByText("Scratch to reveal"))).first()), pull],
    "@close": [() => push(shown(pageIn(me.p, 0).getByRole("button", { name: X })).first()), pull],
  };
  const both = () => me.stands("Welcome").catch(e => notes.push(`pages: ${String(e).slice(0, 160)}`));

  async function openPreview(screen: string) {
    if (screen === "preview-both") {
      await me.p.keyboard.press("Escape").catch(() => {});
      await me.make().catch(e => notes.push(`the scratch card could not be made: ${String(e).slice(0, 200)}`));
      me.keep = me.w.rule; await me.preview(false); return both();
    }
    if (screen === "preview-gift") { await pressGift(me.p, pageIn(me.p, 0)); return; }
    if (screen === "preview-read") await closeCard(me.p, pageIn(me.p, 0)).catch(() => {});
    await me.close().catch(() => me.p.keyboard.press("Escape"));
    if (screen === "preview-read") { me.w.rule = q => q.method === "POST" && /\/preview$/.test(q.only) ? { status: 503, type: "text/plain", body: LETTERS } : me.keep?.(q); await me.preview(false); await me.p.waitForTimeout(3000); if (!me.w.refused.some(x => /preview$/.test(x))) notes.push(`no read of a page was refused; asked: ${me.w.log.slice(0, 8).join(", ")}`); return; }
    me.w.rule = me.keep;
    if (screen === "preview-long") { me.w.rule = null; await me.s.send("PATCH", `/sections/${me.first}`, { section_name: LONG }); await me.load(); }
    await me.preview(false); await both();
  }

  // ---- the three used screens
  const TABS = ["Content", "Style", "Animation", "Show when"], PANEL = "[data-insp-entry=part-button]", ACTION = '[data-insp-control="part-button/action/on-tap"]';
  async function usedCheck(screen: string): Promise<Finding[]> {
    const p = me.p, out: Finding[] = [], roots: [string, Obj][] = [];
    if (screen === "welcome-studio") {
      await mark("list", `${VIS} return round(vis("[data-outline-qid]"))`); await mark("panel", `${VIS} const t = vis("[data-insp-tab-btn]"); return t.length ? round(t).parentElement : null`);
      roots.push(["top bar", { root: "[data-studio-topbar]", content: "#lg-section-name" }], ["Layers", { root: at("list"), content: "[data-outline-row]" }]);
      const l = await p.evaluate(`(() => { ${VIS} const b = q => { const e = vis(q).sort((a, c) => c.getBoundingClientRect().height * c.getBoundingClientRect().width - a.getBoundingClientRect().height * a.getBoundingClientRect().width)[0]; if (!e) return; const a = e.getBoundingClientRect(), r = { left: a.left, right: a.right, top: a.top, bottom: a.bottom };
          for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/hidden|clip|auto|scroll/.test(getComputedStyle(x).overflow)) { const c = x.getBoundingClientRect(); r.left = Math.max(r.left, c.left); r.right = Math.min(r.right, c.right); r.top = Math.max(r.top, c.top); r.bottom = Math.min(r.bottom, c.bottom); } return r; };
        const bar = document.querySelector("[data-studio-topbar]"), names = [...bar.querySelectorAll("button, a, input, [role=button], summary")].filter(e => e.checkVisibility()).flatMap(e => [e.getAttribute("aria-label"), e.textContent, e.title]).map(t => (t || "").trim()).filter(Boolean);
        return { list: b('${at("list")}'), phone: b("iframe"), panel: b('${at("panel")}'), names, name: !!vis("#lg-section-name").length, text: bar.innerText, pressed: vis("[aria-pressed=true], [aria-checked=true], [aria-selected=true]").map(e => e.textContent.trim()) }; })()`);
      const F = (says: string) => out.push({ rule: "Layout", says });
      for (const [a, b] of [["list", "phone"], ["phone", "panel"]]) { if (!l[a] || !l[b]) { F(`${l[a] ? b : a} not found`); continue; } if (width > 900 ? l[a].right > l[b].left + 1 : l[a].bottom > l[b].top + 1) F(`the ${a} does not stand ${width > 900 ? "left of" : "above"} the ${b}: ${JSON.stringify([l[a], l[b]])}`); }
      for (const [n, r] of [["Back", /Back|^‹/], ["Checks", /Check/], ["Preview", /Preview|^▶/], ["Save", /^Save/]] as [string, RegExp][]) if (!l.names.some(x => r.test(x))) F(`${n} does not stand in the top bar`);
      if (!l.name) F("the name does not stand in the top bar"); if (!/Active|Draft|Live|Saved/i.test(l.text)) F("no status in the top bar");
      if (!l.pressed.includes("Phone")) F(`the canvas does not open on Phone (picked: ${l.pressed.join(", ")})`);
      if (l.panel) roots.push(["settings", { root: at("panel"), fits: width > 900, panelSpacing: true }]);
      const c = shown(p.locator("iframe")).first(), w = await c.count() ? (await look(c.contentFrame())).words : [], odd = w.filter(x => !PAGE.test(x) && x !== "Back"); if (w.includes("Back")) out.push({ rule: "Canvas", says: "the canvas of the first screen shows the layout's Back, Preview shows none" }); if (!w.length) out.push({ rule: "Canvas", says: "no page read in the canvas" }); if (odd.length) out.push({ rule: "Canvas", says: `nothing picked, and the canvas shows ${odd.slice(0, 5).join(", ")}` });
    } else if (screen === "gift-content") roots.push(["Content", { root: PANEL, fits: width > 900, panelSpacing: true, tabs: TABS, tabsAt: "[data-insp-tab-btn]" }]);
    else roots.push(me.drawn ? ["menu", { root: at("menu") }] : ["Action", { root: ACTION }]);
    for (const [n, r] of roots) for (const f of await judge(p, r)) out.push({ rule: f.rule, says: `${n}: ${await told(r.root, f.says)}` });
    if (screen === "gift-action" && !me.drawn) { const b = await p.evaluate(`(() => { ${VIS} const R = vis(${JSON.stringify(ACTION)})[0], e = R && [...R.querySelectorAll("select")].find(x => x.checkVisibility()); if (!e) return null; const a = e.getBoundingClientRect(), r = R.getBoundingClientRect(); return [a.left, a.right, r.left, r.right, innerWidth].map(Math.round); })()`);
      if (!b || b[0] < b[2] - 1 || b[1] > b[3] + 1 || b[1] > b[4]) out.push({ rule: PC, says: `the list Action leaves its box (left, right, box, window): ${b}` }); }
    // At 390 the panel stands below the canvas: the limit is its height (844), not the window's end.
    const tall = width > 900 || screen === "gift-action" ? 0 : await p.evaluate(`document.querySelector(${JSON.stringify(screen === "gift-content" ? PANEL : at("panel"))})?.scrollHeight ?? 0`); if (tall > 844) out.push({ rule: "Minimal", says: `the settings are ${tall} px high, more than 844` });
    if (screen === "gift-content") out.push(...twice(await labels(p, PANEL)));
    return out;
  }
  const USED_FAULT: Record<string, [string, string]> = {
    Layout: ["Save taken out of the top bar", `css(vis("[data-studio-topbar] button").find(x => /^Save/.test((x.getAttribute("aria-label") || x.textContent).trim())), "display:none !important")`],
    Canvas: ["the name Button written into the canvas", ""], "Side panel": ["the tab Style taken out", `css(vis("[data-insp-tab-btn]").find(x => /Style/.test(x.textContent)), "display:none !important")`],
    "One place": ["a setting's name twice", `const e = vis(ROOT + " :is(label, legend, summary, .form-label)").find(x => [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim())), c = e.cloneNode(true); e.after(c); window.__undo = () => c.remove()`],
    Words: ["two sentences of 16 words", `const c = document.createElement("p"); c.textContent = ${JSON.stringify(WORDY + ". " + WORDY + ".")}; vis(ROOT)[0].append(c); window.__undo = () => c.remove()`],
    Controls: ["the browser's own slider", `const c = document.createElement("input"); c.type = "range"; vis(ROOT)[0].append(c); window.__undo = () => c.remove()`],
    Look: ["words in pink on yellow, 17 px", `css([...vis(ROOT + " button"), ...vis(ROOT + " :is(label, [role=option], select, span)")].find(x => x.textContent.trim().length > 3), "color:#ff00aa !important;font-size:17px !important;background:#ffee00 !important")`],
    Minimal: ["3000 px more in it", `const c = document.createElement("div"); c.style.cssText = "height:3000px;width:10px;background:#fff"; vis(ROOT)[0].append(c); window.__undo = () => c.remove()`],
    [PC]: ["words cut at 14 px", `css(vis(ROOT + " :is(button, label, [role=option])").find(x => x.textContent.trim().length > 3), "display:block !important;width:14px !important;min-width:0 !important;max-width:14px !important;overflow:hidden !important;white-space:nowrap !important")`],
  };
  const PAST: [string, string] = ["the list pushed 400 px to the right", `css(vis(ROOT + " :is(select, button, [role=combobox], [role=option])")[0], "position:relative !important;left:400px !important")`], faultOf = (screen: string, rule: string) => screen === "gift-action" && rule === PC ? PAST : USED_FAULT[rule];
  const canvas = () => shown(me.p.locator("iframe")).first();
  async function plantUsed(screen: string, rule: string): Promise<boolean> {
    if (rule === "Canvas") return await canvas().count() ? canvas().contentFrame().locator("body").evaluate(write) : false;
    const root = screen === "welcome-studio" ? rule === "Minimal" ? at("panel") : "[data-studio-topbar]" : screen === "gift-content" ? PANEL : me.drawn ? at("menu") : ACTION;
    return me.p.evaluate(`(() => { ${VIS} const ROOT = ${JSON.stringify(root)}, css = (e, t) => { const was = e.getAttribute("style"); e.style.cssText += ";" + t; window.__undo = () => was === null ? e.removeAttribute("style") : e.setAttribute("style", was); }; try { ${faultOf(screen, rule)[1]}; return true; } catch { return false; } })()`);
  }
  async function openUsed(screen: string) {
    if (screen === "gift-content") await me.pick();
    if (screen === "gift-action") {
      me.drawn = await me.menu();
      if (me.drawn) await mark("menu", `${VIS} let b = vis("*").filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === "Open scratch card")).pop(); while (b && b.innerText.trim().split("\\n").length < 3) b = b.parentElement; return b`);
      else used(`Controls | gift-action | ${width} | the list Action is drawn by the browser itself, no picture shows it open`);
    }
  }

  // ---- one opening per screen: findings of every rule, then every fault put in and taken out again
  const RULES: Record<string, string[]> = { "welcome-studio": ["Layout", "Canvas", "Words", "Controls", "Look", "Minimal", PC], "gift-content": ["Side panel", "One place", "Words", "Controls", "Look", "Minimal", PC], "gift-action": ["Words", "Controls", "Look", PC] };
  for (const s of Object.keys(MORE)) RULES[s] = PREVIEW;
  async function measure(screen: string): Promise<Obj> {
    const old = screen in MORE, res: Obj = { all: [], bad: {}, breaks: 0 }, check = () => old ? overlayCheck(screen) : usedCheck(screen), from = notes.length;
    const undo = () => me.p.evaluate("(() => { const u = window.__undo; window.__undo = null; if (u) u(); })()");
    try {
      await start(); await (old ? openPreview(screen) : openUsed(screen));
      await picture(me.p, screen).catch(async e => { res.all.push({ rule: "Look", says: `picture: ${String(e.message ?? e).slice(0, 200)}` }); await shot(me.p, `${screen}-${width}`).catch(() => {}); });
      if (old) await me.p.keyboard.press("Tab"); // the browser shows a focus ring only to who uses the keyboard
      res.all.push(...await check());
      if (screen === "preview-gift" && (await look(pageIn(me.p, 0))).covers) { // the same in the Desktop page, then the Phone again
        await closeCard(me.p, pageIn(me.p, 0)); chosen = 1; await pressGift(me.p, pageIn(me.p, 1));
        res.all.push(...(await pages(screen)).map(f => ({ rule: f.rule, says: `Gift pressed in Desktop: ${f.says}` }))); await shot(me.p, `preview-gift-desktop-${width}`);
        await closeCard(me.p, pageIn(me.p, 1)); chosen = 0; await pressGift(me.p, pageIn(me.p, 0));
      }
    } catch (e) { res.fail = `${screen} did not open: ${String(e.message ?? e).slice(0, 300)}`; if (me) await shot(me.p, `${screen}-${width}`).catch(() => {}); return res; }
    finally { res.notes = notes.slice(from); }
    const list: [string, string, string][] = old ? [...PREVIEW.flatMap(r => FAULTS[r].map(([k, t]) => [r, k, t] as [string, string, string])), ...MORE[screen]] : RULES[screen].map(r => [r, r, faultOf(screen, r)[0]]);
    for (const [rule, key, what] of list) {
      const bad = res.bad[rule] ??= [];
      try {
        const before = (await check()).map(f => f.says), sizes = old && /^(edge|lineTight)$/.test(key) ? () => run(me.p, `room(${JSON.stringify(key)}, o)`, opt(screen)) : null, was = await sizes?.();
        const put = !old ? await plantUsed(screen, key) : key[0] === "@" ? await inPage[key][0]() : await run(me.p, `plant(${JSON.stringify(key)}, o)`, opt(screen));
        if (!put) { bad.push(`fault not put in: ${what}`); continue; }
        if (sizes) { await me.p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))"); used(`${screen} ${width}: ${what} | before: ${was} | after: ${await sizes()}`); }
        const red = (await check()).find(f => f.rule === rule && !before.includes(f.says));
        if (old && key[0] === "@") await inPage[key][1](); else if (!old && key === "Canvas") await canvas().contentFrame().locator("#t215x").evaluate(e => e.remove()); else await undo();
        if (red) { res.breaks++; noteBreak(rule, `${screen} ${width}: ${what}`, red.says); } else bad.push(`UNNOTICED fault: ${what}`);
      } catch (e) { bad.push(`fault ${what}: ${String(e.message ?? e).slice(0, 160)}`); await undo().catch(() => {}); }
    }
    return res;
  }
  for (const [screen, rules] of Object.entries(RULES)) for (const rule of rules) it(`Design ${rule} ${screen} ${width}`, async () => {
    const r = await (done[screen] ??= measure(screen)), bad = r.bad[rule] ?? [];
    // A finding of a rule without a case of its own on this screen stands in the last case.
    const mine = r.all.filter(f => f.rule === rule || rule === rules[rules.length - 1] && !rules.includes(f.rule)).map(f => `${rule === f.rule ? "" : f.rule + ": "}${f.says}`);
    if (r.fail) return verdict([r.fail, ...r.notes]);
    if (screen in MORE) return verdict([...mine, ...bad]);
    for (const m of mine) used(`${rule} | ${screen} | ${width} | ${m}`);
    verdict(bad);
  }, 170_000);
  afterAll(() => { if (notes.length) console.log(`NOTES ${width}: ${notes.join(" // ")}`); });
}
describe("390px", () => screens(390));
describe("1280px", () => screens(1280));
