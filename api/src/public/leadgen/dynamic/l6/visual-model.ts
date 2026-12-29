/// <reference lib="es2022.object" />
// The browser project follows VisualProps for types. The Button catalogue uses Object.hasOwn in the Worker.
import { isPendingMediaRef } from "../../../view-models/media-url";
import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import type { LgConditionGroup } from "../../runtime/dependencies";
import type { LgConditional } from "../../runtime/state";
import { FORMAT_DEFS } from "../l1/formats";
import { buttonIconSvg } from "../l4/icons";
import { parseVarRef, type VarRef } from "../shared/variables";

const kinds = ["line", "bars", "scale", "ring", "cycle"] as const;
const operators = ["eq", "neq", "in", "has_any", "gt", "lt"] as const;

export type VisualKind = typeof kinds[number];
export type ValueRef = { var: VarRef; format?: string } | { num: number };
type ChoiceValue = string | number | boolean;
export type VisualCond =
  | { always: true }
  | { never: true }
  | { var: VarRef; op: typeof operators[number]; value: ChoiceValue | ChoiceValue[] };

// pause_for_popup (walk-fit 036): the fill stops while a pop-up is open over its screen.
type Fill = {
  mode: "value" | "time"; seconds: number; show: "none" | "percent" | "number"; messages?: string[]; pause_for_popup?: boolean;
  curve?: "steady" | "slows_end" | "stops_starts_like_real";
};
type Point = "end" | number;
// weeks (walk-fit 051): "Week 1".."Week N" under the N points instead of dates.
// week_word replaces "Week" in those ticks; empty keeps "Week".
type AxisTicks = { start_label?: string; goal_label?: string; every_month?: boolean; weeks?: boolean; week_word?: string };
type Line = {
  from_date?: ValueRef;
  to_date?: ValueRef;
  shape: "ease_out" | "straight" | "steps";
  points: number;
  // "words": the two words below at the first and last point, no numbers (walk-fit 051).
  labels: "ends" | "every" | "none" | "words";
  point_labels?: "bubble" | "plain_text";
  point_markers?: "dot" | "ring" | "none";
  middle_points?: "line_colour" | "grey";
  side_label?: string;
  start_word?: string;
  end_word?: string;
  area: boolean;
  gradient: boolean;
  zone?: { after: Point; label: string };
  callout?: { point: Point; text: string };
  callout_timing?: "after_line" | "with_line";
  points_appear?: "with_line" | "at_end";
  // W2-G (walk 18 source motion): a dot rides the drawing edge; a label under the chart counts the value at that edge.
  travelling_dot?: boolean;
  running_value?: boolean;
};
type ItemConditional = LgConditional | LgConditionGroup;
type Bar = {
  label: string; value: ValueRef; icon?: string; conditional?: ItemConditional;
  colour?: FunnelColour; tap_value?: string;
};
type Segments = { count: number; gap_px: number; corner_px: number };
// tick (walk-fit 036-042): a tick replaces a bar's number once that bar has filled.
type Bars = {
  direction: "across" | "up" | "behind_label";
  chart?: "pie" | "donut";
  look?: "continuous" | "segments";
  segments?: Segments;
  // Only the public projection supplies SVG for a chosen Button icon.
  items: (Bar & { icon_svg?: string })[];
  shares: boolean;
  tick?: boolean;
  number_headline_follows?: boolean;
  icon?: "none" | "plain" | "circle";
  sort?: "biggest_first" | "tap_order";
  value_position?: "end_row" | "inside_bar" | "above_bar";
};
type Zone = { upto: number; label: string; tone?: "good" | "mid" | "bad" | "highlight" };
type ZoneMessage = { zone: number; message: string };
type Scale = {
  zones: Zone[]; you_label: string;
  bubble?: "after_marker" | "with_marker";
  marker?: "slides" | "at_value";
  track?: "smooth" | "blocks" | "one_colour";
  blocks?: Segments;
  marker_look?: "dot_bubble" | "pin" | "line";
  reference_mark?: string;
  show_title_page?: boolean;
  numbers_under_zone?: boolean;
  your_zone_label?: "bold" | "same_as_others";
  zone_messages?: ZoneMessage[];
};
type CycleNode = { label: string; lit: VisualCond };
type Cycle = {
  nodes: CycleNode[];
  reveal: "one_by_one" | "all";
  shape?: "ring" | "corners" | "two_lines";
  size?: "small" | "medium" | "large";
  word_middle?: string;
  gap_between_words?: number;
  repeat?: "once" | "glow_keeps_travelling_round";
  line_style?: "solid" | "dashed";
  arrows?: boolean;
  lines_appear?: "draw_between" | "with_words";
  words_sit?: "pills" | "plain_text" | "circles";
  lit_words?: "last_one_by_one" | "with_rest";
};
// Ring centre (live screen 03): an emoji or a picked picture above the number,
// a small word under it. Absent = the ring draws only its number, as before.
export type RingCentre = {
  emoji?: string; picture?: string; word?: string;
  size?: "small" | "medium" | "large";
  thickness?: "thin" | "medium" | "thick";
  ring_ends?: "round" | "square";
  look?: "ring" | "dot" | "half";
  pulse_tick?: "nothing" | "tick_replaces_number" | "pulse_once";
  // W2-G (walk 03 source motion): "starts_full" draws the whole ring from 0 ms while only the number counts.
  // Absent (or "fills") = the arc fills with the count, as before.
  animation?: "fills" | "starts_full";
};

