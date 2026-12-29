import { isTextSizePx, TEXT_LINE_HEIGHT_PCT, TEXT_WEIGHTS } from "../../components/typography";
import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { ICON_LIST_ICONS } from "../iconlist/icons";
import { funnelColourCss, isFunnelColour, ownColourHex, ownColourInk, type FunnelColour } from "../../designs/colour";
import { isChoiceType } from "../l2/shared/answer-label";
import type { PublicMediaItem } from "../l2/shared/media-markup";
import { L2_CHOICE_TYPES, type AnswerMediaItem } from "../l2/shared/types";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef, SPAN_TOKEN_RE, type VarSpan } from "../shared/variables";
import type { CompareOptions, CompareRow, LimitOptions } from "./content-types";
import type { CountUpSpeed } from "./client/count-up-core";
export type { CompareOptions, LimitOptions } from "./content-types";

export const L3_TEXT_TYPES = ["TextBlock", "QuestionHeadline", "Subheadline"] as const;
export const L3_IMAGE_TYPES = ["ImageBlock"] as const;
export const L3_CONTAINER_TYPES = ["Stack", "GridContainer", "Columns", "CardPanel"] as const;
export const L3_STICK_TYPES = [...L3_CONTAINER_TYPES, "ContinueButton"] as const;

export type CountUpOptions = { from?: number; seconds?: number; in_turn?: boolean; speed?: CountUpSpeed };
export type HighlightOptions = { word_styles?: { words: string; how: "bold" | "underlined" | "bold_underlined" }[]; words?: string[]; struck?: string[]; colours?: Record<string, FunnelColour> };
export type IconListOptions<Icon = Omit<AnswerMediaItem, "alt">> = {
  colour?: FunnelColour;
  icon_size?: "small" | "medium" | "large";
  icon_gap_px?: number;
  columns_phones?: 1 | 2;
  ticks?: "shown" | "tick_one_one";
  items?: { title: string; line?: string; icon?: Icon }[];
};
export type ClampOptions = { max: number; unit?: "lines" | "characters"; more?: string; less?: string };
export type PublicCountUpOptions = CountUpOptions & { on: true };
export type MediaOptions =
  | { kind: "video"; video: string; loop?: boolean }
  | { kind: "moving"; video?: string; loop?: boolean };
export type ShowAsOptions =
  | {
      mode: "slides";
      nav?: "tabs" | "dots" | "arrows" | "swipe" | "dashes";
      tab_track_colour?: FunnelColour;
      tab_border?: "none";
      fade_rise_px?: number;
      peek?: boolean;
      autoplay_s?: number;
      labels?: string[];
      continue_through?: boolean;
      last_label?: string;
      times?: number[];
      transition?: "fade" | "up" | "across";
      transition_s?: number;
      scroll_s?: number;
      start_s?: number;
      // L6a-27 K6a-22 / K6a-23 / K6a-24: absent = today.
      space_between_slides?: "small" | "medium" | "large";
      dot_tab_colour?: FunnelColour;
      pause_while_touched?: true;
    }
  | {
      mode: "collapsible";
      first_open?: boolean;
      single_open?: boolean;
      open_title?: string;
      open_sign?: "arrow" | "plus_minus";
      opening?: "instant" | "smooth";
      fold_look?: "lines" | "cards" | "plain";
    };
export type StickOptions = {
  to: "top" | "bottom" | "bottom_after_first";
  // L6a-28 K6a-31 / K6a-32 / K6a-33: absent = room is left / Already there / Never (today).
  leave_room?: false; arrives?: "slides"; hide?: "scrolls_end";
};
// T9: where the content sits on the picture (Top unless picked) and what is
// behind it (the dark gradient unless "card": a theme card hugging the content).
export type OverPictureOptions = { picture: "first"; place?: "middle" | "bottom"; backing?: "card" };
// T9 (d): a CardPanel tinted with a picked theme role (light fill, stronger border).
// F4: "solid" fills it with the role itself; absent is today's light tint.
// T12: "text" (Solid only) is the picked "Text colour on the card"; absent is Automatic (the pairing below).
export type CardColourOptions = { colour: FunnelColour; strength?: "solid"; text?: FunnelColour };
export type CornerOptions = { at: (typeof CORNERS)[number] };
export type StepsOptions = { colour?: FunnelColour };
// T5 G11: "Scratch to reveal". The cover is a theme colour or the container's
// first own picture; "popup" is the pop-up section opened when it is revealed.
export type ScratchOptions = {
  cover: FunnelColour | "picture"; cover_pattern?: "stripes" | "plain" | "sparkles" | "ticket";
  text?: string; popup?: string; hint?: true; confetti?: true;
  // L6a-23 K6a-35 / K6a-39: absent = Scratch / the content is simply uncovered.
  how_opens?: "tap_flip" | "tap_open"; gift_appears?: "pops" | "fades";
  // L6a-24 K6a-42: "When revealed" actions, published in run order.
  on_reveal?: RevealAction[];
  // L6a-25 K6a-38 / K6a-40: absent = opens at half (today) / nothing sent.
  reveal_at_percent?: number; saved_as?: string;
  // L6a-26 K6a-34 / K6a-37: absent = all the container's parts / Full width (today).
  under_cover?: "text" | "picture"; size?: "small" | "medium";
};
// K6a-42: a ButtonAction (l4/shared/types.ts) limited to Turn on Continue, Apply a
// price list (then go to a screen) and Go to a screen; "Open a pop-up" stays `popup`.
export type RevealAction =
  | { do: "continue" } | { do: "price_list"; list: string; then_screen?: string } | { do: "go_to"; screen: string };

export const CORNERS = ["top_right", "top_left", "bottom_right", "bottom_left"] as const;
// Picked lists (F6): Studio offers these values only; validation keeps them.
export const SLIDE_TIMES = [0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 15, 20, 30] as const;
export const SLIDE_CHANGE_TIMES = [0.2, 0.3, 0.4, 0.5, 0.7, 1] as const;
export const SCROLL_TIMES = [10, 15, 20, 25, 30, 36, 45, 60, 90] as const;
// R5: wait before the first slide shows (live screen 36 waits 0.4 s).
export const SLIDE_START_TIMES = [0.2, 0.4, 0.6, 0.8, 1, 1.5, 2, 3, 5] as const;
// R5 N-12: chips per side over a Compare picture (live screen 29 shows three).
export const COMPARE_CHIPS = 3;

type Fields = Record<string, unknown>;
type Report = (path: string, message: string) => void;

function isRecord(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkKeys(fields: Fields, allowed: readonly string[], report: Report): void {
  for (const key of Object.keys(fields)) {
    if (!allowed.includes(key)) report(key, `Remove the unrecognized field '${key}'.`);
  }
}

type L3Pack =
  | "l3" | "l3-containers" | "l3-fold" | "l3-layout" | "l3-stick" | "l3-picture" | "l3-place" | "l3-compare" | "l3-scratch";

// Save and projection read the same fields. Old or malformed stored data can
// publish only the fields the reader accepts, even if it bypassed the save gate.
function optionGroup<T extends object>(
  key: string, pack: L3Pack | readonly L3Pack[] | null, forTypes: DynOptionGroupDef["forTypes"], keys: readonly string[],
  read: (fields: Fields, report: Report, node: Fields) => T | undefined,
  control = key.replace(/_/g, " "),
) {
  return {
    lane: "l3", key, forTypes, packs: pack === null ? [] : typeof pack === "string" ? [pack] : [...pack],
    validate(value, node) {
      const issues: DynIssue[] = [];
      const report: Report = (path, message) => issues.push({ path, code: "invalid_l3_option", message });
      if (isRecord(value)) {
        checkKeys(value, keys, report);
        read(value, report, node);
      } else {
        report("", `Choose settings for ${control}.`);
      }
      return issues;
    },
    project(value, node) {
      return isRecord(value) ? read(value, () => {}, node) : undefined;
    },
  } satisfies DynOptionGroupDef;
}

function numberField(fields: Fields, key: string, valid: (n: number) => boolean, message: string, report: Report) {
  const n = fields[key];
  if (n === undefined) return undefined;
  if (typeof n === "number" && valid(n)) return n;
  report(key, message);
  return undefined;
}

const fieldNames = {
  loop: "Play in a loop", nav: "Slide navigation", peek: "Next slide peeks in", autoplay_s: "Auto-play time",
  labels: "Slide labels", continue_through: "Continue goes through the slides first",
  last_label: "Continue label on the last slide", ranked: "Ranked list", colour_by_position: "Colour by position",
  bar_behind_label: "Bar behind each label",
  first_open: "First item starts open", single_open: "Only one open at a time",
  open_sign: "Open sign", opening: "Opening", fold_look: "Look",
  in_turn: "Numbers count one after another", times: "Time on each slide", transition: "Slide change",
  transition_s: "Slide change time", scroll_s: "Continuous scroll", open_title: "Title while open",
  tab_track_colour: "Tab track colour", tab_border: "Tab track border", fade_rise_px: "Fade rise",
  space_between_slides: "Space between slides", dot_tab_colour: "Dot and tab colour", pause_while_touched: "Pause while touched",
  leave_room: "Leave room so nothing is covered",
  start_s: "Wait before the first slide", gradient: "Dark gradient behind the text",
  hint: "Show a hand hint", confetti: "Celebrate on reveal: confetti",
};

function booleanField(fields: Fields, key: keyof typeof fieldNames, report: Report): boolean | undefined {
  const value = fields[key];
  if (value === undefined || typeof value === "boolean") return value;
  report(key, `Choose on or off for '${fieldNames[key]}'.`);
  return undefined;
}

export const countUpOption = optionGroup<PublicCountUpOptions>(
  "count_up", "l3", [...L3_TEXT_TYPES, "Visual", "Rating", "BigNumber"], ["from", "seconds", "in_turn", "speed"],
  (fields, report) => {
    const from = numberField(fields, "from", Number.isFinite, "Enter a number for Count up from.", report);
    const seconds = numberField(fields, "seconds", n => n >= 0.3 && n <= 10,
      "Count up time must be between 0.3 and 10 seconds.", report);
    const inTurn = booleanField(fields, "in_turn", report);
    const { speed } = fields;
    const validSpeed = speed === "steady" || speed === "slows_end";
    if (speed !== undefined && !validSpeed) report("speed", "For Speed, choose Steady or Slows at the end.");
    const hasValidField = from !== undefined || seconds !== undefined || inTurn !== undefined || validSpeed;
    if (!hasValidField && Object.keys(fields).length > 0) return undefined;

    // An authored {} switches count-up on. The public config omits empty objects.
    const projected: PublicCountUpOptions = { on: true };
    if (from !== undefined && from !== 0) projected.from = from;
    if (seconds !== undefined && seconds !== 1.5) projected.seconds = seconds;
    if (inTurn) projected.in_turn = true;
    if (speed === "steady") projected.speed = speed;
    return projected;
  },
);

function isMediaKey(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() !== value || isPendingMediaRef(value)) return false;
  // The media picker saves the storage key. The renderer supplies the /media/ URL.
  return !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value)
    && value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

