import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { check, report } from "./helpers/dyn-t422-cases";

const mapping = (part: string, name: string) => {
  const rows = JSON.parse(readFileSync(new URL("../src/public/leadgen/look/map/part-" + part + ".json", import.meta.url), "utf8"));
  return rows.find((r: any) => r.control === "part-" + part + "/style/" + name);
};

describe("piece 1", () => {
  it("T422.2-9 P05:TR-075 Car picked state uses the Choice marker", () => {
    const row = mapping("car", "picked-answer-looks"), issues: string[] = [];
    const key = "state.picked.marker";
    check(issues, "Open Car picked look", [row?.kind, row?.look_kind, row?.role, row?.look], "answer_card state.picked.marker",
      row?.kind === "look" && row.look_kind === "state" && row.role === "answer_card" && row.look.includes(key));
    for (const [name, marker] of [["Filled", "fill"], ["Tick mark", "tick"], ["Outline", "outline"]] as const) {
      const value = row?.binding.valueMap.find((x: any) => x.option === name)?.stored;
      check(issues, "Pick Car " + name, [value, row?.options[value]], marker, value !== undefined && row.options[value]?.[key] === marker);
    }
    report(issues);
  });
  it("T422.2-7 P03:R8-190 style system covers both pickers and separator", () => {
    const issues: string[] = [];
    for (const [part, control] of [["question-group","look"], ["contact","look"], ["question-group","line-between-questions"]] as const) {
      const row = mapping(part, control);
      check(issues, "Open " + part + " " + control, [row?.kind, row?.look_kind, row?.role, row?.look], "a mapped style",
        row?.kind === "look" && !!row.look_kind && !!row.role && !!row.look.length);
    }
    report(issues);
  });
});
