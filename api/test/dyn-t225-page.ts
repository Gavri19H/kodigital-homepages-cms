// T225: what the three tests of the window "Insert a value" share. Written from the batch page alone, before any product code.
// The set-up, the way to the window, one reading of the window as it is painted, the design checks and their planted faults.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { judge, noteBreak, picture, twice } from "./helpers/cms-design";
import { editSection, until, type Obj, type Stage, type Tab } from "./helpers/t39-stage";
import { valueButtons } from "./helpers/dyn-value-button";

export const WIDTHS = [390, 1280] as const;
export const T = 90_000;
const HEIGHT: Record<number, number> = { 390: 844, 1280: 900 };
export const LIST = /\/dyn\/variables\?/;
export const NONE = "No value found.", WAIT = "Loading…", FAILED = "Values not loaded. Close, then open again.";

/* ---------- a row of the table: every check runs, the row is red at its end ---------- */

export interface Checks {
  is(what: string, got: unknown, want: unknown): void;
  ok(what: string, right: boolean, saw?: unknown): void;
  all(faults: readonly string[]): void;
  /** A step of the row: when it stops, that is a finding, and the next step still runs. */
  step(what: string, does: () => Promise<void>): Promise<void>;
}
const dir = () => process.env.DESIGN_PICS;
export async function checked(name: string, page: () => Tab | undefined, body: (c: Checks) => Promise<void>): Promise<void> {
  const bad: string[] = [];
  const c: Checks = {
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, saw) { if (!right) bad.push(saw === undefined ? what : `${what} (saw ${JSON.stringify(saw)})`); },
    all(faults) { bad.push(...faults); },
    async step(what, does) { try { await does(); } catch (e) { bad.push(`${what} stopped: ${String((e as Error).message).replace(/\x1b\[[0-9;]*m/g, "").split("\n").slice(0, 3).join(" ").slice(0, 1500)}`); } }
  };
  await c.step("the row", () => body(c));
  if (!bad.length) return;
  const p = page();
  if (dir() && p && !p.isClosed()) { mkdirSync(join(dir()!, "red"), { recursive: true }); await p.screenshot({ path: join(dir()!, "red", `${name.replace(/[^\w.]+/g, "-")}-${p.viewportSize()!.width}.png`) }).catch(() => {}); }
  throw new Error([...new Set(bad)].join(" | "));
}

/* ---------- the funnel Walk ---------- */

export interface Walk { quote: string; goal: string; plan: string }
let made = 0;
export async function walk(stage: Stage): Promise<Walk> {
  const next = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
  const q = await stage.quote(`Walk ${++made}`, [
    { headline: "Goal", parts: [
      { type: "ButtonAnswerGroup", question_id: "q_motivation", question_key: "motivation", internal_field: "motivation", answer_type: "enum", required: true, props: { label: "Motivation", auto_advance: false },
        choices: [{ label: "Health", value: "health", analytics_id: "motivation_health" }, { label: "Fun", value: "fun", analytics_id: "motivation_fun" }] }, next("b1")] },
    { headline: "Your plan", parts: [{ type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } }, next("b2")] }]);
  await stage.send("PUT", `/dyn/l1/variables?quote_id=${q.id}`, { v: 1, timers: [], samples: {},
    calcs: [{ id: "c1", label: "Months left", tree: { op: "div", args: [{ num: 10 }, { num: 3 }] } }] });
  return { quote: String(q.id), goal: String(q.sections[0]), plan: String(q.sections[1]) };
}
export const stored = (stage: Stage, section: string) => String((stage.db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(section) as Obj).c);

/* ---------- the way to the window ---------- */

const outline = (p: Tab) => p.locator("[data-outline-row=part]").filter({ visible: true });
const textPanel = "[data-insp-entry=part-text]";
export const plus = async (p: Tab) => (await valueButtons(p.locator(textPanel)))[0]!;
/** Your plan, opened through the funnel, the Text picked in Layers, its tab Content open. */
export async function openPlan(stage: Stage, w: Walk, width: number, bar?: (p: Tab) => Promise<void>): Promise<Tab> {
  const p = await stage.open(width, HEIGHT[width]);
  p.setDefaultTimeout(10_000);
  await p.goto(editSection(w.plan, w.quote));
  await outline(p).filter({ hasText: "Own words" }).first().waitFor({ timeout: 25_000 });
  await phoneShows(p, "Own words");
  const content = p.locator(`${textPanel} [data-insp-tab-btn=Content][aria-selected=true]`).filter({ visible: true }).first();
  await until(p, content, async () => {
    await outline(p).filter({ hasText: "Own words" }).first().click({ timeout: 2_000 });
    if (!await content.isVisible()) await p.locator('[data-insp-tab-btn="Content"]').filter({ visible: true }).first().click({ timeout: 2_000 });
  });
  await plus(p);
  if (bar) await bar(p);
  await p.waitForTimeout(400);
  return p;
}
/** Presses Insert value and takes the mouse away from where the window opens. */
export async function pressPlus(p: Tab): Promise<void> { await (await plus(p)).click(); await p.mouse.move(2, 2); }
export async function openWindow(p: Tab): Promise<Win> { await pressPlus(p); return seen(p, w => w.rows.length > 0, "the window with its list"); }
export async function close(p: Tab): Promise<void> {
  await mark(p); await p.locator("[data-t225-close]").first().click(); await p.mouse.move(2, 2);
  await seen(p, w => !w.found, "the window closed");
}
export const search = (p: Tab) => p.locator("[data-t225-box]").first();
export async function type(p: Tab, words: string): Promise<void> { await mark(p); await search(p).fill(words); }
/** Presses the row of this name; it is taken anew, as the list may have been drawn again. */
export async function pick(p: Tab, name: string): Promise<void> {
  await mark(p); const i = (await read(p)).rows.findIndex(r => r.name === name);
  if (i < 0) throw new Error(`no row ${name} to pick`);
  await p.locator(`[data-t225-row="${i}"]`).click(); await p.mouse.move(2, 2);
  await seen(p, w => !w.found, `the window gone after ${name} was picked`);
  await p.waitForTimeout(400);
}
/** What stands in the box Text of the side panel, as a person reads it. */
export const boxText = async (p: Tab) => (await plus(p)).evaluate((button: any) => {
  const vis = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const clean = (t: string) => t.replace(/\s+/g, " ").trim();
  let up = button;
  const boxIn = (e: any) => [...e.querySelectorAll('textarea, input:not([type=hidden]), [contenteditable=true]')].find(vis);
  while (up && !boxIn(up)) up = up.parentElement;
  const f = up && boxIn(up), chips = [...button.ownerDocument.querySelectorAll('[data-insp-entry=part-text] [data-l1-chip]')].filter(vis).map(e => clean(e.innerText));
  return f ? [clean(f.value ?? f.innerText), ...chips].join(' + ') : 'no box';
});
/** The words in the phone; it loads itself again, so a frame that is just going is asked once more. */
export async function canvasText(p: Tab): Promise<string> {
  for (let i = 0; ; i++) try { return await p.frame({ name: "lg-studio-canvas-frame" })!.evaluate("document.body.innerText.replace(/\\s+/g, ' ').trim()") as string; } catch (e) { if (i > 9) throw e; await p.waitForTimeout(200); }
}
async function phoneShows(p: Tab, words: string): Promise<void> {
  let now = "";
  for (let i = 0; i < 100; i++) { now = await canvasText(p).catch(e => `no phone: ${String(e).slice(0, 80)}`); if (now.includes(words)) return; await p.waitForTimeout(200); }
  throw new Error(`the phone never showed ${words}; it shows ${JSON.stringify(now.slice(0, 200))}`);
}
/** Open Insert value again, then press the value in the box if needed. */
export async function openOver(p: Tab, name: string): Promise<Win> {
  await pressPlus(p);
  let w = await seen(p, x => x.rows.length > 0, "the window opened again");
  if (w.preview) return w;
  await close(p);
  const chip = p.locator("[data-insp-entry=part-text] [data-l1-chip]").filter({ hasText: name, visible: true }).first();
  await chip.click(); await p.mouse.move(2, 2); await p.waitForTimeout(500);
  if (!(await read(p)).found) await pressPlus(p);
  w = await seen(p, x => x.rows.length > 0, "the window opened over the value");
  if (w.preview) return w;
  // The caret in the value's own mark, where the box keeps its words as plain text.
  await close(p);
  await p.evaluate("(() => { const f = [...document.querySelectorAll('[data-insp-entry=part-text] textarea, [data-insp-entry=part-text] input')].find(e => e.checkVisibility() && e.value.includes('{{')); if (!f) return; f.focus(); f.setSelectionRange(f.value.indexOf('{{'), f.value.indexOf('}}') + 2); })()");
  await pressPlus(p);
  return seen(p, x => x.rows.length > 0, "the window opened with the value marked");
}

