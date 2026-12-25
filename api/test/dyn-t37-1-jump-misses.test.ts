// T37.1: a jump past a routing rule or to a hidden screen. Written from tasks/T37-tester.md and its writer's corrections alone.
// The rows follow one another on one funnel, as the page tells them. Reading: 'one warning' = one line of the list that says
// this; other findings of the list are not judged here.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, setUp, tell, type Made, type SetUp } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const goal = { type: "ButtonAnswerGroup", question_id: "q_goal", question_key: "goal", internal_field: "goal", answer_type: "enum", required: true, props: { label: "Goal", auto_advance: false },
  choices: [["Gain", "gain"], ["Lose", "lose"]].map(([label, value]) => ({ label, value, analytics_id: value })) };
const missesRouting = (f: Finding) => /Goal/.test(f.text) && /routing|other funnel/i.test(f.text);
const canBeSkipped = (f: Finding) => /Goal/.test(f.text) && /Last/.test(f.text) && /skip|hid|not (be )?shown/i.test(f.text);

describe.skipIf(!hasSqlite)("T37.1 a jump past a routing rule or to a hidden screen", () => {
  let t: SetUp, q: Made, id: Record<string, string>;
  beforeAll(async () => {
    t = await setUp();
    const welcome = await t.plain("Welcome"), middle = await t.plain("Middle"), last = await t.plain("Last"), gain = await t.plain("Gain page");
    const g = await t.screen("Goal", [goal, next, { type: "ContinueButton", question_id: "b_jump", props: { label: "Jump" } }]);
    q = await t.funnel("Main", welcome, [g, middle, last]);
    await t.second(q, "Gain", [gain]);
    t.kit.live(q);
    id = { goal: g.public_id, last: last.public_id };
    await t.op.screen(g.public_id, q.id); await t.op.part("b_jump");
    await t.page.locator("#l4-action:visible").selectOption({ label: "Go to a chosen screen" });
    await t.page.locator("#l4-screen:visible").selectOption({ label: "Last" });
    await t.op.saveScreen();
    await t.op.board(q.id, q.funnel); await t.op.newRule("Gain", "gain", "Gain"); 
    await t.op.board(q.id, q.funnel); await t.op.rule("Gain", false);
  }, 180_000);
  afterAll(() => t?.close());

  const onGoal = async () => { const v = await t.visitor(); await v.press("Continue"); await v.p.getByText("Gain", { exact: true }).first().click(); await v.p.waitForTimeout(300); return v; };

  it("before row 1: with the rule off and Last shown to everybody the list says neither", async () => {
    const all = await t.list(q); tell("T37.1 before", all);
    expect(all.filter(f => missesRouting(f) || canBeSkipped(f))).toEqual([]);
  }, 90_000);

  it("row 1: the rule switched on: one warning names Goal, says the jump misses the move to the other funnel, suggests Continue", async () => {
    await t.op.board(q.id, q.funnel); await t.op.rule("Gain", true);
    const all = await t.list(q); tell("T37.1 row 1", all);
    const mine = all.filter(missesRouting);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/other funnel/i);
    expect(mine[0]!.text).toMatch(/jump|straight to/i);
    expect(mine[0]!.text).toMatch(/Continue/);
  }, 90_000);

  it("row 2: Gain and Jump open Last in the original funnel, and that press asks for no routing", async () => {
    // The counter-example first: Continue on the same screen does ask and moves to the other funnel.
    const other = await onGoal(), before = other.sent.length;
    await other.press("Continue");
    expect(await other.sees("This is Gain page")).toBe(true);
    const asks = other.sent.slice(before).map(r => r.path).filter(p => /rout/i.test(p));
    console.log("T37 | T37.1 row 2 Continue sends", JSON.stringify(other.sent.slice(before).map(r => r.path)));
    expect(asks.length).toBeGreaterThan(0);
    await other.close();
    const v = await onGoal(), from = v.sent.length;
    await v.press("Jump");
    console.log("T37 | T37.1 row 2 Jump sends", JSON.stringify(v.sent.slice(from).map(r => r.path)));
    expect(await v.sees("This is Last")).toBe(true);
    expect(await v.sees("This is Gain page")).toBe(false);
    expect(v.sent.slice(from).filter(r => asks.includes(r.path) || /rout/i.test(r.path))).toEqual([]);
    await v.close();
  }, 120_000);

  it("row 3: the rule off, Last only when Goal is Lose: one warning names Goal and Last and says Last can be skipped", async () => {
    await t.op.board(q.id, q.funnel); await t.op.rule("Gain", false);
    await t.op.screen(id.last!, q.id); await t.op.sectionRow(); await t.op.tab("Show when");
    await t.page.locator("[data-l12-show-add]:visible").click();
    await t.page.locator("[name=rule_field]:visible").selectOption({ label: "Goal" });
    await t.page.locator("[name=rule_op]:visible").selectOption({ label: "is" });
    await t.page.locator("[name=rule_value]:visible").selectOption({ label: "Lose" });
    await t.op.sends(() => t.page.locator("#lg-section-save").click(), /l12\/flow/);
    const all = await t.list(q); tell("T37.1 row 3", all);
    const mine = all.filter(canBeSkipped);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(all.filter(missesRouting)).toEqual([]);
  }, 90_000);

  it("row 4: Gain, then Jump twice: still on Goal with 'That screen is unavailable.'", async () => {
    const v = await onGoal();
    for (const time of [1, 2]) {
      await v.press("Jump");
      expect(await v.p.getByText("That screen is unavailable.").filter({ visible: true }).count(), `after press ${time}`).toBe(1);
      expect(await v.sees("Jump"), `after press ${time}`).toBe(true);
      expect(await v.sees("This is Last"), `after press ${time}`).toBe(false);
    }
    await v.close();
  }, 90_000);

  it("row 5: the rule on again, Jump shown only when Goal is Lose: neither warning", async () => {
    await t.op.board(q.id, q.funnel); await t.op.rule("Gain", true);
    const both = await t.list(q); tell("T37.1 row 5, before Jump's own rule", both);
    expect(both.filter(missesRouting), "with the rule on the first warning is there again").toHaveLength(1);
    await t.op.screen(id.goal!, q.id); await t.op.part("b_jump"); await t.op.tab("Show when");
    await t.page.locator("[data-rules-add-condition]:visible").first().click();
    await t.page.locator("[data-inspector-cond=when]:visible").selectOption({ label: "Goal" });
    const value = t.page.locator("[data-inspector-cond=value]:visible");
    if (await value.evaluate((e: any) => e.tagName) === "SELECT") await value.selectOption({ label: "Lose" }); else { await value.fill("lose"); await value.press("Tab"); }
    await t.op.saveScreen();
    const all = await t.list(q); tell("T37.1 row 5", all);
    expect(all.filter(f => missesRouting(f) || canBeSkipped(f))).toEqual([]);
  }, 120_000);
});
