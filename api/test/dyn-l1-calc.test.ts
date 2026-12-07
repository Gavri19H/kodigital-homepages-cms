import { describe, expect, it, vi } from "vitest";
import type { LeadgenRuleConditionGroup, LeadgenRuleConditions } from "../src/admin/leadgen/db-types";
import { conditionsMatch } from "../src/leadgen/auction-rules";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { matchRuleGroups, matchShowWhen } from "../src/public/leadgen/dynamic/l1/cond";
import type { CalcNode, CalcOp } from "../src/public/leadgen/dynamic/shared/variables";
import { conditionMet, type LgConditionGroup } from "../src/public/leadgen/runtime/dependencies";
import type { LgConditional } from "../src/public/leadgen/runtime/state";

const now = Date.UTC(2028, 1, 28, 19);
const num = (value: number): CalcNode => ({ num: value });
const ref = (name: string): CalcNode => ({ var: name });
const op = (name: CalcOp, ...args: CalcNode[]): CalcNode => ({ op: name, args });
const lookup = (values: Record<string, unknown>) => (key: string) => values[key];

function run(tree: CalcNode, values: Record<string, unknown> = {}): unknown {
  return evaluateTree(tree, lookup(values), { now });
}

describe("evaluateTree", () => {
  it("resolves picked references and normalizes only numeric leaves", () => {
    expect(run(ref("answer:weight"), { "answer:weight": " 7.5e1 " })).toBe(75);
    expect(run({ text: "007" })).toBe(7);
    expect(run({ text: "Your plan" })).toBe("Your plan");
    expect(run({ date: "2028-02-29" })).toBe("2028-02-29");
    expect(run(ref("timer:missing"))).toBeUndefined();
    const choices = ["walk", "run"];
    expect(run(ref("answer:activities"), { "answer:activities": choices })).toBe(choices);
  });

  it.each([
    ["add", "7.5", 2.5, 10], ["sub", -3, "4", -7], ["mul", "2.25", -8, -18],
    ["div", 7, "2", 3.5], ["pow", "2", -3, 0.125],
  ] as const)("%s accepts finite numbers and numeric strings", (name, left, right, expected) => {
    expect(run(op(name, ref("answer:x"), ref("calc:y")), { "answer:x": left, "calc:y": right })).toBe(expected);
  });

  it.each(["add", "sub", "mul", "div", "pow"] as const)("%s refuses nonnumeric operands on either side", name => {
    for (const invalid of [undefined, null, "", "   ", "two", false, true, [], [2], {}, NaN, Infinity, -Infinity]) {
      const values = { "answer:bad": invalid };
      expect(run(op(name, ref("answer:bad"), num(2)), values)).toBeUndefined();
      expect(run(op(name, num(2), ref("answer:bad")), values)).toBeUndefined();
    }
  });

  it("returns undefined for zero division, non-real powers and overflow, including inside another operation", () => {
    const max = num(Number.MAX_VALUE);
    for (const invalid of [
      op("div", num(1), num(0)), op("div", num(0), num(-0)), op("pow", num(-1), num(0.5)),
      op("pow", num(10), num(400)), op("add", max, max), op("sub", max, num(-Number.MAX_VALUE)),
      op("mul", max, num(2)), op("div", max, num(0.5)), op("round", { text: "not a number" }),
      { op: "round", digits: 6, args: [max] } satisfies CalcNode,
    ]) {
      expect(run(invalid)).toBeUndefined();
      expect(run(op("add", num(1), invalid))).toBeUndefined();
    }
    expect(run(ref("answer:x"), { "answer:x": Infinity })).toBeUndefined();
    expect(run(ref("answer:x"), { "answer:x": "1e309" })).toBeUndefined();
  });

  it("rounds with default, zero and six decimal places and rejects unsupported precision", () => {
    expect(run(op("round", { text: "2.9" }))).toBe(3);
    expect(run({ op: "round", digits: 0, args: [num(-1.5)] })).toBe(-1);
    expect(run({ op: "round", digits: 6, args: [num(1.1234568)] })).toBe(1.123457);
    for (const digits of [-1, 7, 0.5]) {
      expect(run({ op: "round", digits, args: [num(2.5)] })).toBeUndefined();
    }
  });

  it("counts UTC calendar days in both directions across leap days and clock changes", () => {
    for (const [a, b, days] of [
      ["2028-02-28", "2028-03-01", 2], ["2027-03-13", "2027-03-15", 2],
      ["2027-11-08", "2027-11-06", -2], ["1970-01-01", "1970-01-01", 0],
    ] as const) {
      expect(run(op("days_between", { date: a }, ref("answer:end")), { "answer:end": b })).toBe(days);
    }
  });

  it("shifts date literals, text and resolved dates across month and year boundaries", () => {
    expect(run(op("add_days", { date: "2028-03-01" }, num(-1)))).toBe("2028-02-29");
    expect(run(op("add_days", { text: "2027-12-31" }, { text: "1" }))).toBe("2028-01-01");
    expect(run(op("add_weeks", ref("ready:today"), num(-1)), { "ready:today": "2027-01-01" })).toBe("2026-12-25");
    expect(run(op("add_days", { date: "1970-01-01" }, num(0)))).toBe("1970-01-01");
  });

  it("rejects impossible dates, non-date operands and shifts beyond a four-digit ISO year", () => {
    for (const invalid of ["2027-02-29", "2028-02-30", "03/01/2027", "2027-03-01T10:00:00Z", 0, null]) {
      const values = { "answer:bad": invalid };
      expect(run(op("days_between", { date: "2027-03-01" }, ref("answer:bad")), values)).toBeUndefined();
      expect(run(op("add_days", ref("answer:bad"), num(1)), values)).toBeUndefined();
    }
    expect(run(op("add_days", { date: "9999-12-31" }, num(1)))).toBeUndefined();
    expect(run(op("add_weeks", { date: "2027-03-01" }, num(Number.MAX_VALUE)))).toBeUndefined();
    expect(run(op("add_weeks", { date: "2027-03-01" }, { text: "later" }))).toBeUndefined();
  });

  it("counts selections, including a single zero or false, and gives zero for an empty or absent selection", () => {
    const cases: Array<[unknown, number]> = [
      [[], 0], [null, 0], [undefined, 0], ["", 0], ["  ", 0], [false, 1], [0, 1],
      ["walk", 1], [["walk"], 1], [[false, 0, "walk"], 3],
    ];
    for (const [value, count] of cases) {
      expect(run(op("count_chosen", ref("answer:picks")), { "answer:picks": value })).toBe(count);
    }
  });

  it("uses answer references for if and resolves just the selected branch", () => {
    const tree: CalcNode = {
      op: "if", cond: { groups: [{ field: "activities", op: "eq", value: "walking" }] },
      args: [ref("calc:walking_plan"), ref("calc:other_plan")],
    };
    const scope = vi.fn(lookup({ "answer:activities": ["walking", "running"], "calc:walking_plan": "Walk" }));
    expect(evaluateTree(tree, scope, { now })).toBe("Walk");
    expect(scope.mock.calls).toEqual([["answer:activities"], ["calc:walking_plan"]]);

    const condValue = vi.fn(() => ["running"]);
    const otherScope = vi.fn(lookup({ "calc:other_plan": "Run" }));
    expect(evaluateTree(tree, otherScope, { now, condValue })).toBe("Run");
    expect(condValue.mock.calls).toEqual([["activities"]]);
    expect(otherScope.mock.calls).toEqual([["calc:other_plan"]]);
  });

  it("passes a picked keyless answer ID to the same scope in conditions and operands", () => {
    const id = "answer:q_q_ma1_8b";
    const scope = vi.fn(lookup({ [id]: 85 }));
    const tree: CalcNode = { op: "if", cond: { groups: [{ field: id, op: "gt", value: 70 }] },
      args: [ref(id), num(0)] };
    expect(evaluateTree(tree, scope, { now })).toBe(85);
    expect(scope.mock.calls).toEqual([[id], [id]]);
  });

  it("validates the entire tree before resolving a reference or evaluating a condition", () => {
    const read = vi.fn(() => 1);
    const badTrees = [
      null, { num: NaN }, { var: "typed name" }, { op: "div", args: [ref("answer:x")] },
      { op: "add", args: [ref("answer:x"), { op: "constructor", args: [] }] },
      { op: "if", args: [ref("answer:x"), { op: "multiply", args: [] }] },
    ];
    for (const tree of badTrees) {
      expect(evaluateTree(tree as CalcNode, read, { now, condValue: read })).toBeUndefined();
    }
    expect(read).not.toHaveBeenCalled();
  });

  it("applies the shared depth and node limits at their boundaries", () => {
    let deep = num(1);
    for (let depth = 0; depth < 12; depth++) deep = op("round", deep);
    expect(run(deep)).toBe(1);
    expect(run(op("round", deep))).toBeUndefined();
    let sum = num(1);
    for (let level = 0; level < 5; level++) sum = op("add", sum, sum);
    const sixtyFourNodes = op("round", sum);
    expect(run(sixtyFourNodes)).toBe(32);
    expect(run(op("round", sixtyFourNodes))).toBeUndefined();
  });
});

