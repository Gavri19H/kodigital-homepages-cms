import type { EffectiveFrameConfig } from "./frames";
import { hasQuestionCardChoice, isFramePixelCount } from "./frames";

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
  if (hasQuestionCardChoice(frame)) {
    const bare = frame.section_slot.card === "bare";
    const card = "#lg-funnel-root[data-frame-template] .lg-frame-slot--" + frame.section_slot.card + " .lg-question-card";
    // Keep the unit wrapper (stack spacing and content-margin cancellation).
    // None removes even its transparent border and inset, leaving nested Card parts alone.
    if (bare) css += card + "{border:0;padding:0}";
    // The phone already fills the page. Keep the question inset, without painting a second card.
    else css += `@media (max-width: ${breakpoints.mobileMax}){${card}{border:0;border-radius:0;box-shadow:none;background:transparent}}`;
    if (isFramePixelCount(width, 1)) {
      // The fixed background already spans the viewport, including the space
      // above and below a short screen. The progress strip can be hidden.
      // Bare content uses the page colour inside flat desktop gutters.
      const column = !bare || (bg.style === "flat" && bg.image_media_id === null);
      if (column) {
        const role = bare ? "page_background" : "card_background";
        css += `@media (min-width: ${breakpoints.desktopMin}){` +
          `#lg-funnel-root .lg-frame-background::after{content:"";position:absolute;inset:0;max-width:${width}px;` +
          `margin:auto;background:var(--lg-dyn-role-${role})}` +
          (bare ? "" : card + "{border:0;border-radius:0;box-shadow:none}") + "}";
      }
    }
  }
  const progress = frame.progress;
  if (isFramePixelCount(width, 1) && progress.style !== "hidden" && progress.width === "content" &&
    (progress.position === "top" || progress.position === "under_header")) {
    css += `@media (min-width: ${breakpoints.desktopMin}){` +
      `#lg-funnel-root [data-frame-region="progress"]{max-width:${width}px;margin-top:0;padding-top:1rem;` +
      "background:var(--lg-dyn-role-card_background)}}";
  }
  return css;
}
