// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T342.1 and T342.3, the pieces. Written from the page of the order and the manager's decisions alone, before any product code was read.
// The world, the wire, the presses and the lines of Offer rules come from ./dyn-t249, ./dyn-t305 and ./dyn-t324, unchanged.
import { expect } from "vitest";
import { LINE, LONG, look, row, settle, until, withEvidence, world } from "./dyn-t249";
import { kept } from "./dyn-t262";
import { REFUSED, UNSURE, check, foreign, spots } from "./dyn-t305";
import { calm, focus, press, room, stored } from "./dyn-t324";

export { LINE, LONG };
const N = JSON.stringify;
export const SHORT = "Changed in another window. Reload, then try again.", RENTERS = "No renters";

export function say(t, step, wanted, saw, bad) {
  process.stdout.write(`T342 | ${t.screen} | ${t.name} ${t.width} | ${step} | wanted ${wanted} | saw ${saw} | ${bad.length ? "WRONG: " + bad.join(" || ") : "ok"}\n`.slice(0, 1400));
  t.wrong.push(...bad.map(b => `${step}: ${b}`));
}
export async function rules(name, width, run) {
  const w = await world({ full: true }), t = { screen: "offer-rules", name, width, wrong: [], w, long: LONG }; let failed;
  try { t.o = await room(w, width); t.p = t.o.p; await withEvidence(t.p, `t342-${name.replace(/\W+/g, "-")}-${width}`, () => run(t)); }
  catch (e) { failed = e; } finally { await w.close(); }
  if (failed) say(t, "ended", "the end of the case", String(failed).slice(0, 500), ["ended early: " + String(failed).slice(0, 700)]);
  expect(t.wrong, `${name} at ${width}`).toEqual([]);
}
/* ---------- the second window: the set-up's own send, without If-Match ---------- */
const at = (w, name) => { const r = w.s.db.prepare("SELECT r.public_id AS r, v.public_id AS v FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.rule_name = ?").get(name); check(r, "SET-UP: the rule " + name, r); return `/variants/${r.v}/rules/${r.r}`; };
export const elsewhere = async (w, name, change) => { const path = at(w, name); await w.s.send("PATCH", path, change); };
export const deletedElsewhere = async (w, name) => { const path = at(w, name); await w.s.send("DELETE", path, {}); check(!kept(w).some(r => r.rule_name === name), "SET-UP: deleted in the second window", name); };
/** Everything that is stored about the rules, whole: 'nothing is stored' means not one letter of it moved. */
export const whole = w => N(w.rules());

/* ---------- the line ---------- */
/** Where the line stands: under which row (gap, rows between), or above the list; its look. */
export const place = (p, line) => p.evaluate(`(() => { const clean = t => (t || "").replace(/\\s+/g, " ").trim(), seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")), all = [...document.querySelectorAll("body *")].filter(e => !e.closest("option, script, style") && own(e) === ${N(line)} && seen(e));
  const rows = [...document.querySelectorAll("[data-frr-row]")].filter(seen), e = all[0]; if (!e) return { count: 0 };
  const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), s = getComputedStyle(e), above = rows.filter(x => x.getBoundingClientRect().bottom <= r.top + 1), last = above.pop();
  return { count: all.length, under: last ? clean(last.innerText) : "", gap: last ? Math.round((r.top - last.getBoundingClientRect().bottom) * 10) / 10 : null, inRow: !!e.closest("[data-frr-row]"), rows: rows.length,
    left: Math.round(r.left), right: Math.round(r.right), wide: innerWidth, colour: s.color, size: s.fontSize, weight: s.fontWeight, font: s.fontFamily.slice(0, 40), dialog: !!e.closest("#lg-frr-modal"), scrolls: document.documentElement.scrollWidth > innerWidth + 1 }; })()`);
