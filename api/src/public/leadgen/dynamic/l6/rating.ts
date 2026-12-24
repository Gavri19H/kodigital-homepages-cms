// G-J5 Rating part: star squares and an optional round avatar. The
// look comes from the theme roles; the operator picks every value.
import { escapeHtml } from "../../../../editor/sanitize";
import { isPendingMediaRef, MEDIA_PENDING_REF, mediaUrl } from "../../../view-models/media-url";
import { isFunnelColour, ownColourHex, ownColourInk, type FunnelColour } from "../../designs/colour";
import { buttonIconSvg } from "../l4/icons";
import type { DynComponentDef, DynIssue } from "../registry";
import { partRule } from "../shared/part-rule";
import { parseVarRef, type VarRef } from "../shared/variables";

export const RATING_COLOURS = ["success", "accent"] as const;
export const RATING_SHOWS = ["stars", "stars_avatar", "avatar", "big_score", "laurel", "store_badges"] as const;
export const RATING_STARS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

const STORES = {
  app_store: { name: "App Store", icon: "apple" },
  google_play: { name: "Google Play", icon: "google-play" },
} as const;
type StoreBadge = { store: keyof typeof STORES; score: string };

export type RatingAvatar = { letter: string } | { var: VarRef } | { picture: string };
export type RatingProps = {
  stars: number;
  colour: FunnelColour;
  show: (typeof RATING_SHOWS)[number];
  score?: string;
  store_badges?: StoreBadge[];
  line_under_stars?: string;
  size?: "small" | "medium" | "large";
  avatar?: RatingAvatar;
  alignment?: "left" | "centre";
  stars_fill?: "one_by_one" | "at_once";
  fill_seconds?: number;
  laurel_badge_text?: string;
};