export const mediaOption = optionGroup<MediaOptions>(
  "media", "l3", L3_IMAGE_TYPES, ["kind", "video", "loop"], (fields, report, node) => {
    const { kind, video } = fields;
    const autoLogo = isRecord(node.props) && node.props.source === "auto_logo";
    if (autoLogo) report("kind", "Choose a picture as the image source before changing the media kind.");
    if (kind !== "moving" && kind !== "video") report("kind", "Choose Video or Moving picture for the media kind.");
    const file = isMediaKey(video) ? video : undefined;
    if (file === undefined && (kind === "video" || (video !== undefined && video !== ""))) {
      report("video", "Choose a video file.");
    } else if (kind === "video" && file !== undefined && !/\.(?:mp4|webm|mov)$/i.test(file)) {
      // At save we have the storage key. Published clips can predate this extension check.
      report("video", "Choose an MP4, WebM, or MOV video file.");
    }
    const loop = booleanField(fields, "loop", report);
    if (autoLogo) return undefined;
    let projected: MediaOptions;
    if (kind === "video" && file !== undefined) projected = { kind, video: file };
    else if (kind === "moving") {
      projected = { kind };
      if (file !== undefined) projected.video = file;
    } else return undefined;
    if (loop === false) projected.loop = false;
    return projected;
  },
);

const compareTexts = ["left_caption", "left_label", "right_caption", "right_label"] as const;
const compareChips = ["left_chips", "right_chips"] as const;

// R5 N-12: each side's chips are short texts (with variables) in a row at the
// bottom of that side, in order.
function compareChipList(value: unknown, key: (typeof compareChips)[number], used: Set<string>, report: Report) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > COMPARE_CHIPS
    || !value.every(text => typeof text === "string" && text.trim() !== "" && text.length <= 40)) {
    report(key, `Add up to ${COMPARE_CHIPS} chips of up to 40 characters on each side.`);
    return undefined;
  }
  for (const text of value as string[]) for (const match of text.matchAll(SPAN_TOKEN_RE)) used.add(match[1]!);
  return value.length ? [...value as string[]] : undefined;
}

const maxCompareRows = 12;
const levelOrSpan = new RegExp(`^(?:[0-5]|${SPAN_TOKEN_RE.source})$`);

function compareRows(value: unknown, spans: unknown, used: Set<string>, report: Report): CompareRow[] | undefined {
  if (value === undefined) return undefined;
  const control = "Rows under the pictures";
  if (!Array.isArray(value) || value.length > maxCompareRows) {
    report("rows_under_pictures", `Add up to ${maxCompareRows} rows in ${control}.`);
    return undefined;
  }
  const rows: CompareRow[] = [];
  for (const [index, row] of value.entries()) {
    const path = `rows_under_pictures[${index}]`;
    if (!isRecord(row)) {
      report(path, `Enter a row for ${control}.`);
      continue;
    }
    checkKeys(row, ["label", "left", "right", "shown_as"], key =>
      report(`${path}.${key}`, `Use only Label, Left, Right and Shown as in ${control}.`));
    const { label, shown_as } = row;
    if (typeof label !== "string" || label.length > 120) {
      report(`${path}.label`, `Enter up to 120 characters for Label in ${control}.`);
      continue;
    }
    if (shown_as !== "text" && shown_as !== "level_bars") {
      report(`${path}.shown_as`, `Choose Text or Level bars for Shown as in ${control}.`);
      continue;
    }
    const tokens = new Set<string>();
    function cell(side: "left" | "right"): string | number | undefined {
      const entry = row[side];
      const column = side === "left" ? "Left" : "Right";
      if (shown_as === "level_bars") {
        if (typeof entry === "number" && Number.isInteger(entry) && entry >= 0 && entry <= 5) return entry;
        if (typeof entry !== "string" || !levelOrSpan.test(entry.trim())) {
          report(`${path}.${side}`, `For ${column} in ${control}, enter a whole number from 0 to 5 or pick one variable.`);
          return undefined;
        }
      }
      if (typeof entry !== "string" || entry.length > 120) {
        report(`${path}.${side}`, `Enter up to 120 characters for ${column} in ${control}.`);
        return undefined;
      }
      for (const match of entry.matchAll(SPAN_TOKEN_RE)) {
        const key = match[1]!;
        if (!isRecord(spans) || !Object.hasOwn(spans, key)) {
          report(`${path}.${side}`, `Pick the variable for ${column} in ${control}.`);
          return undefined;
        }
        tokens.add(key);
      }
      return entry;
    }
    const left = cell("left");
    const right = cell("right");
    if (left === undefined || right === undefined) continue;
    rows.push({ label, left, right, shown_as });
    for (const token of tokens) used.add(token);
  }
  return rows.length ? rows : undefined;
}

