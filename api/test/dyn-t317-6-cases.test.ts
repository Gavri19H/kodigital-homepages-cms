// T317.1: six cases round the columns of a Grid: first in its box, on a corner with a tablet number, two on one screen, the row that was never pressed, and a narrow editor window.
import { exactWait } from "./helpers/page-ready";
import { expect, it } from "vitest";
import { js, openTab, reset, settle } from "./helpers/dyn-t317-pieces";
import { openEditor, quiet } from "./helpers/dyn-t226-page";
import { changed, columns, find, open, openStage, partOf, press, put, reload, save, says, skin, snapCanvas, TALL, visits, type Ed, type Obj, type Placed, type Snap, type Stage, type TableRow } from "./helpers/dyn-t317-table";
import { stored, text } from "./helpers/t41-stage";

const SIX = ["Tile one", "Tile two", "Tile three", "Tile four", "Tile five", "Tile six"], OTHER = ["Plate one", "Plate two", "Plate three", "Plate four", "Plate five", "Plate six"], WIDTHS = [390, 820, 1280] as const, T = 280_000;
const PHONES = "Columns on phones", TABLETS = "Columns on tablets", DESKTOP = "Columns on desktop", SIZES = "Tile sizes", CORNER = "Overlap corner", BELOW = "Stands below it", PART = "p_part";
const N = JSON.stringify, say = (t: string) => process.stdout.write(`T317 | case | ${t}\n`);
const stage = () => openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
const tiles = (id: string, words: string[]) => words.map((w, i) => text(`${id}_in${i + 1}`, w));
const grid = (id: string, words: string[], props: Obj): Obj => ({ type: "GridContainer", question_id: id, props, children: tiles(id, words) });
const editor = async (s: Stage, on: Placed, name = TABLETS) => { const p = await openEditor(s, { edit: on.edit } as never, 1280); await open(p, "Style"); await find(p, name); return p; };
const again = async (p: Ed, name = TABLETS) => { await reload(p, "Style"); await find(p, name); };

/** A Grid on the visitor's page: its place in the smallest box that holds it and its neighbour, its tiles, and how many elements of each kind the whole page has. */
interface Seen { missing: string; top: number; left: number; wide: number; tile: number; cols: number; cells: string; page: Record<string, number> }
async function see(s: Stage, slug: string, width: number, words: string[], neighbour: string): Promise<Seen> {
  const p = await s.open(width, width === 390 ? 844 : 900);
  try { await p.goto(`https://one.test/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(900); await settle(p as never);
    return await js<Seen>(p as never, `(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim(), all = [...document.querySelectorAll("#lg-funnel-root *")], leaf = w => all.find(e => own(e) === w && e.checkVisibility());
      const page = {}; for (const e of document.querySelectorAll("*")) page[e.localName] = (page[e.localName] ?? 0) + 1;
      const inside = ${N(words)}.map(leaf), next = leaf(${N(neighbour)}), none = { top: 0, left: 0, wide: 0, tile: 0, cols: 0, cells: "", page }; if (inside.some(e => !e) || !next) return { ...none, missing: "not drawn: " + [...${N(words)}, ${N(neighbour)}].filter(w => !leaf(w)).join(", ") };
      const holds = (e, many) => { let a = e; while (!many.every(x => a.contains(x))) a = a.parentElement; return a; }, lay = holds(inside[0], inside), round = holds(lay, [next]), box = e => e.getBoundingClientRect(), n = v => Math.round(v * 10) / 10;
      const cells = inside.map(e => { let a = e; while (a.parentElement !== lay) a = a.parentElement; return box(a); }), L = box(lay), R = box(round);
      return { missing: "", top: n(L.top - R.top), left: n(L.left - R.left), wide: n(L.width), tile: n(cells[0].top - R.top), cols: cells.filter(c => c.top < cells[0].top + cells[0].height / 2).length, cells: cells.map(c => n(c.left - L.left) + "," + n(c.top - L.top)).join(" "), page }; })()`);
  } finally { await p.context().close(); } }
const seeAll = async (s: Stage, slug: string, words: string[], neighbour: string) => Object.fromEntries(await Promise.all(WIDTHS.map(async w => [w, await see(s, slug, w, words, neighbour)] as const))) as Record<number, Seen>;
/** What the second page has more or less of than the first. */
const more = (a: Seen, b: Seen) => Object.fromEntries([...new Set([...Object.keys(a.page), ...Object.keys(b.page)])].map(k => [k, (b.page[k] ?? 0) - (a.page[k] ?? 0)] as const).filter(([, v]) => v));
const near = (a: number, b: number) => Math.abs(a - b) <= 1;

it("T317.1 case 1: a Grid that is the first part in a Card, or of its screen, keeps its place with a tablet number", async () => {
  const s = await stage(); try {
    const mine = grid(PART, SIX, { columnsDesktop: 4 });
    const places: Record<string, Parameters<typeof put>[1]> = {
      "first in a Card": { words: [], start: { type: "CardPanel", question_id: "p_card", props: {}, children: [mine, text("p_below", BELOW)] } },
      "first of its screen": { words: [], above: mine, start: { type: "CardPanel", question_id: "p_under", props: {}, children: [text("p_below", BELOW)] } } };
    for (const [where, how] of Object.entries(places)) {
      const on = await put(s, how), before = await seeAll(s, on.slug, SIX, BELOW), p = await editor(s, on); await press(p, TABLETS, "3"); expect(await save(p, on.section), `${where}: Save`).toBe(200);
      const after = await seeAll(s, on.slug, SIX, BELOW); await p.context().close();
      for (const w of WIDTHS) { const a = before[w]!, b = after[w]!, brief = (v: Seen) => v.missing || `top ${v.top} left ${v.left} wide ${v.wide} first tile ${v.tile}, ${v.cols} columns`; say(`1 | ${where} at ${w} | ${brief(a)} → ${brief(b)} | elements ${N(more(a, b))}`);
        expect.soft(a.missing + b.missing, `${where} at ${w}`).toBe(""); for (const k of ["top", "left", "wide", "tile"] as const) expect.soft(near(a[k], b[k]), `${where} at ${w}: ${k} ${a[k]} → ${b[k]}`).toBe(true);
        expect.soft(more(a, b), `${where} at ${w}: elements that weren't there`).toEqual({}); expect.soft([a.cols, b.cols], `${where} at ${w}: columns`).toEqual(w === 820 ? [4, 3] : w === 390 ? [1, 1] : [4, 4]); if (w !== 820) expect.soft(b.cells, `${where} at ${w}: the tiles`).toBe(a.cells); } }
  } finally { await s.close(); } }, T);

