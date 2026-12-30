// CORNER 2, the two causes measured: why a taller corner part stands otherwise on the editor's canvas than on the visitor's page.
// Nothing here says which one is right: every measurement is one line `CAUSE2 <case> <side> <what> <value>`. A case is red only if it couldn't measure.
//
// M1, a text's own margin. Each switch changes only the open canvas, never the page. The canvas's own corner rules are first taken over by a copy,
// so that the canvas can't answer the switch:
//   own   = the height it gives grows by the margin the text has on the canvas
//   page  = the same with the margin the text has on the page (the canvas may give the text another one)
//   frame = the height goes on a frame around the text, as on the page
// M2, a chart: "words or picture?" is asked while the canvas is drawn. The switch asks again with the canvas's own code, once the chart is there.
// Control: a number, green before; the same switches must not move it.
import { afterAll, beforeAll, it } from "vitest";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { js } from "./helpers/dyn-t317-pieces";
import { reload } from "./helpers/dyn-t226-page";
import { text, title } from "./helpers/t41-stage";
import { box, drawn, edit, onPage, put, read, stage, still, WALK, type Box, type Ed, type Obj, type Read, type Snap, type Stage, type Width } from "./helpers/dyn-corner-page";

const T = 480_000, N = JSON.stringify, r1 = (v: number) => Math.round(v * 10) / 10, CANVAS = ".studio-cell-canvas", SHEET = "style[data-studio-layout-corners]";
let s: Stage; beforeAll(async () => { s = await stage(); }, 120_000); afterAll(async () => { await s?.close(); });

/* ---------- what is read ---------- */

/** One element from the words of the part above outwards; the last one is the row (the page's frame, or what stands beside the corner part). */
interface Link { name: string; h: number; marginTop: number; marginBottom: number; paddingTop: number; paddingBottom: number; paddingLeft: number }
interface Seen extends Snap { row: Box; go: Box; before: Box | null; top: number; chain: Link[]; inside: string[] }
const WELCOME = "Welcome";
const LEAF = `const leaf = w => all.find(e => own(e) === w && e.checkVisibility() && !e.closest("script, style, template"));`;
const look = (above: string, words: string[], before: boolean) => ((from: string) => `(() => { const from = ${N(from)}; ${WALK} ${LEAF}
  const top = leaf(${N(above)}), part = leaf(${N(words[0])}), word = leaf("Continue"), first = ${before} ? leaf(${N(WELCOME)}) : null;
  if (!top || !part || !word || first === undefined) return { missing: "not drawn: " + [!top && "the part above", !part && "the corner part", !word && "Continue", first === undefined && "the part before"].filter(Boolean).join(" / ") };
  const button = word.closest("button, a, [role=button], [data-question-id], [data-lg-dyn-id]") ?? word, snap = ${read(above, [words])(from)}; if (snap.missing) return snap;
  const zero = top.getBoundingClientRect().top - snap.own.y, box = e => { const r = e.getBoundingClientRect(); return { x: n(r.left), y: n(r.top - zero), w: n(r.width), h: n(r.height) }; };
  const line = e => { const o = []; for (let a = e; a; a = a.parentElement ?? a.getRootNode().host ?? null) o.push(a); return o; };
  const up = line(top), common = line(part).find(e => up.includes(e)), shared = line(button).includes(common) || !!first && line(first).includes(common), roof = up[up.indexOf(common) - 1];
  let row = snap.above; if (!shared) { const f = box(common), x = Math.min(row.x, f.x), y = Math.min(row.y, f.y); row = { x, y, w: n(Math.max(row.x + row.w, f.x + f.w) - x), h: n(Math.max(row.y + row.h, f.y + f.h) - y) }; }
  const name = e => e.tagName.toLowerCase() + (e.matches("[data-lg-corner-frame], [data-cause2-frame]") ? "(frame)" : "") + [...e.classList].slice(0, 2).map(c => "." + c).join("");
  const chain = up.slice(0, up.indexOf(common) + (shared ? 0 : 1)).map(e => { const c = e.ownerDocument.defaultView.getComputedStyle(e), v = k => n(parseFloat(c[k]) || 0); return { name: name(e), h: n(e.getBoundingClientRect().height), marginTop: v("marginTop"), marginBottom: v("marginBottom"), paddingTop: v("paddingTop"), paddingBottom: v("paddingBottom"), paddingLeft: v("paddingLeft") }; });
  const inside = [...roof.querySelectorAll("*")].filter(e => e.checkVisibility()).slice(0, 14).map(e => { const b = box(e); return name(e) + (own(e) ? "‘" + own(e).slice(0, 20) + "’" : "") + " " + b.x + "," + b.y + " " + b.w + "x" + b.h; });
  return { ...snap, row, go: box(button), before: first && box(first), top: n(zero + snap.parts[0].box.y - button.ownerDocument.documentElement.getBoundingClientRect().top), chain, inside }; })()`) as Read<Seen>;

