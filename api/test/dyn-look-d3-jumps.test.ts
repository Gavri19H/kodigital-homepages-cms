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