function compareSpans(value: unknown, used: Set<string>, report: Report, hasRows: boolean): Record<string, VarSpan> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    report("spans", hasRows ? "Choose variables for the compare text and Rows under the pictures."
      : "Choose variables for the compare captions and labels.");
    return undefined;
  }
  const entries: [string, VarSpan][] = [];
  for (const [key, span] of Object.entries(value)) {
    const path = `spans.${key}`;
    if (!used.has(key)) {
      const where = hasRows ? "a compare caption, label, chip or Rows under the pictures" : "a compare caption or label";
      report(path, `The variable '${key}' must appear in ${where}.`);
      continue;
    }
    if (!isRecord(span)) {
      report(path, `Choose a variable for '${key}'.`);
      continue;
    }
    checkKeys(span, ["var", "format"], (field, message) => report(`${path}.${field}`, message));
    const ref = span.var;
    if (typeof ref !== "string" || !parseVarRef(ref)) {
      report(`${path}.var`, `Choose a variable for '${key}'.`);
      continue;
    }
    const projected: VarSpan = { var: ref };
    if (typeof span.format === "string") projected.format = span.format;
    else if (span.format !== undefined) report(`${path}.format`, `The format for '${key}' must be text.`);
    entries.push([key, projected]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

const compareSettings = optionGroup<CompareOptions>(
  "compare", "l3-compare", L3_IMAGE_TYPES,
  ["right", ...compareTexts, ...compareChips, "gradient", "spans", "start", "rows_under_pictures", "shape", "handle_colour", "handle_hint", "look",
    "height_px", "label_size_px", "label_weight", "caption_size_px", "caption_weight", "overlay_colour", "chip_position"],
  (fields, report, node) => {
    const look = fields.look === "slider" || fields.look === "side_by_side" ? fields.look : undefined;
    if (fields.look !== undefined && look === undefined) report("look", "For Look, choose Drag handle or Side by side.");
    const props = isRecord(node.props) ? node.props : {};
    const media = isRecord(props.dyn) ? props.dyn.media : undefined;
    if (isRecord(media) && media.kind === "video") {
      report("", "Compare needs two pictures. Change the video to a picture to use Compare.");
      return undefined;
    }
    if (props.source === "auto_logo") {
      report("", "Choose a picture as the image source before using Compare.");
      return undefined;
    }
    // An upload keeps the ending of the file it came from, which may be .jfif or none: refuse the library's videos and fonts.
    if (!isMediaKey(fields.right) || /\.(?:mp4|m4v|webm|mov|woff2?)$/i.test(fields.right)) {
      report("right", "Choose the right picture for Compare.");
      return undefined;
    }
    const projected: CompareOptions = { right: fields.right };
    if (look !== undefined) projected.look = look;
    const height = numberField(fields, "height_px", n => Number.isInteger(n) && n >= 1 && n <= 2000,
      "Choose a height from 1 to 2000 pixels.", report);
    if (height !== undefined) projected.height_px = height;
    for (const key of ["label_size_px", "caption_size_px"] as const) {
      const px = numberField(fields, key, isTextSizePx, "Choose a text size from 8 to 144 pixels.", report);
      if (px !== undefined) projected[key] = px;
    }
    for (const key of ["label_weight", "caption_weight"] as const) {
      const name = fields[key];
      if (typeof name === "string" && Object.hasOwn(TEXT_WEIGHTS, name)) projected[key] = name as keyof typeof TEXT_WEIGHTS;
      else if (name !== undefined) report(key, "Choose a listed weight.");
    }
    if (isFunnelColour(fields.overlay_colour)) projected.overlay_colour = fields.overlay_colour;
    else if (fields.overlay_colour !== undefined) report("overlay_colour", "Choose a colour for the overlay.");
    if (fields.chip_position === "bottom") projected.chip_position = "bottom";
    else if (fields.chip_position !== undefined) report("chip_position", "Choose Each side or Bottom row.");
    const used = new Set<string>();
    for (const key of compareTexts) {
      const text = fields[key];
      if (text === undefined || text === "") continue;
      if (typeof text !== "string" || text.length > 120) {
        report(key, `The ${key.replace("_", " ")} must be text of up to 120 characters.`);
        continue;
      }
      projected[key] = text;
      for (const match of text.matchAll(SPAN_TOKEN_RE)) used.add(match[1]!);
    }
    for (const key of compareChips) {
      const chips = compareChipList(fields[key], key, used, report);
      if (chips) projected[key] = chips;
    }
    if (booleanField(fields, "gradient", report)) projected.gradient = true;
    const rows = compareRows(fields.rows_under_pictures, fields.spans, used, report);
    if (rows) projected.rows_under_pictures = rows;
    const spans = compareSpans(fields.spans, used, report, fields.rows_under_pictures !== undefined);
    if (spans) projected.spans = spans;
    const start = numberField(fields, "start", n => Number.isInteger(n) && n >= 5 && n <= 95,
      "The handle start must be a whole percentage from 5 to 95.", report);
    if (start !== undefined && start !== 50) projected.start = start;
    const { shape, handle_colour, handle_hint } = fields;
    if (shape === "square" || shape === "4_3" || shape === "tall_3_4") projected.shape = shape;
    else if (shape !== undefined) report("shape", "Choose Square, 4:3 or Tall 3:4 for Shape.");
    if (isFunnelColour(handle_colour)) projected.handle_colour = handle_colour;
    else if (handle_colour !== undefined) report("handle_colour", "Pick a theme colour for Handle colour.");
    if (handle_hint === "none" || handle_hint === "slides_once_show_moves" || handle_hint === "wiggles_until_first_touch") {
      projected.handle_hint = handle_hint;
    } else if (handle_hint !== undefined) {
      report("handle_hint", "For Handle hint, choose None, Slides once to show it moves, or Wiggles until first touch.");
    }
    return projected;
  },
);
export const compareOption = {
  ...compareSettings,
  serverAttrs(value: unknown, node: Fields): Record<string, string> {
    const options = compareSettings.project(value, node);
    if (!options) return {};
    const css: string[] = [];
    if (options.height_px) css.push("--lg-compare-height:" + options.height_px + "px");
    if (options.overlay_colour) css.push("--lg-compare-colour:" + funnelColourCss(options.overlay_colour));
    for (const key of ["label", "caption"] as const) {
      const px = options[`${key}_size_px`], weight = options[`${key}_weight`];
      if (px) css.push("--lg-compare-" + key + "-size:" + px + "px");
      if (weight) css.push("--lg-compare-" + key + "-weight:" + TEXT_WEIGHTS[weight]);
    }
    if (!css.length && !options.chip_position) return {};
    return { "data-lg-compare-custom": "", ...(css.length && { style: css.join(";") }) };
  },
  valuePacks(value: unknown) {
    return isRecord(value) && isRecord(value.spans) && Object.values(value.spans).some(span => isRecord(span) && !!span.format)
      ? ["l1"] : [];
  },
} satisfies DynOptionGroupDef;

const slideFields = [
  "nav", "peek", "autoplay_s", "labels", "continue_through", "last_label", "times", "transition", "transition_s", "scroll_s",
  "tab_track_colour", "tab_border", "fade_rise_px", "start_s", "space_between_slides", "dot_tab_colour", "pause_while_touched",
] as const;
const collapsibleFields = ["first_open", "single_open", "open_title", "open_sign", "opening", "fold_look"] as const;
// Continuous scroll moves on its own; the one-at-a-time settings do not apply.
const stepSlideFields = slideFields.filter(key => key !== "scroll_s");

function slideLabels(value: unknown, report: Report): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 12) {
    report("labels", "Add up to 12 slide labels.");
    return undefined;
  }
  const labels: string[] = [];
  for (const [index, label] of value.entries()) {
    if (typeof label !== "string" || label.length > 40) {
      report(`labels[${index}]`, `Slide label ${index + 1} must be text of up to 40 characters.`);
    } else labels.push(label);
  }
  // Positions identify slides. Omitting a bad label must never shift the rest.
  return labels.length > 0 && labels.length === value.length ? labels : undefined;
}

// R3 N-5: one picked display time per slide, in slide order; 0 keeps the
// container's Auto-play time for that slide.
function slideTimes(value: unknown, report: Report): number[] | undefined {
  if (value === undefined) return undefined;
  const picked: readonly number[] = SLIDE_TIMES;
  if (!Array.isArray(value) || value.length > 50 || !value.every(n => n === 0 || picked.includes(n))) {
    report("times", "Pick a time for each slide from the list.");
    return undefined;
  }
  return value.some(n => n !== 0) ? [...value as number[]] : undefined;
}

function pickedNumber(fields: Fields, key: "transition_s" | "scroll_s" | "start_s", list: readonly number[], report: Report) {
  return numberField(fields, key, n => list.includes(n), `Pick a value for '${fieldNames[key]}' from the list.`, report);
}

export const showAsOption = optionGroup<ShowAsOptions>(
  "show_as", ["l3-containers", "l3-fold"], [...L3_CONTAINER_TYPES, "Story"], ["mode", ...slideFields, ...collapsibleFields], (fields, report, node) => {
    const { mode } = fields;
    if (mode !== "slides" && mode !== "collapsible") {
      report("mode", "Choose Slides or Collapsible for the display mode.");
      return undefined;
    }
    const allowedMode = mode === "slides" ? "collapsible" : "slides";
    for (const key of mode === "slides" ? collapsibleFields : slideFields) {
      if (Object.hasOwn(fields, key)) report(key, `Use '${fieldNames[key]}' only in ${allowedMode} mode.`);
    }
    if (mode === "collapsible") {
      const projected: ShowAsOptions = { mode };
      if (booleanField(fields, "first_open", report)) projected.first_open = true;
      if (booleanField(fields, "single_open", report)) projected.single_open = true;
      const title = fields.open_title;
      if (typeof title === "string" && title.trim() !== "" && title.length <= 80) projected.open_title = title;
      else if (title !== undefined && title !== "") report("open_title", "Use up to 80 characters for the title while open.");
      const { open_sign, opening, fold_look } = fields;
      if (open_sign === "arrow" || open_sign === "plus_minus") projected.open_sign = open_sign;
      else if (open_sign !== undefined) report("open_sign", "For Open sign, choose Arrow or Plus / minus.");
      if (opening === "instant" || opening === "smooth") projected.opening = opening;
      else if (opening !== undefined) report("opening", "For Opening, choose Instant or Smooth.");
      if (fold_look === "lines" || fold_look === "cards" || fold_look === "plain") projected.fold_look = fold_look;
      else if (fold_look !== undefined) report("fold_look", "For Look, choose Lines between, Cards or Plain.");
      return projected;
    }
    const projected: ShowAsOptions = { mode };
    const scroll = pickedNumber(fields, "scroll_s", SCROLL_TIMES, report);
    if (scroll !== undefined) {
      for (const key of stepSlideFields) {
        if (Object.hasOwn(fields, key)) report(key, `Continuous scroll moves on its own. Remove '${fieldNames[key]}'.`);
      }
      projected.scroll_s = scroll;
      return projected;
    }
    const times = slideTimes(fields.times, report);
    if (times) projected.times = times;
    const { transition } = fields;
    // L6a-27 K6a-25: "across" (Slide across) is a value of today's Slide change.
    if (transition === "fade" || transition === "up" || transition === "across") {
      projected.transition = transition;
      const seconds = pickedNumber(fields, "transition_s", SLIDE_CHANGE_TIMES, report);
      if (seconds !== undefined) projected.transition_s = seconds;
    } else {
      if (transition !== undefined) report("transition", "Choose Fade, Slide across or Leave upward for the slide change.");
      if (fields.transition_s !== undefined) report("transition_s", "Choose a slide change before its time.");
    }
    const rise = numberField(fields, "fade_rise_px", n => Number.isInteger(n) && n >= 0 && n <= 200,
      "Choose a rise from 0 to 200 pixels.", report);
    if (rise !== undefined && transition === "fade") projected.fade_rise_px = rise;
    if (isFunnelColour(fields.tab_track_colour)) projected.tab_track_colour = fields.tab_track_colour;
    else if (fields.tab_track_colour !== undefined) report("tab_track_colour", "Choose a tab track colour.");
    if (fields.tab_border === "none") projected.tab_border = "none";
    else if (fields.tab_border !== undefined) report("tab_border", "Choose Theme or None for the tab track border.");
    const nav = fields.nav;
    if (nav === "dashes" || nav === "tabs" || nav === "arrows" || nav === "swipe") projected.nav = nav;
    else if (nav !== undefined && nav !== "dots") report("nav", "Choose tabs, dots, progress dashes, arrows or swipe for slide navigation.");
    if (booleanField(fields, "peek", report)) projected.peek = true;
    if (booleanField(fields, "continue_through", report)) projected.continue_through = true;
    if (fields.last_label !== undefined && fields.last_label !== "") {
      if (typeof fields.last_label === "string" && fields.last_label.length <= 80) projected.last_label = fields.last_label;
      else report("last_label", "Use up to 80 characters for the last slide label.");
    }
    const seconds = numberField(fields, "autoplay_s", n => n === 0 || (n >= 1 && n <= 30),
      "Auto-play time must be zero or between 1 and 30 seconds.", report);
    if (seconds !== undefined && seconds !== 0) projected.autoplay_s = seconds;
    const labels = slideLabels(fields.labels, report);
    if (labels) projected.labels = labels;
    // R5: nothing shows for the picked wait, then the first slide comes in.
    // Reviews can reveal the whole peeking row before their first timed move.
    const start = pickedNumber(fields, "start_s", SLIDE_START_TIMES, report);
    if (start !== undefined) {
      if (projected.peek && node.type !== "Reviews") report("start_s", "Remove the wait before the first slide when the next slide peeks in.");
      else projected.start_s = start;
    }
    // L6a-27 K6a-22: Small / Medium / Large map to the theme's spacing steps.
    const { space_between_slides: space, dot_tab_colour: colour } = fields;
    if (space === "small" || space === "medium" || space === "large") projected.space_between_slides = space;
    else if (space !== undefined) report("space_between_slides", "Choose Small, Medium or Large for the space between slides.");
    // K6a-23: one of the theme colours, never a free colour.
    if (isFunnelColour(colour)) projected.dot_tab_colour = colour;
    else if (colour !== undefined) report("dot_tab_colour", "Pick a theme colour for the dots and tabs.");
    // K6a-24: one "Pause while touched" (shared with Reviews and Story: slides-core.ts pausesWhileTouched).
    if (booleanField(fields, "pause_while_touched", report)) projected.pause_while_touched = true;
    return projected;
  },
);

