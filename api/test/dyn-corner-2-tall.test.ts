// CORNER 2: a corner part (‘Overlap corner’ on Card and Columns) that is taller than the part above it covers nothing.
// Every number is measured on the drawn page and the drawn canvas. On 84cc21e02 the rows a and c have to be red, b, d and e green.
//
// Planted faults, one for each kind of row (l3/client/place.ts = page, r6-p07/canvas.ts = canvas):
// a. page: in fitOnCorner give the part above no height for a corner that starts with "bottom" (or none at all) → "stands … outside the row".
//    canvas: leave the same height out of fitCorners → the same words with "canvas" in front, and "canvas / page".
//    redraw: at the end of `lay` (canvas) or `draw` (page) ask for the next drawing with requestAnimationFrame → "it draws again and again".
// b. page or canvas: give the part above 2 px more than it needs, also where the corner part is lower → "was … on 84cc21e02".
// c. page: in `lay` don't take the given height back before measuring → "after the word is short again"; or don't watch the slot → "a longer word".
// d. page: call placeOnCorner with `dyn.corner?.at ?? "top_right"` whenever there is a `dyn` (canvas: the same in `visit`); ‘No’ leaves an empty one → "after ‘No’".
// e. page: let a Group (Stack) or a Grid (GridContainer) take the way of fitOnCorner too → "Walk 03".
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { reset, js } from "./helpers/dyn-t317-pieces";
import { find } from "./helpers/dyn-t317-table";
import { text, title, type Tab } from "./helpers/t41-stage";
import { apart, box, edit, everyPart, keep, LINES, onCanvas, onPage, PICTURE, put, read, saying, set, SETTING, stage, still, TEXT, WALK, WIDTHS, type Box, type Obj, type Placed, type Read, type Snap, type Stage, type Width } from "./helpers/dyn-corner-page";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import RECORDED from "./fixtures/dyn-corner-1-recorded.json";

const T = 480_000, N = JSON.stringify, r1 = (v: number) => Math.round(v * 10) / 10;
let s: Stage; beforeAll(async () => { s = await stage(); }, 120_000); afterAll(async () => { await s?.close(); });

/* ---------- what is measured ---------- */

/** `row` = the box of the part above, together with a frame that holds only it and the corner part. `top` = where the corner part starts in the document. */
interface Tall extends Snap { row: Box; go: Box; hits: string[]; before: Box | null; top: number; styles: string }
const WELCOME = "Welcome";
const tall = (above: string, words: string[], before: boolean) => ((from: string) => `(() => { const from = ${N(from)}; ${WALK}
  const leaf = w => all.find(e => (w === "(picture)" ? e.matches("img") && /still-picture/.test(e.currentSrc || e.src) && e.complete && e.naturalWidth > 0 : own(e) === w) && e.checkVisibility() && !e.closest("script, style, template"));
  const top = leaf(${N(above)}), part = leaf(${N(words[0])}), word = leaf("Continue"), first = ${before} ? leaf(${N(WELCOME)}) : null;
  if (!top || !part || !word || first === undefined) return { missing: "not drawn: " + [!top && "the part above", !part && "the corner part", !word && "Continue", first === undefined && "the part before"].filter(Boolean).join(" / ") };
  const button = word.closest("button, a, [role=button], [data-question-id], [data-lg-dyn-id]") ?? word; button.scrollIntoView({ block: "center", behavior: "instant" });
  const snap = ${read(above, [words])(from)}; if (snap.missing) return snap;
  const zero = top.getBoundingClientRect().top - snap.own.y, box = e => { const r = e.getBoundingClientRect(); return { x: n(r.left), y: n(r.top - zero), w: n(r.width), h: n(r.height) }; };
  const line = e => { const o = []; for (let a = e; a; a = a.parentElement ?? a.getRootNode().host ?? null) o.push(a); return o; };
  const mine = line(part), common = mine.find(e => line(top).includes(e)), slot = mine[mine.indexOf(common) - 1], roof = line(top)[line(top).indexOf(common) - 1];
  let row = snap.above; if (!line(button).includes(common) && !(first && line(first).includes(common))) { const f = box(common), x = Math.min(row.x, f.x), y = Math.min(row.y, f.y); row = { x, y, w: n(Math.max(row.x + row.w, f.x + f.w) - x), h: n(Math.max(row.y + row.h, f.y + f.h) - y) }; }
  const b = button.getBoundingClientRect(), hits = [[.25, .25], [.75, .25], [.25, .75], [.75, .75]].map(([x, y]) => { const e = button.getRootNode().elementFromPoint(b.left + b.width * x, b.top + b.height * y); return !e ? "nothing" : button.contains(e) ? "" : slot.contains(e) ? "the corner part" : e.tagName.toLowerCase(); });
  return { ...snap, row, go: box(button), hits, before: first && box(first), top: n(zero + snap.parts[0].box.y - button.ownerDocument.documentElement.getBoundingClientRect().top),
    styles: [roof, slot].flatMap(e => [e, ...e.querySelectorAll("*")]).map(e => e.getAttribute("style") ?? "").join("|") }; })()`) as Read<Tall>;

