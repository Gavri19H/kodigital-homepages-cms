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

it("draws the saved gap between segments without repeating the frame padding", () => {
  const row = "[data-lg-dyn-progress] > :has(> [data-lg-dyn-seg])";
  const progress_row = { "box.pad.top": 11 };
  expect(themeLookSheet("", { saved: { progress_row } }, bp)).not.toContain(row);
  const sheet = themeLookSheet("", { saved: { progress_row: { ...progress_row, "place.gap": 13 } } }, bp);
  expect(sheet).toContain(row + "{gap:13px!important}");
});
