import { expect, it } from "vitest";
import { orderProblem, validateRegionRule } from "../src/leadgen/validation";

it.each([-1,1.5])("Order, Evaluation order and Priority refuse %s by name in twelve words or fewer", value => {
  const region = validateRegionRule({dimension:"state",action:"exclude",values:["CA"],priority:value});
  for (const [label, sentence] of [
    ["Order",orderProblem("Order",value)],["Evaluation order",region.errors.priority],["Priority",orderProblem("Priority",value)]
  ] as const) {
    expect(sentence).toBe(label+": a whole number from 0, lowest first.");
    expect(sentence!.split(/\s+/).length).toBeLessThanOrEqual(12);
  }
});
