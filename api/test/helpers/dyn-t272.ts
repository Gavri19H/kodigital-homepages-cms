// T272: LIST, the lines between the row Check and the row Funnel status, as a person sees them, and the measures of the CMS design.
// The rig, the press, the planting and the sentences are imported (T234, T260, T252, dyn-t272-kinds); here stands only what none of them does.
import type { Page } from "playwright";
import { LANDER, NOTHING, PASSED, PASSES, REFUSED, type Fold, type Line } from "./dyn-t272-kinds";
import { plant, run, type Rule } from "./dyn-t260";
import { settle } from "./dyn-t252-pieces";

const N = JSON.stringify;
export const BAR = '[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]';
interface Link { text: string; href: string; colour: string; weight: string; left: number; right: number }
export interface Row {
  text: string; title: string; mark: { name: string; w: number; h: number; colour: string; ground: string; line: string; round: boolean } | null; links: Link[];
  fold: { open: boolean; arrow: boolean } | null; height: number; top: number; bottom: number; left: number; right: number; mid: number;
  padded: boolean; size: string; ground: string; frame: string; /** Links that share the place of the words. */ over: string[]; cut: boolean; dots: boolean;
}
export interface View {
  check: { state: string; colour: string; button: string; blue: string; weight: string; expanded: string | null; top: number; bottom: number; left: number; right: number; height: number; mid: number; count: number } | null;
  status: { top: number; bottom: number; left: number; right: number; height: number; mid: number; bar: number; chips: string[]; room: number[]; marked: number; count: number } | null;
  rows: Row[]; /** Lines: from is their upper edge, to their lower one. */ rules: Array<{ y: number; from: number; to: number; colour: string }>; /** What ends right of the window or of its row, or scrolls sideways. */ past: string[]; ink: string; panel: boolean; below: string[]; all: string[]; cards: string[]; old: string[]; capitals: string[];
  tabs: string[]; missing: string[]; wide: number; window: number; /** Findings with the older marks that are drawn. */ older: number;
}
/** Everything at once, and marks for the planting: data-t272-row, -words, -mark, -link, -check, -status, -bar. */
const EYES = String.raw`
  // A box with display contents has no edges of its own (0 x 0 at the corner of the window) and cuts nothing, whatever its overflow says.
  const clips = (p, k) => !/^(inline|contents)$/.test(css(p, "display")) && css(p, "overflow" + k) !== "visible";
  for (const k of ["row", "words", "mark", "link", "check", "status", "bar", "say"]) document.querySelectorAll("[data-t272-" + k + "]").forEach(e => e.removeAttribute("data-t272-" + k));
  const tag = (e, k, v) => { if (e) e.setAttribute("data-t272-" + k, v ?? ""); return e; }, one = s => s.replace(/[▸▾▶►▼]/g, " ").replace(/\s+/g, " ").trim();
  // Drawn: seen, and not cut to nothing by a box around it (words for older readers stay in the page, hidden).
  const vis = e => { if (!seen(e)) return false; const r = at(e); let a = r.left, b = r.right, c = r.top, d = r.bottom;
    for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/inset\((50|100)%/.test(s.clipPath) || /^rect\((0px|1px)[, ]+(0px|1px)[, ]+(0px|1px)[, ]+(0px|1px)\)$/.test(s.clip)) return false;
      if (p !== e && s.display !== "inline" && s.display !== "contents") { const q = at(p); if (/hidden|clip/.test(s.overflowX)) { a = Math.max(a, q.left); b = Math.min(b, q.right); } if (/hidden|clip/.test(s.overflowY)) { c = Math.max(c, q.top); d = Math.min(d, q.bottom); } } }
    return b - a > 2 && d - c > 2 && b > 0; };
  const nodes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), known = new Map();
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || e.closest("script, style, option, noscript, template")) continue;
    if (!known.has(e)) known.set(e, vis(e)); if (!known.get(e)) continue; const g = document.createRange(); g.selectNodeContents(n); const r = g.getClientRects()[0]; if (r) nodes.push({ n, e, mid: (r.top + r.bottom) / 2 }); }
  const words = L => one(L.map(x => x.n.data).join("")), leaves = [...new Set(nodes.map(x => x.e))].map(e => ({ e, text: one(nodes.filter(x => x.e === e).map(x => x.n.data).join("")) }));
  const inner = nodes.filter(x => root.contains(x.e)), PRESSED = "a, button, [role=button], summary";
  // The boxes around the words of one row and nothing else; the one with the height asked for, or else the biggest.
  const boxes = L => { const S = new Set(L.map(x => x.n)), out = []; for (let p = L[0].e; p && p !== root && root.contains(p); p = p.parentElement) { const I = inner.filter(x => p.contains(x.e)); if (I.some(x => !S.has(x.n))) break; if (I.length === S.size) out.push(p); } return out.length ? out : [L[0].e]; };
  const pickBox = (B, lo, hi) => B.find(e => at(e).height >= lo && at(e).height <= hi) || B[B.length - 1];
  const ground = e => { for (let g = e; g; g = g.parentElement) { const h = hex(css(g, "backgroundColor")); if (h) return h; } return "#ffffff"; };
  const place = e => { const r = at(e); return { top: px(r.top), bottom: px(r.bottom), left: px(r.left), right: px(r.right), height: px(r.height) }; };
  const openers = [...root.querySelectorAll(PRESSED)].filter(e => vis(e) && /^Open check/.test(flat(e))), opener = openers[0], bars = [...document.querySelectorAll(BARS)].filter(vis), bar = tag(bars[0], "bar");
  let check = null, status = null, from = NaN, to = Infinity, cBox = null, sBox = null;
  if (opener) { const mid = middle(opener), L = inner.filter(x => Math.abs(x.mid - mid) < 9), said = L.filter(x => !opener.contains(x.e)); cBox = tag(pickBox(boxes(L), 31, 34), "check"); const say = said.filter(x => one(x.n.data) !== "Check").pop();
    if (say) tag(say.e, "say"); check = { ...place(cBox), mid, state: words(said).replace(/^Check\s*:?\s*/, ""), colour: say ? hex(css(say.e, "color")) : "", button: flat(opener), blue: hex(css(opener, "color")), weight: css(opener, "fontWeight"), expanded: opener.getAttribute("aria-expanded"), count: openers.length };
    opener.setAttribute("data-t272-opener", ""); from = mid + 9; }
  if (bar) { const mid = (at(bar).top + at(bar).bottom) / 2, L = inner.filter(x => Math.abs(x.mid - mid) < 12), chips = [...bar.querySelectorAll("button, [role=radio]")].filter(vis); sBox = tag(L.length ? pickBox(boxes(L), 31, 34) : bar, "status");
    status = { ...place(sBox), mid, bar: px(at(bar).width - chips.reduce((s, e) => s + at(e).width, 0)), chips: chips.map(flat), room: chips.map(e => px(at(e).width - textBox(e).width)), marked: chips.filter(e => hex(css(e, "backgroundColor")) === "#1b3a5c").length, count: bars.length };
    if (mid > from) to = Math.min(...L.map(x => x.mid), mid) - 9; }
  // The words as drawn: their own lines of text, cut by every box around them that cuts.
  const inks = L => L.flatMap(x => { const g = document.createRange(); g.selectNodeContents(x.n); let a = -Infinity, b = Infinity, c = -Infinity, d = Infinity;
    for (let p = x.e; p && p !== document.body; p = p.parentElement) { if (clips(p, "X")) { a = Math.max(a, at(p).left); b = Math.min(b, at(p).right); } if (clips(p, "Y")) { c = Math.max(c, at(p).top); d = Math.min(d, at(p).bottom); } }
    return [...g.getClientRects()].map(q => ({ left: Math.max(q.left, a), right: Math.min(q.right, b), top: Math.max(q.top, c), bottom: Math.min(q.bottom, d) })).filter(q => q.right - q.left > 0.5 && q.bottom - q.top > 1); });
  const meet = (A, B) => A.some(a => B.some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2));
  const lined = p => parseFloat(css(p, "borderTopWidth")) > 0 && !!hex(css(p, "borderTopColor"));
  const mine = check && status && to < Infinity ? inner.filter(x => x.mid > from && x.mid < to && !cBox.contains(x.e) && !sBox.contains(x.e)) : [], groups = [];
  // A row begins with its words' own box: words broken into two lines stay one row, a high one.
  for (const x of [...mine].sort((a, b) => a.mid - b.mid)) { const g = groups.find(g => Math.abs(g[0].mid - x.mid) < 8 || g.some(y => y.e === x.e)); if (g) g.push(x); else groups.push([x]); }
  const rows = groups.map((L, i) => { L.sort((a, b) => a.n.compareDocumentPosition(b.n) & 4 ? -1 : 1); const B = boxes(L), e = tag(pickBox(B, 24, 26), "row", i), r = at(e), out = B[B.length - 1];
    const press = L[0].e.closest("summary, [aria-expanded]") || e.querySelector("summary, [aria-expanded]"), isFold = !!press && root.contains(press) && !press.contains(cBox);
    // The head of a fold begins at the line above it, open too: then the box with that line also holds what the fold shows.
    let roof = r.top; if (isFold && !lined(e)) for (let p = e.parentElement; p && p !== root && !p.contains(cBox) && r.top - at(p).top < 1.6; p = p.parentElement) if (lined(p)) { roof = at(p).top; break; }
    const links = [...new Set(L.map(x => x.e.closest("a, button, [role=button], [role=link]")).filter(a => a && a !== press && out.contains(a)))];
    const small = [...out.querySelectorAll("*")].filter(m => { const q = at(m); return seen(m) && q.width >= 8 && q.width <= 22 && q.height >= 8 && q.height <= 22 && !links.some(a => a.contains(m)) && !/[▸▾▶►▼]/.test(m.textContent) && !m.parentElement.closest("svg") && (m.matches("svg, img, [role=img], [aria-label]") || hex(css(m, "backgroundColor")) || /^[!✓✔×✕i]?$/.test(own(m)) && m.title); })[0];
    const S = L.filter(x => !links.some(a => a.contains(x.e)) && !(small && small.contains(x.e)) && one(x.n.data)), first = S[0], titled = first && first.e.closest("[title]"), near = [...out.querySelectorAll("*")].map(x => x.textContent.trim()).find(x => /^(Error|Warning)$/.test(x));
    const cutBox = first && upTo(first.e, out).find(p => clips(p, "X") && p.scrollWidth > p.clientWidth + 1); if (first) tag(first.e, "words", i); links.forEach((a, k) => tag(a, "link", i + "-" + k)); tag(small, "mark", i);
    const arrowed = isFold && (!!arrow(press) || /disclosure|▸|▾/.test(css(press, "listStyleType")) && css(press, "display") === "list-item"); let frame = ""; for (let p = e; p && p !== root && !p.contains(cBox); p = p.parentElement) if (parseFloat(css(p, "borderLeftWidth")) > 0 && hex(css(p, "borderLeftColor"))) frame = hex(css(p, "borderLeftColor"));
    return { ...place(e), top: px(roof), height: px(r.bottom - roof), mid: L[0].mid, text: words(S), title: titled && out.contains(titled) ? titled.title : "", mark: small ? { name: small.getAttribute("aria-label") || small.title || (small.textContent.match(/Error|Warning/) || [near || ""])[0], w: px(at(small).width), h: px(at(small).height), colour: hex(css(small, "color")), ground: hex(css(small, "backgroundColor")), line: parseFloat(css(small, "borderTopWidth")) ? hex(css(small, "borderTopColor")) : "", round: small.matches("svg") || /%/.test(css(small, "borderTopLeftRadius")) || parseFloat(css(small, "borderTopLeftRadius")) >= 7 } : null,
      links: links.map(a => ({ text: flat(a), href: (a.getAttribute("href") || "").replace(location.origin, ""), colour: hex(css(a, "color")), weight: css(a, "fontWeight"), left: px(at(a).left), right: px(at(a).right) })), fold: isFold ? { open: press.matches("summary") ? press.parentElement.open : press.getAttribute("aria-expanded") === "true", arrow: arrowed } : null,
      padded: B.some(p => css(p, "paddingTop") === "3px" && css(p, "paddingLeft") === "5px"), size: first ? css(first.e, "fontSize") : "", ground: ground(e), frame, over: links.filter(a => meet(inks(S), inks(L.filter(x => a.contains(x.e))))).map(flat), cut: !!cutBox, dots: !!cutBox && css(cutBox, "textOverflow") === "ellipsis" }; });
  const RULES = [], OLD = { "#fff8e1": 1, "#e6c229": 1, "#664d03": 1, "#10b981": 1, "#8a1f11": 1, "#fdecea": 1, "#e5a49a": 1 }, old = new Set();
  for (const e of root.querySelectorAll("*")) { const r = at(e), inList = !e.closest("svg"); if (!r.width || !inList) continue; const bg = hex(css(e, "backgroundColor"));
    if (r.width >= 100 && r.height > 0 && r.height <= 1.5 && bg && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) RULES.push({ y: px(r.top), from: px(r.top), to: px(r.bottom), colour: bg }); if (!seen(e)) continue;
    for (const c of [bg, known.get(e) ? hex(css(e, "color")) : "", ...["Top", "Left"].map(k => parseFloat(css(e, "border" + k + "Width")) ? hex(css(e, "border" + k + "Color")) : "")]) if (OLD[c]) old.add(c + " on " + one(e.textContent).slice(0, 30));
    if (r.width < 100) continue; const up = parseFloat(css(e, "borderTopWidth")), low = parseFloat(css(e, "borderBottomWidth")); if (up) RULES.push({ y: px(r.top), from: px(r.top), to: px(r.top + up), colour: hex(css(e, "borderTopColor")) }); if (low) RULES.push({ y: px(r.bottom), from: px(r.bottom - low), to: px(r.bottom), colour: hex(css(e, "borderBottomColor")) }); }
  // Too far right: the page may cut it off without growing, so every box and every text from Check to Funnel status is measured uncut. Left out: what is hidden on purpose, and what is cut with ….
  const past = [], known2 = new Map(), dotted = p => clips(p, "X") && css(p, "textOverflow") === "ellipsis", slides = e => /auto|scroll/.test(css(e, "overflowX")) && e.scrollWidth > e.clientWidth + 1, called = e => one(e.textContent).slice(0, 30) || e.tagName.toLowerCase();
  const off = e => { if (!e || e === document.body) return false; if (!known2.has(e)) { const s = getComputedStyle(e), q = at(e), p = e.parentElement;
    known2.set(e, /inset\((50|100)%/.test(s.clipPath) || s.position === "absolute" && s.clip !== "auto" || clips(e, "X") && (q.width <= 2 || q.height <= 2) || off(p) || !!p && dotted(p)); } return known2.get(e); };
  if (cBox && sBox) { let zone = cBox.parentElement; while (zone && !zone.contains(sBox)) zone = zone.parentElement; zone = zone || document.body; const start = at(cBox).top - 1;
    for (const e of zone.querySelectorAll("*")) { if (!seen(e) || e.parentElement.closest("svg, select") || off(e)) continue; const q = at(e); if (q.top < start) continue;
      const ink = own(e) && !dotted(e) ? textBox(e).right : -Infinity, solid = hex(css(e, "backgroundColor")) || parseFloat(css(e, "borderRightWidth")) && hex(css(e, "borderRightColor")) ? q.right : -Infinity, home = e.closest("[data-t272-row], [data-t272-check], [data-t272-status]");
      if (Math.max(q.right, ink) > innerWidth + 1) past.push(called(e) + " ends " + Math.round(Math.max(q.right, ink) - innerWidth) + " px right of the window"); else if (home && Math.max(ink, solid) > at(home).right + 1) past.push(called(e) + " ends " + Math.round(Math.max(ink, solid) - at(home).right) + " px right of its row");
      if (slides(e)) past.push(called(e) + " scrolls sideways"); }
    for (let p = zone; p; p = p.parentElement) if (slides(p)) past.push("the box around Check and Funnel status scrolls sideways"); }
  const panel = root !== document.body, v = five(), inTabs = e => e.closest("button, a, [role=tab]");
  return { check, status, rows, rules: RULES, past, ink: hex(css(root, "color")), panel, all: leaves.map(x => x.text), below: panel && status ? inner.filter(x => x.mid > status.bottom + 2).map(x => one(x.n.data)) : [],
    cards: leaves.filter(x => root.contains(x.e) && (/^(Activation preflight|Site activation)$/i.test(x.text) || panel && x.text === "Status" && !inTabs(x.e))).map(x => x.text), old: [...old],
    capitals: leaves.filter(x => root.contains(x.e) && (/\b(WARNING|ERROR)S?\b/.test(x.text) || /^(warning|error)s?$/i.test(x.text) && css(x.e, "textTransform") === "uppercase")).map(x => x.text), tabs: v ? v.tabs.map(flat) : [],
    missing: [["Back", /^Back\b/], ["Preview", /^Preview\b/], ["Publish", /^Publish\b/], ["Save", /^Save\b/]].filter(x => !topButton(x[1])).map(x => x[0]), wide: document.documentElement.scrollWidth - innerWidth, window: innerHeight, older: [...document.querySelectorAll("[data-problem-severity], .lg-preflight-block")].filter(vis).length };`;
