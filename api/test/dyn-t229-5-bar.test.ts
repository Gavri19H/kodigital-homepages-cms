// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T229, repair 1: P1 the name in the funnel's bar, P2 the second row of Data beside the one of Launch, P3 the second press of a real mouse. Expected values from the page of the repair only.
import { exactWait } from "./helpers/page-ready";
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { enter, flip, js, openName, press, startWorld, there, until, type World } from "./helpers/dyn-t133-page";
import { noteWindows, question } from "./helpers/dyn-t229-question";
import { answers, dot, settle } from "./helpers/dyn-t229-pieces";
import * as conn from "./helpers/dyn-t129-page";
import { noteBreak } from "./helpers/cms-design";
import { addSite } from "./helpers/x06-a2-sqlite";
import { editSection } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
for (const [n, x] of Object.entries({ enter, flip, js, openName, press, startWorld, there, until, noteWindows, question, answers, dot, settle, noteBreak, addSite, editSection })) if (typeof x !== "function") throw new Error(`dyn-t229-5-bar: ${n} is ${typeof x}`);

const N = JSON.stringify, T = { timeout: 240_000 };
let w: World, wrong: string[];
afterEach(async () => { await w?.close(); w = null; });
const step = async (what: string, go: () => Promise<unknown>) => { try { const s = await go(); if (typeof s === "string" && s) wrong.push(what + ": " + s); return true; } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 700)); return false; } };
const photo = async (name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w.page.screenshot({ path: `${dir}/t229-5-${name}-${w.page.viewportSize()!.width}.png` }).catch(() => {}); } };
const end = (row: string) => { const text = `${row}: ${N(wrong)}`; process.stdout.write(text + "\n"); expect(wrong, text).toEqual([]); };
const FRAMES = "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))";
/** Puts one fault into the page (a style and, with `thing`, an element #t229-thing that says it), asks the same check again, notes the new message, takes it out. */
async function plant(rule: string, what: string, css: string, check: () => Promise<string[]>, thing = "") {
  const old = await check(); await w.page.evaluate(`{ const s = document.createElement("style"); s.id = "t229-plant"; s.textContent = ${N(css)}; document.head.append(s); if (${N(thing)}) { const d = document.createElement("div"); d.id = "t229-thing"; d.textContent = ${N(thing)}; document.body.append(d); } } ${FRAMES}`);
  const red = (await check()).find(x => !old.includes(x)); await w.page.evaluate(`document.getElementById("t229-plant").remove(); document.getElementById("t229-thing")?.remove(); ${FRAMES}`);
  if (red) noteBreak(rule, what, red); else wrong.push(`blind for ${rule}: ${what}`);
}

// P1 ------------------------------------------------------------------------------------------------------------
const NAMES = ["Cover", "Spring", "Member cover", "W".repeat(60)], STATUS = ["Active", "Draft", "Archived"];
/** The bar as it stands: name, status, dot, every button; the name's own width is the one of its letters, uncut. */
const readBar = (name: string) => js<any>(w.page, `(() => {
  const clean = s => (s || "").replace(/\\s+/g, " ").trim(), r1 = x => Math.round(x * 10) / 10, own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const box = e => { const b = e.getBoundingClientRect(); return { left: r1(b.left), right: r1(b.right), top: r1(b.top), bottom: r1(b.bottom) }; };
  const seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 0 && b.height > 0; };
  const top = [...document.querySelectorAll("body *")].filter(e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= 48 && seen(e); });
  const text = (e, tag) => { if (!e) return null; e.setAttribute("data-t229-" + tag, ""); const r = document.createRange(); r.selectNodeContents(e); const letters = r.getBoundingClientRect(), b = e.getBoundingClientRect(), s = getComputedStyle(e);
    let right = b.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth); for (let p = e.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") right = Math.min(right, p.getBoundingClientRect().right);
    return { ...box(e), letters: r1(letters.width), cut: letters.left + letters.width > right + 0.6 || e.scrollWidth > e.clientWidth + 1 && s.display !== "inline", dots: s.textOverflow === "ellipsis" && s.whiteSpace.includes("nowrap") && s.overflowX !== "visible", colour: s.color, font: s.fontSize + " " + s.fontWeight, ground: s.backgroundColor }; };
  for (const a of ["name", "state"]) for (const e of document.querySelectorAll("[data-t229-" + a + "]")) e.removeAttribute("data-t229-" + a);
  const name = text(top.find(e => own(e) === ${N(name)}), "name"), word = e => /^(active|draft|archived)$/i.test(clean(e.innerText)), chip = top.filter(e => word(e) && !e.matches("button, a")).filter((e, i, l) => !l.some(x => x !== e && e.contains(x)))[0];
  const state = text(chip, "state"), stateSays = chip ? clean(chip.innerText) : "nothing; in the bar: " + top.map(e => e.tagName + "." + e.className + " " + clean(e.innerText)).join(" | ").slice(0, 700);
  // ⋯ by its words or its spoken name, whatever element it is: the one a person presses, else the one with the drawn frame.
  const CLICK = "button, a, summary, [role=button]", mores = top.filter(e => /^(⋯|⋮|…|•••|···|\\.\\.\\.)$/.test(clean(e.innerText)) || !/\\w/.test(clean(e.innerText)) && /\\b(actions|more|menu|options)\\b/i.test(e.getAttribute("aria-label") || e.getAttribute("title") || "")), more = mores.find(e => e.matches(CLICK)) || mores.find(e => parseFloat(getComputedStyle(e).borderTopWidth) > 0) || mores.at(-1);
  const d = top.find(e => e.matches(".studio-unsaved")), buttons = top.filter(e => e === more || e.matches("button, a, [role=button]") && !e.matches("[data-t229-name]")).map(e => ({ says: clean(e.innerText) || clean(e.getAttribute("aria-label")), ...box(e) })).sort((a, b) => a.left - b.left);
  return { name, state, stateSays, dot: d ? box(d) : null, buttons, wide: document.documentElement.scrollWidth }; })()`);
