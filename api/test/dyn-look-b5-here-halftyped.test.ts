// C-0069 "smaller": a value typed halfway on one part must not stop Different here on every other part. By request, no browser.
import { afterAll, beforeAll, expect, it } from "vitest";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, type SqliteDb } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen", URL_A = API + "/sections/" + SEC.a;
let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => { db?.close(); });

const chart = { type: "Visual", question_id: "q_bars", props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none", curve: "slows_end" },
  bars: { direction: "up", shares: false, items: [{ label: "First bar", value: { num: 50 }, colour: "own_cc0000" }, { label: "Second bar", value: { num: 30 }, colour: "own_00aa00" }],
    look: "segments", segments: { count: 9, gap_px: 12, corner_px: 10 }, value_position: "inside_bar", icon: "plain", tick: true }, dyn: { chart: { bar_colour: "per_bar" } } } };

it("a bar's colour typed halfway: the button beside it is still given its value, and the chart goes back as typed", async () => {
  const saved = await call(db, "PATCH", URL_A, { content_json: { components: [chart, { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
  expect(saved.status, JSON.stringify(saved.json).slice(0, 600)).toBe(200);
  const got = (await call(db, "GET", URL_A + "?look_view=1")).json as any;
  const draft = typeof got.content_json === "string" ? JSON.parse(got.content_json) : got.content_json;
  const ask = () => call(db, "POST", API + "/looks/plan", { scope: "part", targetId: SEC.a, part: { partType: "ContinueButton", partIndex: 0, questionId: "q_next" },
    role: "button", changes: { "box.corners.all": 12 }, draft });
  expect((await ask()).json).toMatchObject({ node: { question_id: "q_next", look: { button: { "box.corners.all": 12 } } } });
  draft.components[0].props.bars.items[0].colour = "own_cc";
  const reply = await ask();
  expect([reply.status, (reply.json as any).node?.look]).toEqual([200, { button: { "box.corners.all": 12 } }]);
});
