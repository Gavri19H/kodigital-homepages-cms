// @ts-nocheck -- `measure` runs inside the page, and this build has no DOM types (as in cms-design.ts).
import type { Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { judge, noteBreak, picture, type Finding } from "./cms-design";
import { settle } from "./dyn-t244-offer";

// T282 rows 1 and 2 and the design rules of New product offer, measured from the order's page and DESIGN.md only, never from the build.
/** SWITCH: PayPro, Shop, Plan A, Any promo code on, its fold closed, Save offer: the refusal belongs to a switch. */
export type State = "EMPTY" | "LIST" | "ALL" | "FOLD" | "SWITCH";
/** row 1 or 2 of the order; 0 = a design rule only. */
export type Miss = Finding & { row: 0 | 1 | 2; thing: string };
export const SCREEN = { EMPTY: "offer-new", LIST: "offer-new-list", ALL: "offer-new-all", FOLD: "offer-new-fold", SWITCH: "offer-new-switch" } as const satisfies Record<State, string>;
export const FOLDS = ["Codes", "Wallets", "Currency display", "Purchase labels", "Value forecast", "Payment settings", "Static labels", "Keys"];
const BARS = ["Provider", "Mode", "Payment methods", "Show prices in", "Kind", "List kind", "Period unit", "Add-on route", "Payment value forecast"];
/** Which folds stand open, and which bars must be in sight. */
const WANT: Record<State, { open: string[]; bars: string[] }> = {
  EMPTY: { open: [], bars: ["Provider", "Mode"] }, LIST: { open: [], bars: ["Provider", "Mode", "List kind"] },
  ALL: { open: FOLDS.filter(f => !/labels$/.test(f)), bars: BARS }, FOLD: { open: ["Value forecast"], bars: ["Provider", "Mode"] },
  SWITCH: { open: ["Codes"], bars: ["Provider", "Mode"] },
};

function measure(o) {
  const out = [], notes = [], r1 = v => Math.round(v * 10) / 10;
  const say = (row, rule, thing, says) => { if (!out.some(f => f.rule === rule && f.thing === thing && f.says === says)) out.push({ row, rule, thing, says }); };
  for (const e of document.querySelectorAll("[data-t282d]")) e.removeAttribute("data-t282d");
  const mark = (e, as) => e?.setAttribute("data-t282d", ((e.getAttribute("data-t282d") ?? "") + " " + as).trim());
  const hex = c => { const m = c.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === "0" ? "" : "#" + [m[1], m[2], m[3]].map(v => Math.round(+v).toString(16).padStart(2, "0")).join(""); };
  const css = e => getComputedStyle(e), box = e => e.getBoundingClientRect(), clean = t => t.replace(/\s+/g, " ").trim();
  const hidden = e => { for (; e; e = e.parentElement) { const s = css(e), r = box(e); if (/^inset\((?:50|100)%\)$/.test(s.clipPath) || s.clip === "rect(0px, 0px, 0px, 0px)" || s.overflow !== "visible" && s.display !== "contents" && (r.width <= 1 || r.height <= 1)) return true; } return false; };
  const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1 && box(e).height > 1 && !hidden(e);
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const lines = rects => { const l = []; for (const b of rects) if (!l.some(a => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1)) l.push(b); return l.length; };
  const union = rs => rs.length ? { left: Math.min(...rs.map(r => r.left)), right: Math.max(...rs.map(r => r.right)), top: Math.min(...rs.map(r => r.top)), bottom: Math.max(...rs.map(r => r.bottom)) } : null;
  /** The text a person sees in e: [words, its element, its rects]. */
  const pieces = e => { const got = [], w = document.createTreeWalker(e, 4); for (let n; (n = w.nextNode());) { const p = n.parentElement;
    if (!n.data.trim() || p.closest("svg, option, script, style, textarea") || !seen(p)) continue;
    const range = document.createRange(); range.selectNodeContents(n); const rects = [...range.getClientRects()].filter(r => r.width > 0); if (rects.length) got.push([clean(n.data), p, rects]); } return got; };
  const place = e => union(pieces(e).flatMap(p => p[2])), ownPlace = e => union(pieces(e).filter(p => p[1] === e).flatMap(p => p[2]));
  const words = t => t.replace(/\(ms\)/g, " ").replace(/Plan A|\bShop\b|\bSale\b(?! until)/g, " ").split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  const text = e => clean(pieces(e).map(p => p[0]).join(" "));

  // ---- the page's parts, by what is seen
  const every = [...document.querySelectorAll("body *")].filter(e => !e.closest("svg *, option, script, style") && seen(e));
  const saves = every.filter(e => e.matches("button, input[type=submit], [role=button], a") && /^Save\b/.test(text(e) || e.value || "")), save = saves.find(e => (text(e) || e.value) === "Save offer");
  if (!save) return { out: [{ row: 1, rule: "Layout", thing: "Save offer", says: "not in sight" }], notes };
  const middle = e => (box(e).top + box(e).bottom) / 2, nearest = es => es.sort((a, b) => Math.abs(middle(a) - middle(save)) - Math.abs(middle(b) - middle(save)))[0];
  const back = nearest(every.filter(e => e.matches("button, a") && /^‹/.test(text(e)))), title = nearest(every.filter(e => own(e) === "New product offer"));
  const summary = name => every.filter(e => e.matches("summary") && new RegExp("^" + name + "(?!\\p{L})", "u").test(text(e)));
  let root = save; const inside = [back, title, ...FOLDS.flatMap(summary)].filter(Boolean); while (root.parentElement && inside.some(e => !root.contains(e))) root = root.parentElement;
  mark(root, "root"); mark(title, "title");
  const all = every.filter(e => root.contains(e) && e !== root);

  // ---- controls and their names
  const isChoice = e => e.matches("button[aria-pressed], [role=radio]") || e.matches("label") && !!e.querySelector("input[type=radio]") && !!text(e);
  const choices = g => [...g.children].filter(c => seen(c) && isChoice(c));
  const bars = [...new Set(all.filter(isChoice).map(e => e.parentElement))].filter(g => choices(g).length > 1), inBar = e => bars.some(g => g !== e && g.contains(e));
  const isSwitch = e => e.matches("input[type=checkbox], [role=switch]"), isBox = e => e.matches("input:not([type=checkbox], [type=radio], [type=hidden], [type=submit], [type=button]), select, textarea");
  const controls = all.filter(e => (isBox(e) || isSwitch(e) || bars.includes(e)) && !inBar(e)), inTable = e => !!e.closest("table, [role=table]");
  const small = p => /hint|help|error/i.test(p.className) || ["#8a93a3", "#c0392b"].includes(hex(css(p).color)) || !!p.closest("[role=alert], [role=status]");
  const captionPieces = e => pieces(e).filter(([, p]) => { const pressed = p.closest("button, select, [role=radio]"); return !small(p) && !(pressed && pressed !== e && e.contains(pressed)) && !bars.some(g => g.contains(p)); });
  const caption = e => clean(captionPieces(e).map(p => p[0]).join(" ")).replace(/:$/, "");
  const loose = pieces(root).filter(([, p]) => !p.closest("button, select, [role=radio]") && !bars.some(g => g.contains(p)) && hex(css(p).color) !== "#c0392b").map(([t, p, r]) => [t, p, union(r)]);
  /** The words right above a control, or left of it in its row. */
  const beside = c => { const b = box(c); let hit = null, far = 1e9; for (const one of loose) { const r = one[2], up = b.top - r.bottom, side = b.left - r.right;
    if (up >= -1 && up <= 12 && r.left >= b.left - 4 && r.left < b.right) { if (up < far) { hit = one; far = up; } }
    else if (Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 3 && side >= -1 && 100 + side < far) { hit = one; far = 100 + side; } } return hit; };
  const nameOf = c => { for (const l of c.labels ?? []) if (seen(l) && caption(l)) return caption(l); return c.matches("button") && caption(c) || beside(c)?.[0].replace(/:$/, "") || `(unseen) ${c.getAttribute("aria-label") || c.getAttribute("name") || c.tagName.toLowerCase()}`; };
  const names = new Map(controls.map(c => [c, nameOf(c)])), called = c => names.get(c) ?? text(c);
  const at = t => all.filter(e => own(e).replace(/:$/, "") === t && !e.closest("button, option, select, summary")), follows = (a, b) => !!(a.compareDocumentPosition(b) & 4);
  const controlOf = e => { for (let p = e; p && p !== root.parentElement; p = p.parentElement) { const c = controls.find(c => p.contains(c) && follows(e, c)); if (c) return [c, p]; } return [null, null]; };

  // ---- cards
  const cardOf = e => { for (let p = e; p && p !== root; p = p.parentElement) { const s = css(p); if (!p.matches("input, select, textarea, label, summary, button") && parseFloat(s.borderTopLeftRadius) >= 6 && (parseFloat(s.borderLeftWidth) > 0 || hex(s.backgroundColor) === "#ffffff") && box(p).width >= 0.6 * box(root).width) return p; } return null; };
  const heading = t => all.filter(e => new RegExp("^" + t + "( ?[·(]? ?\\d+\\)?)?$").test(own(e)) && !e.closest("button, a, option, select, label"))[0];
  const nameAt = at("Offer name")[0], [nameBox, setting] = nameAt ? controlOf(nameAt) : [];
  mark(setting, "setting"); mark(nameAt, "name"); mark(nameBox, "box");
  const cards = [];
  for (const [name, e] of [["the first card", nameBox], ["Products", heading("Products")], ["Price lists", heading("Price lists")], ...FOLDS.map(f => [f, summary(f)[0]])]) {
    if (!e) { say(1, "Layout", name, "not in sight"); continue; }
    const card = cardOf(FOLDS.includes(name) ? e.closest("details") ?? e : e.parentElement); if (card) cards.push([name, card]); else say(1, "Layout", name, "stands in no card"); }
  const cardAt = name => cards.find(c => c[0] === name)?.[1], inCard = e => cards.filter(c => c[1].contains(e)).at(-1)?.[0] ?? "head";
  mark(cardAt("Products"), "products"); mark(cardAt("Codes"), "codes");

  // ---- ROW 1
  const head = [["‹", back], ["New product offer", title], ["Save offer", save]];
  for (const [name, e] of head) if (!e) say(1, "Layout", name, "not in sight in the head");
  const H = head.filter(h => h[1]).map(([n, e]) => [n, e === title ? ownPlace(e) : box(e), e]);
  if (Math.max(...H.map(h => h[1].top)) >= Math.min(...H.map(h => h[1].bottom))) say(1, "Layout", "head", "more than one row: " + H.map(h => `${h[0]} ${r1(h[1].top)}-${r1(h[1].bottom)}`).join(", "));
  H.forEach(([n, r, e], i) => { if (i && H[i - 1][1].right > r.left + 1) say(1, "Layout", "head", `${n} isn't right of ${H[i - 1][0]}`);
    if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || e.clientWidth && e.scrollWidth > e.clientWidth + 1) say(1, "Phone and computer", n, `not whole: ${r1(r.left)}-${r1(r.right)} in ${innerWidth}`);
    if (lines(pieces(e).flatMap(p => p[2])) > 1) say(1, "Phone and computer", n, "its words stand on more than one line"); });
  if (back && !(text(back) === "‹" || o.width === 1280 && text(back) === "‹ Product offers")) say(1, "Words", "‹", `reads "${text(back)}"`);
  if (saves.length !== 1) say(1, "One place", "Save", `${saves.length} buttons: ${saves.map(e => text(e) || e.value).join(", ")}`);
  if (cards[0] && Math.abs(box(cards[0][1]).right - box(save).right) > 24) say(1, "Layout", "Save offer", `ends at ${r1(box(save).right)}, the cards at ${r1(box(cards[0][1]).right)}`);
  for (const f of FOLDS) { const s = summary(f), d = s[0]?.closest("details"); if (!s.length) continue; if (s.length > 1) say(1, "One place", f, `${s.length} folds of this name`);
    if (!d) say(1, "Controls", f, "no fold"); else if (d.open !== o.open.includes(f)) say(1, "Minimal", f, d.open ? "stands open" : "stands closed"); if (d && !d.open) mark(d, "closed"); }
  for (const t of ["Offer name", "Provider", "Mode"]) if (!at(t).length) say(1, "Layout", t, "not in sight");
  cards.forEach(([n, c], i) => { if (!i || c === cards[i - 1][1]) return; const a = box(cards[i - 1][1]), b = box(c), first = box(cards[0][1]), gap = b.top - a.bottom;
    if (gap < -1) say(1, "Layout", n, `does not stand under ${cards[i - 1][0]}`); else if (gap > 16 || gap < 3) say(2, "Look", n, `${r1(gap)} px under ${cards[i - 1][0]} instead of 3 to 16`);
    if (Math.abs(b.width - first.width) > 1 || Math.abs(b.left - first.left) > 1) say(1, "Layout", n, `card at ${r1(b.left)}, ${r1(b.width)} wide, the first card at ${r1(first.left)}, ${r1(first.width)} wide`); });
  const last = o.state !== "EMPTY" ? "the first card" : o.width === 1280 ? "Keys" : "Price lists", ends = cardAt(last) ? box(cardAt(last)).bottom : NaN, high = o.width === 1280 ? 900 : 844;
  if (!(ends <= high)) say(1, "Minimal", last, `ends at ${r1(ends)} of ${high} px`);
  notes.push(`${last} ends at ${r1(ends)} of ${high}`, "head (left/right/top/bottom) " + H.map(h => `${h[0]} ${[h[1].left, h[1].right, h[1].top, h[1].bottom].map(r1).join("/")}`).join(", "), "cards (left+width top-bottom) " + cards.map(([n, c]) => `${n} ${r1(box(c).left)}+${r1(box(c).width)} ${r1(box(c).top)}-${r1(box(c).bottom)}`).join(", "));
  for (let p = root; p; p = p.parentElement) if (p.clientWidth && p.scrollWidth > p.clientWidth + 1 && (p === document.documentElement || /auto|scroll/.test(css(p).overflowX))) say(1, "Phone and computer", "the page", `scrolls sideways: ${p.scrollWidth} px in ${p.clientWidth}`);

  // ---- ROW 2: bars, switches, words
  const drawn = []; let switches = 0;
  for (const name of BARS) { const found = at(name).map(e => controlOf(e)[0]).filter(Boolean); if (!found.length && o.bars.includes(name)) say(2, "Controls", name, "not in sight");
    for (const g of found) { if (!bars.includes(g)) { say(2, "Controls", name, `a ${g.tagName.toLowerCase()} instead of a bar`); continue; } drawn.push(name);
      const L = choices(g), big = (e, c) => box(e).width * box(e).height >= 0.7 * box(c).width * box(c).height, ground = c => { const e = [c, ...c.querySelectorAll("*")].find(e => hex(css(e).backgroundColor) && big(e, c)); return e ? hex(css(e).backgroundColor) : ""; };
      const flagged = L.filter(c => c.matches("[aria-pressed=true], [aria-checked=true]") || !!c.querySelector("input[type=radio]:checked")), navy = L.filter(c => ground(c) === "#1b3a5c");
      if (navy.length !== 1 || flagged.length !== 1 || flagged[0] !== navy[0]) say(2, "Controls", name, `picked ${flagged.map(c => `${text(c)} on ${ground(c) || "nothing"}`).join(", ") || "nothing"}; #1b3a5c: ${navy.map(text).join(", ") || "no part"}`);
      if (navy[0] && pieces(navy[0]).some(p => hex(css(p[1]).color) !== "#ffffff")) say(2, "Controls", name, "the picked words aren't white");
      if (name === "Provider") mark(flagged[0], "picked");
      const b = box(g); for (const c of L) { const r = box(c), t = place(c);
        if (r.left < b.left - 1 || r.right > b.right + 1 || r.right > innerWidth + 1 || r.left < -1 || Math.abs(r.top - box(L[0]).top) > 1 || !t || t.left < r.left - 0.5 || t.right > r.right + 0.5 || c.scrollWidth > c.clientWidth + 1 || lines(pieces(c).flatMap(p => p[2])) > 1) say(2, "Phone and computer", name, `the part "${text(c)}" isn't whole`);
        if (words(text(c)) > 3) say(2, "Words", name, `a choice of ${words(text(c))} words: ${text(c)}`); } } }
  const switchBox = c => { const r = box(c), wide = r.width > 40, right = r.right - (wide ? parseFloat(css(c).paddingRight) + parseFloat(css(c).borderRightWidth) : 0); return { left: wide ? right - 26 : r.left, right, top: r.top, bottom: r.bottom }; };
  for (const c of controls.filter(isSwitch)) { switches++; const from = c.matches("button") && caption(c) ? c : [...(c.labels ?? [])].find(l => seen(l) && caption(l)), t = from ? union(captionPieces(from).flatMap(p => p[2])) : beside(c)?.[2], s = switchBox(c), who = `${inCard(c)}: ${names.get(c)}`;
    if (!t) say(2, "Clear", who, "a switch without words"); else if (t.right > s.left + 1) say(2, "Controls", who, "the switch isn't right of its words"); else if (Math.abs(t.top + t.bottom - s.top - s.bottom) / 2 > 4) say(2, "Controls", who, "the switch stands in another row than its words");
    const on = c.checked || c.getAttribute("aria-checked") === "true", paint = c.matches("input") ? hex(css(c).backgroundColor) : hex(getComputedStyle(c, "::after").backgroundColor) || hex(css(c).backgroundColor);
    if (paint !== (on ? "#1b3a5c" : "#cfd6e1")) say(2, "Controls", who, `the switch is ${on ? "on" : "off"} in ${paint || "nothing"}`); }
  const captions = new Set([...all.filter(e => e.matches("label, legend, summary, h1, h2, h3, h4, .form-label") && !isChoice(e)).map(caption), ...[...names.values()].filter(n => !n.startsWith("(unseen)"))].filter(Boolean));
  for (const t of captions) if (words(t) > 3) say(2, "Words", "caption", `${words(t)} words: ${t}`);
  for (const e of all) { const t = own(e); if (words(t) < 4 || e.closest("button, a, select, summary") || inBar(e)) continue; const n = lines(pieces(e).filter(p => p[1] === e).flatMap(p => p[2])); if (n > (hex(css(e).color) === "#c0392b" ? 2 : 1)) say(2, "Words", "hint", `on ${n} lines: ${t}`); }

  // ---- ROW 2: places
  const boxAt = c => isSwitch(c) ? switchBox(c) : box(c), buttons = all.filter(e => e.matches("button, a") && !inBar(e) && !isSwitch(e) && !bars.includes(e) && parseFloat(css(e).borderLeftWidth) > 0);
  if (o.width === 1280) { const trio = ["Offer name", "Provider", "Mode"].map(t => at(t)[0]).filter(Boolean).map(e => [own(e), ownPlace(e), controlOf(e)[0]]).filter(t => t[1] && t[2]).map(([t, r, c]) => [t, r, box(c)]);
    for (const [t, r, b] of trio.slice(1)) { const [, r0, b0] = trio[0]; if (Math.abs(r.top - r0.top) > 1) say(2, "Layout", t, `its name at ${r1(r.top)}, Offer name at ${r1(r0.top)}`);
      if (Math.abs(b.top - b0.top) > 1) say(2, "Layout", t, `its box begins at ${r1(b.top)}, the box of Offer name at ${r1(b0.top)}`); } } // a bar is lower than a box: only the upper edge
  /** The dividing lines a person sees in a card: a painted edge or a thin strip at least 200 px long, no edge of a frame, a box or a bar. */
  const dividers = card => all.filter(e => card.contains(e) && e !== card && !inBar(e) && !controls.includes(e) && !e.matches("button, a") && box(e).width >= 200 && !(parseFloat(css(e).borderLeftWidth) > 0)).flatMap(e => {
    const s = css(e), b = box(e), shown = c => !["", "#ffffff"].includes(hex(c)), up = parseFloat(s.borderTopWidth), down = parseFloat(s.borderBottomWidth), line = (top, bottom) => ["the dividing line", { left: b.left, right: b.right, top, bottom }];
    return [...b.height <= 2 && shown(s.backgroundColor) ? [line(b.top, b.bottom)] : [], ...up > 0 && s.borderTopStyle !== "none" && shown(s.borderTopColor) ? [line(b.top, b.top + up)] : [], ...down > 0 && s.borderBottomStyle !== "none" && shown(s.borderBottomColor) ? [line(b.bottom - down, b.bottom)] : []]; });
  mark(all.find(e => own(e).startsWith("{%}")), "hint");
  cards.forEach(([name, card], nth) => { if (cards.findIndex(c => c[1] === card) !== nth) return;
    const mine = controls.filter(c => card.contains(c) && !inTable(c)), rows = [];
    for (const c of [...mine, ...buttons.filter(b => card.contains(b) && !inTable(b))]) { const b = boxAt(c), row = rows.find(r => Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 0.5 * Math.min(r.bottom - r.top, b.bottom - b.top)); if (row) row.items.push([c, b]); else rows.push({ top: b.top, bottom: b.bottom, items: [[c, b]] }); }
    if (name !== "the first card" || o.width === 390) { const E = rows.map(r => { const own = r.items.filter(i => mine.includes(i[0])); if (!own.length) return null; const first = own.reduce((a, b) => b[1].left < a[1].left ? b : a), t = isSwitch(first[0]) && beside(first[0])?.[2]; return { who: names.get(first[0]), right: Math.max(...r.items.map(i => i[1].right)), left: t ? Math.min(t.left, first[1].left) : first[1].left }; }).filter(Boolean);
      const count = v => E.filter(e => Math.abs(e.right - v) <= 1).length, line = E.map(e => e.right).sort((a, b) => count(b) - count(a) || b - a)[0];
      for (const e of E) { if (Math.abs(e.right - line) > 1) say(2, "Layout", `${name}: ${e.who}`, `ends at ${r1(e.right)}, the others at ${r1(line)}`); if (e.right - e.left > 541) say(2, "Layout", `${name}: ${e.who}`, `${r1(e.right - e.left)} px wide instead of 540 at most`); }
      if (E.length) notes.push(`${name}: ${E.length} rows end at ${r1(line)}, the widest ${r1(Math.max(...E.map(e => e.right - e.left)))}`); }
    // No hole over 16 px to the next painted thing or dividing line below, no two controls that touch, no line on a box's edge.
    const painted = [...pieces(card).flatMap(([t, , rs]) => rs.map(r => [t, r])), ...[...controls, ...buttons].filter(c => card.contains(c)).map(c => [called(c), box(c)])].sort((a, b) => a[1].top - b[1].top);
    let low = painted[0], hole = 0; for (const p of painted.slice(1)) {
      const steps = [low, ...dividers(card).filter(d => d[1].top >= low[1].bottom - 0.5 && d[1].bottom <= p[1].top + 0.5 && [low, p].every(t => Math.min(d[1].right, t[1].right) > Math.max(d[1].left, t[1].left))).sort((a, b) => a[1].top - b[1].top), p];
      steps.slice(1).forEach((b, i) => { const a = steps[i], gap = b[1].top - a[1].bottom; hole = Math.max(hole, gap); if (gap > 16) say(2, "Look", name, `a hole of ${r1(gap)} px between "${a[0].slice(0, 30)}" and "${b[0].slice(0, 30)}"`); });
      if (p[1].bottom > low[1].bottom) low = p; }
    notes.push(`${name}: the largest hole ${r1(hole)}`);
    const solid = [...controls.filter(c => !isSwitch(c)), ...buttons].filter(c => card.contains(c));
    solid.forEach((a, i) => { for (const b of solid.slice(i + 1)) { if (a.contains(b) || b.contains(a)) continue; const x = box(a), y = box(b), across = Math.min(x.right, y.right) - Math.max(x.left, y.left), down = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      if (across > 4 && down > -2.5 || down > 4 && across > -2.5) say(2, "Look", name, `"${called(a)}" and "${called(b)}" touch: ${r1(-Math.min(across, down))} px`); } });
    for (const e of all) { if (!card.contains(e) || e === card || solid.includes(e)) continue; const s = css(e), r = box(e); if (parseFloat(s.borderLeftWidth) > 0) continue;
      for (const [w, y] of [[s.borderTopWidth, r.top], [s.borderBottomWidth, r.bottom]]) if (parseFloat(w) > 0) for (const c of solid) { const b = box(c), off = Math.min(Math.abs(b.top - y), Math.abs(b.bottom - y)); if (off < 3 && Math.min(b.right, r.right) - Math.max(b.left, r.left) > 4) say(2, "Look", name, `a line on the edge of ${called(c)}: ${r1(off)} px`); } }
  });
  if (o.state === "LIST" || o.state === "ALL") { const card = cardAt("Price lists"), plans = card ? at("Plan A").filter(e => card.contains(e)) : []; if (!plans.length) say(2, "Words", "Price lists", "no heading Plan A");
    for (const h of plans) for (const t of ["Price", "Coupon or ID"]) { const r = ownPlace(h), e = at(t).find(e => card.contains(e) && follows(h, e)), under = e && ownPlace(e);
      if (!under) say(2, "Words", "Plan A", `no ${t} under it`); else if (under.top < r.bottom - 1) say(2, "Layout", "Plan A", `does not stand over ${t}`); else if (t === "Price" && under.top - r.bottom > 16) say(2, "Look", "Plan A", `${r1(under.top - r.bottom)} px over Price`); } }
  notes.push(`bars: ${drawn.join(", ")}; ${switches} switches; captions: ${[...captions].join(", ")}`);

  // ---- One place and Clear, for the design cases
  const entries = controls.map(c => ({ c, t: names.get(c), key: (c.name || c.querySelector("[name]")?.name || "").replace(/\d+/g, "#"), card: inCard(c) }));
  /** Two plans, two lists, two rows of a table: the same names there are no doubles. */
  const alike = (a, b) => { const under = e => new Set(entries.filter(x => e.contains(x.c)).map(x => x.t)), y = under(b); return a.matches("tr") && b.matches("tr") || [...under(a)].filter(t => y.has(t)).length > 1; };
  entries.forEach((a, i) => { for (const b of entries.slice(i + 1)) { if (inTable(a.c) && inTable(b.c) || a.t !== b.t && !(a.key && a.key === b.key)) continue;
    let up = a.c; while (!up.contains(b.c)) up = up.parentElement; const branch = e => [...up.children].find(x => x.contains(e)); if (alike(branch(a.c), branch(b.c))) continue;
    if (a.card !== b.card && a.key && b.key && a.key !== b.key) notes.push(`one name, two settings: ${a.t} (${a.card}: ${a.key}; ${b.card}: ${b.key})`); else say(0, "One place", a.t, `stands there twice: in ${a.card} and in ${b.card}${a.t === b.t ? "" : ` as ${b.t}`}`); } });
  for (const c of controls) if (!inTable(c) && !beside(c) && !(c.matches("button") && caption(c))) say(0, "Clear", inCard(c), `a control without a name in sight: ${names.get(c)}`);

  // ---- SWITCH: the refusal of a switch stands under its row, whole; the row itself stays as it was
  const isRed = p => !p.closest("button, a") && (hex(css(p).color) === "#c0392b" || !!p.closest("[role=alert]")), redPieces = pieces(root).filter(([, p]) => isRed(p));
  if (o.state === "SWITCH") { const who = "Any promo code", card = cardAt("Codes"), c = controls.find(c => isSwitch(c) && names.get(c).startsWith(who)), named = loose.find(l => l[0].startsWith(who) && !/needs/.test(l[0]) && card?.contains(l[1]));
    if (!c || !named) say(0, "Layout", who, c ? "its name isn't in sight" : "its switch isn't in sight");
    else { const s = switchBox(c), t = named[2], low = Math.max(s.bottom, t.bottom), high = Math.min(s.top, t.top), other = loose.find(l => l[0] === "Link codes" && card.contains(l[1]));
      if (document.activeElement !== c) say(0, "Controls", who, "the switch has no focus");
      if (!(c.checked || c.getAttribute("aria-checked") === "true")) say(0, "Controls", who, "the switch isn't on any more");
      if (lines(pieces(named[1]).filter(p => p[1] === named[1]).flatMap(p => p[2])) > 1) say(0, "Phone and computer", who, "its name stands on more than one line");
      if (other && Math.abs(other[2].left - t.left) > 1) say(0, "Layout", who, `its name begins at ${r1(t.left)}, Link codes at ${r1(other[2].left)}`);
      const near = redPieces.filter(([, p]) => card.contains(p)).filter(([, , rs]) => { const r = union(rs); return r.bottom > high && r.top - low <= 24; }), r = union(near.flatMap(p => p[2]));
      if (!r) say(0, "Layout", who, "no red line under its row");
      else { const e = near[0][1].closest("[role=alert]") ?? near[0][1], from = box(card); mark(e, "red"); mark(named[1], "promo");
        notes.push(`${who}: name ${r1(t.left)}-${r1(t.right)}, ${r1(t.top)}-${r1(t.bottom)}; switch ${r1(s.left)}-${r1(s.right)}, ${r1(s.top)}-${r1(s.bottom)}; red line ${r1(r.left)}-${r1(r.right)}, ${r1(r.top)}-${r1(r.bottom)}: ${near.map(p => p[0]).join(" ")}`);
        if (r.top < low - 1) say(0, "Layout", who, `its red line stands beside the name: from ${r1(r.top)}, the row ends at ${r1(low)}`);
        if (r.left < t.left - 1 || r.right > s.right + 1) say(0, "Phone and computer", who, `its red line is not whole: ${r1(r.left)}-${r1(r.right)}, the row ${r1(t.left)}-${r1(s.right)}`);
        for (let p = e; p && p !== root.parentElement; p = p.parentElement) { const b = box(p), cs = css(p); if (cs.overflowX !== "visible" && (r.left < b.left - 1 || r.right > b.right + 1) || cs.overflowY !== "visible" && p !== root && card.contains(p) && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) { say(0, "Phone and computer", who, "its red line is cut off"); break; } }
        if (r.bottom > from.bottom + 1) say(0, "Phone and computer", who, "its red line ends outside the card"); } } }
  return { out, notes, reds: [...new Set(redPieces.map(p => p[0]))] };
}