export async function view(p: Page): Promise<View> { await settle(p); return run<View>(p, `return (() => { const BARS = ${N(BAR)};\n${EYES}\n})()`); }

// ---- LIST against the page of the order
export interface WantFold { text: string; ids?: Fold["ids"]; passes?: boolean; open?: boolean }
/** open: LIST is there. fix "?": any address but the funnel's own (`own`). */
export interface WantList { check?: string; open: boolean; lines?: Line[]; folds?: WantFold[]; own?: string; blocked?: boolean }
export const passed = (open?: boolean): WantFold => ({ text: PASSED, passes: true, open });
export const isOpen = (v: View) => v.check?.expanded === "true" && v.rows.length > 0;
/** The lines, and for each fold what stands under it. */
export function parts(v: View): { lines: Row[]; folds: Array<{ row: Row; under: Row[] }> } {
  const lines: Row[] = [], folds: Array<{ row: Row; under: Row[] }> = [];
  for (const x of v.rows) if (x.fold) folds.push({ row: x, under: [] }); else if (folds.length) folds.at(-1)!.under.push(x); else lines.push(x);
  return { lines, folds };
}
const few = (L: string[], n = 4) => L.slice(0, n).join("; ") + (L.length > n ? `; and ${L.length - n} more` : "");
export function listFaults(v: View, want: WantList): string[] {
  const bad: string[] = []; if (!v.check) return ["there is no row Check with Open check ›"]; if (!v.status) return ["there is no row Funnel status"];
  if (want.check !== undefined && v.check.state !== want.check) bad.push(`Check says ${N(v.check.state)} instead of ${N(want.check)}`);
  const talk = v.all.filter(x => /preflight/i.test(x) || /\ball\b[^.]*\bpass/i.test(x)); if (talk.length) bad.push("words that must stand nowhere: " + N(few(talk)));
  if (v.check.expanded !== String(want.open)) bad.push(`aria-expanded is ${v.check.expanded} instead of ${want.open}`);
  if (!want.open) { if (v.rows.length) bad.push(`LIST is open although it must be closed: ${v.rows.length} lines, ${N(v.rows[0]!.text.slice(0, 50))}`); return bad; }
  if (!v.rows.length) { bad.push("LIST is missing: nothing stands between Check and Funnel status"); return bad; }
  const { lines, folds } = parts(v), wanted = want.lines ?? [], texts = wanted.length ? wanted.map(l => l.text) : [NOTHING];
  if (N(lines.map(l => l.text)) !== N(texts)) {
    const now = lines.map(l => l.text), gone = texts.filter(x => !now.includes(x)), more = now.filter(x => !texts.includes(x));
    if (gone.length) bad.push("a line is missing: " + few(gone)); if (more.length) bad.push(`${more.length} lines too many: ` + few(more.map(x => x.slice(0, 90)))); if (!gone.length && !more.length) bad.push(new Set(now).size < now.length ? "a line stands twice: " + few(now.filter((x, i) => now.indexOf(x) !== i)) : "the order is " + N(now));
  }
  for (const text of texts) { const n = v.all.filter(x => x === text).length; if (n > 1) bad.push(`said ${n} times on the page: ${text}`); }
  for (const l of wanted) {
    const x = lines.find(y => y.text === l.text); if (!x) continue;
    if (x.title !== l.text) bad.push(`the title of ${N(l.text)} is ${N(x.title)}`);
    if (x.mark?.name !== l.level) bad.push(`the mark of ${N(l.text)} is ${N(x.mark?.name ?? "none")} instead of ${l.level}`);
    const now = x.links.map(a => [a.text, a.href]), right = [...(l.fix ? [["Fix ›", l.fix]] : []), ...(l.offer ? [["Offer ›", l.offer]] : [])];
    if (l.fix === "?") { if (x.links.some(a => a.href.split("?")[0] === want.own)) bad.push(`${N(l.text)} has a Fix › to its own page`); }
    else if (N(now) !== N(right)) bad.push(`the links of ${N(l.text)} are ${N(now)} instead of ${N(right)}`);
  }
  const F = want.folds ?? []; if (N(folds.map(f => f.row.text)) !== N(F.map(f => f.text))) bad.push(`the folds are ${N(folds.map(f => f.row.text))} instead of ${N(F.map(f => f.text))}`);
  for (const f of F) {
    const x = folds.find(y => y.row.text === f.text); if (!x || f.open === undefined) continue; const under = x.under.map(y => y.text), many: string[] = [];
    if (x.row.fold!.open !== f.open || !!under.length !== f.open) bad.push(`the fold ${f.text} is ${x.row.fold!.open ? "open" : "closed"} with ${under.length} lines, it must be ${f.open ? "open" : "closed"}`);
    if (!f.open) continue;
    if (f.passes) { const all = under.join(" · "); for (const s of PASSES) { const n = all.split(s).length - 1; if (n !== 1) many.push(`${s} stands ${n} times`); } }
    if (f.ids) { if (under.length !== f.ids.length) many.push(`${under.length} lines instead of ${f.ids.length}`);
      for (const id of f.ids) { const hit = x.under.filter(y => y.text === id.text); if (hit.length !== 1) many.push(`${id.text.slice(0, 24)} stands ${hit.length} times`); else if (N(hit[0]!.links.map(a => [a.text, a.href])) !== N([["Fix ›", id.fix]])) many.push(`${id.text.slice(0, 24)} leads to ${N(hit[0]!.links)}`); else if (hit[0]!.cut && hit[0]!.title !== id.text) many.push(`${id.text.slice(0, 24)} is cut and its title isn't whole`); } }
    if (many.length) bad.push(`in the fold ${f.text}: ${few(many)}`);
  }
  if (want.blocked && [v.check.state, ...v.rows.map(r => r.text)].some(x => /pass/i.test(x))) bad.push("a word of passing in blocked");
  const high = v.rows.filter(r => r.height < 23.5 || r.height > 26.5); if (high.length) bad.push(`${high.length} rows aren't one line high: ${few(high.map(r => `${r.height} px, ${r.text.slice(0, 40)}`), 3)}`);
  return bad;
}
/** The one line a step prints, and its faults kept for the end of the case. */
export function say(place: string, width: number, step: string, v: View, over: string[], sent: string, west: string, bad: string[]): void {
  const { lines, folds } = parts(v), brief = (s: string) => s.split(" ").slice(0, 4).join(" ");
  process.stdout.write(`T272 | ${[place, width, step, v.check?.state ?? "no Check", `${v.rows.length ? "open" : "closed"} (aria-expanded ${v.check?.expanded ?? "none"}, ${v.rows.length} rows drawn)`, `${lines.length} lines: ${few(lines.map(l => brief(l.text)), 10)}`,
    folds.map(f => `${f.row.text} ${f.row.fold!.open ? "open" : "closed"} ${f.under.length}`).join(", ") || "no folds", "OVER " + N(over), sent || "nothing sent", west, bad.length ? "WRONG: " + few(bad, 8).slice(0, 1500) : "ok"].join(" | ")}\n`);
}

