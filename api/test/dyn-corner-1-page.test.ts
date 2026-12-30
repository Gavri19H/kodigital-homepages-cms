// CORNER: ‘Overlap corner’ on Card and Columns, from the press in the panel to the visitor's page; Group, Grid and saved funnels stay.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { stored } from "./helpers/t41-stage";
import { reset, undo } from "./helpers/dyn-t317-pieces";
import { find } from "./helpers/dyn-t317-table";
import { apart, arriving, box, drawn, EDGE, edit, everyPart, keep, LINES, onCanvas, onPage, PICTURE, put, read, saying, set, SETTING, stage, TEXT, walk, WIDTHS, type Obj, type Placed, type Read, type Snap, type Stage } from "./helpers/dyn-corner-page";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import RECORDED from "./fixtures/dyn-corner-1-recorded.json";

const T = 240_000, AGAIN = "Here stands a second long line with other words, and it wants more than its share of the room as well", LONG = "This one has a long line of words inside, far more than there is room for on half of the part above";
const card = (id = "p_part", word = "New") => ({ part: box("CardPanel", id, [word]), words: [word] }), columns = () => ({ part: box("Columns", "p_part", ["Left", "Right"]), words: ["Left", "Right"], cols: 2 });
let s: Stage; beforeAll(async () => { s = await stage(); }, 120_000); afterAll(async () => { await s?.close(); });

it("CORNER a. Card over a Text: ‘Top right’, ‘Bottom left’", async () => { expect(await walk(s, "Card", TEXT, [card()], [["Top right"], ["Bottom left"]], "card-over-text")).toEqual([]); }, T);
it("CORNER a. Columns over a Text: ‘Top left’, ‘Bottom right’", async () => { expect(await walk(s, "Columns", TEXT, [columns()], [["Top left"], ["Bottom right"]], "columns-over-text")).toEqual([]); }, T);
it("CORNER b. Card with a long text inside", async () => { expect(await walk(s, "Card, long text", TEXT, [{ ...card("p_part", LONG), long: true }], [["Top right"]])).toEqual([]); }, T);
it("CORNER b. Card over a Picture", async () => { expect(await walk(s, "Card over a Picture", PICTURE, [card()], [["Top right"]], "card-over-picture")).toEqual([]); }, T);
it("CORNER b. Columns over a Picture", async () => { expect(await walk(s, "Columns over a Picture", PICTURE, [columns()], [["Bottom right"]])).toEqual([]); }, T);
it("CORNER b. Card with ‘Exact width’ 120", async () => { expect(await walk(s, "Card, 120 wide", TEXT, [{ ...card(), own: 120 }], [["Top right"]])).toEqual([]); }, T);
it("CORNER c. Two Cards on two corners of one Text", async () => { expect(await walk(s, "Two Cards", TEXT, [card("p_part", "New"), card("p_part2", "Hot")], [["Top left", "Bottom right"]])).toEqual([]); }, T);
it("CORNER c. Two Cards with long texts at two sides: a third each", async () => { expect(await walk(s, "Two Cards, long texts", TEXT, [{ ...card("p_part", LONG), long: true }, { ...card("p_part2", AGAIN), long: true }], [["Top left", "Bottom right"]])).toEqual([]); }, T);

it("CORNER f. Card with ‘Row width’ Small, also after the window changed", async () => { expect(await walk(s, "Card, Row width Small", TEXT, [{ ...card(), row: "Small", kept: true }], [["Top right"]], "", { turn: true })).toEqual([]); }, T);
it("CORNER f. Columns with ‘Row width’ Medium, also after the window changed", async () => { expect(await walk(s, "Columns, Row width Medium", TEXT, [{ ...columns(), row: "Medium", kept: true }], [["Bottom left"]], "", { turn: true })).toEqual([]); }, T);
it("CORNER f. Card with a width stored by an older version", async () => { const one = card(); expect(await walk(s, "Card, older width 240", TEXT, [{ ...one, part: { ...one.part, layout: { width: { custom_px: 240 } } }, kept: true }], [["Top right"]], "", { turn: true })).toEqual([]); }, T);
it("CORNER g. Card over a Picture that runs edge to edge", async () => { expect(await walk(s, "Card over an edge-to-edge Picture", EDGE, [card()], [["Top right"], ["Bottom left"]], "card-over-edge-picture", { whose: "picture" })).toEqual([]); }, T);
it("CORNER h. Card over a Text with ‘Row width’ Small", async () => { expect(await walk(s, "Card over a small Text", TEXT, [card()], [["Top right"], ["Bottom left"]], "card-over-small-text", { whose: "text", row: "Small" })).toEqual([]); }, T);

it("CORNER j. Card over a Text that comes in with ‘Fade up’, on the second step", async () => { expect(await arriving(s, "Card over a Text, Fade up", TEXT, "fade_up", ["New"], "card-over-text-fade-up")).toEqual([]); }, T);
it("CORNER j. Card over a Picture that comes in with ‘Slide’, on the second step", async () => { expect(await arriving(s, "Card over a Picture, Slide", PICTURE, "slide", ["New"], "card-over-picture-slide")).toEqual([]); }, T);