const right = (b: Box) => r1(b.x + b.w), low = (b: Box) => r1(b.y + b.h), say = (b: Box) => `${b.x},${b.y} ${b.w}x${b.h}`;
const both = (a: Box, b: Box) => ({ w: r1(Math.min(right(a), right(b)) - Math.max(a.x, b.x)), h: r1(Math.min(low(a), low(b)) - Math.max(a.y, b.y)) });
const over = (a: Box, b: Box, by = .1) => { const o = both(a, b); return o.w > by && o.h > by ? `${o.w}x${o.h}` : ""; };

/** Points 1 and 2 on one reading. */
function laws(t: Tall, corner: string, page: boolean): string[] {
  const bad: string[] = [], c = t.parts[0]!.box, r = t.row, name = `‘${corner}’`;
  if (c.y < r.y - .5 || low(c) > low(r) + .5 || c.x < r.x - 1 || right(c) > right(r) + 1) bad.push(`${name}: the corner part stands ${c.y} to ${low(c)} (${c.x} to ${right(c)}), outside the row of the part above, ${r.y} to ${low(r)} (${r.x} to ${right(r)})`);
  const x = /right/i.test(corner) ? right(c) - right(r) : c.x - r.x, y = /top/i.test(corner) ? c.y - r.y : low(c) - low(r);
  if (Math.abs(x) > 1 || Math.abs(y) > 1) bad.push(`${name}: not on its corner of the row, off by ${r1(x)} and ${r1(y)}`);
  const on = over(c, t.go); if (on) bad.push(`${name}: it covers ${on} px of Continue: it ends at ${low(c)}, Continue starts at ${t.go.y}`);
  const lost = t.hits.map((h, i) => (page ? h : h === "the corner part" ? h : "") && `${["top left", "top right", "bottom left", "bottom right"][i]} reaches ${h}`).filter(Boolean); if (lost.length) bad.push(`${name}: a press on Continue's quarter ${lost.join(", ")}`);
  const first = t.before && over(c, t.before); if (first) bad.push(`${name}: it covers ${first} px of the part before the part above: it starts at ${c.y}, that part ends at ${low(t.before!)}`);
  if (page && t.top < -.5) bad.push(`${name}: ${-t.top} px of it are cut off at the window's top`);
  const under = t.aboveWords.filter(q => over(q, c, 1)); if (under.length) bad.push(`${name}: words of the part above lie under it: ${under.map(q => q.word).join(" ").slice(0, 80)}`);
  const out = [...t.aboveWords.filter(q => q.x < r.x - 1 || right(q) > right(r) + 1 || q.y < r.y - 1 || low(q) > low(r) + 1), ...t.parts[0]!.words.filter(q => q.x < c.x - 1 || right(q) > right(c) + 1 || q.y < c.y - 1 || low(q) > low(c) + 1)];
  if (out.length) bad.push(`${name}: words stand outside their own part: ${out.map(q => q.word).join(" ").slice(0, 80)}`);
  return bad; }

/** Point 6: the corner part's four edges against its own row, and the way from the row to Continue. `older` = the part above had another height on this canvas before any press: that edge is only named. */
function unlike(canvas: Tall, page: Tall, corner: string, older: boolean, where: string): string[] {
  const edges = (t: Tall) => { const c = t.parts[0]!.box, r = t.row; return { left: r1(c.x - r.x), right: r1(right(r) - right(c)), top: r1(c.y - r.y), bottom: r1(low(r) - low(c)), "way to Continue": r1(t.go.y - low(r)) }; };
  const a = edges(canvas), b = edges(page), far = /top/i.test(corner) ? "bottom" : "top";
  return (Object.keys(a) as (keyof typeof a)[]).filter(k => Math.abs(a[k] - b[k]) > 1).flatMap(k => { const words = `‘${corner}’, canvas / page, ${k}: ${a[k]} / ${b[k]}`;
    if (older && k === far) { process.stdout.write(`CORNER2 | ${where} | older difference of height, not judged | ${words}\n`); return []; } return [words]; }); }

