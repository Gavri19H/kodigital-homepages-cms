import { beforeAll, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { TILE_SIZE_PX } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([l2]));

const choices = [
  { label: "Coast", value: "coast", analytics_id: "coast", imageMediaId: "2026/12/coast.jpg", image_alt: "Coast at dawn" },
  { label: "Lake", value: "lake", analytics_id: "lake", imageMediaId: "2026/12/lake.jpg", image_alt: "Still lake" },
];

function renderPictures(answerMedia?: Record<string, unknown>): string {
  const node: LeadgenComponentNode = {
    type: "ImageCardAnswerGrid", question_id: "q_place", question_key: "place", internal_field: "place", answer_type: "enum",
    props: { label: "Where would you go?", ...(answerMedia && { dyn: { answer_media: answerMedia } }) },
    choices,
  };
  return renderSectionComponents([node], defaultFunnelDesign);
}

function expectImageRequests(grid: MiniNode, pixels: number, axis: "width" | "height"): void {
  const images = grid.querySelectorAll("img.lg-card-img");
  expect(images).toHaveLength(choices.length);
  for (const [index, image] of images.entries()) {
    const choice = choices[index]!;
    const candidate = (size: number) =>
      `/cdn-cgi/image/${axis}=${size},fit=scale-down,format=auto,quality=75/media/${choice.imageMediaId}`;
    expect(image.getAttribute("width")).toBe(String(pixels));
    expect(image.getAttribute("height")).toBe(String(pixels));
    expect(image.getAttribute("srcset")).toBe(`${candidate(pixels)} 1x, ${candidate(pixels * 2)} 2x`);
    expect(image.getAttribute("src")).toBe(candidate(pixels * 2));
    expect(image.getAttribute("alt")).toBe(choice.image_alt);
  }
}

it.each(["small", "medium", "large", "fill_row"] as const)("requests and draws %s tiles in the server-rendered grid", tileSize => {
  const section = parseHtml(renderPictures({ tile_size: tileSize }));
  const grid = section.querySelector(".lg-card-grid")!;
  const pixels = TILE_SIZE_PX[tileSize];
  expect(grid.getAttribute("data-l2-tile")).toBe(tileSize);
  expectImageRequests(grid, pixels, "width");

  const styles = section.querySelectorAll("style").filter(style => style.textContent.includes("[data-l2-tile"));
  expect(styles).toHaveLength(1);
  const style = styles[0]!;
  expect(style.parentNode).toBe(grid.parentNode);
  const siblings = grid.parentNode!.children;
  expect(Math.abs(siblings.indexOf(grid) - siblings.indexOf(style))).toBe(1);
  const css = style.textContent;
  expect(css).toContain(".lg-card-img");
  const width = tileSize === "fill_row" ? "100%" : `${pixels}px`;
  expect(css).toMatch(new RegExp(`[{;]width:${width}[;}]`));
  expect(css).toContain("max-width:100%");
  expect(css).toContain("max-height:none");
  expect(css).toContain("aspect-ratio:1");
  expect(css).toContain("object-fit:cover");
  expect(funnelChromeCss(defaultFunnelDesign)).not.toContain(css);
});

it.each([
  ["without answer media", undefined],
  ["with only media placement and size", { place: "right", size: "l" }],
] as const)("keeps the 32-pixel requests %s", (_label, media) => {
  const html = renderPictures(media);
  const grid = parseHtml(html).querySelector(".lg-card-grid")!;
  expectImageRequests(grid, 32, "height");
  expect(grid.getAttribute("data-l2-place")).toBe(media?.place ?? null);
  expect(grid.getAttribute("data-l2-size")).toBe(media?.size ?? null);
  expect(html).not.toContain("data-l2-tile");
});

it("renders exactly the plain section HTML for invalid tile sizes", () => {
  const plain = renderPictures();
  for (const tile_size of ["xl", "constructor", "__proto__", ["large"], 240, null]) {
    expect(renderPictures({ tile_size })).toBe(plain);
  }
});

it("keeps tile selectors out of the default funnel stylesheet", () => {
  expect(funnelChromeCss(defaultFunnelDesign)).not.toContain("[data-l2-tile");
});
