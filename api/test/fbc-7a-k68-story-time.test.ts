import { expect, it } from "vitest";
import { KEYS_7A } from "../src/public/leadgen/dynamic/keys/7a";
import { SLIDE_TIMES } from "../src/public/leadgen/dynamic/l3/options";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import { readStoryProps } from "../src/public/leadgen/dynamic/story/model";

it("declares the row fields the Story validator accepts at every listed duration in seconds", () => {
  const slides = SLIDE_TIMES.map(time => ({ picture: "story/intro.png", text: "Welcome", time }));
  const key = KEYS_7A.find(({ id }) => id === "K7a-68");
  expect(key).toMatchObject({
    record: "part-type:Story",
    path: "props.slides",
    type: `array: [{ ${Object.keys(slides[0]!).join(", ")} }]`,
  });

  const issues: DynIssue[] = [];
  expect(readStoryProps({ slides }, issues)).toEqual({ slides });
  expect(issues).toEqual([]);
});
