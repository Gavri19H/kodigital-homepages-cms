// G-J5 Rating part: star squares and an optional round avatar. The
// look comes from the theme roles; the operator picks every value.
import { escapeHtml } from "../../../../editor/sanitize";
import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import type { DynComponentDef, DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { parseVarRef, type VarRef } from "../shared/variables";

export const RATING_COLOURS = ["success", "accent"] as const;
export const RATING_SHOWS = ["stars", "stars_avatar", "avatar"] as const;
export const RATING_STARS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

export type RatingAvatar = { letter: string } | { var: VarRef } | { picture: string };
export type RatingProps = {
  stars: number;
  colour: (typeof RATING_COLOURS)[number];
  show: (typeof RATING_SHOWS)[number];
  avatar?: RatingAvatar;
  alignment?: "left" | "centre";
};

export const RATING_DEFAULTS: RatingProps = { stars: 5, colour: "success", show: "stars" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function readAvatar(value: unknown, issues: DynIssue[]): RatingAvatar | undefined {
  const bad = (path: string, message: string) => { issues.push({ path, code: "invalid_rating", message }); return undefined; };
  if (!isRecord(value)) return bad("props.avatar", "Type a letter or pick a variable for the avatar.");
  for (const key of Object.keys(value)) {
    if (key !== "letter" && key !== "var" && key !== "picture") bad(`props.avatar.${key}`, `The avatar has no setting named '${key}'.`);
  }
  if (own(value, "picture")) {
    if (own(value, "letter") || own(value, "var")) {
      return bad("props.avatar", "Choose only one avatar source from letters, a variable or a picture.");
    }
    // Use the ring centre's picked-media rule (visual-model.ts:375–378).
    const picture = value.picture;
    if (typeof picture === "string" && picture.length <= 300 && picture.trim() === picture &&
      !isPendingMediaRef(picture) && !/^[a-z][a-z\d+.-]*:/i.test(picture) && !/[\\?#]/.test(picture) &&
      picture.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..")) {
      return { picture };
    }
    return bad("props.avatar.picture", "Choose the avatar picture from the media library.");
  }
  if (own(value, "letter") === own(value, "var")) return bad("props.avatar", "Type a letter or pick a variable for the avatar, not both.");
  if (own(value, "var")) {
    return parseVarRef(value.var) ? { var: value.var as VarRef } : bad("props.avatar.var", "Pick the avatar variable from the list.");
  }
  const letter = typeof value.letter === "string" ? value.letter.trim() : "";
  return letter !== "" && [...letter].length <= 2
    ? { letter } : bad("props.avatar.letter", "Type one or two letters for the avatar.");
}

function readRating(props: unknown, issues: DynIssue[]): RatingProps {
  const result: RatingProps = { ...RATING_DEFAULTS };
  const bad = (path: string, message: string) => { issues.push({ path, code: "invalid_rating", message }); };
  if (!isRecord(props)) {
    bad("props", "Rating settings must be an object.");
    return result;
  }
  for (const key of Object.keys(props)) {
    if (key !== "dyn" && key !== "stars" && key !== "colour" && key !== "show" && key !== "avatar" && key !== "alignment") {
      bad(`props.${key}`, `The Rating has no setting named '${key}'.`);
    }
  }
  if (own(props, "stars")) {
    const stars = RATING_STARS.find(value => value === props.stars);
    if (stars === undefined) bad("props.stars", "Choose 1 to 5 stars, in halves.");
    else result.stars = stars;
  }
  if (own(props, "colour")) {
    const colour = RATING_COLOURS.find(value => value === props.colour);
    if (colour === undefined) bad("props.colour", "Choose the theme's Success or Accent colour.");
    else result.colour = colour;
  }
  if (own(props, "show")) {
    const show = RATING_SHOWS.find(value => value === props.show);
    if (show === undefined) bad("props.show", "Choose stars, avatar or both.");
    else result.show = show;
  }
  if (own(props, "alignment")) {
    if (props.alignment === "left" || props.alignment === "centre") result.alignment = props.alignment;
    else bad("props.alignment", "Choose Left or Centre for the rating alignment.");
  }
  if (own(props, "avatar") && props.avatar !== undefined) {
    const avatar = readAvatar(props.avatar, issues);
    if (avatar) result.avatar = avatar;
  } else if (result.show !== "stars") {
    bad("props.avatar", "Type a letter or pick a variable for the avatar.");
  }
  return result;
}

export function validateRatingProps(props: unknown): DynIssue[] {
  const issues: DynIssue[] = [];
  readRating(props, issues);
  return issues;
}

export function projectRatingProps(props: unknown): RatingProps {
  return readRating(props, []);
}

// Theme roles with the Studio canvas's chrome tokens as the fallback.
const role = (name: string, token: string) => `var(--lg-dyn-role-${name},var(--lg-${token}))`;
const STAR_PATH = "M7 1L8.8 5.1L13 5.6L9.9 8.4L10.8 12.5L7 10.3L3.2 12.5L4.1 8.4L1 5.6L5.2 5.1L7 1Z";

function square(fill: "full" | "half", colour: string): string {
  const inkRole = colour === role("accent", "accent") ? "accent" : "success";
  const surface = fill === "half" ? `${inkRole}-and-border` : inkRole;
  const ink = `var(--lg-dyn-ink-on-${surface},${role("card_background", "card")})`;
  const half = fill === "half"
    ? `<span style="position:absolute;inset-block:0;inset-inline-start:0;width:50%;background:${colour}"></span>` : "";
  const background = fill === "full" ? colour : role("border", "border");
  return `<span data-lg-rating-star="${fill}" style="position:relative;display:inline-flex;align-items:center;justify-content:center;` +
    `width:1.5em;height:1.5em;border-radius:var(--lg-radius-sm,3px);overflow:hidden;background:${background}">${half}` +
    `<svg width="50%" height="50%" viewBox="0 0 14 14" style="position:relative" aria-hidden="true"><path d="${STAR_PATH}" fill="${ink}"/></svg></span>`;
}

export function avatarLetter(value: unknown): string {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const first = [...text][0];
  return first === undefined ? "" : first.toLocaleUpperCase();
}

export function renderRating(props: RatingProps): string {
  const colour = role(props.colour, props.colour);
  const parts: string[] = [];
  if (props.show !== "stars" && props.avatar) {
    const letter = "letter" in props.avatar ? props.avatar.letter : "";
    const src = "picture" in props.avatar ? mediaUrl(props.avatar.picture) : null;
    const face = src
      ? `<img src="${escapeHtml(src)}" alt="" aria-hidden="true" style="width:100%;height:100%;border-radius:inherit;object-fit:cover">`
      : escapeHtml(letter);
    parts.push(`<span data-lg-rating-avatar aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;` +
      `flex:none;width:2.5em;height:2.5em;border-radius:var(--lg-radius-full,50%);background:var(--lg-dyn-ink-wash,${role("surface_wash", "primary-wash")});` +
      `color:var(--lg-dyn-ink-on-wash,${role("text_primary", "text")});font-weight:700;line-height:1">${face}</span>`);
  }
  if (props.show !== "avatar") {
    const full = Math.floor(props.stars);
    const squares = Array.from({ length: full }, () => square("full", colour));
    if (props.stars > full) squares.push(square("half", colour));
    parts.push(`<span data-lg-rating-stars style="display:inline-flex;gap:2px">${squares.join("")}</span>`);
  }
  const label = props.show === "avatar" ? "" : ` role="img" aria-label="${props.stars} out of 5 stars"`;
  const align = props.alignment ? `;justify-content:${props.alignment === "centre" ? "center" : "flex-start"}` : "";
  return `<div class="lg-dyn-rating"${label} style="display:flex;align-items:center;gap:var(--lg-space-sm,.75rem)${align}">${parts.join("")}</div>`;
}

export const ratingDef: DynComponentDef = {
  lane: "l6",
  type: "Rating",
  catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
  // The client pack only fills an avatar letter picked from a variable.
  packs: ["l1", "l6-rating"],
  validate(node) {
    return validateRatingProps(node.props ?? {});
  },
  project(node) {
    return { props: projectRatingProps(node.props), ...partRule(node) };
  },
  renderServer(node) {
    return renderRating(projectRatingProps(node.props));
  },
};