export const RATING_DEFAULTS: RatingProps = { stars: 5, colour: "success", show: "stars" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function showsAvatar(show: RatingProps["show"]): boolean {
  return show === "avatar" || show === "stars_avatar";
}

function readStoreBadges(value: unknown, bad: (path: string, message: string) => void): StoreBadge[] | void {
  const path = "props.store_badges";
  if (!Array.isArray(value) || value.length === 0) return bad(path, "Use one or two rows for the store badges.");
  if (value.length > 2) return bad(path + "[2]", "Remove store badge row 3. There can be at most two badges.");

  const badges: StoreBadge[] = [];
  for (const [index, row] of value.entries()) {
    const rowPath = `${path}[${index}]`;
    const label = `Store badge row ${index + 1}`;
    if (!isRecord(row)) return bad(rowPath, `${label} needs a store and a score.`);
    const extra = Object.keys(row).find(key => key !== "store" && key !== "score");
    if (extra !== undefined) return bad(`${rowPath}.${extra}`, `${label} has no field named '${extra}'.`);
    const { store, score } = row;
    if (store !== "app_store" && store !== "google_play") {
      return bad(rowPath + ".store", `${label} needs a store. Choose App Store or Google Play.`);
    }
    if (badges.some(badge => badge.store === store)) {
      return bad(rowPath + ".store", `${label} repeats ${STORES[store].name}. Use each store only once.`);
    }
    if (typeof score !== "string" || !score.trim() || [...score].length > 8) {
      return bad(rowPath + ".score", `${label} needs a score of 1 to 8 characters.`);
    }
    badges.push({ store, score });
  }
  return badges;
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
    // "A picture" chosen, none picked yet: a missing picture never stops a save. Nothing is drawn for it.
    if (picture === MEDIA_PENDING_REF) return { picture };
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
    if (!["dyn", "stars", "colour", "show", "avatar", "alignment", "stars_fill", "fill_seconds", "laurel_badge_text",
      "score", "store_badges", "line_under_stars", "size"].includes(key)) {
      bad(`props.${key}`, `The Rating has no setting named '${key}'.`);
    }
  }
  if (own(props, "stars")) {
    const stars = RATING_STARS.find(value => value === props.stars);
    if (stars === undefined) bad("props.stars", "Choose 1 to 5 stars, in halves.");
    else result.stars = stars;
  }
  if (own(props, "colour")) {
    if (isFunnelColour(props.colour)) result.colour = props.colour;
    else bad("props.colour", "Choose a colour from the funnel theme.");
  }
  if (own(props, "show")) {
    const show = RATING_SHOWS.find(value => value === props.show);
    if (show === undefined) bad("props.show", "Choose a rating look from the list.");
    else result.show = show;
  }
  if (own(props, "score")) {
    if (typeof props.score === "string" && [...props.score].length <= 12) result.score = props.score;
    else bad("props.score", "Enter a score of up to 12 characters.");
  }
  if (own(props, "store_badges")) {
    const badges = readStoreBadges(props.store_badges, bad);
    if (badges) result.store_badges = badges;
  }
  if (own(props, "line_under_stars")) {
    if (typeof props.line_under_stars === "string" && [...props.line_under_stars].length <= 120) result.line_under_stars = props.line_under_stars;
    else bad("props.line_under_stars", "Enter a line of up to 120 characters.");
  }
  if (own(props, "size")) {
    if (props.size === "small" || props.size === "medium" || props.size === "large") result.size = props.size;
    else bad("props.size", "Choose Small, Medium or Large for the rating size.");
  }
  if (own(props, "alignment")) {
    if (props.alignment === "left" || props.alignment === "centre") result.alignment = props.alignment;
    else bad("props.alignment", "Choose Left or Centre for the rating alignment.");
  }
  if (own(props, "avatar") && props.avatar !== undefined) {
    const avatar = readAvatar(props.avatar, issues);
    if (avatar) result.avatar = avatar;
  } else if (showsAvatar(result.show)) {
    bad("props.avatar", "Type a letter or pick a variable for the avatar.");
  }
  if (own(props, "stars_fill")) {
    if (props.stars_fill === "one_by_one" || props.stars_fill === "at_once") result.stars_fill = props.stars_fill;
    else bad("props.stars_fill", "Choose One by one or At once for the stars.");
  }
  if (own(props, "fill_seconds")) {
    // Same fill-time rule as the Visual (visual-model.ts:269–270).
    const seconds = props.fill_seconds;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0.2 && seconds <= 60) result.fill_seconds = seconds;
    else bad("props.fill_seconds", "Fill time must be between 0.2 and 60 seconds.");
  }
  if (own(props, "laurel_badge_text")) {
    if (typeof props.laurel_badge_text === "string") result.laurel_badge_text = props.laurel_badge_text;
    else bad("props.laurel_badge_text", "Enter text for the laurel badge.");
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

function starColour(name: FunnelColour): string {
  return ownColourHex(name) ?? role(name, name === "accent" || name === "success" ? name : "role-" + name);
}

function square(fill: "full" | "half", inkRole: FunnelColour, animated: boolean): string {
  const colour = starColour(inkRole);
  // The theme publishes a two-surface ink for the original half stars, and an ink for every named role.
  const original = inkRole === "accent" || inkRole === "success";
  const surface = original && fill === "half" ? `${inkRole}-and-border` : inkRole;
  const fallback = original ? role("card_background", "card") : role("text_primary", "role-text_primary");
  const ink = ownColourInk(inkRole) ?? `var(--lg-dyn-ink-on-${surface},${fallback})`;
  const target = fill === "half" ? 50 : 100;
  const marker = animated ? ` data-lg-rating-fill="${target}"` : "";
  const layer = animated || fill === "half"
    ? `<span${marker} style="position:absolute;inset-block:0;inset-inline-start:0;width:${animated ? 0 : target}%;background:${colour}"></span>` : "";
  const background = animated || fill === "half" ? role("border", "border") : colour;
  return `<span data-lg-rating-star="${fill}" style="position:relative;display:inline-flex;align-items:center;justify-content:center;` +
    `width:1.5em;height:1.5em;border-radius:var(--lg-radius-sm,3px);overflow:hidden;background:${background}">${layer}` +
    `<svg width="50%" height="50%" viewBox="0 0 14 14" style="position:relative" aria-hidden="true"><path d="${STAR_PATH}" fill="${ink}"/></svg></span>`;
}

// Reviews can draw the same star path without a tile. Retain fractional scores.
export function unboxedStars(stars: number, colour: FunnelColour): string {
  const shapes = Array.from({ length: Math.ceil(stars) }, (_, i) => {
    const half = i >= Math.floor(stars);
    const path = (fill: string) => `<path d="${STAR_PATH}" fill="${fill}"/>`;
    return `<svg data-lg-rating-star="${half ? "half" : "full"}" aria-hidden="true" width="1em" height="1em" viewBox="0 0 14 14">` +
      (half ? path(role("border", "border")) + '<svg width="7" height="14" overflow="hidden">' : "") +
      path(starColour(colour)) + (half ? "</svg>" : "") + "</svg>";
  });
  return `<span data-lg-rating-stars role="img" aria-label="${stars} out of 5 stars" style="display:inline-flex;flex:none;gap:2px">` +
    shapes.join("") + "</span>";
}

function starSquares(stars: number, colour: FunnelColour, animated: boolean): string {
  const full = Math.floor(stars);
  const squares = Array.from({ length: full }, () => square("full", colour, animated));
  if (stars > full) squares.push(square("half", colour, animated));
  return squares.join("");
}

function storeBadgeList(rows: StoreBadge[], stars: number, colour: FunnelColour, align: string): string {
  const smallStars = '<span data-lg-rating-badge-stars aria-hidden="true" style="display:inline-flex;gap:1px;font-size:.55em">' +
    starSquares(stars, colour, false) + "</span>";
  const card = "box-sizing:border-box;flex:0 1 200px;min-width:0;max-width:100%;padding:.5em .75em;" +
    "display:flex;flex-direction:column;align-items:center;gap:.25em;text-align:center;font-size:.875em;" +
    `border:1px solid ${role("border", "border")};border-radius:var(--lg-radius-sm,3px);` +
    `background:${role("card_background", "card")};color:${role("text_primary", "text")}`;
  const rowStyle = "display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.35em";
  const badges = rows.map(({ store, score }) => {
    const { icon, name } = STORES[store];
    return `<li data-lg-rating-store="${store}" style="${card}"><span style="${rowStyle}">` +
      `<span aria-hidden="true" style="display:inline-flex">${buttonIconSvg(icon)}</span><strong>${name}</strong></span>` +
      `<span style="${rowStyle}"><strong data-lg-rating-badge-score style="white-space:pre-wrap;overflow-wrap:anywhere">` +
      `${escapeHtml(score)}</strong>${smallStars}</span></li>`;
  });
  return `<ul data-lg-rating-store-badges role="list" aria-label="Store ratings" style="display:flex;flex-wrap:wrap;justify-content:${align};` +
    `gap:var(--lg-space-sm,.75rem);width:100%;list-style:none;padding:0;margin:0">${badges.join("")}</ul>`;
}

function laurelBadge(rating: string, colour: string, text?: string): string {
  // Anchor the two halves to the physical edges so the wreath also faces inward in RTL.
  const branch = (side: "left" | "right") =>
    `<svg aria-hidden="true" focusable="false" viewBox="0 0 20 44" width="1.25em" height="2.75em" fill="${colour}" ` +
    `style="position:absolute;${side}:0;top:50%;transform:translateY(-50%)${side === "right" ? " scaleX(-1)" : ""}">` +
    `<path d="M19 41C7 35 2 19 9 4" fill="none" stroke="${colour}" stroke-width="1.2" stroke-linecap="round"/>` +
    '<path d="M8 10Q4 5 10 1Q12 6 8 10ZM6 17Q1 15 1 8Q7 10 6 17ZM6 19Q6 12 13 10Q13 16 6 19Z' +
    'M7 25Q1 24 0 17Q6 19 7 25ZM8 27Q7 20 13 16Q15 23 8 27ZM12 34Q5 34 2 27Q9 27 12 34Z' +
    'M13 35Q10 28 16 23Q18 30 13 35ZM18 40Q10 42 6 35Q13 34 18 40Z"/></svg>';
  const caption = text ? `<span data-lg-rating-laurel-text>${escapeHtml(text)}</span>` : "";
  return '<span data-lg-rating-laurel style="position:relative;display:inline-flex;flex-direction:column;align-items:center;' +
    'justify-content:center;gap:.25em;box-sizing:border-box;max-width:100%;min-height:2.75em;padding-inline:1.5em;' +
    `text-align:center;overflow-wrap:anywhere">${branch("left")}${rating}${caption}${branch("right")}</span>`;
}

export function avatarLetter(value: unknown): string {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const first = [...text][0];
  return first === undefined ? "" : first.toLocaleUpperCase();
}

export function renderRating(props: RatingProps): string {
  const align = props.alignment === "centre" ? "center" : "flex-start";
  const scale = props.size === "small" ? ";font-size:.75em" : props.size === "large" ? ";font-size:1.25em" : "";
  const badges = props.store_badges?.length ? storeBadgeList(props.store_badges, props.stars, props.colour, align) : "";
  if (badges && props.show === "store_badges") {
    return `<div class="lg-dyn-rating" style="display:flex${scale}">${badges}</div>`;
  }
  const scoreFont = props.show === "big_score" ? "font-size:2em;" : "";
  const score = props.show !== "avatar" && props.score?.trim()
    ? `<span data-lg-rating-score style="${scoreFont}font-weight:700;line-height:1;overflow-wrap:anywhere;color:${role("text_primary", "text")}">${escapeHtml(props.score)}</span>` : "";
  const bigScore = props.show === "big_score" && score !== "";
  const line = props.line_under_stars?.trim()
    ? `<span data-lg-rating-line style="overflow-wrap:anywhere;color:${role("text_muted", "role-text_muted")}">${escapeHtml(props.line_under_stars)}</span>` : "";
  const parts: string[] = [];
  if (showsAvatar(props.show) && props.avatar && !("picture" in props.avatar && isPendingMediaRef(props.avatar.picture))) {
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
    const squares = starSquares(props.stars, props.colour, props.stars_fill !== undefined);
    const stars = `<span data-lg-rating-stars style="display:inline-flex;gap:2px">${squares}</span>`;
    if (props.show === "laurel") parts.push(laurelBadge(stars + score, starColour(props.colour), props.laurel_badge_text));
    else if (bigScore) parts.push(score, stars);
    else parts.push(stars, score);
  }
  const accessibleRole = props.show === "laurel" || score || line || badges ? "group" : "img";
  const label = props.show === "avatar" ? "" : ` role="${accessibleRole}" aria-label="${props.stars} out of 5 stars"`;
  const rowStyle = "display:flex;align-items:center;gap:var(--lg-space-sm,.75rem)";
  const layout = bigScore || line || badges
    ? `display:flex;flex-direction:column;align-items:${align};gap:var(--lg-space-xs,.25rem);text-align:${props.alignment === "centre" ? "center" : "start"}`
    : rowStyle + (props.alignment ? `;justify-content:${align}` : "");
  const face = parts.join("");
  const body = (line || badges) && !bigScore ? `<div style="${rowStyle}">${face}</div>` : face;
  return `<div class="lg-dyn-rating"${label} style="${layout}${scale}">${body}${line}${badges}</div>`;
}

export const ratingDef: DynComponentDef = {
  lane: "l6",
  type: "Rating",
  catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: [] },
  // L1 fills picked text values. The Rating pack handles the avatar initial and star motion.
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
