// CORNER: a part on the corner of the part above it, read on the visitor's page and on the editor's canvas.
// Parts are found by the words (or the picture) that stand in them, never by a class: a part's box is the outermost box that
// holds its words and not those of the part above.
import { editSection } from "./t39-stage";
import { go_on, openStage, picture, text, type Obj, type Stage, type Tab } from "./t41-stage";
import { openEditor, reload, type Ed } from "./dyn-t226-page";
import { js, openTab, settle, type as fill } from "./dyn-t317-pieces";
import { find, press, save, says } from "./dyn-t317-table";
export { type Ed, type Obj, type Stage };
const N = JSON.stringify, SIDE = ".studio-cell-inspector", LIMIT = 20_000;
export const SETTING = "Overlap corner", WIDTHS = [390, 1280] as const, VIEW = { 390: "Phone", 1280: "Desktop" } as const;
export type Width = typeof WIDTHS[number];
export const LINES = "We build a small plan for you and keep it up to date every day of the week, so that you can see at once how far you came and what is left to do. " +
  "Each step is short, each goal is clear and none of them takes more than a few minutes. You may stop at any time and go on later where you left.";

/* ---------- what is read ---------- */

export interface Box { x: number; y: number; w: number; h: number }
export interface Word extends Box { word: string; rows: number }
export interface Part { box: Box; words: Word[] }
/** Places count from the window's left edge and from the top of the part above. */
export interface Snap { missing: string; window: number; document: number; above: Box; aboveWords: Word[]; picture: Box | null; parts: Part[] }

const WALK = String.raw`const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
  const walk = root => [...root.querySelectorAll("*")].flatMap(e => [e, ...(e.shadowRoot ? walk(e.shadowRoot) : []), ...(e.matches("iframe") && e.contentDocument ? walk(e.contentDocument) : [])]);
  const all = walk(from ? document.querySelector(from) ?? document : document), n = v => Math.round(v * 10) / 10;`;
const READ = String.raw`((from, above, parts) => { ${WALK}
  const up = e => e.parentElement ?? e.getRootNode().host ?? null, line = e => { const o = []; for (let a = e; a; a = up(a)) o.push(a); return o; };
  const leaf = w => all.find(e => (w === "(picture)" ? e.matches("img") && /still-picture/.test(e.currentSrc || e.src) && e.complete && e.naturalWidth > 0 : own(e) === w) && e.checkVisibility() && !e.closest("script, style, template"));
  const top = leaf(above), inside = parts.map(p => p.map(leaf)), gone = [above, ...parts.flat()].filter(w => !leaf(w));
  if (gone.length) return { missing: "not drawn: " + gone.join(" / ") };
  const topLine = line(top), roof = (l, other) => l[l.findIndex(e => other.includes(e)) - 1];
  const aboveBox = roof(topLine, line(inside[0][0])), zero = aboveBox.getBoundingClientRect(), view = aboveBox.ownerDocument.defaultView, root = aboveBox.ownerDocument.documentElement;
  const box = r => ({ x: n(r.left), y: n(r.top - zero.top), w: n(r.width), h: n(r.height) });
  const words = e => [...e.childNodes].filter(t => t.nodeType === 3).flatMap(t => [...t.data.matchAll(/\S+/g)].map(m => { const r = e.ownerDocument.createRange(); r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length);
    const tops = new Set([...r.getClientRects()].filter(q => q.width > .5).map(q => Math.round(q.top))); return { word: m[0], rows: tops.size, ...box(r.getBoundingClientRect()) }; }));
  // The box a person sees as the part's own: the first one, from the outside in, with a ground, a border or a shadow; else the outermost.
  const seen = e => { const s = view.getComputedStyle(e); return !/^transparent$|, 0\)$|\/ 0\)$/.test(s.backgroundColor) || s.backgroundImage !== "none" || s.boxShadow !== "none" || ["Top", "Right", "Bottom", "Left"].some(k => s["border" + k + "Style"] !== "none" && parseFloat(s["border" + k + "Width"]) > 0); };
  return { missing: "", window: view.innerWidth, document: root.scrollWidth, above: box(zero), aboveWords: above === "(picture)" ? [] : words(top), picture: above === "(picture)" ? box(top.getBoundingClientRect()) : null,
    parts: inside.map(ls => { const l = line(ls[0]), outer = roof(l, topLine), chain = l.slice(0, l.indexOf(outer) + 1).filter(e => ls.every(x => line(x).includes(e))).reverse();
      return { box: box((chain.find(seen) ?? outer).getBoundingClientRect()), words: ls.flatMap(words) }; }) };
})`;
/** Every box that carries a part's id, in the order of the page. */
const ALL = String.raw`(from => { ${WALK}
  const drawn = all.filter(e => e.matches("[data-question-id], [data-lg-dyn-id]") && e.checkVisibility()), root = drawn[0]?.closest("[data-lg-section]") ?? drawn[0], zero = root?.getBoundingClientRect();
  return drawn.map(e => { const r = e.getBoundingClientRect(); return [e.getAttribute("data-question-id") || e.getAttribute("data-lg-dyn-id"), n(r.left), n(r.top - zero.top), n(r.width), n(r.height)]; }); })`;