// Keys are the IDs of the container's own items; values are picked options.
function tapRows(value: unknown, node: Fields, report: Report): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  const items = new Set((Array.isArray(node.children) ? node.children : [])
    .map(child => isRecord(child) ? child.question_id : undefined).filter(id => typeof id === "string"));
  const entries = isRecord(value) ? Object.entries(value) : [];
  if (!isRecord(value) || !entries.every(([id, option]) => items.has(id) && typeof option === "string"
    && option !== "" && option.length <= 200)) {
    report("tap_rows", "Pick an option of the tap-order answer for each item that shows only when it is tapped.");
    return undefined;
  }
  return entries.length ? Object.fromEntries(entries) as Record<string, string> : undefined;
}

const containerLimitFields = ["max", "min", "ranked", "colour_by_position", "rank_colours", "bar_behind_label", "tap_order", "tap_rows"];

export const limitOption = optionGroup<LimitOptions>(
  "limit", "l3-layout", [...L3_CONTAINER_TYPES, ...L2_CHOICE_TYPES], ["reveal", "gap_s", ...containerLimitFields],
  (fields, report, node) => {
    const answers = isChoiceType(node.type);
    if (answers) {
      for (const key of containerLimitFields) {
        if (Object.hasOwn(fields, key)) report(key, "On answers, only how they come in and the gap can be set.");
      }
      if (Object.values(fields).every(value => value === undefined)) report("reveal", "Choose One by one to reveal answers.");
      // Project only reveal settings even when an old entry bypassed validation.
      fields = { reveal: fields.reveal, gap_s: fields.gap_s };
    }
    const max = numberField(fields, "max", n => Number.isInteger(n) && n >= 1 && n <= 50,
      "The maximum must be a whole number from 1 to 50.", report);
    const min = numberField(fields, "min", n => Number.isInteger(n) && n >= 1 && n <= (max ?? 50),
      "Choose a minimum from 1 to 50, up to the maximum.", report);
    const projected: LimitOptions = {};
    if (fields.reveal === "one_by_one") {
      projected.reveal = "one_by_one";
    }
    if (max !== undefined) projected.max = max;
    if (min !== undefined) projected.min = min;
    if (booleanField(fields, "ranked", report)) projected.ranked = true;
    if (booleanField(fields, "colour_by_position", report)) {
      if (projected.ranked) projected.colour_by_position = true;
      else report("colour_by_position", "Choose Ranked list to colour the items by position.");
    }
    if (fields.rank_colours !== undefined) {
      const palette = fields.rank_colours;
      if (!projected.ranked || !isRecord(palette)) report("rank_colours", "Choose colours for a ranked list.");
      else for (const [key, colour] of Object.entries(palette)) {
        if (!/^p[1-5]$/.test(key) || !isFunnelColour(colour)) report("rank_colours." + key, "Choose a colour for ranks 1 to 5.");
        else if (projected.colour_by_position) (projected.rank_colours ??= {})[key] = colour;
      }
    }
    if (booleanField(fields, "bar_behind_label", report)) {
      if (projected.ranked) projected.bar_behind_label = true;
      else report("bar_behind_label", "Choose Ranked list to draw bars behind the labels.");
    }
    // R5 N-2 (b): order by the tap order of a picked multi-choice answer.
    const tap = fields.tap_order;
    if (tap !== undefined) {
      if (parseVarRef(tap)?.kind !== "answer") report("tap_order", "Pick the multi-choice answer whose tap order orders the items.");
      else if (!projected.ranked) report("tap_order", "Choose Ranked list to order the items by tap order.");
      else projected.tap_order = tap as string;
    }
    // R8 MAJOR-4: an item shows only when a picked option of the tap-order
    // answer is tapped (item part ID -> option value). Unlinked items always show.
    const rows = tapRows(fields.tap_rows, node, report);
    if (rows) {
      if (projected.tap_order) projected.tap_rows = rows;
      else report("tap_rows", "Pick the multi-choice answer for tap order before linking items to its options.");
    }
    if (projected.reveal) {
      const gap = numberField(fields, "gap_s", n => n >= 0.1 && n <= 5,
        "The gap between items must be between 0.1 and 5 seconds.", report);
      if (gap !== undefined && gap !== 0.4) projected.gap_s = gap;
    } else {
      if (fields.reveal !== undefined) report("reveal", "Choose One by one to reveal items.");
      if (fields.gap_s !== undefined) report("gap_s", "Choose One by one to set the gap between items.");
    }
    if (!answers && ["max", "min", "reveal", "ranked"].every(key => fields[key] === undefined)) {
      report("max", "Set a maximum or choose how to reveal items.");
    }
    return Object.keys(projected).length ? projected : undefined;
  },
);

const stickSettings = optionGroup<StickOptions>(
  // The classic three-position picker uses L3_STICK_TYPES. Legal's Position only offers the bottom edge.
  // L6a-37 (gap L1-G4-17): a Timer stores it itself (part-timer › Position); not added to
  // L3_STICK_TYPES, so the flag-off Studio's stick group keeps today's part list.
  "stick", "l3-stick", [...L3_STICK_TYPES, "LegalNote", "Timer"], ["to", "leave_room", "arrives", "hide"], (fields, report, node) => {
    const { to, arrives, hide } = fields;
    // L6a-28: the sticky area's room, arrival and hiding; only values other than today's are published.
    const room = booleanField(fields, "leave_room", report);
    if (arrives !== undefined && arrives !== "slides" && arrives !== "already_there") {
      report("arrives", "Choose Already there or Slides in for how it arrives.");
    }
    if (hide !== undefined && hide !== "scrolls_end" && hide !== "never") {
      report("hide", "Choose Never or The visitor scrolls to the end for when it hides.");
    }
    const more: Omit<StickOptions, "to"> = {
      ...(room === false && { leave_room: false as const }),
      ...(arrives === "slides" && { arrives }),
      ...(hide === "scrolls_end" && { hide }),
    };
    if (node.type === "LegalNote" && to !== "bottom") {
      report("to", "Place the Legal line after the parts or at the bottom of the screen.");
      return undefined;
    }
    if (to === "top" || to === "bottom" || to === "bottom_after_first") return { to, ...more };
    report("to", "Choose the top or bottom edge to stick to.");
    return undefined;
  },
);

export const stickOption = {
  ...stickSettings,
  serverAttrs(value, node, classicStudio): Record<string, string> {
    // A bottom button must already be at the viewport edge while its pack loads.
    if (classicStudio || node.type !== "ContinueButton") return {};
    const edge = stickSettings.project(value, node)?.to;
    return edge === "bottom" || edge === "bottom_after_first" ? { "data-lg-pin": edge } : {};
  },
} satisfies DynOptionGroupDef;

const pullUp = optionGroup<{ step: "sm" | "md" | "lg" }>(
  "pull_up", null, L3_CONTAINER_TYPES, ["step"], ({ step }, report) => {
    if (step === "sm" || step === "md" || step === "lg") return { step };
    report("step", "Choose a spacing step.");
    return undefined;
  },
);
const pullUpOption: DynOptionGroupDef = {
  ...pullUp,
  serverAttrs(value, node): Record<string, string> {
    const options = pullUp.project(value, node);
    return options ? { style: `position:relative;z-index:1;margin-block-start:calc(-1 * var(--lg-space-${options.step}))!important` } : {};
  },
};

const spaceControl = "Space above and below (overrides the section gap)";
const partSpaces = {
  none: "0px",
  xs: "var(--lg-space-xs)",
  s: "var(--lg-space-sm)",
  m: "var(--lg-space-md)",
  l: "var(--lg-space-lg)",
  xl: "var(--lg-space-xl)",
};
// The server owns the part's initial margins. The placement pack can also
// reach a row wrapper, the facing margin of a sibling, and a container gutter.
const spacing = optionGroup<{ space_above_below: keyof typeof partSpaces }>(
  "spacing", "l3-place", "*", ["space_above_below"], ({ space_above_below }, report) => {
    if (typeof space_above_below === "string" && Object.hasOwn(partSpaces, space_above_below)) {
      return { space_above_below: space_above_below as keyof typeof partSpaces };
    }
    if (space_above_below !== undefined) {
      report("space_above_below", `For ${spaceControl}, choose Section gap, None, Extra small, Small, Medium, Large or Extra large.`);
    }
    return undefined;
  }, spaceControl,
);
const spacingOption: DynOptionGroupDef = {
  ...spacing,
  serverAttrs(value, node): Record<string, string> {
    const options = spacing.project(value, node);
    if (!options) return {};
    const length = partSpaces[options.space_above_below];
    return { "data-lg-part-space": length, style: `margin-block:${length}!important` };
  },
};

