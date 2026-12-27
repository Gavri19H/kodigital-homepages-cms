// @ts-nocheck -- READ runs inside the page, and this build has no DOM types; what is exported stays typed for the tests.
// T210: an open colour menu of Look, Themes and the box it belongs to. The world is T154's (Funnel A's second version), the finders are T121's.
// All places are read in ONE evaluate: box, menu, column and window together.
import type { Page } from "playwright";
import { COLOURS, FOURTEEN, STEPS, closeBox, fold, j, js, says, until } from "./dyn-t121-themes";
import { RESETS, startVersion, style, undoStyle, verdict, type World } from "./dyn-t154-version";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
export const LOW: [number, number] = [700, 790], MIDDLE: [number, number] = [380, 480], LOW_WINDOW: [number, number] = [280, 340];
const NAVY = "#1b3a5c", where = (name: string) => COLOURS.find(c => c[1] === name)![2] ? "top" : "more";

/** The menu as it is painted: the box with ground and shadow. */
export const MENU = `(() => { for (let e = T121.at("menu"), i = 0; e && i < 5; e = e.parentElement, i++) if (getComputedStyle(e).boxShadow !== "none" && T121.hex(getComputedStyle(e).backgroundColor)) return e; return T121.at("menu"); })()`;
/** The colour's own box: the one marked before the press, or the same setting drawn again. */
export const BOX = (name: string) => `(() => { const m = document.querySelector("[data-t210-box]"); if (m && m.isConnected && m.getAttribute("data-t210-box") === ${j(name)}) return m; const f = T121.find(${j(`^${name}$`)}, ${j(where(name))}, "colour")[0]; return f ? f[0] : null; })()`;
/** What scrolls the settings besides the page: the column, or null. */
const COLUMN = `(() => { const can = e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1, P = document.scrollingElement, c = T121.at("col"); for (let e = c; e && e !== P && e !== document.body; e = e.parentElement) if (can(e)) return e; return [...c.querySelectorAll("*")].find(e => can(e) && !${MENU}?.contains(e) && e.getBoundingClientRect().height > 150) || null; })()`;