describe("walk funnel examples", () => {
  const kg = 82.4;
  const cm = 173;
  const targetKg = 74;
  const birthYear = 1984;
  const currentYear = new Date(now).getUTCFullYear();
  const today = new Date(now).toISOString().slice(0, 10);
  const weeks = 8;
  const price = 39.95;
  const values = {
    "answer:weight": kg, "answer:height": cm, "answer:goal": targetKg, "answer:birth_year": birthYear,
    "ready:current_year": currentYear, "ready:today": today, "answer:weeks": weeks, "ready:price": price,
  };

  it("computes BMI from weight and height in centimetres", () => {
    const metres = op("div", ref("answer:height"), num(100));
    const bmi = op("div", ref("answer:weight"), op("pow", metres, num(2)));
    expect(run({ op: "round", digits: 1, args: [bmi] }, values)).toBe(Math.round(10 * kg / ((cm / 100) ** 2)) / 10);
  });

  it("computes kilos to lose from current and target weight", () => {
    expect(run(op("sub", ref("answer:weight"), ref("answer:goal")), values)).toBe(kg - targetKg);
  });

  it("computes age from the picked current year and birth year", () => {
    expect(run(op("sub", ref("ready:current_year"), ref("answer:birth_year")), values)).toBe(currentYear - birthYear);
  });

  it("computes the target date from today and the selected number of weeks", () => {
    const target = new Date(now);
    target.setUTCDate(target.getUTCDate() + 7 * weeks);
    expect(run(op("add_weeks", ref("ready:today"), ref("answer:weeks")), values)).toBe(target.toISOString().slice(0, 10));
  });

  it("computes the price per day from plan price and duration", () => {
    const days = op("mul", ref("answer:weeks"), num(7));
    const perDay = op("div", ref("ready:price"), days);
    expect(run({ op: "round", digits: 2, args: [perDay] }, values)).toBe(Math.round(100 * price / (weeks * 7)) / 100);
  });
});

