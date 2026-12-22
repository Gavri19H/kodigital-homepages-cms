// Review security must (trust boundary): theme/funnel custom styling is written inside a <style> element on live pages,
// so validateLook refuses text that could close that element, load another sheet, or hide either behind an escape.
import { describe, expect, it } from "vitest";
import { validateLook } from "../src/public/leadgen/look";

const refused = (text: string) => validateLook({ custom_styling: text }, "theme").length > 0;

describe("custom_styling", () => {
  it.each([
    "</style><script>alert(1)</script>", "a{}</STYLE >", "<script>", "@import url(x.css);", "@IMPORT 'x';",
    "@/**/import url(x)", "@ import url(x)", "＠import url(x)", "﹫import url(x)", "\\40 import url(x)", "a{content:\"\\3c\"}",
  ])("refuses %j", text => { expect(refused(text)).toBe(true); });

  it.each(["", ".lg-card{border-radius:12px}", "@media (min-width:640px){h1{font-size:30px}}", "a::after{content:\"→\"}"])(
    "accepts %j", text => { expect(refused(text)).toBe(false); });

  it("funnel scope refuses the same text; part scope refuses custom styling at all", () => {
    expect(validateLook({ custom_styling: "@import url(x)" }, "funnel").length).toBeGreaterThan(0);
    expect(validateLook({ custom_styling: "a{}" }, "part").length).toBeGreaterThan(0);
  });
});

describe("planted", () => {
  it("a check that only looks for lowercase \"<script\" lets the other attacks through", () => {
    const weak = (text: string) => /<script/.test(text);
    expect(["</style>", "@import url(x)", "＠import url(x)", "\\40 import url(x)"].filter(t => !weak(t))).toHaveLength(4);
  });
});
