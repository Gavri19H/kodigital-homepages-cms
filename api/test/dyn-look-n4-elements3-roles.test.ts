import { expect, it } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { themeLookSheet } from "../src/public/leadgen/look";

const bp = getFunnelDesign().breakpoints;

it("draws blur on the popup backdrop and keeps the panel fill off it", () => {
  const backdrop = ".lg-dyn-popup-host > .lg-dyn-popup-backdrop";
  const popup = { "box.fill.colour": "#123456" };
  expect(themeLookSheet("", { saved: { popup } }, bp)).not.toContain(backdrop);
  const sheet = themeLookSheet("", { saved: { popup: { ...popup, "box.backdrop_blur": 7 } } }, bp);
  expect(sheet).toContain(backdrop + "{-webkit-backdrop-filter:blur(7px)!important;backdrop-filter:blur(7px)!important}");
});
