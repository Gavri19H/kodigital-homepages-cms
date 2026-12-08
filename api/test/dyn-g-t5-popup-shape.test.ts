// Walk-fit T5 G12 (after-email-2 catalogue 053: the Checkout opens as a bottom
// sheet at 390 and a centred modal at 1280). "Sheet on phones, centre card on
// wider screens" is a picked pop-up shape on the theme and on a rule. Its
// behaviour on the page is in dyn-l7-popup.test.ts (built l7 pack).
import { describe, expect, it } from "vitest";
import { POPUPS_TAB_SCRIPT } from "../src/admin/leadgen/dynamic/l7/popups-tab-script";
import { projectPopups, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";

const rule = { id: "pay", popup: "checkout1", trigger: { kind: "manual" }, where: [], once: false };

describe("T5 G12 sheet on phones, centre card on wider screens", () => {
  it("saves and publishes the shape on a rule", () => {
    const settings = { rules: [{ ...rule, shape: "sheet_card" }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings).rules[0]!.shape).toBe("sheet_card");
  });

  it("saves the shape on the theme and publishes it as the theme's shape variable", () => {
    expect(popupsThemeGroup.validate({ shape: "sheet_card" })).toEqual([]);
    expect(popupThemeValues({ shape: "sheet_card" }).shape).toBe("sheet_card");
    expect(popupsThemeGroup.cssVars({ shape: "sheet_card" })["--lg-dyn-popups-shape"]).toBe("sheet_card");
  });

  it("keeps the theme default and unshaped rules byte-identical", () => {
    expect(popupsThemeGroup.cssVars({})["--lg-dyn-popups-shape"]).toBe("card");
    expect(JSON.stringify(projectPopups({ rules: [rule] }))).toBe(
      '{"rules":[{"id":"pay","popup":"checkout1","trigger":{"kind":"manual"},"where":[],"once":false}]}');
  });

  it("is picked from the rule's Shape list", () => {
    expect(POPUPS_TAB_SCRIPT).toContain("['sheet_card', 'Sheet on phones, centre card on wider screens']");
  });
});