const right = (b: Box) => b.x + b.w, low = (b: Box) => b.y + b.h, say = (b: Box) => `${b.x},${b.y} ${b.w}x${b.h}`;
const line = (name: string, side: string, what: string, value: string | number) => process.stdout.write(`CAUSE2 ${name} ${side} ${what} ${value}\n`);
const edges = (t: Seen): Record<string, number> => { const c = t.parts[0]!.box, r = t.row; return { left: r1(c.x - r.x), right: r1(right(r) - right(c)), top: r1(c.y - r.y), bottom: r1(low(r) - low(c)), "row-to-Continue": r1(t.go.y - low(r)),
  "part-to-Continue": r1(t.go.y - c.y), "part-starts-at": t.top, ...(t.before ? { "part-after-the-one-before": r1(c.y - low(t.before)) } : {}) }; };
const under = (t: Seen) => { const c = t.parts[0]!.box; return t.aboveWords.filter(q => Math.min(right(q), right(c)) - Math.max(q.x, c.x) > 1 && Math.min(low(q), low(c)) - Math.max(q.y, c.y) > 1).map(q => q.word).join(" ") || "none"; };

/** Boxes, margins, padding, who carries the height, the edges. */
function tell(name: string, side: string, t: Seen): void {
  const carrier = t.chain.reduce((a, b) => b.paddingTop + b.paddingBottom > a.paddingTop + a.paddingBottom ? b : a);
  line(name, side, "corner-part", say(t.parts[0]!.box)); line(name, side, "row", say(t.row)); line(name, side, "above", say(t.above)); line(name, side, "Continue", say(t.go));
  line(name, side, "chain", t.chain.map(e => `${e.name} h=${e.h} margin=${e.marginTop}/${e.marginBottom} padding=${e.paddingTop}/${e.paddingBottom}`).join(" < "));
  line(name, side, "carrier", carrier.paddingTop + carrier.paddingBottom ? `${carrier.name} padding=${carrier.paddingTop}/${carrier.paddingBottom}` : "none");
  line(name, side, "edges", Object.entries(edges(t)).map(([k, v]) => `${k}=${v}`).join(" ")); line(name, side, "words-under-the-corner-part", under(t)); }
function against(name: string, side: string, canvas: Seen, page: Seen): void {
  const a = edges(canvas), b = edges(page), off = Object.keys(b).filter(k => !(Math.abs(a[k]! - b[k]!) <= 1));
  line(name, side, "against-the-page", off.length ? `NOT EQUAL ${off.map(k => `${k}=${a[k]}/${b[k]}`).join(" ")}` : "ALL EDGES EQUAL TO 1 PX"); }
function moved(name: string, side: string, now: Seen, then: Seen): void {
  const all = (t: Seen) => [t.row, t.above, t.go, t.parts[0]!.box].flatMap(b => [b.x, b.y, b.w, b.h]).concat(t.top), a = all(now), b = all(then);
  line(name, side, "moved-by-at-most", r1(Math.max(...a.map((v, i) => Math.abs(v - b[i]!))))); }

/* ---------- the switches, only in the open canvas ---------- */