// ---- what the rulings leave out: printed, never red; nothing else is excepted
const OLD: { rules: string[]; screens: State[]; says: RegExp; key: string }[] = [
  { rules: ["Words"], screens: ["ALL", "FOLD"], says: /Use the value forecast|Wait at most/, key: "S0:FORECAST-LABELS" },
  { rules: ["Words"], screens: ["ALL"], says: /Choose a quote to include/, key: "S0:OFFER-PAYMENT-SETTINGS-WORDS" },
  { rules: ["Words"], screens: ["LIST", "ALL"], says: /Sale until a date|Extra, applied by a button/, key: "S0:OFFER-PRICES-WORDS" },
  { rules: ["Look"], screens: ["ALL"], says: /^Payment settings: ("\+ Variable" and .* touch|.* and "\+ Variable" touch|a line on the edge of Payment forecast address)/, key: "S0:OFFER-PAYMENT-SETTINGS-GAPS" },
  { rules: ["Look", "Words"], screens: ["ALL"], says: /Use the offer forecast/, key: "S0:OFFER-PAYMENT-SETTINGS-GAPS" },
];
const olds: string[] = [];
export function note(line: string) {
  if (olds.includes(line)) return; olds.push(line); const dir = process.env.DESIGN_PICS; if (!dir) return;
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "old.txt"), olds.join("\n") + "\n");
}
const words = (m: Miss) => `${m.thing ? m.thing + ": " : ""}${m.says}`;

