// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T234 DESIGN (builds/DESIGN.md), from the order page alone: Launch, Activation at 390 and 1280.
// launch-sites (two closed rows, the strip of three tabs; at 390 also with a long name) and launch-site (a row open, empty, typed,
// refused, not confirmed, saved): each state opened by itself, judged and pictured once. launch-review and launch-status: a picture,
// and the three tabs stand there. Beside the checks stand their BREAKS: the fault goes into the loaded page, the same check must
// say something new under the same rule. Not here: Layout, Side panel, Canvas. "Clear" is a person's judgement.
import { describe, it } from "vitest";
import { judge, labels, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { LINE, UNSURE, open, photo, save, set, startRig, tab, until, words, type Rig } from "./helpers/dyn-t234-rig";

const LONG = "Thecontentandcareer", WIDE = "W".repeat(60), PC = "Phone and computer", FE = "Funnel editor", ONE = "One place";
const WORDY = "Here you can read in one long sentence what this row does and why it stands here at all";

/** Sent over as text; T234 is the rig's own library in the page. */
const LIB = String.raw`
const T = window.T234, SITES = ["East", "West"], TABS = ["Sites", "Live funnel", "Status"], FIVE = ["Screens", "Look", "Logic", "Data", "Launch"];
const { seen, own, box } = T, root = T.root(), css = (e, k) => getComputedStyle(e)[k], at = e => e.getBoundingClientRect(), px = v => Math.round(v * 10) / 10;
const hex = c => { const m = c.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
const flat = e => (e.innerText || "").replace(/\s+/g, " ").trim(), called = e => (e.getAttribute("aria-label") || flat(e) || e.title || "").trim();
const PRESS = "button, a, [role=tab], [role=button], [role=radio]";
const group = (names, need, out) => { // the smallest box that holds at least "need" of these tabs, and what stands in it
  const L = [...document.querySelectorAll(PRESS)].filter(e => seen(e) && names.includes(flat(e)) && !(out && root.contains(e)));
  for (const first of L) for (let p = first.parentElement; p && p !== document.body; p = p.parentElement) {
    if (new Set(L.filter(e => p.contains(e)).map(flat)).size < need) continue;
    const roles = [...p.querySelectorAll("[role=tab]")].filter(seen), all = roles.length ? roles : [...p.querySelectorAll(PRESS)].filter(seen);
    if (all.length <= names.length + 2) return { box: p, tabs: all }; break; }
  return null; };
const strip = () => group(TABS, 2), five = () => group(FIVE, 4, true);
const topButton = re => [...document.querySelectorAll("button, a, [role=button]")].filter(e => seen(e) && !root.contains(e) && re.test(called(e)))[0];
// A site's own box: the highest one that doesn't hold the other site's name.
const unit = site => { const h = T.head(site); if (!h) return null; const o = SITES.filter(s => s !== site).map(T.head).filter(Boolean); let u = h; while (u.parentElement && u.parentElement !== root && root.contains(u.parentElement) && !o.some(x => u.parentElement.contains(x))) u = u.parentElement; return u; };
const inRow = (site, re) => [...root.querySelectorAll("*")].filter(e => seen(e) && !e.closest("svg, script, style, option") && re.test(own(e)) && T.inside(e, site));
const stateOf = u => [...u.querySelectorAll("*")].filter(e => seen(e) && /^(On|Off)$/.test(own(e)))[0];
const textBox = e => { const g = document.createRange(), t = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()); if (!t.length) return at(e); g.setStart(t[0], 0); g.setEnd(t[t.length - 1], t[t.length - 1].data.length); return g.getBoundingClientRect(); };
const linesOf = e => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.top / 4))).size; };
const arrow = u => { // the sign at the end of a row: a letter, a drawn one, or one painted by the style
  const w = document.createTreeWalker(u, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const i = n.data.search(/[▸▾▶►▼]/); if (i < 0 || !seen(n.parentElement)) continue; const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + 1); return { sign: n.data[i], e: n.parentElement, r: g.getBoundingClientRect() }; }
  for (const e of [u, ...u.querySelectorAll("*")]) for (const p of ["::after", "::before"]) { const c = getComputedStyle(e, p).content, m = c && c.match(/[▸▾▶►▼]/); if (m && e.checkVisibility()) { const r = at(e); return { sign: m[0], e, painted: true, r: { left: r.right - 12, right: r.right - parseFloat(css(e, "paddingRight")), top: r.top, bottom: r.bottom } }; } }
  const s = [...u.querySelectorAll("svg")].filter(seen).pop(); return s ? { sign: "drawn", e: s, r: at(s) } : null; };
const refusal = (site, text) => [...document.querySelectorAll("body *")].filter(e => seen(e) && own(e) === text);
const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
const sameLine = (a, b) => Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) <= 8;
// REPAIR 1: letters by their own rectangles, what a box around them cuts away, what lies over them.
const texts = e => { const L = [], w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (n.data.trim() && n.parentElement.checkVisibility()) L.push(n); return L; };
const rects = e => texts(e).flatMap(n => { const g = document.createRange(), i = n.data.search(/\S/); g.setStart(n, i); g.setEnd(n, n.data.trimEnd().length); return [...g.getClientRects()].filter(r => r.width > 0.5); });
const middle = e => { const R = rects(e); return R.length ? (Math.min(...R.map(r => r.top)) + Math.max(...R.map(r => r.bottom))) / 2 : NaN; };
const upTo = (e, end) => { const L = []; for (let p = e; p; p = p.parentElement) { L.push(p); if (p === end) break; } return L; };
const clips = (p, k) => css(p, "display") !== "inline" && css(p, "overflow" + k) !== "visible";
const drawn = e => { const b = textBox(e), r = { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; for (const p of upTo(e, root)) if (clips(p, "X")) { r.left = Math.max(r.left, at(p).left); r.right = Math.min(r.right, at(p).right); } return r; };
const lost = (r, e) => { // "" when all of r is drawn and nothing painted lies over it
  if (r.left < -0.5 || r.right > innerWidth + 0.5) return "past the window (" + px(r.left) + " to " + px(r.right) + " of " + innerWidth + ")";
  for (const p of upTo(e)) { if (p === document.body || p === document.documentElement) break; const q = at(p);
    if (clips(p, "X") && (r.left < q.left - 1 || r.right > q.right + 1) || clips(p, "Y") && /hidden|clip/.test(css(p, "overflowY")) && (r.top < q.top - 2 || r.bottom > q.bottom + 2)) return "cut by a box at " + [q.left, q.top, q.right, q.bottom].map(px).join(","); }
  for (const x of [r.left + 2, (r.left + r.right) / 2, r.right - 2]) { const o = document.elementFromPoint(x, (r.top + r.bottom) / 2); if (o && !o.contains(e) && !e.contains(o) && (own(o) || hex(css(o, "backgroundColor")) || o.matches("input, select, textarea, img, svg"))) return "covered by " + o.tagName.toLowerCase() + " " + (own(o) || called(o)).slice(0, 30); }
  return ""; };
const cutter = (h, u) => upTo(h, u).find(p => clips(p, "X") && p.scrollWidth > p.clientWidth + 1);
// T291: Off is what the row's head says. An Off site has ‘Address when On’ over its address as plain words, an On one ‘Visitors open’ over a link.
const headOff = site => { const h = T.head(site); if (!h) return false; const b = textBox(h), m = b.top + b.height / 2; return [...root.querySelectorAll("*")].some(e => seen(e) && own(e) === "Off" && !e.closest("svg, option") && Math.abs(textBox(e).top + textBox(e).height / 2 - m) < 10); };
const plainAddress = site => { const l = inRow(site, /^Address when On/)[0]; if (!l) return null; const b = textBox(l); return inRow(site, /^https:\/\/[a-z]+\.example\/lg/).filter(e => !e.closest("a, [role=link], button, [tabindex]") && at(e).bottom > b.top - 6 && at(e).top < b.bottom + 30)[0] || null; };
const visitors = site => { const l = inRow(site, /^Visitors open/)[0]; if (!l) return null; const b = textBox(l); return [...root.querySelectorAll("a, [role=link], button")].filter(e => seen(e) && T.inside(e, site) && /[/.]/.test(flat(e)) && at(e).bottom > b.top - 6 && at(e).top < b.bottom + 30)[0] || null; };
const settings = site => [...root.querySelectorAll("a, [role=link], button")].filter(e => seen(e) && T.inside(e, site) && /^Open site settings/.test(flat(e)))[0] || null;
const toggleBox = site => { const e = T.toggle(site); return e && (seen(e) ? e : e.closest("label")); };

/** The marks for the shared judge, put on anew each time: the page draws its rows anew. */
function marks(o) {
  for (const k of ["root", "strip", "own"]) document.querySelectorAll("[data-t234d-" + k + "]").forEach(e => e.removeAttribute("data-t234d-" + k));
  root.setAttribute("data-t234d-root", ""); const s = strip(); if (s) s.box.setAttribute("data-t234d-strip", "");
  for (const x of SITES) T.head(x)?.setAttribute("data-t234d-own", ""); for (const x of SITES) plainAddress(x)?.setAttribute("data-t234d-own", ""); // as the link's words
  // Words and colours of the site itself: its name, and the spot in its brand colour.
  for (const e of root.querySelectorAll("*")) if (/^(east|west)\.example$/.test(own(e)) || hex(css(e, "backgroundColor")) === "#1ba8c8") e.setAttribute("data-t234d-own", "");
  return { outside: !!s && !root.contains(s.box), body: root === document.body };
}
function calm() {
  document.activeElement?.blur?.(); for (const a of document.getAnimations()) try { a.finish(); } catch {}
  for (let p = root; p; p = p.parentElement) p.scrollTop = 0; for (const e of root.querySelectorAll("*")) if (e.scrollTop) e.scrollTop = 0; window.scrollTo(0, 0);
  return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
}

/** o = { width, strip, closed, open: site, four, hints, line, saved } */
function check(o) {
  const out = [], f = (rule, says) => { if (!out.some(x => x.says === says)) out.push({ rule, says }); };
  if (o.tabs || o.strip) { const s = strip(), n = s ? s.tabs.map(flat) : []; if (n.join() !== TABS.join()) f("Funnel editor", "under Activation stand the tabs " + (n.join(", ") || "none") + " instead of " + TABS.join(", ")); }
  if (o.strip) {
    const s = strip(), t = s ? s.tabs.map(e => [flat(e), at(e), e]) : [];
    if (t.length && Math.max(...t.map(x => x[1].top)) - Math.min(...t.map(x => x[1].top)) > 1) f("Phone and computer", "the three tabs in more than one row, tops at " + t.map(x => x[0] + " " + px(x[1].top)).join(", "));
    if (t.length && Math.max(...t.map(x => x[1].height)) - Math.min(...t.map(x => x[1].height)) > 1) f("Phone and computer", "the three tabs with several heights: " + t.map(x => x[0] + " " + px(x[1].height)).join(", "));
    for (const [n, r, e] of t) { const b = box(e);
      if (r.left < -0.5 || r.right > innerWidth + 0.5) f("Phone and computer", "the tab " + n + " is cut off at the window's edge: " + px(r.left) + " to " + px(r.right) + " of " + innerWidth);
      if (b.left < r.left - 1 || b.right > r.right + 1 || linesOf(e) > 1) f("Phone and computer", "the words of the tab " + n + " don't fit into it: words " + px(b.width) + ", tab " + px(r.width) + ", lines " + linesOf(e));
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { if (css(p, "overflowX") === "visible") continue; const c = at(p); if (r.right > c.right + 1 || r.left < c.left - 1) f("Phone and computer", "the tab " + n + " is cut off by the box around it"); } }
    const v = five(), names = v ? v.tabs.map(flat) : []; if (names.join() !== FIVE.join()) f("Funnel editor", "the funnel's tabs are " + (names.join(", ") || "not found") + " instead of " + FIVE.join(", "));
    for (const [n, re] of [["Back", /^Back\b/], ["Preview", /^Preview\b/], ["Publish", /^Publish\b/], ["Save", /^Save\b/]]) if (!topButton(re)) f("Funnel editor", n + " isn't there above the funnel's tabs");
  }
  if (o.closed) {
    const ends = [], U = SITES.map(unit);
    SITES.forEach((site, i) => { const u = U[i], h = T.head(site), n = o.long && i === 0 ? o.long : site; if (!u) return f("Minimal", "no row " + n);
      const twin = [...root.querySelectorAll("*")].filter(e => seen(e) && own(e) === n && !e.closest("option")).length; if (twin > 1) f("One place", n + " stands there " + twin + " times");
      const r = at(u); if (r.height < 31.5 || r.height > 33.5) f("Look", n + "'s row is " + px(r.height) + " px high instead of 32");
      if (css(h, "fontWeight") !== "600") f("Look", "the name " + n + " at " + css(h, "fontWeight") + " instead of 600");
      const s = stateOf(u), want = i ? ["Off", "#8a93a3"] : ["On", "#1f8a5b"]; if (!s || own(s) !== want[0]) f("Look", n + "'s row says " + (s ? own(s) : "neither On nor Off") + " instead of " + want[0]); else if (hex(css(s, "color")) !== want[1]) f("Look", own(s) + " in " + hex(css(s, "color")) + " instead of " + want[1]);
      const edge = [u, ...u.querySelectorAll("*")].filter(e => e.checkVisibility() && Math.abs(at(e).bottom - r.bottom) <= 1.5 && at(e).width > r.width * 0.9 && parseFloat(css(e, "borderBottomWidth")) > 0).map(e => hex(css(e, "borderBottomColor")));
      const next = u.nextElementSibling; if (next && Math.abs(at(next).top - r.bottom) <= 1.5 && parseFloat(css(next, "borderTopWidth")) > 0) edge.push(hex(css(next, "borderTopColor")));
      if (!edge.includes("#eef1f6")) f("Look", "under " + n + "'s row " + (edge.length ? "a line in " + edge.join(", ") : "no line") + " instead of #eef1f6");
      const a = arrow(u); if (!a) f("Look", "no ▸ in " + n + "'s row"); else { ends.push(a.r.right);
        if (a.sign !== "▸" && a.sign !== "drawn") f("Look", a.sign + " in " + n + "'s closed row instead of ▸");
        if (r.right - a.r.right > 14 || a.r.right > r.right + 1) f("Look", "▸ of " + n + " ends " + px(r.right - a.r.right) + " px before the right edge of its row"); }
      const b = drawn(h), parts = [s && ["the word " + own(s), textBox(s)], a && !a.painted && ["the ▸", a.r]].filter(Boolean); for (const [w, q] of parts) if (over(b, q) && h !== a?.e) f("Phone and computer", w + " lies over the name " + n);
      if (h.scrollWidth > h.clientWidth + 1 && h.clientWidth && (css(h, "textOverflow") !== "ellipsis" || ![h, h.parentElement, u].some(e => (e.title || "").includes(n)))) f("Phone and computer", "the name " + n + " is cut without … or without its title");
      if (r.right > innerWidth + 0.5) f("Phone and computer", n + "'s row goes past the window: " + px(r.right) + " of " + innerWidth); });
    if (ends.length === 2 && Math.abs(ends[0] - ends[1]) > 1) f("Look", "the two ▸ don't stand under each other: right ends at " + ends.map(px).join(" and "));
    if (U[0] && U[1] && Math.abs(at(U[1]).top - at(U[0]).bottom) > 1.5) f("Look", "between the rows stand " + px(at(U[1]).top - at(U[0]).bottom) + " px");
    const s = strip(), from = s ? at(s.box).bottom - 1 : -1e9;
    for (const e of root.querySelectorAll("*")) { if (!seen(e) || e.closest("svg, script, style, option") || U.some(u => u && (u.contains(e) || e.contains(u))) || s && (s.box.contains(e) || e.contains(s.box)) || at(e).top < from) continue;
      const painted = at(e).height > 4 && (["Top", "Left", "Bottom"].some(k => parseFloat(css(e, "border" + k + "Width")) > 0 && hex(css(e, "border" + k + "Color"))) || css(e, "boxShadow") !== "none");
      if (own(e) || painted || e.matches("input, select, textarea, button")) f("Minimal", "besides the two rows there stands " + (own(e) ? '"' + own(e).slice(0, 50) + '"' : "an empty box") + " at " + px(at(e).top)); }
  }
  if (o.open) {
    const site = o.open, n = o.long || site, h = T.head(site), S = T.button(site, "Save"), D = T.button(site, "Deactivate"), off = (o.off || []).includes(site); // off: surely stored Off
    const where = headOff(site) ? "Address when On" : "Visitors open", other = headOff(site) ? "Visitors open" : "Address when On", first = re => inRow(site, re)[0], L = [["the switch", toggleBox(site)], ["Address", T.field(site, "Address")], ["Analytics ID", T.field(site, "Analytics ID")], [where, first(new RegExp("^" + where))],
      ...(o.four ? [["Site name", first(/^Site name/)], ["Icon", first(/^Icon/)], ["Brand colour", first(/^Brand colour/)], ["Logo", first(/^Logo/)]] : []), ["Save", S], ...(off ? [] : [["Deactivate", D]])];
    if (off && D) f("Minimal", "Deactivate stands in " + n + "'s open row, and the site is Off");
    for (const [w, e] of L) if (!e) f("Minimal", w + " is missing in " + n + "'s open row");
    const there = L.filter(x => x[1]).map(([w, e]) => [w, at(e)]);
    for (let i = 1; i < there.length; i++) { const [a, p] = there[i - 1], [b, q] = there[i]; if (!(sameLine(p, q) ? q.left > p.left : q.top > p.top)) f("Look", b + " stands before " + a + " (tops " + px(q.top) + " and " + px(p.top) + ")"); }
    for (const w of ["Address", "Analytics ID", "Visitors open", "Address when On", "Site name", "Icon", "Brand colour", "Logo", "Save", "Deactivate"]) { const c = inRow(site, new RegExp("^" + w + ":?$")).length; if (c > 1) f("One place", w + " stands there " + c + " times"); }
    if (S && D) { const a = at(S), b = at(D); if (!sameLine(a, b)) f("Phone and computer", "Save and Deactivate not in one row: tops " + px(a.top) + " and " + px(b.top)); else if (b.left - a.right < 3 || b.left - a.right > 16) f("Look", "between Save and Deactivate stand " + px(b.left - a.right) + " px instead of 3 to 16"); }
    if (h && h.clientWidth && h.scrollWidth > h.clientWidth + 1) f("Phone and computer", "the name " + n + " is cut in its open row");
    for (const [w, r] of there) if (r.right > innerWidth + 0.5 || r.left < -0.5) f("Phone and computer", w + " goes past the window: " + px(r.left) + " to " + px(r.right) + " of " + innerWidth);
    if (o.hints) for (const [w, hint] of [["Address", "Empty = /lg"], ["Analytics ID", "Empty = none"]]) { const e = T.field(site, w); if (e && (e.value || e.placeholder !== hint)) f("Words", "the empty box " + w + ' shows "' + (e.value || e.placeholder) + '" instead of "' + hint + '"'); }
    if (o.line) {
      const all = refusal(site, o.line), e = all.find(x => T.inside(x, site));
      if (all.length > 1) f("One place", '"' + o.line + '" stands there ' + all.length + " times");
      if (!e) f("Phone and computer", '"' + o.line + '" ' + (all.length ? "stands outside " + n + "'s row" : "isn't there"));
      else if (S && D) { const r = textBox(e), a = at(S), b = at(D), k = linesOf(e), seenAt = " (line " + px(r.left) + "," + px(r.top) + " to " + px(r.right) + "," + px(r.bottom) + "; Save " + px(a.left) + "," + px(a.top) + " to " + px(a.right) + "," + px(a.bottom) + ")";
        const beside = sameLine(r, a) && !over(r, a) && !over(r, b), under = r.top >= Math.max(a.bottom, b.bottom) - 1;
        if (o.width > 900 ? !beside : !(under || o.either && beside)) f("Phone and computer", "the refusal doesn't stand " + (o.width > 900 ? "beside" : "under") + " the buttons" + seenAt);
        if (k > (o.width > 900 ? 1 : 2)) f("Phone and computer", "the refusal takes " + k + " lines");
        if (r.right > innerWidth + 0.5 || r.left < -0.5) f("Phone and computer", "the refusal goes past the window" + seenAt);
        if (hex(css(e, "color")) !== "#c0392b" || Math.abs(parseFloat(css(e, "fontSize")) - 11.5) > 0.5 || css(e, "fontWeight") !== "600") f("Look", "the refusal in " + hex(css(e, "color")) + " " + css(e, "fontSize") + "/" + css(e, "fontWeight") + " instead of #c0392b 11.5px/600"); }
    }
    // R7: both links in the link blue. West (off, no address) is judged on the links it draws.
    if (first(new RegExp("^" + other))) f("Words", other + " stands in " + n + "'s open row, and the site is " + (headOff(site) ? "Off" : "On"));
    if (headOff(site) && !plainAddress(site)) f("Look", "the address isn't there as plain words under Address when On in " + n + "'s open row");
    for (const [w, e] of [...(headOff(site) ? [] : [["the link of Visitors open", visitors(site)]]), ["Open site settings", settings(site)]]) {
      if (!e) { if (site === "East") f("Look", w + " isn't there as a link in " + n + "'s open row"); continue; }
      for (const t of texts(e)) { const p = t.parentElement, c = hex(css(p, "color")), g = css(p, "fontWeight"); if (c !== "#2a5d93" || g !== "600") f("Look", w + ' ("' + t.data.trim().slice(0, 30) + '") in ' + c + "/" + g + " instead of #2a5d93/600"); } }
    // R8: at 1280 the red words and the words of the buttons have one middle line.
    if (o.line && o.width > 900 && S && D) { const e = refusal(site, o.line).find(x => T.inside(x, site)); if (e) for (const [w, q] of [["Save", S], ["Deactivate", D]]) { const d = middle(e) - middle(q); if (!(Math.abs(d) <= 1)) f("Look", 'the letters of "' + o.line.slice(0, 18) + '…" have their middle ' + px(d) + " px below those of " + w + " (" + px(middle(e)) + " and " + px(middle(q)) + ")"); } }
    if (o.saved) { const all = T.says(/^Saved\.?$/), e = all.find(x => h && sameLine(textBox(x), box(h)));
      if (all.length > 1) f("One place", "Saved stands there " + all.length + " times");
      if (!e) f("Phone and computer", all.length ? "Saved at " + px(at(all[0]).top) + ", " + n + "'s head line at " + px(box(h).top) : "no Saved to be seen");
      else if (over(textBox(e), textBox(h))) f("Phone and computer", "Saved lies over the name " + n); }
  }
  if (o.wide) { // R9: a name longer than its row
    const h = T.head("East"), u = h && unit("East"), P = "Phone and computer", N = "the name of 60 W";
    if (!u) f(P, N + " isn't there");
    else if (o.closed) {
      const c = cutter(h, u), s = stateOf(u), a = arrow(u);
      if (linesOf(h) > 1) f(P, N + " takes " + linesOf(h) + " lines in its closed row");
      if (c ? css(c, "textOverflow") !== "ellipsis" || /flex|grid/.test(css(c, "display")) : rects(h).some(r => lost(r, h))) f(P, N + " is cut in its closed row without …");
      if (!upTo(h, u).some(e => (e.title || "").includes(o.long))) f(P, N + " has no title with the whole name in its closed row");
      for (const [w, e, r] of [["the word On", s, s && textBox(s)], ["the ▸", a?.e, a?.r]]) { const why = e ? lost(r, e) : "not there"; if (why) f(P, w + " isn't in sight beside " + N + ": " + why); }
    } else {
      const R = rects(h), c = cutter(h, u); if (c) f(P, N + " is cut in its open row: " + c.scrollWidth + " px of letters in " + c.clientWidth);
      const tall = upTo(h, u).find(p => css(p, "display") !== "inline" && /hidden|clip/.test(css(p, "overflowY")) && p.scrollHeight > p.clientHeight + 2); if (tall) f(P, N + " is cut below in its open row: " + tall.scrollHeight + " px in " + tall.clientHeight);
      R.forEach((r, i) => { const why = lost(r, h); if (why) f(P, "line " + (i + 1) + " of " + N + ": " + why); });
      for (const e of u.querySelectorAll("*")) { if (!seen(e) || e.contains(h) || h.contains(e) || e.closest("option")) continue; const ctl = e.matches("input, select, textarea, button, svg, [role=switch]"); if ((ctl || own(e)) && R.some(r => over(r, ctl ? at(e) : textBox(e)))) f(P, (called(e) || e.tagName.toLowerCase()).slice(0, 40) + " lies over " + N); }
    }
  }
  return out;
}

// ---- the faults: inline, important, without transition; undo() takes the last one out
const UNDO = window.__t234dUndo ??= [];
const put = (e, o) => { if (!e) throw new Error("nothing there to break"); const was = e.getAttribute("style"); e.style.setProperty("transition", "none", "important"); for (const [k, v] of Object.entries(o)) e.style.setProperty(k, v, "important"); UNDO.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was)); };
const add = (e, to = root) => { to.append(e); UNDO.push(() => e.remove()); };
const make = (tag, style, text) => { const e = document.createElement(tag); e.style.cssText = style || ""; if (text) e.textContent = text; return e; };
const twin = e => { if (!e) throw new Error("nothing there to double"); const c = e.cloneNode(true); e.after(c); UNDO.push(() => c.remove()); };
const by = (e, x, y) => put(e, { position: "relative", left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
const paint = (e, o) => { if (!e) throw new Error("nothing there to break"); for (const x of [e, ...e.querySelectorAll("*")]) put(x, o); };
const untitle = u => { for (const e of [u, ...u.querySelectorAll("[title]")]) { const t = e.getAttribute("title"); if (t !== null) { e.removeAttribute("title"); UNDO.push(() => e.setAttribute("title", t)); } } };
const label = (site, w) => inRow(site, new RegExp("^" + w))[0];
function undo() { while (UNDO.length) UNDO.pop()(); return true; }
`;

type Break = [rule: string, what: string, put: string, only?: number];
const EVERYWHERE: Break[] = [
  ["Words", "a sentence of 18 words", `add(make("p", "font:400 11.5px Inter;color:#1a1f36", ${JSON.stringify(WORDY)}))`],
  ["Controls", "the browser's own slider", `(() => { const e = make("input"); e.type = "range"; add(e); })()`],
  ["Minimal", "3000 px more under it", `add(make("div", "height:3000px;width:20px;background:#fff;border:1px solid #e4e8ef"))`],
];
const CLOSED: Break[] = [
  [FE, "the tab Live funnel taken out", `put(strip().tabs[1], { display: "none" })`],
  [FE, "the tab Logic taken out", `put(five().tabs[2], { display: "none" })`],
  [FE, "Preview taken out of the top bar", `(() => { let e; while ((e = topButton(/^Preview\\b/))) put(e, { display: "none" }); })()`],
  [ONE, "East's row a second time", `(() => { const c = unit("East").cloneNode(true); unit("West").after(c); UNDO.push(() => c.remove()); })()`],
  ...EVERYWHERE,
  ["Look", "the name East at 400", `put(T.head("East"), { "font-weight": "400" })`],
  ["Look", "the word On in pink", `put(stateOf(unit("East")), { color: "#ff00aa" })`],
  ["Look", "the word Off in ink", `put(stateOf(unit("West")), { color: "#1a1f36" })`],
  ["Look", "East's row 44 px high", `put(unit("East"), { height: "44px", "min-height": "44px", "box-sizing": "border-box" })`],
  ["Look", "the lines under the rows in red", `for (const e of [...SITES.map(unit), ...root.querySelectorAll("*")]) put(e, { "border-color": "#ff0000" })`],
  ["Look", "the ▸ of East 80 px to the left", `by(arrow(unit("East")).e, -80, 0)`],
  ["Minimal", "an empty card under the rows", `(() => { const c = make("div", "height:40px;border:1px solid #e1e6ee;border-radius:9px;background:#fff"); const l = unit("West"); (l.parentElement === root ? l : l.parentElement).after(c); UNDO.push(() => c.remove()); })()`],
  [PC, "the tab Live funnel 14 px wide", `put(strip().tabs[1], { width: "14px", "min-width": "0", "max-width": "14px", flex: "0 0 14px", overflow: "hidden", "white-space": "nowrap", padding: "0" })`],
  [PC, "the tab Status in a second row", `by(strip().tabs[2], 0, 30)`],
  [PC, "East's row wider than the window", `put(unit("East"), { width: innerWidth + 60 + "px", "min-width": innerWidth + 60 + "px", "max-width": "none" })`],
  [PC, "the tab Status past the window", `by(strip().tabs[2], innerWidth, 0)`],
];
const OPEN: Break[] = [
  [ONE, "the name Address twice", `twin(label("East", "Address"))`],
  ...EVERYWHERE,
  ["Look", "Save in pink, 17 px", `put(T.button("East", "Save"), { color: "#ff00aa", "font-size": "17px" })`],
  ["Look", "Save above everything in the row", `by(T.button("East", "Save"), 0, T.box(T.head("East")).top - at(T.button("East", "Save")).top)`],
  ["Look", "Deactivate touches Save", `by(T.button("East", "Deactivate"), at(T.button("East", "Save")).right - at(T.button("East", "Deactivate")).left, 0)`],
  ["Minimal", "the line Logo taken out", `put(label("East", "Logo"), { display: "none" })`],
  [PC, "Save 14 px wide", `put(T.button("East", "Save"), { width: "14px", "min-width": "0", "max-width": "14px", overflow: "hidden", "white-space": "nowrap", padding: "0" })`],
  [PC, "Save past the window", `by(T.button("East", "Save"), innerWidth, 0)`],
  [PC, "Deactivate in a second row", `by(T.button("East", "Deactivate"), 0, 40)`],
  ["Look", "the link of Visitors open in navy", `paint(visitors("East"), { color: "#1b3a5c" })`],
  ["Look", "Open site settings in navy", `paint(settings("East"), { color: "#1b3a5c" })`],
];
const LOWER: Break = ["Look", "the red words 3 px lower", `by(refusal("East", o.line)[0], 0, 3)`, 1280];
const WIDE_CLOSED: Break[] = [
  [PC, "the long name cut without its title", `untitle(unit("East"))`],
  [PC, "the long name cut without …", `put(cutter(T.head("East"), unit("East")), { "text-overflow": "clip" })`],
  [PC, "the word On pushed out of sight", `by(stateOf(unit("East")), 3000, 0)`],
];
const WIDE_OPEN: Break[] = [
  [PC, "the long name in one line, cut, without title", `(() => { put(T.head("East"), { display: "block", "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis", "max-width": "200px" }); untitle(unit("East")); })()`],
  [PC, "the box Address over the long name", `(() => { const e = T.field("East", "Address"), a = at(T.head("East")), b = at(e); by(e, a.left - b.left, a.top - b.top); })()`],
];
const REFUSED: Break[] = [
  [ONE, "the refusal twice", `twin(refusal("East", o.line)[0])`],
  ["Look", "the refusal in blue at 400", `put(refusal("East", o.line)[0], { color: "#2a5d93", "font-weight": "400" })`],
  [PC, "the refusal in another place", `by(refusal("East", o.line)[0], 0, o.width > 900 ? 40 : -70)`],
  [PC, "the refusal 60 px wide", `put(refusal("East", o.line)[0], { display: "block", width: "60px", "max-width": "60px", flex: "0 0 60px", "white-space": "normal" })`],
  LOWER,
];
const SAVED: Break[] = [
  ["Look", "Saved in pink", `put(T.says(/^Saved\\.?$/)[0], { color: "#ff00aa" })`],
  [PC, "Saved 60 px lower", `by(T.says(/^Saved\\.?$/)[0], 0, 60)`],
];
const HINTS: Break[] = [["Minimal", "Deactivate beside Save of a site that is Off", `add(make("button", "", "Deactivate"), T.button("West", "Save").parentElement)`],
  ["Words", "Address without its hint", `(() => { const e = T.field("West", "Address"), was = e.placeholder; e.placeholder = "Path"; UNDO.push(() => { e.placeholder = was; }); })()`],
  ["Look", "the hint words in the browser's own grey", `(() => { const s = make("style", "", ':root:root:root [data-t234d-hint][data-t234d-hint]::placeholder { color: #757575 !important; -webkit-text-fill-color: #757575 !important; }'); document.head.append(s); UNDO.push(() => s.remove()); })()`]];

type State = { rules: string[]; o: Record<string, unknown>; go(r: Rig): Promise<unknown>; breaks: Break[]; fits?: boolean; only?: number; bare?: boolean };
const SIX = [ONE, "Words", "Controls", "Look", "Minimal", PC];
const saysLine = (t: string) => `T234.says(/^${t.replace(/[.,]/g, "\\$&")}$/).length`;
async function longName(r: Rig, name = LONG, address = "walk-challenge") {
  const n = r.w.kit.database.prepare("UPDATE sites SET name = ? WHERE name = 'East'").run(name).changes; if (Number(n) !== 1) throw new Error(`set-up: ${n} sites are named East in the store`);
  if (address) await r.send("East", { address }); await r.page.addInitScript({ content: `window.T234names = { East: ${JSON.stringify(name)} };` }); await r.reload();
}
/** startRig ends with East's row open (it read it); a fresh load shows the rows as they come. */
const STATES: Record<string, State> = {
  "launch-sites": { rules: [FE, ...SIX], o: { strip: true, closed: true }, go: r => r.reload(), breaks: CLOSED, fits: true },
  "launch-sites-long": { rules: SIX, o: { closed: true, long: LONG }, go: longName, breaks: [], fits: true, only: 390 },
  "launch-sites-wide": { rules: SIX, o: { closed: true, long: WIDE, wide: true }, go: r => longName(r, WIDE, ""), breaks: WIDE_CLOSED, fits: true },
  "launch-site": { rules: SIX, o: { open: "East", four: true }, async go(r) { await r.reload(); await open(r.page, "East"); }, breaks: OPEN, fits: true },
  "launch-site-long": { rules: SIX, o: { open: "East", four: true, long: LONG }, async go(r) { await longName(r); await open(r.page, "East"); }, breaks: [], only: 390 },
  "launch-site-wide": { rules: SIX, o: { open: "East", four: true, long: WIDE, wide: true }, async go(r) { await longName(r, WIDE, ""); await open(r.page, "East"); }, breaks: WIDE_OPEN, fits: true },
  "launch-site-empty": { rules: SIX, o: { open: "West", hints: true }, async go(r) { await r.reload(); await open(r.page, "West"); }, breaks: HINTS },
  "launch-site-typed": { rules: SIX, o: { open: "East", four: true }, go: r => set(r.page, "East", { address: "next", id: "G-NEW" }), breaks: [] },
  "launch-site-refused": { rules: SIX, o: { open: "East", four: true, line: LINE }, breaks: REFUSED,
    async go(r) { await set(r.page, "East", { address: "next" }); await r.send("East", { on: false }); await save(r, "East"); await until(r.page, saysLine(LINE), "LINE after the refused Save"); } },
  "launch-site-unsure": { rules: SIX, o: { open: "East", four: true, line: UNSURE, either: true }, breaks: [LOWER],
    async go(r) { await set(r.page, "East", { address: "next" }); await r.cutNext(); await save(r, "East", { cut: true }); await until(r.page, saysLine(UNSURE), "Save not confirmed after the cut answer"); } },
  "launch-site-saved": { rules: SIX, o: { open: "East", four: true, saved: true }, breaks: SAVED,
    async go(r) { await set(r.page, "East", { address: "next" }); await save(r, "East"); await until(r.page, "T234.says(/^Saved\\.?$/).length", "Saved after the Save"); } },
  "launch-review": { rules: [FE], o: { tabs: true }, bare: true, breaks: [],
    async go(r) { await set(r.page, "East", { address: "next" }); if (!await r.page.evaluate(`T234.mark(T234.button("East", "Save"), "save")`)) throw new Error("no Save in East's row; " + await words(r.page));
      await r.page.locator("[data-t234-save]").click(); await until(r.page, `[...document.querySelectorAll("button")].some(e => T234.seen(e) && e.innerText.trim() === "Publish anyway")`, "the question with Publish anyway"); } },
  "launch-status": { rules: [FE], o: { tabs: true }, bare: true, breaks: [], async go(r) { await r.reload(); if (!await tab(r.page, "Status")) throw new Error("no tab Status; " + await words(r.page)); } },
};

/** R10: the hint's own colour. Its element lives inside the box (the browser's shadow tree), where only the browser's inspector reaches. */
async function hintColours(page: Rig["page"]): Promise<Finding[]> {
  const out: Finding[] = [], cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true }), attr = (n, k) => { const L = n.attributes ?? [], i = L.findIndex((x, j) => j % 2 === 0 && x === k); return i < 0 ? undefined : L[i + 1]; };
    const all = (n, ok, L = []) => { if (ok(n)) L.push(n); for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? []), ...(n.contentDocument ? [n.contentDocument] : [])]) all(c, ok, L); return L; };
    for (const w of ["Address", "Analytics ID"]) {
      const box = all(root, n => attr(n, "data-t234d-hint") === w)[0], hint = box && all(box, n => n !== box && (n.attributes ?? []).some(v => /placeholder/i.test(v)))[0];
      if (!hint) { out.push({ rule: "Look", says: `the empty box ${w} ${box ? "draws no hint" : "isn't there"}` }); continue; }
      const { object } = await cdp.send("DOM.resolveNode", { nodeId: hint.nodeId });
      const { result } = await cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, returnByValue: true, functionDeclaration: "function () { const s = getComputedStyle(this); return s.webkitTextFillColor + ' at ' + s.opacity; }" });
      if (result.value !== "rgb(138, 147, 163) at 1") out.push({ rule: "Look", says: `the hint in the empty box ${w} in ${result.value} instead of #8a93a3, rgb(138, 147, 163) at 1` });
    }
  } finally { await cdp.detach().catch(() => {}); }
  return out;
}

