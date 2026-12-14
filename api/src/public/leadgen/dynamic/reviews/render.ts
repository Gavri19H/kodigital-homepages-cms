import { escapeHtml } from "../../../../editor/sanitize";
import { avatarLetter, RATING_DEFAULTS, renderRating, unboxedStars } from "../l6/rating";
import { LG_DYN_PACKS } from "../packs.generated";
import type { ReviewsProps } from "./model";

const cardStyle = "min-width:0;box-sizing:border-box;margin:0;overflow-wrap:anywhere;" +
  "gap:var(--lg-space-sm);padding:var(--lg-space-md);border-radius:var(--lg-radius-lg);" +
  "background:var(--lg-dyn-role-card_background,var(--lg-card));" +
  "color:var(--lg-dyn-ink-on-card_background,var(--lg-dyn-role-text_primary,inherit))";

// R6-P11 KR6-P11-03: a corner override on each card; absent keeps the theme radius above (Funnel default).
const CARD_RADII = { square: "0px", rounded: "14px", pill: "28px" } as const;
// KR6-P11-02: long text is cut after four lines; the Reviews pack adds the More / Less button on visitor pages.
const CLAMP = ";display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;line-clamp:4;overflow:hidden";

function renderAvatar(photo: string | undefined, name: string | undefined): string {
  const letter = avatarLetter(name);
  if (!photo && !letter) return "";
  return renderRating({ ...RATING_DEFAULTS, show: "avatar", avatar: photo ? { picture: photo } : { letter } });
}

export function renderReviews({
  reviews, fields: selectedFields, layout = "stack", name_place, order, stars_shown, star_place, star_colour, star_style, dyn, show_at_most, long_text, corners,
}: ReviewsProps): string {
  const fields = selectedFields ?? ["stars", "text", "name"];
  const showStars = stars_shown !== false && fields.includes("stars");
  const showAvatar = selectedFields ? fields.includes("photo_letter") : name_place === "above_photo";
  const cards: string[] = [];
  // An authored show_as already loads and configures the shared Slides pack.
  const deckPack = layout === "carousel" && !dyn?.show_as ? LG_DYN_PACKS["l3-containers"] : undefined;
  const radius = corners ? `;border-radius:${CARD_RADII[corners]}` : "";
  // KR6-P11-01: cards past the limit stay in the markup, hidden, so a shuffle or a review's rule can still pick them
  // (Reviews pack). A rule-free, unshuffled list draws exactly the first ones.
  let shown = 0;
  for (const [index, { stars, text, name, photo, date, country, verified, conditional }] of reviews.entries()) {
    const details = [
      fields.includes("date") && date?.trim() ? `<span data-lg-review-date>${escapeHtml(date)}</span>` : "",
      fields.includes("country") && country?.trim() ? `<span data-lg-review-country>${escapeHtml(country)}</span>` : "",
      fields.includes("verified_tag") && verified ? '<span data-lg-review-verified role="img" aria-label="Verified">✓</span>' : "",
    ].join("");
    const clamp = long_text === "more" ? " data-lg-review-clamp" : "";
    const quote = text
      ? `<blockquote data-lg-review-text${clamp} style="margin:0;white-space:pre-wrap${clamp ? CLAMP : ""}">${escapeHtml(text)}</blockquote>` : "";
    const avatar = showAvatar ? renderAvatar(photo, name) : "";
    const nameAbove = name_place === "above_photo" && fields.includes("name") && !!name;
    // The caption belongs at an edge of the figure, including when it groups a photo and name.
    const colour = star_colour ?? RATING_DEFAULTS.colour;
    const rating = !showStars || stars === undefined ? "" : star_style === "unboxed" ? unboxedStars(stars, colour)
      : renderRating({ stars, colour, show: "stars" });
    const inline = star_place === "inline" && fields.includes("name") && !!name && !!rating;
    const nameTag = details || nameAbove || inline ? "span" : "figcaption";
    const byline = name ? `<${nameTag} data-lg-review-name style="font-weight:600;white-space:pre-wrap">${escapeHtml(name)}</${nameTag}>` : "";
    const caption = inline
      ? `<figcaption style="display:flex;align-items:center;gap:var(--lg-space-sm);min-width:0">${avatar}${byline}` +
        `<span style="margin-inline-start:auto;flex:none">${rating}</span></figcaption>`
      : nameAbove ? `<figcaption style="display:flex;align-items:center;gap:var(--lg-space-sm)">${avatar}${byline}</figcaption>` : byline;
    const content = [
      nameAbove ? caption : inline ? "" : avatar,
      inline ? "" : rating,
      fields.includes("text") ? quote : "",
      !nameAbove && fields.includes("name") && !inline ? byline : "",
      details,
      !nameAbove && inline ? caption : "",
    ].join("") || quote || byline;
    if (!content) continue;
    const spacing = layout === "stack" && cards.length > 0 ? ";margin-block-start:var(--lg-space-sm)" : "";
    const deck = deckPack && cards.length === 0 ? ` data-lg-review-slides="/lg/runtime/dyn/${escapeHtml(deckPack.file)}"` : "";
    const shuffle = deck && order === "shuffled" ? " data-lg-review-shuffle" : "";
    const ruled = conditional ? ` data-lg-review-rule="${index}"` : "";
    const over = show_at_most !== undefined && !conditional && shown >= show_at_most ? " hidden" : "";
    if (!conditional) shown++;
    cards.push(`<figure data-lg-review-card${deck}${shuffle}${ruled}${over} style="display:${over ? "none" : "grid"};${cardStyle}${spacing}${radius}">${content}</figure>`);
  }
  if (layout === "grid" && cards.length > 0) {
    return `<div class="lg-grid-container" style="--lg-gc-cols-d:2;--lg-gc-cols-m:1;gap:var(--lg-space-sm);margin:0">${cards.join("")}</div>`;
  }
  return cards.join("");
}
