import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";

const sheet = lookCss(LOOK_SCOPE, { input: {
  "box.pad.top": 5, "box.pad.bottom": 5, "box.pad.left": 5, "box.pad.right": 5,
  "box.corners.all": 9, "box.border.colour": "#7851A9", "box.border.width": 3,
  "box.border.style": "solid", "box.border.sides": "bottom",
} }, getFunnelDesign().breakpoints);

const underline = ".l1-contact-underline,[data-p03-look=underline],[data-lg-field-look=underline],[data-lg-field-look=underline] *";
const end = ":is(.l1-date-box,.l2-secret,[data-l2-valid-box]) > input";

for (const [side, except] of [
  ["top", ".l1-contact-inside input,[data-p03-look=label_inside],[data-lg-field-look=inside],[data-lg-field-look=inside] *,[data-account-label=inside] *"],
  ["bottom", ".l1-contact-inside input"],
  ["left", `.lg-currency-input,${end}:dir(rtl)`],
  ["right", `.lg-dropdown,${end}:dir(ltr)`],
]) {
  it(`B7-7 · padding-${side} beats inline padding only on free edges`, () => {
    expect(sheet).toContain(`:not(${except}){padding-${side}:var(--lg-field-padding-${side})!important}`);
  });
}

for (const edge of ["top", "bottom"]) {
  for (const [side, input, picker] of [["left", "ltr", "rtl"], ["right", "rtl", "ltr"]]) {
    const property = `border-${edge}-${side}-radius`;
    it(`B7-7 · ${property} beats inline corners except on underlines and joined phone edges`, () => {
      const joined = `.l1-phone-country input:dir(${input}),.l1-phone-country>select:dir(${picker})`;
      expect(sheet).toContain(`:not(${underline},${joined}){${property}:var(--lg-field-${property})!important}`);
    });
  }
}

it("B7-7 · border readers keep normal priority and leave focus and wrong-answer colours free", () => {
  for (const property of ["border-width", "border-style", "border-top-style", "border-right-style", "border-left-style"]) {
    expect(sheet).toContain(`:not(${underline}){${property}:var(--lg-field-${property})}`);
  }
  expect(sheet).toContain("--lg-field-border:#7851A9!important");
  expect(sheet).not.toContain("border-color:");
});
