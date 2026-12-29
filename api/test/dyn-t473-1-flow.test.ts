import { describe, expect, it } from "vitest";
import { groups } from "../src/public/leadgen/dynamic/l2/answer-sets";

describe("piece 1", () => {
  it("T473.1-5 P10:OM-20 F8 validates both country assignments before publishing", () => {
    const node = { type: "ButtonAnswerGroup", choices: [{ value: "UK", label: "UK" }] };
    const group = groups.find(g => g.key === "answer_sets")!;
    for (const ref of ["ready:price_country", "ready:visitor_country"]) {
      for (const value of ["GB", "us", "ZZ", "AA", "G1"]) {
        const raw = { UK: [{ var: ref, value }] };
        const valid = ["GB", "us"].includes(value);
        const rejected = group.validate!(raw, node).length > 0;
        const published = group.project!(raw, node);
        expect.soft(rejected, `Save UK → ${ref}=${value} was ${rejected ? "refused" : "accepted"}, expected ${valid ? "accepted" : "refused"}`).toBe(!valid);
        expect.soft(published, `Publish UK → ${ref}=${value} gave ${JSON.stringify(published)}, expected ${valid ? value.toUpperCase() : "no assignment"}`)
          .toEqual(valid ? { UK: [{ var: ref, value: value.toUpperCase() }] } : undefined);
      }
    }
  });
});