for (const [name, one, back] of [["Card", card(), "No"], ["Columns", columns(), "Reset"]] as const) it(`CORNER d. ${name}: Undo and ‘${back}’ bring back what stood there`, async () => {
  const look = read(LINES, [one.words]) as Read<Snap>, at = await put(s, [TEXT, one.part]), page0 = await onPage<Snap>(s, at.slug, look), store0 = stored(s, at.section), p = await edit(s, at), bad: string[] = [];
  const hold = (where: string, a: Record<390 | 1280, Snap>, b: Record<390 | 1280, Snap>) => { for (const w of WIDTHS) { const d = apart(a[w], b[w], 1); if (d) bad.push(`${name}, ${where} at ${w}: ${d}`); } };
  try {
    const canvas0 = await onCanvas<Snap>(p, look);
    await set(p, "p_part", SETTING, "Top right"); const pressed = await onCanvas<Snap>(p, look); if (WIDTHS.some(w => !apart(pressed[w], canvas0[w], 1))) bad.push("the press moves nothing on the canvas");
    await undo(p); await drawn(p); hold("canvas after Undo", canvas0, await onCanvas<Snap>(p, look));
    await set(p, "p_part", SETTING, "Top right"); await keep(p, at);
    if (back === "No") await set(p, "p_part", SETTING, "No"); else { await saying(p, "p_part"); await find(p, SETTING); await reset(p, SETTING); await drawn(p); }
    hold(`canvas after ‘${back}’`, canvas0, await onCanvas<Snap>(p, look)); await keep(p, at);
    hold(`canvas after ‘${back}’, Save and reload`, canvas0, await onCanvas<Snap>(p, look)); hold(`page after ‘${back}’`, page0, await onPage<Snap>(s, at.slug, look));
    expect(bare(stored(s, at.section).components)).toEqual(bare(store0.components));
  } finally { await p.context().close().catch(() => {}); }
  expect(bad).toEqual([]); }, T);

/** ‘No’ leaves an empty `dyn` behind: older (P03:B089 owns the storage), nothing is drawn from it. */
function bare(v: unknown): unknown { return JSON.parse(JSON.stringify(v), (k, x) => (k === "dyn" || k === "props") && x && typeof x === "object" && !Object.keys(x).length ? undefined : x); }

/* ---------- left alone: as recorded on 2db55158a ---------- */

const known = RECORDED as unknown as Record<string, Placed[]>;
/** Parts go by their number in order: ids of stored sections stay out of the record. */
function same(name: string, read: Placed[]): string[] {
  const now = read.map((x, i) => [i + 1, ...x.slice(1)] as unknown as Placed);
  const then = known[name]; if (!then) { process.stdout.write(`CORNER | record | ${JSON.stringify({ [name]: now })}\n`); return [`${name}: nothing is recorded`]; }
  if (then.map(x => x[0]).join() !== now.map(x => x[0]).join()) return [`${name}: other parts are drawn: ${now.map(x => x[0]).join()}`];
  return now.flatMap((x, i) => x.slice(1).some((v, k) => Math.abs(Number(v) - Number(then[i]![k + 1])) > 1) ? [`${name}, ${x[0]}: ${then[i]!.slice(1).join()} → ${x.slice(1).join()}`] : []); }
for (const [name, type] of [["Group", "Stack"], ["Grid", "GridContainer"]] as const) it(`CORNER e. ${name} on a corner draws as on 2db55158a`, async () => {
  const bad: string[] = [], at = await put(s, [TEXT, box(type, "p_part", ["New"])]), p = await edit(s, at), look = everyPart as Read<Placed[]>;
  try { for (const corner of ["Top right", "Bottom left"]) { await set(p, "p_part", SETTING, corner); await keep(p, at); const canvas = await onCanvas<Placed[]>(p, look), page = await onPage<Placed[]>(s, at.slug, look);
    for (const w of WIDTHS) bad.push(...same(`${name} ${corner} page ${w}`, page[w]), ...same(`${name} ${corner} canvas ${w}`, canvas[w])); } } finally { await p.context().close().catch(() => {}); }
  expect(bad).toEqual([]); }, T);

const rows = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8")) as Obj[];
it("CORNER e. Walk 03 (section 98) draws as on 2db55158a", async () => {
  const bad: string[] = [], row = rows.find(r => Number(r.id) === 98)!, at = await put(s, [TEXT], row), look = everyPart as Read<Placed[]>, page = await onPage<Placed[]>(s, at.slug, look, "walk-03"), p = await edit(s, at);
  try { const canvas = await onCanvas<Placed[]>(p, look); for (const w of WIDTHS) bad.push(...same(`Walk 03 page ${w}`, page[w]), ...same(`Walk 03 canvas ${w}`, canvas[w])); } finally { await p.context().close().catch(() => {}); }
  expect(bad).toEqual([]); }, T);

it("CORNER e. The server's markup of every saved section is the same, byte for byte", () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-14T12:00:00Z")); // date questions count from today
  try {
    const sections = [...rows].sort((a, b) => Number(a.id) - Number(b.id)).map((section, position) => ({ section, position })) as unknown as Parameters<typeof renderVariantSectionsHtml>[0], hash = createHash("sha256");
    expect(sections).toHaveLength(130);
    for (const visitor of [false, true]) hash.update(renderVariantSectionsHtml(sections, getFunnelDesign(), null, undefined, null, undefined, undefined, visitor).replace(/\/lg\/runtime\/[\w./-]+\.js/g, "(client pack)"));
    expect(hash.digest("hex")).toBe((RECORDED as Obj).markup);
  } finally { vi.useRealTimers(); } });
