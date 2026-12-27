// T260: Launch, Activation, Status. One press of a state, what it asked and sent, and the red line over the tabs (OVER).
// The rig, the steps and the pieces of T234, T246 and T252 are imported; here stands only what none of them does.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page, Request, Route } from "playwright";
import { startRig, tab, words, type Rig, type Sent } from "./dyn-t234-rig";
import { kept, type Kept } from "./dyn-t246-steps";
import { LIB } from "./dyn-t246-eyes";
import { check, lineCount, notWhole, settle, toTop } from "./dyn-t252-pieces";
for (const [name, x] of Object.entries({ startRig, tab, words, kept, LIB, check, lineCount, notWhole, settle, toTop })) if (typeof x === "undefined") throw new Error(`dyn-t260: ${name} is undefined`);

export type State = "Draft" | "Active" | "Archived";
export const busy = (state: State) => `Not changed. Another save was still running. Press ${state} again.`;
export const UNREAD = "Could not read the live sites. Try again.";
const N = JSON.stringify, NAVY = "rgb(27, 58, 92)";
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
export const run = <T>(p: Page, code: string) => p.evaluate<T>(`(() => { ${LIB}\n${code} })()`);
const PANEL = '[data-panel="activation"]:visible';
const BAR = '[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]';

/** One line per request that counts: a write, or a reading of the list of live sites (GET …/activation). */
export type Step = { write: Sent } | { read: { done: boolean } };
export interface Trial { r: Rig; place: string; width: number; log: Step[]; faults: string[] }
export const isRead = (q: Request) => q.method() === "GET" && new URL(q.url()).pathname.endsWith("/activation");
export const isWrite = (q: Request) => q.method() !== "GET" && /\/quotes\//.test(q.url()) && !/preview|check|validate|compare|\/plan\b/i.test(q.url());

export async function startTrial(place: string, width: number): Promise<Trial> {
  const r = await startRig(width), t: Trial = { r, place, width, log: [], faults: [] };
  const reads = new Map<Request, { done: boolean }>(), known = new Set<Sent>();
  r.page.on("request", q => { // the rig's own ear is older and has already put a write into r.sent
    const last = r.sent.at(-1);
    if (last && !known.has(last)) { known.add(last); t.log.push({ write: last }); }
    else if (isRead(q)) { const read = { done: false }; reads.set(q, read); t.log.push({ read }); }
  });
  const end = (q: Request) => { const read = reads.get(q); if (read) read.done = true; };
  r.page.on("requestfinished", end); r.page.on("requestfailed", end);
  return t;
}
export async function toStatus(t: Trial): Promise<void> {
  const { page } = t.r;
  if (!await page.locator(BAR).filter({ visible: true }).count()) check(await tab(page, "Status"), "tab Status", await words(page));
  await settle(page);
}

/** Holds the first request that `mine` knows, until letGo() or for good. */
export interface Held { started: number; at: string; letGo(): Promise<void>; drop(): Promise<void> }
export async function hold(p: Page, mine: (q: Request) => boolean): Promise<Held> {
  let route: Route | null = null, over = false;
  const ear = async (x: Route) => { if (route || over || !mine(x.request())) return x.fallback(); route = x; h.started = Date.now(); h.at = new URL(x.request().url()).pathname; };
  const h: Held = { started: 0, at: "",
    async letGo() { over = true; await route?.fallback(); await p.unroute("**/*", ear); },
    // The page may have given the request up itself by now: then there is nothing left to end.
    async drop() { over = true; await route?.abort().catch(() => {}); await p.unroute("**/*", ear).catch(() => {}); } };
  await p.route("**/*", ear); return h;
}
export async function isHeld(h: Held, what: string, ms = 10_000): Promise<void> {
  for (const end = Date.now() + ms; Date.now() < end && !h.started;) await nap(30);
  check(h.started, "SET-UP: " + what + " starts and is held", h.at);
}

