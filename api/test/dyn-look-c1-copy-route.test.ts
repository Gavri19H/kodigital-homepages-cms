// A duplicated part before its first save, through the editor's own two requests: the Save (PATCH) and the canvas (preview).
import { afterAll, beforeAll, expect, it } from "vitest";
import admin from "../src/admin/router";
import { partReadBack } from "../src/public/leadgen/look/write-through";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const URL_A = "/api/admin/leadgen/sections/" + SEC.a, RED = "own_cc0000", GREEN = "own_00aa00", BLUE = "own_0000cc";
let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => { db?.close(); });

const chart = (colours: (string | undefined)[], id = "q_one"): Obj => ({ type: "Visual", question_id: id, props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none", curve: "slows_end" },
  bars: { direction: "up", shares: false, items: colours.map((colour, i) => ({ label: `Bar ${i + 1}`, value: { num: 20 * (i + 1) }, ...(colour && { colour }) })) }, dyn: { chart: { bar_colour: "per_bar" } } } });
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
const stored = (): Obj => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json);
/** The section as the editor is given it. */
const view = (): Obj => structuredClone(partReadBack(stored())) as Obj;
const partOf = (content: Obj, id: string): Obj => content.components.find((n: Obj) => n.question_id === id);
const colours = (id: string) => partOf(view(), id).props.bars.items.map((i: Obj) => i.colour);
async function save(components: Obj[], part_copies?: unknown): Promise<string> {
  const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" },
    body: JSON.stringify({ content_json: { components: [...components, next] }, ...(part_copies !== undefined && { part_copies }) }) }, env(db));
  return `${res.status} ${res.ok ? "" : await res.text()}`.trim();
}
/** Starts from one chart in these colours, stored as a look by the product's own save. */
async function start(of: (string | undefined)[]): Promise<Obj> {
  expect(await save([chart(of.map(() => undefined))])).toBe("200");
  expect(await save([chart(of)])).toBe("200");
  expect(partOf(stored(), "q_one").look, "stored as a look").toBeDefined();
  return partOf(view(), "q_one");
}
const copyOf = (node: Obj, id = "q_two"): Obj => ({ ...structuredClone(node), question_id: id });
const made = (node: Obj, id = "q_two") => ({ [id]: { from: node.question_id, look: node.look } });

it("the first bar deleted or put back in the copy: stored so, the original keeps its colours, nothing of the note is stored", async () => {
  const one = await start([RED, undefined, GREEN]), gone = copyOf(one), back = copyOf(one, "q_three");
  gone.props.bars.items.splice(0, 1);
  delete back.props.bars.items[0].colour;
  expect(await save([one, gone, back], { ...made(one), ...made(one, "q_three") })).toBe("200");
  expect([colours("q_one"), colours("q_two"), colours("q_three")]).toEqual([[RED, undefined, GREEN], [undefined, GREEN], [undefined, undefined, GREEN]]);
  expect(JSON.stringify(stored())).not.toContain("part_copies");
});

it("the canvas draws the copy before the save as after it", async () => {
  const one = await start([RED, undefined, GREEN]), back = copyOf(one);
  delete back.props.bars.items[0].colour;
  /** What the chart's own script is given to draw for the copy. */
  const drawn = async (components: Obj[], part_copies?: unknown): Promise<Obj> => {
    const res = await call(db, "POST", "/api/admin/leadgen/sections/preview", { content_json: JSON.stringify({ components: [...components, next] }), viewport: "mobile", picture_editor: true,
      section_public_id: SEC.a, look_read_back: true, runtime: true, ...(part_copies !== undefined && { part_copies }) });
    expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
    const config = JSON.parse(/<script[^>]*id="lg-config"[^>]*>([\s\S]*?)<\/script>/.exec((res.json as Obj).preview.events_html)![1]!);
    const { question_id: _id, ...part } = config.sections[0].components.filter((c: Obj) => c.type === "Visual")[1];
    return JSON.parse(JSON.stringify(part).replaceAll("q_two", "q"));
  };
  const before = await drawn([one, back], made(one));
  expect(JSON.stringify(before)).not.toMatch(/cc0000/i);
  expect(JSON.stringify(before), "the green bar stays").toMatch(/00aa00/i);
  expect(await save([one, back], made(one))).toBe("200");
  expect(await drawn([partOf(view(), "q_one"), partOf(view(), "q_two")])).toEqual(before);
});

it("pressed twice and back, saved each time: the last press is what is stored", async () => {
  const one = await start([RED, undefined, GREEN]), blue = copyOf(one);
  blue.props.bars.items[0].colour = BLUE;
  expect(await save([one, blue], made(one))).toBe("200");
  expect(colours("q_two")).toEqual([BLUE, undefined, GREEN]);
  const again = view(), copy = partOf(again, "q_two");
  copy.props.bars.items[0].colour = RED;
  expect(await save([partOf(again, "q_one"), copy])).toBe("200");
  expect(colours("q_two")).toEqual([RED, undefined, GREEN]);
});

it("a note that says nothing useful never stops a save and never changes the other parts", async () => {
  for (const note of [null, "text", 7, [], { q_two: null }, { q_two: {} }, { q_two: { from: 5 } }, { q_two: { from: "q_two" } }, { q_two: { from: "q_gone" } },
    { q_two: { from: "q_x" }, q_x: { from: "q_two" } }, { q_one: { from: "q_two", look: {} } }, { q_two: { from: "q_one", look: "text" } }]) {
    const one = await start([RED, undefined, GREEN]);
    expect(await save([one, copyOf(one)], note), JSON.stringify(note)).toBe("200");
    expect([colours("q_one"), colours("q_two")], JSON.stringify(note)).toEqual([[RED, undefined, GREEN], [RED, undefined, GREEN]]);
  }
});

it("a refused save keeps everything: the same save, repaired, stores the copy as pressed", async () => {
  const one = await start([RED, undefined, GREEN]), back = copyOf(one), bad = copyOf(one);
  delete back.props.bars.items[0].colour;
  bad.props.bars.items[0].colour = "no colour";
  const before = JSON.stringify(stored());
  expect((await save([one, bad], made(one))).slice(0, 3)).toBe("400");
  expect(JSON.stringify(stored())).toBe(before);
  expect(await save([one, back], made(one))).toBe("200");
  expect(colours("q_two")).toEqual([undefined, undefined, GREEN]);
});

it("On phones, an old field, put back in a copied Choice whose card colour is a look: the save takes it", async () => {
  const choice = (look: Obj): Obj => ({ type: "ButtonAnswerGroup", question_id: "q_one", internal_field: "field_one", answer_type: "enum",
    choices: [1, 2].map(n => ({ label: `Option ${n}`, value: `option_${n}`, analytics_id: `option_${n}` })), props: { dyn: { choice_look: look } } });
  expect(await save([])).toBe("200");
  expect(await save([choice({ phone_cols: 2 })])).toBe("200");
  expect(await save([choice({ phone_cols: 2, card_colour: "own_cc0000" })])).toBe("200");
  const record = partOf(stored(), "q_one"), one = partOf(view(), "q_one"), copy: Obj = { ...copyOf(one), internal_field: "field_two" };
  expect([record.props.dyn.choice_look, !!record.look], "the old field beside the look").toEqual([{ phone_cols: 2 }, true]);
  delete copy.props.dyn.choice_look.phone_cols;
  expect(await save([one, copy], made(one))).toBe("200");
  expect(partOf(stored(), "q_two").props?.dyn?.choice_look).toBeUndefined();
  expect(partOf(stored(), "q_two").look).toEqual(record.look);
});