export type Kind = "over" | "box" | "line" | "window" | "rows";
export const KINDS: Kind[] = ["over", "box", "line", "window", "rows"];
export interface Look extends Record<Kind, string[]> {
  open: boolean; /** Neither column nor window cuts the box. */ whole: boolean; at: string; top: number; high: number; winHigh: number;
  menu: { left: number; top: number; right: number; bottom: number }; own: { left: number; top: number; right: number; bottom: number }; col: number;
  page: number; pageMax: number; column: number; columnMax: number; inner: number; innerMax: number;
}
const READ = (name: string) => `(() => { const M = ${MENU}, B = ${BOX(name)}, C = ${COLUMN}, P = document.scrollingElement, n = v => Math.round(v), say = r => n(r.left) + "," + n(r.top) + " to " + n(r.right) + "," + n(r.bottom), plain = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const out = { over: [], box: [], line: [], window: [], rows: [], open: !!M && T121.seen(M), whole: false, at: "", top: -1, page: P.scrollTop, pageMax: P.scrollHeight - innerHeight, column: C ? C.scrollTop : 0, columnMax: C ? C.scrollHeight - C.clientHeight : 0, inner: 0, innerMax: 0, winHigh: innerHeight, col: T121.at("col").getBoundingClientRect().left };
  // what is left of an element when everything around it that scrolls or cuts, and the window, has cut it
  const sight = e => { let { left, top, right, bottom } = e.getBoundingClientRect(); left = Math.max(left, 0); top = Math.max(top, 0); right = Math.min(right, innerWidth); bottom = Math.min(bottom, innerHeight); const fixed = getComputedStyle(e).position === "fixed"; for (let p = fixed ? null : e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const c = getComputedStyle(p), v = p.getBoundingClientRect(); if (c.display === "contents") continue; if (c.overflowX !== "visible") { left = Math.max(left, v.left); right = Math.min(right, v.right); } if (c.overflowY !== "visible") { top = Math.max(top, v.top); bottom = Math.min(bottom, v.bottom); } if (c.position === "fixed") break; } return { left, top, right, bottom }; };
  const isWhole = e => { const r = e.getBoundingClientRect(), s = sight(e); return s.left <= r.left + 1 && s.top <= r.top + 1 && s.right >= r.right - 1 && s.bottom >= r.bottom - 1; }, kin = (h, e) => !!h && (h === e || e.contains(h) || h.contains(e)), who = e => e ? (T121.text(e) || T121.spoken(e) || e.tagName.toLowerCase()).slice(0, 40) : "nothing";
  if (!B) { for (const k of ${j(KINDS)}) out[k].push("the box isn't found"); return out; }
  const b = B.getBoundingClientRect(); out.own = plain(b); out.top = b.top; out.high = b.height; out.whole = T121.seen(B) && isWhole(B);
  if (!out.whole) out.box.push("the box (" + say(b) + ") isn't whole in sight, only " + say(sight(B)));
  else for (const [x, y] of [[.5, .5], [.03, .5], [.97, .5], [.5, .12], [.5, .88]]) { const h = document.elementFromPoint(b.left + b.width * x, b.top + b.height * y); if (h && !kin(h, B) && !M?.contains(h) && T121.hex(getComputedStyle(h).backgroundColor)) { out.box.push(who(h) + " lies over the box (" + say(b) + ")"); break; } }
  const s = getComputedStyle(B), sides = ["Top", "Right", "Bottom", "Left"].map(k => [k.toLowerCase(), parseFloat(s["border" + k + "Width"]), T121.hex(s["border" + k + "Color"]), s["border" + k + "Style"]]).filter(x => x[1] < 1 || x[2] !== "${NAVY}" || x[3] !== "solid"); if (sides.length) out.line.push("the box's line isn't navy: " + sides.map(x => x.join(" ")).join(", "));
  if (!out.open) { for (const k of ["over", "window", "rows"]) out[k].push("the menu isn't open"); return out; }
  const m = M.getBoundingClientRect(), x = Math.min(b.right, m.right) - Math.max(b.left, m.left), y = Math.min(b.bottom, m.bottom) - Math.max(b.top, m.top); out.menu = plain(m); out.at = "box " + say(b) + ", menu " + say(m) + ", page " + n(P.scrollTop) + " of " + n(out.pageMax) + ", column " + n(out.column) + " of " + n(out.columnMax);
  if (x > 1 && y > 1) out.over.push("the menu (" + say(m) + ") lies over its box (" + say(b) + ") by " + n(x) + " x " + n(y) + " px");
  if (m.left < -1 || m.top < -1 || m.right > innerWidth + 1 || m.bottom > innerHeight + 1) out.window.push("the menu (" + say(m) + ") isn't whole in the window of " + innerWidth + " x " + innerHeight);
  const S = [M, ...M.querySelectorAll("*")].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && !e.matches("input, textarea")).sort((a, b) => b.clientHeight - a.clientHeight)[0]; document.querySelectorAll("[data-t210-inner]").forEach(e => e.removeAttribute("data-t210-inner")); if (S) { S.setAttribute("data-t210-inner", ""); out.inner = S.scrollTop; out.innerMax = S.scrollHeight - S.clientHeight; }
  for (const [k, e] of [...${j([...FOURTEEN, ...STEPS, "Apply"])}.map(k => [k, T121.q(T121.CLICK, M).find(e => T121.is(e, k))]), ["the exact colour", T121.exact().find(e => M.contains(e) && e.type !== "color")], ["Reset to inherited", (e => e && (e.closest(T121.CLICK) || e))(${RESETS}[0])]]) {
    if (!e || !M.contains(e)) { out.rows.push(k + " isn't in the menu"); continue; } const r = e.getBoundingClientRect(); if (!isWhole(e)) { out.rows.push(k + " (" + say(r) + ") isn't whole in sight"); continue; } const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!kin(h, e)) out.rows.push(k + " lies under " + who(h)); }
  return out; })()`;