// ---- THE DESIGN
export type Finding = { rule: Rule; says: string };
/** Status closed, opened, or with errors. */
export function design(v: View, want: WantList, over: string[], refused: boolean): Finding[] {
  const out: Finding[] = [], f = (rule: Rule, says: string) => { out.push({ rule, says }); }, c = v.check, s = v.status, phone: Rule = "Phone and computer";
  if (v.tabs.join() !== "Screens,Look,Logic,Data,Launch") f("Funnel editor", "the tabs are " + v.tabs.join(", ")); if (v.missing.length) f("Funnel editor", "not there above the tabs: " + v.missing.join(", "));
  if (v.wide > 1) f(phone, `the page is ${v.wide} px wider than the window`); if (v.past.length) f(phone, few(v.past, 3)); if (v.cards.length) f("One place", "emptied cards stand there: " + v.cards.join(", "));
  if (refused && N(over) !== N([REFUSED])) f("Words", `over the tabs stands ${N(over)} instead of ${N(REFUSED)}`);
  if (v.old.length) f("Look", "old colours: " + few(v.old)); if (v.capitals.length) f("Words", "in capitals: " + few(v.capitals));
  if (!c || !s) { f("Controls", `${c ? "" : "no row Check with Open check ›; "}${s ? "" : "no bar Funnel status"}`); return out; }
  for (const x of listFaults(v, want)) f(/twice|times on/.test(x) ? "One place" : /high/.test(x) ? phone : /although|aria-expanded|must be closed/.test(x) ? "Minimal" : /links|leads|Fix ›/.test(x) ? "Controls" : /Check says|mark of|title of/.test(x) ? "Clear" : "Words", x);
  if (c.count !== 1 || s.count !== 1) f("One place", `Open check stands ${c.count} times, Funnel status ${s.count} times`);
  if (s.chips.join() !== "Draft,Active,Archived" || s.marked !== 1) f("Controls", `the bar holds ${s.chips.join(", ")}, ${s.marked} marked`);
  if (c.button !== "Open check ›") f("Controls", `the button says ${N(c.button)}`); if (c.blue !== "#2a5d93" || c.weight !== "600") f("Look", `Open check › is ${c.blue} ${c.weight}`);
  const red = /^Blocked/.test(c.state); if (red ? c.colour !== "#c0392b" : !["#1a1f36", "#6b7486", v.ink].includes(c.colour)) f("Look", `${c.state} is ${c.colour}`);
  for (const [n, r] of [["Check", c], ["Funnel status", s]] as const) { if (n !== "Check" && (r.height < 31.5 || r.height > 33.5)) f(phone, `the row ${n} is ${r.height} px high instead of 32`); if (r.right - r.left > 661) f("Look", `the row ${n} is ${Math.round(r.right - r.left)} px wide, at most 660`); }
  // Check ends with the one line under it, whether the line is its own or that of what follows.
  const next = v.rows[0]?.mid ?? s.mid, under = v.rules.filter(x => x.colour === "#eef1f6" && x.from > c.mid && x.to < next).sort((a, b) => a.from - b.from).filter((x, i, L) => !i || x.from - L[i - 1]!.from > 0.6), tall = under.length ? Math.round((under.at(-1)!.to - c.top) * 10) / 10 : c.height;
  if (under.length !== 1) f(phone, `the row Check is ${c.height} px high with ${under.length} lines under it instead of one`); else if (tall < 31.5 || tall > 33.5) f(phone, `the row Check is ${tall} px high instead of 32`);
  if (s.bar > 12 || s.room.some(x => x > 32)) f("Look", `the bar is wider than its three words: ${s.bar} px beside them, room in them ${s.room.join(", ")}`);
  if (s.mid < c.mid) f(phone, "Funnel status stands above Check"); if (s.bottom > v.window) f("Minimal", `Funnel status ends ${Math.round(s.bottom - v.window)} px under the window without scrolling`);
  if (v.below.length) f("Minimal", "below Funnel status stands " + few(v.below));
  const lines = (a: number, b: number) => new Set(v.rules.filter(x => x.colour === "#eef1f6" && x.y > a && x.y <= b).map(x => x.y)).size, mids = [c.mid, ...v.rows.map(r => r.mid)];
  if (!v.rows.length && lines(c.mid, s.mid) !== 1) f("Look", `${lines(c.mid, s.mid)} lines #EEF1F6 between Check and Funnel status`); if (!lines(s.mid, s.bottom + 3)) f("Look", "no line #EEF1F6 under Funnel status");
  v.rows.forEach((r, i) => {
    const n = r.text.slice(0, 40), k = lines(mids[i]!, r.mid), m = r.mark, end = r.links.at(-1), next = v.rows[i + 1]; if (k !== 1) f("Look", `${k} lines #EEF1F6 above ${n}`);
    if (r.size !== "11.5px") f("Look", `${n} has ${r.size}`); if (!r.padded) f("Look", `${n} hasn't 3 x 5 inside`); if (r.ground !== "#ffffff") f("Look", `${n} stands on ${r.ground}`); if (r.frame) f("Look", `a frame ${r.frame} round ${n}`);
    if (Math.abs(r.left - c.left) > 6 || r.right - r.left > 661) f("Look", `${n} goes from ${r.left} to ${r.right}, Check from ${c.left} to ${c.right}`);
    if (next && next.top - r.bottom > 3) f(phone, `${Math.round(next.top - r.bottom)} px of nothing under ${n}`);
    if (r.cut && (!r.dots || !r.title)) f(phone, `${n} is cut without … or without its title`); if (r.fold && !r.fold.arrow) f("Controls", `the fold ${n} has no ▸`);
    if (m) { const paint = `${m.colour} on ${m.ground || "nothing"}`; if (Math.abs(m.w - 14) > 0.6 || Math.abs(m.h - 14) > 0.6 || !m.round) f("Look", `the mark of ${n} is ${m.w} x ${m.h}${m.round ? "" : ", not round"}`);
      if (m.name === "Warning" && paint !== "#8a5a00 on #fbf1dc" || r.text === PASSED && paint !== "#1f8a5b on #e3f4ec" || m.name === "Error" && ![m.colour, m.ground, m.line].includes("#c0392b")) f("Look", `the mark of ${n} is ${paint}`); }
    if (r.text === PASSED && !m) f("Look", "8 passed has no mark");
    for (const a of r.links) if (a.colour !== "#2a5d93" || a.weight !== "600") f("Look", `${a.text} of ${n} is ${a.colour} ${a.weight}`);
    if (end && r.right - end.right > 9) f(phone, `${end.text} of ${n} isn't at the right: ${end.right} of ${r.right}`); if (r.over.length) f(phone, `the words of ${n} lie over ${r.over.join(", ")}`);
  });
  return out;
}
/** Live funnel: judged is only that LIST and the emptied cards are gone. */
export function gone(v: View): Finding[] {
  // The question names the findings in its own words: with it open, only the words that LIST alone has are looked for.
  const asks = v.all.includes("Publish anyway"), list = v.all.filter(x => [NOTHING, PASSED].includes(x) || /^Open check/.test(x) || !asks && x === LANDER); if (!asks && v.older) list.push(`${v.older} findings`);
  return [...(list.length ? [{ rule: "One place" as const, says: "LIST stands here: " + few(list) }] : []), ...(v.cards.length ? [{ rule: "Minimal" as const, says: "emptied cards stand here: " + v.cards.join(", ") }] : [])];
}

