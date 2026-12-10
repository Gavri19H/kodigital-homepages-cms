import { escapeHtml } from "../../../../editor/sanitize";
import { avatarLetter, RATING_DEFAULTS, renderRating } from "../l6/rating";
import { LG_DYN_PACKS } from "../packs.generated";
import type { ReviewsProps } from "./model";

const cardStyle = "display:grid;min-width:0;box-sizing:border-box;margin:0;overflow-wrap:anywhere;" +
  "gap:var(--lg-space-sm);padding:var(--lg-space-md);border-radius:var(--lg-radius-lg);" +
  "background:var(--lg-dyn-role-card_background,var(--lg-card));" +
  "color:var(--lg-dyn-ink-on-card_background,var(--lg-dyn-role-text_primary,inherit))";

function renderAvatar(photo: string | undefined, name: string | undefined): string {
  const letter = avatarLetter(name);
  if (!photo && !letter) return "";
  return renderRating({ ...RATING_DEFAULTS, show: "avatar", avatar: photo ? { picture: photo } : { letter } });
}

export function renderReviews({
  reviews, fields: selectedFields, layout = "stack", name_place, order, stars_shown, dyn,
}: ReviewsProps): string {
  const fields = selectedFields ?? ["stars", "text", "name"];
  const showStars = stars_shown !== false && fields.includes("stars");
  const showAvatar = selectedFields ? fields.includes("photo_letter") : name_place === "above_photo";
  const cards: string[] = [];
  // An authored show_as already loads and configures the shared Slides pack.
  const deckPack = layout === "carousel" && !dyn?.show_as ? LG_DYN_PACKS["l3-containers"] : undefined;
  for (const { stars, text, name, photo, date, country, verified } of reviews) {
    const details = [
      fields.includes("date") && date?.trim() ? `<span data-lg-review-date>${escapeHtml(date)}</span>` : "",
      fields.includes("country") && country?.trim() ? `<span data-lg-review-country>${escapeHtml(country)}</span>` : "",
      fields.includes("verified_tag") && verified ? '<span data-lg-review-verified role="img" aria-label="Verified">✓</span>' : "",
    ].join("");
    const quote = text ? `<blockquote data-lg-review-text style="margin:0;white-space:pre-wrap">${escapeHtml(text)}</blockquote>` : "";
    const avatar = showAvatar ? renderAvatar(photo, name) : "";
    const nameAbove = name_place === "above_photo" && fields.includes("name") && !!name;
    // The caption belongs at an edge of the figure, including when it groups a photo and name.
    const nameTag = details || nameAbove ? "span" : "figcaption";
    const byline = name ? `<${nameTag} data-lg-review-name style="font-weight:600;white-space:pre-wrap">${escapeHtml(name)}</${nameTag}>` : "";
    const content = [
      nameAbove ? `<figcaption style="display:flex;align-items:center;gap:var(--lg-space-sm)">${avatar}${byline}</figcaption>` : avatar,
      showStars && stars !== undefined ? renderRating({ stars, colour: RATING_DEFAULTS.colour, show: "stars" }) : "",
      fields.includes("text") ? quote : "",
      !nameAbove && fields.includes("name") ? byline : "",
      details,
    ].join("") || quote || byline;
    if (!content) continue;
    const spacing = layout === "stack" && cards.length > 0 ? ";margin-block-start:var(--lg-space-sm)" : "";
    const deck = deckPack && cards.length === 0 ? ` data-lg-review-slides="/lg/runtime/dyn/${escapeHtml(deckPack.file)}"` : "";
    const shuffle = deck && order === "shuffled" ? " data-lg-review-shuffle" : "";
    cards.push(`<figure data-lg-review-card${deck}${shuffle} style="${cardStyle}${spacing}">${content}</figure>`);
  }
  if (layout === "grid" && cards.length > 0) {
    return `<div class="lg-grid-container" style="--lg-gc-cols-d:2;--lg-gc-cols-m:1;gap:var(--lg-space-sm);margin:0">${cards.join("")}</div>`;
  }
  return cards.join("");
}
