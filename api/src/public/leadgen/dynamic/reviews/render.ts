import { escapeHtml } from "../../../../editor/sanitize";
import { avatarLetter, RATING_DEFAULTS, renderRating } from "../l6/rating";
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

export function renderReviews({ reviews, fields = ["stars", "text", "name"] }: ReviewsProps): string {
  const cards: string[] = [];
  for (const { stars, text, name, photo, date, country, verified } of reviews) {
    const details = [
      fields.includes("date") && date?.trim() ? `<span data-lg-review-date>${escapeHtml(date)}</span>` : "",
      fields.includes("country") && country?.trim() ? `<span data-lg-review-country>${escapeHtml(country)}</span>` : "",
      fields.includes("verified_tag") && verified ? '<span data-lg-review-verified role="img" aria-label="Verified">✓</span>' : "",
    ].join("");
    const quote = text ? `<blockquote data-lg-review-text style="margin:0;white-space:pre-wrap">${escapeHtml(text)}</blockquote>` : "";
    // A figcaption belongs at the edge of the figure. Details can follow the name.
    const nameTag = details ? "span" : "figcaption";
    const byline = name ? `<${nameTag} data-lg-review-name style="font-weight:600;white-space:pre-wrap">${escapeHtml(name)}</${nameTag}>` : "";
    const content = [
      fields.includes("photo_letter") ? renderAvatar(photo, name) : "",
      fields.includes("stars") && stars !== undefined ? renderRating({ stars, colour: RATING_DEFAULTS.colour, show: "stars" }) : "",
      fields.includes("text") ? quote : "",
      fields.includes("name") ? byline : "",
      details,
    ].join("") || quote || byline;
    if (!content) continue;
    const spacing = cards.length === 0 ? "" : ";margin-block-start:var(--lg-space-sm)";
    cards.push(`<figure data-lg-review-card style="${cardStyle}${spacing}">${content}</figure>`);
  }
  return cards.join("");
}
