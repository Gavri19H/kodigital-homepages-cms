import { expect, it } from "vitest";
import { publishChecks, next, type Id, type Funnel } from "./helpers/publish-checks";

const t = publishChecks();
const goal = { type: "ButtonAnswerGroup", question_id: "goal", internal_field: "goal", answer_type: "enum",
  choices: [{ value: "lose", label: "Lose", analytics_id: "goal_lose" }, { value: "gain", label: "Gain", analytics_id: "goal_gain" }] };
const jump = (to: Id, more = {}) => ({ type: "ContinueButton", question_id: "jump", props: { dyn: { button_action: { do: "go_to", screen: to.public_id } } }, ...more });
const afterGoal = (go_to: Record<string, string>) => ({ ...goal, props: { dyn: { after_answer: { then: "go_to", go_to } } } });
const only = (section: Id, value: string, when = "goal") =>
  ({ section: section.public_id, show_when: { match: "all", conditions: [{ when, op: "eq", value }] } });

async function route(field = "goal", target?: Id, extra: Record<string, unknown> = {}) {
  const other = target ?? await t.save<Funnel>("POST", `/quotes/${t.quote.public_id}/funnels`, { funnel_name: "Gain" }, 201);
  return t.save("POST", `/quotes/${t.quote.public_id}/routing-rules`, {
    rule_name: "Gain", target_funnel_id: other.public_id, conditions_json: { groups: [{ field, op: "eq", value: "gain" }] }, ...extra,
  }, 201);
}

// R7-281 "Editor warns when a jump button sits on a routing page": a jump goes past the engine's routing question (/lg/ck),
// which only an ordinary Continue asks.
it("warns about each kind of jump on a page where a routing rule is decided", async () => {
  const last = await t.section("Last");
  const button = await t.section("Goal", [goal, next, jump(last)]);
  await t.place([button, last]);
  expect(await t.rows("jump_past_routing")).toEqual([]); // no routing rule yet
  await route();
  expect(await t.rows("jump_past_routing")).toEqual([{ path: `activation.check.jump_past_routing.${button.public_id}.jump`,
    scope: "component", severity: "warning", message: expect.stringContaining("routing"),
    fix_url: `/admin/leadgen/sections/${button.public_id}/edit?q=jump&tab=action` }]);
  await t.edit(button, afterGoal({ "*": last.public_id }), next);
  expect((await t.rows("jump_past_routing")).map(row => row.path)).toEqual([`activation.check.jump_past_routing.${button.public_id}.goal`]);
});

it("finds the routing page when the shared page asks the question", async () => {
  const last = await t.section("Last");
  const first = await t.section("Goal", [goal, next, jump(last)]);
  await t.shared(first);
  await t.place([last]);
  await route();
  expect(await t.rows("jump_past_routing")).toHaveLength(1);
});

it("says nothing about a jump on another page, an entry rule, a switched-off rule or a rule that stays in this funnel", async () => {
  const last = await t.section("Last");
  const ask = await t.section("Goal", [goal, next]);
  const later = await t.section("Later", [next, jump(last)]);
  await t.place([ask, later, last]);
  await route();
  expect(await t.rows("jump_past_routing")).toEqual([]);
  await t.edit(ask, goal, next, jump(last));
  expect(await t.rows("jump_past_routing")).toHaveLength(1);
  t.sqlite.prepare("DELETE FROM leadgen_quote_routing_rules").run();
  await route("utm_source");
  await route("goal", t.funnel);
  await route("goal", undefined, { status: "disabled" });
  expect(await t.rows("jump_past_routing")).toEqual([]);
});

// R8-057 "Publishing warns when a jump goes to a screen its own rule would skip": the tap ends in "That screen is unavailable."
it("warns when the target's own rule can skip it", async () => {
  const lose = await t.section("Lose");
  const ask = await t.section("Goal", [goal, next]);
  const pick = await t.section("Pick", [next, jump(lose)]);
  await t.place([ask, pick, lose]);
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  await t.flow({ screens: [only(lose, "lose")] });
  expect(await t.rows("jump_to_skipped")).toEqual([{ path: `activation.check.jump_to_skipped.${pick.public_id}.jump.${lose.public_id}`,
    scope: "component", severity: "warning", message: expect.stringContaining("Lose"),
    fix_url: `/admin/leadgen/sections/${pick.public_id}/edit?q=jump&tab=action` }]);
});

