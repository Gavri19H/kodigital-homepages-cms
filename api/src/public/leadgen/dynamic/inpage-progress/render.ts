import type { ProgressLook } from "./model";

// The server receives the part before it has the quote's step labels. Keep
// the same viewport at hydration, including for long labels and vertical lists.
const heights: Record<ProgressLook, string> = {
  numbered: "4rem", filled_circles: "4rem", dots: "3rem", bar: "2.75rem", segments: "2.75rem", down_page: "6rem",
};

export function renderProgressPlaceholder(look: ProgressLook): string {
  return `<div data-lg-inpage-progress="${look}" aria-hidden="true" style="height:${heights[look]};overflow:auto"></div>`;
}
