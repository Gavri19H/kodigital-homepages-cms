// B5, the readers' findings on ad7bdb66 (24 December; S0, REQUESTS 4075), by request, no browser:
// (a) an edit the look can't hold must take neither the drawing nor the save down;
// (b) a pick that shuts out another stored setting (Width beside Exact width) is drawn before the save as after it;
// (c) the chart is redrawn from the same draft as the canvas around it.
import { afterAll, beforeAll, expect, it } from "vitest";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => { db?.close(); });

const chart = (qid: string): Obj => ({ type: "Visual", question_id: qid, props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none", curve: "slows_end" },
  bars: { direction: "up", shares: false, items: [{ label: "First bar", value: { num: 50 }, colour: "own_cc0000" }, { label: "Second bar", value: { num: 30 }, colour: "own_00aa00" }], look: "segments",
    segments: { count: 9, gap_px: 12, corner_px: 10 }, value_position: "inside_bar", icon: "plain", tick: true },
  dyn: { chart: { bar_colour: "per_bar" } } } });
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
const save = async (content: Obj) => {
  const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" },
    body: JSON.stringify({ content_json: content }) }, env(db));
  return { status: res.status, text: await res.text() };
};
/** Stores the parts and gives the section back as the editor is given it. */
const opened = async (parts?: Obj[]): Promise<Obj> => {
  if (parts) {
    const saved = await call(db, "PATCH", URL_A, { content_json: { components: [...parts, next] } });
    expect(saved.status, JSON.stringify(saved.json).slice(0, 600)).toBe(200);
  }
  const { content_json: content } = (await call(db, "GET", URL_A + "?look_view=1")).json as Obj;
  return typeof content === "string" ? JSON.parse(content) : content;
};
const draw = async (content: Obj, more: Obj = {}): Promise<Obj> => {
  const res = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, section_public_id: SEC.a, look_read_back: true, ...more });
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
  return (res.json as Obj).preview;
};
it("T362: the framed sheet draws a draft answer height once and drops the last cleared size", async () => {
  const content = { components: [{ type: "TwoButtonYesNo", question_id: "covered", internal_field: "covered",
    answer_type: "boolean", props: { dyn: { choice_look: { card_height: 137 } } } }] };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), SEC.a);
  const frame_context = { funnel_public_id: FUNNEL, variant_public_id: FUNNEL.replace("lgf_", "lgn_") };
  const part: Obj = content.components[0]!;
  part.props.dyn.choice_look.card_height = 191;
  for (const flags of [{ picture_editor: true, look_read_back: false }, { picture_editor: false, match_live: true, look_read_back: true }]) {
    const { css } = await draw(content, { frame_context, ...flags });
    expect(css.match(/height:191px!important;min-height:0/g)).toHaveLength(1);
    expect(css.includes("height:137px!important;min-height:0")).toBe(false);
  }
  delete part.props.dyn;
  const cleared = await draw(content, { frame_context, match_live: true, picture_editor: false });
  expect(/height:(137|191)px!important;min-height:0/.test(cleared.css)).toBe(false);
});

/** What the chart's own script is given to draw. */
const bars = async (content: Obj): Promise<Obj> => {
  const { events_html } = await draw(content, { runtime: true });
  const config = JSON.parse(/<script[^>]*id="lg-config"[^>]*>([\s\S]*?)<\/script>/.exec(events_html)![1]!);
  const part = config.sections[0].components.find((c: Obj) => c.type === "Visual");
  return { items: part.props.bars.items.map((bar: Obj) => bar.colour), mode: part.props.dyn?.chart?.bar_colour ?? part.dyn?.chart?.bar_colour, look: part.look };
};

it("(a) a bar's colour typed halfway: the chart is still drawn, and the save names the field", async () => {
  const draft = await opened([chart("q_half")]);
  const part = draft.components[0];
  expect(part.look?.chart_drawing, "the colours are stored as a look, or this case says nothing").toBeTruthy();
  part.props.bars.items[0].colour = "own_cc";
  draft.components[1].props.label = "New name";
  const { html } = await draw(draft);
  expect(html, "the chart's own box; its bars are drawn by the page's script").toContain('data-lg-dyn-id="q_half"');
  expect(html).toContain("New name");
  const refused = await save(draft);
  expect([refused.status, refused.text]).toEqual([400, expect.stringContaining("content.components[0].props.bars.items[0].colour")]);
});

