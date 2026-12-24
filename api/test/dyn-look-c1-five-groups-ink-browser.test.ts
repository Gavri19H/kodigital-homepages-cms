// Five groups, points 3 to 5, on the visitor's page at 390 and 1280: can the words be read on what stands behind them?
import { afterAll, beforeAll, expect, it } from "vitest";
import { openAsold, parse, rootOf, WIDTHS, type Obj, type Stored } from "./helpers/dyn-look-p05-asold";

let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

interface Word { colour: string; contrast: number }
/** In the page: the words' colour and their contrast (WCAG) on the first painted box behind them. */
const READ = (root: string, words: string) => `(() => {
  const host = document.querySelector(${JSON.stringify(root)}), all = [...host.querySelectorAll(${JSON.stringify(words)})].filter(e => e.textContent.trim() && e.getClientRects().length);
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = c => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = c; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
  const light = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  return all.map(e => {
    const ink = getComputedStyle(e)[e.namespaceURI.endsWith("svg") ? "fill" : "color"];
    let at = e, back = [255, 255, 255, 255];
    for (; at; at = at.parentElement) { const c = rgba(getComputedStyle(at).backgroundColor); if (c[3] === 255) { back = c; break; } }
    const [a, b] = [light(rgba(ink).slice(0, 3)), light(back.slice(0, 3))].sort((x, y) => y - x);
    return { colour: ink, contrast: (a + .05) / (b + .05) };
  });
})()`;
/** The part with `change` made to it, its look and the funnel's looks, drawn on the page. */
async function read(entry: string, pick: (n: Obj) => boolean, change: (n: Obj) => void, look: Obj | undefined, funnelLooks: Obj | undefined, words: string, width: number): Promise<Word[]> {
  const w = proof.world, full = structuredClone(w.read(entry)), content = parse(full.section.content_json), node = (content.components as Obj[]).find(pick)!;
  delete node.look;
  change(node);
  if (look) node.look = look;
  const funnelTheme: Obj = { ...full.funnelTheme };
  if (funnelLooks) funnelTheme.looks = funnelLooks; else delete funnelTheme.looks;
  const s: Stored = { ...full, funnelTheme, section: { ...full.section, content_json: JSON.stringify(content) } };
  const page = await proof.cam.open((await w.draw(entry, s)).page, width, false);
  try {
    const seen = await page.evaluate(READ(rootOf(String(node.question_id)), words)) as Word[];
    expect(seen.length, `${words} is on the page`).toBeGreaterThan(0);
    return seen;
  } finally { await page.context().close(); }
}
const chart = (kind: string) => (n: Obj) => n.props?.kind === kind;
const line = (n: Obj) => { n.props = { kind: "line", fill: { mode: "value", seconds: 1, show: "number" }, start: { num: 0 }, end: { num: 100 }, note_under_chart: "Note",
  line: { shape: "straight", points: 3, labels: "every", area: true, gradient: false, point_labels: "plain_text" } }; };
const DARK = { chart_drawing: { "box.fill.colour": "#101820" } }, WHITE = { chart_label: { "text.colour": "#FFFFFF" } }, LINE_WORDS = "svg text,[data-lg-dyn-line-note]";

it.each(WIDTHS)("3 at %i: white words chosen for a dark fill stay readable, stored together or on two levels; a fill alone leaves the words as they are", async width => {
  for (const [look, funnel] of [[{ ...DARK, ...WHITE }, undefined], [WHITE, DARK]] as const)
    for (const word of await read("part-line-chart", chart("line"), line, look, funnel, LINE_WORDS, width)) expect(word.contrast, `${word.colour}, ${funnel ? "the fill from the funnel" : "both on the part"}`).toBeGreaterThan(4.5);
  const plain = await read("part-line-chart", chart("line"), line, undefined, undefined, LINE_WORDS, width);
  expect(await read("part-line-chart", chart("line"), line, DARK, undefined, LINE_WORDS, width)).toEqual(plain);
}, 240_000);

it.each(WIDTHS)("4 at %i: the words of a plan's badge can be read on every theme colour; a badge text colour of its own stays", async width => {
  const plans = (n: Obj) => n.type === "Checkout", bare = (n: Obj) => { n.props.plan_cards_look = {}; };
  for (const fill of ["card_background", "accent", "error", "brand_primary", "text"])
    for (const word of await read("part-plan-cards", plans, bare, { chip: { "box.fill.colour": fill } }, undefined, "[data-l9-badge]", width)) expect(word.contrast, `${word.colour} on ${fill}`).toBeGreaterThan(3);
  const own = await read("part-plan-cards", plans, n => { n.props.plan_cards_look = { badge_text_colour: "own_aa0000" }; }, { chip: { "box.fill.colour": "card_background" } }, undefined, "[data-l9-badge]", width);
  expect(own.map(o => o.colour)).toEqual(own.map(() => "rgb(170, 0, 0)"));
}, 240_000);

it.each(WIDTHS)("5 at %i: the marker's words take the label colour on a pin and a line; on a bubble they keep an ink that reads on it", async width => {
  const RED = { chart_label: { "text.colour": "#AA0000" } }, pill = "[data-lg-dyn-scale-pill]";
  for (const look of ["pin", "line"]) expect((await read("part-scale", chart("scale"), n => { n.props.scale.marker_look = look; }, RED, undefined, pill, width)).map(w => w.colour), look).toEqual(["rgb(170, 0, 0)"]);
  const bubble = await read("part-scale", chart("scale"), n => { delete n.props.scale.marker_look; }, { ...RED, chart_drawing: { "box.fill.colour": "#AA0000" } }, undefined, pill, width);
  expect(bubble[0]!.contrast).toBeGreaterThan(4.5);
}, 240_000);