type DividerLook = {
  word_middle_line?: string;
  line?: "thin" | "thick" | "dashed";
  line_width?: "full" | "short_centred";
  line_colour?: FunnelColour;
};
const dividerControls = {
  word_middle_line: "Word in the middle of the line", line: "Line", line_width: "Line width", line_colour: "Line colour",
} satisfies Record<keyof DividerLook, string>;
const maxDividerWord = 40;

const dividerLook = optionGroup<DividerLook>(
  "divider_look", "l3", ["Spacer"], Object.keys(dividerControls), (fields, report, node) => {
    const { word_middle_line, line, line_width, line_colour } = fields;
    const word = typeof word_middle_line === "string" ? word_middle_line.trim() : word_middle_line;
    if (!isRecord(node.props) || node.props.variant !== "line") {
      for (const [key, label] of Object.entries(dividerControls)) {
        if (fields[key] !== undefined && !(key === "word_middle_line" && word === "")) {
          report(key, `Choose Divider line to use ${label}.`);
        }
      }
      return undefined;
    }
    const look: DividerLook = {};
    if (word !== undefined && word !== "") {
      if (typeof word === "string" && [...word].length <= maxDividerWord) look.word_middle_line = word;
      else report("word_middle_line", `Enter up to ${maxDividerWord} characters for ${dividerControls.word_middle_line}.`);
    }
    if (line === "thin" || line === "thick" || line === "dashed") look.line = line;
    else if (line !== undefined) report("line", "Choose Thin, Thick or Dashed for Line.");
    if (line_width === "full" || line_width === "short_centred") look.line_width = line_width;
    else if (line_width !== undefined) report("line_width", "For Line width, choose Full or Short, centred.");
    if (isFunnelColour(line_colour)) look.line_colour = line_colour;
    else if (line_colour !== undefined) report("line_colour", "Pick a theme colour for Line colour.");
    return Object.keys(look).length ? look : undefined;
  }, "Divider line",
);
const dividerLookOption: DynOptionGroupDef = {
  ...dividerLook,
  serverAttrs(value, node): Record<string, string> {
    const look = dividerLook.project(value, node);
    const attrs: Record<string, string> = {};
    if (!look) return attrs;
    if (look.line_colour) {
      attrs.class = "lg-divider-colour";
      attrs.style = `--lg-divider-line-colour:${funnelColourCss(look.line_colour)}`;
    }
    if (look.word_middle_line) attrs["data-lg-divider-word"] = look.word_middle_line;
    if (look.line) attrs["data-lg-divider-line"] = look.line;
    if (look.line_width) attrs["data-lg-divider-width"] = look.line_width;
    return attrs;
  },
};

// Over picture is a display choice next to Slides and Collapsible. It is kept
// under its own key so only containers that use it load its pack.
export const overPictureOption = optionGroup<OverPictureOptions>(
  "over_picture", "l3-picture", L3_CONTAINER_TYPES, ["picture", "place", "backing"], ({ picture, place, backing }, report, node) => {
    if (picture !== "first") {
      report("picture", "Choose the first picture as the background.");
      return undefined;
    }
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && Object.hasOwn(dyn, "show_as")) report("picture", "Choose one way to show this container.");
    // T9: Top and None are today's look and publish nothing new.
    const projected: OverPictureOptions = { picture };
    if (place === "middle" || place === "bottom") projected.place = place;
    else if (place !== undefined && place !== "top") report("place", "Choose Top, Middle or Bottom for the place on the picture.");
    if (backing === "card") projected.backing = backing;
    else if (backing !== undefined && backing !== "none") report("backing", "Choose None or Theme card for the content backing.");
    return projected;
  },
);

// T9 (d): the fill is a light tint and the border a stronger tint of the
// picked theme role over the theme card colour. Server-drawn after the card's
// own style, so it wins; nothing else changes.
export const CARD_TINT_FILL = 8;
export const CARD_TINT_BORDER = 25;
const cardTint = (role: FunnelColour, percent: number) =>
  `color-mix(in srgb,${funnelColourCss(role, "transparent")} ${percent}%,var(--lg-dyn-role-card_background,#fff))`;
// F4 Solid: the role itself is the fill and the border. The text takes the
// theme's own pairing, the way the primary button does (styles.ts btnBase:
// background primaryButton.background, color primaryButton.color, which is
// the "Button text" role, theme.ts ROLE_TO_BASE_TOKEN / button_defaults
// text_role): a strong role gets the button text colour, a light surface role
// keeps the main text colour.
const LIGHT_CARD_ROLES: ReadonlySet<FunnelColour> = new Set<FunnelColour>([
  "page_background", "card_background", "surface_wash", "border", "button_secondary_bg", "button_primary_text",
]);
const cardColour = optionGroup<CardColourOptions>(
  "card_colour", null, ["CardPanel", "Stack"], ["colour", "strength", "text"], ({ colour, strength, text }, report) => {
    if (strength !== undefined && strength !== "solid" && strength !== "tint") {
      report("strength", "Choose Light tint or Solid for the card colour strength.");
    }
    // T12: the operator can pick the text colour on a Solid card (e.g. a dark theme whose text and button text are both light).
    const pickedText = text === undefined ? undefined : strength === "solid" && isFunnelColour(text) ? text : null;
    if (pickedText === null) report("text", "Pick a theme colour for the text on a Solid card, or leave it on Automatic.");
    if (isFunnelColour(colour)) {
      return strength === "solid" ? { colour, strength, ...(pickedText && { text: pickedText }) } : { colour };
    }
    report("colour", "Pick a theme colour for the card.");
    return undefined;
  },
);
const cardColourOption: DynOptionGroupDef = {
  ...cardColour,
  serverAttrs(value, node): Record<string, string> {
    if (node.type === "Stack" && (!isRecord(node.props) || node.props.background !== "card")) return {};
    const options = cardColour.project(value, node);
    if (!options) return {};
    const { colour } = options;
    if (options.strength === "solid") {
      const fill = funnelColourCss(colour);
      const text = options.text ? funnelColourCss(options.text)
        : ownColourInk(colour) ?? funnelColourCss(LIGHT_CARD_ROLES.has(colour) ? "text_primary" : "button_primary_text");
      // C-11: a Text soft box inside this card is a light tint of the card background over the solid colour.
      return { style: `background:${fill};border-color:${fill};color:${text}`
        + `;--lg-text-box-tint:var(--lg-dyn-role-card_background,#fff);--lg-text-box-base:${fill}` };
    }
    // C-11: a Text soft box inside this card tints with the card's colour over the card's own fill.
    return { style: `background:${cardTint(colour, CARD_TINT_FILL)};border-color:${cardTint(colour, CARD_TINT_BORDER)}`
      + `;--lg-text-box-tint:${funnelColourCss(colour, "transparent")};--lg-text-box-base:${cardTint(colour, CARD_TINT_FILL)}` };
  },
};

// Highlight is drawn by the server renderer (presets.ts highlightedText);
// nothing is published to the page. W3: "struck" lists the phrases drawn
// crossed out; "words" the bold accent ones. Together up to 20 phrases.
// R3 N-1: "colours" gives a bold phrase another theme colour role.
export const highlightOption = optionGroup<HighlightOptions>(
  "highlight", null, L3_TEXT_TYPES, ["words", "struck", "colours", "word_styles"], (fields, report, node) => {
    const { colours, words } = fields;
    if (fields.word_styles !== undefined) {
      const seen = new Set<string>();
      if (node.type !== "TextBlock" || !Array.isArray(fields.word_styles) || fields.word_styles.length > 20 ||
          !fields.word_styles.every(item => {
            if (!isRecord(item) || Object.keys(item).some(k => k !== "words" && k !== "how") ||
                typeof item.words !== "string" || !Array.isArray(words) || !words.includes(item.words) || seen.has(item.words) ||
                (item.how !== "bold" && item.how !== "underlined" && item.how !== "bold_underlined")) return false;
            seen.add(item.words);
            return true;
          })) report("word_styles", "Choose Bold, Underlined or both for each highlighted phrase.");
    }
    if (colours !== undefined) {
      const bold = Array.isArray(words) ? words : [];
      if (!isRecord(colours) || !Object.entries(colours).every(([word, role]) => bold.includes(word) && isFunnelColour(role))) {
        report("colours", "Pick a theme colour for a bold highlighted phrase.");
      }
    }
    const box = node.type === "QuestionHeadline" ? "Headline text box"
      : node.type === "Subheadline" ? "Subheadline text box" : "Text box";
    const message = `Select words in the ${box} and press Highlight (up to 20 phrases).`;
    const lists = (["words", "struck"] as const).filter(key => fields[key] !== undefined);
    let total = 0;
    let bad = false;
    for (const key of lists) {
      const listed = fields[key];
      if (!Array.isArray(listed) || !listed.every(word => typeof word === "string" && word.trim() !== "" && word.length <= 200)) {
        report(key, message);
        bad = true;
      } else total += listed.length;
    }
    if (!bad && (total < 1 || total > 20)) report(lists.length === 1 ? lists[0]! : "words", message);
    return undefined;
  },
);