/** The Grid against the part above, in numbers. */
const place = (v: Snap) => { const e = skin(v); return { above: [v.above!.w, v.above!.h], part: [e.x, e.y, e.w, e.h], tiles: v.cells.flatMap(c => [c.x, c.y, c.w, c.h]) }; };
it("T317.1 case 2: a Grid on the corner ‘Top right’ sits there with a tablet number as without one", async () => {
  const s = await stage(); try {
    const look = { words: SIX, widths: [...WIDTHS] } as unknown as TableRow, on = await put(s, { start: { type: "GridContainer", props: { columnsDesktop: 4 } }, words: SIX, above: TALL }), p = await editor(s, on, CORNER);
    await press(p, CORNER, "Top right"); expect(await save(p, on.section)).toBe(200); const without = await visits(s, on.slug, look), kept = partOf(s, on.section);
    // without a tablet number a tablet draws the desktop number: the same Grid with 3 there is what 820 is held against
    const twin = await put(s, { start: { type: "GridContainer", props: { ...kept.props as Obj, columnsDesktop: 3 } }, words: SIX, above: TALL }), three = await visits(s, twin.slug, look);
    await again(p); await press(p, TABLETS, "3"); expect(await save(p, on.section)).toBe(200); const now = await visits(s, on.slug, look); say(`2 | stored ${N(changed(kept, partOf(s, on.section)))}`);
    for (const w of WIDTHS) { const a = (w === 820 ? three : without)[w]!, b = now[w]!; expect.soft(a.missing + b.missing, `at ${w}`).toBe(""); if (a.missing || b.missing) continue;
      const x = place(a), y = place(b), [px, py, pw, ph] = y.part as [number, number, number, number], off = [Math.max(px - y.above[0]!, y.above[0]! - px - pw, 0), Math.max(py, -py - ph, 0)];
      say(`2 | at ${w} | without ${N(x.above)} ${N(x.part)} ${columns(a)} columns | with ${N(y.above)} ${N(y.part)} ${columns(b)} columns | off the corner ${N(off)}`);
      for (const k of ["above", "part", "tiles"] as const) expect.soft(x[k].every((v, i) => near(v, y[k][i]!)), `at ${w}: ${k} ${N(x[k])} → ${N(y[k])}`).toBe(true); expect.soft(Math.max(...off), `at ${w}: px off the corner`).toBeLessThanOrEqual(24); }
  } finally { await s.close(); } }, T);