/** In how many of 60 frames something is drawn anew: styles of parts on the page, style sheets on the canvas. */
const REDRAWN = (from: string) => `(() => { const from = ${N(from)}; ${WALK}
  let wrote = false, times = 0, frames = 0; const eye = new MutationObserver(l => { if (!from || l.some(m => (m.target.nodeType === 1 ? m.target : m.target.parentNode)?.nodeName.toLowerCase() === "style")) wrote = true; });
  for (const root of new Set(all.map(e => e.getRootNode()))) eye.observe(root, from ? { childList: true, characterData: true, subtree: true } : { attributes: true, attributeFilter: ["style"], subtree: true });
  return new Promise(done => { const next = () => { if (wrote) times++; wrote = false; if (++frames < 60) requestAnimationFrame(next); else { eye.disconnect(); done(times); } }; requestAnimationFrame(next); }); })()`;
async function calm(p: Tab, from: string): Promise<string[]> { const times = await js<number>(p, REDRAWN(from)); return times > 10 ? [`it draws again and again: in ${times} of 60 frames`] : []; }

/* ---------- a. the pairs: points 1, 2, 3 and 6 ---------- */

const HEAD = "Find the plan that suits you best and start today with us", SHORT = "Your plan", LINE = "One short line";
const CARD: Obj = { type: "CardPanel", question_id: "p_part", props: {}, children: [{ type: "ImageBlock", question_id: "p_part_pic", props: { logoMediaId: "still-picture.png", alt: "A small picture" } }, text("p_part_in1", "Free plan"), text("p_part_in2", "Open to everyone")] };
const CARD_WORDS = ["Free plan", "Open to everyone"], COLUMN_WORDS = ["Six short questions that take you no more than two minutes in all", "You may stop at any time and go on later where you left"];
const COLUMNS = box("Columns", "p_part", COLUMN_WORDS), CORNERS = { "Top right": "top_right", "Top left": "top_left", "Bottom right": "bottom_right", "Bottom left": "bottom_left" } as const;
type Corner = keyof typeof CORNERS;
const on = (part: Obj, corner: Corner): Obj => ({ ...part, props: { ...part.props as Obj, dyn: { corner: { at: CORNERS[corner] } } } });

/** `pressed` in the panel, saved, loaded anew, read on canvas and page; `kept` = already stored, read on the page. `before` = a part stands before the part above; without it the part above is the first of the page. */
interface Pair { name: string; above: Obj; words: string; part: Obj; inside: string[]; before: boolean; pressed: Corner[]; kept: Corner[] }
const PAIRS: Pair[] = [
  { name: "Card on a Headline", above: title("p_above", HEAD), words: HEAD, part: CARD, inside: CARD_WORDS, before: false, pressed: ["Top right", "Bottom left", "Top left", "Bottom right"], kept: [] },
  { name: "Card on a Text", above: text("p_above", LINE), words: LINE, part: CARD, inside: CARD_WORDS, before: true, pressed: ["Top left", "Bottom right"], kept: ["Top right", "Bottom left"] },
  { name: "Card on a bar chart", above: { type: "Visual", question_id: "p_above", props: defaultVisualProps("bars") as unknown as Obj }, words: "Progress", part: CARD, inside: CARD_WORDS, before: false, pressed: ["Top right", "Bottom left"], kept: ["Top left", "Bottom right"] },
  { name: "Card on a number", above: { type: "BigNumber", question_id: "p_above", props: { number: { num: 36 }, label: "days to your goal" } }, words: "days to your goal", part: CARD, inside: CARD_WORDS, before: true, pressed: ["Top left", "Bottom right"], kept: ["Top right", "Bottom left"] },
  { name: "Card on a small picture", above: PICTURE, words: "(picture)", part: CARD, inside: CARD_WORDS, before: true, pressed: ["Top right", "Bottom left"], kept: ["Top left", "Bottom right"] },
  { name: "Columns on a Headline of one line", above: title("p_above", SHORT), words: SHORT, part: COLUMNS, inside: COLUMN_WORDS, before: true, pressed: ["Top right", "Bottom left"], kept: ["Top left", "Bottom right"] },
];
type Found = Record<Width, string[]>;
const log = (name: string, corner: string, w: Width, where: string, t: Tall) => process.stdout.write(`CORNER2 | ${name} | ${corner} | ${w} | ${where} | part ${say(t.parts[0]!.box)} | row ${say(t.row)} | above ${say(t.above)} | Continue ${say(t.go)} | starts at ${t.top} of the document\n`);

