// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T342.3, the pieces: Status with the check open, read by its own eyes: the finished reader (dyn-t272) knows the link only as 'Open check ›'.
import { settle } from "./dyn-t249";
import { save, tab, toSites, words } from "./dyn-t234-rig";
import { toStatus } from "./dyn-t260";
import { refuseOnce, setState } from "./dyn-t272-kinds";
import { trial } from "./dyn-t284";
import { say } from "./dyn-t342-a";

const N = JSON.stringify;
export const WARN = "rgb(138, 90, 0)", RED = "rgb(192, 57, 43)", INK = "rgb(26, 31, 54)", OPENS = "Open check ›", CLOSES = "Close check", TODAY = "The auction is not set up right", NOT = "Not published. Fix the errors below.";
export const launch = (screen, name, width, run) => trial(`T342 ${name}`, width, async r => { const t = { screen, name, width, wrong: r.faults, r: r.r, p: r.r.page, t284: r }; await run(t); });
export const step = (t, label, wanted, saw, bad) => say(t, label, wanted, typeof saw === "string" ? saw : N(saw).slice(0, 700), bad);

/** Everything between 'Check' and 'Funnel status', row by row, and the refusal beside the Save on top. */
export const read = async p => { await settle(p); return p.evaluate(`(() => {
  const one = t => (t || "").replace(/\\s+/g, " ").trim(), at = e => e.getBoundingClientRect(), css = getComputedStyle, seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && at(e).width > 1 && at(e).height > 1;
  const own = e => one([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), all = [...document.querySelectorAll("body *")].filter(e => !e.closest("script, style, option") && seen(e)), px = v => Math.round(v * 10) / 10;
  const head = all.filter(e => own(e) === "Check").pop(), foot = all.filter(e => own(e) === "Funnel status").pop(), link = all.filter(e => /^(Open check ›|Close check)$/.test(one(e.innerText))).pop(), press = link && (link.closest("button, a, summary, [role=button]") || link), GLYPH = /^[▸▾▶►▼▴▲›⌄˅]$/;
  const out = { toggle: link ? { text: one(link.innerText), expanded: press.getAttribute("aria-expanded"), right: px(at(link).right), focus: press === document.activeElement } : null, state: null, rows: [], refusal: null, wide: document.documentElement.scrollWidth - innerWidth };
  if (head) { const m = (at(head).top + at(head).bottom) / 2, s = all.find(e => /^(Ready|Blocked)\\b/.test(own(e)) && Math.abs((at(e).top + at(e).bottom) / 2 - m) < 12); if (s) out.state = { text: one(s.innerText), colour: css(s).color }; }
  if (head && foot) { const from = Math.max(at(head).bottom, press ? at(press).bottom : 0) - 4, to = at(foot).top + 2, small = e => at(e).width >= 6 && at(e).width <= 22 && at(e).height >= 6 && at(e).height <= 22;
    const L = all.filter(e => own(e) && !e.closest("svg")).map(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { e, r, mid: (r.top + r.bottom) / 2 }; }).filter(x => x.mid > from && x.mid < to && x.r.width > 0), G = [];
    for (const x of L) { const g = G.find(g => Math.abs(g.mid - x.mid) < 7); g ? g.L.push(x) : G.push({ mid: x.mid, L: [x] }); }
    for (const g of G.sort((a, b) => a.mid - b.mid)) { const isLink = x => /^(Fix|Offer) ›$/.test(one((x.e.closest("a, button") || x.e).innerText)), W = g.L.filter(x => !isLink(x) && !(small(x.e) && one(x.e.innerText).length <= 1) && !GLYPH.test(own(x.e))); if (!W.length) continue;
      const w = W[0], end = Math.max(...W.map(x => x.r.right)), h = w.e.closest("summary, [aria-expanded]"), fold = !!h && h !== press, near = all.filter(e => small(e) && Math.abs((at(e).top + at(e).bottom) / 2 - g.mid) < 9 && !e.parentElement.closest("svg") && !e.closest("a"));
      const left = near.find(e => at(e).right <= w.r.left + 1 && !GLYPH.test(one(e.textContent))), arrows = [];
      if (fold) { for (const e of near) if (GLYPH.test(one(e.textContent)) || e.matches("svg") && at(e).left >= end) arrows.push({ left: px(at(e).left), right: px(at(e).right) });
        for (const x of [h, ...h.querySelectorAll("*")]) for (const k of ["::before", "::after"]) { const c = css(x, k), t = c.content.replace(/["']/g, ""); if (c.content !== "none" && c.content !== "normal" && (GLYPH.test(one(t)) || !t && c.transform !== "none")) arrows.push({ left: px(k === "::after" ? at(x).right : at(x).left), right: px(k === "::after" ? at(x).right : at(x).left), pseudo: k }); }
        if (css(h).display === "list-item" && css(h).listStyleType.startsWith("disclosure")) arrows.push({ left: px(at(h).left), right: px(at(h).left), pseudo: "marker" }); }
      const links = [...new Set(g.L.filter(isLink).map(x => x.e.closest("a, button") || x.e))];
      out.rows.push({ text: one(W.map(x => own(x.e)).join(" ")), colour: css(w.e).color, left: px(w.r.left), end: px(end), top: px(g.mid), size: css(w.e).fontSize, fold, open: fold ? (h.getAttribute("aria-expanded") ?? String(!!h.closest("details")?.open)) : null,
        mark: left ? { x: px((at(left).left + at(left).right) / 2), says: left.getAttribute("aria-label") || left.title || one(left.textContent) } : null, arrows, links: links.map(a => ({ text: one(a.innerText), href: a.getAttribute("href") || "", right: px(at(a).right) })) }); } }
  const no = all.find(e => own(e) === ${N(NOT)}), save = all.filter(e => e.matches("button") && /^Saved?$/.test(one(e.innerText))).sort((a, b) => at(a).top - at(b).top)[0];
  if (no) { const g = document.createRange(); g.selectNodeContents(no); const r = g.getBoundingClientRect(), s = save && at(save); out.refusal = { left: px(r.left), right: px(r.right), top: px(r.top), bottom: px(r.bottom), colour: css(no).color, cut: no.scrollWidth > no.clientWidth + 1 && no.clientWidth > 0, save: s ? { left: px(s.left), top: px(s.top), bottom: px(s.bottom) } : null }; }
  return out; })()`); };