/** The page's own scrolling area and the window back to the top: places are read from there. */
export async function top(page: Page) {
  await page.evaluate(`{ for (let e = [...document.querySelectorAll("button")].find(b => b.checkVisibility() && b.innerText.trim() === "Save offer"); e; e = e.parentElement) e.scrollTop = 0; scrollTo(0, 0); }`); await settle(page);
}
/** The common judge counts a refusal under a box as words of the box's label: it is none. The refusal itself may take two lines (row 4). */
function withoutRefusal(f: Finding, reds: string[]): Finding | null {
  const hint = /^a hint on 2 lines: (.+)$/.exec(f.says)?.[1], label = /^label of \d+ words: (.+)$/.exec(f.says)?.[1];
  if (hint && reds.some(r => r.startsWith(hint))) return null;
  const red = label && reds.find(r => label.endsWith(r)); if (!label || !red) return f;
  const name = label.slice(0, -red.length).trim(), count = name.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
  return count > 3 ? { ...f, says: `label of ${count} words: ${name}` } : null;
}
/** Everything that breaks rows 1 and 2 (own measures) and, with `rules`, what cms-design's judge says too. */
export async function lookAt(page: Page, state: State, width: number, rules = false): Promise<{ bad: Miss[]; notes: string[] }> {
  await top(page);
  const { out, notes, reds } = await page.evaluate(`{ const __name = f => f, FOLDS = ${JSON.stringify(FOLDS)}, BARS = ${JSON.stringify(BARS)}; (${measure.toString()})(${JSON.stringify({ state, width, ...WANT[state] })}) }`) as { out: Miss[]; notes: string[]; reds: string[] };
  if (rules) for (const f of await judge(page, { root: "[data-t282d~=root]" })) { const g = withoutRefusal(f, reds); if (g) out.push({ row: 0, thing: "", ...g }); }
  return { bad: out, notes };
}
/** Writes the measures and the OLD lines, gives back what is red, one line each: state, rule, thing, measure. */
export function split(state: State, width: number, seen: { bad: Miss[]; notes: string[] }, only?: 1 | 2): string[] {
  for (const line of seen.notes) note(`T282 MEASURE | ${SCREEN[state]} ${width} | ${line}`);
  const red: string[] = [];
  for (const m of seen.bad) {
    if (only && m.row !== only) continue;
    const old = OLD.find(o => o.rules.includes(m.rule) && o.screens.includes(state) && o.says.test(words(m)));
    if (old) note(`T282 OLD ${m.rule} | ${SCREEN[state]} ${width} | ${words(m)}, ${old.key}`); else { red.push(`${state} | ${m.rule} | ${words(m)}`); note(`T282 RED ${m.rule} | ${SCREEN[state]} ${width} | ${words(m)}`); }
  }
  return red;
}