async function pair(q: Pair): Promise<Found> {
  const bad: Found = { 390: [], 1280: [] }, look = tall(q.words, q.inside, q.before), all = (part: Obj) => [...(q.before ? [text("p_before", WELCOME)] : []), q.above, part];
  const at = await put(s, all(q.part)), page0 = await onPage<Tall>(s, at.slug, look), p = await edit(s, at);
  const judge = (page: Record<Width, Tall>, corner: Corner, canvas?: Record<Width, Tall>, canvas0?: Record<Width, Tall>) => { for (const w of WIDTHS) {
    log(q.name, corner, w, "page", page[w]); if (canvas) log(q.name, corner, w, "canvas", canvas[w]);
    if (page[w].parts[0]!.box.h < page0[w].above.h + 4) bad[w].push(`‘${corner}’: this row proves nothing, the corner part (${page[w].parts[0]!.box.h}) isn't taller than the part above (${page0[w].above.h})`);
    bad[w].push(...laws(page[w], corner, true).map(x => `page ${x}`));
    if (canvas && canvas0) bad[w].push(...laws(canvas[w], corner, false).map(x => `canvas ${x}`), ...unlike(canvas[w], page[w], corner, Math.abs(canvas0[w].above.h - page0[w].above.h) > 1, `${q.name} | ${w}`)); } };
  try {
    const canvas0 = await onCanvas<Tall>(p, look);
    for (const corner of q.pressed) { await set(p, "p_part", SETTING, corner); await keep(p, at); judge(await onPage<Tall>(s, at.slug, look), corner, await onCanvas<Tall>(p, look), canvas0); }
    const again = await calm(p, ".studio-cell-canvas"); for (const w of WIDTHS) bad[w].push(...again.map(x => `canvas ${x}`));
  } finally { await p.context().close().catch(() => {}); }
  for (const corner of q.kept) judge(await onPage<Tall>(s, (await put(s, all(on(q.part, corner)))).slug, look), corner);
  return bad; }

/** Both widths come out of one walk; each has its own case. */
const walked = new Map<string, Promise<Found>>();
const once = (name: string, body: () => Promise<Found>) => { let found = walked.get(name); if (!found) walked.set(name, found = body()); return found; };
for (const q of PAIRS) for (const w of WIDTHS) it(`CORNER2 a. ${q.name}: the row is as high as the corner part, Continue is free, at ${w}`, async () => { expect((await once(q.name, () => pair(q)))[w]).toEqual([]); }, T);

/* ---------- b. point 4: where the corner part isn't taller, nothing moves ---------- */

