import { expect, it } from "vitest";
import { LOOK_CSS_TABLE, LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look/css";
import { exclusivePartners } from "../src/public/leadgen/look/project";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const step = "box.shadow.step";

it("pairs the step with every shadow component in both directions", () => {
  const components = Object.keys(LOOK_SHAPE.values).filter(key => key.startsWith("box.shadow.") && key !== step);
  expect(exclusivePartners(step)).toEqual(components);
  for (const key of components) expect(exclusivePartners(key), key).toEqual([step]);
});

// Leave open the same-level edit bug where typing a number loses a stored step.
it("draws the funnel blur over the saved theme step", () => {
  const sheet = themeLookSheet(LOOK_SCOPE, {
    saved: { info_card: { [step]: "lg" } },
    funnel: { info_card: { "box.shadow.blur": 12 } },
  }, { desktopMin: "960px" });
  expect(sheet.match(/box-shadow:[^;}]*/g)).toEqual(["box-shadow:0px 0px 12px 0px currentColor!important"]);
});

it("uses the shared partner list for the shadow writer", () => {
  const writer = LOOK_CSS_TABLE.values.find(entry => entry.keys.includes("box.shadow.blur"));
  expect(writer?.keys, "shadow writer must use the partner array by reference").toBe(exclusivePartners(step));
});