/** The picture is taken in any case; what the common picture check refuses becomes a finding. */
export async function shoot(page: Page, name: string): Promise<string[]> {
  try { await picture(page, name); return []; } catch (error) {
    const dir = process.env.DESIGN_PICS; if (dir) { mkdirSync(dir, { recursive: true }); await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`) }); }
    return [`${name} | Look | ${String(error).split("\n")[0]}`];
  }
}
/** From the head down to the page's end: name, name-2, name-3 … (after a lookAt: it marks the page's root). */
export async function shootDown(page: Page, name: string): Promise<string[]> {
  await top(page); const bad = await shoot(page, name);
  for (let n = 2; n <= 14; n++) {
    const moved = await page.evaluate(`{ let s = document.querySelector("[data-t282d~=root]"); while (s && s !== document.documentElement && !(/auto|scroll/.test(getComputedStyle(s).overflowY) && s.scrollHeight > s.clientHeight + 1)) s = s.parentElement;
      s ??= document.documentElement; const was = s.scrollTop; s.scrollBy({ top: s.clientHeight - 90, behavior: "instant" }); s.scrollTop - was; }`) as number;
    if (moved < 1) { await top(page); return bad; }
    await settle(page); bad.push(...await shoot(page, `${name}-${n}`));
  }
  return [...bad, `${name} | the page's end isn't reached in 14 pictures`];
}

// ---- one real fault for each rule, put into the page's own parts
const el = (as: string) => `document.querySelector("[data-t282d~=${as}]")`;
const style = (as: string, property: string, value: string) => `const e = ${el(as)}, was = e.getAttribute("style"); undo.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was)); e.style.setProperty("transition", "none", "important"); e.style.setProperty(${JSON.stringify(property)}, ${JSON.stringify(value)}, "important");`;
const rename = (text: string) => `const e = ${el("name")}, n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()), was = n.data; undo.push(() => { n.data = was; }); n.data = ${JSON.stringify(text)};`;
const plants = (state: State, width: number): [rule: string, put: string, sees: RegExp][] => [
  ["Layout", style("title", "translate", "0 60px"), /^head: more than one row/],
  ["One place", `const e = ${el("setting")}, c = e.cloneNode(true); for (const x of [c, ...c.querySelectorAll("*")]) { x.removeAttribute("data-t282d"); x.removeAttribute("id"); } e.after(c); undo.push(() => c.remove());`, /^Offer name: stands there twice/],
  ["Words", rename("Name of this new offer"), /5 words: Name of this new offer/],
  ["Controls", style("picked", "background-color", "#eaf0f6"), /^Provider: picked .* on #eaf0f6/],
  ["Look", style("name", "color", "#ff00ff"), /^words in #ff00ff: /], // the box is empty on EMPTY, and the size of no words is not judged
  ["Look", style("hint", "margin-top", "40px"), /^Price lists: a hole of/],
  ...state === "SWITCH" ? [["Layout", `const e = ${el("red")}, n = ${el("promo")}, was = e.getAttribute("style"); undo.push(() => was === null ? e.removeAttribute("style") : e.setAttribute("style", was));
    const range = document.createRange(); range.selectNodeContents([...n.childNodes].find(x => x.nodeType === 3 && x.data.trim())); const t = range.getBoundingClientRect(), r = e.getBoundingClientRect();
    e.style.setProperty("transition", "none", "important"); for (const [k, v] of [["position", "relative"], ["right", "auto"], ["bottom", "auto"], ["left", (t.right + 6 - r.left) + "px"], ["top", (t.top - r.top) + "px"]]) e.style.setProperty(k, v, "important");`, /^Any promo code: its red line stands beside the name/] as [string, string, RegExp]] : [],
  state !== "EMPTY" ? ["Minimal", `const e = ${el("closed")}; e.open = true; undo.push(() => { e.open = false; });`, /stands open$/]
    : ["Minimal", style(width === 1280 ? "codes" : "products", "margin-top", "700px"), /ends at \S+ of \d+ px$/],
  ["Clear", rename("\u00a0"), /a control without a name in sight/],
  ["Phone and computer", style("box", "min-width", "4000px"), /scrolls sideways|past the edge/],
];
/** Every rule's fault on this screen, one after the other; [] = each was heard with its own message and taken out again. */
export async function plantAll(page: Page, state: State, width: number): Promise<string[]> {
  const missed: string[] = [], read = async () => (await lookAt(page, state, width, true)).bad, line = (m: Miss) => m.rule + " | " + words(m);
  const was = new Set((await read()).map(line)), back = () => page.evaluate("for (const back of (window.__t282d ?? []).reverse()) back()");
  for (const [rule, put, sees] of plants(state, width)) {
    let refused = ""; try { await page.evaluate(`{ const undo = window.__t282d = []; ${put} }`); } catch (error) { refused = String(error).split("\n")[0]; }
    const red = refused ? undefined : (await read()).find(m => m.rule === rule && sees.test(words(m)) && !was.has(line(m)));
    await back();
    const left = (await read()).find(m => !was.has(line(m))); // read again: the next fault starts from the page as it was, with its marks
    if (left) missed.push(`${rule}: the fault isn't taken out: ${line(left)}`);
    if (red) noteBreak(rule, `PLANTED on ${SCREEN[state]} ${width}`, words(red)); else missed.push(`${rule}: ${refused ? "can't be put in: " + refused : "not noticed"}`);
  }
  return missed;
}
