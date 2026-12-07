import { isPendingMediaRef } from "../../../view-models/media-url";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef, SPAN_TOKEN_RE, type VarSpan } from "../shared/variables";

export const L3_TEXT_TYPES = ["TextBlock", "QuestionHeadline", "Subheadline"] as const;
export const L3_IMAGE_TYPES = ["ImageBlock"] as const;
export const L3_CONTAINER_TYPES = ["Stack", "GridContainer", "Columns", "CardPanel"] as const;
export const L3_STICK_TYPES = [...L3_CONTAINER_TYPES, "ContinueButton"] as const;

export type CountUpOptions = { from?: number; seconds?: number };
export type PublicCountUpOptions = CountUpOptions & { on: true };
export type MediaOptions =
  | { kind: "video"; video: string; loop?: boolean }
  | { kind: "moving"; video?: string; loop?: boolean };
export type CompareOptions = {
  right: string;
  left_caption?: string;
  left_label?: string;
  right_caption?: string;
  right_label?: string;
  spans?: Record<string, VarSpan>;
  start?: number;
};
export type ShowAsOptions =
  | {
      mode: "slides";
      nav?: "tabs" | "dots" | "arrows" | "swipe";
      peek?: boolean;
      autoplay_s?: number;
      labels?: string[];
      continue_through?: boolean;
    }
  | { mode: "collapsible"; first_open?: boolean; single_open?: boolean };
export type LimitOptions =
  | { max: number; reveal?: never; gap_s?: never }
  | { reveal: "one_by_one"; max?: number; gap_s?: number };
export type StickOptions = { to: "top" | "bottom" };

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

// Save and projection read the same fields. Old or malformed stored data can
// publish only the fields the reader accepts, even if it bypassed the save gate.
function optionGroup<T extends object>(
  key: string, pack: "l3" | "l3-containers" | "l3-layout", forTypes: readonly string[], keys: readonly string[],
  read: (fields: Fields, report: Report, node: Fields) => T | undefined,
) {
  return {
    lane: "l3", key, forTypes, packs: [pack],
    validate(value, node) {
      const issues: DynIssue[] = [];
      const report: Report = (path, message) => issues.push({ path, code: "invalid_l3_option", message });
      if (isRecord(value)) {
        checkKeys(value, keys, report);
        read(value, report, node);
      } else {
        report("", `Choose settings for ${key.replace(/_/g, " ")}.`);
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
  first_open: "First item starts open", single_open: "Only one open at a time",
};

function booleanField(fields: Fields, key: keyof typeof fieldNames, report: Report): boolean | undefined {
  const value = fields[key];
  if (value === undefined || typeof value === "boolean") return value;
  report(key, `Choose on or off for '${fieldNames[key]}'.`);
  return undefined;
}

export const countUpOption = optionGroup<PublicCountUpOptions>(
  "count_up", "l3", L3_TEXT_TYPES, ["from", "seconds"], (fields, report) => {
    const from = numberField(fields, "from", Number.isFinite, "Enter a number for Count up from.", report);
    const seconds = numberField(fields, "seconds", n => n >= 0.3 && n <= 10,
      "Count up time must be between 0.3 and 10 seconds.", report);
    if (from === undefined && seconds === undefined && Object.keys(fields).length > 0) return undefined;

    // An authored {} switches count-up on. The public config omits empty objects.
    const projected: PublicCountUpOptions = { on: true };
    if (from !== undefined && from !== 0) projected.from = from;
    if (seconds !== undefined && seconds !== 1.5) projected.seconds = seconds;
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

function compareSpans(value: unknown, used: Set<string>, report: Report): Record<string, VarSpan> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    report("spans", "Choose variables for the compare captions and labels.");
    return undefined;
  }
  const entries: [string, VarSpan][] = [];
  for (const [key, span] of Object.entries(value)) {
    const path = `spans.${key}`;
    if (!used.has(key)) {
      report(path, `The variable '${key}' must appear in a compare caption or label.`);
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

export const compareOption = optionGroup<CompareOptions>(
  "compare", "l3", L3_IMAGE_TYPES, ["right", ...compareTexts, "spans", "start"], (fields, report, node) => {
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
    if (!isMediaKey(fields.right)) {
      report("right", "Choose the right picture for Compare.");
      return undefined;
    }
    const projected: CompareOptions = { right: fields.right };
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
    const spans = compareSpans(fields.spans, used, report);
    if (spans) projected.spans = spans;
    const start = numberField(fields, "start", n => Number.isInteger(n) && n >= 5 && n <= 95,
      "The handle start must be a whole percentage from 5 to 95.", report);
    if (start !== undefined && start !== 50) projected.start = start;
    return projected;
  },
);

const slideFields = ["nav", "peek", "autoplay_s", "labels", "continue_through"] as const;
const collapsibleFields = ["first_open", "single_open"] as const;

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

export const showAsOption = optionGroup<ShowAsOptions>(
  "show_as", "l3-containers", L3_CONTAINER_TYPES, ["mode", ...slideFields, ...collapsibleFields], (fields, report) => {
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
      for (const key of collapsibleFields) {
        if (booleanField(fields, key, report)) projected[key] = true;
      }
      return projected;
    }
    const projected: ShowAsOptions = { mode };
    const nav = fields.nav;
    if (nav === "tabs" || nav === "arrows" || nav === "swipe") projected.nav = nav;
    else if (nav !== undefined && nav !== "dots") report("nav", "Choose tabs, dots, arrows or swipe for slide navigation.");
    if (booleanField(fields, "peek", report)) projected.peek = true;
    if (booleanField(fields, "continue_through", report)) projected.continue_through = true;
    const seconds = numberField(fields, "autoplay_s", n => n === 0 || (n >= 1 && n <= 30),
      "Auto-play time must be zero or between 1 and 30 seconds.", report);
    if (seconds !== undefined && seconds !== 0) projected.autoplay_s = seconds;
    const labels = slideLabels(fields.labels, report);
    if (labels) projected.labels = labels;
    return projected;
  },
);

export const limitOption = optionGroup<LimitOptions>(
  "limit", "l3-layout", L3_CONTAINER_TYPES, ["max", "reveal", "gap_s"], (fields, report) => {
    const max = numberField(fields, "max", n => Number.isInteger(n) && n >= 1 && n <= 50,
      "The maximum must be a whole number from 1 to 50.", report);
    if (fields.reveal === "one_by_one") {
      const projected: LimitOptions = { reveal: "one_by_one" };
      if (max !== undefined) projected.max = max;
      const gap = numberField(fields, "gap_s", n => n >= 0.1 && n <= 5,
        "The gap between items must be between 0.1 and 5 seconds.", report);
      if (gap !== undefined && gap !== 0.4) projected.gap_s = gap;
      return projected;
    }
    if (fields.reveal !== undefined) report("reveal", "Choose One by one to reveal items.");
    if (fields.gap_s !== undefined) report("gap_s", "Choose One by one to set the gap between items.");
    if (fields.max === undefined && fields.reveal === undefined) report("max", "Set a maximum or choose how to reveal items.");
    return max === undefined ? undefined : { max };
  },
);

export const stickOption = optionGroup<StickOptions>(
  "stick", "l3-layout", L3_STICK_TYPES, ["to"], ({ to }, report) => {
    if (to === "top" || to === "bottom") return { to };
    report("to", "Choose the top or bottom edge to stick to.");
    return undefined;
  },
);

export const l3OptionGroups = [countUpOption, mediaOption, compareOption, showAsOption, limitOption, stickOption];