type Switch = "own" | "page" | "frame";
const turn = (part: string, at: string, which: Switch, pageMargin: number) => `(() => { const from = ${N(CANVAS)}; ${WALK} ${LEAF}
  const part = leaf(${N(part)}); if (!part) return { missing: "the corner part isn't drawn" };
  const doc = part.ownerDocument, view = doc.defaultView, top = ${/^top/.test(at)}, left = ${/left$/.test(at)}, side = top ? "bottom" : "top";
  let hold = globalThis.__cause2;
  if (!hold) { const live = doc.querySelector(${N(SHEET)}); if (!live || !live.textContent) return { missing: "the canvas has no corner rules" };
    const copy = doc.createElement("style"); copy.textContent = live.textContent; live.replaceWith(copy); hold = globalThis.__cause2 = { copy, css: copy.textContent, undo: null }; }
  hold.undo?.(); hold.undo = null; hold.copy.textContent = hold.css;
  const rules = [...hold.copy.sheet.cssRules].filter(r => r.style), el = r => r && doc.querySelector(r.selectorText);
  const slot = el(rules.find(r => r.style.position === "absolute" && el(r)?.contains(part))), place = rules.filter(r => r.style.top && el(r) === slot).at(-1);
  const given = rules.find(r => r.style.getPropertyValue("padding-" + side)), host = el(given), above = el(rules.find(r => r.style.overflowWrap === "anywhere")) ?? host;
  if (!slot || !place || !host || !above) return { missing: "no rule for " + [!slot && "the corner part", !place && "its place", !host && "the height", !above && "the part above"].filter(Boolean).join(" / ") };
  const px = (e, k) => parseFloat(view.getComputedStyle(e).getPropertyValue(k)) || 0, full = px(host, "padding-" + side), margin = ${which === "page" ? pageMargin : 'px(above, "margin-" + side)'};
  let did;
  if (${which !== "frame"}) { given.style.setProperty("padding-" + side, full + margin + "px", "important"); did = "margin-" + side + "=" + n(margin) + " added to padding-" + side + "=" + n(full); }
  else { given.style.removeProperty("padding-" + side); given.style.removeProperty("min-height"); const room = full - px(host, "padding-" + side), frame = doc.createElement("div");
    frame.setAttribute("data-cause2-frame", ""); frame.style.position = "relative"; frame.style.setProperty("padding-" + side, room + "px"); host.before(frame); frame.append(host);
    hold.undo = () => { frame.before(host); frame.remove(); }; did = "padding-" + side + "=" + n(room) + " on a frame around " + host.tagName.toLowerCase(); }
  const a = above.getBoundingClientRect(), c = slot.getBoundingClientRect(), to = (k, by) => place.style.setProperty(k, parseFloat(place.style.getPropertyValue(k)) + by + "px", "important");
  to("top", top ? a.top - c.top : a.bottom - c.bottom); to("left", left ? a.left - c.left : a.right - c.right);
  return { missing: "", did }; })()`;

/** The canvas's own code draws its layout anew, as after any change of its parts: the parts themselves stay. A copy of the rules goes first. */
async function again(p: Ed): Promise<void> {
  const FRAME = `document.getElementById("lg-studio-canvas-frame")?.contentDocument`;
  const none = await js<string>(p, `(() => { const doc = ${FRAME}, region = doc?.getElementById("lg-studio-canvas-render"); if (!region) return "the canvas isn't there";
    const hold = globalThis.__cause2; if (hold) { hold.undo?.(); hold.copy.remove(); globalThis.__cause2 = undefined; }
    doc.querySelectorAll(${N(SHEET)}).forEach(e => e.setAttribute("data-cause2-old", "")); const mark = doc.createComment("again"); region.append(mark); mark.remove(); return ""; })()`);
  if (none) throw new Error(none);
  await p.waitForFunction(`!!${FRAME}?.querySelector(${N(SHEET + ":not([data-cause2-old])")})`, undefined, { timeout: 20_000 }); await drawn(p); }
async function canvasAt(p: Ed, w: Width, script: Read<Seen>): Promise<Seen> {
  await drawn(p); await p.locator(`[data-canvas-switch="${w === 390 ? "mobile" : "desktop"}"]`).filter({ visible: true }).first().click(); await drawn(p); return still<Seen>(p, script(CANVAS)); }

/** All three switches one after the other, each from the same start; `then` = the canvas as it was. */
async function switches(p: Ed, name: string, q: Case, corner: Corner, script: Read<Seen>, page: Seen, then: Seen): Promise<void> {
  // The text of the page: the innermost element that has a margin at the side where the height is given.
  const side = /^Top/.test(corner) ? "marginBottom" : "marginTop", margin = page.chain.find(e => !/\(frame\)/.test(e.name) && e[side])?.[side] ?? 0;
  for (const which of ["own", "page", "frame"] as const) {
    const got = await js<{ missing: string; did: string }>(p, turn(q.inside[0]!, CORNERS[corner], which, margin)); if (got.missing) throw new Error(`${name}, ${which}: ${got.missing}`);
    const now = await still<Seen>(p, script(CANVAS)), where = `canvas+${which}`;
    line(name, where, "switch", got.did); tell(name, where, now); against(name, where, now, page); moved(name, where, now, then); } }