export const read = (page: Page, name: string): Promise<Look> => js<Look>(page, READ(name));
/** The page stands still: page, column and menu the same for three frames, at most half a second. */
const settle = (page: Page) => js(page, `(async () => { const f = () => new Promise(r => requestAnimationFrame(r)), at = () => [document.scrollingElement.scrollTop, ${COLUMN}?.scrollTop, document.querySelector("[data-t210-inner]")?.scrollTop].join(); let was = "", same = 0; for (let i = 0; i < 30 && same < 3; i++) { await f(); const x = at(); same = x === was ? same + 1 : 0; was = x; } })()`);

/** Before the press: page and column scrolled as little as it takes, until the box's top stands in this part of the window, not cut. Where it stands then. */
export async function bring(page: Page, name: string, [from, to]: [number, number]): Promise<number> {
  const how = `(() => { const B = ${BOX(name)}, C = ${COLUMN}, P = document.scrollingElement; if (!B) return "no box ${name}"; const b = B.getBoundingClientRect(), p0 = P.scrollTop, c0 = C ? C.scrollTop : 0, pMax = P.scrollHeight - innerHeight, cMax = C ? C.scrollHeight - C.clientHeight : 0, v = C && C.getBoundingClientRect(), mid = ${(from + to) / 2}, L = []; let best = null;
    for (let t = ${from} + 3; t <= ${to} - 3; t += 3) for (let c = 0; c <= cMax; c += c === Math.floor(cMax) ? 9 : Math.min(9, Math.max(1, Math.floor(cMax) - c))) { const p = b.top + p0 + c0 - c - t; if (p < 0 || p > pMax) continue; if (v && (v.top + p0 - p > t - 2 || v.top + p0 - p + C.clientHeight < t + b.height + 2)) continue; const cost = Math.abs(t - mid) * 20 + Math.abs(c - c0) + Math.abs(p - p0); if (!best || cost < best.cost) best = { p, c, cost }; }
    if (!best) return "box " + Math.round(b.top) + ", page " + p0 + " of " + pMax + ", column " + c0 + " of " + cMax + (v ? " from " + Math.round(v.top) + " to " + Math.round(v.bottom) : ""); if (C) C.scrollTop = best.c; P.scrollTop = best.p; return ""; })()`;
  const no = await js<string>(page, how); await page.waitForTimeout(250); const r = await read(page, name);
  if (no || r.top < from - 1 || r.top > to + 1 || !r.whole) throw new Error(`set-up: ${name}'s box can't be brought to ${from} to ${to}: ${no || JSON.stringify({ top: r.top, whole: r.whole, box: r.box, page: r.page, column: r.column })}`);
  return r.top;
}
/** One press of the mouse on the box, where it stands. No scrolling into sight by the test. */
export async function pressBox(page: Page, name: string): Promise<void> {
  const at = await js<{ x: number; y: number; hit: string }>(page, `(() => { T121.forget(); T121.old(); document.querySelectorAll("[data-t210-box]").forEach(e => e.removeAttribute("data-t210-box")); const B = ${BOX(name)}; if (!B) return { x: 0, y: 0, hit: "no box" }; B.setAttribute("data-t210-box", ${j(name)}); T121.mark("opener", B, "data-t121-by"); const r = B.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return { x, y, hit: h && (h === B || B.contains(h) || h.contains(B)) ? "" : h ? h.outerHTML.slice(0, 200) : "nothing" }; })()`);
  if (at.hit) throw new Error(`set-up: at ${name}'s box (${Math.round(at.x)},${Math.round(at.y)}) stands ${at.hit}`);
  await page.mouse.click(at.x, at.y); const m = await until(page, () => js<{ miss: string[] }>(page, `T121.menu(${j(FOURTEEN)})`), x => !x.miss.length, 4000);
  if (m.miss.length) throw new Error(`${name} pressed lacks ${m.miss.join(", ")}; the page says ${(await says(page)).join(" | ").slice(0, 700)}`); await page.waitForTimeout(500);
}
/** 1280: the box scrolled into sight before the press. */
export const intoSight = async (page: Page, name: string) => { await js(page, `${BOX(name)}?.scrollIntoView({ block: "nearest" })`); await page.waitForTimeout(250); };
export async function open(page: Page, name: string, place: [number, number] | null): Promise<number> { const y = place ? await bring(page, name, place) : (await intoSight(page, name), (await read(page, name)).top); await pressBox(page, name); return y; }
export async function folds(page: Page): Promise<void> { await fold(page, "more"); await fold(page, "buttons"); }