/* ---------- one reading of the window ---------- */

interface Look { bg: string; line: string[]; lineWidth: number[]; corners: number[]; inside: number[]; size: number; weight: string; colour: string; font: string }
interface Piece { t: string; look: Look; caps: boolean; l: number; r: number; y: number; h: number }
export interface Row { name: string; example: string; screen: string; group: string; title: string; look: Look; nameLook: Look; screenLook: Look | null; screenRight: boolean; lines: number; nameWhole: boolean; cut: boolean; dots: boolean; whole: string }
export interface Win {
  found: boolean; windows: number; rect: { l: number; t: number; r: number; b: number }; screen: { w: number; h: number }; look: Look; inset: number[];
  title: Piece; close: Look | null; box: Look | null; boxValue: string; focus: string; ring: string; glow: string;
  rows: Row[]; groups: Piece[]; others: (Piece & { role: string; ground: string })[]; scrolls: boolean; sideways: string[]; frames: string[]; fonts: string[];
  preview: null | { atEnd: boolean; labels: Piece[]; list: Look | null; words: string[] };
}
/** Runs in the page. Nothing here knows the product's marks: the window is found by its title, its button Close and its box. */
const LIB = String.raw`
  for (const a of document.getAnimations()) if (a instanceof CSSTransition || a instanceof CSSAnimation) { try { a.finish(); } catch {} }
  const clean = t => String(t ?? '').replace(/\s+/g, ' ').trim();
  const at = e => e.getBoundingClientRect();
  const vis = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && at(e).width > 1 && at(e).height > 1;
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' '));
  const hex = c => { const m = c.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/); return !m || m[4] === '0' ? 'none' : '#' + [m[1], m[2], m[3]].map(v => Math.round(Number(v)).toString(16).padStart(2, '0')).join('').toUpperCase(); };
  const n = v => Math.round(parseFloat(v) * 10) / 10;
  const look = e => { const s = getComputedStyle(e), four = f => ['Top', 'Right', 'Bottom', 'Left'].map(f); return { bg: hex(s.backgroundColor), line: four(k => s['border' + k + 'Style'] === 'none' ? 'none' : hex(s['border' + k + 'Color'])), lineWidth: four(k => n(s['border' + k + 'Width'])),
    corners: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(n), inside: four(k => n(s['padding' + k])), size: n(s.fontSize), weight: s.fontWeight, colour: hex(s.color), font: s.fontFamily.split(',')[0].replace(/["']/g, '') }; };
  const range = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return r; };
  const pieces = root => { const out = [], walk = document.createTreeWalker(root, 4); let t; while ((t = walk.nextNode())) { const e = t.parentElement; if (!clean(t.data) || e.closest('option, script, style, textarea') || !vis(e)) continue;
    const r = range(t, 0, t.data.length).getBoundingClientRect(); if (r.width < 1) continue;
    out.push({ node: t, el: e, t: clean(t.data), look: look(e), caps: getComputedStyle(e).textTransform === 'uppercase' || clean(t.data) === clean(t.data).toUpperCase(), l: r.left, r: r.right, y: (r.top + r.bottom) / 2, h: r.height }); } return out; };
  const BOX = 'input:not([type=hidden], [type=checkbox], [type=radio])', PRESS = 'button, [role=option], [role=menuitem], [role=button], a[href]';
  const isClose = e => e.matches('button, [role=button]') && (clean(e.innerText) === 'Close' || (!clean(e.innerText) && /^close/i.test(e.getAttribute('aria-label') || '')));
  const titles = [...document.querySelectorAll('body *')].filter(e => own(e) === 'Insert a value' && vis(e) && !e.closest('button, option'));
  const findWindow = () => { const t = titles.at(-1); if (!t) return null;
    let w = t.parentElement; while (w !== document.body && ![...w.querySelectorAll('button, [role=button]')].some(b => vis(b) && isClose(b))) w = w.parentElement;
    let b = w; while (b !== document.body && ![...b.querySelectorAll(BOX)].some(vis)) b = b.parentElement;
    if (b !== document.body && at(b).width <= at(w).width + 80) w = b;
    for (let u = w; u && u !== document.body; u = u.parentElement) { const s = getComputedStyle(u); if (hex(s.backgroundColor) !== 'none' || parseFloat(s.borderTopWidth) > 0 || u.matches('[role=dialog], dialog')) return u; if (/fixed|absolute/.test(s.position)) break; }
    return w; };
  const W = findWindow();
  const inW = W ? [...W.querySelectorAll('*')].filter(vis) : [];
  const box = inW.find(e => e.matches(BOX)), shut = inW.find(isClose);
  const text = W ? pieces(W) : [], ahead = (a, b) => !!(a.compareDocumentPosition(b) & 4);
  const prev = text.find(p => /^preview$/i.test(p.t) && !p.el.closest(PRESS));
  const rowEls = inW.filter(e => e.matches(PRESS) && e !== shut && !(prev && ahead(prev.el, e)) && !e.parentElement.closest(PRESS));
  const mark = () => { for (const k of ['window', 'close', 'box', 'row', 'own', 'line', 'style']) for (const e of document.querySelectorAll('[data-t225-' + k + ']')) e.removeAttribute('data-t225-' + k);
    [...document.querySelectorAll('[data-insp-tab-btn="Style"]')].find(vis)?.setAttribute('data-t225-style', '');
    if (!W) return; W.setAttribute('data-t225-window', ''); shut?.setAttribute('data-t225-close', ''); box?.setAttribute('data-t225-box', ''); rowEls.forEach((e, i) => e.setAttribute('data-t225-row', i));
    for (const e of rowEls) if (/^(Motivation|Months left)\b/.test(clean(e.innerText))) e.setAttribute('data-t225-own', ''); };
  const clipOf = (e, stop) => { let right = Infinity, over = false; for (let u = e; u; u = u.parentElement) { const s = getComputedStyle(u); if (s.overflowX !== 'visible') { const r = at(u).right - parseFloat(s.borderRightWidth); right = Math.min(right, r); if (u.scrollWidth > u.clientWidth + 1 && s.overflowX !== 'auto') over = s.textOverflow === 'ellipsis' ? 'dots' : 'cut'; } if (u === stop) break; } return { right, over }; };
  const readRow = (e, group) => { const ps = pieces(e), first = ps[0]; if (!first) return { name: '', example: '', screen: '', group, title: e.title, look: look(e), nameLook: look(e), screenLook: null, screenRight: true, lines: 1, nameWhole: true, cut: false, dots: false, whole: '' };
    let words = first.t, screen = null; for (const p of ps.slice(1)) { if (screen) continue; if (/^(Goal|Walk \d+( \d+)?)$/.test(p.t)) { screen = p; continue; } if (/^·/.test(p.t) || words.includes(' · ') || /·$/.test(words)) words = clean(words + ' ' + p.t); else screen = p; }
    const [name, ...rest] = words.split(' · '), example = rest.join(' · '), clip = clipOf(first.el, e);
    const from = first.node.data.search(/\S/), end = range(first.node, from, Math.min(first.node.data.length, from + name.length)).getBoundingClientRect();
    const last = ps.filter(p => p !== screen).at(-1), lastClip = clipOf(last.el, e), cut = !!lastClip.over || !!clip.over || last.r > lastClip.right + 1 || /…$/.test(words);
    const ys = []; for (const p of ps) for (const r of range(p.node, 0, p.node.data.length).getClientRects()) { const y = (r.top + r.bottom) / 2; if (r.width > 1 && !ys.some(v => Math.abs(v - y) < 6)) ys.push(y); }
    const titled = e.title || e.querySelector('[title]')?.title || e.closest('[title]')?.title || '';
    return { name, example, screen: screen ? screen.t : '', group, title: titled, look: look(e), nameLook: first.look, screenLook: screen && screen.look, screenRight: !screen || screen.l >= end.right + 2, lines: ys.length,
      nameWhole: end.right <= Math.min(clip.right, at(e).right) - (clip.over === 'dots' && !example ? 8 : 0) + 1, cut, dots: cut && (lastClip.over === 'dots' || clip.over === 'dots' || /…$/.test(words)), whole: words }; };
  const strip = p => p && ({ t: p.t, look: p.look, caps: p.caps, l: p.l, r: p.r, y: p.y, h: p.h });
  const ringOf = e => { const s = getComputedStyle(e), inset = s.boxShadow.includes('inset') && /(^| )0px 0px 0px 2px inset/.test(s.boxShadow) && hex(s.boxShadow) === '#1B3A5C';
    const outline = s.outlineStyle !== 'none' && n(s.outlineWidth) === 2 && hex(s.outlineColor) === '#1B3A5C' && parseFloat(s.outlineOffset) <= -1.5;
    return inset || outline ? 'right' : 'outline ' + [s.outlineStyle, s.outlineWidth, hex(s.outlineColor), 'offset ' + s.outlineOffset].join(' ') + ', shadow ' + s.boxShadow; };
  const glowOf = e => { const s = getComputedStyle(e).boxShadow; return s === 'none' || s.split(/,(?![^(]*\))/).every(x => x.includes('inset') && hex(x) === '#1B3A5C' || /0px 0px 0px 0px/.test(x)) ? 'none' : s; };
  const read = () => { if (!W) return { found: false, windows: 0, rows: [], groups: [], others: [], preview: null };
    const w = at(W), L = look(W), inner = { l: w.left + L.lineWidth[3], t: w.top + L.lineWidth[0], r: w.right - L.lineWidth[1] };
    const title = text.find(p => p.t === 'Insert a value'), a = document.activeElement;
    const free = text.filter(p => p !== title && !shut?.contains(p.el) && !rowEls.some(e => e.contains(p.el)) && p.t !== 'Search values' && !(prev && (p === prev || ahead(prev.el, p.el))));
    const order = [...free.map(p => ({ p, el: p.el })), ...rowEls.map(e => ({ e, el: e }))].sort((x, y) => ahead(x.el, y.el) ? -1 : 1);
    const groups = [], others = [], rows = []; let group = '';
    order.forEach((o, i) => { if (o.e) rows.push(readRow(o.e, group)); else if (order[i + 1]?.e && !o.p.el.closest('[role=alert], [role=status]')) { group = o.p.t; groups.push(o.p); } else others.push(o.p); });
    const scrollers = [W, ...inW].filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY)), content = [title, ...(box ? [{ l: at(box).left, r: at(box).right }] : []), ...(shut ? [{ l: at(shut).left, r: at(shut).right }] : []), ...rowEls.slice(0, 3).map(e => ({ l: at(e).left, r: at(e).right }))];
    const tops = [title.y - title.h / 2, ...(shut ? [at(shut).top] : [])];
    // A value further down in a list that scrolls by itself is painted nowhere below that list's end.
    const shownTop = e => { let y = at(e).top; for (let u = e.parentElement; u && u !== W && !u.contains(prev.el); u = u.parentElement) if (getComputedStyle(u).overflowY !== 'visible') y = Math.min(y, at(u).bottom); return y; };
    const labels = prev ? text.filter(p => (p === prev || ahead(prev.el, p.el)) && p.el.closest('label, legend, .form-label, [data-design=label]') && !p.el.closest(PRESS)) : [], list = prev && inW.find(e => e.matches('select') && ahead(prev.el, e));
    return { found: true, windows: titles.length, rect: { l: w.left, t: w.top, r: w.right, b: w.bottom }, screen: { w: innerWidth, h: innerHeight }, look: L,
      inset: [Math.min(...tops) - inner.t, inner.r - Math.max(...content.map(x => x.r)), 16, Math.min(...content.map(x => x.l)) - inner.l].map(v => Math.round(v * 10) / 10),
      title: strip(title), close: shut ? look(shut) : null, box: box ? look(box) : null, boxValue: box ? box.value : '',
      focus: a === box ? 'box' : rowEls.includes(a) ? 'row ' + rowEls.indexOf(a) : (a.tagName + ' ' + clean(a.innerText).slice(0, 30)), ring: a && a !== document.body ? ringOf(a) : 'nothing has the focus', glow: a ? glowOf(a) : 'none',
      rows, groups: groups.map(strip), others: others.map(p => ({ ...strip(p), role: p.el.closest('[role]')?.getAttribute('role') ?? '', ground: [p.el, p.el.parentElement].filter(e => e !== W && W.contains(e)).map(e => look(e).bg).find(c => c !== 'none' && c !== '#FFFFFF') ?? 'none' })),
      scrolls: scrollers.some(e => e.scrollHeight > e.clientHeight + 1), sideways: [...scrollers.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => 'a list ' + e.scrollWidth + ' wide in ' + e.clientWidth), ...(document.documentElement.scrollWidth > innerWidth + 1 ? ['the page ' + document.documentElement.scrollWidth + ' wide'] : []), ...rowEls.filter(e => at(e).right > inner.r + 1 || at(e).left < inner.l - 1).map(e => 'row ' + clean(e.innerText) + ' leaves the window')],
      frames: inW.filter(e => !e.matches(PRESS) && rowEls.filter(r => e.contains(r)).length > 1).map(look).filter(s => (s.bg !== 'none' && s.bg !== '#FFFFFF') || s.lineWidth.every((v, i) => v > 0 && s.line[i] !== 'none')).map(s => 'ground ' + s.bg + ' line ' + s.line[0]),
      fonts: [...new Set([...text.map(p => p.look.font + ': ' + p.t), ...inW.filter(e => e.matches('input, select, button')).map(e => look(e).font + ': ' + e.tagName)].filter(f => !f.startsWith('Inter:')))].slice(0, 6),
      preview: prev ? { atEnd: rowEls.every(e => ahead(e, prev.el) && shownTop(e) <= at(prev.el).top + 1), labels: labels.map(strip), list: list ? look(list) : null, words: text.filter(p => p === prev || ahead(prev.el, p.el)).map(p => p.t) } : null }; };`;
