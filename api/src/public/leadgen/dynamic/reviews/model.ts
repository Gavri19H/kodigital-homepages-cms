import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { isPendingMediaRef } from "../../../view-models/media-url";
import { showAsOption, type ShowAsOptions } from "../l3/options";
import { RATING_STARS } from "../l6/rating";
import type { DynIssue } from "../registry";

const MAX_REVIEWS = 50;
const MAX_TEXT = 1000;
const MAX_NAME = 80;
const OPTIONAL_TEXT_LIMITS = { date: 40, country: 80 } as const;
const REVIEW_FIELDS = ["stars", "text", "name", "photo_letter", "date", "country", "verified_tag"] as const;
// R6-P11 (keys/r6-p11.ts KR6-P11-01..04): show_at_most, long_text, corners and phone_swipe are absent by default.
const PART_KEYS = new Set(["reviews", "fields", "order", "stars_shown", "layout", "name_place", "card", "columns_desktop", "dyn",
  "show_at_most", "long_text", "corners", "phone_swipe", "star_colour", "star_place", "star_style"]);
// K7a-23: a review's own Show when rule (shared/part-rule.ts shape, checked like a Visual bar's rule).
const ROW_KEYS = new Set(["stars", "text", "name", "photo", "date", "country", "verified", "conditional"]);
export const REVIEW_CORNERS = ["square", "rounded", "pill"] as const;
export const MAX_SHOWN = MAX_REVIEWS;

type ReviewField = (typeof REVIEW_FIELDS)[number];
type ReportIssue = (path: string, message: string) => void;

export type ReviewRule = Record<string, unknown>;

interface Review {
  // Required on save. A stored row can be incomplete when it is read for display.
  stars?: (typeof RATING_STARS)[number];
  text?: string;
  name?: string;
  photo?: string;
  date?: string;
  country?: string;
  verified?: boolean;
  conditional?: ReviewRule;
}

export interface ReviewsProps {
  reviews: Review[];
  fields?: ReviewField[];
  order?: "as_listed" | "shuffled";
  stars_shown?: boolean;
  star_colour?: FunnelColour;
  star_place?: "inline";
  star_style?: "unboxed";
  layout?: "stack" | "carousel" | "grid";
  name_place?: "under_text" | "above_photo";
  card?: "plain" | "outline" | "filled";
  columns_desktop?: 1 | 2 | 3;
  show_at_most?: number;
  long_text?: "more";
  corners?: (typeof REVIEW_CORNERS)[number];
  phone_swipe?: false;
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

// The same rule shapes a Visual bar accepts (l6/visual-model.ts isItemConditional); the section validator then checks
// each field against the section's questions (content-schema.ts ITEM_RULE_KEYS).
export function isReviewRule(value: unknown): value is ReviewRule {
  if (!isRecord(value)) return false;
  if (Array.isArray(value.conditions)) {
    if (value.match !== undefined && value.match !== "all" && value.match !== "any") return false;
    return value.conditions.length > 0 && value.conditions.every(isReviewRule);
  }
  if (typeof value.when !== "string" || !value.when.trim()) return false;
  switch (value.op) {
    case "eq": case "neq": case "gt": case "lt": case "gte": case "lte":
      return Object.hasOwn(value, "value");
    case "range":
      return typeof value.from === "number" && typeof value.to === "number";
    case "in": case "not_in":
      return Array.isArray(value.values);
    default:
      return false;
  }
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
  // A review added and not written yet: it can be saved and draws nothing.
  if (isRecord(value) && value.text === "" && value.name === "") return;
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
  if (Object.hasOwn(value, "conditional")) {
    if (isReviewRule(value.conditional)) review.conditional = value.conditional;
    else issue(path + ".conditional", `Choose a question, a comparison and its value for ${label}'s Show when rule.`);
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
  // R6-P11: show_as reaches Reviews through extendDynOptionGroupTypes (dynamic/r6-p11/index.ts), which also refuses
  // it on a Stack or Grid. Only a carousel uses the authored deck.
  if (result.layout === "carousel" && isRecord(props.dyn) && Object.hasOwn(props.dyn, "show_as")) {
    const options = showAsOption.project(props.dyn.show_as, { type: "Reviews", props });
    if (options?.mode === "slides") result.dyn = { show_as: options };
  }
  if (Object.hasOwn(props, "show_at_most")) {
    const most = props.show_at_most;
    if (typeof most === "number" && Number.isInteger(most) && most >= 1 && most <= MAX_SHOWN) result.show_at_most = most;
    else issue("props.show_at_most", `Show at most must be a whole number of reviews from 1 to ${MAX_SHOWN}.`);
  }
  if (Object.hasOwn(props, "long_text")) {
    if (props.long_text === "more") result.long_text = "more";
    else issue("props.long_text", "Choose Shown in full or Shortened with More for long text.");
  }
  if (Object.hasOwn(props, "corners")) {
    const corners = REVIEW_CORNERS.find(choice => choice === props.corners);
    if (corners) result.corners = corners;
    else issue("props.corners", "Choose Funnel default, Square, Rounded or Pill for the corners.");
  }
  if (Object.hasOwn(props, "phone_swipe")) {
    if (props.phone_swipe === false) result.phone_swipe = false;
    else issue("props.phone_swipe", "Turn swiping on phones on or off.");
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
  if (isFunnelColour(props.star_colour)) result.star_colour = props.star_colour;
  else if (props.star_colour !== undefined) issue("props.star_colour", "Pick a colour for the stars.");
  if (props.star_place === "inline") result.star_place = "inline";
  else if (props.star_place !== undefined) issue("props.star_place", "Choose Separate row or Beside name.");
  if (props.star_style === "unboxed") result.star_style = "unboxed";
  else if (props.star_style !== undefined) issue("props.star_style", "Choose Boxed or Unboxed for the stars.");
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