/** Page and canvas of the code of 84cc21e02, from its own run: the corner part and the part above. Continue stood 26 px under the part above. */
const LOW: { name: string; above: Obj; words: string; part: Obj; inside: string[]; corner: Corner; canvas: boolean; was: Partial<Record<Width, [part: number[], above: number[]]>> }[] = [
  { name: "Card on a Text", above: TEXT, words: LINES, part: box("CardPanel", "p_part", ["New"]), inside: ["New"], corner: "Top right", canvas: true, was: { 390: [[292.1, 0, 76.9, 101], [21, 0, 348, 190]], 1280: [[816.1, 0, 76.9, 101], [387, 0, 506, 114]] } },
  { name: "Card on a Text", above: TEXT, words: LINES, part: box("CardPanel", "p_part", ["New"]), inside: ["New"], corner: "Bottom left", canvas: true, was: { 390: [[21, 89, 76.9, 101], [21, 0, 348, 190]], 1280: [[387, 13, 76.9, 101], [387, 0, 506, 114]] } },
  { name: "Columns on a Text", above: TEXT, words: LINES, part: box("Columns", "p_part", ["Left", "Right"]), inside: ["Left", "Right"], corner: "Bottom right", canvas: false, was: { 390: [[326.9, 117, 42.1, 54], [21, 0, 348, 171]], 1280: [[792.7, 114, 100.3, 19], [387, 0, 506, 133]] } },
  { name: "Card on a picture", above: PICTURE, words: "(picture)", part: box("CardPanel", "p_part", ["New"]), inside: ["New"], corner: "Top right", canvas: false, was: { 1280: [[816.1, 0, 76.9, 101], [387, 0, 506, 124]] } },
];
async function lower(): Promise<Found> {
  const bad: Found = { 390: [], 1280: [] };
  for (const q of LOW) { const look = tall(q.words, q.inside, false), at = await put(s, [q.above, on(q.part, q.corner)]), seen: [string, Record<Width, Tall>][] = [["page", await onPage<Tall>(s, at.slug, look)]];
    if (q.canvas) { const p = await edit(s, at); try { seen.push(["canvas", await onCanvas<Tall>(p, look)]); } finally { await p.context().close().catch(() => {}); } }
    for (const [where, t] of seen) for (const w of WIDTHS) { const was = q.was[w]; if (!was) continue; log(q.name, q.corner, w, where, t[w]);
      const hold = (what: string, b: Box, then: number[]) => { const now = [b.x, b.y, b.w, b.h]; if (now.some((v, i) => r1(Math.abs(v - then[i]!)) > .5)) bad[w].push(`${where}, ${q.name}, ‘${q.corner}’: ${what} is ${now.join(" ")}, was ${then.join(" ")} on 84cc21e02`); };
      hold("the corner part", t[w].parts[0]!.box, was[0]); hold("the part above", t[w].above, was[1]);
      hold("Continue", t[w].go, [w === 390 ? 35 : 480, was[1][3]! + 26, 320, 52]); } }
  return bad; }
for (const w of WIDTHS) it(`CORNER2 b. A corner part that isn't taller: every place and size as on 84cc21e02, at ${w}`, async () => { expect((await once("lower", lower))[w]).toEqual([]); }, T);

/* ---------- c. point 5: it follows ---------- */

async function follow(w: Width, corner: Corner): Promise<string[]> {
  const bad: string[] = [], look = tall(HEAD, [CARD_WORDS[0]!], false)(""), at = await put(s, [title("p_above", HEAD), on(CARD, corner)]), height = w === 390 ? 844 : 900, p = await s.open(w, height) as Tab;
  let come = () => {}; const gate = new Promise<void>(r => { come = r; });
  const see = async (when: string) => { const t = await still<Tall>(p, look); log(`Card on a Headline, ${when}`, corner, w, "page", t); bad.push(...laws(t, corner, true).map(x => `${when}: ${x}`)); return t; };
  const same = (when: string, a: Tall, b: Tall) => { const d = apart(a, b, .5) || (Math.abs(low(a.row) - low(b.row)) > .5 ? `the row: ${say(a.row)} / ${say(b.row)}` : "") || (Math.abs(a.go.y - b.go.y) > .5 ? `Continue: ${a.go.y} / ${b.go.y}` : ""); if (d) bad.push(`‘${corner}’, ${when}: ${d}`); };
  const say2 = (from: string, to: string) => js(p, `(() => { const from = ""; ${WALK} const e = all.find(e => own(e) === ${N(from)} && e.checkVisibility()); [...e.childNodes].find(q => q.nodeType === 3 && q.data.trim()).data = ${N(to)}; })()`);
  const turn = async (width: number) => { await p.setViewportSize({ width, height }); await p.waitForFunction(`innerWidth === ${width}`); };
  try {
    p.setDefaultTimeout(20_000); await p.route(/still-picture/, async (r: any) => { await gate; await r.fallback(); });
    await p.goto(`https://one.test/lg/${at.slug}`, { waitUntil: "domcontentloaded" }); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    const empty = await see("before the picture is there"); come();
    await p.waitForFunction(`(() => { const from = ""; ${WALK} return all.some(e => e.matches("img") && /still-picture/.test(e.currentSrc || e.src) && e.complete && e.naturalWidth > 0); })()`);
    const first = await see("once the picture is there"); if (first.parts[0]!.box.h < empty.parts[0]!.box.h + 4) process.stdout.write(`CORNER2 | the picture had its room before it came, at ${w}: this step shows no growth\n`);
    const long = CARD_WORDS[1] + " who wants to see at once how far the plan has come and what is left to do this week";
    await say2(CARD_WORDS[1]!, long); const grown = await see("with a longer word"); if (grown.parts[0]!.box.h < first.parts[0]!.box.h + 15) bad.push(`‘${corner}’: the longer word makes the Card no taller (${first.parts[0]!.box.h}, ${grown.parts[0]!.box.h}), the step proves nothing`);
    await say2(long, CARD_WORDS[1]!); same("after the word is short again", first, await see("after the word is short again"));
    await turn(w === 390 ? 340 : 480); await see(`in a window of ${w === 390 ? 340 : 480}`); await turn(w); same(`after the window is ${w} again`, first, await see(`after the window is ${w} again`));
    bad.push(...(await calm(p, "")).map(x => `‘${corner}’: ${x}`));
  } finally { come(); await p.context().close().catch(() => {}); }
  return bad; }