// ---- PLANTING. q(kind, i): what the last look marked; words(e, t): other words in e.
const TOOLS = `const q = (k, i) => { const e = document.querySelector("[data-t272-" + k + (i === undefined ? "" : '="' + i + '"') + "]"); if (!e) throw new Error("nothing there to break: " + k + " " + i); return e; };
  const attr = (e, k, v) => { const was = e.getAttribute(k); v === null ? e.removeAttribute(k) : e.setAttribute(k, v); UNDO.push(() => was === null ? e.removeAttribute(k) : e.setAttribute(k, was)); };
  const reword = (e, t) => { const n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.trim()), was = n.data; n.data = t; UNDO.push(() => { n.data = was; }); };
  const more = (after, t, css) => { const e = make("div", css || "box-sizing:border-box;height:25px;padding:3px 5px;font-size:11.5px", t); after.after(e); UNDO.push(() => e.remove()); return e; };
  const uncut = e => { for (let p = e.parentElement, end = e.closest("[data-t272-row]"); p && p !== end; p = p.parentElement) if (clips(p, "X") || clips(p, "Y")) put(p, { overflow: "visible" }); };
  const slide = (e, x) => { uncut(e); put(e, { ...(css(e, "display") === "inline" ? { display: "inline-block" } : {}), transform: "translateX(" + x + "px)" }); };`;