export interface Press { state: State | "none"; log: number; asked: number; failed: string }
export const mark = (t: Trial, state: Press["state"] = "none"): Press => ({ state, log: t.log.length, asked: t.r.w.asked.length, failed: "" });
/** Presses a state once; the rig says yes to the browser's question. wait false: a request is held, or nothing may go out. */
export async function press(t: Trial, state: State, wait = true): Promise<Press> {
  const { page } = t.r, one = mark(t, state);
  const chip = page.locator(BAR).locator("button, [role=radio]").filter({ visible: true, hasText: new RegExp(`^\\s*${state}\\s*$`) });
  check(await chip.count() === 1, `SET-UP: one ${state} at Funnel status`, await words(page));
  await chip.click({ timeout: 3000 }).catch(e => { one.failed = `${state} could not be pressed: ${String(e).split("\n")[0]}`; });
  if (!wait) { await nap(700); await settle(page); return one; }
  // Everything answered, every reading ended, and nothing new for 1.2 s.
  let was = "", still = Date.now();
  for (const end = Date.now() + 12_000; Date.now() < end;) {
    const L = t.log.slice(one.log), now = N([L, t.r.w.asked.length]);
    if (now !== was) { was = now; still = Date.now(); }
    if (L.every(s => "write" in s ? s.write.status : s.read.done) && Date.now() - still > 1200) break;
    await nap(60);
  }
  await settle(page); return one;
}
export const writesOf = (t: Trial, one: Press): Sent[] => t.log.slice(one.log).flatMap(s => "write" in s ? [s.write] : []);
export const askedOf = (t: Trial, one: Press): string[] => t.r.w.asked.slice(one.asked);

/** The states painted as chosen now. */
export const marked = async (p: Page): Promise<string[]> => {
  await settle(p);
  return p.locator(BAR).locator("button, [role=radio]").filter({ visible: true }).evaluateAll((es: any[], navy) => es
    .filter(e => (globalThis as any).getComputedStyle(e).backgroundColor === navy).map(e => e.innerText.trim()), NAVY);
};
/** Every sentence of ours, and everything red or role=alert outside the panel. The first one gets the mark data-t234-over. */
export interface Over { texts: string[]; colour: string; size: string; weight: string; ground: string; bottom: number; tabs: number | null }
export const readOver = (p: Page) => run<Over>(p, `
  const ours = /^(Not changed\\.|Save not confirmed|Could not read the live sites)/;
  const all = [...document.querySelectorAll("body *")].filter(e => seen(e) && own(e) && !e.closest("script, style, option, button, svg"))
    .filter(e => ours.test(own(e)) || !root.contains(e) && (e.closest("[role=alert]") || hex(css(e, "color")) === "#c0392b"));
  const e = all[0], v = five(); T.mark(e, "over"); let g = e; while (g && !hex(css(g, "backgroundColor"))) g = g.parentElement;
  return { texts: all.map(own), colour: e ? hex(css(e, "color")) : "", size: e ? css(e, "fontSize") : "", weight: e ? css(e, "fontWeight") : "",
    ground: g ? hex(css(g, "backgroundColor")) : "#ffffff", bottom: e ? textBox(e).bottom : 0, tabs: v ? at(v.box).top : null };`);
/** What is wrong with OVER now; want null: it must be gone. */
export async function overFaults(t: Trial, want: string | null): Promise<string[]> {
  const p = t.r.page, out: string[] = []; await toTop(p.locator(PANEL)); const o = await readOver(p);
  if (want === null) return o.texts.length ? [`OVER isn't gone: ${N(o.texts)}`] : [];
  if (!o.texts.length) return [`OVER is missing, wanted ${N(want)}`];
  if (o.texts.length > 1) out.push(`OVER stands ${o.texts.length} times: ${N(o.texts)}`);
  if (o.texts.some(x => x !== want)) out.push(`OVER says ${N(o.texts)} instead of ${N(want)}`);
  const it = p.locator("[data-t234-over]"), cut = await notWhole(it), lines = await lineCount(it);
  if (cut) out.push("OVER isn't whole: " + cut);
  if (lines > (t.width === 1280 ? 1 : 2)) out.push(`OVER takes ${lines} lines`);
  if (o.tabs === null || o.bottom > o.tabs + 1) out.push(`OVER isn't over the tabs: it ends at ${o.bottom}, they start at ${o.tabs}`);
  return out;
}
export async function browserWords(p: Page): Promise<string[]> {
  return (await p.locator("body").innerText()).split("\n").filter(s => /Failed to fetch|NetworkError|AbortError|TimeoutError|\bJSON\b|\bInternal\b|network error/i.test(s)).map(s => s.slice(0, 160));
}
const same = (a: Sent, b: Sent, tag: boolean) => a.method === b.method && a.path === b.path && a.body === b.body && (!tag || a.tag === b.tag);
export const status = (r: Rig): string => String((r.w.kit.database.prepare("SELECT status FROM leadgen_quotes WHERE public_id = ?").get(r.w.id) as { status: string } | undefined)?.status);
export const store = (r: Rig): { East: Kept; West: Kept } => ({ East: kept(r, "East"), West: kept(r, "West") });
const shortly = (k: Kept) => `${k.on ? "On" : "Off"} ${k.address || "-"}`;
const brief = (s: Sent) => `${s.method} ${s.path.replace(/^.*\/quotes\/[^/]+/, "…")} ${s.body.slice(0, 90)} tag ${s.tag || "none"} -> ${s.status || "waiting"}`;