/** The buttons at 390 as the pictures of the build before the repair show them (left, right). */
const TODAY390 = [[12, 33], [162, 197], [205, 271], [279, 333], [341, 378]];
/** 1280 before the repair, measured by the run on ac087c51a: nothing changes there. */
const TODAY1280: Record<string, string> = {};
const brief = (b: any) => N([b.name && [b.name.left, b.name.right, b.name.top, b.name.bottom, b.name.cut], b.state && [b.state.left, b.state.right, b.state.top, b.state.bottom], b.dot && [b.dot.left, b.dot.right], b.buttons.map((x: any) => [x.left, x.right, x.top, x.bottom])]);
async function barFaults(name: string, status: string, dotted: boolean, width: number, log = false): Promise<string[]> {
  const b = await readBar(name), out: string[] = [], key = `${name.length > 20 ? "60 W" : name}, ${status}, ${dotted ? "dot" : "no dot"}`, no = (what: string, saw: unknown) => out.push(`${key}: ${what}; saw ${N(saw)}`);
  if (log) process.stdout.write(`P1 ${width} ${key} ${brief(b)}\n`);
  if (!b.name) return [`${key}: no name in the bar; saw ${N(b)}`]; if (!b.state || b.stateSays.toLowerCase() !== status.toLowerCase()) return [`${key}: the status isn't ${status}; saw ${N(b.stateSays)}`];
  if (b.state.cut) no("the status isn't whole", b.state); if (dotted !== !!b.dot) no(dotted ? "no dot" : "a dot", b.dot);
  if (b.dot && (Math.abs(b.dot.right - b.dot.left - 6) > 0.6 || b.dot.left < b.name.right - 0.6 && b.dot.right > b.name.left || b.dot.left < b.state.right - 0.6 && b.dot.right > b.state.left + 0.6)) no("the dot isn't whole beside name and status", [b.name, b.dot, b.state]);
  const mids = [b.name, b.state, ...(b.dot ? [b.dot] : []), ...b.buttons].map((x: any) => (x.top + x.bottom) / 2); if (Math.max(...mids) - Math.min(...mids) > 4) no("the bar isn't one row", mids);
  if (b.wide > width) no("the page is wider than the window", b.wide);
  if (b.name.cut && !b.name.dots) no("the cut name doesn't end in …", b.name);
  if (width === 390) {
    const play = b.buttons.filter((x: any) => x.left > b.name.left)[0], last = Math.max(b.state.right, b.name.right, b.dot?.right ?? 0), free = play.left - 8 - last;
    if (N(b.buttons.map((x: any) => [Math.round(x.left), Math.round(x.right)])) !== N(TODAY390) && b.buttons.some((x: any, i: number) => !TODAY390[i] || Math.abs(x.left - TODAY390[i][0]) > 1 || Math.abs(x.right - TODAY390[i][1]) > 1) || b.buttons.length !== 5) no("the buttons don't stand as before", b.buttons);
    if (free < -0.6) no("less than 8 px before ▶", { last, play: play.left });
    if (b.name.cut && free > 1.5) no(`the name is cut while ${Math.round(free * 10) / 10} px stand free before ▶`, { name: b.name, last, play: play.left });
    if (name === "Cover" && status === "Active" && b.name.cut) no("Cover isn't whole beside Active", b.name);
  } else {
    if (name.length < 20 && b.name.cut) no("the name isn't whole", b.name);
    if (TODAY1280[key] && TODAY1280[key] !== brief(b)) no("1280 changed, before " + TODAY1280[key], brief(b));
  }
  return out;
}
/** One state in the store; then the page is loaded anew, on Name. A site that is on makes the page show Active. */
async function state(name: string, status: string) {
  w.kit.database.prepare("UPDATE leadgen_quotes SET quote_name = ?, status = ? WHERE id = ?").run(name, status === "Archived" ? "archived" : "draft", w.quoteRow().id);
  w.kit.database.prepare("UPDATE leadgen_site_quotes SET enabled = ? WHERE site_id = 'harbour'").run(status === "Active" ? 1 : 0);
  await openName(w); await settle(w.page);
}

// P2 ------------------------------------------------------------------------------------------------------------
/** The line at a row's foot as it is drawn: one column of pixels, 8 px from the row's right end, from the row's middle to 2 px below its box; the first pixels of another colour than the ground. */
async function drawnLine(row: { right: number; top: number; bottom: number }): Promise<string> {
  const x = Math.round(row.right) - 8, y = Math.round((row.top + row.bottom) / 2), height = Math.round(row.bottom) + 2 - y;
  const png = (await w.page.screenshot({ clip: { x, y, width: 1, height } })).toString("base64");
  const column = await w.page.evaluate(`(async () => { const im = await createImageBitmap(new Blob([Uint8Array.from(atob(${N(png)}), c => c.charCodeAt(0))], { type: "image/png" })), c = document.createElement("canvas"); c.width = im.width; c.height = im.height; const g = c.getContext("2d"); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, 1, im.height).data; return Array.from({ length: im.height }, (_, i) => [...d.slice(i * 4, i * 4 + 3)].join(", ")); })()`) as string[];
  if (column.length !== height) throw new Error(`the column has ${column.length} pixels, not ${height}`);
  const from = column.findIndex(c => c !== column[0]); if (from < 0) return `none under the ground rgb(${column[0]})`;
  let to = from; while (column[to + 1] === column[from]) to++;
  return `y ${y + from}, ${to - from + 1}px rgb(${column[from]})`;
}

// P3 ------------------------------------------------------------------------------------------------------------
const USE = /^Use for (whole )?funnel$/, ASK = { title: "Use this look for every button in this funnel?", line: "Parts with their own look keep it.", action: "Use" };
const tap = async (find: string, what: string) => { if (!await until(w.page, () => js<boolean>(w.page, `T133.hit(${find})`), Boolean, 5000)) throw new Error(`no ${what}; there stands: ${await there(w.page)}`); await w.page.locator("[data-t133-hit]").first().click({ timeout: 5000 }); await w.page.waitForTimeout(250); };
/** S2 as file 2 of this batch sets it up: the section Finish, part Button, Style, Outline, More, Use for funnel ready to press. */
const EVENTS = `for (const t of ["mousedown", "click", "dblclick"]) window.addEventListener(t, e => console.log("t229-event " + JSON.stringify({ in: window === top ? "page" : "canvas", t, detail: e.detail, at: Math.round(performance.timeOrigin + e.timeStamp), on: e.target.tagName + " " + (e.target.textContent || "").trim().slice(0, 24) })), true);`;
async function toUse() {
  const { page } = w; await page.goto(editSection(w.ids.Finish, w.quote), { waitUntil: "domcontentloaded" }); await page.locator('[data-outline-qid="go_finish"]').first().waitFor({ state: "attached", timeout: 15_000 }); await page.waitForTimeout(800); await settle(page);
  const row = page.locator('[data-outline-qid="go_finish"] [data-outline-row]').filter({ visible: true }).first(); if (!await row.count()) await tap("T133.press(/^Layers$/)[0]", "Layers"); await row.click({ timeout: 5000 }); await page.waitForTimeout(300);
  await tap("T133.press(/^Style$/)[0]", "tab Style"); await tap("T133.press(/^Outline$/)[0]", "option Outline");
  if (!await js<boolean>(page, `T133.press(${USE}).length > 0`)) await tap(`[...document.querySelectorAll("summary")].filter(e => T133.seen(e) && e.textContent.trim() === "More").at(-1)`, "the fold More");
  if (!await until(page, () => js<boolean>(page, `T133.hit(T133.press(${USE})[0])`), Boolean, 4000)) throw new Error("no Use for funnel; there stands: " + await there(page));
  await page.locator("[data-t133-hit]").first().scrollIntoViewIfNeeded({ timeout: 5000 });
  if (!await until(page, () => js<boolean>(page, `T133.press(${USE})[0]?.disabled === false`), Boolean, 10_000)) throw new Error("Use for funnel stays disabled"); await settle(page);
}
/** The title Finish in the frame of the canvas, in the coordinates of the window. */
async function titleInCanvas() {
  for (const f of w.page.frames()) { if (f === w.page.mainFrame()) continue; const it = f.getByText("Finish", { exact: true }).filter({ visible: true }).first(); if (await it.count().catch(() => 0)) return { frame: f, box: (await it.boundingBox())! }; }
  throw new Error("no title Finish in a frame of its own; frames: " + w.page.frames().length);
}
const useButton = () => js<any>(w.page, `(() => { const e = T133.press(/^Use$/)[0]; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })()`);
/** What is picked, and every text box a person sees, in the page and in the canvas. */
async function picked() {
  const part = await js<string>(w.page, `T133.press && (document.body.innerText.match(/\\b(Button|Title|Section) · [^\\n]*/) || [])[0] || ""`), rows = await js<string[]>(w.page, `[...document.querySelectorAll("[data-outline-selected]")].filter(e => e.getAttribute("data-outline-selected") !== "false").map(e => (e.closest("[data-outline-qid]") || e.querySelector("[data-outline-qid]") || e).getAttribute("data-outline-qid"))`);
  const boxes: string[] = []; for (const f of w.page.frames()) boxes.push(...await f.evaluate(`[...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, [contenteditable]:not([contenteditable=false])")].filter(e => e.checkVisibility() && e.getBoundingClientRect().width > 1).map(e => e.tagName + " " + (e.name || e.id || e.getAttribute("aria-label") || (e.value ?? e.textContent)).slice(0, 40))`).catch(() => []) as string[]);
  const marked: string[] = []; for (const f of w.page.frames()) marked.push(await f.evaluate("String(getSelection() || '').trim()").catch(() => "") as string);
  return { part, rows, boxes, marked: marked.filter(Boolean) };
}
const TITLE = /^Title · /, stored = () => w.writes.filter(x => !/plan\b/.test(x.path)).map(x => `${x.method} ${x.path}`);