/** Chooses one of several parts by its row in the outline, on the tab Style. */
async function choose(p: Ed, id: string): Promise<void> { await p.locator(`[data-outline-qid="${id}"] [data-outline-row]`).first().evaluate((e: any) => e.click()); await p.waitForTimeout(700); await openTab(p as never, ".studio-cell-inspector [role=tab], .studio-cell-inspector [data-insp-tab-btn]", "Style"); await quiet(p); await find(p, TABLETS); }
it("T317.1 case 3: two Grids on one screen keep their own numbers", async () => {
  const s = await stage(); try {
    const on = await put(s, { above: grid(PART, SIX, { columnsMobile: 2, columnsDesktop: 4 }), start: grid("p_two", OTHER, { columnsMobile: 3, columnsDesktop: 4 }), words: [] }), p = await editor(s, on), said: Obj = {};
    for (const [id, tablets, sizes] of [[PART, "3", "All the same"], ["p_two", "2", "Fit their content"]] as const) { await choose(p, id); await press(p, TABLETS, tablets); await find(p, SIZES); await press(p, SIZES, sizes); said[id] = [(await says(p, TABLETS)).word, (await says(p, SIZES)).word]; }
    expect(await save(p, on.section)).toBe(200); say(`3 | the panel says ${N(said)} | stored ${N((stored(s, on.section).components as Obj[]).filter(c => c.type === "GridContainer").map(c => c.props))}`);
    const one = await seeAll(s, on.slug, SIX, OTHER[0]!), two = await seeAll(s, on.slug, OTHER, SIX[0]!), numbers = (v: Record<number, Seen>) => Object.fromEntries(WIDTHS.map(w => [w, v[w]!.missing || v[w]!.cols])); say(`3 | first ${N(numbers(one))} | second ${N(numbers(two))}`);
    expect.soft(said).toEqual({ [PART]: ["3", "All the same"], p_two: ["2", "Fit their content"] }); expect.soft(numbers(one), "the first").toEqual({ 390: 2, 820: 3, 1280: 4 }); expect.soft(numbers(two), "the second").toEqual({ 390: 3, 820: 2, 1280: 4 });
  } finally { await s.close(); } }, T);

it("T317.1 case 4: ‘Columns on tablets’, never pressed, follows ‘Columns on desktop’ at once", async () => {
  const s = await stage(); try {
    const on = await put(s, { start: { type: "GridContainer", props: {} }, words: SIX }), start = partOf(s, on.section), p = await editor(s, on); await find(p, DESKTOP); const tablets = async () => { const v = await says(p, TABLETS); return !v.offered.length || v.offered.includes(v.word) ? v.word : "none"; }, seen: Record<string, string> = { before: await tablets() };
    for (const n of ["4", "2", "5"]) { await press(p, DESKTOP, n); seen[n] = await tablets(); }
    seen.Reset = await reset(p, DESKTOP).then(async () => { await quiet(p); return tablets(); }, e => String((e as Error).message)); const offered = (await says(p, TABLETS)).offered;
    await press(p, DESKTOP, "4"); expect(await save(p, on.section)).toBe(200); const kept = changed(start, partOf(s, on.section)); await again(p); seen.reloaded = await tablets(); say(`4 | the row says ${N(seen)} | it offers ${offered.join(" / ")} | stored ${N(kept)}`);
    expect.soft(seen).toEqual({ before: "3", 4: "4", 2: "2", 5: "none", Reset: "3", reloaded: "4" }); expect.soft(offered).not.toContain("5"); expect.soft(Object.keys(kept).filter(k => /tablet/i.test(k)), "stored of the tablets").toEqual([]); expect.soft(Object.keys(kept)).toEqual(["props.columnsDesktop"]);
  } finally { await s.close(); } }, T);

it("T317.1 case 5: in an editor window 900 wide the canvas draws the phone's and the desktop's number", async () => {
  const s = await stage(); try {
    const on = await put(s, { start: { type: "GridContainer", props: {} }, words: SIX }), wide = await editor(s, on); for (const [name, n] of [[PHONES, "2"], [TABLETS, "3"], [DESKTOP, "4"]] as const) { await find(wide, name); await press(wide, name, n); }
    expect(await save(wide, on.section)).toBe(200); await wide.context().close(); const p = await openEditor(s, { edit: on.edit } as never, 900), got: Obj = {}, room = await js<number>(p, "innerWidth");
    for (const as of ["Phone", "Desktop"] as const) { const v = await snapCanvas(p, { words: SIX }, as); got[as] = v.missing || columns(v); } say(`5 | window ${room} | canvas ${N(got)} | stored ${N(partOf(s, on.section).props)}`);
    expect.soft(room).toBe(900); expect.soft(got).toEqual({ Phone: 2, Desktop: 4 });
  } finally { await s.close(); } }, T);

it("T317.1 case 6: on a corner the canvas comes to rest", async () => {
  const s = await stage(); try {
    for (const type of ["CardPanel", "Columns", "GridContainer"]) { const words = ["Tile one", "Tile two"], on = await put(s, { start: { type, props: { dyn: { corner: { at: "top_right" } } } }, words, above: TALL }), p = await editor(s, on, CORNER);
      for (const as of ["Phone", "Desktop"] as const) { const one = await snapCanvas(p, { words }, as); await exactWait(p, 1500); const two = await snapCanvas(p, { words }, as), size = (v: Snap) => v.missing || `${skin(v).w}x${skin(v).h} under ${v.above!.w}x${v.above!.h}`;
        say(`6 | ${type} on ${as} | ${size(one)}, 1.5 s later ${size(two)}`); expect.soft(one.missing, `${type} on ${as}`).toBe(""); expect.soft(size(two), `${type} on ${as}: 1.5 s later`).toBe(size(one)); }
      await p.context().close(); }
  } finally { await s.close(); } }, T);