export interface Want {
  /** The sentence, or null for gone; left out: not judged. */
  over?: string | null; /** This sentence must not stand. */ never?: string;
  marked?: State; notMarked?: State; /** No question, nothing sent. */ silent?: boolean;
  /** The first write is this one again. */ again?: Sent; /** With its If-Match, and before the list of sites is read. */ first?: boolean;
  /** The sites one question names. */ names?: string[]; question?: string;
  stored?: { East: Kept; West: Kept }; /** The funnel itself is stored archived, or not. */ archived?: boolean; ms?: number;
}
/** Judges everything a press should have done, prints the one line, and gives back all that is wrong. */
export async function judge(t: Trial, one: Press, want: Want, say: string = one.state): Promise<string[]> {
  const { r } = t, p = r.page, bad: string[] = one.failed ? [one.failed] : [];
  // Wait until it is seen (or gone), then look again half a second later.
  for (const end = Date.now() + (want.ms ?? 3000); want.over !== undefined && Date.now() < end; await nap(50)) {
    const now = (await readOver(p)).texts; if (want.over === null ? !now.length : now.includes(want.over)) break; }
  if (want.marked) for (const end = Date.now() + (want.ms ?? 3000); Date.now() < end && (await marked(p)).join() !== want.marked;) await nap(50);
  await nap(500); await settle(p);
  if (want.over !== undefined) bad.push(...await overFaults(t, want.over));
  const texts = (await readOver(p)).texts, now = await marked(p), foreign = await browserWords(p);
  if (want.never && texts.includes(want.never)) bad.push("the silent press speaks: " + want.never);
  if (foreign.length) bad.push("words of browser or server: " + N(foreign));
  if (want.marked && now.join() !== want.marked) bad.push(`marked is ${N(now)} instead of ${want.marked}`);
  if (want.notMarked && now.includes(want.notMarked)) bad.push(`${want.notMarked} is marked too early`);
  const steps = t.log.slice(one.log), sent = writesOf(t, one), asked = askedOf(t, one), read = steps.findIndex(s => "read" in s);
  if (want.silent && sent.length) bad.push("something was sent: " + N(sent.map(brief)));
  if (want.silent && asked.length) bad.push("a question came: " + N(asked));
  if (want.again) {
    if (!sent.length) bad.push("the request didn't go out again");
    else if (!same(sent[0]!, want.again, !!want.first)) bad.push(`the first request is ${brief(sent[0]!)} instead of ${brief(want.again)}`);
    if (want.first && sent.length && read >= 0 && steps.findIndex(s => "write" in s) > read) bad.push("the request goes out after the list of sites was read");
  }
  if (want.names) { const named = asked.map(q => ["East", "West"].filter(x => new RegExp(`\\b${x}\\b`).test(q))); if (N(named) !== N([want.names])) bad.push(`the questions name ${N(named)} instead of once ${N(want.names)}`); }
  if (want.question && !asked.some(q => q.includes(want.question!))) bad.push(`no question ${N(want.question)}, asked ${N(asked)}`);
  const have = store(r), is = status(r);
  if (want.stored) for (const site of ["East", "West"] as const) if (N(have[site]) !== N(want.stored[site])) bad.push(`${site} is stored ${N(have[site])} instead of ${N(want.stored[site])}`);
  if (want.archived !== undefined && /^archived$/i.test(is) !== want.archived) bad.push(`the funnel is stored ${is}`);
  const requests = steps.map((s, i) => "read" in s ? "GET …/activation" : brief(s.write) + (read < 0 ? "" : i < read ? " (before the GET)" : " (after the GET)"));
  process.stdout.write(`T260 | ${[t.place, t.width, say, asked.map(q => q.replace(/\s+/g, " ").slice(0, 160)).join(" / ") || "no question", requests.join("; ") || "nothing sent", N(texts), now.join() || "none",
    `East ${shortly(have.East)}, West ${shortly(have.West)}, funnel ${is}`, bad.length ? "WRONG: " + bad.join("; ") : "ok"].join(" | ")}\n`);
  return bad;
}
/** The same, kept for the end of the case. */
export async function look(t: Trial, one: Press, want: Want, say: string = one.state): Promise<void> { t.faults.push(...(await judge(t, one, want, say)).map(x => `${say}: ${x}`)); }
export const note = (t: Trial, what: string, saw: unknown): void => { process.stdout.write(`T260 | ${t.place} | ${t.width} | ${what} | ${N(saw)}\n`); };