// W2-F (conductor ruling C-7): the Text part's and the Legal line's own Size and
// Alignment, and the Text part's Weight. Absent = the role's own look.
const textSizes = { extra_small: "0.75rem", small: "0.875rem", medium: "1rem", large: "1.25rem" };
type TextSize = keyof typeof textSizes;
type TextAlign = "left" | "center" | "right";
type TextLook = {
  look?: "band" | "small_caps" | "strong"; weight?: keyof typeof TEXT_WEIGHTS;
  // The original box setting enables both the inherited soft tint and the optional solid fill.
  background?: "none" | "soft_box_theme_colour"; box_shape?: "pill";
  box_colour?: FunnelColour; box_strength?: "solid"; box_width?: "fit_content";
  size?: TextSize; size_px?: number; line_height_pct?: number; font?: "system_sans"; align?: TextAlign;
};

function isTextBadge(node: Fields): boolean {
  return node.type === "TextBlock" && isRecord(node.props) &&
    (node.props.role === "reassurance" || node.props.role === "secure_badge");
}

// Project the active look so the public shell supplies the band's theme roles.
const textLook = optionGroup<TextLook>(
  "text_look", null, ["QuestionHeadline", "Subheadline", "TextBlock", "LegalNote"],
  ["look", "weight", "background", "box_shape", "box_colour", "box_strength", "box_width", "size", "size_px", "line_height_pct", "font", "align"], (fields, report, node) => {
    const { look, weight, box_shape, box_colour, box_strength, box_width, size, size_px, align } = fields;
    // A shape may still be stored on the old group after its background moves to Looks.
    const body = isRecord(node.look) ? node.look.body_text : undefined;
    const background = fields.background === undefined && isRecord(body) && body["place.variant"] === "soft_box"
      ? "soft_box_theme_colour" : fields.background;
    const { line_height_pct, font } = fields;
    const projected: TextLook = {};
    const headline = node.type === "QuestionHeadline";
    const textPart = node.type === "TextBlock";
    // A legal TextBlock opens as the Legal line (inspector typeMap), so it takes the Legal line's choices.
    const legal = node.type === "LegalNote" || (textPart && isRecord(node.props) && node.props.role === "legal");
    if ((headline && look === "band") || (node.type === "Subheadline" && (look === "small_caps" || look === "strong"))) {
      projected.look = look;
    } else if (look !== undefined && look !== "plain") {
      report("look", headline
        ? "For Headline look, choose Plain or In a band."
        : node.type === "Subheadline" ? "For Subheadline look, choose Muted line, Small capitals or Strong."
          : "Look is available on the Headline and Subheadline.");
    }
    if (background === "none") {
      // Badge roles distinguish explicit None from their implicit background and icon.
      if (isTextBadge(node)) projected.background = background;
    } else if (background !== undefined) {
      if (!textPart) report("background", "Background is available on the Text part.");
      else if (background === "soft_box_theme_colour") projected.background = background;
      else report("background", "For Background, choose None or Soft box in a theme colour.");
    }
    if (box_shape !== undefined) {
      if (box_shape !== "box" && box_shape !== "pill") report("box_shape", "For Shape, choose Box or Pill.");
      else if (background !== "soft_box_theme_colour") report("box_shape", "Choose Soft box in a theme colour before its shape.");
      else if (box_shape === "pill" && projected.background) projected.box_shape = box_shape;
    }
    if (projected.background === "soft_box_theme_colour") {
      if (isFunnelColour(box_colour)) projected.box_colour = box_colour;
      else if (box_colour !== undefined) report("box_colour", "Choose a theme colour or enter a six-digit hex colour.");
      if (box_strength === "solid") projected.box_strength = box_strength;
      else if (box_strength !== undefined) report("box_strength", "For Box strength, choose Light tint or Solid.");
      if (box_width === "fit_content") projected.box_width = box_width;
      else if (box_width !== undefined) report("box_width", "For Box width, choose Part width or Hug the words.");
    } else {
      for (const field of ["box_colour", "box_strength", "box_width"]) {
        if (fields[field] !== undefined) report(field, "Choose a box background on the Text part first.");
      }
    }
    if (weight !== undefined) {
      if (!headline && !textPart) report("weight", "Weight is available on the Headline and the Text part.");
      else if (typeof weight === "string" && Object.hasOwn(TEXT_WEIGHTS, weight)) projected.weight = weight as TextLook["weight"];
      else if (weight !== (headline ? "theme" : "role")) report("weight", "Choose a listed text weight.");
    }
    if (line_height_pct !== undefined) {
      if (textPart && typeof line_height_pct === "number" && line_height_pct >= TEXT_LINE_HEIGHT_PCT.min &&
          line_height_pct <= TEXT_LINE_HEIGHT_PCT.max) projected.line_height_pct = line_height_pct;
      else report("line_height_pct", "Choose a Text line height from 80% to 300%.");
    }
    if (font !== undefined) {
      if (textPart && font === "system_sans") projected.font = font;
      else report("font", "Choose Theme or System sans for the Text font.");
    }
    if (size_px !== undefined) {
      if (textPart && !legal && isTextSizePx(size_px)) projected.size_px = size_px;
      else report("size_px", "Choose an exact Text size from 8 to 144 px.");
    }
    if (size !== undefined) {
      if (legal) {
        if (size === "extra_small" || size === "small") projected.size = size;
        else report("size", "For Size, choose Extra small or Small.");
      } else if (textPart) {
        if (size === "small" || size === "medium" || size === "large") projected.size = size;
        else if (size !== "role") report("size", "For Size, choose Role, Small, Medium or Large.");
      } else report("size", "Size is available on the Text part and the Legal line.");
    }
    if (align !== undefined) {
      if (align === "left" || align === "center" || (align === "right" && !legal)) {
        if (textPart || legal) projected.align = align;
        else report("align", "Text alignment is available on the Text part and the Legal line.");
      } else report("align", legal ? "For Alignment, choose Left or Centre." : "For Alignment, choose Left, Centre or Right.");
    }
    return Object.keys(projected).length ? projected : undefined;
  }, "Look",
);
const textLookOption: DynOptionGroupDef = {
  ...textLook,
  serverAttrs(value, node): Record<string, string> {
    const options = textLook.project(value, node);
    const body = node.type === "TextBlock" && isRecord(node.look) ? node.look.body_text : undefined;
    const place = isRecord(body) ? body["place.align"] : undefined;
    const elementAlign = place === "end" ? "right" : place === "start" ? "left" : place === "center" ? "center" : undefined;
    const styles: string[] = [];
    if (options?.look === "band") {
      styles.push("width:100%;box-sizing:border-box;" +
        "background:var(--lg-dyn-role-brand_primary);color:var(--lg-dyn-role-button_primary_text);" +
        "padding:var(--lg-space-sm) var(--lg-space-md);border-radius:var(--lg-radius-md)");
    }
    // Preserve the Card's original tint and base unless the author picked a colour or solid fill.
    if (options?.background === "soft_box_theme_colour") {
      const colour = options.box_colour ? funnelColourCss(options.box_colour)
        : "var(--lg-text-box-tint,var(--lg-dyn-role-brand_primary,transparent))";
      const fill = options.box_strength === "solid" ? colour
        : `color-mix(in srgb,${colour} ${CARD_TINT_FILL}%,var(--lg-text-box-base,var(--lg-dyn-role-card_background,#fff)))`;
      const fit = options.box_width === "fit_content";
      const padding = fit ? "var(--lg-space-xs) calc(var(--lg-space-sm) + var(--lg-space-xs))" : "var(--lg-space-sm) var(--lg-space-md)";
      styles.push(`background:${fill};border-radius:var(--lg-radius-${options.box_shape === "pill" ? "full" : "md"});padding:${padding}`);
      if (isTextBadge(node) && (options.box_colour || options.box_strength || fit)) {
        styles.push("border:none");
        if (fit) styles.push("display:flex");
      }
      if (fit) {
        const placement = isRecord(node.layout) ? node.layout.align : undefined;
        const align = elementAlign ?? options.align ?? (placement === "end" ? "right" : placement === "center" ? "center" : "left");
        // withOwnWidth already caps a part set to a fixed width. Keep that cap on longer labels.
        const size = isRecord(node.design_overrides) ? node.design_overrides.size : undefined;
        if (!isRecord(size) || size.width === undefined || size.width === "full") styles.push("max-width:100%");
        styles.push("width:fit-content;box-sizing:border-box;overflow-wrap:anywhere",
          `margin-left:${align === "left" ? "0" : "auto"};margin-right:${align === "right" ? "0" : "auto"}`);
      }
    }
    if (options?.look === "small_caps") styles.push("font-variant-caps:all-small-caps;font-weight:600;letter-spacing:.1em");
    // L6a-29 K6a-04: Subheadline "Strong" = the text role at weight 600.
    if (options?.look === "strong") styles.push("color:var(--lg-dyn-role-text_primary);font-weight:600");
    if (options?.font === "system_sans") styles.push("font-family:ui-sans-serif,system-ui,sans-serif");
    if (options?.line_height_pct !== undefined) styles.push(`line-height:${options.line_height_pct}%`);
    if (options?.weight) styles.push(`font-weight:${TEXT_WEIGHTS[options.weight]}`);
    if (options?.size_px !== undefined) styles.push(`font-size:${options.size_px}px`);
    else if (options?.size) {
      // The Heading role renders as an h2 (1.5em of its parent). Keep that floor at any inherited text size.
      const heading = isRecord(node.props) && node.props.role === "heading";
      const size = textSizes[options.size];
      styles.push("font-size:" + (heading && options.size === "large" ? `max(${size},1.5em)` : size));
    }
    if (options?.align && !elementAlign) styles.push(`text-align:${options.align}`);
    return styles.length ? { style: styles.join(";") } : {};
  },
};