const conditionOps = ["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"] as const;
const answerShapes: Array<[string, unknown]> = [
  ["absent", undefined], ["null", null], ["zero", 0], ["one", 1], ["two", 2], ["three", 3],
  ["numeric string", "2"], ["word", "walk"], ["empty string", ""], ["boolean true", true], ["boolean false", false],
  ["true string", "true"], ["false string", "false"], ["empty list", []], ["numeric list", ["2"]],
  ["multi-select", ["walk", false, 3]], ["object", {}], ["NaN", NaN], ["infinity", Infinity],
];

function operandsFor(op: LgConditional["op"]): Array<Omit<LgConditional, "op" | "when">> {
  switch (op) {
    case "eq":
    case "neq": return [2, true, "false", "", "walk", null].map(value => ({ value }));
    case "in":
    case "not_in": return [{ values: [2, "walk", true, NaN] }, { values: ["false"] }, { values: [] }, {}];
    case "range": return [{ from: 1, to: 2 }, { from: 0, to: 0 }, { from: 2, to: 1 }, { from: 1 }];
    default: return [{ value: 2 }, { value: 0 }, { value: "2" }, { value: Infinity }, {}];
  }
}

describe.each(["legacy", "or_group"] as const)("rules-builder parity with %s grouping", grouping => {
  it.each(conditionOps)("%s agrees with conditionsMatch across answer shapes and matching/failing units", op => {
    const shared = grouping === "or_group" ? { or_group: "either" } : {};
    const alternateField = grouping === "or_group" ? "alternate" : "picked";
    for (const operands of operandsFor(op)) {
      const groups: LeadgenRuleConditionGroup[] = [
        { field: "picked", op, ...operands, ...shared },
        { field: alternateField, op: "eq", value: "walk", ...shared },
        { field: "enabled", op: "eq", value: true },
      ];
      for (const [shape, picked] of answerShapes) {
        for (const alternate of ["walk", "rest"]) {
          for (const enabled of [true, false]) {
            const answers = { picked, alternate, enabled };
            const detail = `${shape}, ${JSON.stringify(operands)}, alternate=${alternate}, enabled=${enabled}`;
            expect(matchRuleGroups({ groups }, lookup(answers)), detail).toBe(conditionsMatch({ groups }, answers));
          }
        }
      }
    }
  });
});

