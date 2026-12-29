import { expect, it } from "vitest";
import { lookPanelKinds } from "../src/admin/leadgen/look-panel/model";
import { lookCss, mergeThemeLooks, validateLook, type Looks } from "../src/public/leadgen/look";

const draw = (looks: Looks) => lookCss(".test", looks, { mobileMax: "767px", desktopMin: "1024px" });

it.each(["divider", "review_card", "body_text", "chart_label"])("offers and draws Hide for %s", role => {
  const hide = { [role]: { "box.visible": false } };
  expect(validateLook(hide, "funnel")).toEqual([]);
  const css = draw(hide);
  expect(css).toContain("--lg-look-off:1!important");
  expect(css).toContain(":not([hidden]){display:none}");
});

it.each([["price", "[data-l9-price]"], ["icon", ".lg-l4-icon"]])("saves and styles the %s element", (role, selector) => {
  const look = { [role]: { "text.size": 21 } };
  expect(validateLook(look, "theme")).toEqual([]);
  expect(lookPanelKinds().map(kind => kind.role)).toContain(role);
  const css = draw(look);
  expect(css).toContain(selector);
  expect(css).toContain("font-size:21px!important");
});

it.each(["", "@phone", "@desktop"])("a nearer numeric shadow displaces the inherited step at its own size %s", suffix => {
  const step = "box.shadow.step" + suffix;
  const blur = "box.shadow.blur" + suffix;
  const result = mergeThemeLooks({ column: { [step]: "md" } }, { column: { [blur]: 17 } });
  expect(result.column?.[step]).not.toBe("md");
  expect(draw(result)).toMatch(/box-shadow:[^;]*17px/);
});

import { effectiveLook } from "../src/public/leadgen/look/project";
import { role as icon } from "../src/public/leadgen/look/roles/icon";
import { lookEntryOf, M02_TYPE_MAP } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { renderReviews } from "../src/public/leadgen/dynamic/reviews/render";

it("Hide outranks the review's inline grid", () => {
  expect(renderReviews({ reviews: [{ text: "Wonderful", stars: 5, name: "Lee" }] })).toContain("display:grid");
  expect(draw({ review_card: { "box.visible": false } })).toMatch(/\[data-lg-review-card\][^{}]*\{[^}]*display:none!important/);
});

it.each([["reassurance", ".lg-badge-icon"], ["secure_badge", ".lg-secure-badge-icon"]])("offers %s icons under Trust", (role, selector) => {
  const part = lookEntryOf(M02_TYPE_MAP, { type: "TextBlock", props: { role } });
  expect(part).toBe("part-trust");
  expect(icon.elements).toContainEqual({ part, selector });
});

for (const end of ["", "@phone", "@desktop"]) {
  it.each([
    ["box.shadow.step", "lg", "box.shadow.blur", 17],
    ["text.size", 24, "text.scale", 1.2],
    ["size.height", "90px", "size.min_height", 75],
  ] as const)("keeps only the nearer %s or its alternative " + end, (key, value, other, alt) => {
    const first = { [key + end]: value }, second = { [other + end]: alt };
    for (const [near, far] of [[first, second], [second, first]]) {
      const savedTheme = { button: far }, funnelTheme = { button: near };
      expect(mergeThemeLooks(savedTheme, funnelTheme).button).toEqual(near);
      expect(effectiveLook("button", { savedTheme, node: funnelTheme, rows: [] })).toEqual(near);
    }
  });
}