export type VisualProps = {
  kind: VisualKind;
  title?: string;
  start?: ValueRef;
  end?: ValueRef;
  min?: ValueRef;
  max?: ValueRef;
  fill: Fill;
  line?: Line;
  axis_ticks?: AxisTicks;
  height?: "short" | "medium" | "tall";
  grid_lines?: "none" | "light" | "dashed";
  note_under_chart?: string;
  grid_lines_behind?: "none" | "dashed";
  bars?: Bars;
  scale?: Scale;
  cycle?: Cycle;
  ring?: RingCentre;
};

const defaultFill = (): Fill => ({ mode: "value", seconds: 1, show: "none" });
const defaultLine = (): Line => ({ shape: "ease_out", points: 4, labels: "ends", area: false, gradient: false });
const defaultBars = (): Bars => ({
  direction: "across", shares: false, items: [{ label: "Progress", value: { num: 50 } }],
});
const defaultScale = (): Scale => ({
  zones: [{ upto: 50, label: "Low" }, { upto: 100, label: "High" }], you_label: "You",
});
const defaultCycle = (): Cycle => ({
  nodes: ["Start", "Continue", "Finish"].map(label => ({ label, lit: { always: true } })), reveal: "one_by_one",
});

export function defaultVisualProps(kind: VisualKind): VisualProps {
  const fill = defaultFill();
  switch (kind) {
    case "line": return { kind, fill, start: { num: 0 }, end: { num: 100 }, line: defaultLine() };
    case "bars": return { kind, fill, bars: defaultBars() };
    case "scale": return { kind, fill, start: { num: 50 }, min: { num: 0 }, max: { num: 100 }, scale: defaultScale() };
    case "ring": return { kind, fill, end: { num: 100 }, max: { num: 100 } };
    case "cycle": return { kind, fill, cycle: defaultCycle() };
  }
}

type Issue = { path: string; code: string; message: string };
type Reader<T> = (value: unknown, path: string, issues?: Issue[]) => T | undefined;
type Fields<T> = { [K in keyof T]-?: Reader<NonNullable<T[K]>> };

