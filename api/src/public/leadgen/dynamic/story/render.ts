import { escapeHtml } from "../../../../editor/sanitize";
import { mediaUrl } from "../../../view-models/media-url";
import { SPAN_TOKEN_RE } from "../shared/variables";
import type { StoryProps } from "./model";

export function renderStory({ slides, story_bars, logo_photo_slides }: StoryProps, deck?: object): string {
  // Start inside slide one so L3 still counts only slides when it builds its track.
  const bars = story_bars ? '<div data-lg-story-bars aria-hidden="true">' +
    slides.map(slide => `<span data-lg-story-bar="empty" style="--lg-story-time:${slide.time}s"><span></span></span>`).join("") + "</div>" : "";
  return slides.map((slide, index) => {
    const settings = index === 0 && deck ? ` data-lg-story-deck="${escapeHtml(JSON.stringify(deck))}"` : "";
    const src = mediaUrl(slide.picture);
    const logo = src && logo_photo_slides === "shown" ? " data-lg-story-photo-logo" : "";
    const image = src ? `<img src="${escapeHtml(src)}" alt="" style="display:block;max-width:100%;max-height:45vh;object-fit:contain">` : "";
    // The original caption stays in the public config for l1 to fill with the visitor's values.
    const text = escapeHtml(slide.text.replace(SPAN_TOKEN_RE, ""));
    return `<div data-lg-story-slide${settings}${logo} style="display:grid;align-content:center;justify-items:center;min-width:0;gap:var(--lg-space-sm,.75rem)">` +
      (index === 0 ? bars : "") + image + `<p data-lg-story-text style="margin:0;max-width:100%;color:var(--lg-dyn-role-text_primary,var(--lg-text,inherit));` +
      `font-size:clamp(1.75rem,5vw,3rem);font-weight:600;line-height:1.2;text-align:center;white-space:pre-line;overflow-wrap:anywhere">${text}</p></div>`;
  }).join("");
}
