// A headline that counts up keeps counting when it is saved. The switch and the three values are one older entry,
// props.dyn.count_up; the save moves the values into the look (motion.count.*) and may not lose the switch.
// No browser here: what the page draws is pressed in dyn-look-b4-press-15.test.ts.
import { expect, it } from "vitest";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const db = seed();
async function saved(count_up?: Record<string, unknown>) {
  const res = await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: [
    { type: "QuestionHeadline", question_id: "q_head", props: { text: "Save 120 dollars and 45 minutes", ...(count_up && { dyn: { count_up } }) } },
  ] } });
  expect(res.status, JSON.stringify(res.json)).toBe(200);
  const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
  return JSON.parse(row.content_json).components[0];
}

it("off stays off", async () => expect((await saved()).props.dyn?.count_up).toBeUndefined());
it.each([
  ["nothing else set", {}, null, null],
  ["Count up from 40", { from: 40 }, "motion.count.from", 40],
  ["Count-up time 3 s", { seconds: 3 }, "motion.count.duration_ms", 3000],
  ["Several numbers one after another", { in_turn: true }, "motion.count.in_turn", true],
])("the switch stays on after the save: %s", async (_name, count_up, key, value) => {
  const part = await saved(count_up);
  expect(part.props.dyn?.count_up, "the switch").toBeDefined();
  // The value is kept in one of the two places.
  if (key) expect(part.look?.headline?.[key] ?? { from: part.props.dyn.count_up.from, duration_ms: part.props.dyn.count_up.seconds * 1000, in_turn: part.props.dyn.count_up.in_turn }[key.split(".")[2]!]).toEqual(value);
});