function invalid(path: string, message: string, issues?: Issue[]): undefined {
  issues?.push({ path, code: "invalid_visual_field", message });
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasField(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkKeys(value: Record<string, unknown>, keys: readonly string[], path: string, issues?: Issue[]): void {
  if (!issues) return;
  for (const key of Object.keys(value)) {
    // Foundation validates and projects the component's registered option groups.
    if (path === "props" && key === "dyn") continue;
    if (!keys.includes(key)) {
      issues.push({ path: `${path}.${key}`, code: "unknown_visual_field", message: `The Visual has no setting named '${key}' here.` });
    }
  }
}

function readFields<T extends object>(value: unknown, path: string, issues: Issue[] | undefined,
  name: string, fields: Fields<T>, defaults: T): T | undefined {
  if (!isRecord(value)) return invalid(path, `${name} must be an object.`, issues);
  const keys = Object.keys(fields) as Array<keyof T & string>;
  checkKeys(value, keys, path, issues);
  for (const key of keys) {
    const ownValue = hasField(value, key) ? value[key] : undefined;
    const result = fields[key](ownValue, `${path}.${key}`, issues);
    if (result !== undefined) defaults[key] = result;
  }
  return defaults;
}

function object<T extends object>(name: string, defaults: () => T, fields: Fields<T>): Reader<T> {
  return (value, path, issues) => readFields(value, path, issues, name, fields, defaults());
}

function optional<T>(read: Reader<T>): Reader<T> {
  return (value, path, issues) => value === undefined ? undefined : read(value, path, issues);
}

function text(name: string, limit?: number): Reader<string> {
  const message = limit === undefined ? `${name} must be text.` : `${name} must be text of ${limit} characters or fewer.`;
  return (value, path, issues) => typeof value === "string" && (limit === undefined || value.length <= limit)
    ? value : invalid(path, message, issues);
}

function choice<T extends string>(name: string, choices: readonly T[]): Reader<T> {
  return (value, path, issues) => choices.find(item => item === value)
    ?? invalid(path, `Choose a supported ${name}.`, issues);
}

function flag(name: string): Reader<boolean> {
  return (value, path, issues) => typeof value === "boolean"
    ? value : invalid(path, `${name} must be on or off.`, issues);
}

function list<T>(min: number, max: number, message: string, read: Reader<T>): Reader<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value) || value.length < min || value.length > max) return invalid(path, message, issues);
    const result: T[] = [];
    for (const [index, item] of value.entries()) {
      const parsed = read(item, `${path}[${index}]`, issues);
      if (parsed !== undefined) result.push(parsed);
    }
    return result.length === value.length ? result : undefined;
  };
}

function valueRef(name: string): Reader<ValueRef> {
  return (value, path, issues) => {
    if (isRecord(value)) {
      const hasVariable = hasField(value, "var");
      const hasNumber = hasField(value, "num");
      checkKeys(value, hasVariable ? ["var", "num", "format"] : ["var", "num"], path, issues);
      if (hasVariable && !hasNumber && typeof value.var === "string" && parseVarRef(value.var)) {
        if (hasField(value, "format")) {
          const chosen = FORMAT_DEFS.find(format => format.id === value.format);
          if (chosen) return { var: value.var, format: chosen.id };
          invalid(`${path}.format`, "Choose a format from the variable picker.", issues);
        }
        return { var: value.var };
      }
      if (hasNumber && !hasVariable && isNumber(value.num)) return { num: value.num };
    }
    return invalid(path, `Choose one variable or enter one number for ${name}.`, issues);
  };
}

function point(name: string): Reader<Point> {
  return (value, path, issues) => value === "end" || (isNumber(value) && Number.isInteger(value))
    ? value : invalid(path, `Choose the end or a whole point number for ${name}.`, issues);
}

const readOperator = choice("condition comparison", operators);

const readCondition: Reader<VisualCond> = (value, path, issues) => {
  if (!isRecord(value)) return invalid(path, "Each cycle node needs a lighting condition.", issues);
  checkKeys(value, ["always", "never", "var", "op", "value"], path, issues);
  if (hasField(value, "always") || hasField(value, "never")) {
    const fixed = hasField(value, "always") ? "always" : "never";
    if (hasField(value, "always") && hasField(value, "never")) {
      return invalid(path, "Choose either Always or Never for the node, not both.", issues);
    }
    if (hasField(value, "var") || hasField(value, "op") || hasField(value, "value")) {
      return invalid(path, "Choose either Always, Never or a variable condition.", issues);
    }
    if (value[fixed] !== true) {
      return invalid(`${path}.${fixed}`, fixed === "always" ? "Always lit must be true." : "Never lit must be true.", issues);
    }
    return fixed === "always" ? { always: true } : { never: true };
  }
  const variable = hasField(value, "var") && typeof value.var === "string" && parseVarRef(value.var)
    ? value.var : invalid(`${path}.var`, "Choose a variable for the cycle condition.", issues);
  const op = readOperator(hasField(value, "op") ? value.op : undefined, `${path}.op`, issues);
  const target = hasField(value, "value") ? value.value : undefined;
  const scalar = (item: unknown): item is ChoiceValue => typeof item === "string" || typeof item === "boolean" || isNumber(item);
  let comparison: ChoiceValue | ChoiceValue[] | undefined;
  if (scalar(target)) comparison = target;
  else if (Array.isArray(target)) {
    const entries: ChoiceValue[] = [];
    for (const [index, item] of target.entries()) {
      if (scalar(item)) entries.push(item);
      else invalid(`${path}.value[${index}]`, "Choose an answer value for the cycle condition.", issues);
    }
    if (entries.length === target.length) comparison = entries;
  } else invalid(`${path}.value`, "Choose one or more answer values for the cycle condition.", issues);
  if (variable !== undefined && op !== undefined && comparison !== undefined) return { var: variable, op, value: comparison };
};