export const pressCheck = async p => { await p.locator("button, a, summary, [role=button]").filter({ visible: true, hasText: /^\s*(Open check ›|Close check)\s*$/ }).last().click(); await settle(p); };
export const foldHead = (p, text) => p.locator("summary, [aria-expanded]").filter({ visible: true, hasText: text }).last();

/* ---------- the three states ---------- */
export async function warned(t) { setState(t.r, "warned"); await t.r.reload(); await toStatus(t); }
/** West's Save is answered with every kind of finding (dyn-t272-kinds). */
export async function errors(t, own) { await toSites(t.p); const { set } = await import("./dyn-t234-rig"); await set(t.p, "West", { on: true, address: "west1" }); const used = refuseOnce(t.r, own); await save(t.r, "West", { once: true }); if (!used.used()) throw new Error("SET-UP: West's Save was not refused"); await toStatus(t); if ((await read(t.p)).toggle?.text !== CLOSES && !(await read(t.p)).rows.length) await pressCheck(t.p); }
export const versions = t => t.r.w.kit.database.prepare("SELECT v.id, v.public_id, v.variant_label AS label, v.auction_id, f.public_id AS funnel, f.funnel_name AS name FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id ORDER BY v.id").all();
/** The version names an auction whose row is gone. `second`: a second version B of the same funnel is the broken one. */
export async function broken(t, second) {
  const db = t.r.w.kit.database; db.exec("PRAGMA foreign_keys = OFF"); let v = versions(t)[0];
  if (second) { const all = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id = ?").get(v.id); delete all.id; Object.assign(all, { public_id: "lgn_t342b", variant_label: "B", is_control: 0 }); const k = Object.keys(all); db.prepare(`INSERT INTO leadgen_funnel_variants (${k.join()}) VALUES (${k.map(() => "?").join()})`).run(...k.map(x => all[x])); v = versions(t).find(x => x.public_id === "lgn_t342b"); }
  db.prepare("UPDATE leadgen_funnel_variants SET auction_id = 987654 WHERE id = ?").run(v.id); return v;
}
/** A real publish: the server itself refuses it. */
export async function publish(t) { await t.r.reload(); await toSites(t.p); const { set } = await import("./dyn-t234-rig"); await set(t.p, "West", { on: true, address: "west1" }); await save(t.r, "West", { once: true }); await toStatus(t); if (!(await read(t.p)).rows.length) await pressCheck(t.p); return t.r.stored("West").on; }

/* ---------- the rules of the page ---------- */
/** Marks in one column, a warning in its colour, the arrow at the end where 'Fix ›' ends. `warnings`: the texts that are warnings. */
export function rowFaults(v, isWarning) {
  const out = [], f = (rule, says) => out.push({ rule, says }), marks = v.rows.filter(r => r.mark), col = marks[0]?.mark.x, fix = v.rows.flatMap(r => r.links).map(l => l.right), end = fix.length ? Math.max(...fix) : v.toggle?.right;
  for (const r of v.rows) { if (!r.mark) f("Look", `${N(r.text)} has no mark`); else if (Math.abs(r.mark.x - col) > 1) f("Look", `the mark of ${N(r.text)} at ${r.mark.x} instead of ${col}`);
    if (isWarning(r) && r.colour !== WARN) f("Look", `${N(r.text)} is a warning in ${r.colour} instead of ${WARN}`);
    if (Math.abs(r.left - v.rows[0].left) > 1) f("Look", `the words of ${N(r.text)} start at ${r.left} instead of ${v.rows[0].left}`);
    if (r.fold) { if (r.arrows.length !== 1) f("Controls", `${N(r.text)} has ${r.arrows.length} arrows`); const a = r.arrows[0]; if (a && (a.left < r.end || Math.abs(a.right - end) > 8)) f("Controls", `the arrow of ${N(r.text)} ends at ${a.right} instead of at the end of the row, ${end}`); } }
  if (v.state && /warning/.test(v.state.text) && v.state.colour !== WARN) f("Look", `${N(v.state.text)} in ${v.state.colour} instead of ${WARN}`);
  if (v.wide > 1) f("Phone and computer", `the page is ${v.wide} px wider than the window`); if (!v.toggle) f("Controls", "no link of the check"); else if (v.rows.length && v.toggle.text !== CLOSES) f("Words", `the open check says ${N(v.toggle.text)} instead of ${N(CLOSES)}`);
  return out;
}
export function refusalFaults(v, width) { const r = v.refusal, out = [], f = (rule, says) => out.push({ rule, says }); if (!r || !r.save) { f("Clear", `${N(NOT)} or the Save on top isn't there`); return out; }
  const beside = r.top < r.save.bottom && r.bottom > r.save.top; if (width >= 1280 ? !beside || r.right > r.save.left : beside) f("Look", `the refusal at ${r.top}–${r.bottom}, Save at ${r.save.top}–${r.save.bottom}: ${width >= 1280 ? "not beside it" : "not in a row of its own"}`);
  if (r.cut || r.right > width) f("Phone and computer", "the refusal is cut"); if (r.colour !== RED) f("Look", "the refusal in " + r.colour); return out; }