/** One step of the wheel at a point, then the page at rest. */
async function wheel(page: Page, spot: string, by: number): Promise<void> {
  const at = await js<{ x: number; y: number } | null>(page, spot); if (!at) throw new Error("no place for the mouse to turn its wheel"); await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, by); await settle(page);
}
/** Over the settings' names, left of the boxes, never over the menu. */
const NAMES_AT = `(() => { const c = T121.at("col"), r = c.getBoundingClientRect(), M = ${MENU}, x = r.left + 30, lo = Math.max(0, r.top) + 6, hi = Math.min(innerHeight, r.bottom) - 6, mid = (lo + hi) / 2; for (let d = 0; d < hi - lo; d += 6) for (const y of [mid + d, mid - d]) { if (y < lo || y > hi) continue; const h = document.elementFromPoint(x, y); if (h && c.contains(h) && !M?.contains(h)) return { x, y }; } return null; })()`;
const INNER_AT = `(() => { const S = document.querySelector("[data-t210-inner]"), M = ${MENU}, r = (S || M).getBoundingClientRect(), x = (r.left + r.right) / 2; for (const a of [.5, .3, .7, .15]) { const y = Math.max(0, r.top) + (Math.min(innerHeight, r.bottom) - Math.max(0, r.top)) * a, h = document.elementFromPoint(x, y); if (h && (S || M).contains(h)) return { x, y }; } return null; })()`;