const readFill = object("Fill settings", defaultFill, {
  mode: choice("fill mode", ["value", "time"]),
  seconds: (value, path, issues) => isNumber(value) && value >= 0.2 && value <= 60
    ? value : invalid(path, "Fill time must be between 0.2 and 60 seconds.", issues),
  show: choice("fill display", ["none", "percent", "number"]),
  messages: optional(list(0, 8, "Fill allows up to 8 messages.", text("Each fill message", 120))),
  pause_for_popup: optional(flag("Pause while a pop-up is open")),
  curve: optional(choice("fill speed", ["steady", "slows_end", "stops_starts_like_real"])),
});

const readLine = object("Line settings", defaultLine, {
  from_date: optional(valueRef("the starting date")),
  to_date: optional(valueRef("the ending date")),
  shape: choice("line shape", ["ease_out", "straight", "steps"]),
  points: (value, path, issues) => isNumber(value) && Number.isInteger(value) && value >= 2 && value <= 12
    ? value : invalid(path, "The line needs a whole number of points between 2 and 12.", issues),
  labels: choice("line label setting", ["ends", "every", "none", "words"]),
  point_labels: optional(choice("point label style", ["bubble", "plain_text"])),
  point_markers: optional(choice("point marker style", ["dot", "ring", "none"])),
  middle_points: optional(choice("middle point colour", ["line_colour", "grey"])),
  side_label: optional(text("The side label")),
  start_word: optional(text("The word at the start", 40)),
  end_word: optional(text("The word at the end", 40)),
  area: flag("The line area"),
  gradient: flag("The line gradient"),
  zone: optional(object<NonNullable<Line["zone"]>>("The line zone", () => ({ after: "end", label: "" }), {
    after: point("the line zone"), label: text("The line zone label", 60),
  })),
  callout: optional(object<NonNullable<Line["callout"]>>("The line callout", () => ({ point: "end", text: "" }), {
    point: point("the line callout"), text: text("The line callout text", 80),
  })),
  callout_timing: optional(choice("callout timing", ["after_line", "with_line"])),
  points_appear: optional(choice("point and label timing", ["with_line", "at_end"])),
  travelling_dot: optional(flag("A dot travels along the line")),
  running_value: optional(flag("Running value label")),
});

const barEmoji = new RegExp("^\\p{RGI_Emoji}$", "v");
const readBarIcon: Reader<string> = (value, path, issues) => {
  if (typeof value === "string") {
    if (buttonIconSvg(value) || barEmoji.test(value)) return value;
    // Keycaps and joined emoji can be entered without their emoji presentation selectors.
    const qualified = value.replace(/(?!\p{Emoji_Presentation})\p{Emoji}(?=[\u200d\u20e3]|$)/gu, "$&\uFE0F");
    if (qualified !== value && barEmoji.test(qualified)) return value;
  }
  return invalid(path, "Choose a Button icon or enter one emoji for this bar.", issues);
};

// Part rule shapes follow components/content-schema.ts:1734–1744, 4828–4898.
// Only the section validator has the question fields needed to check the reference.
function isItemConditional(value: unknown): value is ItemConditional {
  if (!isRecord(value)) return false;
  if (Array.isArray(value.conditions)) {
    if (value.match !== undefined && value.match !== "all" && value.match !== "any") return false;
    for (const child of value.conditions) {
      if (!isItemConditional(child)) return false;
    }
    return true;
  }
  if (typeof value.when !== "string" || !value.when.trim()) return false;
  switch (value.op) {
    case "eq": case "neq": case "gt": case "lt": case "gte": case "lte":
      return true;
    case "range":
      return typeof value.from === "number" && typeof value.to === "number";
    case "in": case "not_in":
      return Array.isArray(value.values);
    default:
      return false;
  }
}

export const readItemConditional: Reader<ItemConditional> = (value, path, issues) => {
  if (value === undefined || isItemConditional(value)) return value;
  issues?.push({
    path, code: "conditional_invalid",
    message: "Choose a field, a comparison and its values in the Show when rule builder.",
  });
};