it("reads the picked answer of an after-answer jump", async () => {
  const lose = await t.section("Lose");
  const gain = await t.section("Gain");
  const ask = await t.section("Goal", [afterGoal({ lose: lose.public_id, gain: gain.public_id }), next]);
  await t.place([ask, lose, gain]);
  await t.flow({ screens: [only(lose, "lose"), only(gain, "gain")] });
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  await t.flow({ screens: [only(lose, "gain"), only(gain, "gain")] });
  expect((await t.rows("jump_to_skipped")).map(row => row.path)).toEqual([`activation.check.jump_to_skipped.${ask.public_id}.goal.${lose.public_id}`]);
});

it("says nothing when the button or its screen is shown by the same answer", async () => {
  const lose = await t.section("Lose");
  const pick = await t.section("Pick", [goal, next, jump(lose, { conditional: { when: "goal", op: "eq", value: "lose" } })]);
  await t.place([pick, lose]);
  await t.flow({ screens: [only(lose, "lose")] });
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  // The rule of a group around the button counts as the button's own.
  await t.edit(pick, goal, next, { type: "Stack", question_id: "group", conditional: { when: "goal", op: "eq", value: "lose" }, children: [jump(lose)] });
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  await t.edit(pick, goal, next, jump(lose));
  expect(await t.rows("jump_to_skipped")).toHaveLength(1);
  const ask = await t.section("Ask", [goal, next]);
  await t.edit(pick, next, jump(lose));
  await t.place([ask, pick, lose]);
  expect(await t.rows("jump_to_skipped")).toHaveLength(1);
  await t.flow({ screens: [only(lose, "lose"), only(pick, "lose")] });
  expect(await t.rows("jump_to_skipped")).toEqual([]);
});

// R7-281, second look: a warning only for an answer the rule wants. Rule: "Gain" goes to the other funnel.
const must = { ...goal, required: true };
const when = (value: string, op = "eq") => ({ conditional: { when: "goal", op, value } });
const after = (go_to: Record<string, string>, more = {}) => ({ ...must, props: { dyn: { after_answer: { then: "go_to", go_to } } }, ...more });
type Parts = (last: string, id: Id) => unknown[];
it.each<[string, string[], Parts]>([
  ["the answer Lose jumps", [], last => [after({ lose: last }), next]],
  ["the button shows only for Lose", [], (_, id) => [must, next, jump(id, when("lose"))]],
  ["the button shows for everything but Gain", [], (_, id) => [must, next, jump(id, when("gain", "neq"))]],
  ["the button's group shows only for Lose", [], (_, id) => [must, next, { type: "Stack", question_id: "group", ...when("lose"), children: [jump(id)] }]],
  ["the button is there for whoever Gain left behind", ["goal"], (last, id) => [after({ gain: last }), next, jump(id)]],
  ["the answer Gain jumps", ["goal"], last => [after({ gain: last }), next]],
  ["any answer but Lose jumps", ["goal"], last => [after({ lose: last, "*": last }), next]],
  ["the button shows only for Gain", ["jump"], (_, id) => [must, next, jump(id, when("gain"))]],
  ["the button is always there", ["jump"], (_, id) => [must, next, jump(id)]],
  ["the button waits for a typed answer nobody can know", [], (_, id) => [must, next,
    { type: "FreeTextQuestion", question_id: "note", internal_field: "note" }, jump(id, { conditional: { when: "note", op: "eq", value: "x" } })]],
])("a jump and the rule for Gain: %s", async (_, parts, components) => {
  const last = await t.section("Last");
  const ask = await t.section("Goal", components(last.public_id, last));
  await t.place([ask, last]);
  await route();
  expect((await t.rows("jump_past_routing")).map(row => row.path.split(".").pop())).toEqual(parts);
});

it("does not guess about a rule on a typed answer", async () => {
  const last = await t.section("Last");
  const age = { type: "NumberInputQuestion", question_id: "age", internal_field: "age", answer_type: "number" };
  await t.place([await t.section("Age", [age, next, jump(last)]), last]);
  await route("age", undefined, { conditions_json: { groups: [{ field: "age", op: "gte", value: 30 }] } });
  expect(await t.rows("jump_past_routing")).toEqual([]);
});

// R8-057, second look: each set of answers a visitor can have, and no guess where it can't be known.
type Rule = { match: string; conditions: Record<string, unknown>[] };
const shows = (section: Id, show_when: Rule) => ({ section: section.public_id, show_when });
const is = (value: string, op = "eq"): Rule => ({ match: "all", conditions: [{ when: "goal", op, value }] });
const among = (...values: string[]): Rule => ({ match: "all", conditions: [{ when: "goal", op: "in", values }] });
const either: Rule = { match: "any", conditions: [{ when: "goal", op: "eq", value: "lose" }, { when: "goal", op: "eq", value: "gain" }] };

