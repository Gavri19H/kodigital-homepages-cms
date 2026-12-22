import { expect, it } from "vitest";
import { dynamicPartCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { roleById, themeLookSheet } from "../src/public/leadgen/look";

it("targets the visible pinned fade with just the three saved overlay values", () => {
  const bp = getFunnelDesign().breakpoints;
  const fade = roleById("pinned_bar")!.elements.find(el => el.pseudo === "::before")!;
  const target = fade.selector + fade.pseudo;
  expect(dynamicPartCss(["l3-stick"])).toContain(target + "{");
  const bar = { "box.fill.colour": "#123456" };
  expect(themeLookSheet("", { saved: { pinned_bar: bar } }, bp)).not.toContain(target);
  const pinned_bar = { ...bar, "box.overlay.height": 120, "box.overlay.stop": 48, "box.overlay.colour": "#112233" };
  expect(themeLookSheet("", { saved: { pinned_bar } }, bp)).toContain(
    target + "{--lg-look-overlay-colour:#112233!important;--lg-look-overlay-height:120px!important;--lg-look-overlay-stop:48px!important}");
});