const LINES = [SHORT, LINE, UNSURE, REFUSED];
/** One press at a row whose rule was changed elsewhere. `drawn`: is the row still there at the end; both places of decision 1 are asked after it. */
export async function refused(t, label, what, name, how = {}) {
  const { o, p, w } = t, was = whole(w), n = o.h.log.length, bad = [...await press(o, what, name, how.press ?? {})]; await calm(o); await settle(p);
  const want = how.line ?? SHORT; await until(p, async () => (await spots(p, want)).length, k => k > 0, 3000); await p.waitForTimeout(600);
  const s = await place(p, want), there = await row(p, name).count(), writes = o.h.log.slice(n).filter(e => e.method !== "GET");
  if (s.count !== 1) bad.push(`${N(want)} stands there ${s.count} times`);
  for (const other of LINES) if (other !== want && (await spots(p, other)).length) bad.push(`${N(other)} stands there`);
  if (s.count) {
    if (s.colour !== "rgb(192, 57, 43)") bad.push(`the line in ${s.colour}, not red`);
    if (s.right > s.wide || s.scrolls) bad.push(`the line ends at ${s.right} of ${s.wide}, the page scrolls sideways: ${s.scrolls}`);
    if (there ? !s.under.includes(name) || s.gap > 24 : s.under) bad.push(there ? `the line stands under ${N(s.under.slice(0, 50))}, ${s.gap} px, instead of right under ${name}` : `the row is gone and the line stands under ${N(s.under.slice(0, 50))} instead of above the list`);
  }
  if (whole(w) !== was) bad.push("something was stored: " + stored(w, LONG));
  if (writes.length !== 1 || writes[0].status < 400) bad.push(`requests: ${N(writes.map(e => `${e.method} ${e.status}`))} instead of one that is refused`);
  bad.push(...await foreign(p)); const f = await focus(p);
  if (there && what !== "Delete" && f !== `${name}, ${what}`) bad.push(`the keyboard stands at ${N(f)} instead of ${N(`${name}, ${what}`)}`);
  say(t, label, `${N(want)} once ${there ? "under the row" : "above the list"}, nothing stored`, `${N(s).slice(0, 420)}, row ${there ? "drawn" : "gone"}, ${writes.map(e => e.method + " " + e.status)}, keyboard ${f}`, bad); return s;
}
/** The next press after a reload: stored, and no line of any kind. */
export async function goes(t, label, what, name, facts) {
  const { o, p, w } = t, n = o.h.log.length, bad = [...await press(o, what, name)]; await calm(o); await settle(p); await until(p, async () => stored(w, LONG), x => x === facts, 3000);
  const has = stored(w, LONG), writes = o.h.log.slice(n).filter(e => e.method !== "GET"); if (has !== facts) bad.push(`stored is ${has} instead of ${facts}`); if (writes.length !== 1) bad.push(`${writes.length} requests instead of 1`);
  for (const l of LINES) if ((await spots(p, l)).length) bad.push(`${N(l)} still stands there`);
  say(t, label, `stored ${facts}, no line`, `stored ${has}, ${writes.map(e => e.method + " " + e.status)}`, bad);
}
/** Words of a line that are broken in two, cut, or covered. */
export const broke = (p, line) => p.evaluate(`(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), e = [...document.querySelectorAll("body *")].find(e => own(e) === ${N(line)} && e.checkVisibility()), bad = []; if (!e) return bad; e.scrollIntoView({ block: "center" });
  const n = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim()), g = document.createRange(); for (const m of n.data.matchAll(/\\S+/g)) { g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const R = [...g.getClientRects()].filter(r => r.width > 0); if (R.length !== 1) bad.push(m[0] + " is broken in two"); for (const r of R) { const o = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!o || o !== e && !e.contains(o) && !o.contains(e)) bad.push(m[0] + " isn't in sight"); } } return bad; })()`);
/** Texts of the frame's closed menu: it waits wholly outside the window, which is no fault. */
export const away = p => p.evaluate(`(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), out = r => r.width > 0 && (r.right <= 1 || r.left >= innerWidth - 1), T = new Set();
  for (const top of document.querySelectorAll("nav, aside, header, [class*=sidebar], [class*=side-bar], [class*=drawer]")) { if (!out(top.getBoundingClientRect())) continue; for (const e of [top, ...top.querySelectorAll("*")]) if (out(e.getBoundingClientRect())) { T.add(own(e)); T.add((e.innerText || "").replace(/\\s+/g, " ").trim()); T.add(e.tagName.toLowerCase()); } } T.delete(""); return [...T]; })()`);