for (const w of WIDTHS) it(`CORNER2 c. A picture that comes late, a longer word, another window: the row follows and rests, at ${w}`, async () => { expect([...await follow(w, "Top right"), ...await follow(w, "Bottom left")]).toEqual([]); }, T);

/* ---------- d. point 5: taken back ---------- */

it("CORNER2 d. ‘No’ and Reset give the old height back, at 390 and 1280", async () => {
  const bad: string[] = [];
  for (const [back, q, corner] of [["No", PAIRS[0]!, "Top right"], ["Reset", PAIRS[5]!, "Bottom left"]] as const) {
    const look = tall(q.words, q.inside, false), at = await put(s, [q.above, q.part]), page0 = await onPage<Tall>(s, at.slug, look), p = await edit(s, at);
    const hold = (where: string, a: Record<Width, Tall>, b: Record<Width, Tall>) => { for (const w of WIDTHS) { const d = apart(a[w], b[w], .5) || (Math.abs(a[w].go.y - b[w].go.y) > .5 ? `Continue: ${a[w].go.y} / ${b[w].go.y}` : "") || (a[w].styles !== b[w].styles && where.startsWith("page") ? "other styles stand on the two parts" : ""); if (d) bad.push(`${q.name}, ${where} after ‘${back}’ at ${w}: ${d}`); } };
    try {
      const canvas0 = await onCanvas<Tall>(p, look); await set(p, "p_part", SETTING, corner); await keep(p, at);
      const between = await onPage<Tall>(s, at.slug, look); for (const w of WIDTHS) if (!apart(between[w], page0[w], 1)) bad.push(`${q.name}: ‘${corner}’ moves nothing on the page at ${w}`);
      if (back === "No") await set(p, "p_part", SETTING, "No"); else { await saying(p, "p_part"); await find(p, SETTING); await reset(p, SETTING); }
      hold("canvas", canvas0, await onCanvas<Tall>(p, look)); await keep(p, at); hold("page", page0, await onPage<Tall>(s, at.slug, look)); hold("canvas, saved and loaded anew,", canvas0, await onCanvas<Tall>(p, look));
    } finally { await p.context().close().catch(() => {}); } }
  expect(bad).toEqual([]); }, T);

/* ---------- e. walk 03 (section 98: a Group on a corner). The markup of every saved section, byte for byte: dyn-corner-1-page.test.ts, row e ---------- */

it("CORNER2 e. Walk 03 draws as recorded, to 0.5 px, at 390 and 1280", async () => {
  const known = RECORDED as unknown as Record<string, Placed[]>, bad: string[] = [], row = (JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8")) as Obj[]).find(r => Number(r.id) === 98)!;
  const at = await put(s, [TEXT], row), look = everyPart as Read<Placed[]>, page = await onPage<Placed[]>(s, at.slug, look), p = await edit(s, at);
  try { const canvas = await onCanvas<Placed[]>(p, look);
    for (const w of WIDTHS) for (const [where, now] of [["page", page[w]], ["canvas", canvas[w]]] as const) { const then = known[`Walk 03 ${where} ${w}`]!;
      if (now.length !== then.length) bad.push(`Walk 03 ${where} ${w}: ${now.length} parts, not ${then.length}`);
      else now.forEach((x, i) => { if (x.slice(1).some((v, k) => r1(Math.abs(Number(v) - Number(then[i]![k + 1]))) > .5)) bad.push(`Walk 03 ${where} ${w}, part ${i + 1}: ${then[i]!.slice(1).join()} → ${x.slice(1).join()}`); }); }
  } finally { await p.context().close().catch(() => {}); }
  expect(bad).toEqual([]); }, T);
