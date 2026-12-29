// The look shape in code (draw-api v1 §2, §4) defines role values, key parsing and validateLook.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language" — a role
// is a designless element; these values are the design language a theme, a funnel or a part stores for it.
// shape.v2.json is a byte copy of interface/look-shape.v2.json (v1 + additions only, CR-S2-24); shape.v1.json stays as
// the v1 record the v1 tests enumerate. Pure: no I/O; runs in the Worker and in tests.
import type { DynIssue } from "../dynamic/registry";
import { THEME_RECORD_FONT_NAMES } from "../designs/theme";
import shapeJson from "./shape.v2.json";

export type RoleId = string;
/** A shape key, optionally + "@desktop" or "@phone". */
export type LookKey = string;
export type LookValue = string | number | boolean | number[] | Record<string, unknown>;
export type LookValues = Record<LookKey, LookValue>;
export type Looks = Record<RoleId, LookValues>;
export type StateName = "picked" | "hover" | "pressed" | "off" | "wrong" | "stuck" | "upcoming" | "no_step"
  | "open" | "focus" | "valid" | "done" | "busy";
export type MotionPhase = "in" | "out" | "loop" | "count";
export type LookGroup = "box" | "text" | "size" | "place" | "state" | "motion";
/** Where a look is stored: the saved theme, the funnel's own theme record, or a part (section component node). */
export type LookScope = "theme" | "funnel" | "part";

type Range = readonly [number, number];
/** One value rule of the shape (`values`, `states.values`, `motion.values`, `curve`). */
/** v2: "space_step" / "radius_step" = a step name of the theme's spacing / corner scale (drawn by lookCss only). */
export type LookSpec = "colour" | "font" | "bool" | "curve" | "space_step" | "radius_step" | {
  enum?: readonly string[];
  maxChars?: number;
  only_role?: string;
  /** One more value beside `enum`, never offered or named: this level draws its own numbers, not a step. */
  mark?: string;
  px?: Range;
  int?: Range;
  num?: Range;
  pct?: Range;
  ratio?: Range;
  step?: number;
  unit?: string;
  oneOf?: readonly LookSpec[];
  stored?: string;
  object?: Readonly<Record<string, LookSpec>>;
  cubicBezier?: string;
  note?: string;
  /** Roles this value is not offered on (X17: place.above_after on page): validateLook rejects it there, the panel hides it. */
  not_on?: readonly string[];
  roles?: readonly string[];
  /** v2: the allowed values per role; the value is offered only on the listed roles. */
  enum_per_role?: Readonly<Record<string, readonly string[]>>;
  /** v2: a state value offered only on these state names / a motion value only on these phases. */
  only_on?: readonly string[];
  only_on_phase?: readonly string[];
  reader?: string;
  /** v2: set on a v1 key whose oneOf adds v2 forms after its v1 form (oneOf[0] is the v1 form). */
  v2?: string;
};

export interface LookShape {
  version: number;
  colour_roles: readonly string[];
  desktop: { suffix: string };
  phone: { suffix: string };
  values: Readonly<Record<string, LookSpec>>;
  field_forms?: {
    /** Additional source-preserving values, keyed by key or role:key. The ordinary rule still applies. */
    part: Readonly<Record<string, LookSpec>>;
    frame_markup?: Readonly<Record<string, readonly string[]>>;
    indexed_markup: readonly { path: string; scope: LookScope; role: RoleId; key: LookKey }[];
  };
  states: { names: readonly string[]; values: Readonly<Record<string, LookSpec>> };
  motion: { phases: readonly string[]; values: Readonly<Record<string, LookSpec>> };
  curve: LookSpec;
  count: Readonly<Record<string, number>>;
  roles: readonly { id: string; owner: string; added?: string }[];
  g1_roles: readonly string[];
  [field: string]: unknown;
}

export interface LookKeyInfo {
  group: LookGroup;
  /** The key without "@desktop" / "@phone". */
  base: string;
  desktop: boolean;
  /** Set (true) only on a "@phone" key, so v1 keys parse exactly as before. */
  phone?: true;
  state?: StateName;
  phase?: MotionPhase;
  afterRole?: RoleId;
}