const inPage = <R>(p: Tab, does: string) => p.evaluate(`(() => { ${LIB}\n${does} })()`) as Promise<R>;
export const read = (p: Tab) => inPage<Win>(p, "return read();");
export const mark = (p: Tab) => inPage<void>(p, "mark();");
/** Waits until the window shows this state, two frames after its last change; the message says what stood there instead. */
export async function seen(p: Tab, right: (w: Win) => boolean, what: string, ms = 8_000): Promise<Win> {
  const end = Date.now() + ms; let w: Win;
  do {
    w = await read(p);
    if (right(w)) { await p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"); w = await read(p); if (right(w)) return w; }
    await p.waitForTimeout(60);
  } while (Date.now() < end);
  throw new Error(`never seen: ${what}; there stood ${w.found ? JSON.stringify({ rows: w.rows.map(r => r.name).slice(0, 5), lines: w.others.map(o => o.t), box: w.boxValue }) : "no window"}`);
}

/* ---------- what the pages say about its look ---------- */

const same = (a: readonly number[], b: readonly number[], off = 0.6) => a.every((v, i) => Math.abs(v - b[i]!) <= off);
interface Want { bg?: string; line?: string; corners?: number; size?: number; weight?: string; inside?: [number, number]; colour?: string; list?: boolean }
export function differs(l: Look | null | undefined, want: Want): string[] {
  if (!l) return ["isn't there"];
  const out: string[] = [];
  if (want.bg && l.bg !== want.bg) out.push(`ground ${l.bg}, not ${want.bg}`);
  if (want.line && !(l.line.every(c => c === want.line) && same(l.lineWidth, [1, 1, 1, 1]))) out.push(`line ${[...new Set(l.line)].join("/")} ${[...new Set(l.lineWidth)].join("/")} px, not ${want.line} 1 px`);
  if (want.corners !== undefined && !same(l.corners, Array(4).fill(want.corners))) out.push(`corners ${[...new Set(l.corners)].join("/")}, not ${want.corners}`);
  if (want.size !== undefined && Math.abs(l.size - want.size) > 0.25) out.push(`${l.size} px, not ${want.size}`);
  if (want.weight && l.weight !== want.weight) out.push(`weight ${l.weight}, not ${want.weight}`);
  if (want.colour && l.colour !== want.colour) out.push(`colour ${l.colour}, not ${want.colour}`);
  if (want.inside) { const [y, x] = want.inside, got = want.list ? [l.inside[0]!, x, l.inside[2]!, l.inside[3]!] : l.inside; // a list keeps room for its arrow at the right
    if (!same(got, [y, x, y, x])) out.push(`inside ${l.inside.join(" ")}, not ${y} ${x}`); }
  return out;
}
const VALUE: Want = { bg: "#FFFFFF", line: "#E4E8EF", corners: 7, size: 11.5, weight: "600", inside: [5, 12] };
const BOX: Want = { bg: "#FFFFFF", line: "#E1E6EE", corners: 7, size: 11.5, weight: "400", inside: [6, 8] };
/** The same fault on many rows is one line: how many rows, and the first three. */
function together(list: [string, string[]][]): string[] {
  const by = new Map<string, string[]>();
  for (const [name, faults] of list) for (const f of faults) by.set(f, [...(by.get(f) ?? []), name]);
  return [...by].map(([f, names]) => `${names.length === 1 ? names[0] : `${names.length} of ${list.length} rows (${names.slice(0, 3).join(", ")})`}: ${f}`);
}
export const where = (w: Win): string[] => [
  ...(w.rect.l < 0 || w.rect.t < 0 || w.rect.r > w.screen.w || w.rect.b > w.screen.h ? [`the window stands at ${Object.values(w.rect).map(Math.round).join(" ")} on a screen of ${w.screen.w} x ${w.screen.h}`] : []),
  ...w.sideways.map(s => `sideways: ${s}`)];
/** T225.1 row 1, whole. */
export function windowLook(w: Win): string[] {
  const out = differs(w.look, { bg: "#FFFFFF", line: "#D6DDE8", corners: 9 }).map(f => `the window: ${f}`);
  if (w.windows !== 1) out.push(`${w.windows} windows`);
  if (!same(w.look.inside, [16, 16, 16, 16]) && !(same(w.inset, [16, 16, 16, 16], 1.5))) out.push(`the window: inside ${w.look.inside.join(" ")}, its content ${w.inset[0]} from the top, ${w.inset[3]} from the left, ${w.inset[1]} from the right, not 16`);
  out.push(...where(w), ...w.frames.map(f => `a second frame round the values: ${f}`));
  if (!w.scrolls) out.push("the list doesn't scroll in the window");
  out.push(...differs(w.title.look, { size: 13, weight: "700" }).map(f => `the title: ${f}`), ...differs(w.close, VALUE).map(f => `Close: ${f}`));
  out.push(...together(w.rows.map(r => [r.name, [...differs(r.look, VALUE), ...differs(r.nameLook, { size: 11.5, weight: "600" }).map(f => `its name ${f}`)]])));
  const answers = w.rows.filter(r => /^earlier answers$/i.test(r.group));
  if (!answers.some(r => r.screen)) out.push(`no screen's name beside an answer (saw ${JSON.stringify(answers.map(r => r.whole))})`);
  for (const r of answers.filter(r => r.screen)) out.push(...differs(r.screenLook, { size: 11.5, weight: "400", colour: "#6B7486" }).map(f => `the screen beside ${r.name}: ${f}`), ...(r.screenRight ? [] : [`the screen beside ${r.name} isn't at its right`]));
  if (!w.groups.length) out.push("no group names");
  out.push(...together(w.groups.map(g => [`group ${g.t}`, [...differs(g.look, { size: 9.5, weight: "700", colour: "#8A93A3" }), ...(g.caps ? [] : ["not in capitals"])]])).map(f => f.replace(" rows ", " ")));
  out.push(...w.fonts.map(f => `not in Inter: ${f}`));
  return [...new Set(out)];
}
/** The box Search values; its line is read when it hasn't the focus. */
export const boxLook = (w: Win, line: boolean) => differs(w.box, line ? BOX : { ...BOX, line: undefined }).map(f => `Search values: ${f}`);
export const focusLook = (w: Win, on: string) => [...(w.focus === on ? [] : [`the focus is on ${w.focus}, not on ${on}`]), ...(w.ring === "right" ? [] : [`${on} has no navy ring of 2 px inside its edge: ${w.ring}`]), ...(w.glow === "none" ? [] : [`${on} has a glow: ${w.glow}`])];
/** One line alone in the window, instead of the list. */
export function lineLook(w: Win, words: string, red = false): string[] {
  const lines = w.others.filter(o => o.t), it = lines.find(o => o.t === words);
  const out = lines.length === 1 && it ? [] : [`under the box stands ${JSON.stringify(lines.map(o => o.t))}, not ${JSON.stringify([words])}`];
  if (w.rows.length || w.groups.length) out.push(`beside it ${w.rows.length} values and ${w.groups.length} group names`);
  if (it) {
    out.push(...differs(it.look, red ? { size: 11.5, weight: "600", colour: "#C0392B" } : { size: 11.5, colour: "#6B7486" }).map(f => `"${words}": ${f}`));
    if (red && it.role !== "alert") out.push(`"${words}": role ${it.role || "none"}, not alert`);
    if (red && it.ground !== "none") out.push(`"${words}": ground ${it.ground}`);
  }
  return out;
}
export function previewLook(w: Win): string[] {
  if (!w.preview) return [`no block Preview over a value (saw ${JSON.stringify(w.others.map(o => o.t))} and ${w.rows.length} values)`];
  return [...(w.preview.atEnd ? [] : ["Preview doesn't stand at the end"]), ...(w.preview.labels.length ? [] : [`Preview has no label (saw ${JSON.stringify(w.preview.words)})`]),
    ...w.preview.labels.filter(l => !/^preview$/i.test(l.t) || w.preview!.labels.length === 1).flatMap(l => differs(l.look, { size: 10.5, weight: "600" }).map(f => `Preview's label ${l.t}: ${f}`)),
    ...differs(w.preview.list, { ...BOX, list: true }).map(f => `Preview's list: ${f}`), ...w.fonts.map(f => `not in Inter: ${f}`)];
}
/** Each value on one line with its name whole; an example that is too long ends in … and stands whole in the row's title. */
export function rowsWhole(w: Win): string[] {
  return together(w.rows.map(r => [r.name, [...(r.lines === 1 ? [] : [`${r.lines} lines`]), ...(r.nameWhole ? [] : ["its name is cut"]),
    ...(r.cut && !r.dots ? ["cut without …"] : []), ...(r.cut && !titleHolds(r) ? [`cut, its title is ${JSON.stringify(r.title)}`] : [])]]));
}
const titleHolds = (r: Row) => { const words = r.whole.replace(/…$/, ""); return !!r.title && (r.title.includes(r.example.replace(/…$/, "")) && r.title.length >= r.example.length || r.title.includes(words)); };

/* ---------- planted faults and pictures ---------- */

/** The three files write into one BROKEN.md: what stood there stays. */
function note(rule: string, what: string, says: string): void {
  const file = dir() && join(dir()!, "BROKEN.md"), old = file && existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  noteBreak(rule, what, says.replace(/\s+/g, " "));
  if (file) writeFileSync(file, [...new Set([...old, ...readFileSync(file, "utf8").split("\n")])].filter(Boolean).join("\n") + "\n");
}
/** Puts a fault into the loaded page, measures again, notes the new red message, takes the fault out. */
export async function planted(p: Tab, c: Checks, rule: string, what: string, put: string, undo: string, measured: () => Promise<string[]>): Promise<void> {
  const settle = () => p.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
  const old = await measured();
  await inPage(p, `mark(); { ${put} }`); await settle();
  let red: string | undefined, now: string[] = [];
  try { now = await measured(); red = now.find(f => !old.includes(f)); } finally { await inPage(p, undo); await settle(); }
  if (red) note(rule, what, red); else c.ok(`a planted fault stays unnoticed: ${what}`, false, now);
}
/** A style on one element, inline and important; undone by the style it had. */
export const styled = (el: string, styles: Record<string, string>): [string, string] => [
  `{ const e = document.querySelector(${JSON.stringify(el)}); e.setAttribute('data-t225-old', e.getAttribute('style') ?? ''); e.style.setProperty('transition', 'none', 'important'); for (const [k, v] of ${JSON.stringify(Object.entries(styles))}) e.style.setProperty(k, v, 'important'); e.setAttribute('data-t225-hurt', ''); }`,
  `{ const e = document.querySelector('[data-t225-hurt]'); if (e) { const s = e.getAttribute('data-t225-old'); s ? e.setAttribute('style', s) : e.removeAttribute('style'); e.removeAttribute('data-t225-hurt'); e.removeAttribute('data-t225-old'); } }`];
/** Something more in the window, beside one of its elements. */
export const added = (beside: string, html: string): [string, string] => [
  `{ const e = document.querySelector(${JSON.stringify(beside)}), d = document.createElement('div'); d.innerHTML = ${JSON.stringify(html)}; const n = d.firstElementChild; n.setAttribute('data-t225-more', ''); e.after(n); }`,
  `document.querySelector('[data-t225-more]')?.remove();`];
/** The picture for the reviewer; one that the shared helper refuses is a finding, and is kept beside the others for the eye. */
export async function pictured(p: Tab, c: Checks, name: string): Promise<void> {
  try { await picture(p, name); } catch (e) {
    c.ok(`picture ${name}: ${String((e as Error).message).split("\n")[0]}`, false);
    if (dir()) { mkdirSync(join(dir()!, "red"), { recursive: true }); await p.screenshot({ path: join(dir()!, "red", `${name}-${p.viewportSize()!.width}.png`) }); }
  }
}

/* ---------- the design, rule by rule ---------- */

export interface Screen { page: Tab; /** what the phone showed before the window opened */ phone: string }
type Rule = "Layout" | "Side panel" | "One place" | "Words" | "Controls" | "Look" | "Canvas" | "Minimal" | "Phone and computer";
const JUDGED: Partial<Record<Rule, [string, [string, string]]>> = {
  Words: ["a label of seven words", added("[data-t225-box]", '<label class="form-label" style="display:block">Choose here which value you want today</label>')],
  Controls: ["a tick box of the browser", added("[data-t225-box]", '<input type="checkbox" style="appearance:auto;display:block;width:16px;height:16px">')],
  Look: ["Close with corners of 14 px", styled("[data-t225-close]", { "border-radius": "14px" })],
  Minimal: ["the window ends below the screen", styled("[data-t225-window]", { position: "fixed", top: "500px", height: "700px", "max-height": "none", bottom: "auto" })],
  "Phone and computer": ["words cut at an edge", added("[data-t225-box]", '<div style="width:70px;overflow:hidden;white-space:nowrap;font:600 11.5px Inter">Words that are much longer than their place</div>')]
};
/** What breaks this rule on the screen as it stands. A cut example whose title holds it whole is as ordered. */
async function broken(s: Screen, rule: Rule): Promise<string[]> {
  const p = s.page, w = await read(p);
  if (!w.found) return ["the window isn't there"];
  if (rule === "Layout") return [...where(w), ...await inPage<string[]>(p, `const t = titles.at(-1), out = [], mid = e => (at(e).top + at(e).bottom) / 2;
    if (!shut || at(shut).left < at(t).left) out.push('Close is not at the right of the title');
    if (!box || at(box).top < at(t).bottom - 1) out.push('Search values is not under the title');
    if (box && rowEls.some(e => at(e).top < at(box).bottom - 1 && at(e).bottom > at(W).top && getComputedStyle(e.parentElement).overflowY === 'visible' && ![...inW].some(x => /auto|scroll/.test(getComputedStyle(x).overflowY) && x.contains(e) && x.scrollTop > 0))) out.push('values stand above Search values');
    return out;`)];
  if (rule === "Side panel") return inPage<string[]>(p, `const tabs = [...document.querySelectorAll('[data-insp-tab-btn]')].filter(vis), names = tabs.map(e => clean(e.innerText)), out = [];
    if (names.join() !== 'Content,Style,Animation,Show when') out.push('the tabs are ' + JSON.stringify(names)); if (new Set(tabs.map(e => Math.round(at(e).height) + '/' + Math.round(at(e).top))).size > 1) out.push('the tabs are not one row'); return out;`);
  if (rule === "One place") return [w.rows.map(r => r.name), w.groups.map(g => g.t), w.others.map(o => o.t)].flatMap(l => twice(l).map(f => f.says)).concat(w.windows === 1 ? [] : [`${w.windows} windows`]);
  if (rule === "Canvas") { const now = await canvasText(p); return now === s.phone ? [] : [`the phone shows ${JSON.stringify(now)}, before the window opened ${JSON.stringify(s.phone)}`]; }
  // The common settings in view as the window opens; that its long list scrolls is as ordered.
  const common = rule !== "Minimal" ? [] : await inPage<string[]>(p, `const out = [], inView = (e, what) => { if (!e) return; for (let u = e.parentElement; u; u = u.parentElement) if (u === W || /auto|scroll|hidden/.test(getComputedStyle(u).overflowY)) { if (at(e).bottom > at(u).bottom + 1 || at(e).top < at(u).top - 1) { out.push(what + ' is out of view as the window opens'); return; } if (u === W) return; } };
    const said = words => text.find(q => q.t.toLowerCase() === words && !q.el.closest(PRESS))?.el;
    inView(box, 'Search values'); inView(said('earlier answers'), 'Earlier answers'); inView(rowEls[0], 'the first value'); inView(said('ready-made'), 'Ready-made'); return out;`);
  await mark(p);
  const ordered = w.rows.filter(r => r.cut && r.dots && titleHolds(r));
  return (await judge(p, { root: "[data-t225-window]", content: "[data-t225-own]", fits: true })).filter(f => f.rule === rule || (rule === "Words" && f.rule === "Clear")).map(f => f.says)
    // The helper counts the values scrolled out of view as below the window: where the list scrolls, the window's own end counts.
    .filter(says => rule !== "Minimal" || (/^ends /.test(says) && !w.scrolls)).concat(common, rule === "Minimal" && w.rect.b > w.screen.h + 1 ? [`the window ends at ${Math.round(w.rect.b)} on a screen ${w.screen.h} high`] : [])
    .filter(says => !(/cut/.test(says) && ordered.some(r => says.includes(r.name) || (r.example.length > 11 && says.includes(r.example.slice(0, 12))))));
}
/** One case per rule on one screen. The first case opens it; when that stops, each case says so. */
export function design(screen: string, width: number, open: () => Promise<Screen>, shown?: string): void {
  let at: Promise<Screen> | undefined, tab: Tab | undefined;
  const opened = () => at ??= open().then(s => { tab = s.page; return s; });
  const rules: Rule[] = ["Layout", "Side panel", "One place", "Words", "Controls", "Look", "Canvas", "Minimal", "Phone and computer"];
  // The picture first, before any plant; `shown` is brought into view for it, and the list goes back to where it stood.
  if (shown !== undefined) it(`Picture ${screen} ${width}`, () => checked(`Picture ${screen}`, () => tab, async c => {
    const p = (await opened()).page;
    if (shown) await inPage(p, `window.__t225at = [W, ...inW].map(e => [e, e.scrollTop]); W.querySelector(${JSON.stringify(shown)})?.scrollIntoView({ block: 'nearest' }); for (const e of [W, ...inW]) if (e.scrollTop) e.scrollTop = e.scrollHeight;`);
    await pictured(p, c, screen);
    if (shown) await inPage(p, "for (const [e, t] of window.__t225at) e.scrollTop = t;");
  }), T);
  for (const rule of rules) it(`Design ${rule} ${screen} ${width}`, () => checked(`Design ${rule} ${screen}`, () => tab, async c => {
    const s = await opened(), p = s.page, on = `${screen} ${width}: `;
    c.all((await broken(s, rule)).map(f => `${rule}: ${f}`));
    const again = () => broken(s, rule), judged = JUDGED[rule];
    if (judged) await planted(p, c, rule, on + judged[0], ...judged[1], again);
    if (rule === "Layout") await planted(p, c, rule, on + "the window 60 px out of the screen", ...styled("[data-t225-window]", { position: "fixed", left: "-60px", right: "auto", transform: "none" }), again);
    if (rule === "Side panel") await planted(p, c, rule, on + "the tab Style is missing", ...styled("[data-t225-style]", { display: "none" }), again);
    if (rule === "One place") await planted(p, c, rule, on + "the same line twice", `const e = rowEls[0] ?? text.find(q => q.el !== titles.at(-1) && !shut.contains(q.el) && q.t !== 'Search values').el, n = e.cloneNode(true); n.setAttribute('data-t225-more', ''); e.after(n);`, `document.querySelector('[data-t225-more]')?.remove();`, again);
    if (rule === "Canvas") {
      const words = p.frame({ name: "lg-studio-canvas-frame" })!, old = await again();
      await words.evaluate("{ const d = document.createElement('p'); d.id = 't225-more'; d.textContent = 'Part name'; document.body.append(d); }");
      const red = (await again()).find(f => !old.includes(f)); await words.evaluate("document.getElementById('t225-more').remove()");
      if (red) note(rule, on + "a part's name among the visitor's words", red); else c.ok("a planted fault stays unnoticed: a name in the phone", false);
    }
  }), T);
  it(`${screen} ${width} is closed`, async () => { await tab?.context().close(); });
}

/* ---------- the answer to the window's own list ---------- */

export const SERVER_WORDS = "D1_ERROR: no such column leadgen_values.secret at row 17";
export type Answer = "held" | "refused" | "unreadable" | "lost";
export interface Gate { asked: () => number; /** how many answers were cut half way */ cut: () => Promise<number>; free: () => Promise<void>; shut: () => void }
/** From now on only the window's own list is answered in this way, until `free`. */
export async function answers(stage: Stage, p: Tab, how: Answer): Promise<Gate> {
  let asked = 0, free = false, let_ = () => {};
  const held = new Promise<void>(r => { let_ = r; });
  // Half of the real answer reaches the page, then the line is cut: status 200, and the reading of its body fails as it does
  // when a connection drops (dyn-t80 cuts a server's socket; this stage has no server the tab may reach).
  if (how === "lost") await p.evaluate(`(() => { const real = window.fetch; window.__t225cut = 0; window.__t225free = false;
    window.fetch = async (...a) => { const res = await real.apply(window, a), url = String(a[0]?.url ?? a[0]); if (window.__t225free || !/\\/dyn\\/variables\\?/.test(url)) return res;
      const bytes = new Uint8Array(await res.arrayBuffer()); let sent = false;
      return new Response(new ReadableStream({ pull(line) { if (!sent) { sent = true; line.enqueue(bytes.slice(0, Math.floor(bytes.length / 2))); return; } window.__t225cut++; line.error(new TypeError('network error')); } }), { status: res.status, headers: res.headers }); }; })()`);
  await p.route(LIST, async route => {
    asked++;
    if (free || how === "lost") return route.fallback();
    if (how === "held") { await held; return route.fallback().catch(() => {}); }
    if (how === "refused") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: SERVER_WORDS, message: SERVER_WORDS }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: `<html>${SERVER_WORDS}` });
  });
  return { asked: () => asked, cut: () => p.evaluate("window.__t225cut ?? 0") as Promise<number>, free: async () => { free = true; let_(); await p.evaluate("window.__t225free = true"); }, shut: () => let_() };
}

