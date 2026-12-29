import { escapeHtml } from "../../../../editor/sanitize";
import { mediaUrl } from "../../../view-models/media-url";
import type { ShowAsOptions } from "../l3/options";
import type { StorySettings } from "../r6-p08/story";
import { SPAN_TOKEN_RE } from "../shared/variables";
import type { StoryProps } from "./model";
import { storyPreview } from "./preview";

type StoryDeck = Extract<ShowAsOptions, { mode: "slides" }>;

export function renderStory(
  { slides, look, story_bars, logo_photo_slides }: StoryProps, deck?: StoryDeck, settings: StorySettings = {}, preview = false, classicStudio = false,
): string {
  const times = slides.map((slide, index) => deck?.times?.[index] ?? slide.time ?? 3);
  const size = typeof settings.text_size === "number" ? settings.text_size + "px" : settings.text_size === "extra_large" ? "clamp(2.25rem,7vw,4.5rem)" : "clamp(1.75rem,5vw,3rem)";
  const loop = settings.last_slide === "loop";
  const previewDeck = settings.transition_s === undefined || deck?.transition_s !== undefined ? deck :
    { ...deck, mode: "slides" as const, transition_s: settings.transition_s };
  const canvas = preview ? storyPreview(times, previewDeck, loop, !!story_bars, look === "full_screen_photo" || look === "card", classicStudio) : undefined;
  // The server puts the progress inside slide one so the deck only counts slides as direct children.
  const bars = story_bars ? '<div data-lg-story-bars aria-hidden="true">' +
    times.map(time => `<span data-lg-story-bar="empty" style="--lg-story-time:${time}s"><span></span></span>`).join("") + "</div>" : "";
  const markup = slides.map((slide, index) => {
    const options = index === 0 && deck ? ` data-lg-story-deck="${escapeHtml(JSON.stringify(deck))}"` : "";
    const rest = index === 0 && canvas ? ` data-lg-story-preview="${canvas.mark}"` : "";
    const src = mediaUrl(slide.picture);
    const logo = src && logo_photo_slides === "shown" ? " data-lg-story-photo-logo" : "";
    const image = src ? `<img src="${escapeHtml(src)}" alt="" style="display:block;max-width:100%;max-height:45vh;object-fit:contain">` : "";
    // A visitor's slides get their look from the pack (story/client/pack.ts applyLook).
    const looks = canvas && (look === "card" || look === "full_screen_photo" && src) ? ` data-lg-story-look="${look}"` : "";
    const text = escapeHtml(slide.text.replace(SPAN_TOKEN_RE, ""));
    return `<div data-lg-story-slide${options}${rest}${logo}${looks} style="display:grid;align-content:center;justify-items:center;min-width:0;gap:var(--lg-space-sm,.75rem)">` +
      (index === 0 ? bars + (canvas?.style ?? "") : "") + (canvas?.progress(index, "bars") ?? "") + image + `<p data-lg-story-text style="margin:0;max-width:100%;color:var(--lg-dyn-role-text_primary,var(--lg-text,inherit));` +
      `font-size:${size};font-weight:600;line-height:1.2;text-align:center;white-space:pre-line;overflow-wrap:anywhere">${text}</p>` +
      (canvas?.progress(index, "dots") ?? "") + "</div>";
  }).join("");
  return loop ? '<div data-lg-story-loop-deck>' + markup + '</div>' : markup;
}