const readBarItems = list(1, 8, "Bars need between 1 and 8 items.", object<Bar>("Each bar", () => ({ label: "", value: { num: 0 } }), {
  label: text("The bar label", 60), value: valueRef("the bar value"),
  icon: optional(readBarIcon), conditional: readItemConditional,
  colour: optional((value, path, issues) => isFunnelColour(value) ? value : invalid(path, "Choose a theme colour for the bar.", issues)),
  tap_value: optional((value, path, issues) => typeof value === "string" && value.trim() && value.length <= 120
    ? value : invalid(path, "Choose an answer option for the bar.", issues)),
}));

const segmentPixels: Reader<number> = (value, path, issues) => isNumber(value) && value >= 0 && value <= 24
  ? value : invalid(path, "Enter a size between 0 and 24 pixels.", issues);
const segmentFields = object<Partial<Segments>>("Segment settings", () => ({}), {
  count: (value, path, issues) => isNumber(value) && Number.isInteger(value) && value >= 2 && value <= 20
    ? value : invalid(path, "Choose a whole number of segments between 2 and 20.", issues),
  gap_px: segmentPixels,
  corner_px: segmentPixels,
});
const readSegments: Reader<Segments> = (value, path, issues) => {
  // Match the inspector's absent options while still validating every supplied value.
  const settings = isRecord(value) ? { gap_px: 2, corner_px: 2, ...value } : value;
  const { count, gap_px, corner_px } = segmentFields(settings, path, issues) ?? {};
  if (count !== undefined && gap_px !== undefined && corner_px !== undefined) return { count, gap_px, corner_px };
};

const readBars = object("Bar settings", defaultBars, {
  direction: choice("bar direction", ["across", "up", "behind_label"]),
  chart: optional(choice("chart type", ["pie", "donut"])),
  look: optional(choice("bar look", ["continuous", "segments"])),
  segments: optional(readSegments),
  items: (raw, path, issues) => {
    const items = readBarItems(raw, path, issues);
    // Omit a row with a malformed stored rule when projecting its preview.
    if (!Array.isArray(raw)) return items;
    return items?.filter((bar, index) => bar.conditional !== undefined || raw[index].conditional === undefined);
  },
  shares: flag("Bar shares"),
  tick: optional(flag("Tick when full")),
  number_headline_follows: optional(flag("Number in the headline follows the bars shown")),
  icon: optional(choice("bar icon style", ["none", "plain", "circle"])),
  sort: optional(choice("bar order", ["biggest_first", "tap_order"])),
  value_position: optional(choice("bar value position", ["end_row", "inside_bar", "above_bar"])),
});

const readZone = object<Zone>("Each scale zone", () => ({ label: "", upto: 0 }), {
  upto: (value, path, issues) => isNumber(value) ? value : invalid(path, "The scale zone upper limit must be a number.", issues),
  label: text("The scale zone label", 40),
  tone: optional(choice("scale zone tone", ["good", "mid", "bad", "highlight"])),
});

const readZones: Reader<Zone[]> = (value, path, issues) => {
  let previous: number | undefined;
  return list(2, 6, "The scale needs between 2 and 6 zones.", (entry, entryPath) => {
    const zone = readZone(entry, entryPath, issues);
    const limit = isRecord(entry) && hasField(entry, "upto") && isNumber(entry.upto) ? entry.upto : undefined;
    const previousLimit = previous;
    previous = limit;
    if (limit === undefined) return undefined;
    if (previousLimit !== undefined && limit <= previousLimit) {
      return invalid(`${entryPath}.upto`, "Each scale zone upper limit must be greater than the previous one.", issues);
    }
    return zone;
  })(value, path, issues);
};