export async function planted<T>(p: Page, code: string, look: (v: View) => T): Promise<T | string> {
  await view(p); try { return await plant(p, TOOLS + code, async () => look(await view(p))); } catch (e) { await run(p, "return undo()"); return "could not be planted: " + String(e).split("\n")[0]; }
}
export type Fault = [Rule, string, string];
const CHECK_FAULTS: Fault[] = [
  ["Phone and computer", "no line under Check", `const y = at(q("check")).bottom; let n = 0; for (const e of root.querySelectorAll("*")) { const r = at(e); if (r.width < 100) continue; for (const [k, v] of [["Top", r.top], ["Bottom", r.bottom]]) if (Math.abs(v - y) < 2.1 && parseFloat(css(e, "border" + k + "Width")) && hex(css(e, "border" + k + "Color")) === "#eef1f6") { put(e, { ["border-" + k.toLowerCase() + "-width"]: "0" }); n++; } if (r.height > 0 && r.height <= 1.5 && Math.abs(r.top - y) < 2.1) { put(e, { background: "none" }); n++; } } if (!n) throw new Error("no line there")`],
  ["Phone and computer", "two lines under Check", `const c = q("check"), r = at(c), e = make("div", "position:fixed;height:1px;background:#eef1f6;left:" + r.left + "px;top:" + (r.bottom - 4) + "px;width:" + Math.min(640, innerWidth - 2 * r.left) + "px", ""); c.parentElement.append(e); UNDO.push(() => e.remove())`],
];
export const STATUS_FAULTS: Fault[] = [
  ["Funnel editor", "the tab Logic hidden", `put(five().tabs[2], { display: "none" })`], ["One place", "the head of an emptied card", `more(q("status"), "Site activation")`],
  ["Words", "the word preflight", `more(q("status"), "Preflight")`], ["Controls", "every state painted as marked", `for (const n of ["Draft", "Active", "Archived"]) put(chip(n), { "background-color": "#1b3a5c" })`],
  ["Look", "the state in green", `put(q("say"), { color: "#10b981" })`], ["Look", "the row Check 900 px wide", `put(q("check"), { width: "900px", "min-width": "900px", "max-width": "none" })`], ["Minimal", "the bar 3000 px further down", `by(q("bar"), 0, 3000)`],
  ["Clear", "Check says something else", `reword(q("say"), "All good")`], ["Phone and computer", "the row Check 60 px high", `put(q("check"), { height: "60px", "max-height": "none" })`], ["Phone and computer", "a line wider than the window", `more(q("status"), "x", "width:2400px;height:9px")`],
  ...CHECK_FAULTS,
];
export const LIST_FAULTS: Fault[] = [
  STATUS_FAULTS[0]!, ["One place", "the first line twice", `twin(q("row", 0))`], ["Words", "a paragraph among the lines", `more(q("row", 0), "Cannot activate this funnel, fix the blocking issues that are listed right here first")`], ["Words", "WARNING in capitals", `more(q("row", 0), "WARNING")`],
  ["Controls", "a button of another kind in a line", `const b = make("button", "margin-left:auto", "Repair"); q("words", 0).after(b); UNDO.push(() => b.remove())`],
  ["Look", "a yellow ground", `put(q("row", 0), { "background-color": "#fff8e1" })`], ["Look", "words of 14 px", `put(q("words", 0), { "font-size": "14px" })`], ["Look", "a mark of 20 px", `put(q("mark", 0), { width: "20px", height: "20px", "min-width": "20px", "max-width": "none", "max-height": "none" })`],
  ["Look", "a red frame round a line", `put(q("row", 0), { border: "1px solid #c0392b" })`], ["Look", "the lines between the rows in grey", `for (const e of root.querySelectorAll("*")) for (const k of ["Top", "Bottom"]) if (hex(css(e, "border" + k + "Color")) === "#eef1f6") put(e, { ["border-" + k.toLowerCase() + "-color"]: "#999999" })`],
  ["Minimal", "the bar 3000 px further down", `by(q("bar"), 0, 3000)`], ["Clear", "a title that says something else", `const e = q("words", 0).closest("[title]"); if (!e) throw new Error("no title there"); attr(e, "title", "Something else")`],
  ["Phone and computer", "a line in two rows", `put(q("row", 0), { height: "50px", "max-height": "none" })`],
  ["Phone and computer", "the row Check 60 px high", `put(q("check"), { height: "60px", "max-height": "none" })`], ...CHECK_FAULTS,
];
export const FIX_FAULTS: Fault[] = [["Look", "Fix › in grey", `put(q("link", "0-0"), { color: "#999999" })`], ["Phone and computer", "the words over Fix ›", `slide(q("link", "0-0"), -(at(q("link", "0-0")).left - at(q("words", 0)).left - 20))`],
  ["Phone and computer", "words that run under Fix ›", `const e = q("words", 0), w = at(e).width + "px"; uncut(e); put(e, { display: "block", overflow: "visible", "white-space": "nowrap", flex: "none", width: w, "min-width": w, "max-width": w }); let s = "words that run on"; reword(e, s); const n = [...e.childNodes].find(x => x.nodeType === 3), to = at(q("link", "0-0")).left + 12; for (let i = 0; i < 400 && textBox(e).right < to; i++) n.data = s += i % 5 ? "n" : " ";`],
  ["Phone and computer", "Fix › past the end of its row", `slide(q("link", "3-0"), 9)`],
  ["Phone and computer", "the head of an open fold in two lines", `const h = [...document.querySelectorAll("[data-t272-words]")].map(e => e.closest("summary, [aria-expanded]")).find(Boolean); if (!h) throw new Error("no fold there"); h.click(); UNDO.push(() => h.click()); put(h, { height: "40px", "max-height": "none" })`]];
