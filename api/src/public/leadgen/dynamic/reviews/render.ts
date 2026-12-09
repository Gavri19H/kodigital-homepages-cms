import { escapeHtml } from "../../../../editor/sanitize";
import { RATING_DEFAULTS, renderRating } from "../l6/rating";
import type { ReviewsProps } from "./model";

const cardStyle = "display:grid;min-width:0;box-sizing:border-box;margin:0;overflow-wrap:anywhere;" +
  "gap:var(--lg-space-sm);padding:var(--lg-space-md);border-radius:var(--lg-radius-lg);" +
  "background:var(--lg-dyn-role-card_background,var(--lg-card));" +
  "color:var(--lg-dyn-ink-on-card_background,var(--lg-dyn-role-text_primary,inherit))";

export function renderReviews({ reviews }: ReviewsProps): string {
  return reviews.map(({ stars, text, name }, index) => {
    const spacing = index === 0 ? "" : ";margin-block-start:var(--lg-space-sm)";
    const rating = renderRating({ stars, colour: RATING_DEFAULTS.colour, show: "stars" });
    return `<figure data-lg-review-card style="${cardStyle}${spacing}">${rating}` +
      `<blockquote data-lg-review-text style="margin:0;white-space:pre-wrap">${escapeHtml(text)}</blockquote>` +
      `<figcaption data-lg-review-name style="font-weight:600;white-space:pre-wrap">${escapeHtml(name)}</figcaption></figure>`;
  }).join("");
}