// Q ------------------------------------------------------------------------------------------------------------
const TABS = ["Funnel connections", "Event plan"];
/** Two refusals in the shape of the engine's own (400, issues with a message): a short reason, one of 21 words. */
const REASON = { short: "Name this connection.", long: "The event Purchase of Pine needs a transaction id, an amount and a currency before it can be sent to Amplitude." };
/** The one line of a refused Save in a panel of Data; there the server's own words never stand on the page. */
const LINE = "Not saved. Try again.";
/** All a person or a screen reader is told, in the page and its frames. */
const pageText = async () => { let all = ""; for (const f of w.page.frames()) all += " " + await f.evaluate(`document.body.innerText + " " + [...document.querySelectorAll("body *")].map(e => [e.title, e.getAttribute("aria-label"), e.getAttribute("aria-description"), e.placeholder, e.value].filter(x => typeof x === "string").join(" ")).join(" ")`).catch(() => ""); return all.replace(/\s+/g, " ").toLowerCase(); };
const wordsOf = (t: string) => new Set(t.toLowerCase().match(/[a-z0-9]+/g) ?? []);
/** How often each word stands: a word of the server counts as shown when it stands more often than before the refusal, also when the page knew it already. */
const countOf = (t: string) => { const n = new Map<string, number>(); for (const x of t.toLowerCase().match(/[a-z0-9]+/g) ?? []) n.set(x, (n.get(x) ?? 0) + 1); return n; };
/** The planted word is really seen: nothing lies over its middle. */
const thingSeen = () => js<boolean>(w.page, `(() => { const e = document.getElementById("t229-thing"); if (!e) return true; const b = e.getBoundingClientRect(); return b.width > 1 && document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2) === e; })()`);
/** Scrolls what a person can scroll until the words stand in it; `back` puts all of it back. */
const reach = () => js(w.page, `(() => { const e = document.querySelector("[data-t229-q=said]"), was = window.t229was = []; if (!e) return 0;
  for (let p = e.parentElement; p; p = p.parentElement) { const root = p === document.scrollingElement, flow = getComputedStyle(p).overflowY; if (root ? flow === "hidden" : !/auto|scroll/.test(flow)) continue;
    const b = e.getBoundingClientRect(), c = root ? { top: 0, bottom: innerHeight } : p.getBoundingClientRect(), by = b.bottom > c.bottom ? b.bottom - c.bottom + 4 : b.top < c.top ? b.top - c.top - 4 : 0; if (by) { was.push([p, p.scrollTop]); p.scrollTop += by; } } return was.length; })()`);