it.each<[string, number, Rule]>([
  ["only for Gain", 0, is("gain")], ["for everything but Lose", 0, is("lose", "neq")],
  ["only for Lose", 1, is("lose")], ["for everything but Gain", 1, is("gain", "neq")],
])("Lose goes to A and any other answer to B, which shows %s", async (_, count, rule) => {
  const [a, b] = [await t.section("A"), await t.section("B")];
  await t.place([await t.section("Goal", [after({ lose: a.public_id, "*": b.public_id }), next]), a, b]);
  await t.flow({ screens: [shows(b, rule)] });
  expect(await t.rows("jump_to_skipped")).toHaveLength(count);
});

it.each<[string, number, unknown, Rule]>([
  ["lists every answer", 0, must, among("lose", "gain")], ["takes one or the other", 0, must, either],
  ["lists every answer, but the question can stay empty", 1, goal, among("lose", "gain")],
  ["takes one or the other, but the question can stay empty", 1, goal, either],
  ["misses an answer", 1, must, among("lose")],
])("a button to a screen whose rule %s", async (_, count, question, rule) => {
  const b = await t.section("B");
  await t.place([await t.section("Goal", [question, next]), await t.section("Pick", [next, jump(b)]), b]);
  await t.flow({ screens: [shows(b, rule)] });
  expect(await t.rows("jump_to_skipped")).toHaveLength(count);
});

it.each([["gain", "lose", 1], ["lose", "lose", 0]])("the button's screen shows only for %s and its target only for %s", async (from, to, count) => {
  const b = await t.section("B");
  const pick = await t.section("Pick", [next, jump(b)]);
  await t.place([await t.section("Goal", [must, next]), pick, b]);
  await t.flow({ screens: [shows(pick, is(from)), shows(b, is(to))] });
  expect(await t.rows("jump_to_skipped")).toHaveLength(count);
  // The same condition on the button itself, on the screen that asks: a part can only follow a question of its own screen.
  await t.edit(pick, must, next, jump(b, when(from)));
  await t.place([pick, b]);
  await t.flow({ screens: [shows(b, is(to))] });
  expect(await t.rows("jump_to_skipped")).toHaveLength(count);
});

it("stays silent when an earlier jump or a routing rule has sorted the visitors", async () => {
  const b = await t.section("Only for Lose");
  const [a, gain] = [await t.section("A", [next, jump(b)]), await t.section("Gain")];
  const ask = await t.section("Goal", [after({ lose: a.public_id, gain: gain.public_id }), next]);
  await t.place([ask, a, b, gain]);
  await t.flow({ screens: [shows(b, is("lose"))] });
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  await t.edit(ask, must, next);
  expect(await t.rows("jump_to_skipped")).toHaveLength(1);
  await route();
  expect(await t.rows("jump_to_skipped")).toEqual([]);
});

it("stays fast in a funnel of 30 screens with 10 answers each", async () => {
  const last = await t.section("Last");
  const values = Array.from({ length: 10 }, (_, i) => `v${i}`);
  const field = (i: number) => `q${i % 30}`;
  const ids: Id[] = [];
  for (let i = 0; i < 30; i++) {
    const question = { type: "ButtonAnswerGroup", question_id: `ask${i}`, internal_field: field(i), answer_type: "enum", required: true,
      choices: values.map(value => ({ value, label: value, analytics_id: `${field(i)}_${value}` })) };
    ids.push(await t.section(`Screen ${i}`, [{ ...question, props: { dyn: { after_answer: { then: "go_to", go_to: { v0: last.public_id } } } } }, next, jump(last)]));
  }
  await t.place([...ids, last]);
  // Every screen reads two answers. The last one reads four: 10,000 sets are too many, so it stays silent.
  const read = (...of: number[]): Rule => ({ match: "all", conditions: of.map(i => ({ when: field(i), op: "in", values: values.slice(1) })) });
  await t.flow({ screens: [...ids.slice(2).map((id, i) => shows(id, read(i, i + 1))), shows(last, read(0, 1, 2, 3))] });
  const start = performance.now();
  expect(await t.rows("jump_to_skipped")).toEqual([]);
  expect(performance.now() - start).toBeLessThan(3000);
}, 60_000);
