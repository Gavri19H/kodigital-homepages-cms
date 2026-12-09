import { expect, it } from "vitest";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys/index";

it("registers only the pop-up filter for lane 9b", () => {
  const laneKeys = ALL_KEYS.filter(key => key.owner === "9b");
  expect(laneKeys).toStrictEqual([
    {
      id: "K9b-02",
      record: "quote-area:connectors",
      path: "plan[].cells[].rules.popups",
      type: "string[] (pop-up section public ids; absent = any pop-up)",
      owner: "9b",
      status: "new",
      backs: ["scr-event-plan/cell/only-for-these-pop-ups"],
    },
  ]);
  expect(ALL_KEYS.map(key => key.id)).not.toContain("K9b-01");
});