describe("rule grouping boundaries", () => {
  it("matches an absent or empty rule without consulting any field", () => {
    const field = vi.fn();
    for (const cond of [null, undefined, {}, { groups: [] }]) {
      expect(matchRuleGroups(cond, field)).toBe(conditionsMatch(cond as LeadgenRuleConditions, {}));
    }
    expect(field).not.toHaveBeenCalled();
  });

  it("folds a singleton or_group into its own field and keeps shared names distinct from field names", () => {
    const groups: LeadgenRuleConditionGroup[] = [
      { field: "picked", op: "eq", value: "walk", or_group: "only" },
      { field: "picked", op: "eq", value: "rest" },
      { field: "b", op: "eq", value: true, or_group: "picked" },
      { field: "c", op: "eq", value: true, or_group: "picked" },
    ];
    for (const picked of ["walk", "rest", "run"]) {
      for (const b of [false, true]) {
        for (const c of [false, true]) {
          const answers = { picked, b, c };
          expect(matchRuleGroups({ groups }, lookup(answers))).toBe(conditionsMatch({ groups }, answers));
        }
      }
    }
  });

  it("matches the auction overnight time window, including both endpoints", () => {
    const cond: LeadgenRuleConditions = { groups: [{ field: "time_et", op: "range", from: 2200, to: 200 }] };
    for (const time_et of [0, 200, 201, 2159, 2200, 2330, "2330", [2330], null, undefined]) {
      expect(matchRuleGroups(cond, lookup({ time_et }))).toBe(conditionsMatch(cond, { time_et }));
    }
  });
});

describe("show-when parity", () => {
  it.each(conditionOps)("%s agrees with conditionMet for bare conditions and all/any groups", op => {
    for (const operands of operandsFor(op)) {
      const rule: LgConditional = { when: "picked", op, ...operands };
      const guard: LgConditional = { when: "enabled", op: "eq", value: true };
      const queries: Array<LgConditional | LgConditionGroup> = [
        rule, { match: "all", conditions: [rule, guard] }, { match: "any", conditions: [rule, guard] },
      ];
      for (const [shape, picked] of answerShapes) {
        for (const enabled of [true, false]) {
          const answers = { picked, enabled };
          for (const query of queries) {
            const detail = `${shape}, ${JSON.stringify(query)}, enabled=${enabled}`;
            expect(matchShowWhen(query, lookup(answers)), detail).toBe(conditionMet(query, answers));
          }
        }
      }
    }
  });

  it("matches empty groups, default all, and an unknown field even for a negated condition", () => {
    const answers = { present: 1 };
    const missing: LgConditional = { when: "absent", op: "neq", value: 3 };
    const present: LgConditional = { when: "present", op: "eq", value: 1 };
    const queries: Array<LgConditional | LgConditionGroup> = [
      missing, { conditions: [missing, present] }, { conditions: [] },
      { match: "all", conditions: [] }, { match: "any", conditions: [] },
      { match: "any", conditions: [missing, present] },
    ];
    for (const query of queries) {
      expect(matchShowWhen(query, lookup(answers))).toBe(conditionMet(query, answers));
    }
  });
});
