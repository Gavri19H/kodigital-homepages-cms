// @ts-nocheck -- browser measurements from T215 design and long.
import { shown, LINE } from "./dyn-t215-rig";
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
const body = (at) => at.locator("body");
const inside = (at) => body(at).evaluate(b => {
  const d = b.ownerDocument, win = d.defaultView, root = d.scrollingElement, box = e => { const r = e.getBoundingClientRect(); return { left: +r.left.toFixed(1), top: +r.top.toFixed(1), width: +r.width.toFixed(1), height: +r.height.toFixed(1) }; };
  const seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim(), all = [...b.querySelectorAll("*")].filter(e => !e.matches("script, style, template") && seen(e));
  const host = all.find(e => /lg-dyn-popup--/.test(String(e.className))) ?? all.find(e => e.matches("dialog, [role=dialog], [aria-modal=true]"));
  const cover = all.find(e => /^Scratch to reveal$/i.test(e.getAttribute("aria-label") ?? "") || /^Scratch to reveal$/i.test(own(e)));
  const shut = host && all.find(e => (host.contains(e) || e.closest("[aria-modal=true]")) && e.matches("button, [role=button]") && /^(×|✕|Close.*)$/.test(e.getAttribute("aria-label") ?? e.textContent.trim()));
  let panel = cover && shut ? cover : null; while (panel && !panel.contains(shut)) panel = panel.parentElement;
  while (panel && panel !== host && panel.parentElement && panel.parentElement !== b) { const r = panel.parentElement.getBoundingClientRect(); if (r.width * r.height > .97 * win.innerWidth * win.innerHeight) break; panel = panel.parentElement; }
  b.querySelectorAll("[data-t215-panel]").forEach(e => e.removeAttribute("data-t215-panel")); panel?.setAttribute("data-t215-panel", "");
  const second = [d.documentElement, b, ...b.querySelectorAll("*")].filter(e => e !== root && (e !== b || win.getComputedStyle(d.documentElement).overflowY !== "visible") && /auto|scroll/.test(win.getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && seen(e)).map(e => `${e.tagName}.${e.className}`.slice(0, 80));
  return { size: [win.innerWidth, win.innerHeight], content: root.scrollHeight, y: Math.round(win.scrollY), x: Math.round(win.scrollX), wide: root.scrollWidth, room: root.clientWidth, second,
    shape: host ? /lg-dyn-popup--([\w-]+)/.exec(String(host.className))?.[1] ?? "?" : "", panel: panel ? box(panel) : null, cover: cover ? box(cover) : null, close: shut ? box(shut) : null };
});
async function still(p, at) { let was = "", now = await inside(at); for (let i = 0; i < 24 && JSON.stringify(now) !== was; i++) { was = JSON.stringify(now); await p.waitForTimeout(250); now = await inside(at); } return now; }
export { still };
export async function checkBar(p, width) {
  const o = { width, screen: "preview", name: "Welcome", wordy: WORDY, line: LINE };
  await p.keyboard.press("Tab");
  const issues = await run(p, "check(o)", o);
  for (const [i, fault] of ["twice","wordy","extra","size","part","down","over"].entries()) {
    try {
      if (!await run(p, 'plant("' + fault + '",o)', o) ||
          !(await run(p, "check(o)", o)).some(x => x.rule === PREVIEW[i]))
        issues.push({rule:PREVIEW[i],says:"missed " + fault});
    } finally {
      await p.evaluate(() => { window.__undo?.(); window.__undo = null; });
    }
  }
  return issues.map(x => x.rule + " " + x.says);
}