export const GONE_FAULTS: Fault[] = [["One place", "a line of LIST", `add(make("div", "height:20px", ${N(NOTHING)}))`], ["Minimal", "an emptied card", `add(make("div", "height:20px", "Activation preflight"))`]];

/** Where the page has no LIST of its own: a right one of the test, so that every check is proven there too. Taken out by takeOut(). */
export async function standIn(p: Page, lines: Line[], folds: Fold[], state: string): Promise<void> {
  await view(p); await run(p, `return (() => { ${TOOLS} const c = q("check"), s = q("status"), o = document.querySelector("[data-t272-opener]"), KEEP = window.__t272 = []; const keep = (e, k, v) => { const was = e.getAttribute(k); e.setAttribute(k, v); KEEP.push(() => was === null ? e.removeAttribute(k) : e.setAttribute(k, was)); };
    const L = ${N(lines)}, F = ${N(folds)}, box = make("div", "background:#fff;width:" + at(c).width + "px;font:11.5px/18px Inter;color:#1a1f36"), row = "display:flex;gap:6px;box-sizing:border-box;height:25px;padding:3px 5px;border-top:1px solid #eef1f6;list-style:none", cut = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    const fix = (e, t, href) => { if (!href) return; const a = make("a", "color:#2a5d93;font-weight:600;white-space:nowrap", t); a.setAttribute("href", href); let b = e.querySelector("[data-links]"); if (!b) { b = make("span", "flex:none;display:flex;gap:6px;overflow:hidden"); b.setAttribute("data-links", ""); e.append(b); } b.append(a); }, words = (e, t) => { const x = make("span", cut, t); x.title = t; e.append(x); };
    for (const l of L) { const e = make("div", row), m = make("span", "flex:none;width:14px;height:14px;line-height:14px;text-align:center;border-radius:50%;" + (l.level === "Error" ? "color:#c0392b;background:#fff" : "color:#8a5a00;background:#fbf1dc"), "!"); m.setAttribute("aria-label", l.level); e.append(m); words(e, l.text); fix(e, "Fix ›", l.fix); fix(e, "Offer ›", l.offer); box.append(e); }
    for (const f of F) { const d = make("details", "border-top:1px solid #eef1f6"), h = make("summary", row + ";height:24px;border-top:0"), a = make("span", "", "▸"); h.append(a); words(h, f.text); d.append(h); for (const id of f.ids) { const e = make("div", row); words(e, id.text); fix(e, "Fix ›", id.fix); d.append(e); } box.append(d); }
    for (let e = c.nextElementSibling; e && !e.contains(s); e = e.nextElementSibling) keep(e, "style", "display:none");
    keep(c, "style", (c.getAttribute("style") || "") + ";border-bottom:0 !important"); c.after(box); KEEP.push(() => box.remove()); if (o) keep(o, "aria-expanded", "true"); const say = q("say"), was = say.textContent; say.textContent = ${N(state)}; KEEP.push(() => { say.textContent = was; }); return true; })()`);
}
export const takeOut = (p: Page) => p.evaluate("(() => { for (const f of (window.__t272 || []).reverse()) f(); window.__t272 = []; })()");