/* ---------- the cases ---------- */

const CORNERS = { "Top right": "top_right", "Top left": "top_left", "Bottom right": "bottom_right", "Bottom left": "bottom_left" } as const;
type Corner = keyof typeof CORNERS;
interface Case { name: string; above: Obj; words: string; part: Obj; inside: string[]; before: boolean }
const HEAD = "Find the plan that suits you best and start today with us", SHORT = "Your plan", LINE = "One short line";
const CARD: Obj = { type: "CardPanel", question_id: "p_part", props: {}, children: [{ type: "ImageBlock", question_id: "p_part_pic", props: { logoMediaId: "still-picture.png", alt: "A small picture" } }, text("p_part_in1", "Free plan"), text("p_part_in2", "Open to everyone")] };
const CARD_WORDS = ["Free plan", "Open to everyone"], COLUMN_WORDS = ["Six short questions that take you no more than two minutes in all", "You may stop at any time and go on later where you left"];
const HEADLINE: Case = { name: "Card-on-Headline", above: title("p_above", HEAD), words: HEAD, part: CARD, inside: CARD_WORDS, before: false };
const ONTEXT: Case = { name: "Card-on-Text", above: text("p_above", LINE), words: LINE, part: CARD, inside: CARD_WORDS, before: true };
const COLUMNS: Case = { name: "Columns-on-Headline", above: title("p_above", SHORT), words: SHORT, part: box("Columns", "p_part", COLUMN_WORDS), inside: COLUMN_WORDS, before: true };
const CHART: Case = { name: "Card-on-chart", above: { type: "Visual", question_id: "p_above", props: defaultVisualProps("bars") as unknown as Obj }, words: "Progress", part: CARD, inside: CARD_WORDS, before: false };
const NUMBER: Case = { name: "Card-on-number", above: { type: "BigNumber", question_id: "p_above", props: { number: { num: 36 }, label: "days to your goal" } }, words: "days to your goal", part: CARD, inside: CARD_WORDS, before: true };

/** The corner is already stored: page and editor open with it. */
async function open(q: Case, corner: Corner) {
  const script = look(q.words, q.inside, q.before), part = { ...q.part, props: { ...q.part.props as Obj, dyn: { corner: { at: CORNERS[corner] } } } };
  const at = await put(s, [...(q.before ? [text("p_before", WELCOME)] : []), q.above, part]);
  return { script, page: await onPage<Seen>(s, at.slug, script), p: await edit(s, at), label: (w: Width) => `${q.name}/${corner.replace(" ", "-")}/${w}` }; }

// 1280 too where the width matters: the canvas's least distance between parts is another one there, and so may be the text's margin.
const M1: [Case, Corner, Width[]][] = [[HEADLINE, "Top right", [390]], [ONTEXT, "Top left", [390]], [ONTEXT, "Bottom right", [390, 1280]], [COLUMNS, "Top right", [390, 1280]]];
for (const [q, corner, widths] of M1) it(`CAUSE2 M1 ${q.name}, ${corner}: the text's own margin, and the canvas with each switch`, async () => {
  const { script, page, p, label } = await open(q, corner);
  try { for (const [i, w] of widths.entries()) { if (i) await again(p);
    const canvas = await canvasAt(p, w, script), name = label(w); tell(name, "page", page[w]); tell(name, "canvas", canvas); against(name, "canvas", canvas, page[w]);
    await switches(p, name, q, corner, script, page[w], canvas); }
  } finally { await p.context().close().catch(() => {}); } }, T);