it.each([["One colour", "one"], ["By position", "position"], ["the default", undefined]])(
  "(a) a new colour for bar 1, then %s: saved, and drawn before the save as after it", async (_name, mode) => {
    const draft = await opened([chart("q_" + mode)]);
    const { props } = draft.components[0];
    props.bars.items[0].colour = "own_0000ff";
    if (mode) props.dyn.chart.bar_colour = mode; else delete props.dyn.chart.bar_colour;
    const before = await bars(draft), saved = await save(draft);
    expect(saved.status, saved.text.slice(0, 300)).toBe(200);
    const after = await opened();
    expect(before).toEqual(await bars(after));
    expect(before.mode).toBe(mode);
    expect(before.items[0], "the new colour").toBe("own_0000ff");
  });

it("(a) bar 1 taken away and bar 2 coloured, then One colour: every bar keeps its own colour", async () => {
  const start = chart("q_gone");
  start.props.bars.items.push({ label: "Third bar", value: { num: 20 }, colour: "own_0000ff" });
  const draft = await opened([start]), { props } = draft.components[0];
  props.bars.items.shift();
  props.bars.items[1].colour = "own_ff00ff";
  props.dyn.chart.bar_colour = "one";
  const before = await bars(draft), saved = await save(draft);
  expect(saved.status, saved.text.slice(0, 300)).toBe(200);
  const after = await opened();
  expect(before).toEqual(await bars(after));
  expect(before.items).toEqual(["own_00aa00", "own_ff00ff"]);
  after.components[0].props.dyn.chart.bar_colour = "per_bar";
  expect((await save(after)).status).toBe(200);
  expect(await bars(await opened())).toMatchObject({ mode: "per_bar", items: ["own_00aa00", "own_ff00ff"] });
});

it("(a) One colour stored; per bar, blue for bar 1, back to One colour: the blue is kept, for the panel and for the page", async () => {
  const start = await opened([chart("q_back")]);
  start.components[0].props.dyn.chart.bar_colour = "one";
  expect((await save(start)).status).toBe(200);
  const draft = await opened(), { props } = draft.components[0];
  expect(props.dyn.chart.bar_colour).toBe("one");
  props.bars.items[0].colour = "own_0000ff"; // the mode went there and back, so only the colour differs
  const saved = await save(draft);
  expect(saved.status, saved.text.slice(0, 300)).toBe(200);
  const after = await opened();
  expect(after.components[0].props.bars.items[0].colour).toBe("own_0000ff");
  expect(await bars(after)).toMatchObject({ mode: "one", items: ["own_0000ff", "own_00aa00"] });
  after.components[0].props.dyn.chart.bar_colour = "per_bar";
  expect((await save(after)).status).toBe(200);
  expect(await bars(await opened())).toMatchObject({ mode: "per_bar", items: ["own_0000ff", "own_00aa00"] });
});

const card = (qid: string, props: Obj): Obj => ({ type: "CardPanel", question_id: qid, props, children: [{ type: "TextBlock", question_id: qid + "_t", props: { text: "In the card" } }] });
const pair: [string, Obj, (p: Obj) => void][] = [
  ["Exact width 300, then Width Small", { dyn: { card_detail: { width_px: 300 } } }, p => { p.width = "s"; }],
  ["Width Small, then Exact width 300", { width: "s" }, p => { p.dyn = { ...p.dyn, card_detail: { ...p.dyn?.card_detail, width_px: 300 } }; }],
];
it.each(pair.flatMap(([name, props, press]) => [false, true].map(inGroup => ({ name, props, press, inGroup }))))(
  "(b) a card, $name (in a group: $inGroup): drawn before the save as after it", async ({ props, press, inGroup }) => {
    const one = card("q_card" + (inGroup ? "_in" : "_own"), structuredClone(props));
    const draft = await opened([inGroup ? { type: "Stack", question_id: "q_group", props: {}, children: [one] } : one]);
    const part = inGroup ? draft.components[0].children[0] : draft.components[0];
    expect(part.look, "stored as a look, or this case says nothing").toBeTruthy();
    const stored = await draw(draft);
    press(part.props);
    const before = await draw(draft), saved = await save(draft);
    expect(saved.status, saved.text.slice(0, 300)).toBe(200);
    const after = await draw(await opened());
    expect([before.html, before.css]).toEqual([after.html, after.css]);
    expect([after.html, after.css], "the change is seen").not.toEqual([stored.html, stored.css]);
  });