/* ---------- only the list scrolls ---------- */

interface Spot { t: number; b: number; l: number; r: number; seen: boolean; hit: string }
interface Stand { title: Spot; close: Spot | null; box: Spot | null; first: Spot | null; last: Spot | null; preview: Spot | null; previewList: Spot | null; previewEnd: number; list: Spot; window: Spot;
  names: [string, string]; listTop: number; listRoom: number; windowRoom: number; windowTop: number; others: string[]; screen: { w: number; h: number } }
/** Where the window's parts stand now, and whether a person sees them: inside the window, and nothing over their middle, top and bottom. */
const stand = (p: Tab) => inPage<Stand | null>(p, String.raw`
  const list = W && (W.querySelector('[data-dyn-var-list]') ?? (() => { let u = rowEls[0]?.parentElement; while (u && !u.contains(rowEls.at(-1))) u = u.parentElement; return u; })());
  if (!list || !rowEls.length) return null;
  document.querySelectorAll('[data-t225-list]').forEach(e => e !== list && e.removeAttribute('data-t225-list')); list.setAttribute('data-t225-list', '');
  const w = at(W), spot = (e, r = at(e)) => { const x = (r.left + r.right) / 2, inside = r.top >= w.top - 1 && r.bottom <= w.bottom + 1 && r.left >= w.left - 1 && r.right <= w.right + 1 && r.top >= -1 && r.bottom <= innerHeight + 1;
    const over = [r.top + 3, (r.top + r.bottom) / 2, r.bottom - 3].map(y => document.elementFromPoint(x, y)).find(h => !h || !(h === e || e.contains(h)));
    return { t: r.top, b: r.bottom, l: r.left, r: r.right, seen: inside && over === undefined, hit: !inside ? 'outside the window or the screen' : over === undefined ? '' : over ? over.tagName + ' ' + clean(over.innerText).slice(0, 30) : 'nothing' }; };
  const words = q => { const r = document.createRange(); r.selectNodeContents(q.node); return spot(q.el, r.getBoundingClientRect()); };
  const after = prev ? inW.filter(e => ahead(prev.el, e) && !prev.el.contains(e)) : [], sel = after.find(e => e.matches('select'));
  return { title: words(text.find(q => q.t === 'Insert a value')), close: shut ? spot(shut) : null, box: box ? spot(box) : null, first: spot(rowEls[0]), last: spot(rowEls.at(-1)), names: [clean(rowEls[0].innerText), clean(rowEls.at(-1).innerText)],
    preview: prev ? words(prev) : null, previewList: sel ? spot(sel) : null, previewEnd: Math.max(0, ...after.map(e => at(e).bottom)), list: spot(list), window: spot(W), listTop: list.scrollTop, listRoom: list.scrollHeight - list.clientHeight, windowRoom: W.scrollHeight - W.clientHeight, windowTop: W.scrollTop,
    others: [W, ...inW].filter(e => e !== W && e !== list && !e.matches('select, input, textarea') && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map(e => e.tagName + ' ' + clean(e.innerText).slice(0, 30)), screen: { w: innerWidth, h: innerHeight } };`);