// A widened string rule keeps the entire v1 rule first in the file. Expose its units alongside
// the new choices so the projector still converts old pixel numbers and the panel has one unit picker.
const rawShape = shapeJson as unknown as LookShape;
const shippedValues = { ...rawShape.values };
for (const [key, spec] of Object.entries(shippedValues)) {
  if (typeof spec !== "object" || !spec.oneOf) continue;
  const [first, ...more] = spec.oneOf;
  if (typeof first === "object" && first.stored && first.oneOf) {
    shippedValues[key] = { ...spec, stored: first.stored, oneOf: [...first.oneOf, ...more] };
  }
}
export const LOOK_SHAPE: LookShape = { ...rawShape, values: shippedValues };
export const LOOK_ROLES: readonly RoleId[] = LOOK_SHAPE.roles.map(r => r.id);
export const G1_ROLES: readonly RoleId[] = [...LOOK_SHAPE.g1_roles];
export const STATE_NAMES = [...LOOK_SHAPE.states.names] as readonly StateName[];
/** Reserved non-role key of a theme's or a funnel's looks (F11); refused on a part. */
export const CUSTOM_STYLING = "custom_styling";
export const CUSTOM_STYLING_MAX = 20_000;
/** `<` (closes the style element: </style>, <script>), @import or @font-face (with or without CSS comments between @
 *  and the word), the full-width ＠ and small ﹫, and any backslash (CSS escapes can spell either). Fix round 1 (R-g,
 *  D3/F11 no outside files): also url( and image-set( (the only CSS that loads a file by address) and src: (a font
 *  face's file list), in any case or spacing. Fix round 2 (fix1d R-g′): also src( and image(, the other CSS functions
 *  that take a file address. */