export type Placed = [string, number, number, number, number];
export const read = (above: string, parts: string[][]) => (from: string) => `${READ}(${N(from)}, ${N(above)}, ${N(parts)})`;
export const everyPart = (from: string) => `${ALL}(${N(from)})`;

/** Reads until nothing runs any more and three readings in a row are the same. */
async function still<T>(p: Tab, script: string): Promise<T> {
  let last = "", same = 0; const end = Date.now() + LIMIT;
  for (;;) {
    await js(p, `document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))`);
    const runs = await js<number>(p, `document.getAnimations().filter(a => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity).length`), now = N(await js(p, script));
    same = !runs && now === last && now !== "[]" && !/"missing":"[^"]/.test(now) ? same + 1 : 0; last = now;
    if (same >= 2) return JSON.parse(now) as T;
    if (Date.now() > end) { const v = JSON.parse(now); if (v?.missing) throw new Error(v.missing); throw new Error(`it never comes to rest: ${now.slice(0, 300)}`); }
    await new Promise(r => setTimeout(r, 150)); } }

/** The last drawing is done: the preview's own button is on again, no request is open and no drawing waits; after 4 s the three equal readings decide. */
export async function drawn(p: Ed): Promise<void> {
  for (const end = Date.now() + 4000;;) {
    const on = await js<boolean>(p, `(() => { if (!document.querySelector("#lg-studio-canvas-frame")) return true; if (document.querySelector("[data-preview-open]")?.disabled) return false; globalThis.__LG_INSPECTOR__.studio.flushCanvas(); return true; })()`);
    await js(p, "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");
    if (on && !p.busy.size && !await js<boolean>(p, `!!document.querySelector("[data-preview-open]")?.disabled`)) break;
    if (Date.now() > end) { process.stdout.write(`CORNER | drawn | 4 s, going on with three equal readings: button ${on ? "on" : "off"}, open: ${[...p.busy].map((r: any) => r.method() + " " + new URL(r.url()).pathname.replace(/[a-z]+_[0-9A-Z]{20,}/g, "…")).join(", ") || "none"}\n`); break; } await new Promise(r => setTimeout(r, 100)); }
  await settle(p); }

export type Read<T> = (from: string) => string & { of?: T };
export async function onCanvas<T>(p: Ed, script: Read<T>): Promise<Record<Width, T>> {
  const out = {} as Record<Width, T>;
  for (const w of WIDTHS) { await drawn(p); await p.locator(`[data-canvas-switch="${w === 390 ? "mobile" : "desktop"}"]`).filter({ visible: true }).first().click(); await drawn(p); out[w] = await still<T>(p, script(".studio-cell-canvas")); }
  return out; }
