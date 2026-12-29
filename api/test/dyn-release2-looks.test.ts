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
