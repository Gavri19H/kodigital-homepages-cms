import { isPendingMediaRef } from "../../../view-models/media-url";
import { showAsOption, type ShowAsOptions } from "../l3/options";
import { RATING_STARS } from "../l6/rating";
import type { DynIssue } from "../registry";

const MAX_REVIEWS = 50;
const MAX_TEXT = 1000;
const MAX_NAME = 80;
const OPTIONAL_TEXT_LIMITS = { date: 40, country: 80 } as const;
const REVIEW_FIELDS = ["stars", "text", "name", "photo_letter", "date", "country", "verified_tag"] as const;
const PART_KEYS = new Set(["reviews", "fields", "order", "stars_shown", "layout", "name_place", "card", "columns_desktop", "dyn"]);
const ROW_KEYS = new Set(["stars", "text", "name", "photo", "date", "country", "verified"]);

type ReviewField = (typeof REVIEW_FIELDS)[number];
type ReportIssue = (path: string, message: string) => void;

interface Review {
  // Required on save. A stored row can be incomplete when it is read for display.
  stars?: (typeof RATING_STARS)[number];
  text?: string;
  name?: string;
  photo?: string;
  date?: string;
  country?: string;
  verified?: boolean;
}

export interface ReviewsProps {
  reviews: Review[];
  fields?: ReviewField[];
  order?: "as_listed" | "shuffled";
  stars_shown?: boolean;
  layout?: "stack" | "carousel" | "grid";
  name_place?: "under_text" | "above_photo";
  card?: "plain" | "outline" | "filled";
  columns_desktop?: 1 | 2 | 3;
  // The server renderer can use an authored deck. config-dto publishes this
  // group on the component and removes the nested dyn bag from public props.
  dyn?: { show_as: ShowAsOptions };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isReviewText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && [...value].length <= limit;
}

function readFields(value: unknown, issue: ReportIssue): ReviewField[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    issue("props.fields", "Choose at least one field to show on each review.");
    return;
  }
  const fields: ReviewField[] = [];
  for (const item of value) {
    const field = REVIEW_FIELDS.find(choice => choice === item);
    if (!field) {
      issue("props.fields", "Choose review fields from the list.");
      return;
    }
    if (fields.includes(field)) {
      issue("props.fields", "Choose each review field only once.");
      return;
    }
    fields.push(field);
  }
  return fields;
}

// The Ring centre's media picker rule (l6/visual-model.ts).
function isMediaKey(value: unknown): value is string {
  return typeof value === "string" && value.length <= 300 && value.trim() === value &&
    !isPendingMediaRef(value) && !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value) &&
    value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

function readReview(value: unknown, index: number, hasFields: boolean, issue: ReportIssue): Review | undefined {
  const path = `props.reviews[${index}]`;
  const label = `Review ${index + 1}`;
  if (!isRecord(value)) {
    issue(path, `${label} needs stars, text and a name.`);
    return;
  }
  for (const key of Object.keys(value)) {
    if (!ROW_KEYS.has(key)) {
      issue(`${path}.${key}`, `${label} has no field named '${key}'.`);
    }
  }

  const stars = RATING_STARS.find(choice => choice === value.stars);
  const review: Review = {};
  if (stars !== undefined) review.stars = stars;
  else issue(path + ".stars", `Choose 1 to 5 stars for ${label}, in halves.`);
  if (isReviewText(value.text, MAX_TEXT)) review.text = value.text;
  else issue(path + ".text", `${label} needs text of 1 to ${MAX_TEXT} characters.`);
  if (isReviewText(value.name, MAX_NAME)) review.name = value.name;
  else issue(path + ".name", `${label} needs a name of 1 to ${MAX_NAME} characters.`);

  if (Object.hasOwn(value, "photo")) {
    if (isMediaKey(value.photo)) review.photo = value.photo;
    else issue(path + ".photo", `Choose a photo from the media library for ${label}.`);
  }
  for (const key of ["date", "country"] as const) {
    if (!Object.hasOwn(value, key)) continue;
    const entry = value[key];
    const limit = OPTIONAL_TEXT_LIMITS[key];
    if (typeof entry === "string" && [...entry].length <= limit) review[key] = entry;
    else issue(path + "." + key, `Enter the ${key} for ${label} as text of up to ${limit} characters.`);
  }
  if (Object.hasOwn(value, "verified")) {
    if (typeof value.verified === "boolean") review.verified = value.verified;
    else issue(path + ".verified", `Turn the verified tag on or off for ${label}.`);
  }

  // The original cards require a complete row. Field-selected cards can use the available values.
  if (!hasFields && (stars === undefined || !review.text || !review.name)) return;
  return review;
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
    if (!PART_KEYS.has(key)) issue("props." + key, `Reviews has no setting named '${key}'.`);
  }
  if (Object.hasOwn(props, "layout")) {
    const layout = props.layout;
    if (layout === "stack" || layout === "carousel" || layout === "grid") result.layout = layout;
    else issue("props.layout", "Choose Stack, Carousel or Grid for the layout.");
  }
  if (Object.hasOwn(props, "name_place")) {
    const place = props.name_place;
    if (place === "under_text" || place === "above_photo") result.name_place = place;
    else issue("props.name_place", "Place the name under the text or above it with the photo.");
  }
  if (Object.hasOwn(props, "card")) {
    const card = props.card;
    if (card === "plain" || card === "outline" || card === "filled") result.card = card;
    else issue("props.card", "Choose Plain, Outline or Filled for the review cards.");
  }
  if (Object.hasOwn(props, "columns_desktop")) {
    const columns = props.columns_desktop;
    if (columns === 1 || columns === 2 || columns === 3) result.columns_desktop = columns;
    else issue("props.columns_desktop", "Choose 1, 2 or 3 columns on desktop.");
  }
  if (result.layout === "carousel" && isRecord(props.dyn) && Object.hasOwn(props.dyn, "show_as")) {
    const types = showAsOption.forTypes;
    if (types === "*" || types.includes("Reviews")) {
      const options = showAsOption.project(props.dyn.show_as, { type: "Reviews", props });
      if (options?.mode === "slides") result.dyn = { show_as: options };
    }
  }
  if (Object.hasOwn(props, "fields")) {
    const fields = readFields(props.fields, issue);
    if (fields) result.fields = fields;
  }
  if (Object.hasOwn(props, "order")) {
    const order = props.order;
    if (order === "as_listed" || order === "shuffled") result.order = order;
    else issue("props.order", "Choose As listed or Shuffled for each visitor.");
  }
  if (Object.hasOwn(props, "stars_shown")) {
    if (typeof props.stars_shown === "boolean") result.stars_shown = props.stars_shown;
    else issue("props.stars_shown", "Choose Shown or Hidden for the stars.");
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
    const review = readReview(row, index, result.fields !== undefined, issue);
    if (review) result.reviews.push(review);
  }
  return result;
}