export async function onPage<T>(s: Stage, slug: string, script: Read<T>, photo = ""): Promise<Record<Width, T>> {
  const got = await Promise.all(WIDTHS.map(async w => { const p = await s.open(w, w === 390 ? 844 : 900) as Tab;
    try { p.setDefaultTimeout(LIMIT); await p.goto(`https://one.test/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      const v = await still<T>(p, script("")); if (photo) await picture(p, `${photo}-${w}`); return v;
    } finally { await p.context().close(); } }));
  return { 390: got[0]!, 1280: got[1]! }; }

/* ---------- a funnel with the parts on its first screen ---------- */

export interface Funnel { section: string; slug: string; edit: string }
let count = 0;
export async function put(s: Stage, parts: Obj[], row?: Obj): Promise<Funnel> {
  const n = ++count, slug = "corner-" + n, kind = { activity: "Sample", vertical: "Sample" };
  const section = await s.section("Part " + n, [...structuredClone(parts), go_on("p_go")], kind), last = await s.section("Last " + n, [text("p_done", "Done"), go_on("p_end", "Finish")], kind);
  if (row) s.db.prepare("UPDATE leadgen_sections SET content_json=?, content_html=?, headline_text=?, subheadline_text=? WHERE public_id=?").run(...[row.content_json, row.content_html, row.headline_text, row.subheadline_text, section] as string[]);
  const made = await s.send("POST", "/quotes", { quote_name: "Q " + n, funnel_name: "F " + n, activity: "Sample", verticals: ["Sample"], status: "active" }), quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id;
  await s.pages(made.funnels[0].variants[0].public_id, [section, last]);
  const engine = async () => (await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine;
  if (!await engine()) { const t = await s.send("GET", `/dyn/looks-move/${funnel}/compare`); await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }); }
  if (!await engine()) throw new Error("the funnel isn't on today's editor");
  s.link("one", quote, slug); if (n === 1 || !s.db.prepare("SELECT 1 FROM media WHERE site_id='one'").get()) s.library("one");
  return { section, slug, edit: editSection(section, quote) }; }
export const stage = () => openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
export const box = (type: string, id: string, words: string[]): Obj => ({ type, question_id: id, props: {}, children: words.map((w, i) => text(`${id}_in${i + 1}`, w)) });
export const PICTURE: Obj = { type: "ImageBlock", question_id: "p_above", props: { logoMediaId: "still-picture.png", alt: "A picture" } };
export const TEXT: Obj = text("p_above", LINES);

/* ---------- the panel ---------- */

async function openPart(p: Ed, id: string): Promise<void> {
  const row = p.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first(), btn = p.locator(`${SIDE} [data-insp-tab-btn="Style"]`).filter({ visible: true }).first();
  await drawn(p); await row.waitFor({ state: "attached", timeout: LIMIT }); await row.evaluate((e: any) => e.click()); await btn.waitFor({ timeout: LIMIT });
  await openTab(p, SIDE + " [role=tab], " + SIDE + " [data-insp-tab-btn]", "Style"); await drawn(p); }
export async function set(p: Ed, id: string, name: string, word: string): Promise<void> { await openPart(p, id); await find(p, name); await press(p, name, word); await drawn(p); }
export async function keep(p: Ed, at: Funnel): Promise<void> { const status = await save(p, at.section); if (status !== 200) throw new Error(`Save answered ${status}`); await reload(p); await drawn(p); }
export async function saying(p: Ed, id: string, name = SETTING): Promise<string> { await openPart(p, id); await find(p, name); return (await says(p, name)).word; }
/** A request that a reload cuts off never reports its end: a new document starts the count anew. */
export async function edit(s: Stage, at: Funnel): Promise<Ed> { const p = await openEditor(s, { edit: at.edit } as never, 1280); p.on("domcontentloaded", () => p.busy.clear()); return p; }

/* ---------- what is true ---------- */

export interface On { corner: string; words: string[]; /** beside each other at 1280 */ cols?: number; /** the words want more than half */ long?: boolean; /** a width of its own */ own?: number }
const say = (b: Box) => `${b.x},${b.y} ${b.w}x${b.h}`, right = (b: Box) => b.x + b.w, low = (b: Box) => b.y + b.h;
const cover = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x) > 1 && Math.min(low(a), low(b)) - Math.max(a.y, b.y) > 1;

/** AFTER 1, 2, 3 and 4 in numbers; `b` = the same place without a corner. */
export function wrongs(a: Snap, b: Snap, on: On[], w: Width): string[] {
  const bad: string[] = [], up = a.above, half = up.w / 2;
  if (Math.abs(up.x - b.above.x) > 1 || Math.abs(right(up) - right(b.above)) > 1) bad.push(`the part above goes from ${b.above.x}..${right(b.above)} to ${up.x}..${right(up)}`);
  if (a.document > a.window) bad.push(`the document is ${a.document} wide in a window of ${a.window}`);
  if (a.picture && b.picture && (["w", "h", "x", "y"] as const).some(k => Math.abs(a.picture![k] - b.picture![k]) > 1)) bad.push(`the picture turns from ${say(b.picture)} to ${say(a.picture)}`);
  a.parts.forEach((part, i) => { const o = on[i]!, m = part.box, name = `‘${o.corner}’ (${say(m)}, above ${say(up)})`, text = Math.max(...part.words.map(x => right(x))) - Math.min(...part.words.map(x => x.x));
    if (m.w > half + 1) bad.push(`${name}: ${m.w} wide, half of the part above is ${half}`);
    if (o.own && Math.abs(m.w - o.own) > 1) bad.push(`${name}: ${m.w} wide, its own width is ${o.own}`);
    if (o.long && m.w < half * .8) bad.push(`${name}: only ${m.w} wide, its long text has room for ${half}`);
    if (!o.long && !o.own) { const cols = w === 1280 ? o.cols ?? 1 : 1, widest = Math.max(...part.words.map(x => x.w)), most = (cols > 1 ? widest * cols : text) + 80; if (m.w > most) bad.push(`${name}: ${m.w} wide, its content needs at most ${Math.round(most)}`); }
    const x = /right/i.test(o.corner) ? right(m) - right(up) : m.x - up.x, y = /top/i.test(o.corner) ? m.y - up.y : low(m) - low(up);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) bad.push(`${name}: not flush, off by ${Math.round(x * 10) / 10} and ${Math.round(y * 10) / 10}`);
    const cut = part.words.filter(q => q.rows > 1 || q.x < m.x - 1 || right(q) > right(m) + 1 || q.y < m.y - 1 || low(q) > low(m) + 1); if (cut.length) bad.push(`${name}: its own words are cut: ${cut.map(q => q.word).join(" ").slice(0, 80)}`);
    const under = a.aboveWords.filter(q => cover(q, m)); if (under.length) bad.push(`${name}: ${under.length} words lie under it: ${under.map(q => q.word).join(" ").slice(0, 80)}`);
    const beside = a.aboveWords.filter(q => /right/i.test(o.corner) ? right(q) > m.x + 1 : q.x < right(m) - 1); if (beside.length) bad.push(`${name}: ${beside.length} words stand in its room at that side`); });
  const cut = a.aboveWords.filter(q => q.rows > 1 || q.x < up.x - 1 || right(q) > right(up) + 1 || q.y < up.y - 1 || low(q) > low(up) + 1);
  if (cut.length) bad.push(`${cut.length} words of the part above are cut or stand outside: ${cut.map(q => q.word).join(" ").slice(0, 80)}`);
  return bad; }

/** The first place where two readings are further apart than `by`. */
export function apart(a: Snap, b: Snap, by: number): string {
  const one = (what: string, x: Box, y: Box) => { const k = (["x", "y", "w", "h"] as const).find(k => Math.abs(x[k] - y[k]) > by); return k ? `${what}: ${say(x)} / ${say(y)}` : ""; };
  if (a.window !== b.window) return `the window: ${a.window} / ${b.window}`;
  return one("the part above", a.above, b.above) || a.parts.map((p, i) => one(`the part ${i + 1}`, p.box, b.parts[i]!.box)).find(Boolean)
    || a.aboveWords.map((q, i) => one(`the word ‘${q.word}’ above`, q, b.aboveWords[i]!)).find(Boolean) || a.parts.flatMap((p, i) => p.words.map((q, k) => one(`the word ‘${q.word}’ inside`, q, b.parts[i]!.words[k]!))).find(Boolean) || ""; }

/** Presses the corners, saves, loads anew, and holds page and canvas against the numbers. Gives back every wrong thing. */
export async function walk(s: Stage, name: string, above: Obj, parts: { part: Obj; words: string[]; cols?: number; long?: boolean; own?: number }[], rounds: string[][], photo = ""): Promise<string[]> {
  const bad: string[] = [], look = read(above.type === "ImageBlock" ? "(picture)" : LINES, parts.map(p => p.words)) as Read<Snap>, at = await put(s, [above, ...parts.map(p => p.part)]), id = (i: number) => parts[i]!.part.question_id as string;
  const page0 = await onPage<Snap>(s, at.slug, look), p = await edit(s, at);
  try {
    await drawn(p); const canvas0 = await onCanvas<Snap>(p, look);
    for (const w of WIDTHS) { const d = apart(canvas0[w], page0[w], 2); if (d) process.stdout.write(`CORNER | ${name} | before any press, ${w}, canvas / page apart: ${d}\n`); }
    for (const [i, q] of parts.entries()) if (q.own) { await openPart(p, id(i)); await find(p, "Exact width"); await fill(p, "Exact width", String(q.own)).catch(async () => { await press(p, "Exact width", "px"); await fill(p, "Exact width", String(q.own)); }); await drawn(p); }
    for (const corners of rounds) {
      for (const [i, c] of corners.entries()) await set(p, id(i), SETTING, c);
      await keep(p, at);
      for (const [i, c] of corners.entries()) { const got = await saying(p, id(i)); if (got !== c) bad.push(`${name}: the panel says ‘${got}’, not ‘${c}’`); }
      const on = corners.map((corner, i): On => ({ corner, words: parts[i]!.words, cols: parts[i]!.cols, long: parts[i]!.long, own: parts[i]!.own }));
      const canvas = await onCanvas<Snap>(p, look), page = await onPage<Snap>(s, at.slug, look, corners === rounds[0] ? photo : "");
      for (const w of WIDTHS) {
        process.stdout.write(`CORNER | ${name} | ${corners.join(" + ")} | ${w} | page ${page[w].parts.map(x => say(x.box)).join(" + ")} on ${say(page[w].above)} | canvas ${canvas[w].parts.map(x => say(x.box)).join(" + ")} on ${say(canvas[w].above)}\n`);
        bad.push(...wrongs(page[w], page0[w], on, w).map(x => `${name}, page at ${w}: ${x}`), ...wrongs(canvas[w], canvas0[w], on, w).map(x => `${name}, canvas at ${w}: ${x}`));
        /* A picture is higher on the phone canvas than on the page before any press too: older, not this row's. */ const d = apart(canvas0[w], page0[w], 2) ? "" : apart(canvas[w], page[w], 2); if (d) bad.push(`${name} ${corners.join(" + ")} at ${w}, canvas / page: ${d}`); } }
  } finally { await p.context().close().catch(() => {}); }
  return bad; }