function readZoneMessages(rows: unknown, path: string, issues: Issue[] | undefined, zoneCount: number): ZoneMessage[] | undefined {
  if (!Array.isArray(rows)) return invalid(path, "Enter a list of zone messages.", issues);
  const messages: ZoneMessage[] = [];
  for (const [index, row] of rows.entries()) {
    const name = `Zone message row ${index + 1}`;
    const rowPath = `${path}[${index}]`;
    if (!isRecord(row)) return invalid(rowPath, `${name} needs a zone and a message.`, issues);
    const extra = Object.keys(row).find(key => key !== "zone" && key !== "message");
    if (extra !== undefined) {
      issues?.push({ path: `${rowPath}.${extra}`, code: "unknown_visual_field", message: `${name} has no field named '${extra}'.` });
      return undefined;
    }
    const zone = hasField(row, "zone") ? row.zone : undefined;
    if (!isNumber(zone) || !Number.isInteger(zone) || zone < 0 || zone >= zoneCount) {
      return invalid(`${rowPath}.zone`, `Choose a zone from this scale for row ${index + 1}.`, issues);
    }
    if (messages.some(previous => previous.zone === zone)) {
      return invalid(`${rowPath}.zone`, `${name} uses a zone that already has a message.`, issues);
    }
    const raw = hasField(row, "message") ? row.message : undefined;
    const message = text(`The message in row ${index + 1}`, 500)(raw, `${rowPath}.message`, issues);
    if (message === undefined) return undefined;
    if (!message.trim()) return invalid(`${rowPath}.message`, `Enter a message in row ${index + 1}.`, issues);
    messages.push({ zone, message });
  }
  return messages;
}

const scaleFields: Fields<Omit<Scale, "zone_messages">> = {
  zones: readZones,
  you_label: text("The scale marker label", 40),
  bubble: optional(choice("scale bubble timing", ["after_marker", "with_marker"])),
  marker: optional(choice("scale marker motion", ["slides", "at_value"])),
  track: optional(choice("scale track", ["smooth", "blocks", "one_colour"])),
  blocks: optional(readSegments),
  marker_look: optional(choice("scale marker look", ["dot_bubble", "pin", "line"])),
  reference_mark: optional(text("The scale reference mark", 80)),
  show_title_page: optional(flag("Show the title on the page")),
  numbers_under_zone: optional(flag("Numbers under the zone edges")),
  your_zone_label: optional(choice("visitor's zone label style", ["bold", "same_as_others"])),
};

const readScale: Reader<Scale> = (value, path, issues) => {
  if (!isRecord(value) || !hasField(value, "zone_messages")) {
    return readFields(value, path, issues, "Scale settings", scaleFields, defaultScale());
  }
  const storedZones = hasField(value, "zones") ? value.zones : undefined;
  const zones = readZones(storedZones, `${path}.zones`, issues);
  return readFields<Scale>(value, path, issues, "Scale settings", {
    ...scaleFields,
    zones: () => zones,
    zone_messages: optional((rows, rowsPath) => readZoneMessages(rows, rowsPath, issues, zones?.length ?? 0)),
  }, defaultScale());
};

const readCycleRepeat = choice("cycle repeat option", ["once", "glow_keeps_travelling_round"]);

const cycleFields = {
  nodes: list(3, 8, "The cycle needs between 3 and 8 nodes.", object<CycleNode>("Each cycle node", () => ({
    label: "", lit: { always: true },
  }), { label: text("The cycle node label", 40), lit: readCondition })),
  reveal: choice("cycle reveal setting", ["one_by_one", "all"]),
  shape: optional(choice("cycle shape", ["ring", "corners", "two_lines"] as const)),
  size: optional(choice("cycle size", ["small", "medium", "large"] as const)),
  word_middle: optional(text("The word in the middle", 40)),
  line_style: optional(choice("cycle line style", ["solid", "dashed"] as const)),
  arrows: optional(flag("Cycle arrows")),
  lines_appear: optional(choice("cycle line animation", ["draw_between", "with_words"] as const)),
  words_sit: optional(choice("cycle word shape", ["pills", "plain_text", "circles"] as const)),
  lit_words: optional(choice("cycle lighting order", ["last_one_by_one", "with_rest"] as const)),
  repeat: optional((value, path, issues) => {
    const repeat = readCycleRepeat(value, path, issues);
    // Once uses the original visitor projection.
    return repeat === "once" ? undefined : repeat;
  }),
};

const readCycle: Reader<Cycle> = (value, path, issues) => readFields<Cycle>(value, path, issues, "Cycle settings", {
  ...cycleFields,
  // Same one-by-one gap rule as l3/options.ts:434–440.
  gap_between_words: optional((gap, gapPath) => {
    if (!isRecord(value) || !hasField(value, "reveal") || value.reveal !== "one_by_one") {
      return invalid(gapPath, "Choose One by one to set the gap between words.", issues);
    }
    return isNumber(gap) && gap >= 0.1 && gap <= 5
      ? gap : invalid(gapPath, "The gap between words must be between 0.1 and 5 seconds.", issues);
  }),
}, defaultCycle());