// L6a-30 K6a-07: part-text › Animation › "Words appear"; Typed out runs in the
// l3 pack (client/count-up.ts typedHooks). All at once is today and publishes nothing.
const textMotionOption = optionGroup<{ words_appear: "typed_out" }>(
  "text_motion", "l3", ["TextBlock"], ["words_appear"], ({ words_appear }, report) => {
    if (words_appear === "typed_out") return { words_appear };
    if (words_appear !== undefined && words_appear !== "all_once") {
      report("words_appear", "Choose All at once or Typed out for how the words appear.");
    }
    return undefined;
  }, "Words appear",
);

function iconListMedia(value: unknown, path: string, report: Report): PublicMediaItem | undefined {
  if (!isRecord(value)) {
    report(path, "Choose an emoji, an icon or a picture for this item.");
    return undefined;
  }
  checkKeys(value, ["kind", "emoji", "icon", "media"], (key, message) => report(`${path}.${key}`, message));
  const { kind, emoji, icon, media } = value;
  const picked = [emoji, icon, media].filter(v => typeof v === "string" ? v.trim() !== "" : v !== undefined);
  if (picked.length > 1) {
    report(path, "Choose just one emoji, icon or picture for this item.");
    return undefined;
  }
  switch (kind) {
    case "emoji":
      if (typeof emoji === "string" && emoji.trim() && [...emoji].length <= 16) return { kind, emoji };
      report(`${path}.emoji`, "Enter an emoji of up to 16 characters.");
      break;
    case "icon": {
      const svg = typeof icon === "string" && Object.hasOwn(ICON_LIST_ICONS, icon) && ICON_LIST_ICONS[icon];
      if (svg) return { kind, svg };
      report(`${path}.icon`, "Choose an icon from the library.");
      break;
    }
    case "picture": {
      const src = isMediaKey(media) && mediaUrl(media);
      if (src) return { kind, src };
      report(`${path}.media`, "Choose a picture from the media library.");
      break;
    }
    default:
      report(`${path}.kind`, "Choose an emoji, an icon or a picture for this item.");
  }
  return undefined;
}

function iconListItems(value: unknown, report: Report): IconListOptions<PublicMediaItem>["items"] {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 50) report("items", "Add up to 50 items to the icon list.");
  // A bad row is left out, the good ones are drawn: never the text stored beside them.
  const items: NonNullable<IconListOptions<PublicMediaItem>["items"]> = [];
  for (const [index, row] of (Array.isArray(value) ? value.slice(0, 50) : []).entries()) {
    const path = `items[${index}]`;
    if (!isRecord(row)) {
      report(path, "Enter an item with a title.");
      continue;
    }
    checkKeys(row, ["title", "line", "icon"], (key, message) => report(`${path}.${key}`, message));
    const { title, line } = row;
    if (line !== undefined && typeof line !== "string") report(`${path}.line`, "Enter text for the line under the title.");
    const icon = row.icon === undefined ? undefined : iconListMedia(row.icon, `${path}.icon`, report);
    if (typeof title !== "string" || !title.trim()) {
      report(`${path}.title`, "Enter a title for this item.");
      continue;
    }
    items.push({ title, ...(typeof line === "string" && { line }), ...(icon && { icon }) });
  }
  return items;
}

/** The text a new Icon list stores beside its items (iconlist/index.ts). */
export const ICON_LIST_SAMPLE_TEXT = "Zone 2 walking plans\nPrivate community\nSleep tips\nRewards";

/** True when an Icon list's stored text is not its words: it has an items field, or the text is our own sample. */
export function iconListTextUnused(node: { props?: unknown }): boolean {
  const props = isRecord(node.props) ? node.props : {}, list = isRecord(props.dyn) ? props.dyn.icon_list : undefined;
  return props.role === "body" && isRecord(list) && (Object.hasOwn(list, "items") || props.text === ICON_LIST_SAMPLE_TEXT);
}

/** True when a tick, dot or number in front of the lines still needs the group's lone colour, because a setting beside it
 *  is stored as a look (role list_icon, or the gap of body_text): it counts as if it still lay here. Only with such a
 *  marker: the plain tick has its colour in the markup, and the marker alone already makes the page dynamic, so a look
 *  never picks the engine. A value for one width only never had an old field and changes nothing. */
function markerKeepsColour(node: Fields): boolean {
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : {};
  const marker = isRecord(dyn.icon_list_style) ? dyn.icon_list_style.marker : undefined;
  if (marker !== "tick" && marker !== "dot" && marker !== "number") return false;
  const { list_icon, body_text } = isRecord(node.look) ? node.look : {} as Fields;
  return (isRecord(list_icon) && Object.keys(list_icon).some(key => !key.includes("@"))) ||
    (isRecord(body_text) && body_text["place.gap"] !== undefined);
}

const iconList = optionGroup<IconListOptions<PublicMediaItem>>(
  "icon_list", null, ["TextBlock"], ["colour", "icon_size", "icon_gap_px", "columns_phones", "ticks", "items"], (fields, report, node) => {
    if (!isRecord(node.props) || node.props.role !== "body") {
      report("", "List with icons is for Body text. Choose Body as the text role.");
      return undefined;
    }
    const { colour, icon_size, columns_phones, ticks } = fields;
    const projected: IconListOptions<PublicMediaItem> = {};
    if (icon_size === "small" || icon_size === "medium" || icon_size === "large") projected.icon_size = icon_size;
    else if (icon_size !== undefined) report("icon_size", "Choose Small, Medium or Large for the icons.");
    const gap = numberField(fields, "icon_gap_px", n => Number.isInteger(n) && n >= 0 && n <= 60,
      "The space between icon and words must be a whole number from 0 to 60 pixels.", report);
    if (gap !== undefined) projected.icon_gap_px = gap;
    if (columns_phones === 1 || columns_phones === 2) projected.columns_phones = columns_phones;
    else if (columns_phones !== undefined) report("columns_phones", "Choose 1 or 2 columns on phones.");
    if (ticks === "shown" || ticks === "tick_one_one") projected.ticks = ticks;
    else if (ticks !== undefined) report("ticks", "Choose Shown or Tick in one by one for the ticks.");
    const items = iconListItems(fields.items, report);
    if (items) projected.items = items;

    if (isFunnelColour(colour)) {
      // presets.ts iconListText already draws these colours. Preserve their server-only path.
      if ((colour === "success" || colour === "accent") && !Object.keys(projected).length && !markerKeepsColour(node)) return undefined;
      projected.colour = colour;
    } else if (colour !== undefined) report("colour", "Pick a theme colour for the icons.");
    return Object.keys(projected).length ? projected : undefined;
  },
);

export const iconListOption: DynOptionGroupDef = {
  ...iconList,
  packs: ["iconlist"],
  serverAttrs(value, node): Record<string, string> {
    const options = iconList.project(value, node);
    if (!options) return {};
    return {
      "data-l3-icons": "",
      ...(options.colour && { "data-l3-icon-colour": options.colour }),
      ...(ownColourHex(options.colour) && { style: `--lg-list-icon-colour:${ownColourHex(options.colour)}` }),
      ...(options.icon_size && { "data-l3-icon-size": options.icon_size }),
      ...(options.columns_phones && { "data-l3-icon-columns-phones": String(options.columns_phones) }),
      ...(options.ticks && { "data-l3-icon-ticks": options.ticks }),
    };
  },
};

// "Shorten long text with More / Less" (client parts.ts clampHooks, pack l3).
export const clampOption = optionGroup<ClampOptions>(
  "clamp", "l3", ["TextBlock"], ["max", "unit", "more", "less"], (fields, report) => {
    const max = numberField(fields, "max", n => Number.isInteger(n) && n >= 1 && n <= 2000,
      "Shorten after must be a whole number from 1 to 2000.", report);
    if (fields.max === undefined) report("max", "Enter where to shorten the text.");
    const { unit } = fields;
    if (unit !== undefined && unit !== "lines" && unit !== "characters") report("unit", "Choose lines or characters.");
    for (const key of ["more", "less"] as const) {
      const label = fields[key];
      if (label !== undefined && (typeof label !== "string" || label.trim() === "" || label.length > 40)) {
        report(key, `Enter a ${key === "more" ? "More" : "Less"} label of up to 40 characters.`);
      }
    }
    if (max === undefined) return undefined;
    const projected: ClampOptions = { max };
    if (unit === "characters") projected.unit = "characters";
    for (const key of ["more", "less"] as const) {
      const label = fields[key];
      if (typeof label === "string" && label.trim() !== "" && label.length <= 40) projected[key] = label;
    }
    return projected;
  },
);

// R3 N-11: a container sits on a picked corner of the part above it (client
// place.ts). Pull up already moves a container over the part above.
export const cornerOption = optionGroup<CornerOptions>(
  "corner", "l3-place", L3_CONTAINER_TYPES, ["at"], ({ at }, report, node) => {
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && Object.hasOwn(dyn, "pull_up")) report("at", "Choose either Pull up or a corner of the part above.");
    if (CORNERS.includes(at as CornerOptions["at"])) return { at: at as CornerOptions["at"] };
    report("at", "Choose a corner of the part above.");
    return undefined;
  },
);

// R3 N-12: "Steps" joins the container's items with lines in a theme colour
// (Border unless another role is picked), from each item's first part to the next.
// The public config omits empty objects, so the page always gets the colour.
export const stepsOption = optionGroup<Required<StepsOptions>>(
  "steps", "l3-place", L3_CONTAINER_TYPES, ["colour"], (fields, report) => {
    const { colour } = fields;
    // An authored {} switches the lines on; unknown fields alone publish nothing.
    if (colour === undefined) return Object.keys(fields).length ? undefined : { colour: "border" };
    if (isFunnelColour(colour)) return { colour };
    report("colour", "Pick a theme colour for the step lines.");
    return undefined;
  },
);