type Result = { fail?: string; all: Finding[]; bad: Record<string, string[]> };
async function measure(screen: string, width: number): Promise<Result> {
  const state = STATES[screen], o = { width, ...state.o }, res: Result = { all: [], bad: {} }; let r: Rig | undefined;
  const run = (x: string): Promise<any> => r!.page.evaluate(`(() => { ${LIB}\nconst o = ${JSON.stringify(o)}; return (${x}); })()`);
  const check = async (): Promise<Finding[]> => {
    const L: Finding[] = await run("check(o)"); if (state.bare) return L;
    if (state.o.hints) { await run(`(() => { for (const w of ["Address", "Analytics ID"]) T.field("West", w)?.setAttribute("data-t234d-hint", w); })()`); L.push(...await hintColours(r!.page)); }
    const m = await run("marks(o)"), once = !!state.o.strip; if (m.body) L.push({ rule: "Clear", says: "the panel of Activation isn't there, the whole page was judged" });
    const content = `a[href^="https://"], [data-t234d-own]` + (once ? "" : ", [data-t234d-strip]"); // the strip has its marks once, on launch-sites
    L.push(...await judge(r!.page, { root: "[data-t234d-root]", content, fits: state.fits }));
    if (once && m.outside) L.push(...await judge(r!.page, { root: "[data-t234d-strip]" }));
    if (state.o.open) L.push(...twice(await labels(r!.page, "[data-t234d-root]")));
    return L;
  };
  try {
    r = await startRig(width); await state.go(r); if (!state.o.line) o.off = (["East", "West"] as const).filter(s => !r!.stored(s).on); await r.page.mouse.move(1, 1); await run("calm()");
    await picture(r.page, screen).catch(async e => { res.all.push({ rule: "Look", says: `picture: ${String(e.message ?? e).slice(0, 240)}` }); await photo(r!.page, screen); });
    res.all.push(...await check());
    for (const [rule, what, put, only] of state.breaks) {
      if (only && only !== width) continue;
      const bad = res.bad[rule] ??= [];
      try {
        const before = (await check()).map(f => f.says); await run(`(() => { ${put}; return true; })()`); await run("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
        const red = (await check()).find(f => f.rule === rule && !before.includes(f.says));
        if (red) noteBreak(rule, `${screen} ${width}: ${what}`, red.says); else bad.push(`UNNOTICED fault: ${what}`);
      } catch (e) { bad.push(`fault not put in: ${what}: ${String(e.message ?? e).slice(0, 160)}`); }
      await run("undo()");
    }
  } catch (e) { res.fail = `${screen} did not open: ${String(e.message ?? e).slice(0, 900)}`; if (r) await photo(r.page, `${screen}-failed`).catch(() => {}); }
  finally { await r?.close().catch(() => {}); }
  return res;
}

function screens(width: number) {
  const done: Record<string, Promise<Result>> = {}; // each screen opened once in a process, by whichever of its rows comes first
  for (const [screen, state] of Object.entries(STATES)) if (!state.only || state.only === width) for (const rule of state.rules) it(`Design ${rule} ${screen} ${width}`, async () => {
    const r = await (done[screen] ??= measure(screen, width)); if (r.fail) throw new Error(r.fail);
    // A finding of a rule without a row of its own on this screen stands in the screen's last row.
    const mine = r.all.filter(f => f.rule === rule || rule === state.rules.at(-1) && !state.rules.includes(f.rule)).map(f => (f.rule === rule ? "" : f.rule + ": ") + f.says), all = [...new Set([...mine, ...(r.bad[rule] ?? [])])];
    if (all.length) throw new Error(`${rule}, ${screen}, ${width}: ${all.length} // ${all.join(" // ")}`);
  }, 170_000);
}
describe("390px", () => screens(390));
describe("1280px", () => screens(1280));