const back = () => js(w.page, `(() => { for (const [p, top] of window.t229was || []) p.scrollTop = top; return 1; })()`);
/** Data's head: the two labels, every Save of Data (not the bar's), the words `said`; each with its box and its letters; then everything that stands over one of them. Boxes are compared only as far as they can be seen: cut to every ancestor that clips them. */
const readHead = (said: string) => js<any>(w.page, `(() => { const r1 = x => Math.round(x * 10) / 10, clean = s => (s || "").replace(/\\s+/g, " ").trim(), rect = b => ({ left: r1(b.left), right: r1(b.right), top: r1(b.top), bottom: r1(b.bottom) });
  const seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1 && getComputedStyle(e).clipPath !== "inset(50%)" && !e.closest("script, style, option, svg *"); };
  const all = [...document.querySelectorAll("body *")].filter(seen), PRESS = "button, a, summary, [role=button], [role=tab]", own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const letters = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const whole = e => { const l = letters(e), out = []; if (l.left < -0.6 || l.right > innerWidth + 0.6) out.push("letters outside the window"); const b = e.getBoundingClientRect(); if (b.left < -0.6 || b.right > innerWidth + 0.6) out.push("outside the window");
    for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p), c = p.getBoundingClientRect(); if (s.display === "inline") continue; if (s.overflowX !== "visible" && (l.left < c.left - 0.6 || l.right > c.right + 0.6) || s.overflowY !== "visible" && (l.top < c.top - 2 || l.bottom > c.bottom + 2)) { out.push("cut by " + p.tagName + "." + p.className); break; } } return out; };
  for (const e of document.querySelectorAll("[data-t229-q]")) e.removeAttribute("data-t229-q");
  const one = (e, kind) => { e.setAttribute("data-t229-q", kind); return { kind, e, says: clean(e.innerText).slice(0, 160), box: rect(e.getBoundingClientRect()), letters: rect(letters(e)), faults: whole(e), colour: getComputedStyle(e).color }; };
  const labels = ${N(TABS)}.map(t => all.find(e => e.matches(PRESS) && clean(e.innerText) === t)).filter(Boolean).map(e => one(e, "label"));
  const saves = all.filter(e => e.matches(PRESS) && /^Save( settings)?$/.test(clean(e.innerText)) && e.getBoundingClientRect().top > 48).map(e => one(e, "save"));
  // The innermost element that says the line: a wrapper isn't it, even when the child between them has no box of its own (display: contents).
  const says = all.filter(e => clean(e.innerText).includes(${N(said)})), inner = says.filter(e => !says.some(c => c !== e && e.contains(c))), words = inner.map(e => one(e, "said"));
  const keys = [...labels, ...saves, ...words], things = all.filter(e => e.matches(PRESS) || own(e)), over = [];
  const cut = (e, own) => { const b = own ? letters(e) : e.getBoundingClientRect(); let { left, right, top, bottom } = b, pos = own ? "static" : getComputedStyle(e).position;
    for (let p = own ? e : e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p), holds = s.transform !== "none" || s.filter !== "none" || /paint|layout|strict|content/.test(s.contain);
      if (pos === "fixed" && !holds || pos === "absolute" && s.position === "static" && !holds) continue; pos = s.position; if (s.display === "inline" || s.display === "contents") continue;
      const c = p.getBoundingClientRect(), x = c.left + p.clientLeft, y = c.top + p.clientTop; if (s.overflowX !== "visible") { left = Math.max(left, x); right = Math.min(right, x + p.clientWidth); } if (s.overflowY !== "visible") { top = Math.max(top, y); bottom = Math.min(bottom, y + p.clientHeight); } }
    return { left, right, top, bottom }; };
  const kept = new Map(), place = e => { if (!kept.has(e)) kept.set(e, cut(e, !e.matches(PRESS))); return kept.get(e); }, left = b => b.right - b.left > 1 && b.bottom - b.top > 1;
  for (const k of keys) for (const t of things) { if (k.e.contains(t) || t.contains(k.e)) continue; const a = place(k.e), b = place(t), x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 1 && y > 1) over.push(k.says.slice(0, 40) + " and " + clean(t.innerText).slice(0, 40) + " share " + r1(x) + " x " + r1(y) + " px"); }
  const beside = words.flatMap(k => things.filter(t => left(place(t)) && !k.e.contains(t) && !t.contains(k.e) && Math.min(k.letters.bottom, place(t).bottom) - Math.max(k.letters.top, place(t).top) > 1).map(t => clean(t.innerText).slice(0, 40)));
  const plain = l => l.map(({ e, ...x }) => x), told = [...new Set(all.filter(e => e.matches("[role=alert], [role=status], .form-error")).map(e => clean(e.innerText)).filter(Boolean))];
  const reds = all.filter(e => { const [r = 0, g = 0, b = 0] = (getComputedStyle(e).color.match(/[\\d.]+/g) || []).map(Number); return own(e) && r > 150 && g < 100 && b < 100 && left(cut(e, true)); }).map(e => clean(e.innerText).slice(0, 240));
  const covered = words.flatMap(k => [0.05, 0.5, 0.95].map(n => document.elementFromPoint(k.letters.left + n * (k.letters.right - k.letters.left), (k.letters.top + k.letters.bottom) / 2)).filter(t => t && !k.e.contains(t) && !t.contains(k.e)).map(t => t.tagName + " " + clean(t.innerText).slice(0, 40)));
  const card = all.filter(e => { const s = getComputedStyle(e); return parseFloat(s.borderLeftWidth) >= 1 && parseFloat(s.borderTopLeftRadius) > 0 && e.getBoundingClientRect().width > innerWidth * 0.8; }).map(e => r1(e.getBoundingClientRect().left))[0] ?? null;
  return { reds, covered, card, high: innerHeight, labels: plain(labels), saves: plain(saves), words: plain(words), over: [...new Set(over)], beside, told, wide: document.documentElement.scrollWidth }; })()`);