// The media picker saves the storage key; the page adds the /media/ address.
const mediaKey: Reader<string> = (value, path, issues) => typeof value === "string" && value.length <= 300
  && value.trim() === value && !isPendingMediaRef(value) && !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value)
  && value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..")
  ? value : invalid(path, "Choose the centre picture from the media library.", issues);

const readRingFields = object<RingCentre>("Ring centre settings", () => ({}), {
  emoji: optional(text("The centre emoji", 16)),
  picture: optional(mediaKey),
  word: optional(text("The word under the number", 24)),
  size: optional(choice("ring size", ["small", "medium", "large"])),
  thickness: optional(choice("ring thickness", ["thin", "medium", "thick"])),
  ring_ends: optional(choice("ring end style", ["round", "square"])),
  look: optional((value, path, issues) => value === "ring" || value === "dot" || value === "half"
    ? value : invalid(path, "Choose Ring, Ring with dot or Half ring.", issues)),
  pulse_tick: optional(choice("ring completion effect", ["nothing", "tick_replaces_number", "pulse_once"])),
  animation: optional(choice("ring animation", ["fills", "starts_full"])),
});

const readRing: Reader<RingCentre> = (value, path, issues) => {
  const centre = readRingFields(value, path, issues);
  if (centre?.emoji !== undefined && centre.picture !== undefined) {
    return invalid(path, "Choose an emoji or a picture for the centre, not both.", issues);
  }
  return centre;
};

type CommonVisualProps = Omit<VisualProps, "axis_ticks" | "height" | "grid_lines" | "note_under_chart" | "grid_lines_behind">;
const visualFields: Fields<CommonVisualProps> = {
  kind: choice("Visual kind", kinds),
  title: optional(text("The Visual title", 120)),
  start: optional(valueRef("the start value")),
  end: optional(valueRef("the end value")),
  min: optional(valueRef("the minimum")),
  max: optional(valueRef("the maximum")),
  fill: readFill,
  line: optional(readLine),
  bars: optional(readBars),
  scale: optional(readScale),
  cycle: optional(readCycle),
  ring: optional(readRing),
};

const lineVisualFields: Fields<Omit<VisualProps, "grid_lines_behind">> = {
  ...visualFields,
  height: optional(choice("line chart height", ["short", "medium", "tall"])),
  grid_lines: optional(choice("line chart grid style", ["none", "light", "dashed"])),
  note_under_chart: optional(text("The note under the chart")),
  axis_ticks: optional(object<AxisTicks>("Axis tick settings", () => ({}), {
    start_label: optional(text("The start axis label", 40)),
    goal_label: optional(text("The goal axis label", 40)),
    every_month: optional(flag("Label every month")),
    weeks: optional(flag("Weeks on the axis")),
    week_word: optional(text("The week word", 40)),
  })),
};

const scaleVisualFields: Fields<CommonVisualProps & Pick<VisualProps, "grid_lines_behind">> = {
  ...visualFields,
  grid_lines_behind: optional(choice("scale grid style", ["none", "dashed"])),
};

function readVisual(props: unknown, issues?: Issue[]): VisualProps {
  const kind = isRecord(props) && hasField(props, "kind") ? visualFields.kind(props.kind, "props.kind") : undefined;
  const defaults = defaultVisualProps(kind ?? "line");
  const fields = kind === "line" ? lineVisualFields : kind === "scale" ? scaleVisualFields : visualFields;
  // Missing fields retain the historical defaults. An explicit blank is a new, unfinished chart.
  if (isRecord(props) && (kind === "line" || kind === "scale")) {
    const draft = { ...props };
    for (const key of ["start", "end"] as const) {
      if (draft[key] === null && (key === "start" || kind === "line")) {
        delete defaults[key];
        delete draft[key];
      }
    }
    props = draft;
  }
  return readFields<CommonVisualProps>(props, "props", issues, "Visual settings", fields, defaults) ?? defaults;
}

export function validateVisualProps(props: unknown): Issue[] {
  const issues: Issue[] = [];
  readVisual(props, issues);
  return issues;
}

export function projectVisualProps(props: unknown): VisualProps {
  const visual = readVisual(props);
  const bars = visual.bars;
  if (bars?.icon === "plain" || bars?.icon === "circle") {
    for (const item of bars.items) {
      const svg = buttonIconSvg(item.icon);
      if (svg) item.icon_svg = svg;
    }
  }
  return visual;
}
