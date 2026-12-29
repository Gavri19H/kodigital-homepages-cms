// FULL-INT2: the P14 create-account browser functions are embedded from a generated ES5-token file; it must equal a
// fresh build from their TypeScript sources (scripts/inspector/build-p14-es5.ts), and each entry must be a function.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { buildP14Es5, P14_ES5_PATH } from "../scripts/inspector/build-p14-es5";
import { P14_ES5 } from "../src/admin/leadgen/inspector/widgets/r6/p14-es5.generated";

it("the committed P14 ES5 file equals a fresh build from the sources", () => {
  expect(readFileSync(P14_ES5_PATH, "utf8")).toBe(buildP14Es5());
});

it("every P14 entry is an ES5-token, self-contained function source", () => {
  expect(Object.keys(P14_ES5).sort()).toEqual(["accountWidthCss", "drawAccount", "installCanvas", "installFlow", "installForm", "installSettings",
    "registrationParts", "validateAccountSettings"]);
  for (const [name, source] of Object.entries(P14_ES5)) {
    expect(source, name).not.toMatch(/=>|`|\b(?:const|let|async|await)\b/);
    expect(typeof new Function("return " + source)(), name).toBe("function");
  }
});
