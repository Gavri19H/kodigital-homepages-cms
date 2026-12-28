// T324: the press after a lost answer in an auction's Offer rules. Written from the page of the order alone.
// The world, the page, the wire and the lines come from ./dyn-t249 and ./dyn-t305, unchanged.
import { check, inRow, notWhole, settle, until, type Here, type Page, type World } from "./dyn-t249";
import { rest, tell } from "./dyn-t257";
import { kept } from "./dyn-t262";
import { middle, seen } from "./dyn-t285";
import { EDITOR } from "./t39-stage";
import { REFUSED, UNSURE, answer, foreign, page, question, redLine, spots, type Open, type Way } from "./dyn-t305";

const N = JSON.stringify;
export const UNLIST = "Not loaded. Reload the page.", LINES = [UNSURE, REFUSED, UNLIST];

/* ---------- the connection ---------- */
export interface Room extends Open { cut: { armed: boolean; on: boolean }; hold: Hold; from: number; lose: (way: Way, readingToo: boolean) => void; back: () => void; fresh: () => Promise<void> }
/** One reading of the list that stays open: the next one after `armed`, until go(). `from`: where the log stood then. */
interface Hold { armed: boolean; from: number; since: number; go?: () => void }
/** T305's page with one way more: with `readingToo` every reading of the list is cut from the next write on, until back(). */
export async function room(w: World, width: number): Promise<Room> {
  const o = await page(w, width), cut = { armed: false, on: false }, hold: Hold = { armed: false, from: 0, since: 0 };
  await o.p.route(u => u.origin === EDITOR && /^\/api\/.*\/rules\b/.test(u.pathname), route => {
    if (route.request().method() !== "GET") { if (cut.armed) cut.on = true; return route.fallback(); }
    if (hold.armed && /\/rules$/.test(new URL(route.request().url()).pathname)) {
      hold.armed = false; hold.since = Date.now(); return new Promise<void>(go => { hold.go = go; }).then(() => route.fallback()).catch(() => {});
    }
    return cut.on && /\/rules$/.test(new URL(route.request().url()).pathname) ? route.abort("connectionreset") : route.fallback();
  });
  const back = () => { o.net.way = "right"; o.net.down = false; cut.armed = cut.on = false; };
  return { ...o, cut, hold, from: 0, back, lose: (way, readingToo) => { o.net.way = way; cut.armed = readingToo; }, fresh: async () => { back(); await o.quick(); await watchDrawn(o.p, LINES); } };
}

/** The next reading of the list is held. */
export const holdNext = (o: Room) => { Object.assign(o.hold, { armed: true, from: o.h.log.length, go: undefined }); };
const heldOne = (o: Room) => o.hold.go ? o.h.log.slice(o.hold.from).find(e => e.method === "GET" && /\/rules$/.test(e.path)) : undefined;
/** The write whose answer is held (holdAnswer): the oldest one that is still open. */
const onItsWay = (o: Room) => o.net.waiting.length ? o.h.log.find(e => e.method !== "GET" && !e.status) : undefined;
/** rest(), but the held reading and the held answer aren't waited for. */
export const calm = (o: Room, ms = 4000) => rest(o.hold.go || o.net.waiting.length ? { p: o.h.p, get log() { const held = heldOne(o), way = onItsWay(o); return o.h.log.filter(e => e !== held && e !== way); } } as unknown as Here : o.h, ms);
export const isHeld = async (o: Room) => check(await until(o.p, async () => !!heldOne(o), x => x, 3000), "SET-UP: the reading after the second press is held", sent(o, o.hold.from));
/** The held reading goes on. It has to end with 200, else the case says nothing. */
export async function release(o: Room): Promise<void> {
  const e = heldOne(o), ms = Date.now() - o.hold.since; check(e && o.hold.go, "SET-UP: a reading is held", sent(o, o.hold.from)); const open = e.status === 0; o.hold.go(); o.hold.go = undefined;
  await until(o.p, async () => e.status, s => s !== 0, 5000); check(open && e.status === 200, `SET-UP: the held reading, released after ${ms} ms, ends with 200`, e.status); tell(`T324 | the held reading was released after ${ms} ms and ended with 200`); await o.p.waitForTimeout(1000);
}

/** A press whose request arrives and is stored; its answer waits for releaseAnswer(). Every later request goes as always. */
export async function holdAnswer(o: Room, what: string, name: string): Promise<string[]> {
  const n = o.h.log.length; o.net.way = "held"; const out = await press(o, what, name), held = await until(o.p, async () => o.net.waiting.length, k => k > 0, 4000); o.hold.since = Date.now(); o.back();
  check(held === 1 && onItsWay(o), "SET-UP: one request is stored and its answer is held", sent(o, n)); return out;
}
/** The held answer goes on. It has to reach the page, else the case says nothing. */
export async function releaseAnswer(o: Room): Promise<void> {
  const e = onItsWay(o), ms = Date.now() - o.hold.since; check(e, "SET-UP: the first answer is still held", sent(o, 0)); o.net.release();
  await until(o.p, async () => e.status, s => s !== 0, 5000); check(e.status >= 200 && e.status < 300, `SET-UP: the held answer, released after ${ms} ms, reaches the page`, e.status); tell(`T324 | the held answer was released after ${ms} ms and ended with ${e.status}`); await o.p.waitForTimeout(1000);
}

