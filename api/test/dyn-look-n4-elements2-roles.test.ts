import { expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { PART_LOOK_TYPES } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { declareElements, lookCss, partLookSheet, themeLookSheet } from "../src/public/leadgen/look";
import { parseHtml } from "./helpers/mini-dom";

const design = getFunnelDesign();
const bp = design.breakpoints;

it("uses safe-area insets for fixed toasts and margins for inline toasts and popup sections", () => {
  const saved = { popup: { "place.above": 17, "place.below": 29 } };
  const css = lookCss("", saved, bp);
  const bottom = "[data-l2-toast=bottom]:not(:has(> .lg-dyn-popup--sheet[data-lg-dyn-popup-open]) > *)";
  expect(css).toContain(bottom + "{bottom:max(29px,env(safe-area-inset-bottom))!important}");
  expect(css).not.toContain("[data-l2-toast=bottom]{");
  expect(css).toContain("[data-l2-toast=top]{top:max(17px,env(safe-area-inset-top))!important}");
  for (const target of ["[data-l2-toast=inline]", ".lg-dyn-popup-host > [data-lg-section]"]) {
    expect(css).toContain(target + "{margin-top:17px!important;margin-bottom:29px!important}");
  }
  expect(partLookSheet("", { look: saved }, bp)).toBe("");
  expect(themeLookSheet("", { saved: { popup: {} } }, bp)).toBe("");
});

const sizedParts = [
  { part: "part-slider", selector: ".lg-range", node: { type: "NumberRangeQuestion", props: { step: 1 } } },
  { part: "part-story", selector: '[data-lg-dyn="Story"]', node: { type: "Story", props: { slides: [{ text: "One" }] } } },
];

it.each(sizedParts)("keeps minimum height on the $part slot and sends only height to the root", ({ part, selector, node }) => {
  expect(declareElements(part)).toContainEqual({ role: "slot", selector });
  expect(lookCss("", { group_box: { "box.fill.colour": "#123456" } }, bp)).not.toContain(selector);
  const height = { custom_px: 148 };
  const old = { ...node, design_overrides: { size: { height } } };
  const html = renderComponent(old, design);
  expect(parseHtml(html).querySelector(selector)!.getAttribute("style")).toContain("min-height:148px;box-sizing:border-box");
  expect(renderComponent({ ...old, look: { slot: {} } }, design)).toBe(html);
  const saved = { ...node, look: { slot: { "size.min_height": height } } };
  const slot = parseHtml(renderComponent(saved, design)).querySelector(".lg-el[data-lg-look]")!;
  expect(slot.querySelector(selector)).toBeTruthy();
  const sheet = partLookSheet("", saved, bp);
  expect(sheet).toContain(".lg-el{min-height:148px!important;box-sizing:border-box!important}");
  expect(sheet).not.toContain(selector);
  expect(lookCss("", { slot: { "size.height": "96px" } }, bp)).toContain(selector + "{height:96px!important}");
});

it("draws stored slot fill and padding once per slider and story, on the wrapper alone", () => {
  const look = { slot: { "box.fill.colour": "#123456", "box.pad.top": 17 } };
  const nodes = sizedParts.map(({ node }) => ({ ...node, look }));
  const doc = parseHtml(nodes.map(node => renderComponent(node, design)).join(""));
  const wrappers = doc.querySelectorAll(".lg-el[data-lg-look]");
  expect(wrappers).toHaveLength(2);
  for (const [i, { selector }] of sizedParts.entries()) {
    expect(wrappers[i]!.querySelector(selector)).toBeTruthy();
  }
  // 84d8e4667 emitted the same wrapper rule per part type. Each rule matches just one box per part.
  const count = new Set([...Object.values(PART_LOOK_TYPES), "part-button"]).size;
  const tag = `[data-lg-look="${wrappers[0]!.getAttribute("data-lg-look")}"]`;
  const box = "{background-color:#123456!important;padding-top:17px!important}";
  expect(partLookSheet("", nodes, bp)).toBe(`.lg-el${tag},${tag} .lg-el${box}`.repeat(count));
  expect(themeLookSheet("", { funnel: look }, bp)).toBe(`.lg-el${box}`.repeat(count));
});

it("keeps validation on dropdown inputs without declaring the native menu as an open state", () => {
  const input = declareElements("part-dropdown").find(el => el.role === "input")!;
  expect(input.states?.wrong).toBe('.lg-input[aria-invalid="true"]');
  expect(input.states).not.toHaveProperty("open");
});