// T5 G11: Show as "Scratch to reveal" is a display choice next to Over picture,
// under its own key so only scratch containers load its pack (client scratch.ts).
// At half scratched the content shows and the picked pop-up (if any) opens.
export const scratchOption = optionGroup<ScratchOptions>(
  "scratch", "l3-scratch", L3_CONTAINER_TYPES, ["cover", "cover_pattern", "text", "popup", "hint", "confetti", "how_opens", "gift_appears", "on_reveal", "reveal_at_percent", "saved_as", "under_cover", "size"], (fields, report, node) => {
    const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
    if (dyn && (Object.hasOwn(dyn, "show_as") || Object.hasOwn(dyn, "over_picture"))) {
      report("cover", "Choose one way to show this container.");
    }
    const { cover, cover_pattern, text, popup } = fields;
    let projected: ScratchOptions | undefined;
    if (cover === "picture") {
      const pictures = (Array.isArray(node.children) ? node.children : [])
        .filter(child => isRecord(child) && child.type === "ImageBlock");
      if (pictures.length) projected = { cover };
      else report("cover", "Add a picture to this container to use it as the cover.");
    } else if (isFunnelColour(cover)) projected = { cover };
    else report("cover", "Pick a theme colour or the first picture for the cover.");
    if (cover_pattern === "stripes" || cover_pattern === "sparkles" || cover_pattern === "ticket") {
      if (projected) projected.cover_pattern = cover_pattern;
    } else if (cover_pattern !== undefined && cover_pattern !== "plain") {
      report("cover_pattern", "Choose Stripes, Plain, Sparkles or Ticket.");
    }
    if (text !== undefined && text !== "") {
      if (typeof text === "string" && text.length <= 80) {
        if (projected && text.trim() !== "") projected.text = text;
      } else report("text", "Use up to 80 characters for the text on the cover.");
    }
    if (popup !== undefined && popup !== "") {
      if (typeof popup === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(popup)) {
        if (projected) projected.popup = popup;
      } else report("popup", "Choose a pop-up section to open when it is revealed.");
    }
    // T5: a hand moving over the cover until the first touch; a theme-coloured confetti burst on reveal.
    for (const key of ["hint", "confetti"] as const) if (booleanField(fields, key, report) && projected) projected[key] = true;
    // L6a-23 K6a-35: "How it opens"; Scratch (today) publishes nothing.
    const { how_opens, gift_appears } = fields;
    if (how_opens === "tap_flip" || how_opens === "tap_open") {
      if (projected) projected.how_opens = how_opens;
    } else if (how_opens !== undefined && how_opens !== "scratch") {
      report("how_opens", "Choose Scratch, Tap to flip or Tap to open for how it opens.");
    }
    // L6a-23 K6a-39: "Gift appears"; absent = the content is simply uncovered.
    if (gift_appears === "pops" || gift_appears === "fades") {
      if (projected) projected.gift_appears = gift_appears;
    } else if (gift_appears !== undefined) {
      report("gift_appears", "Choose Pops or Fades in for how the gift appears.");
    }
    if (fields.on_reveal !== undefined) {
      const actions = revealActions(fields.on_reveal, report);
      if (projected && actions.length) projected.on_reveal = actions;
    }
    // L6a-25 K6a-38: the compare `start` check (whole percentage), 10-90; 50 is today.
    const at = numberField(fields, "reveal_at_percent", n => Number.isInteger(n) && n >= 10 && n <= 90,
      "Opens fully when scratched must be a whole percentage from 10 to 90.", report);
    if (projected && at !== undefined && at !== 50) projected.reveal_at_percent = at;
    // L6a-25 K6a-40: "Saved as" names the scratch_revealed moment (like `text` above).
    const { saved_as } = fields;
    if (saved_as !== undefined && saved_as !== "") {
      if (typeof saved_as === "string" && saved_as.length <= 64) {
        if (projected && saved_as.trim() !== "") projected.saved_as = saved_as;
      } else report("saved_as", "Use up to 64 characters for Saved as.");
    }
    // L6a-26 K6a-34: "Under the cover"; the parts it names must be there (like the cover picture check above).
    const { under_cover, size } = fields;
    if (under_cover === "text" || under_cover === "picture") {
      const own = Array.isArray(node.children) ? node.children.filter(isRecord) : [];
      const pictures = own.filter(child => child.type === "ImageBlock").length - (cover === "picture" ? 1 : 0);
      if (under_cover === "picture" && pictures < 1) {
        report("under_cover", "Add a picture under the cover (not the cover picture) to show a picture.");
      } else if (under_cover === "text" && !own.some(child => (L3_TEXT_TYPES as readonly unknown[]).includes(child.type))) {
        report("under_cover", "Add a text part under the cover to show text.");
      } else if (projected) projected.under_cover = under_cover;
    } else if (under_cover !== undefined && under_cover !== "parts_i_add") {
      report("under_cover", "Choose Text, Picture or Parts I add for what is under the cover.");
    }
    // L6a-26 K6a-37: "Size"; Full width is today.
    if (size === "small" || size === "medium") {
      if (projected) projected.size = size;
    } else if (size !== undefined && size !== "full_width") {
      report("size", "Choose Small, Medium or Full width for the size.");
    }
    return projected;
  },
);

// L6a-24 K6a-42: "When revealed" (several may be picked). One ButtonAction or a list
// of them, each action once. The id rule and the fields per action are the
// button's (l4/button-action.ts:7, :9-19 go_to / price_list, :102-106).
const REVEAL_ORDER = ["continue", "price_list", "go_to"] as const;
const REVEAL_FIELDS: Record<RevealAction["do"], readonly string[]> = {
  continue: [], price_list: ["list", "then_screen"], go_to: ["screen"],
};
const PICKED_ID = /^[A-Za-z0-9_-]{1,64}$/;

function revealActions(value: unknown, report: Report): RevealAction[] {
  const list = Array.isArray(value) ? value : [value];
  const at = (i: number, key?: string) => (Array.isArray(value) ? `on_reveal[${i}]` : "on_reveal") + (key ? `.${key}` : "");
  const picked = new Map<RevealAction["do"], RevealAction>();
  list.forEach((entry, i) => {
    if (!isRecord(entry)) return report(at(i), "Choose what happens when it is revealed.");
    const action = REVEAL_ORDER.find(name => name === entry.do);
    if (!action) return report(at(i, "do"), "Choose Turn on Continue, Apply a price list or Go to a screen.");
    if (picked.has(action)) return report(at(i, "do"), "Pick each action once.");
    let ok = true;
    for (const key of Object.keys(entry)) {
      if (key !== "do" && !REVEAL_FIELDS[action].includes(key)) {
        report(at(i, key), "This setting does not apply to this action.");
        ok = false;
      }
    }
    const id = (key: string, message: string, optional = false) => {
      const v = entry[key];
      if (optional && v === undefined) return undefined;
      if (typeof v === "string" && PICKED_ID.test(v)) return v;
      report(at(i, key), message);
      ok = false;
      return undefined;
    };
    if (action === "continue") {
      if (ok) picked.set(action, { do: action });
    } else if (action === "go_to") {
      const screen = id("screen", "Choose a screen to go to when it is revealed.");
      if (ok && screen) picked.set(action, { do: action, screen });
    } else {
      const listId = id("list", "Choose a price list to apply when it is revealed.");
      const then = id("then_screen", "Choose a screen to go to next.", true);
      if (ok && listId) picked.set(action, { do: action, list: listId, ...(then && { then_screen: then }) });
    }
  });
  const go = picked.get("go_to");
  const listAction = picked.get("price_list");
  if (go && listAction && "then_screen" in listAction && listAction.then_screen) {
    report(at(list.findIndex(entry => isRecord(entry) && entry.do === "price_list"), "then_screen"),
      "Choose one screen to go to when it is revealed.");
    picked.delete("price_list");
  }
  return REVEAL_ORDER.flatMap(name => picked.get(name) ?? []);
}

// Contact captions and their input IDs are rendered on the server.
const labelForInputOption: DynOptionGroupDef = {
  lane: "l3", key: "label_for_input", forTypes: ["EmailInputQuestion", "PhoneInputQuestion"], packs: [],
  validate(value) {
    return typeof value === "boolean" ? [] : [
      { path: "", code: "invalid_l3_option", message: "Choose whether to label the contact field." },
    ];
  },
  project: () => undefined,
};

export function isPictureRadius(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 200;
}

// Clip the media frame as well as the photo. A radius of zero explicitly overrides Round.
const pictureRadiusOption: DynOptionGroupDef = {
  key: "picture_radius_px", lane: "l3", forTypes: L3_IMAGE_TYPES, packs: [],
  validate(value) {
    return isPictureRadius(value) ? [] : [{ path: "", code: "invalid_picture_radius", message: "Choose a radius from 0 to 200 pixels." }];
  },
  project: () => undefined,
  serverAttrs(value): Record<string, string> {
    return isPictureRadius(value) ? { style: "--lg-dyn-shape-radius:" + value + "px;border-radius:" + value + "px;overflow:hidden" } : {};
  },
};

export const l3OptionGroups = [
  pictureRadiusOption,
  countUpOption, mediaOption, compareOption, showAsOption, limitOption, stickOption, pullUpOption, overPictureOption,
  highlightOption, clampOption, iconListOption, cornerOption, stepsOption, scratchOption, cardColourOption, labelForInputOption,
  spacingOption, dividerLookOption, textLookOption, textMotionOption,
];