/** Turns the wheel over the values like a person, all the way, and waits until everything stands still. */
async function wheel(p: Tab, by: number): Promise<Stand> {
  const s = (await stand(p))!, y = (Math.max(s.list.t, s.window.t, 0) + Math.min(s.list.b, s.window.b, s.screen.h)) / 2;
  await p.mouse.move((s.list.l + s.list.r) / 2, y); await p.mouse.wheel(0, by);
  let old = "", now = JSON.stringify(s);
  for (let i = 0, still = 0; i < 60 && still < 4; i++) { await p.waitForTimeout(80); old = now; now = JSON.stringify(await stand(p)); still = old === now ? still + 1 : 0; }
  await p.mouse.move(2, 2);
  return (await stand(p))!;
}
/** T225.1 row 1, "its list scrolls in it": to the end and back to the top; whatever isn't the list stays where it stood. */
export async function onlyTheListScrolls(p: Tab, over: boolean): Promise<string[]> {
  const out: string[] = [], a = await stand(p);
  if (!a) return ["no window with values to scroll"];
  const place = (s: Spot | null) => s ? `${Math.round(s.t)} to ${Math.round(s.b)}` : "nowhere";
  const whole = (s: Stand, when: string) => {
    if (s.window.t < 0 || s.window.l < 0 || s.window.b > s.screen.h || s.window.r > s.screen.w) out.push(`${when}: the window stands at ${place(s.window)}, not whole on a screen of ${s.screen.h}`);
    if (s.windowRoom > 1 || s.windowTop > 0) out.push(`the window itself scrolls (${s.windowRoom} px)`);
    if (s.others.length) out.push(`beside the list this scrolls: ${JSON.stringify(s.others)}`);
    for (const [name, now, was] of [["the title", s.title, a.title], ["Close", s.close, a.close], ["Search values", s.box, a.box], ...(over ? [["Preview", s.preview, a.preview], ["Preview's list", s.previewList, a.previewList]] : [])] as [string, Spot | null, Spot | null][]) {
      if (!now || !was) { out.push(`${when}: ${name} isn't there`); continue; }
      if (Math.abs(now.t - was.t) > 1 || Math.abs(now.l - was.l) > 1) out.push(`${when}: ${name} moved from ${place(was)} to ${place(now)}`);
      if (!now.seen) out.push(`${when}: ${name} isn't seen, there is ${now.hit}`);
    }
    if (over && s.preview && s.preview.t < s.list.b - 1) out.push(`${when}: Preview at ${place(s.preview)} doesn't stand under the list, ${place(s.list)}`);
    if (over && s.previewEnd > s.window.b + 1) out.push(`${when}: the block Preview ends at ${Math.round(s.previewEnd)}, under the window's end ${Math.round(s.window.b)}`);
  };
  const value = (s: Stand, v: Spot | null, name: string, when: string) => { if (!v?.seen || v.t < s.list.t - 1 || v.b > s.list.b + 1) out.push(`${when}: the value ${name} at ${place(v)} isn't whole in the list, ${place(s.list)} (there is ${v?.hit || "the value"})`); };
  whole(a, "as it opens");
  if (a.listRoom <= 1) out.push("the list has nothing to scroll");
  const end = await wheel(p, 100_000); whole(end, "at the end of the list"); value(end, end.last, end.names[1], "at the end of the list");
  const top = await wheel(p, -100_000); whole(top, "back at the top"); value(top, top.first, top.names[0], "back at the top");
  return [...new Set(out)];
}
/** The fault of before: the window scrolls, the list stands in it at its full length. */
export const windowScrolls = (): [string, string] => {
  const w = styled("[data-t225-window]", { display: "block", "overflow-y": "auto" }), l = styled("[data-t225-list]", { overflow: "visible", "max-height": "none", height: "auto" });
  return [w[0] + l[0].replaceAll("data-t225-hurt", "data-t225-hurt2").replaceAll("data-t225-old", "data-t225-old2"), w[1] + l[1].replaceAll("data-t225-hurt", "data-t225-hurt2").replaceAll("data-t225-old", "data-t225-old2")];
};

