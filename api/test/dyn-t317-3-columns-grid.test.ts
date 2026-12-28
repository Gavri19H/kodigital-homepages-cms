// T317.1: every setting of the parts Columns and Grid, from the press in the panel to the visitor's page and back.
import { expect, it } from "vitest";
import { columns, table, type Look, type Obj, type Snap, type TableRow } from "./helpers/dyn-t317-table";
import { appear, corner, count, each, gap, olderCorner, pause, THREE, TWO } from "./helpers/dyn-t317-rows";

const COLUMNS: Obj = { type: "Columns", props: {} }, GRID: Obj = { type: "GridContainer", props: {} }, T = 280_000;
const SIX = ["Tile one", "Tile two", "Tile three", "Tile four", "Tile five", "Tile six"];
/** The left one's share of the width on a wide window; on phones the two stand below each other. */
const split: Look = (_b, a, w, word) => { if (w < 768) return columns(a) === 1 ? "" : `${columns(a)} beside each other on a phone`; const [l, r] = a.cells as unknown as [{ w: number }, { w: number }], is = 100 * l.w / (l.w + r.w), want = parseInt(word); return columns(a) === 2 && Math.abs(is - want) <= 2.5 ? "" : `the left one has ${Math.round(is)} % of the width (${l.w} and ${r.w} px), not ${want}`; };
const grid = (setting: string, start: Obj, press: string, others: string[], look: Look, store: string, more: Partial<TableRow> = {}): TableRow => ({ part: "Grid", setting, tab: "Style", start: { ...GRID, props: start }, words: SIX, press, others: each(others, look), page: look, store: [store], ...more });
const LONG = ["Short", "A much longer line of words that needs far more room than its neighbours do", "Brief"];
const alike = (s: Snap) => s.cells.every(c => Math.abs(c.w - s.cells[0]!.w) < 2), sizes = (s: Snap) => s.cells.map(c => `${c.w}x${c.h}`).join(", ");
const tiles: Look = (_b, a, _w, word) => (word === "All the same") === alike(a) ? "" : `‘${word}’, but the tiles are ${sizes(a)}`;

it("T317.1 Columns ‘Split’", async () => { expect(await table([{ part: "Columns", setting: "Split", tab: "Style", start: COLUMNS, words: TWO, press: "70 / 30", others: each(["60 / 40", "40 / 60", "50 / 50"], split), page: split, store: ["props.ratio"] }])).toEqual([]); }, T);
it("T317.1 Columns ‘Space between parts’", async () => { expect(await table([gap("Columns", "Space between parts", COLUMNS, TWO, ["props"])])).toEqual([]); }, T);
it("T317.1 Columns ‘Columns appear’", async () => { expect(await table([appear("Columns", "Columns appear", COLUMNS, TWO, { word: "Left then right", other: "Together" })])).toEqual([]); }, T);
it("T317.1 Columns ‘Sit on a corner of the part above’ (older fault, back on the list)", async () => { expect(await table([olderCorner("Columns", COLUMNS, s => s.boxes.find(b => b.cols) ?? s.boxes.at(-1)!)])).toEqual([]); }, T);
it("T317.1 Grid ‘Columns on phones’", async () => { expect(await table([grid("Columns on phones", {}, "2", ["3", "1"], count(w => w < 768), "props.columnsMobile")])).toEqual([]); }, T);
it("T317.1 Grid ‘Columns on tablets’", async () => { expect(await table([grid("Columns on tablets", { columnsDesktop: 4 }, "3", ["1", "2", "4"], count(w => w >= 481 && w < 1024), "props.dyn.tablet_columns",
  { widths: [390, 820, 1280], canvas: "the canvas has a phone and a desktop, no tablet", rest: (word, page, w) => w !== 820 || word === String(columns(page)) ? "" : `the panel says ‘${word}’, the page draws ${columns(page)}` })])).toEqual([]); }, T);
it("T317.1 Grid ‘Columns on desktop’", async () => { expect(await table([grid("Columns on desktop", {}, "4", ["2", "5", "3"], count(w => w >= 1024), "props.columnsDesktop")])).toEqual([]); }, T);
it("T317.1 Grid ‘Space between tiles’", async () => { expect(await table([gap("Grid", "Space between tiles", GRID, SIX, ["props.gap"])])).toEqual([]); }, T);
it("T317.1 Grid ‘Tile sizes’", async () => { expect(await table([grid("Tile sizes", { columnsMobile: 2 }, "Fit their content", ["All the same"], tiles, "props.sizing", { words: LONG })])).toEqual([]); }, T);
it("T317.1 Grid ‘Tiles appear’", async () => { expect(await table([appear("Grid", "Tiles appear", GRID, THREE)])).toEqual([]); }, T);
it("T317.1 Grid ‘Gap between them’", async () => { expect(await table([pause("Grid", GRID, THREE)])).toEqual([]); }, T);
it("T317.1 Grid ‘Sit on a corner of the part above’", async () => { expect(await table([corner("Grid", GRID)])).toEqual([]); }, T);
