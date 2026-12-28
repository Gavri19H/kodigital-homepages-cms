import type { EffectiveFrameConfig } from "./frames";
import { hasQuestionCardChoice, isFramePixelCount } from "./frames";
import { isPhoneColour } from "./colour";
import { readComponentPx, type EffectiveFunnelDesign } from "./theme";

// Stickiness predates custom row geometry. It must not on its own
// change the grid used by vertically centred sections.
export function customStickyRow({ progress: p }: EffectiveFrameConfig): boolean {
  return p.sticky === true && p.style !== "hidden" && (isFramePixelCount(p.row_height_px, 1) ||
    isFramePixelCount(p.row_margin_top_px, 0) || isFramePixelCount(p.row_padding_px, 0));
}

// Dynamic pages only (serve.ts dynamicRuntimeTags appends this to the lg-dyn-theme sheet).
// Classic pages never load that sheet, so their bytes stay unchanged.
//
// 1. Frame > Colour is a desktop page background: it shows only where the page is wider
//    than the frame column. On phones the column is the whole screen, so the page stays
//    full-bleed in the page background colour (no pale edges round the card).
//    A colour picked in Templates since (isPhoneColour) is drawn on phones too.
// 2. With a desktop width saved, the progress strip on desktop is a band of the frame
//    column (same width, same colour, up to the top of the page) instead of a wider white
//    band over the page colour.
export function dynFrameCss(
  frame: EffectiveFrameConfig | null | undefined,
  breakpoints: { mobileMax: string; desktopMin: string },
  design?: EffectiveFunnelDesign,
  hasStoredLooks = false,
  phoneInset = hasStoredLooks,
): string {
  if (!frame) return "";
  let css = "";
  const bg = frame.background;
  const sideMargin = frame.mobile.side_margin_px ?? 0;
  if (bg.style === "flat" && bg.image_media_id === null && !(isFramePixelCount(sideMargin, 1)) && !isPhoneColour(bg.role)) {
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
    // Over a page colour drawn on phones the card keeps its fill: the question is written for the card.
    else css += `@media (max-width: ${breakpoints.mobileMax}){${card}{border:0;border-radius:0;box-shadow:none` +
      `${bg.style === "flat" && bg.image_media_id === null && isPhoneColour(bg.role) ? "" : ";background:transparent"}}}`;
    // Play keeps the slot but uses its own root. Authored column padding overrides this default.
    if (bare && sideMargin === 0 && phoneInset && design) {
      css += `@media (max-width: ${breakpoints.mobileMax}){` +
        `#lg-funnel-root .lg-frame-slot--bare{padding-inline:${design.content.paddingMobile}}}`;
    }
    // Fixed controls are measured against the section, outside the card's
    // padding. Keep the content inset for an explicitly sized button theme
    // in a card frame. An explicit button inset (including zero) wins.
    if (!bare && design && readComponentPx(design).minHeight) {
      const [all, horizontal = all] = design.questionCard.paddingMobile.split(" ");
      const slot = "#lg-funnel-root .lg-frame-slot--card";
      const direct = '[data-lg-pin="bottom"]:not([data-lg-pin-sizing="inset"])';
      const delayed = '[data-lg-pin="bottom_after_first"][data-lg-stick-fixed="bottom"]:not([data-lg-pin-sizing="inset"])';
      const nested = '[data-lg-stick-fixed="bottom"]>.lg-continue[data-l4-width="full"]:not([data-lg-pin])';
      css += `@media (max-width: ${breakpoints.mobileMax}){${slot}{--lg-pin-card-inset:${horizontal}}` +
        `${slot} ${direct},${slot} ${delayed},${slot} ${nested}{margin-inline:auto!important;` +
        "max-width:min(var(--lg-pin-max,100%),max(0px,calc(var(--lg-stick-width,100%) - 2 * var(--lg-pin-inset,var(--lg-pin-card-inset)))))!important}" +
        `${slot} ${direct},${slot} ${delayed}{left:0!important;right:0!important}}`;
    }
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
    const bare = hasStoredLooks && hasQuestionCardChoice(frame) && frame.section_slot.card === "bare";
    css += `@media (min-width: ${breakpoints.desktopMin}){` +
      `#lg-funnel-root [data-frame-region="progress"]{max-width:${width}px;margin-top:0;padding-top:1rem;` +
      (bare ? "background:transparent}}" : "background:var(--lg-dyn-role-card_background)}}");
  }
  if (customStickyRow(frame)) {
    const { row_height_px: height, row_margin_top_px: margin, row_padding_px: padding } = progress;
    css += "#lg-funnel-root .lg-frame-progress.lg-frame-progress--sticky{" +
      (isFramePixelCount(height, 1) ? `min-height:${height}px;align-content:center;box-sizing:border-box;` : "") +
      (isFramePixelCount(margin, 0) ? `margin-top:${margin}px;` : "") +
      (isFramePixelCount(padding, 0) ? `padding-block:${padding}px;` : "") +
      "flex-shrink:0;width:100%}";
  }
  return css;
}
