import type { EffectiveFrameConfig } from "./frames";
import { isFramePixelCount } from "./frames";

// Dynamic pages only (serve.ts dynamicRuntimeTags appends this to the lg-dyn-theme sheet).
// Classic pages never load that sheet, so their bytes stay unchanged.
//
// 1. Frame > Colour is a desktop page background: it shows only where the page is wider
//    than the frame column. On phones the column is the whole screen, so the page stays
//    full-bleed in the page background colour (no pale edges round the card).
// 2. With a desktop width saved, the progress strip on desktop is a band of the frame
//    column (same width, same colour, up to the top of the page) instead of a wider white
//    band over the page colour.
export function dynFrameCss(
  frame: EffectiveFrameConfig | null | undefined,
  breakpoints: { mobileMax: string; desktopMin: string },
): string {
  if (!frame) return "";
  let css = "";
  const bg = frame.background;
  const sideMargin = frame.mobile.side_margin_px;
  if (bg.style === "flat" && bg.image_media_id === null && !(isFramePixelCount(sideMargin, 1))) {
    css += `@media (max-width: ${breakpoints.mobileMax}){` +
      '#lg-funnel-root [data-frame-region="background"]{background:none}}';
  }
  const width = frame.section_slot.max_width_px;
  const progress = frame.progress;
  if (isFramePixelCount(width, 1) && progress.style !== "hidden" && progress.width === "content" &&
    (progress.position === "top" || progress.position === "under_header")) {
    css += `@media (min-width: ${breakpoints.desktopMin}){` +
      `#lg-funnel-root [data-frame-region="progress"]{max-width:${width}px;margin-top:0;padding-top:1rem;` +
      "background:var(--lg-dyn-role-card_background)}}";
  }
  return css;
}