/* ---------- a box with a value of its own: the Checkout's Legal line above Pay ---------- */

const LEGAL = '[data-insp-control$="/legal-line-above-pay"]', OWN = ["Site name"];
const legalPlus = async (p: Tab) => (await valueButtons(p.locator(LEGAL)))[0]!;
/** A funnel with a Checkout that sells an offer of its own, its section open, the Checkout picked in Layers, Legal line above Pay in view. */
export async function openLegal(stage: Stage, width: number): Promise<Tab> {
  const offer = await stage.send("POST", "/dyn/l8/offers", { name: `Four ${++made}`, provider: "paypro", mode: "live", status: "active",
    products: [{ key: "new_1", name: "A", kind: "subscription", addon: false, regular_cents: 2499, interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "99000004", labels: [] }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 }, currency: { code: "USD", show: "offer", rates: [] } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "email", plan_source: "offer", app_api_base: "https://account.example.com", ltv: { enabled: false }, paypro: { delivery: "iframe" } } });
  const plan = String((await stage.send("GET", `/dyn/l8/offers/${offer.id}`)).products[0].key);
  const q = await stage.quote(`Till ${made}`, [{ headline: "Pay", parts: [
    { type: "Checkout", question_id: "till", props: { source: { offer: String(offer.id) }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false }, plans_look: "theme", price_shown: "total", picked_first: plan } }] }]);
  const p = await stage.open(width, HEIGHT[width]);
  p.setDefaultTimeout(10_000);
  await p.goto(editSection(String(q.sections[0]), String(q.id)));
  const row = p.locator('[data-outline-qid="till"] [data-outline-row]').filter({ visible: true }).first();
  await row.waitFor({ timeout: 25_000 });
  await until(p, p.locator(LEGAL).filter({ visible: true }), async () => {
    if (!await p.locator('[data-insp-entry=part-checkout]').filter({ visible: true }).count()) await row.click({ timeout: 2_000 });
    const tab = p.locator('[data-insp-tab-btn="Content"]').filter({ visible: true }).first();
    if (await tab.isVisible() && await tab.getAttribute("aria-selected") !== "true") await tab.click({ timeout: 2_000 });
    const fold = p.locator(LEGAL).first().locator("xpath=ancestor::details[not(@open)]").first();
    if (await fold.count()) await fold.locator("xpath=./summary").click({ timeout: 2_000 });
  }).catch(async e => {
    if (dir()) { mkdirSync(join(dir()!, "red"), { recursive: true }); await p.screenshot({ path: join(dir()!, "red", `legal-line-${width}.png`) }).catch(() => {}); }
    const there = await p.evaluate(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(LEGAL)})], e = document.querySelector('[data-insp-entry]:not([hidden])');
      return JSON.stringify({ legal: all.map(x => [x.checkVisibility(), x.outerHTML.slice(0, 700)]), panel: [...document.querySelectorAll('[data-insp-entry]')].filter(x => x.checkVisibility()).map(x => x.getAttribute('data-insp-entry') + ': ' + x.innerText.replace(/\\s+/g, ' ').slice(0, 500)) }); })()`);
    throw new Error(`no Legal line above Pay (${String(e).slice(0, 60)}); there stood ${there}`);
  });
  await (await legalPlus(p)).scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  return p;
}
export async function pressLegalPlus(p: Tab): Promise<void> { await (await legalPlus(p)).click(); await p.mouse.move(2, 2); }
/** The window without the box's own values and their group: they may stand there all the time. A line that stands right above them is a line, no group. */
export function besideOwn(w: Win): Win {
  const own = w.rows.filter(r => OWN.includes(r.name)), line = (t: string) => [WAIT, NONE, FAILED].includes(t);
  return { ...w, rows: w.rows.filter(r => !own.includes(r)), groups: w.groups.filter(g => !line(g.t) && !own.some(r => r.group === g.t)), others: [...w.others, ...w.groups.filter(g => line(g.t)).map(g => ({ ...g, role: "", ground: "none" }))] };
}
/** Waits for this line; the message says what stood there instead. */
export const lineSeen = (p: Tab, words: string) => seen(p, w => besideOwn(w).others.some(o => o.t === words), `the line ${words}`, 6_000);
/** A letter that no value of the box's own holds, then taken back, with the keys; what the window says 300 ms later. */
export async function letterAndBack(p: Tab): Promise<Win> {
  await mark(p); await search(p).click(); await p.mouse.move(2, 2);
  await p.keyboard.type("z"); await seen(p, w => w.boxValue === "z", "z in the box"); await p.waitForTimeout(300);
  await p.keyboard.press("Backspace"); await seen(p, w => w.boxValue === "", "the box empty again"); await p.waitForTimeout(300);
  return read(p);
}