export interface Walk { found: string[]; steps: number; whole: number }
/** Row 2: the wheel over the names, 40 px a step, until neither page nor column moves, and as many steps back. `seen` is called once with the whole box in sight, at the end or on the way back. */
export async function walk(page: Page, name: string, moves: "page" | "column", seen?: () => Promise<unknown>): Promise<Walk> {
  const found: string[] = [], bad: Record<"over" | "window", string[]> = { over: [], window: [] }; let r = await read(page, name), steps = 0, whole = 0, shown = false; const start = r;
  const look = async (by: number): Promise<boolean | null> => { const was = r; await wheel(page, NAMES_AT, by); r = await read(page, name); if (!r.open) { found.push(`step ${steps + 1} (${by > 0 ? "down" : "up"}): the menu closed`); return null; }
    const moved = Math.abs(r.page - was.page) + Math.abs(r.column - was.column) > 0.5; if (moved) steps++; if (r.whole) { if (moved) whole++; for (const k of ["over", "window"] as const) if (r[k].length) bad[k].push(`${r[k][0]} [${by > 0 ? "down" : "up"}, page ${Math.round(r.page)}, column ${Math.round(r.column)}]`); } return moved; };
  let down = 0, still = 0; for (let i = 0; i < 150 && still < 2; i++) { const m = await look(40); if (m === null) return { found, steps, whole }; if (m) { down++; still = 0; } else { still++; await page.waitForTimeout(650); } } // a wheel that rested goes on to what lies around
  const [at, max] = moves === "page" ? [r.page, r.pageMax] : [r.column, r.columnMax]; if (!down) found.push(`the wheel over the names doesn't move the settings: page ${r.page} of ${r.pageMax}, column ${r.column} of ${r.columnMax}`); else if (at < max - 2) found.push(`the wheel over the names ends with the ${moves} at ${Math.round(at)} of ${Math.round(max)}`);
  if (r.whole && seen) { shown = true; await seen(); }
  for (let i = 0, up = 0; i < down + 4 && up < down; i++) { const m = await look(-40); if (m === null) return { found, steps, whole }; if (m) up++; else await page.waitForTimeout(650); if (r.whole && seen && !shown) { shown = true; await seen(); } }
  if (down && Math.abs(r.top - start.top) > 41) found.push(`after the way back the box stands at ${Math.round(r.top)}, before it at ${Math.round(start.top)}`);
  if (whole < 4) found.push(`SET-UP: only ${whole} of ${steps} steps with the whole box in sight`);
  for (const k of ["over", "window"] as const) if (bad[k].length) found.push(`${bad[k].length} of ${whole} steps with the whole box in sight: ${bad[k][0]}; the last: ${bad[k][bad[k].length - 1]}`);
  return { found, steps, whole };
}
/** The wheel over the names to the end, the menu open; nothing is judged. */
export async function toEnd(page: Page, name: string): Promise<Look> { let r = await read(page, name); for (let i = 0; i < 80 && r.page < r.pageMax - 1; i++) { await wheel(page, NAMES_AT, 40); r = await read(page, name); if (!r.open) throw new Error("the menu closed on the way to the page's end"); } await page.waitForTimeout(500); return read(page, name); }
/** Row 3: the wheel inside the menu to its end and back, no further. */
export async function inside(page: Page, name: string, atEnd?: () => Promise<unknown>): Promise<string[]> {
  const found: string[] = [], bad: Record<string, string[]> = {}; let r = await read(page, name), n = 0;
  const judge = () => { n++; for (const k of ["open", "box", "over", "window"] as const) { const x = k === "open" ? (r.open ? [] : ["the menu closed"]) : r[k]; if (x.length) (bad[k] ??= []).push(`${x[0]} [inside the menu ${Math.round(r.inner)} of ${Math.round(r.innerMax)}]`); } }; judge();
  for (const by of [40, -40]) { const left = () => by > 0 ? r.innerMax - r.inner : r.inner, word = by > 0 ? "end" : "start", row = by > 0 ? "Reset to inherited" : "Brand"; let still = 0;
    for (let i = 0; i < 60 && left() > 1 && still < 3 && r.open; i++) { const was = r.inner; await wheel(page, INNER_AT, by); r = await read(page, name); judge(); if ((r.inner - was) * by <= 0) { still++; await page.waitForTimeout(300); } else still = 0; }
    if (left() > 1) found.push(`the wheel inside the menu doesn't bring it to its ${word}: it stands at ${Math.round(r.inner)} of ${Math.round(r.innerMax)}`);
    const was = r.inner; await page.waitForTimeout(500); r = await read(page, name); judge(); if (Math.abs(r.inner - was) > 1) found.push(`at its ${word} the menu doesn't rest: from ${Math.round(was)} to ${Math.round(r.inner)}`);
    const x = r.rows.find(t => t.startsWith(row + " ")); if (x) found.push(`the menu at its ${word}: ${x}`); if (by > 0 && atEnd) await atEnd(); }
  for (const L of Object.values(bad)) found.push(`${L.length} of ${n} readings: ${L[0]}`); return found;
}
/** Funnel A's second version in Look, Themes; the window lower where a height is given. */
export async function start(width: number, height?: number): Promise<World> { const w = await startVersion(width); if (height) { await w.page.setViewportSize({ width, height }); await w.page.waitForTimeout(400); } return w; }
export { closeBox, style, undoStyle, verdict, type World };