/** Labels, Save and words whole, nothing over another; `was` = where the labels stood without a change; `red` = the words are a refusal in the head; `line` = they are the one line of a refused Save near the panel's own Save. */
async function headFaults(key: string, said: string, width: number, o: { was?: any; red?: boolean; line?: boolean; log?: boolean } = {}): Promise<string[]> {
  const h = await readHead(said), out: string[] = [], no = (what: string, saw: unknown) => out.push(`${key}: ${what}; saw ${N(saw)}`);
  if (o.log) process.stdout.write(`Q ${width} ${key} ${N(h)}\n`);
  if (h.labels.length !== 2) no("the two labels don't stand", h.labels); if (!h.saves.length) no("no Save in Data", h.told);
  for (const x of [...h.labels, ...h.saves, ...h.words]) if (x.faults.length) no(`“${x.says}” isn't whole`, x);
  if (h.over.length) no("one thing over another", h.over); if (h.wide > width) no("the page is wider than the window", h.wide);
  if (o.was) for (const [i, l] of h.labels.entries()) { const b = o.was.labels[i]?.box; if (!b || Object.keys(b).some(k => Math.abs(b[k] - l.box[k]) > 0.6)) no(`${l.says} doesn't stand where it stood without a change`, [b, l.box]); }
  if (o.red) {
    if (h.words.length !== 1) no("the reason of the refusal doesn't stand once", h.told);
    for (const x of h.words) {
      const [r = 0, g = 0, b = 0] = (x.colour.match(/[\d.]+/g) ?? []).map(Number); if (!(r > 150 && g < 100 && b < 100)) no("the reason isn't red", x.colour);
      if (width === 390 && h.labels.length) {
        const mid = (y: any) => (y.box.top + y.box.bottom) / 2, head = [...h.labels, ...h.saves.filter((y: any) => Math.abs(mid(y) - mid(h.labels[0])) < 60)], low = Math.max(...head.map((y: any) => y.box.bottom));
        if (x.letters.top < low - 0.6) no("the reason doesn't stand under labels and Save", { reason: x.letters, low }); if (h.beside.length) no("the reason has no row of its own", h.beside);
        if (Math.abs(x.letters.left - h.labels[0].box.left) > 1.5) no("the reason doesn't begin at the left edge of the labels", [x.letters.left, h.labels[0].box.left]);
      }
    }
  }
  if (o.line) {
    await reach(); const r = await readHead(said); await back(); const save = r.saves[0]?.box, mid = (b: any) => (b.top + b.bottom) / 2;
    if (r.words.length !== 1 || r.words[0].says !== said) no("the line doesn't stand once and alone", [r.words.map((x: any) => x.says), r.told]);
    if (r.reds.length !== 1 || r.reds[0] !== said) no("not exactly one red line", r.reds); if (r.covered.length) no("something lies over the line", r.covered);
    for (const x of r.words) {
      if (x.faults.length) no(`“${x.says}” isn't whole where it is reached`, x); if (x.letters.top < -0.6 || x.letters.bottom > r.high + 0.6) no("the line isn't in the window, by scrolling neither", [x.letters, r.high]);
      if (!save) continue; const under = x.letters.top - save.bottom, side = Math.max(save.left - x.letters.right, x.letters.left - save.right), from = r.card ?? r.labels[0]?.box.left;
      if (width === 390) {
        if (under < -0.6 || under > 40) no("the line doesn't stand right under the panel's Save", { line: x.letters, save }); if (r.beside.length) no("the line has no row of its own", r.beside);
        if (!(Math.abs(x.letters.left - from) <= 1.5)) no("the line doesn't begin at the left edge of the card", [x.letters.left, from]);
      } else if (side < 0 || side > 40 || Math.abs(mid(x.letters) - mid(save)) > 4) no("the line doesn't stand beside the panel's Save on one height", { line: x.letters, save });
    }
  }
  return out;
}
const tabOf = async (t: string) => { await conn.press(w.page, t); await w.page.mouse.move(3, w.page.viewportSize()!.height - 3); await w.page.waitForTimeout(350); await settle(w.page); };
/** Data with the connection Pine; where the labels stand; then Pine gets another name, not saved. */
async function unsavedData(width: number) {
  w = await conn.startWorld(width, { have: ["Pine"] }) as any; noteWindows(w.page); await conn.enter(w as any); const was: any = {};
  for (const t of [...TABS].reverse()) { await tabOf(t); was[t] = await readHead("Unsaved changes"); if (was[t].labels.length !== 2) throw new Error("Data without its two labels: " + N(was[t])); if (was[t].words.length) wrong.push(`${t}: Unsaved changes stands before a change`); }
  await conn.opened(w as any, "Pine"); await conn.set(w.page, /^name$/i, "Pine two"); await conn.done(w.page); await settle(w.page); return was;
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`T229 Q1 ${width}: Data's head with something unsaved`, T, async () => {
    wrong = [];
    await step("unsaved", async () => { const was = await unsavedData(width);
      for (const t of TABS) { await tabOf(t); wrong.push(...await headFaults(`unsaved, ${t}`, "Unsaved changes", width, { was: was[t], log: true })); }
      await photo("q-unsaved"); if (w.writes.some(x => /connectors/.test(x.path))) wrong.push("written before Save");
      const check = () => headFaults("unsaved, Event plan", "Unsaved changes", width, { was: was["Event plan"] });
      await plant("Q1", `${width}: Save over the labels`, "[data-t229-q=save] { position: fixed !important; left: 14px !important; top: 90px !important; transition: none !important }", check);
      await plant("Q1", `${width}: a label cut`, "[data-t229-q=label] { width: 40px !important; min-width: 0 !important; flex: 0 0 40px !important; overflow: hidden !important; white-space: nowrap !important; transition: none !important }", check);
      const at = (await readHead("Unsaved changes")).words.at(-1).letters;
      await plant("Q1", `${width}: a + over Unsaved changes`, `#t229-thing { position: fixed; z-index: 99; left: ${at.left + 20}px; top: ${at.top}px }`, async () => (await check()).filter(x => /one thing over another.*Unsaved changes and \+/.test(x)), "+"); });
    end(`T229 Q1 ${width}`);
  });

  it(`T229 Q2 ${width}: Data after a refused Save, a short reason and a long one: one line, no word of the server`, T, async () => {
    wrong = [];
    await step("refused", async () => { const was = await unsavedData(width); await tabOf("Event plan"); let reason = ""; const before = countOf(await pageText()), ours = wordsOf(LINE);
      const it = await answers({ ask: (path: string, init: any) => w.kit.ask(path, init) } as any, Object.assign(w.page, { sent: [] }) as any, (method: string, path: string) => method === "PUT" && /connectors/.test(path),
        () => Response.json({ error: reason, issues: [{ path: "plan[0].cells[0].fields", code: "invalid", message: reason }] }, { status: 400 }));
      for (const size of ["short", "long"] as const) await step(size, async () => { reason = REASON[size]; it.way = "refused"; const n = it.asked.length;
        await w.page.locator("[data-l11-save]:visible").first().click({ timeout: 5000 }); if (!await until(w.page, () => it.asked.length > n && it.asked.at(-1)!.status === 400, Boolean, 8000)) throw new Error("Save asked nothing; " + N(it.asked.map(a => [a.path, a.status])));
        await until(w.page, async () => (await readHead(LINE)).words.length, Boolean, 4000); await w.page.mouse.move(3, w.page.viewportSize()!.height - 3); await w.page.waitForTimeout(350); await settle(w.page);
        const check = async (log = false) => { const out = await headFaults(`refused, ${size}`, LINE, width, { was: was["Event plan"], line: true, log }), text = await pageText(), now = countOf(text);
          const told = [...wordsOf(`${reason} cells invalid`)].filter(x => x.length > 2 && !ours.has(x) && (now.get(x) ?? 0) > (before.get(x) ?? 0)); if (told.length || text.includes(reason.toLowerCase())) out.push(`refused, ${size}: words of the server's reason stand on the page; saw ${N(told)}`); return out; };
        wrong.push(...await check(true)); await photo(`q-refused-${size}`); // the long refusal is the answer to a second press of the same Save
        if (!/pine two/.test(await pageText())) wrong.push(`${size}: the name typed before Save is gone`); if (!await w.page.locator("[data-l11-save]:visible").first().isEnabled()) wrong.push(`${size}: no second Save is possible`);
        if (size === "long") { const only = (re: RegExp) => async () => (await check()).filter(x => re.test(x)), at = (await readHead(LINE)).words[0]?.letters ?? { left: 0, right: 0 };
          await plant("Q2", `${width}: the line cut`, "[data-t229-q=said] { display: block !important; width: 90px !important; max-width: 90px !important; overflow: hidden !important; white-space: nowrap !important; transition: none !important }", only(/isn't whole/));
          await plant("Q2", `${width}: the line 30 px off the window`, `[data-t229-q=said] { position: relative !important; left: ${width === 390 ? -30 - at.left : width + 30 - at.right}px !important; transition: none !important }`, only(/isn't whole/));
          await plant("Q2", `${width}: a word of the server shown`, "#t229-thing { position: fixed !important; z-index: 2147483647 !important; left: 40px !important; top: 300px !important; padding: 4px !important; background: rgb(255, 255, 255) !important; color: rgb(192, 57, 43) !important }", async () => { if (!await thingSeen()) { wrong.push("the planted word isn't seen on the page"); return []; } return only(/words of the server/)(); }, "transaction");
        } }); });
    end(`T229 Q2 ${width}`);
  });

  it(`T229 Q4 ${width}: Data's head with a setting of Look unsaved, then Save settings refused there, short and long`, T, async () => {
    wrong = [];
    await step("head", async () => { w = await conn.startWorld(width, { have: ["Pine"] }) as any; noteWindows(w.page); await conn.enter(w as any); const p = w.page, dark = p.locator('[data-insp-control="theme-popups/pop-up-frame/backdrop-darkness"] input').first(), log = (what: string, saw: unknown) => process.stdout.write(`Q4 ${width} ${what} ${N(saw)}\n`);
      const go = (sel: string) => p.locator(`${sel}:visible`).first().click({ timeout: 2000 });
      for (let i = 0; i < 10 && !await dark.isVisible(); i++) { await openPlace(p, "templates", { timeout: 2000 }).then(() => go("[data-template-view=settings]")).then(() => go("[data-insp-screen=theme-popups]")).catch(() => {}); await p.waitForTimeout(250); }
      if (!await dark.isVisible()) throw new Error("no way to the setting Backdrop darkness under Look; the page reads: " + (await pageText()).slice(0, 500));
      const old = await dark.inputValue(); await dark.click(); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.type(old === "40" ? "60" : "40", { delay: 15 }); await p.keyboard.press("Tab"); await settle(p);
      const save = p.locator("[data-insp-host-save]:visible").first(); if (!await until(p, () => save.isVisible(), Boolean, 4000)) throw new Error("no Save settings after the change; the page reads: " + (await pageText()).slice(0, 500));
      const asks = p.locator("dialog[open], [role=dialog]:visible, [role=alertdialog]:visible"), went = await openPlace(p, "dyn-connectors", { timeout: 4000 }).then(() => "", e => (e as Error).message.slice(0, 200)); await p.waitForTimeout(400);
      if (await asks.count()) { const ask = asks.last(), all = (await ask.getByRole("button").allInnerTexts()).map(x => x.trim()), yes = all.find(x => /keep|stay|leave|go|open|continue|yes/i.test(x) && !/discard|cancel|delete/i.test(x)); log("a question on the way to Data", [await ask.innerText(), all, yes]); if (!yes) throw new Error("a question with no answer that keeps the change: " + N(all)); await ask.getByRole("button", { name: yes, exact: true }).click(); await p.waitForTimeout(400); }
      else log("no question of the page on the way to Data; the browser's", w.asked); await p.mouse.move(3, p.viewportSize()!.height - 3); await settle(p);
      if (!await until(p, () => save.isVisible(), Boolean, 4000)) throw new Error("Save settings doesn't stand in Data; " + went + "; the page reads: " + (await pageText()).slice(0, 500));
      /** Everything of the head inside the window from top to foot, Save settings beside or under the labels. */
      const inHead = async (key: string, said: string) => { const h = await readHead(said), out: string[] = [], mid = (x: any) => (x.box.top + x.box.bottom) / 2, near = h.saves.filter((x: any) => h.labels[0] && Math.abs(mid(x) - mid(h.labels[0])) < 60);
        if (!near.length) out.push(`${key}: no Save settings in Data's head; saw ${N([h.saves, h.told])}`); for (const x of [...h.labels, ...near, ...h.words]) if (x.box.top < -0.6 || x.box.bottom > h.high + 0.6) out.push(`${key}: “${x.says}” is above or below the window; saw ${N(x.box)}`); return { h, near, out }; };
      const first = await readHead("Unsaved changes"), message = first.words.some((x: any) => x.letters.right > x.letters.left) ? "Unsaved changes" : first.told.find((x: string) => /unsaved|not saved/i.test(x)) ?? ""; log("the message in the head", [message, first.told]);
      if (!message) wrong.push("no message of an unsaved change in Data; saw " + N(first.told)); const calm = () => headFaults("head, unsaved", message || "Unsaved changes", width);
      wrong.push(...await headFaults("head, unsaved", message || "Unsaved changes", width, { log: true }), ...(await inHead("head, unsaved", message || "Unsaved changes")).out); await photo("q-head-unsaved");
      await plant("Q4", `${width}: Save settings over the labels`, "[data-t229-q=save] { position: fixed !important; left: 14px !important; top: 90px !important; transition: none !important }", calm);
      let reason = ""; const before = new Set<string>(first.reds), it = await answers({ ask: (path: string, init: any) => w.kit.ask(path, init) } as any, Object.assign(p, { sent: [] }) as any, (method: string, path: string) => /^(PUT|PATCH|POST)$/.test(method) && !/preview|\/plan\b|check|double-count|compare|test-link/.test(path),
        () => Response.json({ error: reason, issues: [{ path: "theme", code: "invalid", message: reason }] }, { status: 400 }));
      for (const size of ["short", "long"] as const) await step(size, async () => { reason = REASON[size]; const n = it.asked.length; it.way = "refused"; await save.click({ timeout: 5000 });
        if (!await until(p, () => it.asked.slice(n).some(a => a.status === 400), Boolean, 8000)) throw new Error("Save settings was not refused; " + N(it.asked.map(a => [a.path, a.way, a.status]))); await p.mouse.move(3, p.viewportSize()!.height - 3); await p.waitForTimeout(500); await settle(p);
        const find = async () => { const h = await readHead("Unsaved changes"); return h.reds.filter((x: string) => !before.has(x))[0] ?? h.told.find((x: string) => /could not|not saved/i.test(x)) ?? ""; }, said = await until(p, find, Boolean, 4000); log(`${size}, the line that is there`, [said, it.asked.map(a => [a.path, a.status])]); await photo(`q-head-refused-${size}`);
        if (!said) throw new Error("no red line after the refusal; the page reads: " + (await pageText()).slice(0, 500));
        const check = async (log = false) => { const out = await headFaults(`head, refused, ${size}`, said, width, { red: true, log }), { h, near, out: more } = await inHead(`head, refused, ${size}`, said); out.push(...more); if (h.covered.length) out.push(`head, refused, ${size}: something lies over the words; saw ${N(h.covered)}`);
          if (width === 1280) for (const x of h.words) { const l = x.letters, under = h.labels.length && l.top >= Math.max(...h.labels.map((y: any) => y.box.bottom)) - 0.6, beside = near.some((y: any) => Math.min(l.bottom, y.box.bottom) - Math.max(l.top, y.box.top) > 1 && (l.right <= y.box.left + 0.6 || l.left >= y.box.right - 0.6)); if (!under && !beside) out.push(`head, refused, ${size}: the words stand neither beside Save settings nor under the labels; saw ${N([l, near.map((y: any) => y.box)])}`); } return out; };
        wrong.push(...await check(true));
        if (size === "long") { const only = async () => (await check()).filter(x => /isn't whole/.test(x)), at = (await readHead(said)).words[0]?.letters ?? { right: 0 };
          await plant("Q4", `${width}: the words cut`, "[data-t229-q=said] { display: block !important; width: 60px !important; min-width: 0 !important; max-width: 60px !important; overflow: hidden !important; white-space: nowrap !important; transition: none !important }", only);
          await plant("Q4", `${width}: the words 30 px off the window`, `[data-t229-q=said] { position: relative !important; left: ${width + 30 - at.right}px !important; transition: none !important }`, only); } }); });
    end(`T229 Q4 ${width}`);
  });

  for (const status of STATUS) it(`T229 P1 ${width} ${status}: the name takes the free width, four names, with and without the dot`, T, async () => {
    wrong = []; w = await startWorld(width); noteWindows(w.page); addSite(w.kit.database as never, "harbour", "Harbour site", "finance");
    w.kit.database.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('harbour', ?, 0, 'cover')").run(w.quoteRow().id);
    for (const name of NAMES) await step(`${name.slice(0, 12)}, ${status}`, async () => {
      await state(name, status); wrong.push(...await barFaults(name, status, false, width, true));
      await flip(w.page, /^Home$/, "T133.name()"); await step("the dot", () => dot(w.page, true)); await settle(w.page); wrong.push(...await barFaults(name, status, true, width, true));
      if (status === "Active" || name === "Member cover") await photo(`p1-${name.slice(0, 6).trim()}-${status}`.toLowerCase());
      if (name === "Spring" && status === "Active") {
        const check = () => barFaults(name, status, true, width);
        await plant("P1", `${width}: the name held at 30 px`, "[data-t229-name] { max-width: 30px !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; display: block !important; flex: 0 0 30px !important; transition: none !important }", check);
        await plant("P1", `${width}: the status cut`, "[data-t229-state] { max-width: 24px !important; overflow: hidden !important; display: block !important; flex: 0 0 24px !important; transition: none !important }", check);
      }
    });
    end(`T229 P1 ${width} ${status}`);
  });

  it(`T229 P2 ${width}: the second row of Data is the one of Launch`, T, async () => {
    wrong = []; w = await startWorld(width, { versions: true }); noteWindows(w.page); await enter(w);
    const ROWS = { Launch: ["A/B", "Activation", "Analytics"], Data: ["Funnel connections", "Event plan"] };
    /** The row of these labels: its box is the widest one around them that holds nothing else; each label with every measure of its look. */
    const readBoxes = (tab: "Launch" | "Data") => js<any>(w.page, `(() => { const want = ${N(ROWS[tab])}, r1 = x => Math.round(x * 10) / 10, clean = s => (s || "").replace(/\\s+/g, " ").trim(), box = e => { const b = e.getBoundingClientRect(); return { left: r1(b.left), right: r1(b.right), top: r1(b.top), bottom: r1(b.bottom) }; };
      const seen = e => { const b = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && b.width > 1 && b.height > 1; }, all = [...document.querySelectorAll("button, a, [role=tab]")].filter(seen);
      const at = want.map(t => all.filter(e => clean(e.innerText) === t).sort((a, b) => box(a).top - box(b).top)[0]); if (at.some(e => !e)) return { missing: want.filter((t, i) => !at[i]) };
      let row = at[0].parentElement; while (!at.every(e => row.contains(e))) row = row.parentElement; const only = e => clean(e.innerText) === clean(row.innerText); while (row.parentElement !== document.body && only(row.parentElement)) row = row.parentElement;
      for (const e of document.querySelectorAll("[data-t229-row]")) e.removeAttribute("data-t229-row"); at.forEach(e => e.setAttribute("data-t229-row", ${N(tab)})); const s = getComputedStyle(row);
      const look = e => { const c = getComputedStyle(e), b = box(e); return { height: r1(b.bottom - b.top), top: b.top, corners: c.borderRadius, padding: c.padding, font: [c.fontFamily, c.fontSize, c.fontWeight, c.lineHeight, c.letterSpacing, c.textTransform].join(" "), colour: c.color, ground: c.backgroundColor, line: [c.borderTopWidth, c.borderRightWidth, c.borderBottomWidth, c.borderLeftWidth].join(" ") + (parseFloat(c.borderTopWidth) ? " " + c.borderTopColor : ""), shadow: c.boxShadow, opacity: c.opacity }; };
      return { row: { ...box(row), height: r1(box(row).bottom - box(row).top), ground: s.backgroundColor }, first: box(at[0]).left, gap: r1(box(at[1]).left - box(at[0]).right), labels: Object.fromEntries(at.map((e, i) => [want[i], look(e)])),
        above: Object.fromEntries(["Screens", "Look", "Logic", "Data", "Launch"].map(t => [t, box(all.find(e => clean(e.innerText) === t) ?? document.body)])) }; })()`);
    const readRow = async (tab: "Launch" | "Data") => { const it = await readBoxes(tab); if (it.row) it.row.line = await drawnLine(it.row); return it; };
    const away = async () => { await w.page.mouse.move(3, w.page.viewportSize()!.height - 3); await w.page.waitForTimeout(350); await settle(w.page); };
    const both: any = { Launch: {}, Data: {} };
    for (const tab of ["Launch", "Data"] as const) { await press(w.page, new RegExp(`^${tab}$`)); for (const label of ROWS[tab]) await step(`${tab}, ${label}`, async () => { await press(w.page, new RegExp(`^${label.replace("/", "\\/")}$`)); await away(); both[tab][label] = await readRow(tab); if (label !== "Analytics") await photo(`p2-${label.replace(/\W/g, "")}`.toLowerCase()); }); }
    process.stdout.write(`P2 ${width} rows ${N(both)}\n`);
    const apart = (what: string, a: any, b: any) => Object.keys(a).filter(k => typeof a[k] === "number" && typeof b[k] === "number" ? Math.abs(a[k] - b[k]) > 0.6 : N(a[k]) !== N(b[k])).map(k => `${what}, ${k}: Launch ${N(a[k])}, Data ${N(b[k])}`);
    /** Data, with `label` picked, against Launch with its first label picked. */
    const compare = (data: any, label: string) => { const l = both.Launch["A/B"]; if (!l?.labels || !data?.labels) return [`${label}: a row is missing: ${N([l?.missing, data?.missing])}`]; const other = ROWS.Data.find(x => x !== label)!;
      return [...apart(`${label} picked: the row`, l.row, data.row), ...apart(`${label} picked: the place`, { first: l.first, gap: l.gap }, { first: data.first, gap: data.gap }), ...apart(`${label} picked: the picked label`, l.labels["A/B"], data.labels[label]), ...apart(`${label} picked: the other label`, l.labels["Activation"], data.labels[other]), ...apart(`${label} picked: the five tabs`, l.above, data.above)]; };
    for (const label of ROWS.Data) wrong.push(...compare(both.Data[label], label));
    // The rule itself: a picked and another label are told apart, else the comparison says nothing.
    const l = both.Launch["A/B"]?.labels; if (l && l["A/B"].ground === l.Activation.ground) wrong.push("Launch: the picked label has the ground of the others");
    await step("back to Launch", async () => { await press(w.page, /^Launch$/); await press(w.page, /^A\/B$/); await away(); const again = await readRow("Launch"); return N(again) === N(both.Launch["A/B"]) ? "" : "Launch stands otherwise after Data: " + N(again); });
    await step("planted faults", async () => { await press(w.page, /^Data$/); await press(w.page, /^Funnel connections$/); await away(); const check = async () => compare(await readRow("Data"), "Funnel connections");
      await plant("P2", `${width}: the labels of Data 3 px taller`, "[data-t229-row=Data] { padding-bottom: 9px !important; transition: none !important }", check);
      await plant("P2", `${width}: the labels of Data with corners 2`, "[data-t229-row=Data] { border-radius: 2px !important; transition: none !important }", check);
      // The line, whichever element draws it: painted over in white, then in another grey.
      const { row } = await readBoxes("Data"), over = (colour: string) => `html::after { content: "" !important; position: fixed !important; z-index: 2147483647 !important; pointer-events: none !important; left: 0 !important; right: 0 !important; top: ${Math.round(row.bottom) - 3}px !important; height: 3px !important; background: linear-gradient(#fff 2px, ${colour} 2px) !important }`;
      await plant("P2", `${width}: Data without the line`, over("#fff"), check); await plant("P2", `${width}: the line of Data in another grey`, over("rgb(200, 205, 214)"), check); });
    end(`T229 P2 ${width}`);
  });

  // What lies under Use: the words of a part (the title), or an empty place of the canvas.
  for (const spot of ["title", "empty"] as const) it(`T229 P3 ${width} ${spot}: a real double click on Use counts once, also in the canvas behind`, T, async () => {
    wrong = []; w = await startWorld(width, { pages: 3, set: true }); noteWindows(w.page); const { page } = w, events: any[] = [];
    await page.addInitScript({ content: EVENTS }); page.on("console", m => { const x = m.text(); if (x.startsWith("t229-event ")) events.push(JSON.parse(x.slice(11))); });
    await toUse(); const before = await picked();
    // Exercise the existing legacy confirmation path for this gesture trial only.
    await page.route("**/dyn/r6-m02/funnel-look", async route => {
      const request = route.request().postDataJSON();
      if (request.entry === "part-button" && request.unsaved && request.save === false)
        return route.fulfill({ json: { today: true } });
      return route.fallback();
    });
    await tap(`T133.press(${USE})[0]`, "Use for funnel"); if (!await until(page, useButton, Boolean, 5000)) throw new Error("no question with Use; there stands: " + await there(page)); await settle(page); await step("the question", () => question(page, ASK));
    // At 390 the page is scrolled so that the canvas lies under the window; then the height of the browser follows, for the window stands in its middle.
    if (width === 390) { await (await (await titleInCanvas()).frame.frameElement()).evaluate((e, up) => { if (!up) return e.scrollIntoView({ block: "start" }); for (let p = e.parentElement; p; p = p.parentElement) p.scrollTop = 0; scrollTo(0, 0); }, spot === "title"); await page.waitForTimeout(400); }
    if (spot === "title") for (let i = 0; i < 4; i++) { const u = await useButton(), t = (await titleInCanvas()).box, off = t.y + t.height / 2 - u.y; if (Math.abs(off) < 4) break; const h = Math.round(page.viewportSize()!.height + 2 * off); if (h < 200 || h > 1600) break; await page.setViewportSize({ width, height: h }); await page.waitForTimeout(400); await settle(page); }
    const u = await useButton(), { frame, box: t } = await titleInCanvas(), f = (await (await frame.frameElement()).boundingBox())!, inside = (b: any) => u.x > b.x && u.x < b.x + b.width && u.y > b.y && u.y < b.y + b.height;
    const under = inside(f) ? await frame.evaluate(`(() => { const e = document.elementFromPoint(${u.x - f.x} * innerWidth / ${f.width}, ${u.y - f.y} * innerWidth / ${f.width}); return e ? e.tagName + " " + e.textContent.trim().slice(0, 40) : "nothing"; })()`) : "not the canvas"; await photo(`p3-${spot}-before`);
    process.stdout.write(`P3 ${width} ${spot} set-up: ${N({ use: u, title: t, canvas: f, under, window: page.viewportSize(), before })}\n`); if (!inside(f) || inside(t) !== (spot === "title")) throw new Error(`set-up: Use doesn't stand over the canvas, place ${spot}: ` + N({ u, t, f, under }));
    if (stored().length) wrong.push("a write before the answer: " + N(stored()));
    events.length = 0; const t0 = Date.now(); await page.mouse.move(u.x, u.y); await page.mouse.down({ clickCount: 1 }); await page.mouse.up({ clickCount: 1 }); await exactWait(page, 110); await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 });
    await page.waitForTimeout(700); const soon = await picked(); await photo(`p3-${spot}-twice`); await page.waitForTimeout(1500); await settle(page); const after = await picked(), sent = stored();
    process.stdout.write(`P3 ${width} ${spot} twice: ${N({ events: events.map(e => ({ ...e, at: e.at - t0 })), soon, after, sent })}\n`);
    if (events.filter(e => e.t === "mousedown").length < 1) wrong.push("the first press isn't noted: the record of the presses is blind");
    if (await useButton()) wrong.push("the question still stands"); if (sent.length !== 1) wrong.push("not one write: " + N(sent));
    for (const [when, now] of [["soon after", soon], ["later", after]] as const) {
      if (now.part !== before.part || N(now.rows) !== N(before.rows)) wrong.push(`${when} another part is picked: before ${N([before.part, before.rows])}, now ${N([now.part, now.rows])}`);
      const more = now.boxes.filter(x => !before.boxes.includes(x)); if (more.length) wrong.push(`${when} a text box opened: ${N(more)}`); if (N(now.marked) !== N(before.marked)) wrong.push(`${when} words are marked: ${N(now.marked)}`);
    }
    // One press a second later works as ever: the same mouse on the title picks it. Then a double click there, only noted: what the canvas does with one that is meant for it.
    await step("one press later", async () => { const at = (await titleInCanvas()).box, x = at.x + at.width / 2, y = at.y + at.height / 2; events.length = 0; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); const now = await until(page, picked, x => TITLE.test(x.part) || N(x.rows) !== N(before.rows), 4000); await photo(`p3-${spot}-later`);
      process.stdout.write(`P3 ${width} ${spot} later: ${N({ events: events.map(({ at: _at, ...e }) => e), now })}\n`); if (!events.some(e => e.in === "canvas")) wrong.push("a press in the canvas isn't noted: the record is blind there"); return TITLE.test(now.part) || /t_finish/.test(N(now.rows)) ? "" : "the title isn't picked: " + N(now); });
    await step("a double click meant for the canvas", async () => { await page.waitForTimeout(800); const at = (await titleInCanvas()).box; events.length = 0; await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2, { delay: 20 }); await page.waitForTimeout(700); process.stdout.write(`P3 ${width} ${spot} meant: ${N({ events: events.map(({ at: _at, ...e }) => e), now: await picked() })}\n`); });
    end(`T229 P3 ${width} ${spot}`);
  });
});
