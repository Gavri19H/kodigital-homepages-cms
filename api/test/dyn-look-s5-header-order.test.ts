import { expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { lookAfterOrder } from "../src/public/leadgen/look/css";
import { declareElements, splitSelectorList } from "../src/public/leadgen/look/roles";
import { parseDom, specIfMatches, type ParsedEl } from "./helpers/leadgen-visible-paint";

const frame = declareElements("frame");
const header = frame.filter(el => el.role === "header_row");
const dom = parseDom(renderQuoteFrame({
  frame: effectiveFrame("centered", {
    header: { logo_source: "manual", logo_media_id: "logos/sample.png", tagline: "Sample tagline" },
    progress: { position: "top" },
  }).frame,
  effectiveTokens: resolveTokens(getFunnelDesign()),
  sectionsHtml: "", bannersMountHtml: "", sectionCount: 2,
  root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
}));
const matches = (el: ParsedEl, selector: string) => specIfMatches(selector, el, dom) !== null;
function one(selector: string): ParsedEl {
  const found = dom.filter(el => matches(el, selector));
  expect(found, selector).toHaveLength(1);
  return found[0]!;
}

it("declares the rendered header band, logo box and extras strip as header_row", () => {
  expect(header.map(el => el.selector)).toEqual([
    ".lg-frame-region.lg-frame-header",
    ".lg-frame-header > .lg-header",
    ".lg-frame-header > .lg-frame-header-extras",
  ]);
  for (const { selector } of header) one(selector);
});

it("X27 follows the top progress row into the header and the logo box into extras in X32 order", () => {
  const order = lookAfterOrder();
  const band = one(header[0]!.selector);
  const box = one(header[1]!.selector);
  const extras = one(header[2]!.selector);
  const progress = one(frame.find(el => el.role === "progress_row")!.selector);
  const logo = one(frame.find(el => el.role === "picture")!.selector);

  // The structural matcher handles simple selectors. Evaluate X32's empty-element exception here.
  const exclusions = splitSelectorList(order.shown.slice(":not(".length, -1));
  const shown = (el: ParsedEl) => !exclusions.some(s => s === ":empty:not(img,input)"
    ? !el.text && !dom.some(child => child.parent === el.index) && el.tag !== "img" && el.tag !== "input"
    : matches(el, s.replace("[type=hidden]", '[type="hidden"]')));
  const boxes = splitSelectorList(order.box.slice(":is(".length, -1));
  const open = (el: ParsedEl) => !boxes.some(s => matches(el, s));
  const children = (el: ParsedEl) => dom.filter(child => child.parent === el.index && shown(child));

  // The first shown child inherits the band's predecessor across one open wrapper.
  expect(shown(progress)).toBe(true);
  expect(shown(band)).toBe(true);
  expect(band.prev).toBe(progress.index);
  expect(order.climb).toBeGreaterThanOrEqual(1);
  expect(open(band)).toBe(true);
  expect(children(band)[0]).toBe(box);

  // header_row.place.above_after.header_row. The logo also ends the box two levels down.
  expect(shown(extras)).toBe(true);
  expect(extras.prev).toBe(box.index);
  expect(order.down).toBeGreaterThanOrEqual(2);
  const inner = children(box).at(-1)!;
  expect(open(box)).toBe(true);
  expect(open(inner)).toBe(true);
  expect(children(inner).at(-1)).toBe(logo);
});
