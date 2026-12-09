import { RATING_STARS } from "../l6/rating";
import type { DynIssue } from "../registry";

const MAX_REVIEWS = 50;
const MAX_TEXT = 1000;
const MAX_NAME = 80;

interface Review {
  stars: (typeof RATING_STARS)[number];
  text: string;
  name: string;
}

export interface ReviewsProps {
  reviews: Review[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isReviewText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && [...value].length <= limit;
}

function readReview(value: unknown, index: number, issue: (path: string, message: string) => void): Review | undefined {
  const path = `props.reviews[${index}]`;
  const label = `Review ${index + 1}`;
  if (!isRecord(value)) {
    issue(path, `${label} needs stars, text and a name.`);
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== "stars" && key !== "text" && key !== "name") {
      issue(`${path}.${key}`, `${label} has no field named '${key}'.`);
    }
  }

  const stars = RATING_STARS.find(choice => choice === value.stars);
  const { text, name } = value;
  const validText = isReviewText(text, MAX_TEXT);
  const validName = isReviewText(name, MAX_NAME);
  if (stars === undefined) issue(path + ".stars", `Choose 1 to 5 stars for ${label}, in halves.`);
  if (!validText) issue(path + ".text", `${label} needs text of 1 to ${MAX_TEXT} characters.`);
  if (!validName) issue(path + ".name", `${label} needs a name of 1 to ${MAX_NAME} characters.`);
  if (stars !== undefined && validText && validName) return { stars, text, name };
}

export function readReviewsProps(props: unknown, issues?: DynIssue[]): ReviewsProps {
  const result: ReviewsProps = { reviews: [] };
  function issue(path: string, message: string): void {
    issues?.push({ path, code: "invalid_reviews", message });
  }
  if (!isRecord(props)) {
    issue("props", "Add at least 1 review.");
    return result;
  }
  for (const key of Object.keys(props)) {
    if (key !== "reviews" && key !== "dyn") issue("props." + key, `Reviews has no setting named '${key}'.`);
  }
  const rows = props.reviews;
  if (!Array.isArray(rows) || rows.length === 0) {
    issue("props.reviews", "Add at least 1 review.");
    return result;
  }
  if (rows.length > MAX_REVIEWS) {
    issue(`props.reviews[${MAX_REVIEWS}]`, `Review ${MAX_REVIEWS + 1} is over the limit. Keep up to ${MAX_REVIEWS} reviews.`);
    return result;
  }
  for (const [index, row] of rows.entries()) {
    const review = readReview(row, index, issue);
    if (review) result.reviews.push(review);
  }
  return result;
}
