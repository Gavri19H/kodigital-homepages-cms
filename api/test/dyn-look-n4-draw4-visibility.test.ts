import { expect, it } from "vitest";
import { lookCss, type LookValues, type RoleDef } from "../src/public/leadgen/look";

const bp = { desktopMin: "760px", mobileMax: "490px" };
const roles: RoleDef[] = [{
  id: "progress_row", label: "Progress", owner: "S2", elements: [{ part: "frame", selector: ".meter" }],
  states: { no_step: "&.empty" },
}];
const draw = (progress_row: LookValues) => lookCss(".root", { progress_row }, bp, { roles });

it("marks a stored hide in its own breakpoint and leaves other visibility sources alone", () => {
  const hidden = ".root .meter{--lg-look-off:1!important}.root .meter:not([hidden]){display:none}";
  expect(draw({ "box.visible": false })).toBe(hidden);
  expect(draw({ "box.visible@phone": false })).toBe(
    "body:has(.root){container:lg-page / inline-size!important}@container lg-page (max-width: 490px){" + hidden + "}");
  expect(draw({ "box.visible": true })).toBe(".root .meter:not([hidden]){display:revert}");
  expect(draw({ "state.no_step.visible": false })).toBe(".root .meter.empty:not([hidden]){display:none}");
  expect(draw({ "box.visible": "false" })).toBe("");
  expect(draw({})).toBe("");
});

it("marks both scoped forms of a hidden part on another role", () => {
  const tag = '[data-lg-look="0123456789ab"]';
  const css = lookCss(".root", { sub_line: { "box.visible@desktop": false } }, bp, { partScope: tag });
  expect(css).toContain(`@container lg-page (min-width: 760px){.root p.lg-subheadline${tag},.root ${tag} p.lg-subheadline{--lg-look-off:1!important}`);
  expect(css).toContain(`.root p.lg-subheadline${tag}:not([hidden]),.root ${tag} p.lg-subheadline:not([hidden]){display:none}`);
});