/** T305's watch and came, but only for what is drawn: this page puts words into a line that is hidden. Looked at before every frame, so a blink of one frame counts. */
export const watchDrawn = (p: Page, lines: string[]) => p.evaluate(`(() => { const L = ${N(lines)}, on = {}; let t0 = performance.now(); window.t324came = [];
  document.addEventListener("click", () => { t0 = performance.now(); }, true);
  const look = () => { const own = new Set([...document.querySelectorAll("body *:not(script):not(style):not(option)")].filter(e => L.includes([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim()) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1).map(e => e.textContent.replace(/\\s+/g, " ").trim()));
    for (const l of L) if (own.has(l) !== !!on[l]) { on[l] = own.has(l); window.t324came.push((on[l] ? "+" : "-") + l + " " + Math.round(performance.now() - t0) + " ms"); } requestAnimationFrame(look); };
  look(); })()`);
export const cameDrawn = (p: Page) => p.evaluate("(window.t324came || []).join(', ')") as Promise<string>;

/* ---------- what is stored, what the list shows ---------- */
interface Fact { name: string; on: boolean; priority: string }
const COPY = /^No renters \(copy/;
/** Winter, No renters, the long one: on, off or gone; then the number of copies of No renters. */
function facts(all: Fact[], long: string): string {
  const of = (name: string) => { const r = all.filter(x => x.name === name); return r.length > 1 ? `${r.length} times` : r[0] ? (r[0].on ? "on" : "off") : "gone"; }, copies = all.filter(x => COPY.test(x.name));
  return [of("Winter"), of("No renters"), of(long), copies.length, ...copies.filter(c => !c.on || c.priority !== "3").map(c => `a copy that is ${c.on ? "on" : "off"}, ${c.priority}`)].join(" ");
}
export const stored = (w: World, long: string) => facts(kept(w).map(r => ({ name: r.rule_name, on: r.status === "active", priority: String(r.priority) })), long);
export const shown = async (p: Page, long: string) => facts((await seen(p)).map(s => ({ name: s.title || s.name, on: s.label === "Active", priority: /\d+/.exec(s.priority)?.[0] ?? "?" })), long);

/** Active copies of a rule, in the store and in the list. */
export async function copies(c: Case, label: string, name: string, want: number): Promise<void> {
  const own = `${name} (copy)`, has = kept(c.w).filter(r => r.rule_name.startsWith(own) && r.status === "active").length, list = (await seen(c.o.p)).filter(s => (s.title || s.name).startsWith(own) && s.label === "Active").length, ok = has === want && list === want;
  tell(`T324 | ${c.name} | ${c.width} | ${label}: copies of ${name} | stored ${has}, in the list ${list} | ${ok ? "ok" : `WRONG: ${want} are right`}`); if (!ok) c.add(label, [`copies of ${name}: ${has} stored, ${list} in the list instead of ${want}`]);
}
/** A second rule with the name, type, priority and status of No renters. */
export async function addTwin(w: World): Promise<string> {
  const at = (w.s.db.prepare("SELECT v.public_id AS v FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE r.public_id = ?").get(w.renters) as { v: string }).v;
  return String((await w.s.send("POST", `/variants/${at}/rules`, { rule_name: "No renters", rule_type: "disqualification", priority: 3, status: "active", match_mode: "all", conditions_json: { groups: [] } })).public_id);
}

/* ---------- a press ---------- */
export const scrolled = (p: Page) => p.evaluate("[...document.querySelectorAll('*')].reduce((n, e) => n + e.scrollTop, 0)") as Promise<number>;
export interface How { by?: "mouse" | "Space" | "twice"; /** Delete: the list is read before its question */ readFirst?: boolean; /** Delete: the rule is gone by now, no question */ gone?: boolean; /** Delete: only the press, its question isn't waited for */ only?: boolean; /** two rules with one name: which of them, from the top */ twin?: number }
export async function press(o: Room, what: string, name: string, how: How = {}): Promise<string[]> {
  const { p } = o, asked = p.asked.length, n = o.h.log.length, all = inRow(p, name, what), there = await all.count(), b = how.twin === undefined ? all : all.nth(how.twin), out: string[] = [];
  if (there !== (how.twin === undefined ? 1 : 2)) return [`${what} stands there ${there} times in the row of ${name}`];
  await middle(b); o.from = await scrolled(p); const go = async (it: typeof b) => { if (how.by === "Space") { await it.focus(); await p.keyboard.press("Space"); } else if (how.by === "twice") await it.dblclick(); else await it.click(); };
  await go(b); if (what !== "Delete" || how.only) return out;
  const q = await question(p, name, asked);
  if (how.gone) return q.how === "none" ? out : ["Delete asks about a rule that is gone"];
  if (how.readFirst && !sent(o, n).includes("read 200")) out.push("Delete asks before the list was read");
  if (q.how !== "page") return [...out, `Delete asks in the ${q.how === "browser" ? "browser's own window" : "page nothing"}`];
  await go(answer(p, "yes")); return out;
}
/** Readings of the list and writes, in their order. */
export const sent = (o: Room, from: number) => o.h.log.slice(from).filter(e => e.method !== "GET" || /\/rules$/.test(e.path)).map(e => `${e.method === "GET" ? "read" : e.method} ${e.status > 0 ? e.status : e.status ? "lost" : "still open"}`);

/* ---------- a step ---------- */
export interface Case { o: Room; w: World; name: string; width: number; long: string; add: (from: string, faults: string[]) => void }
export interface Want {
  sent: number; /** facts() of the store */ stored: string; /** of the list, when it can't know the store; "any": not asked here */ shows?: string;
  /** the red line that stands there at the end; "" = none; "any": not asked here */ line: string; /** the line never came, not for a blink */ never?: boolean; /** the first thing that leaves the page is a reading of the list */ readFirst?: boolean;
}
export async function step(c: Case, label: string, act: () => Promise<string[] | void>, want: Want): Promise<void> {
  const { o, w } = c, { p } = o, n = o.h.log.length, before = (await cameDrawn(p)).length, out = [...await act() ?? []]; await calm(o);
  const shows = want.shows ?? want.stored, list = await until(p, () => shown(p, c.long), x => shows === "any" || x === shows, 3000), has = stored(w, c.long);
  if (shows !== "any" && list !== shows) out.push(`the list shows ${list} instead of ${shows}`);
  if (has !== want.stored) out.push(`stored is ${has} instead of ${want.stored}`);
  if (want.line && want.line !== "any") { out.push(...await redLine(p, want.line, 2500)); await p.waitForTimeout(1000); const k = (await spots(p, want.line)).length; if (k !== 1) out.push(`a second later ${N(want.line)} stands there ${k} times`); }
  else if (!want.line) { const left = await until(p, async () => { const l: string[] = []; for (const x of LINES) if ((await spots(p, x)).length) l.push(x); return l; }, l => !l.length, 2500); if (left.length) out.push("still there: " + left.join(", ")); out.push(...await foreign(p)); }
  const lines = (await cameDrawn(p)).slice(before).replace(/^, /, ""), went = sent(o, n), writes = went.filter(e => !e.startsWith("read"));
  if (want.never && LINES.some(l => lines.includes("+" + l))) out.push(`a red line came: ${lines}`);
  if (writes.length !== want.sent) out.push(`${writes.length} requests instead of ${want.sent}`);
  if (want.readFirst && !went[0]?.startsWith("read")) out.push(`the list isn't read first: ${went[0] ?? "nothing leaves the page"}`);
  tell(`T324 | ${c.name} | ${c.width} | ${label} | shows ${list} | came: ${lines || "none"} | ${went.join(", ") || "nothing sent"} | stored ${has} | ${out.length ? "WRONG: " + out.join(" || ") : "ok"}`);
  c.add(label, out);
}
export const reload = (c: Case, facts: string) => step(c, "reload", () => c.o.fresh(), { sent: 0, stored: facts, line: "" });

/* ---------- where the keyboard stands ---------- */
export const focus = (p: Page) => p.evaluate(`(() => { const e = document.activeElement; if (!e || e === document.body) return "the page's body"; const r = e.closest("[data-frr-row]"), own = (e.innerText || e.tagName).replace(/\\s+/g, " ").trim(); if (!r) return own;
  const t = document.createTreeWalker(r.children[1], 4); let n; while ((n = t.nextNode()) && !n.data.trim()); return (n ? n.data.trim() : "?") + ", " + own; })()`) as Promise<string>;
/** After the last press: the keyboard stands there. A red line that stands there is wholly in the window, the page may scroll for it (T305); without one the page keeps its place (`room` px: what a line or a row more or less may move). */
export async function stands(c: Case, label: string, where: string, room = 40): Promise<void> {
  const { p } = c.o, at = await until(p, () => focus(p), x => x === where, 2000); await settle(p); const moved = Math.round(await scrolled(p) - c.o.from), out: string[] = [];
  if (at !== where) out.push(`the keyboard stands at ${N(at)} instead of ${N(where)}`); const line = p.getByText(UNSURE, { exact: true }).filter({ visible: true }), n = await line.count();
  if (n === 1) { const cut = await notWhole(line); if (cut) out.push(`the red line isn't wholly in the window: ${cut}`); } else if (n) out.push(`the red line stands there ${n} times`);
  else if (Math.abs(moved) > room) out.push(`the page was scrolled by ${moved} px`);
  tell(`T324 | ${c.name} | ${c.width} | ${label}, keyboard | ${at}, scrolled ${moved}, ${n ? "a red line" : "no red line"} | ${out.length ? "WRONG: " + out.join(" || ") : "ok"}`); c.add(label, out);
}