interface Moment { at: number; view: string; ask: number; answer: string; inside: number; word: boolean; media: string; shadow: boolean; height: number }
/** Looks once in every frame of the editor; a moment is kept when something changed. `ask` = the how manieth corner rules of the canvas. */
const WATCH = `if (self === top) { const log = globalThis.__cause2log = [], ids = new WeakMap(); let count = 0, last = ""; const see = () => { requestAnimationFrame(see);
  const frame = document.getElementById("lg-studio-canvas-frame"), doc = frame && frame.contentDocument; if (!doc) return;
  const sheet = doc.querySelector(${N(SHEET)}), chart = doc.querySelector(".lg-dyn-visual"); if (sheet && !ids.has(sheet)) ids.set(sheet, ++count);
  const now = { view: frame.getAttribute("data-canvas-frame-viewport") || "", ask: sheet ? ids.get(sheet) : 0, answer: !sheet || !sheet.textContent ? "none" : /overflow-wrap/.test(sheet.textContent) ? "words" : "picture", inside: chart ? chart.childElementCount : -1,
    word: !!chart && /Progress/.test(chart.textContent), media: chart?.querySelector("img,svg,video,canvas,picture")?.tagName.toLowerCase() ?? "none", shadow: !!chart && [chart, ...chart.querySelectorAll("*")].some(e => e.shadowRoot), height: chart ? Math.round(chart.getBoundingClientRect().height) : 0 };
  const text = JSON.stringify(now); if (text !== last && log.length < 200) log.push({ at: Math.round(performance.now()), ...now }); last = text; }; requestAnimationFrame(see); }`;
const moments = (p: Ed) => js<Moment[]>(p, "globalThis.__cause2log ?? []");

it("CAUSE2 M2 Card-on-chart, Bottom left: when is \"words or picture?\" asked, when is the chart drawn, and what if it is asked again", async () => {
  const q = CHART, corner = "Bottom left", w = 390, { script, page, p, label } = await open(q, corner), name = label(w);
  const chart = (side: string, t: Seen) => { tell(name, side, t); line(name, side, "padding-left", Math.max(...t.chain.map(e => e.paddingLeft))); line(name, side, "what-lies-where", t.inside.join(" | ")); };
  try {
    await p.addInitScript(WATCH); await reload(p); const canvas = await canvasAt(p, w, script), seen = await moments(p);
    const ask = seen.find(m => m.answer !== "none"), drawing = seen.find(m => m.word), end = seen.at(-1); if (!ask || !drawing || !end) throw new Error(`${!ask ? "no question" : "no drawing"} seen in ${seen.length} moments`);
    for (const m of seen) line(name, "canvas", "moment", `${m.at}ms view=${m.view} ask=${m.ask} answer=${m.answer} drawn-in-the-chart=${m.inside} Progress=${m.word} picture-tag=${m.media} shadow=${m.shadow} height=${m.height}`);
    line(name, "canvas", "first-asked", `${ask.at}ms answer=${ask.answer} Progress=${ask.word} picture-tag=${ask.media}`); line(name, "canvas", "chart-drawn", `${drawing.at}ms`);
    line(name, "canvas", "last-asked", `${seen.find(m => m.ask === end.ask)!.at}ms ask=${end.ask} answer=${end.answer}`);
    chart("page", page[w]); chart("canvas", canvas); against(name, "canvas", canvas, page[w]);
    await again(p); const now = await still<Seen>(p, script(CANVAS)), after = (await moments(p)).slice(seen.length);
    for (const m of after) line(name, "canvas+again", "moment", `${m.at}ms ask=${m.ask} answer=${m.answer} drawn-in-the-chart=${m.inside} Progress=${m.word} picture-tag=${m.media} shadow=${m.shadow} height=${m.height}`);
    chart("canvas+again", now); against(name, "canvas+again", now, page[w]); moved(name, "canvas+again", now, canvas);
    line(name, "canvas+again", "Progress-free", under(now) === "none" ? "yes" : `no, under it: ${under(now)}`);
    await switches(p, name + "/asked-again", q, corner, script, page[w], now);
  } finally { await p.context().close().catch(() => {}); } }, T);

for (const corner of ["Top left", "Bottom right"] as const) it(`CAUSE2 control ${NUMBER.name}, ${corner}: the same switches`, async () => {
  const w = 390, { script, page, p, label } = await open(NUMBER, corner), name = label(w);
  try {
    const canvas = await canvasAt(p, w, script); tell(name, "page", page[w]); tell(name, "canvas", canvas); against(name, "canvas", canvas, page[w]);
    await again(p); const now = await still<Seen>(p, script(CANVAS)); against(name, "canvas+again", now, page[w]); moved(name, "canvas+again", now, canvas);
    await switches(p, name, NUMBER, corner, script, page[w], now);
  } finally { await p.context().close().catch(() => {}); } }, T);