// ---- THE DESIGN of the bar and of OVER
/** A right OVER put in by the test, where the page has none: so every measure is proven on a page that lacks it. */
export const standIn = (p: Page, text: string) => run(p, `const v = five(); if (!v) throw new Error("the five tabs aren't found");
  const e = make("div", "box-sizing:border-box;width:100%;padding:7px 12px;background:#fff;color:#c0392b;font-family:Inter;font-size:11.5px;font-weight:600;line-height:16px", ${N(text)});
  e.setAttribute("data-t260-standin", ""); v.box.before(e); return true;`);
export const noStandIn = (p: Page) => p.evaluate(`document.querySelectorAll("[data-t260-standin]").forEach(e => e.remove())`);
/** E: OVER; B: the bar; chip(name); say(from, to): other words in OVER. */
const HANDS = `const E = document.querySelector("[data-t234-over]"), B = [...document.querySelectorAll(${N(BAR)})].find(seen);
  const chip = n => [...B.querySelectorAll("button, [role=radio]")].find(e => flat(e) === n);
  const say = (from, to) => { const n = texts(E)[0], was = n.data; n.data = was.replace(from, to); UNDO.push(() => { n.data = was; }); };`;
export async function plant<T>(p: Page, code: string, look: () => Promise<T>): Promise<T> {
  await run(p, `${HANDS} ${code}; return true;`); await settle(p);
  try { return await look(); } finally { await run(p, "return undo()"); await settle(p); }
}
export const RULES = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Clear", "Phone and computer"] as const;
export type Rule = typeof RULES[number];
export async function measure(t: Trial, state: State, want: string): Promise<Array<{ rule: Rule; says: string }>> {
  const p = t.r.page, out: Array<{ rule: Rule; says: string }> = [], f = (rule: Rule, says: string) => { out.push({ rule, says }); };
  for (const says of await overFaults(t, want)) f(/ times:/.test(says) ? "One place" : / says /.test(says) ? "Words" : "Phone and computer", says);
  const o = await readOver(p);
  if (o.texts.length) {
    const look = [o.colour, o.size, o.weight, o.ground].join(); if (look !== "#c0392b,11.5px,600,#ffffff") f("Look", "OVER is " + look + " instead of #c0392b,11.5px,600 on #ffffff");
    if (want === busy(state) && !o.texts[0]!.includes(`Press ${state} again`)) f("Clear", `OVER doesn't say to press ${state}: ${o.texts[0]}`);
  }
  // Nothing there is nothing right: these four judge OVER itself.
  else for (const rule of ["One place", "Words", "Look", "Clear"] as const) f(rule, "no OVER there to judge");
  for (const x of await browserWords(p)) f("Words", "a word of browser or server: " + x);
  const s = await run<{ tabs: string[]; missing: string[]; bars: number; chips: Array<{ name: string; top: number; bottom: number }>; wide: number; bottom: number }>(p, `${HANDS}
    const v = five(), chips = B ? [...B.querySelectorAll("button, [role=radio]")].filter(seen) : [];
    chips.forEach((e, i) => e.setAttribute("data-t260-chip", i));
    return { tabs: v ? v.tabs.map(flat) : [], missing: [["Back", /^Back\\b/], ["Preview", /^Preview\\b/], ["Publish", /^Publish\\b/], ["Save", /^Save\\b/]].filter(x => !topButton(x[1])).map(x => x[0]),
      bars: [...document.querySelectorAll(${N(BAR)})].filter(seen).length, chips: chips.map(e => ({ name: flat(e), top: at(e).top, bottom: at(e).bottom })),
      wide: document.documentElement.scrollWidth - innerWidth, bottom: B ? at(B).bottom - innerHeight : 1 };`);
  if (s.tabs.join() !== "Screens,Look,Logic,Data,Launch") f("Funnel editor", "the tabs are " + s.tabs.join(", "));
  if (s.missing.length) f("Funnel editor", "not there above the tabs: " + s.missing.join(", "));
  if (s.bars !== 1) f("One place", `Funnel status stands there ${s.bars} times`);
  if (s.chips.map(c => c.name).join() !== "Draft,Active,Archived") f("Controls", "the bar holds " + s.chips.map(c => c.name).join(", "));
  const now = await marked(p); if (now.length !== 1) f("Controls", `${now.length} states are marked: ${now.join(", ")}`);
  if (s.bottom > 0) f("Minimal", `the bar Funnel status ends ${Math.round(s.bottom)} px under the window without scrolling`);
  if (s.wide > 1) f("Phone and computer", `the page is ${s.wide} px wider than the window`);
  if (Math.max(...s.chips.map(c => c.top)) - Math.min(...s.chips.map(c => c.top)) > 1) f("Phone and computer", "the three states aren't in one row: " + N(s.chips));
  for (const [i, c] of s.chips.entries()) { const cut = await notWhole(p.locator(`[data-t260-chip="${i}"]`)); if (cut) f("Phone and computer", c.name + " isn't whole: " + cut); }
  return out;
}
export const DESIGN_FAULTS: Array<[Rule, string, string]> = [
  ["Funnel editor", "the tab Logic hidden", `put(five().tabs[2], { display: "none" })`],
  ["One place", "OVER twice", "twin(E)"],
  ["Words", "a word of the browser in OVER", `say(/^.*$/, "Failed to fetch")`],
  ["Controls", "every state painted as marked", `for (const n of ["Draft", "Active", "Archived"]) put(chip(n), { "background-color": "#1b3a5c" })`],
  ["Look", "OVER pink, 17 px", `put(E, { color: "#ff00aa", "font-size": "17px" })`],
  ["Look", "OVER on a yellow ground", `put(E, { "background-color": "#fff8e1" })`],
  ["Minimal", "the bar 3000 px further down", "by(B, 0, 3000)"],
  ["Clear", "another state's name in OVER", `say(/Press \\w+/, "Press Active")`],
  ["Phone and computer", "OVER pushed out of the window", "by(E, innerWidth, 0)"],
  ["Phone and computer", "OVER cut off at 90 px", `put(E, { width: "90px", "max-width": "90px", overflow: "hidden", "white-space": "nowrap" })`],
  ["Phone and computer", "Archived in a second row", `by(chip("Archived"), 0, 40)`],
];
export function noteFault(rule: string, screen: string, width: number, what: string, says: string): void {
  const dir = process.env.DESIGN_PICS; if (!dir) return;
  mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `${rule}: ${what}, planted in ${screen} at ${width}, and it was seen: ${says}\n`);
}
/** To the end of the check's list. */
export async function toEnd(p: Page): Promise<void> {
  await p.locator(PANEL).evaluate((e: any) => { for (let up = e; up; up = up.parentElement) if (/auto|scroll/.test(e.ownerDocument.defaultView.getComputedStyle(up).overflowY) || up === e.ownerDocument.scrollingElement) up.scrollTop = up.scrollHeight; });
  await settle(p);
}