const UNSAFE_STYLING = /[<\\＠﹫]|@(?:\s|\/\*[\s\S]*?\*\/)*(?:import|font-face)|\b(?:url|image-set|src|image)\s*\(|\bsrc\s*:/i;

const AFTER = "place.above_after.";
const AFTER_SPEC = "place.above_after.<role>";
const BOX_GROUPS = new Set<string>(["box", "text", "size", "place"]);
const HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
export const SPACE_STEPS: readonly string[] = ["xs", "sm", "md", "lg", "xl", "xxl"];
/** The five numbers a shadow step stands for. */
export const SHADOW_NUMBERS: readonly string[] = ["x", "y", "blur", "spread", "colour"].map(name => `box.shadow.${name}`);
export const RADIUS_STEPS: readonly string[] = ["sm", "md", "lg", "xl", "full"];
const NUMBER_TEXT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const ITEM_INDEX = /^(?:0|[1-9]\d*)$/;
const FONTS: ReadonlySet<string> = new Set(THEME_RECORD_FONT_NAMES);

/** Plain-English names for the editor user's messages. A key missing here falls back to its words. */
const LABELS: Readonly<Record<string, string>> = {
  "box.fill.type": "Fill type", "box.fill.colour": "Fill colour", "box.fill.colour2": "Second fill colour",
  "box.fill.angle": "Gradient angle", "box.overlay.colour": "Overlay colour", "box.overlay.direction": "Overlay direction",
  "box.overlay.height": "Fade height", "box.overlay.stop": "Distance to solid colour", "box.fit": "Image fit",
  "box.shadow.step": "Theme shadow", "box.backdrop_blur": "Backdrop blur",
  "box.border.width": "Border width", "box.border.colour": "Border colour", "box.border.style": "Border style",
  "box.corners.all": "Corners", "box.corners.tl": "Top-left corner", "box.corners.tr": "Top-right corner",
  "box.corners.br": "Bottom-right corner", "box.corners.bl": "Bottom-left corner",
  "box.shadow.x": "Shadow left-right offset", "box.shadow.y": "Shadow up-down offset", "box.shadow.blur": "Shadow blur",
  "box.shadow.spread": "Shadow spread", "box.shadow.colour": "Shadow colour",
  "box.pad.top": "Top padding", "box.pad.right": "Right padding", "box.pad.bottom": "Bottom padding", "box.pad.left": "Left padding",
  "text.font": "Font", "text.size": "Text size", "text.weight": "Text weight", "text.colour": "Text colour",
  "text.letter_spacing": "Letter spacing", "text.line_height": "Line height", "text.case": "Letter case",
  "text.italic": "Italic", "text.decoration": "Underline or strike-through", "text.align": "Text alignment",
  "text.smoothing": "Text smoothing", "text.balance": "Even out the lines",
  "size.aspect_ratio": "Aspect ratio", "size.width": "Width", "size.height": "Height", "size.min_height": "Minimum height", "size.max_width": "Maximum width",
  "size.row_height": "Compact row height", "size.row_width": "Row width",
  "place.above": "Space above", "place.below": "Space below", "place.left": "Space on the left", "place.right": "Space on the right",
  "place.align": "Alignment", "place.gap": "Space between items", "place.layout": "Layout", "place.columns": "Columns",
};
const STATE_LABELS: Readonly<Record<string, string>> = {
  picked: "Picked", hover: "Hover", pressed: "Pressed", off: "Off", wrong: "Wrong-answer",
};
const STATE_VALUE_LABELS: Readonly<Record<string, string>> = {
  fill: "fill colour", border_colour: "border colour", border_width: "border width", shadow: "shadow",
  text_colour: "text colour", opacity: "opacity", scale: "scale", tick: "tick", time_ms: "change time in milliseconds",
  curve: "change curve",
};
const PHASE_LABELS: Readonly<Record<string, string>> = { in: "Entrance", out: "Exit" };
const MOTION_VALUE_LABELS: Readonly<Record<string, string>> = {
  type: "animation", distance: "distance", duration_ms: "duration in milliseconds", delay_ms: "delay in milliseconds",
  curve: "curve", scale_from: "start size", carry_on: "carrying on from the last number",
};

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (table: Readonly<Record<string, string>>, k: string): string | undefined => Object.hasOwn(table, k) ? table[k] : undefined;
const words = (s: string) => s.replace(/[._]/g, " ");
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (items: readonly string[]) => items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
const either = (items: readonly string[], sep = " or ") =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")}${sep}${items.at(-1)}`;

interface Resolved { info: LookKeyInfo; spec: LookSpec; label: string }

/** @internal Key parsing and validation over a given shape. `validateLook` uses the shipped shape; the L1 test
 *  builds one over a mutated copy to prove its table catches a validator that skips a rule. */
export function lookValidator(shape: LookShape): {
  resolve(key: unknown): Resolved | null;
  indexed(role: RoleId, key: LookKey, where: LookScope, path?: string): boolean;
  validate(v: unknown, where: LookScope, apart?: boolean): DynIssue[];
} {
  const roles: ReadonlySet<string> = new Set(shape.roles.map(r => r.id));
  const colours: ReadonlySet<string> = new Set(shape.colour_roles);
  const suffix = shape.desktop.suffix;
  const phoneSuffix = shape.phone.suffix;
  const values = new Map(Object.entries(shape.values));
  const partForms = new Map(Object.entries(shape.field_forms?.part ?? {}));
  const indexedMarkup = shape.field_forms?.indexed_markup ?? [];
  const states: ReadonlySet<string> = new Set(shape.states.names);
  const stateValues = new Map(Object.entries(shape.states.values));
  const phases: ReadonlySet<string> = new Set(shape.motion.phases);
  const motionValues = new Map(Object.entries(shape.motion.values));

  function resolve(key: unknown): Resolved | null {
    if (typeof key !== "string") return null;
    const desktop = key.endsWith(suffix);
    const phone = !desktop && key.endsWith(phoneSuffix);
    const base = desktop ? key.slice(0, -suffix.length) : phone ? key.slice(0, -phoneSuffix.length) : key;
    const at = (info: Omit<LookKeyInfo, "base" | "desktop">, spec: LookSpec | undefined, label: string): Resolved | null =>
      spec === undefined ? null : {
        info: { ...info, base, desktop, ...(phone && { phone: true as const }) }, spec,
        label: desktop ? `${label} on desktop` : phone ? `${label} on phones` : label,
      };
    const limited = (spec: LookSpec | undefined, field: "only_on" | "only_on_phase", name: string) =>
      typeof spec === "object" && spec[field] !== undefined && !spec[field]!.includes(name);
    const parts = base.split(".");
    const [group, name, value] = parts;
    if (group === "state") {
      if (parts.length !== 3 || !states.has(name!) || !stateValues.has(value!)) return null;
      if (limited(stateValues.get(value!), "only_on", name!)) return null;
      const label = `${own(STATE_LABELS, name!) ?? capital(words(name!))} ${own(STATE_VALUE_LABELS, value!) ?? words(value!)}`;
      return at({ group, state: name as StateName }, stateValues.get(value!), label);
    }
    if (group === "motion") {
      const spec = motionValues.get(value!);
      if (parts.length !== 3 || !phases.has(name!) || !spec || limited(spec, "only_on_phase", name!)) return null;
      const label = `${own(PHASE_LABELS, name!) ?? capital(words(name!))} ${own(MOTION_VALUE_LABELS, value!) ?? words(value!)}`;
      // Apply only this phase's forms. Keep the shared integer rule for seconds-to-ms projection
      // (project.ts oldToLook) and as the default range when no phase-specific form applies.
      const forms = typeof spec === "object" ? spec.oneOf?.filter(alt => !limited(alt, "only_on_phase", name!)) : undefined;
      const rule = forms?.length === 1 ? forms[0] : forms?.length ? { oneOf: forms } : spec;
      return at({ group, phase: name as MotionPhase }, rule, label);
    }
    if (base.startsWith(AFTER)) {
      const after = base.slice(AFTER.length);
      if (!roles.has(after)) return null;
      return at({ group: "place", afterRole: after }, values.get(AFTER_SPEC), `Space above after ${/^[aeiou]/.test(after) ? "an" : "a"} ${words(after)}`);
    }
    if (!BOX_GROUPS.has(group!)) return null;
    return at({ group: group as LookGroup }, values.get(base), own(LABELS, base) ?? capital(words(base.slice(group!.length + 1))));
  }

  /** The number in `v`: a JSON number, or for a stored string form the text before `unit` ("24px", "50%", "1.3x"). */
  const numberIn = (v: unknown, stored: boolean, unit: string): number | undefined => {
    if (!stored) return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    if (typeof v !== "string" || !v.endsWith(unit)) return undefined;
    const text = v.slice(0, v.length - unit.length);
    return NUMBER_TEXT.test(text) ? Number(text) : undefined;
  };
  const inRange = (n: number, [lo, hi]: Range) => n >= lo && n <= hi;
  const onStep = (n: number, lo: number, step: number | undefined) => {
    if (step === undefined) return true;
    const q = (n - lo) / step;
    return Math.abs(q - Math.round(q)) < 1e-6;
  };
  const isBezier = (v: unknown) => Array.isArray(v) && v.length === 4
    && v.every(n => typeof n === "number" && Number.isFinite(n))
    && inRange(v[0], [0, 1]) && inRange(v[2], [0, 1]) && inRange(v[1], [-2, 3]) && inRange(v[3], [-2, 3]);

  function ok(spec: LookSpec, v: unknown, stored = false): boolean {
    if (typeof spec === "string") {
      if (spec === "colour") return typeof v === "string" && (colours.has(v) || HEX.test(v));
      if (spec === "font") return typeof v === "string" && FONTS.has(v);
      if (spec === "bool") return typeof v === "boolean";
      if (spec === "curve") return ok(shape.curve, v);
      if (spec === "space_step") return typeof v === "string" && SPACE_STEPS.includes(v);
      if (spec === "radius_step") return typeof v === "string" && RADIUS_STEPS.includes(v);
      return false;
    }
    if (spec.maxChars) return typeof v === "string" && !!v.trim() && [...v].length <= spec.maxChars;
    if (spec.enum) return typeof v === "string" && (spec.enum.includes(v) || v === spec.mark);
    const ranged = (range: Range, unit: string, whole: boolean) => {
      const n = numberIn(v, stored, unit);
      return n !== undefined && (!whole || Number.isInteger(n)) && inRange(n, range) && onStep(n, range[0], spec.step);
    };
    // A px value is a whole number unless the rule gives a step (text.size: steps of 0.5, as num checks its step).
    if (spec.px) return ranged(spec.px, "px", spec.step === undefined);
    if (spec.int) return ranged(spec.int, "", true);
    if (spec.num) return ranged(spec.num, spec.unit ?? "", false);
    if (spec.pct) return ranged(spec.pct, "%", false);
    if (spec.ratio) {
      if (typeof v !== "string" || !/^[1-9]\d*:[1-9]\d*$/.test(v)) return false;
      const [a, b] = v.split(":");
      return inRange(Number(a), spec.ratio) && inRange(Number(b), spec.ratio);
    }
    if (spec.oneOf) return spec.oneOf.some(alt => ok(alt, v, stored || typeof spec.stored === "string"));
    if (spec.object) return objectProblem(spec.object, v, "") === null;
    if (spec.cubicBezier !== undefined) return isBezier(v);
    return false;
  }

  /** What a valid value is, in plain English ("a whole number from 0 to 999"). */
  function describe(spec: LookSpec, stored = false, inOneOf = false): string {
    if (typeof spec === "string") {
      if (spec === "colour") return "a theme colour (such as brand_primary) or a hex colour (such as #1A2B3C)";
      if (spec === "font") return `one of these fonts: ${either([...FONTS])}`;
      if (spec === "bool") return "true or false";
      if (spec === "curve") return describe(shape.curve);
      if (spec === "space_step") return `a theme spacing step (${either(SPACE_STEPS.map(e => `"${e}"`))})`;
      if (spec === "radius_step") return `a theme corner step (${either(RADIUS_STEPS.map(e => `"${e}"`))})`;
      return "a valid value";
    }
    const steps = spec.step === undefined ? "" : ` in steps of ${spec.step}`;
    if (spec.enum) {
      const names = either(spec.enum.map(e => `"${e}"`));
      return inOneOf || spec.enum.length <= 2 ? names : `one of ${names}`;
    }
    if (spec.px) return `a ${spec.step === undefined ? "whole " : ""}number${stored ? " of pixels" : ""} from ${spec.px[0]} to ${spec.px[1]}${steps}${stored ? ' ending in "px"' : ""}`;
    if (spec.maxChars) return `up to ${spec.maxChars} characters`;
    if (spec.int) return `a whole number from ${spec.int[0]} to ${spec.int[1]}${steps}`;
    if (spec.num) {
      const unit = stored ? ` ending in "${spec.unit ?? ""}"` : spec.unit === "px" ? " (in pixels)" : "";
      return `a number from ${spec.num[0]} to ${spec.num[1]}${steps}${unit}`;
    }
    if (spec.ratio) return `a ratio such as "3:2" with whole numbers from ${spec.ratio[0]} to ${spec.ratio[1]}`;
    if (spec.pct) return `a percent from ${spec.pct[0]} to ${spec.pct[1]}${steps}${stored ? ' ending in "%"' : ""}`;
    if (spec.oneOf) {
      const s = stored || typeof spec.stored === "string";
      return either(spec.oneOf.map(alt => describe(alt, s, true)), ", or ");
    }
    if (spec.object) return `settings for ${list(Object.keys(spec.object))}`;
    if (spec.cubicBezier !== undefined) return "four numbers [x1, y1, x2, y2] with x1 and x2 from 0 to 1 and y1 and y2 from -2 to 3";
    return "a valid value";
  }

  /** null when `v` is an object with exactly the listed settings, each valid; else one message. */
  function objectProblem(fields: Readonly<Record<string, LookSpec>>, v: unknown, label: string): string | null {
    const names = Object.keys(fields);
    if (!isObj(v)) return `${label} must be ${describe({ object: fields })}.`;
    const keys = Object.keys(v);
    if (keys.length !== names.length || !keys.every(k => names.includes(k))) {
      return `${label} must have exactly these settings: ${list(names)}.`;
    }
    for (const name of names) {
      const field = fields[name]!;
      if (!ok(field, v[name])) return `${label} ${words(name)} must be ${describe(field)}.`;
    }
    return null;
  }

  function valueProblem(spec: LookSpec, v: unknown, label: string): string | null {
    if (ok(spec, v)) return null;
    const object = typeof spec === "string" ? undefined : spec.object ?? spec.oneOf?.find(
      (alt): alt is Exclude<LookSpec, string> => typeof alt !== "string" && !!alt.object)?.object;
    if (object && isObj(v)) return objectProblem(object, v, label);
    return `${label} must be ${describe(spec)}.`;
  }

  function indexed(role: RoleId, key: LookKey, where: LookScope, path?: string): boolean {
    const spec = resolve(key)?.spec;
    return typeof spec === "object" && spec.reader === "markup" && roles.has(role) && lookSpecOn(spec, role) !== null
      && indexedMarkup.some(d => d.scope === where && d.role === role && d.key === key && (path === undefined || d.path === path));
  }

  function validate(v: unknown, where: LookScope, apart = false): DynIssue[] {
    const issues: DynIssue[] = [];
    const add = (path: string, message: string) => { issues.push({ path, code: "invalid_look", message }); };
    if (!isObj(v)) {
      add("", "Looks must be a set of page elements, each with its own look settings.");
      return issues;
    }
    for (const [role, settings] of Object.entries(v)) {
      if (role === CUSTOM_STYLING) {
        if (where === "part") add(role, "Custom styling can be set on a theme or a funnel, not on a single part.");
        else if (typeof settings !== "string" || settings.length > CUSTOM_STYLING_MAX) {
          add(role, `Custom styling must be text of at most ${CUSTOM_STYLING_MAX} characters.`);
        } else if (UNSAFE_STYLING.test(settings)) {
          // Trust boundary (review security must): the text is written inside a <style> element on live pages.
          add(role, "Custom styling cannot contain \"<\", \"@import\", \"@font-face\", \"url(\", \"image-set(\", \"src:\", \"＠\" or backslash escapes.");
        }
        continue;
      }
      if (!roles.has(role)) { add(role, `"${role}" is not a known page element.`); continue; }
      if (!isObj(settings)) { add(role, `The look of ${words(role)} must be a set of look settings.`); continue; }
      for (const [key, value] of Object.entries(settings)) {
        const path = `${role}.${key}`;
        const hit = resolve(key);
        if (!hit) { add(path, `"${key}" is not a known look setting.`); continue; }
        const spec = lookSpecOn(hit.spec, role);
        if (role === "slot" && hit.info.base === "place.row" && where !== "part") {
          add(path, "Row placement can only be set on a single part.");
          continue;
        }
        if (frameMarkup(role, hit.info.base, shape) && (where !== "funnel" || key !== hit.info.base)) {
          add(path, `${hit.label} can only be set on the page frame.`);
          continue;
        }
        if (spec === null) {
          add(path, `${hit.label} is not offered on the ${words(role)}.`);
          continue;
        }
        if (value === null || value === undefined) {
          add(path, `${hit.label} is empty. Leave it out to use the default.`);
          continue;
        }
        if (isObj(value) && Object.hasOwn(value, "items")) {
          if (!indexed(role, key, where) || Object.keys(value).length !== 1 || !isObj(value.items)
            || !Object.keys(value.items).length) {
            add(path, `${hit.label} cannot use this list of item settings.`);
            continue;
          }
          for (const [index, item] of Object.entries(value.items)) {
            if (!ITEM_INDEX.test(index) || !Number.isSafeInteger(Number(index))) {
              add(path, "Use a zero-based whole number for each item.");
              continue;
            }
            const problem = valueProblem(spec, item, hit.label);
            if (problem) add(`${path}.items.${index}`, problem);
          }
          continue;
        }
        if (indexedMarkup.some(d => d.role === role && d.key === hit.info.base)) {
          add(path, `${hit.label} must be set per item.`);
          continue;
        }
        const extra = where === "part" && (partForms.get(`${role}:${hit.info.base}`) ?? partForms.get(hit.info.base));
        const problem = valueProblem(extra ? { oneOf: [spec, extra] } : spec, value, hit.label);
        if (problem) add(path, problem);
        else if (!apart && typeof spec === "object" && spec.mark !== undefined && value === spec.mark
          && !SHADOW_NUMBERS.some(name => settings[name + key.slice(hit.info.base.length)] != null)) {
          add(path, `${hit.label} has no shadow number beside it. Set a number too, or leave it out.`);
        }
      }
    }
    return issues;
  }

  return { resolve, indexed, validate };
}

/** The rule of `spec` on `role`: null when it is not offered there (`not_on`; v2 `enum_per_role` without the role). */
export function lookSpecOn(spec: LookSpec, role: string): LookSpec | null {
  if (typeof spec !== "object") return spec;
  if (spec.only_role && spec.only_role !== role) return null;
  if (spec.not_on?.includes(role) || (spec.roles && !spec.roles.includes(role))) return null;
  // only_on also lists state names, which resolve() checks before role selection.
  if (spec.only_on?.some(name => LOOK_ROLES.includes(name)) && !spec.only_on.includes(role)) return null;
  if (spec.enum_per_role === undefined) return spec;
  const values = Object.hasOwn(spec.enum_per_role, role) ? spec.enum_per_role[role] : undefined;
  return values === undefined ? null : { enum: values };
}

/** Scalar markup drawn only by the funnel's frame, even on a role also used by parts. */
export function frameMarkup(role: string, key: string, shape: LookShape = LOOK_SHAPE): boolean {
  const fields = shape.field_forms?.frame_markup;
  return !!fields && Object.hasOwn(fields, role) && fields[role]!.includes(key);
}

const SHIPPED = lookValidator(LOOK_SHAPE);
export const indexedLookOffered = SHIPPED.indexed;

/** Parses a stored look key ("box.fill.colour", "text.size@desktop", "state.picked.fill", "motion.in.curve",
 *  "place.above_after.headline"); null when it is not one of the shape's keys. */
export function parseLookKey(key: string): LookKeyInfo | null {
  return SHIPPED.resolve(key)?.info ?? null;
}

/** Look values per role: the shape's `values` (place.above_after.<role> counted once) + every state × state value +
 *  every motion phase × motion value, less the v2 pairs a value's only_on / only_on_phase leaves out (= count.total). */
export function lookKeyCount(): number {
  const s = LOOK_SHAPE;
  const pairs = (names: readonly string[], values: Readonly<Record<string, LookSpec>>, field: "only_on" | "only_on_phase") =>
    names.reduce((n, name) => n + Object.values(values).filter(v => typeof v !== "object" || v[field]?.includes(name) !== false).length, 0);
  return Object.keys(s.values).length + pairs(s.states.names, s.states.values, "only_on") + pairs(s.motion.phases, s.motion.values, "only_on_phase");
}

/** Shape and range check of stored looks `{ [role]: { [key]: value } }` at a scope. Unknown role or key, a wrong
 *  value and a null value (not storable: the save layer turns null into removal) are issues; an empty role object is
 *  allowed. `custom_styling` (text, at most 20000 characters) is allowed for a theme or a funnel, never on a part. */
/** Whether `key` is offered on `role` (a known key not excluded by its `not_on`); the panel and check 7 skip the rest. */
export function lookKeyOffered(role: string, key: string): boolean {
  // Keep legacy tick keys readable, even where the editor has no mark to offer.
  const base = key.split("@")[0]!;
  if (/^state\.\w+\.tick$/.test(base) &&
      (base !== "state.picked.tick" || !["answer_card", "answer_tick", "unit_switch"].includes(role))) return false;
  const spec = SHIPPED.resolve(key)?.spec;
  return LOOK_ROLES.includes(role) && spec !== undefined && lookSpecOn(spec, role) !== null;
}

const FRAME_DRAWN = LOOK_SHAPE.frame_drawn as Readonly<Record<string, readonly string[]>>;
/** Values of a frame element that are written back into the frame's settings (reader.ts): the frame's own code draws
 *  them on this element, the sheet does not. A "@phone" or "@desktop" twin has no such setting and stays CSS. */
export const frameDrawn = (role: string, key: string, values?: object): boolean =>
  Object.hasOwn(FRAME_DRAWN, role) && FRAME_DRAWN[role]!.includes(key) &&
  // The frame knows one value for every width: with a twin the sheet draws them all.
  !(values && LOOK_TWINS.some(suffix => Object.hasOwn(values, key + suffix)));
const LOOK_TWINS = [LOOK_SHAPE.desktop.suffix, LOOK_SHAPE.phone.suffix];

/** `apart`: the settings are checked one by one, or are only what a save changes: a mark's numbers may stand elsewhere. */
export function validateLook(v: unknown, where: LookScope, apart?: boolean): DynIssue[] {
  return SHIPPED.validate(v, where, apart);
}

/** `held`: nothing is wrong with this setting; it was held back because of another one, whose reason it carries. */
export interface Refused { role: RoleId; key: LookKey; reason: string; held?: true }

/** Check each setting independently so one refusal never removes a valid sibling. */
export function checkLookKeys(looks: Looks, scope: LookScope): { kept: Looks; refused: Refused[] } {
  const kept: Looks = {};
  const refused: Refused[] = [];
  if (!isObj(looks)) {
    const issue = validateLook(looks, scope)[0]!;
    return { kept, refused: [{ role: "", key: "looks", reason: issue.message }] };
  }
  for (const [role, settings] of Object.entries(looks)) {
    // Validate the whole entry when it has no individual settings to check.
    if (role === CUSTOM_STYLING || !LOOK_ROLES.includes(role) || !isObj(settings)) {
      const [issue] = validateLook({ [role]: settings }, scope);
      if (issue) refused.push({ role, key: role, reason: issue.message });
      else kept[role] = settings;
      continue;
    }
    const entries = Object.entries(settings);
    if (!entries.length) kept[role] = {};
    for (const [key, value] of entries) {
      const [issue] = validateLook({ [role]: { [key]: value } }, scope, true);
      if (issue) refused.push({ role, key, reason: issue.message });
      else (kept[role] ??= {})[key] = value;
    }
  }
  return { kept, refused };
}

/** Fingerprint the shipped JSON before runtime normalisation. Arrays retain their order. */
export function shapeHash(): string {
  const canonical = JSON.stringify(shapeJson, (_key, value: unknown) => isObj(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value);
  return sha256Hex(new TextEncoder().encode(canonical));
}

// SHA-256 (FIPS 180-4 §6.2). The Worker needs the digest synchronously.
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(bytes: Uint8Array): string {
  // Append one bit, zero padding and the big-endian 64-bit message length.
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(bytes.length) * 8n);

  const state: [number, number, number, number, number, number, number, number] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!, y = w[i - 2]!;
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      w[i] = w[i - 16]! + s0 + w[i - 7]! + s1;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      const sum1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const sum0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const t1 = h + sum1 + ((e & f) ^ (~e & g)) + SHA256_K[i]! + w[i]!;
      const t2 = sum0 + ((a & b) ^ (a & c) ^ (b & c));
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    const block = [a, b, c, d, e, f, g, h];
    for (let i = 0; i < 8; i++) state[i] = (state[i]! + block[i]!) >>> 0;
  }
  return state.map(word => word.toString(16).padStart(8, "0")).join("");
}
