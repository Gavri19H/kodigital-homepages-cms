// The look sheet (draw-api v1 §4 lookCss / lookAttrs, §8): THE ONLY CSS writer for stored look values, used by all four
// drawing places (visitor page, editor canvas, Studio preview, Play). Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language" — a role is a designless element; this file turns the
// design language stored for it into CSS rules aimed at the role's elements (look/roles/<role>.ts).
// Rule form (read back by dyn-look-i4-four-places' lookDeclarations): `<scope root> <role selector>[state suffix]{…}`,
// desktop twins in ONE trailing `@container lg-page (min-width: <desktopMin>){…}` block (never @media: the editor
// canvas is narrower than the page), preceded by `body:has(<scope>){container:lg-page / inline-size}` (lg-page exists today only
// on frames with a page-level Columns/Grid). S2 lead review (F3, F4, m3, m4), overriding the draft brief: every
// declaration ends with !important (the look must beat inline colours, id-level frame rules and stick.ts' !important
// rules); a part's rules stay heavier (the [data-lg-look] tag) and are written after the theme's (precedence part >
// funnel > theme). The places pass one shared root `:is(#lg-funnel-root,.lg-preview)`: an element that is the root
// (the page) is written as the root itself, and every selector — each part of a comma-list state pattern too — starts
// with it. Element model v1 (draw-api §5): "frame" / "page" elements are theme scope only (skipped with a part
// scope); a `pseudo` is written last (<selector><state suffix><pseudo>, also in above_after, state and desktop rules); a
// `within` element is written `:where(<container element>) <selector>` once per container element, so at the same
// level it beats a plain role on the same element by shape order alone, and any part rule beats it; an ancestor-state
// part (no "&") is written as given, the part tag on its first compound or in front. Every value is checked with
// validateLook first; a failing value is skipped, nothing throws.
// Choices the interface leaves open: box.fill.type "solid" writes nothing of its own (no background-image:none, so a
// design's built-in background images such as the dropdown chevron stay); a gradient's missing colour is
// transparent and its missing angle 180deg; box.overlay.* supplies variables on the bar and paints a declared
// overlay pseudo-element on its host; state time_ms / curve are the
// transition-duration / transition-timing-function longhands (the built-in transition property list stays);
// text.decoration is text-decoration-line; place.align is align-items; motion values are custom properties with
// their CSS unit (px, ms). Pure: no I/O; runs in the Worker, the editor and tests.
// Extension points (draw-api §10, look/extras.ts): a role's registered role extras (CR-S9-8) are written right after
// that role's rules at the same level; the sheet extras of custom_styling (CR-S9-2) right after all of lookCss's own
// rules, theme scope only. Nothing registered → the same bytes as without them.
import { funnelColourCss, isFunnelColour, ownColourInk } from "../designs/colour";
import { COLUMN_TRACKS } from "../designs/default-funnel/styles";
import { getFunnelDesign } from "../designs/registry";
import {
  THEME_RECORD_FIELD_HEIGHT_TO_MIN_HEIGHT as PART_HEIGHT, THEME_RECORD_FONT_STACKS, followTheme, isThemeRecordFontName,
  compositeHexOver, contrastRatioAA, readButtonStyle, scaleCssLength, themeTextSize, type EffectiveFunnelDesign, type ThemeRecord,
} from "../designs/theme";
import { L3_CONTAINER_TYPES } from "../dynamic/l3/options";
import { snapHeightPx } from "../dynamic/r6-m04/height";
import { write as writeBox } from "./css-v2/box";
import { write as writeMotion } from "./css-v2/motion";
import { write as writePlacement } from "./css-v2/placement";
import { spinnerRing, write as writeStates } from "./css-v2/states";
import { lookRoleExtras, lookSheetExtras, validateLook as validateWithExtras, type LookRoleExtra } from "./extras";
import { rowsForKey } from "./map/index";
import { effectiveLook, exclusivePartners } from "./project";
import { ROLES, THEME_ONLY_PARTS, endsWithSelector, splitSelectorList, type RoleDef } from "./roles";
import {
  CUSTOM_STYLING, LOOK_ROLES, LOOK_SHAPE, RADIUS_STEPS, SPACE_STEPS, STATE_NAMES, frameDrawn, parseLookKey, validateLook,
  type LookValue, type LookValues, type Looks, type RoleId,
} from "./shape";

/** Where a look sheet is drawn (RQ-P04-32): the visitor page, the Studio canvas, Play or a script-free preview. */
export type LookPlace = "page" | "canvas" | "play" | "preview";
export interface LookCssOptions {
  place?: LookPlace;
  /** The theme's Reduce motion: false only when the theme or the funnel turned it off. */
  reduce?: boolean;
  /** `[data-lg-look="<id>"]` (lookAttrs): the rules apply only inside / on that part. Absent = theme scope. */
  partScope?: string;
  /** The role registry; default the shipped one (look/roles/index.ts). Tests pass synthetic roles. */
  roles?: readonly RoleDef[];
  /** The same resolved design as the chrome sheet. */
  design?: EffectiveFunnelDesign;
  /** X41 only removes the design's default question-card fill. */
  hasCardBackground?: boolean;
  /** The part stores an older badge text colour (l9/badge.ts), which its box carries: the badge keeps that one. */
  badgeText?: boolean;
}
/** v2 (@phone): mobileMax is read when given (callers pass the design's breakpoints, which carry it). */
export interface LookBreakpoints { desktopMin: string; mobileMax?: string }

export type LookCssDecl = readonly [property: string, value: string];
type Decl = LookCssDecl;
export interface LookCssContext {
  role: RoleId;
  /** Unset only in a sheet with no place, such as the part tag probe. */
  place?: LookPlace;
  /** False = the theme moves also on a phone that asks for less movement. */
  reduce?: boolean;
  /** Only the part tag probe can draw conditional text without knowing the design. */
  design?: EffectiveFunnelDesign;
  /** One role can draw elements with different theme sizes, even in the same pass. */
  textBase?(selector: string): string;
  /** Phone writers can reset a base value even when this pass has no stored twins. */
  phone?: true;
  /** The part has a maximum width of its own, also on an element that draws only the width. */
  ownMaxWidth?: boolean;
  /** A row or stack must cancel wrapping set by the base layout. */
  baseWrap?: boolean;
  /** The key is stored in this pass (base keys, or the @desktop / @phone twins without their suffix). */
  has(key: string): boolean;
  /** In either responsive pass a key without a twin falls back to its base value so a rule that rewrites a whole
   *  property (gradient, shadow, corners) keeps the other parts. */
  get(key: string): LookValue | undefined;
}
type Ctx = LookCssContext & Pick<LookCssOptions, "hasCardBackground" | "badgeText">;
/** One writer: called when any of its keys is stored in the pass. */
export interface LookCssEntry { keys: readonly string[]; write(c: LookCssContext): LookCssDecl[] }
type Entry = LookCssEntry;

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const DESKTOP_MIN = /^\d+(?:\.\d+)?(?:px|em|rem)$/;
const AFTER = "place.above_after.";
const AFTER_KEY = "place.above_after.<role>";

// The shape admits numbers in px and complete lengths (em/rem or a resolved theme step).
const CASING = { none: "none", upper: "uppercase", lower: "lowercase", title: "capitalize" };
const px = (v: LookValue | undefined) => typeof v === "string" ? v : `${Number(v ?? 0)}px`;
const sideMargin = (v: LookValue) => v === "auto" ? v : px(v);
// The fixed caps in presets.ts WIDTH_PRESET_CSS. Full leaves the original part root alone.
const PART_WIDTH = { s: "300px", m: "384px", l: "480px" };
const TEXT_ALIGN = { start: "left", center: "center", end: "right" };
// v2 rule T-n (CR-S2-24 condition 2): a theme step name is drawn here only, as the theme's own variable
// (var(--lg-space-<step>) / var(--lg-radius-<step>), shape "space_step" / "radius_step"), picked by the key's own rule:
// the two scales share names (sm, md, lg, xl). No reader, panel or role file ever gets the resolved value.
const STEP_KIND: ReadonlyMap<string, { kind: "space" | "radius"; steps: readonly string[] }> = new Map(
  Object.entries(LOOK_SHAPE.values).flatMap(([key, spec]): [string, { kind: "space" | "radius"; steps: readonly string[] }][] => {
    const alts = typeof spec === "object" ? spec.oneOf ?? [] : [];
    return alts.includes("space_step") ? [[key, { kind: "space" as const, steps: SPACE_STEPS }]]
      : alts.includes("radius_step") ? [[key, { kind: "radius" as const, steps: RADIUS_STEPS }]] : [];
  }));
const stepped = (key: string, v: LookValue): LookValue => {
  if (key === "place.above" && typeof v === "string" && v.startsWith("-")) return `calc(-1 * var(--lg-space-${v.slice(1)}))`;
  const step = STEP_KIND.get(key);
  return step && typeof v === "string" && step.steps.includes(v) ? `var(--lg-${step.kind}-${v})` : v;
};
/** Colour: a theme colour role → var(--lg-dyn-role-<role>) and an own_RRGGBB pick → #RRGGBB (designs/colour.ts
 *  funnelColourCss), a hex colour as given. */
const colour = (v: LookValue | undefined, missing = "currentColor", base = "transparent"): string =>
  isObj(v) ? `color-mix(in srgb,${colour(v.colour as string)} ${v.strength}%,${base})`
    : typeof v !== "string" ? missing : isFunnelColour(v) ? funnelColourCss(v) : v;
// The card and its border use the same backing colour as cardTint in dynamic/l3/options.ts.
const CARD_BASE = "var(--lg-dyn-role-card_background,#fff)";
const curve = (v: LookValue) => Array.isArray(v) ? `cubic-bezier(${v.join(",")})` : String(v);
const font = (v: LookValue) => isThemeRecordFontName(v) ? THEME_RECORD_FONT_STACKS[v] : "inherit";
const one = (key: string, property: string, css: (v: LookValue) => string): Entry =>
  ({ keys: [key], write: c => [[property, css(c.get(key)!)]] });
const pick = (table: Readonly<Record<string, string>>) => (v: LookValue) => table[String(v)] ?? String(v);
/** A custom property only for these roles (CR-S3-1: chart colours as --lg-dyn-visuals-*, in the same rule). */
const visual = (c: Ctx, role: RoleId, name: string, value: string): Decl[] => c.role === role ? [[name, value]] : [];

/** The tick in front of a list line is a line drawing one text size wide. The old Icon size and Icon colour set its width,
 *  height and stroke (dynamic/iconlist/client/css.ts), so a look sets the same, not a font size and a text colour. */
const tickDrawing = (decls: readonly Decl[]): Decl[] => decls.flatMap(([p, v]): Decl[] =>
  p === "font-size" ? [["width", v], ["height", v]] : p === "color" ? [["stroke", v]] : [[p, v]]);

const CORNERS = [
  ["box.corners.tl", "border-top-left-radius"], ["box.corners.tr", "border-top-right-radius"],
  ["box.corners.br", "border-bottom-right-radius"], ["box.corners.bl", "border-bottom-left-radius"],
] as const;
const SHADOW = ["box.shadow.x", "box.shadow.y", "box.shadow.blur", "box.shadow.spread", "box.shadow.colour"] as const;

/** @internal The v1 value → CSS table, in shape order. `values` covers every v1 `values` key (place.above_after.<role>
 *  is drawn in its own @scope, X32), `states` every state value (key state.<name>.<value>), `motion` every motion
 *  value (custom property --lg-look-play-<phase>-<value>). The L1 test enumerates the shape against it. */
export const LOOK_CSS_TABLE: {
  values: readonly Entry[];
  states: Readonly<Record<string, (v: LookValue) => Decl[]>>;
  motion: Readonly<Record<string, (v: LookValue) => string>>;
} = {
  values: [
    {
      keys: ["box.fill.type", "box.fill.colour", "box.fill.colour2", "box.fill.angle"],
      write: c => {
        const out: Decl[] = [];
        if (c.has("box.fill.colour")) {
          const fill = colour(c.get("box.fill.colour"), "transparent", CARD_BASE);
          out.push(["background-color", fill], ...visual(c, "chart_drawing", "--lg-dyn-visuals-fill", fill));
        }
        if (c.get("box.fill.type") === "gradient") {
          out.push(["background-image", `linear-gradient(${Number(c.get("box.fill.angle") ?? 180)}deg, `
            + `${colour(c.get("box.fill.colour"), "transparent", CARD_BASE)}, ${colour(c.get("box.fill.colour2"), "transparent", CARD_BASE)})`]);
        }
        return out;
      },
    },
    one("box.overlay.colour", "--lg-look-overlay-colour", v => colour(v)),
    one("box.overlay.direction", "--lg-look-overlay-direction", String),
    one("box.border.width", "border-width", px),
    {
      keys: ["box.border.colour"],
      write: c => {
        const line = colour(c.get("box.border.colour"), "currentColor", CARD_BASE);
        return [["border-color", line], ...visual(c, "chart_drawing", "--lg-dyn-visuals-line", line)];
      },
    },
    one("box.border.style", "border-style", String),
    {
      // corners.all first, then each corner (a corner wins); a desktop `all` rewrites border-radius, so the corners
      // set for mobile are written again after it.
      keys: ["box.corners.all", ...CORNERS.map(([k]) => k)],
      write: c => {
        const all = c.has("box.corners.all");
        const out: Decl[] = [];
        if (all) {
          const radius = px(c.get("box.corners.all"));
          out.push(["border-radius", radius], ...visual(c, "chart_drawing", "--lg-dyn-visuals-segment-corners", radius));
        }
        for (const [key, property] of CORNERS) {
          if (c.has(key) || (all && c.get(key) !== undefined)) out.push([property, px(c.get(key))]);
        }
        return out;
      },
    },
    {
      // One box-shadow; a missing part is 0 (offsets, blur, spread) or currentColor (colour).
      keys: SHADOW,
      write: c => c.has("box.shadow.step") && c.get("box.shadow.step") !== "own" ? [] :
        [["box-shadow", `${SHADOW.slice(0, 4).map(k => px(c.get(k))).join(" ")} ${colour(c.get("box.shadow.colour"))}`]],
    },
    one("box.pad.top", "padding-top", px),
    one("box.pad.right", "padding-right", px),
    one("box.pad.bottom", "padding-bottom", px),
    one("box.pad.left", "padding-left", px),
    one("text.font", "font-family", font),
    one("text.size", "font-size", px),
    one("text.weight", "font-weight", String),
    {
      keys: ["text.colour"],
      write: c => {
        const text = c.get("text.colour");
        let ink = colour(text);
        if (text === "auto") {
          const fill = c.get("box.fill.colour") ?? "card_background";
          const surface = colour(fill, "transparent", CARD_BASE);
          ink = isFunnelColour(fill) ? `var(--lg-dyn-ink-on-${fill},contrast-color(${surface}))`
            : ownColourInk(surface.replace(/^#/, "own_")) ?? `contrast-color(${surface})`;
        }
        // X40: the steps script dims a step label that has no colour of its own (l6/progress-colours.ts stepLabelColours,
        // opacity 0.6); a stored label colour is that label's own colour, as the frame's upcoming colour was before X34.
        return [["color", ink], ...visual(c, "chart_label", "--lg-dyn-visuals-labels", ink), ...visual(c, "progress_label", "opacity", "1")];
      },
    },
    one("text.letter_spacing", "letter-spacing", px),
    // "<n>px" as given, "<n>x" (times the text size) → unitless <n>
    one("text.line_height", "line-height", v => String(v).replace(/^(-?[\d.]+)x$/, "$1")),
    one("text.case", "text-transform", pick(CASING)),
    one("text.italic", "font-style", v => v === true ? "italic" : "normal"),
    one("text.decoration", "text-decoration-line", pick({ none: "none", underline: "underline", strike: "line-through" })),
    {
      keys: ["text.align"],
      write: c => {
        const align = c.get("text.align");
        if (typeof align === "string") return [["text-align", align]];
        // FORM admits only headline placements. The resolved design carries the non-enumerable theme flag.
        if (!isObj(align) || (c.design && !followTheme(c.design))) return [];
        return [["text-align", TEXT_ALIGN[align.follow_theme as keyof typeof TEXT_ALIGN]]];
      },
    },
    {
      // R7: how glyph edges are smoothed. "antialiased" is the original walk's body setting (thinner strokes than the
      // browser's default, most visible as light text on dark); it is inherited, so the page role carries it to all text.
      keys: ["text.smoothing"],
      write: c => c.get("text.smoothing") === "antialiased"
        ? [["-webkit-font-smoothing", "antialiased"], ["-moz-osx-font-smoothing", "grayscale"]]
        : [["-webkit-font-smoothing", "auto"], ["-moz-osx-font-smoothing", "auto"]],
    },
    // Lines of about the same length. The design evens out only .lg-headline (default-funnel/styles.ts), so nothing stored =
    // drawn as before. The longhand, because text-wrap would also let a text wrap that must stay on one line.
    one("text.balance", "text-wrap-style", v => v === true ? "balance" : "auto"),
    {
      // The own width of a field or an answer list never makes it wider than its place.
      // A maximum width of its own decides instead, also one stored for every screen beside a width for the phone.
      // A set size beats the lowest size of the unit buttons (r6-p03 appearance.ts: 5rem wide, 36px high).
      keys: ["size.width"],
      write: c => {
        const width = pick({ fill: "100%", fit: "fit-content" })(c.get("size.width")!);
        return [["width", width],
          ...((c.role === "input" || c.role === "answer_list") && width.endsWith("px") && !c.ownMaxWidth ? [["max-width", "100%"] as const] : []),
          ...(c.role === "unit_switch" ? [["min-width", width === "auto" ? "auto" : "0"] as const] : [])];
      },
    },
    {
      keys: ["size.height", "size.min_height"],
      write: c => {
        const height = c.get("size.height");
        const min = c.get("size.min_height");
        const minimum = typeof min === "number" ? px(min) : isObj(min) ? px(snapHeightPx(min.custom_px as number))
          : PART_HEIGHT[min as keyof typeof PART_HEIGHT];
        const out: Decl[] = [];
        // A card and its text must grow together when the words wrap. A group
        // height alone is also a minimum. Keep both floors across responsive overrides.
        const grow = c.role === "group_box" || c.role === "info_card" || (minimum &&
          (c.role === "info_card_text" || c.role === "chart_label"));
        if (typeof height === "string" && grow) {
          const floor = !minimum || height === minimum ? height : height === "auto" ? minimum : `max(${height},${minimum})`;
          out.push(["height", "auto"], ["min-height", floor]);
        } else {
          if (c.has("size.height")) {
            out.push(["height", String(height)]);
            // An exact canvas page height takes precedence over the device floor.
            if (c.role === "page" && c.place === "canvas" && height !== "auto") out.push(["min-height", "0"]);
            // Lift the design's answer picture cap only for a saved height.
            if (c.role === "answer_picture" && height !== "auto") out.push(["max-height", "none"]);
            // A set size beats the lowest size of the unit buttons (see size.width).
            if (c.role === "unit_switch") out.push(["min-height", height === "auto" ? "auto" : "0"]);
          }
          if (c.has("size.min_height")) out.push(["min-height", minimum]);
        }
        if (!c.has("size.min_height") || typeof min === "number") return out;
        // Classic fields and choice items already size their own boxes (presets.ts sizeStyleEntries).
        if (c.role !== "input" && c.role !== "answer_card" && c.get("size.box_sizing") === undefined) {
          out.push(["box-sizing", "border-box"]);
        }
        return out;
      },
    },
    {
      keys: ["size.max_width"],
      write: c => {
        const width = c.get("size.max_width");
        if (width === "full") return [];
        if (width === "content") return [["max-width", getFunnelDesign().content.maxWidth]];
        if (typeof width === "string" && width.endsWith("%")) return [["max-width", width]];
        if (width === "none" || typeof width === "number") return [["max-width", width === "none" ? width : px(width)]];
        // FORM has already constrained custom widths to resolveFieldSize's 4px grid and bounds.
        const cap = isObj(width) ? px(width.custom_px as number) : PART_WIDTH[width as keyof typeof PART_WIDTH];
        return [["max-width", cap], ["margin-inline", "auto"]];
      },
    },
    {
      keys: ["size.max_height"],
      write: c => {
        const height = px(c.get("size.max_height"));
        const cap: Decl[] = [["max-height", height]];
        if (c.role === "answer_list") {
          // A percentage of an auto-height question has no definite reference.
          // Use the answers' natural height, with a viewport fallback for older browsers.
          if (height.endsWith("%")) {
            cap.push(["max-height", height.slice(0, -1) + "vh"],
              ["max-height", `calc-size(max-content, size * ${parseFloat(height) / 100})`]);
          }
          cap.push(["overflow-y", "auto"]);
        }
        return cap;
      },
    },
    one("place.above", "margin-top", px),
    one("place.below", "margin-bottom", px),
    one("place.left", "margin-left", sideMargin),
    one("place.right", "margin-right", sideMargin),
    {
      keys: ["place.align"],
      write: c => {
        const align = String(c.get("place.align"));
        return c.role === "body_text" && align !== "stretch"
          ? [["text-align", align]] : [["align-items", align]];
      },
    },
    {
      keys: ["place.gap"],
      write: c => {
        const gap = px(c.get("place.gap"));
        return [["gap", gap], ...visual(c, "chart_drawing", "--lg-dyn-visuals-segment-gap", gap)];
      },
    },
    {
      keys: ["place.layout"],
      write: c => {
        const layout = c.get("place.layout");
        if (layout === "grid") return [["display", "grid"]];
        const out: Decl[] = [["display", "flex"], ["flex-direction", layout === "stack" ? "column" : "row"]];
        if (layout === "wrap" || c.baseWrap) out.push(["flex-wrap", layout === "wrap" ? "wrap" : "nowrap"]);
        return out;
      },
    },
    {
      keys: ["place.columns"],
      write: c => {
        const cols = c.get("place.columns");
        if (cols === "auto") {
          // Automatic sizing preserves the grid's column count at each width.
          const count = c.phone ? "var(--lg-gc-cols-m,1)" : "var(--lg-gc-cols-d,3)";
          return [["grid-template-columns", `repeat(${count},auto)`], ["justify-content", "center"]];
        }
        return [["grid-template-columns", typeof cols === "string" ? cols.split(":").map(n => n + "fr").join(" ")
          : `repeat(${cols},minmax(0,1fr))`]];
      },
    },
    // Drawn inside an @scope (afterScope, X32: where r's element is drawn right above), never in the element's own rule.
    one(AFTER_KEY, "margin-top", px),
  ],
  states: {
    fill: v => [["background-color", colour(v, "transparent", CARD_BASE)]],
    border_colour: v => [["border-color", colour(v, "currentColor", CARD_BASE)]],
    border_width: v => [["border-width", px(v)]],
    shadow: v => [["box-shadow", isObj(v)
      ? `${px(v.x as number)} ${px(v.y as number)} ${px(v.blur as number)} ${px(v.spread as number)} ${colour(v.colour as LookValue)}`
      : "none"]],
    text_colour: v => [["color", colour(v)]],
    text_weight: v => [["font-weight", String(v)]],
    opacity: v => [["opacity", String(v)]],
    scale: v => [["transform", `scale(${Number(v)})`]],
    filter: v => [["filter", v === "invert" ? "invert(1)" : "none"]],
    tick: v => [["--lg-look-tick", String(v)]],
    time_ms: v => [["transition-duration", `${Number(v)}ms`]],
    curve: v => [["transition-timing-function", curve(v)]],
  },
  motion: {
    type: String,
    distance: px,
    duration_ms: v => `${Number(v)}ms`,
    delay_ms: v => `${Number(v)}ms`,
    curve,
  },
};

// X56: state.<state>.tick drawn where a role element names its tick label (RoleElement.tick): "show" = the tick the
// saved theme's card look draws (dynamic/l5/card-look.ts selectedCss), "hide" = none even when that field draws one,
// "none" = nothing written (the field decides). The label is Plain (inline), Pill (grid) or Band (flex) per the theme,
// which this sheet cannot see, so each declaration is the one a label needs and inert in the other two: the leading
// space shows only inline (a block's line drops it; nowrap keeps the tick on the word, as the no-break space did), the
// widths only on the Pill's grid ends, flex-basis content keeps the Band's tick its own width. "hide" draws no ::after;
// the Pill's right end stays as wide as its 1em left end (both are 1fr columns of its grid).
const TICK: Readonly<Record<string, { before: Decl[]; after: Decl[] }>> = {
  show: { before: [["width", "1.75em"]], after: [["content", '" \\2713"'], ["white-space", "nowrap"], ["flex", "0 0 content"],
    ["text-align", "center"], ["width", "1.75em"]] },
  hide: { before: [["width", "1em"]], after: [["content", "none"]] },
};
const BASE_ENTRIES = LOOK_CSS_TABLE.values.filter(e => !e.keys.includes(AFTER_KEY));
const AFTER_ENTRY = LOOK_CSS_TABLE.values.find(e => e.keys.includes(AFTER_KEY))!;
const STATE_ENTRIES = Object.entries(LOOK_CSS_TABLE.states);
const MOTION_ENTRIES = Object.entries(LOOK_CSS_TABLE.motion);
const PHASES: readonly string[] = LOOK_SHAPE.motion.phases;

// --- selectors -------------------------------------------------------------------------------------------------------

/** Index where the first compound of `sel` ends (first top-level space or combinator). */
function firstCompoundEnd(sel: string): number {
  let depth = 0, quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i]!;
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; continue; }
    if (ch === "\\") { i++; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0 && (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")) return i;
  }
  return sel.length;
}
/** Index where the last compound of `sel` starts. */
function lastCompoundStart(sel: string): number {
  let start = 0, depth = 0, quote = "", gap = false;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i]!;
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; continue; }
    if (depth === 0 && (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")) { gap = true; continue; }
    if (gap) { start = i; gap = false; }
    if (ch === "\\") i++;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
  }
  return start;
}
/** The alternatives of a root given as one `:is(…)` / `:where(…)` compound; [] otherwise. */
function rootAlternatives(own: string): string[] {
  const open = own.startsWith(":is(") ? 3 : own.startsWith(":where(") ? 6 : -1;
  if (open < 0) return [];
  let depth = 0;
  for (let i = open; i < own.length; i++) {
    if (own[i] === "(") depth++;
    else if (own[i] === ")" && --depth === 0) return i === own.length - 1 ? splitSelectorList(own.slice(open + 1, i)) : [];
  }
  return [];
}
/** `<scope> <sel>`. When sel's first compound is the scope's own (last) compound — the page element #lg-funnel-root
 *  under scope #lg-funnel-root — or one of its alternatives — #lg-funnel-root under :is(#lg-funnel-root,.lg-preview) —
 *  the element IS the root: sel is written in the root's place. */
function scoped(scope: string, sel: string): string {
  if (!scope) return sel;
  const start = lastCompoundStart(scope);
  const own = scope.slice(start);
  const first = sel.slice(0, firstCompoundEnd(sel));
  const isRoot = (root: string) => first === root || (first.startsWith(root) && ".[:#".includes(first[root.length]!));
  if (isRoot(own)) return scope.slice(0, start) + sel;
  const alt = rootAlternatives(own).find(isRoot);
  return alt === undefined ? `${scope} ${sel}` : scope.slice(0, start) + own + sel.slice(alt.length);
}
/** One drawn element: its selector, its pseudo-element ("" for none) and, for a `within` element, one container
 *  element selector. */
interface El {
  sel: string; pseudo: string; container?: string; tick?: string; list?: string;
  inner?: boolean; ownLayout?: boolean; fixedEdge?: "bottom" | "top";
  only?: readonly string[]; sizedItem?: "shrink" | "share" | "pair";
  outOfFlowBefore?: string;
  listItem?: string;
  layoutBox?: "root" | "slot";
}
/** R-k: a listed element as its row-based container (`<list>:has(> <the element's own compound>)`). */
const asList = (el: El): El => {
  const item = el.listItem ?? el.sel;
  return { sel: `${el.list}:has(> ${item.slice(lastCompoundStart(item))})`, pseudo: "" };
};
/** R-k: the elements an above_after.<before> value is drawn on: listed elements as their container (after another role)
 *  or none (after their own role: the container's row-gap draws it, roleRules); the others as they are. */
const afterTargets = (els: readonly El[], before: string, role: string): El[] =>
  els.filter(el => !el.inner).flatMap(el => el.list === undefined ? [el] : before === role ? [] : [asList(el)]);

/** The role's elements drawn at this scope: "frame" / "page" elements only without a part scope; a `within` element
 *  once per element of its container role (none when the container has none; a pseudo-element holds nothing). */
function drawnElements(def: RoleDef, registry: ReadonlyMap<string, RoleDef>, partScope: string | undefined, layoutPart = false): El[] {
  const els = (def.elements ?? []).flatMap(({ part, selector: sel, pseudo: suffix, within, tick, list, ...flags }): El[] => {
    if (partScope && THEME_ONLY_PARTS.has(part) && def.id !== "popup" && def.id !== "progress_row") return [];
    const pseudo = suffix === "::before" || suffix === "::after" ? suffix : "";
    if (within === undefined) {
      let layoutBox: El["layoutBox"];
      if (layoutPart) {
        if (def.id === "slot" && !flags.only) layoutBox = "slot";
        if (def.id === "info_card" || def.id === "group_box" ||
            (def.id === "pinned_bar" && part === "part-sticky")) layoutBox = "root";
        // collapsible.ts appends each body to a direct item. Tag the Foldout root without adding specificity.
        if (def.id === "group_box" && part === "part-foldout") sel = `:where([data-lg-show-as="collapsible"]) > * > ${sel}`;
      }
      return [{ sel, pseudo, ...flags, tick, list: pseudo ? undefined : list, layoutBox }];
    }
    return (registry.get(within)?.elements ?? []).filter(c => !c.pseudo && !("only" in c && c.only))
      .map(c => ({ sel, pseudo, ...flags, container: c.selector }));
  });
  // The union of an item with its own layout and the same item with :not(that layout)
  // is the plain list item. Use it for relations, where :has() cannot contain another :has().
  for (const flow of els) {
    if (!flow.list || flow.ownLayout) continue;
    const at = flow.sel.indexOf(":not(", lastCompoundStart(flow.sel));
    if (at < 0) continue;
    const own = els.find(el => el.ownLayout && !el.listItem && el.list === flow.list &&
      flow.sel === `${el.sel.slice(0, at)}:not(${el.sel.slice(at)})`);
    if (own) flow.listItem = own.listItem = flow.sel.slice(0, at);
  }
  return els;
}
/** The element itself, `tag` on its part root: the container when there is one (`:where(<container>)<tag> <sel>`), else
 *  the element's first compound. */
function self(el: El, tag = ""): string {
  if (el.container !== undefined) return `:where(${el.container})${tag} ${el.sel}`;
  const end = firstCompoundEnd(el.sel);
  return el.sel.slice(0, end) + tag + el.sel.slice(end);
}
/** The editor's own box around the part the maker chose (ui-section-studio.ts ensureSelectionWrap). */
const CHOSEN = "[data-selection-wrap]";
/** What a question draws beside its tagged element (presets.ts): the label right before it, or before a tile style, the
 *  dropdown's box or the editor's; in a text field's box (.lg-field-boxed, one question each) the label and the error
 *  text, whatever the page scripts put around the field there. No more specificity than an element inside the tagged part. */
const BESIDE: readonly (readonly [string, (el: string, tag: string) => string[]])[] = [
  [".lg-label", (el, tag) => [`${el}:has(+ ${tag},+ style + ${tag},+ :where(.lg-field-boxed) ${tag},+ :where(${CHOSEN}) > ${tag},+ style + :where(${CHOSEN}) > ${tag})`,
    `:where(.lg-field-boxed):has(${tag}) > ${el}`]],
  ["p.lg-error", (el, tag) => [`:where(.lg-field-boxed):has(${tag}) > ${el}`]],
];
/** The selectors of `el`, each starting with the scope and ending with its pseudo-element; `wrap` puts the element in
 *  context (a state pattern part with "&"). A layout box is the tagged element itself or the direct child of its
 *  tagged placement wrapper (presets.ts scopeOnSlot). Other elements can be deeper inside the tagged part, and a
 *  question's label and error text can stand beside it (BESIDE). */
function forms(scope: string, el: El, partScope: string | undefined, wrap = (s: string) => s): string[] {
  const out = [wrap(self(el, partScope))];
  if (partScope && el.layoutBox !== "slot") {
    const ancestor = el.layoutBox === "root" ? `:where(.lg-el)${partScope} >` : partScope;
    out.push(`${ancestor} ${wrap(self(el))}`);
  }
  if (partScope) for (const [sel, places] of BESIDE) {
    if (el.sel.startsWith(sel)) out.push(...places(wrap(self(el)), partScope));
  }
  // The overlay host can be the scope root itself or a section inside it.
  if (scope && el.pseudo && el.only?.includes("box.overlay.stop")) {
    return out.map(sel => `:is(${scope},${scope} *):is(${sel})${el.pseudo}`);
  }
  return out.map(sel => scoped(scope, sel) + el.pseudo);
}
/** S0 X32 (§7): place.above_after.<before> is the gap below the element drawn right above, across wrappers. Written as
 *  an @scope (a selector cannot look back from an element into the block before it): the roots are the elements right
 *  after a shown element of <before>, or after a wrapper that ends with one (its last shown descendant, DOWN levels
 *  at most, never inside a box), past one hidden element at most; the scope is a root and its first shown descendants,
 *  CLIMB levels at most, never past a shown element and never into a box (its inside edge is what is drawn above
 *  there). null when <before> has no element. Checked in Chromium 147 (@scope: every engine since Firefox 146). A
 *  browser without @scope (Safari < 17.4, Chrome < 118) skips every block, lookSideCss's X32 zeroes too: the element
 *  keeps the spacing it has without the value (L1 "X32 fallback"). */
function afterScope(before: string, registry: ReadonlyMap<string, RoleDef>, includeEmptyTitle = false, target?: RoleDef): { at: string; prev: string; r: string } | null {
  const def = registry.get(before);
  if (!def) return null;
  const sels = [...new Set(drawnElements(def, registry, undefined)
    .filter(p => !p.pseudo && !p.inner && !p.only).map(p => p.listItem ?? p.sel))];
  if (!sels.length) return null;
  const r = `:is(${sels.join(",")})`;
  const { open, box } = boxesOf(registry);
  const downs = Array.from({ length: DOWN }, (_, d) => `> ${`*${LAST}${open} > `.repeat(d)}${r}${LAST}`);
  // A label skipped on the way to the preceding role cannot itself supply a gap.
  const shownLabel = sels.includes(LABEL) ? `:not(${LABEL}:has(+ ${HIDES_LABEL}))` : "";
  const prev = `:is(${r},*${open}:has(${downs.join(",")}))${SHOWN}${shownLabel}`;
  // Only the spacing reset can reach a skipped title. The stored gap still applies to the first shown path alone.
  const allowed = includeEmptyTitle ? `${FIRST},${EMPTY_TITLE}` : FIRST;
  const limits = [`:scope *:not(${allowed})`, `:scope ${"> * ".repeat(CLIMB)}> *`, ...box ? [`:scope ${box} *`, `:scope${box} *`] : []];
  // Follow transparent wrappers to the first group. Inside that group or
  // a card the preceding part is no longer the neighbour of a nested group.
  if (target?.id === "group_box") {
    const containers = [...target.elements, ...(registry.get("info_card")?.elements ?? [])];
    const boundary = `:is(${[...new Set(containers.map(el => el.selector))].join(",")})`;
    limits.push(`:scope ${boundary} *`, `:scope${boundary} *`);
  }
  return { at: `@scope (${SKIPS.map(([skip, then]) => `${prev} + ${skip}*${then}`).join(",")}) to (${limits.join(",")})`, prev, r: `${r}${SHOWN}` };
}
/** How afterScope finds the element drawn right above (check 7 finds it the same way in the page). */
export function lookAfterOrder(roles: readonly RoleDef[] = ROLES): { shown: string; hidden: string; label: string; hidesLabel: string;
  climb: number; down: number; box: string } {
  return { shown: SHOWN, hidden: HIDDEN, label: LABEL, hidesLabel: HIDES_LABEL, climb: CLIMB, down: DOWN,
    box: boxesOf(new Map(roles.map(r => [r.id, r]))).box };
}
/** `el` inside an afterScope (the root itself or below it): the scope is named, so no :scope is put in front. */
const inScope = (scope: string, el: El, partScope: string | undefined): string[] =>
  forms(scope, { ...el, sel: `${el.sel}:is(:scope,:scope *)` }, partScope);
/** One part of a state pattern for `el`: with "&" the element in its place; without "&" a complete ancestor-state
 *  selector for the element it ends with (the tag on its first compound, or in front); [] for another element. */
const stateForms = (scope: string, el: El, part: string, partScope: string | undefined): string[] =>
  part.includes("&") ? forms(scope, el, partScope, s => part.replaceAll("&", s))
    : endsWithSelector(part, el.sel) ? forms(scope, { sel: part, pseudo: el.pseudo }, partScope) : [];

// `display` is the one declaration without !important, on elements that are not [hidden]: the hidden
// attribute and a script's inline display:none must keep hiding a laid-out element (~72 such places in public/leadgen).
// :not([hidden]) goes before a trailing pseudo-element (nothing is ever written after one). Repeated selectors once.
const PSEUDO_END = /(::before|::after)?$/;
const rule = (list: readonly string[], decls: readonly Decl[]) => {
  const selectors = [...new Set(list)];
  const rest = decls.filter(([p]) => p !== "display");
  // Visibility can hide a laid-out element. Otherwise keep layout ahead of the inline-block fallback.
  const display = decls.find(([p, v]) => p === "display" && v === "none") ?? decls.find(([p]) => p === "display");
  return (rest.length ? `${selectors.join(",")}{${rest.map(([p, v]) => `${p}:${v}!important`).join(";")}}` : "") +
    (display ? `${selectors.map(sel => sel.replace(PSEUDO_END, ":not([hidden])$1")).join(",")}{display:${display[1]}}` : "");
};

/** The ONE shared scope root of the four places (draw-api §8, review m4): page / preview / Play root and the canvas. */
export const LOOK_SCOPE = ":is(#lg-funnel-root,.lg-preview)";

// --- the writer ------------------------------------------------------------------------------------------------------

/**
 * THE ONLY CSS writer for look values (draw-api v1 §4). `looks` = { <role>: { <key>: value } } at one level (the saved
 * theme, the funnel's own, or one part with `opts.partScope`). Roles in shape order (container roles before their child
 * roles, so a child's text values win on a shared element); within a role: one base rule per element, the
 * place.above_after rules (one @scope per role before, X32), one rule per state (each part of the role's state pattern: "&" = each element
 * selector, or a complete ancestor-state selector), the
 * motion custom properties; every @desktop key the same way inside ONE trailing `@container lg-page (min-width:
 * <desktopMin>){…}` block after `body:has(<scope>){container:lg-page / inline-size}`. Every declaration is !important.
 * Each role's registered role extras right after its rules (in the base pass); the registered sheet extras last. "" when
 * nothing is drawable (empty, only custom_styling with no sheet extra, roles without elements, every value
 * invalid). Never throws.
 */
export function lookCss(scope: string, looks: Looks, breakpoints: LookBreakpoints, opts: LookCssOptions = {}): string {
  return drawLooks(scope, looks, breakpoints, { ...opts, design: opts.design ?? getFunnelDesign() }, roleRules, true);
}

/**
 * X30 (S0): the built-in spacing on every side a look sets, zeroed, so the stored value is the only space our code adds
 * there. Drawn with lookCss by themeLookSheet and partLookSheet (every place), same roles, levels and @desktop block.
 * place.above / place.below: the gap between the items of the list or grid the element sits in, the margin of the
 * element before (after) it, and the padding and margin of every wrapper it opens (closes) plus that wrapper's
 * neighbour's margin, up to the scope root (slot margin, content-area padding, card padding). The climb stops at an
 * answer card (a box around other roles): its padding is zeroed, never its margin. place.above_after.<role> (X32): only
 * where that role's element is drawn right above (where it draws): the gap, that element's margin (or the wrapper's
 * ending with it), and the wrappers the block opens down to the element. A column's box.pad side: the margin of the wrappers its content opens (closes), and
 * their padding when they hold other elements (left/right: the padding of every such wrapper inside). Hidden elements
 * ([hidden], script, style, template, empty elements; between neighbours also a question label) are skipped. No specificity past the scope
 * (:where), so a value any look stores on those elements still wins.
 */
export function lookSideCss(scope: string, looks: Looks, breakpoints: LookBreakpoints, opts: LookCssOptions = {}): string {
  return drawLooks(scope, looks, breakpoints, opts, sideRules);
}

// `extras`: the registered role and sheet extras go with lookCss only (lookSideCss draws spacing, never an extra).
function drawLooks(scope: string, looks: Looks, breakpoints: LookBreakpoints, opts: LookCssOptions & { layoutPart?: boolean },
  write: typeof roleRules, extras = false, levels?: LookLevels): string {
  if (!isObj(looks)) return "";
  const registry = new Map((opts.roles ?? ROLES).map(def => [def.id, def]));
  const where = opts.partScope ? "part" : "theme";
  const mobile: string[] = [];
  const desktop: string[] = [];
  const phone: string[] = [];
  for (const role of LOOK_ROLES) {
    const values = Object.hasOwn(looks, role) ? looks[role] : undefined;
    const def = registry.get(role);
    if (!isObj(values) || !def?.elements?.length) continue;
    const bad = new Set(validateLook({ [role]: values }, where).map(issue => issue.path));
    const base = new Map<string, LookValue>();
    const twins = new Map<string, LookValue>();
    const phones = new Map<string, LookValue>();
    for (const [key, value] of Object.entries(values)) {
      const info = bad.has(`${role}.${key}`) ? null : parseLookKey(key);
      if (info) (info.desktop ? twins : info.phone ? phones : base).set(info.base, stepped(info.base, value));
    }
    if (!base.size && !twins.size && !phones.size) continue;
    // Automatic values follow the surface and the column count at the drawing width.
    if (base.get("text.colour") === "auto") {
      for (const pass of [twins, phones]) {
        if (pass.has("box.fill.colour") && !pass.has("text.colour")) pass.set("text.colour", "auto");
      }
    }
    if (base.get("place.columns") === "auto" && !phones.has("place.columns")) phones.set("place.columns", "auto");
    // Full normally emits nothing. A responsive Full must also lift the cap from this part's base rule.
    const cap = base.get("size.max_width");
    if (cap !== undefined && cap !== "full" && cap !== "none") {
      for (const pass of [twins, phones]) {
        if (pass.get("size.max_width") === "full") pass.set("size.max_width", "none");
      }
    }
    // The unqualified rule also covers the gap between mobileMax and desktopMin.
    const textBase = (selector: string, phone = false) => {
      const design = opts.design ?? getFunnelDesign();
      // Selector-specific bases belong to the look sheet, outside the shared visitor packs.
      switch (role) {
        case "info_card_text":
        case "highlight":
          if (selector.startsWith("h1.lg-headline")) return phone ? design.headline.fontSizeMobile : design.headline.fontSizeDesktop;
          if (selector.startsWith("h2.lg-text-heading")) return role === "highlight" ? "1.5rem" : "1.5em";
          if (selector.startsWith("p.lg-subheadline")) return "15px";
          if (selector === "div.lg-legal") return "0.75rem";
          break;
        case "body_text":
          if (selector === "span.lg-badge-text") return design.reassuranceBadge.fontSize;
          if (selector === "span.lg-secure-badge-text") return design.secureFormBadge.fontSize;
          if (selector === "span.lg-trustbar-text") return design.trustBar.fontSize;
          break;
        case "link": case "list_icon": return "1em";
        case "chip": return selector === ".lg-category" ? design.categoryLabel.fontSize : "0.8em";
        case "big_number":
          if (selector === "figure.lg-dyn-highlight > strong") return "var(--lg-dyn-number-size,var(--lg-space-xxl))";
          break;
        case "chart_label":
          // The chart host also scales. Resolve its nested labels from the root just once.
          if (selector === "div.lg-dyn-visual--line svg > text") return "0.8rem";
          if (selector === "div[data-lg-dyn-line-note]") return "0.75rem";
          if (selector === "span[data-lg-ring-word]") return "0.6875rem";
          if (selector.includes("scale-ticks") || selector.includes("scale-reference-mark")) return "0.74375rem"; // .875 × .85
          if (selector.includes("data-lg-dyn-scale-") || selector === "div.lg-dyn-visual--cycle > div > span" ||
              selector === "div[data-lg-dyn-line-callout]") return "0.875rem";
          break;
        case "answer_tick":
          if (selector === ".lg-card-check") return "0.75rem";
          if (selector.includes("button[data-lg-choice]")) return "1em";
          break;
        case "pinned_bar":
        case "answer_card":
          if (selector.startsWith(".lg-card-grid > .lg-card[")) return "10pt"; // Native button, no .lg-btn font.
          break;
        case "back_button":
          if (selector.includes(".lg-frame-back--round_icon")) return "0px";
          break;
        case "input":
          if (selector.includes("[data-l2-look=big]")) return "var(--lg-dyn-number-size,var(--lg-space-xxl))";
          break;
      }
      return themeTextSize(design, role, selector, phone);
    };
    const elements = drawnElements(def, registry, opts.partScope, opts.layoutPart);
    // A separate backdrop owns blur instead of the surface. Other keys (e.g. gap) can draw on both.
    const backdrop = elements.some(el => el.only?.includes("box.backdrop_blur"));
    const overlays = extras ? elements.filter(el => el.pseudo && el.only?.includes("box.overlay.stop")) : [];
    const roleExtras = extras ? lookRoleExtras(role) : [];
    // Restrict the stored keys before any writer runs, including responsive fallbacks, states and side resets.
    for (const only of new Set(elements.map(el => el.only))) {
      if (only && !only.some(k => base.has(k) || twins.has(k) || phones.has(k))) continue;
      const els = elements.filter(el => el.only === only);
      // The frame draws only the shared value, and beside a content alignment the text alignment gives way.
      const allows = (k: string, stored = base) => !(stored === base && frameDrawn(role, k, values)) &&
        !(k === "text.align" && stored.has("place.content_align") && frameDrawn(role, "place.content_align")) && (only ? only.includes(k) : !backdrop || k !== "box.backdrop_blur");
      const layers = overlays.filter(el => el.only === only).flatMap(el => forms(scope, el, opts.partScope));
      if (layers.length && role === "pinned_bar") {
        // The fade moves from the section to the sticky footer. The look tag stays on the button or its wrapper.
        const pin = { sel: ':is([data-lg-pin="bottom"],[data-lg-pin][data-lg-stick-fixed="bottom"])[data-lg-pin-fade]', pseudo: "" };
        const buttons = forms("", pin, opts.partScope).join(",");
        const host = opts.partScope ? ":is([data-lg-pin-footer],[data-lg-section],.lg-preview:not(#lg-funnel-root))" : "[data-lg-pin-footer]";
        layers.push(...forms(scope, { sel: `${host}:has(${buttons})`, pseudo: "::before", only }, undefined));
        if (opts.partScope) layers.push(scoped(scope, `[data-lg-pin-footer]${opts.partScope}:has(> ${pin.sel})::before`));
      }
      // Keep the registered colour-only drawing where it already paints this host. A tint,
      // custom geometry or responsive change needs the whole image composed below instead.
      if (layers.length && roleExtras.length && typeof base.get("box.overlay.colour") === "string" &&
          ![base, twins, phones].some(pass => pass.has("box.overlay.direction") ||
            only?.some(k => pass.has(k) && (pass !== base || k !== "box.overlay.colour")))) {
        const image = roleExtraCss(roleExtras, scope, def, elements, opts.partScope, values, bad, allows);
        if (image) { mobile.push(image); continue; }
      }
      const pass = (out: string[], stored: Map<string, LookValue>) => {
        const mobileOnly = stored === phones;
        const c: Ctx = {
          role, place: opts.place, reduce: opts.reduce !== false, design: opts.design, phone: mobileOnly || undefined, textBase: sel => textBase(sel, mobileOnly),
          hasCardBackground: opts.hasCardBackground, badgeText: opts.badgeText,
          baseWrap: allows("place.layout") && base.get("place.layout") === "wrap",
          ownMaxWidth: stored.has("size.max_width") || base.has("size.max_width"),
          has: k => allows(k, stored) && stored.has(k),
          get: k => allows(k, stored) ? stored.get(k) ?? base.get(k) : undefined,
        };
        write(out, scope, def, registry, opts.partScope, els, c);
        if (levels && c.has("size.height") !== c.has("size.min_height")) {
          const suffix = mobileOnly ? LOOK_SHAPE.phone.suffix : stored === twins ? LOOK_SHAPE.desktop.suffix : "";
          const own = c.has("size.height") ? "size.height" : "size.min_height";
          const [partner] = exclusivePartners(own);
          if (partner && allows(partner) && hasHeightPartner(levels, role, own, partner, suffix)) {
            const reset: Decl = partner === "size.height" ? ["height", "auto"] : ["min-height", "0"];
            out.push(rule(els.flatMap(el => forms(scope, el, opts.partScope)), [reset]));
          }
        }
        if (!layers.length && !overlays.length && (c.has("box.overlay.colour") || c.has("box.overlay.direction"))) {
          const fill = c.get("box.overlay.colour");
          const direction = c.get("box.overlay.direction") ?? "bottom";
          if (fill !== undefined && direction !== "none") {
            const selectors = els.flatMap(el => forms(scope, el, opts.partScope));
            out.push(rule(selectors, [["background-image", `linear-gradient(to ${direction},transparent,${colour(fill)})`]]));
          }
        }
        if (layers.length) {
          const decls: Decl[] = [];
          if (c.has("box.overlay.height")) decls.push(["height", px(c.get("box.overlay.height"))]);
          // Direction is an input to the image. A responsive change keeps the other stops from the base.
          const fill = c.get("box.overlay.colour"), stop = c.get("box.overlay.stop");
          if (c.has("box.overlay.stop") || c.has("box.overlay.colour") ||
              (stored.has("box.overlay.direction") && (fill !== undefined || stop !== undefined))) {
            const direction = stored.get("box.overlay.direction") ?? base.get("box.overlay.direction");
            const to = direction ? `to ${direction},` : "";
            decls.push(["background-image", direction === "none" ? "none" :
              `linear-gradient(${to}transparent,${colour(fill, "#fff")} ${px(stop ?? 32)})`]);
          }
          if (decls.length) out.push(rule(layers, decls));
        }
      };
      pass(mobile, base);
      pass(desktop, twins);
      if (phones.size || (base.size && breakpoints?.mobileMax)) pass(phone, phones);
      // The fade extra also paints an image for height or stop alone, defaulting to white.
      // Keep all three inputs together on the declared layer.
      if (roleExtras.length) mobile.push(roleExtraCss(roleExtras, scope, def, els, opts.partScope, values, bad,
        k => allows(k) && !overlays.some(el => el.only?.includes(k))));
    }
  }
  const sheetExtras = extras ? sheetExtraCss(looks, scope, where) : "";
  const min = breakpoints?.desktopMin;
  const max = breakpoints?.mobileMax;
  // v2 @phone: built like the desktop block at mobileMax, only for phone declarations (including resets).
  const phoneBlock = phone.length && typeof max === "string" && DESKTOP_MIN.test(max)
    ? `@container lg-page (max-width: ${max}){${phone.join("")}}` : "";
  const drawDesktop = desktop.length > 0 && typeof min === "string" && DESKTOP_MIN.test(min);
  if (!drawDesktop && !phoneBlock) return mobile.join("") + sheetExtras;
  // The desktop block needs an lg-page container: the body around the scope root becomes one (only when a desktop key
  // is drawn), so the root itself (the page role) can answer the query too. Checked in Chromium 147: a container keeps
  // position:fixed (pinned bars, pop-ups) on the viewport and is no containing block for absolute children.
  const container = scope ? rule([`body:has(${scope})`], [["container", "lg-page / inline-size"]]) : "";
  const desktopBlock = drawDesktop ? `@container lg-page (min-width: ${min}){${desktop.join("")}}` : "";
  return `${mobile.join("")}${container}${desktopBlock}${phoneBlock}${sheetExtras}`;
}

/** An extra's CSS; "" when it throws or gives no string (lookCss never throws). */
function safe(write: () => string): string {
  try {
    const css = write();
    return typeof css === "string" ? css : "";
  } catch { return ""; }
}

/** CR-S9-8: role extras get the valid stored values (twins included) for the elements at this scope.
 *  A list extra needs the scoped roots before any item or layout predicates are attached. */
function roleExtraCss(extras: readonly LookRoleExtra[], scope: string, def: RoleDef, els: El[],
  partScope: string | undefined, values: Record<string, unknown>, bad: ReadonlySet<string>, allows: (key: string) => boolean): string {
  const valid = Object.entries(values).filter(([key]) => {
    const info = parseLookKey(key);
    return info && !bad.has(`${def.id}.${key}`) && allows(info.base);
  });
  if (!valid.length) return "";
  return extras.map(extra => safe(() => {
    const list = extra.list;
    if (list && !els.some(el => el.list === list)) return "";
    const selectors = list ? forms(scope, { sel: list, pseudo: "" }, partScope)
      : [...new Set(els.flatMap(el => forms(scope, el, partScope)))];
    return extra.css(Object.fromEntries(valid) as LookValues, selectors);
  })).join("");
}

/** CR-S9-2: each sheet extra's CSS for its key's text, when validateLook (the shape's check and every sheet extra's)
 *  accepts that text at this level — so never at part scope. */
function sheetExtraCss(looks: Looks, scope: string, where: "theme" | "part"): string {
  return lookSheetExtras().map(extra => safe(() => {
    const text: unknown = Object.hasOwn(looks, extra.key) ? looks[extra.key] : undefined;
    return typeof text === "string" && !validateWithExtras({ [extra.key]: text }, where).length ? extra.css(text, scope) : "";
  })).join("");
}

/** The boxes presets.ts draws around a question's fields: they are the part, so its own width and place are theirs. */
const FIELD = ".lg-input";
const FIELD_BOXES = ":is(.lg-currency,.lg-address,.lg-name-group)";
const PICKER = ".l1-phone-country";
const BOXED = ".lg-field-boxed";
const HELP = ".lg-field-help";
/** Where the space of a question with a field stands, as the older space of a part finds it (l3/client/place.ts): around
 *  the box that holds its label, field and error text, or around its field or the box of its fields, with a label right
 *  before it and a help line right after it. A label's or a help line's own space is the closer one, so it weighs more. */
function questionEdges(partScope: string | undefined): { top: string[]; bottom: string[] } {
  const outer = `:where(:not(:is(${BOXED},${FIELD_BOXES}) *))`, any = `:is(${BOXED},${FIELD_BOXES},${FIELD})`;
  const marked = partScope ? `:is(${any}${partScope},${partScope} ${any})${outer}` : `:is(${FIELD_BOXES},${FIELD})${outer}`;
  const boxed = `${BOXED} ${partScope ?? FIELD}`; // as it stands inside a :has, which takes no other :has
  const whole = `:is(${marked},${BOXED}:has(${partScope ?? `:where(${FIELD})`}))`;
  const label = `${LABEL}:where(:has(${["+ ", "+ style + ", `+ ${CHOSEN} > `].map(way => way + marked).join(",")},+ ${boxed}))`;
  const help = `:where(${whole},${CHOSEN}:has(> ${marked},> ${boxed}))`;
  return {
    top: [`${whole}:where(:not(${LABEL} + *,${LABEL} + style + *,${LABEL} + ${CHOSEN} > *))`, partScope ? label : `:where(${label})`],
    bottom: [`${whole}:where(:not(:has(+ ${HELP}),${CHOSEN}:has(+ ${HELP}) > *))`, partScope ? `${help} + ${HELP}` : `:where(${help} + ${HELP})`],
  };
}
/** A part's own width and place, on the box around its fields, or around its field and icon. The fields fill that box,
 *  also past a theme's margins. */
function fieldBoxRules(out: string[], scope: string, partScope: string, decls: readonly Decl[]): void {
  const own = decls.filter(([p]) => /^(?:width|max-width|margin-(?:left|right|inline))$/.test(p));
  if (!own.length) return;
  const on = (sel: string) => forms(scope, { sel, pseudo: "" }, partScope);
  const icon = `.lg-field-box:where(:not(${PICKER} *))`;
  out.push(rule([...on(FIELD_BOXES), scoped(scope, `${icon}:has(${partScope})`), scoped(scope, `${partScope} ${icon}:has([data-component-type])`)], own));
  // A width in px already ends at the box; a share counts once, on the box.
  const inside = own.flatMap(([p, v]): Decl[] => !p.endsWith("width") ? [[p, "0"]] : v.endsWith("%") && v !== "100%" ? [[p, "100%"]] : []);
  if (inside.length) out.push(rule(on(`${FIELD}:where(:is(${FIELD_BOXES},${icon}) *)`), inside));
  // Country picker and field stand in one row: an alignment moves the row, a side space in px stays on the two (shared/look-mark.ts).
  const row = own.flatMap(([p, v]): Decl[] => /^margin-(?:left|right)$/.test(p) ? [[p, v === "auto" ? v : "0"]] : []);
  if (row.length) out.push(rule(on(PICKER), row));
}

/** answer_text's title spans (look/roles/answer_text.ts CARD_TITLE, BUTTON_TITLE). */
const ANSWER_TITLES: ReadonlySet<string> = new Set([".lg-card-title", ".lg-tscard-title"]);
const PLANS = ".l9-plans";
/** One role's rules for one pass (base, desktop or phone), appended to `out`. */
function roleRules(out: string[], scope: string, def: RoleDef, registry: ReadonlyMap<string, RoleDef>,
  partScope: string | undefined, els: El[], c: Ctx): void {
  const baseDecls = BASE_ENTRIES.flatMap(e => e.keys.some(k => c.has(k)) ? e.write(c) : []);
  // Keep ink in the same cascade as the fill, including states and responsive rules.
  function outlineInk(decls: Decl[]) {
    if (!["button", "pinned_bar", "button_text"].includes(def.id) ||
        !c.design || readButtonStyle(c.design)?.fill !== "outline") return;
    const chosen = decls.find(([p]) => p === "color");
    if (chosen && def.id !== "button_text") decls.push(["--lg-filled-ink", chosen[1]]);
    if (!decls.some(([p]) => p === "background-color" || p === "background-image")) return;
    const fill = decls.find(([p]) => p === "background-color")?.[1];
    if (fill && def.id === "button_text" && c.get("box.fill.type") !== "gradient") {
      const ground = compositeHexOver(fill, c.design.questionCard.background);
      if (ground) {
        const frame = c.design.color.primary;
        const filled = c.design.primaryButton.color;
        const ink = [frame, filled, "#000000", "#ffffff"].find(v => contrastRatioAA(v, ground)?.passes);
        if (ink) {
          decls.push(["--lg-outline-ink", ink]);
          return;
        }
      }
    }
    const visible = (v: LookValue | undefined) => v !== undefined &&
      !(typeof v === "string" && /^(?:transparent|#[0-9a-f]{6}00)$/i.test(v));
    // A part's state can clear background-color while the theme's background-image
    // still paints the button. Let the winning image rule supply its ink.
    const image = decls.some(([p]) => p === "background-image");
    const gradient = image && (visible(c.get("box.fill.colour")) || visible(c.get("box.fill.colour2")));
    if (image && def.id !== "button_text") {
      decls.push(["--lg-outline-gradient-ink", gradient ? "var(--lg-filled-ink)" : "initial"]);
    }
    const painted = gradient || decls.some(([p, v]) => p === "background-color" && visible(v));
    // A clear label reveals the button, whereas a clear button reveals the page.
    if (painted || def.id !== "button_text") {
      decls.push(["--lg-outline-ink", painted ? "initial" : "var(--lg-outline-gradient-ink,var(--lg-outline-frame))"]);
    }
  }
  outlineInk(baseDecls);
  // Leave focus and error colours to the field rules without increasing resting specificity.
  const inputBorder = def.id === "input" ? baseDecls.findIndex(([p]) => p === "border-color") : -1;
  if (inputBorder >= 0) {
    const resting = (s: string) => s + ':where(:not(:focus,[aria-invalid="true"]))';
    // Fields sharing a look can each have a different opacity. Mix the winning colour only once.
    const [property, ink] = baseDecls.splice(inputBorder, 1)[0]!;
    out.push(rule(els.flatMap(el => forms(scope, el, partScope, resting)), [
      [property, `color-mix(in srgb,${ink} var(--lg-field-border-opacity,100%),transparent)`],
    ]));
  }
  baseDecls.push(...writeBox(c), ...writePlacement(c));
  // A click arrives after :active ends. Keep the tap settings on the image at rest.
  if (def.id === "answer_picture") {
    if (c.has("state.pressed.filter")) baseDecls.push(["--lg-look-tap-filter", String(c.get("state.pressed.filter"))]);
    if (c.has("state.pressed.time_ms")) baseDecls.push(["--lg-look-tap-ms", String(c.get("state.pressed.time_ms"))]);
  }
  // The space above and below a question stands around all of it, never between its label and its field.
  if (def.id === "input" && els.some(el => el.sel === FIELD)) for (const [side, edge] of Object.entries(questionEdges(partScope))) {
    const at = baseDecls.findIndex(([p]) => p === `margin-${side}`);
    if (at >= 0) out.push(rule(edge.map(sel => scoped(scope, sel)), baseDecls.splice(at, 1)));
  }
  if (c.has("box.fit")) {
    // A role may declare the image/video itself or its media wrapper. Leave nested parts alone.
    const media = els.flatMap(el => el.pseudo ? [] : forms(scope, el, partScope))
      .flatMap(s => [`${s}:where(img,video)`, `${s} > :where(img,video)`]);
    if (media.length) out.push(rule(media, [["object-fit", String(c.get("box.fit"))]]));
  }
  if (c.has("box.backdrop_blur")) {
    const blur = `blur(${px(c.get("box.backdrop_blur"))})`;
    baseDecls.push(["-webkit-backdrop-filter", blur], ["backdrop-filter", blur]);
  }
  // S2-T3u: an answer's title is a span, inline where its card or button is a block, and a width draws nothing on an
  // inline span: a stored px or % width also makes the title inline-block (a flex or grid item ignores it). The titles
  // only: answer_text's plain answer button (the button itself) keeps its own flex layout.
  const titleDecls = def.id === "answer_text" && c.has("size.width") && /^(?:fit|[\d.]+(?:px|%))$/.test(String(c.get("size.width")))
    ? [...baseDecls, ["display", "inline-block"] as const] : baseDecls;
  // A phone inherits the factor, but its theme size can change without a stored twin. The effective
  // exact size wins even when it came from the base pass. Avoid rounding a precise token at identity.
  const scale = (c.has("text.scale") || c.phone) && c.get("text.size") === undefined ? c.get("text.scale") : undefined;
  const { textBase } = c;
  const scaled = typeof scale === "number" && textBase ? (selector: string): Decl => {
    const size = textBase(selector);
    if (scale !== 1 && (size.startsWith("var(") || size.endsWith("pt"))) return ["font-size", `calc(${size} * ${scale})`];
    return ["font-size", scale === 1 ? size : scaleCssLength(size, scale)];
  } : undefined;
  // "auto" at one width takes back the 0 a set size wrote for every width: the look Underline has its lowest size again.
  const lowest = def.id !== "unit_switch" ? [] : ([["size.width", "min-width", "5rem"], ["size.height", "min-height", "36px"]] as const)
    .flatMap(([key, prop, value]): Decl[] => c.has(key) && c.get(key) === "auto" ? [[prop, value]] : []);
  const trackHeight = def.id === "progress_track" && c.has("size.height") ? c.get("size.height") : undefined;
  // The colour of the answers' icons (l2/answer-cards.ts iconColor): these stand beside the design's own, hidden one.
  if (partScope && def.id === "answer_picture" && c.has("text.colour")) {
    out.push(rule(forms(scope, { sel: ":is(.lg-card-grid,.lg-answer-group) > [data-lg-choice] > [data-l2-media=icon]", pseudo: "" }, partScope),
      baseDecls.filter(([p]) => p === "color")));
  }
  // Plans come in one after another, as from the older place (l9/client/style.ts plans_in).
  const stagger = partScope && els.some(el => el.sel === PLANS) && c.has("motion.in.stagger_ms") ? Number(c.get("motion.in.stagger_ms")) : 0;
  if (stagger > 0) {
    const plan = (nth: string, own: Decl[]) => rule(forms(scope, { sel: `${PLANS} > [data-l9-plan]${nth}`, pseudo: "" }, partScope), own);
    out.push("@keyframes lg-look-plan-in{from{opacity:0;transform:translateY(.5em)}}", plan("", [["animation", "lg-look-plan-in 360ms ease-out both"]]),
      ...[2, 3, 4, 5, 6].map(n => plan(`:nth-of-type(${n})`, [["animation-delay", `${(n - 1) * stagger}ms`]])),
      `@media (prefers-reduced-motion: reduce){${plan("", [["animation", "none"]])}}`);
  }
  // Button defaults share the ordinary units and transforms, but never target grid cards.
  const buttonDecls: Decl[] = [];
  if (def.id === "answer_card" || def.id === "answer_text") {
    for (const side of ["top", "right", "bottom", "left"]) {
      const key = "box.pad." + side + ".button";
      if (c.has(key)) buttonDecls.push(["padding-" + side, px(c.get(key))]);
    }
    if (c.has("size.min_height.button")) buttonDecls.push(["min-height", px(c.get("size.min_height.button"))]);
    if (c.has("text.case.button")) buttonDecls.push(["text-transform", pick(CASING)(c.get("text.case.button")!)]);
  }
  if (baseDecls.length || scaled || buttonDecls.length) for (const el of els) {
    const common = ANSWER_TITLES.has(el.sel) ? titleDecls : baseDecls;
    let decls = scaled ? [...common, scaled(el.sel)] : common;
    if (buttonDecls.length && (el.sel.includes(".lg-btn-answer") || el.sel === ".lg-tscard-title")) {
      decls = [...decls, ...buttonDecls];
    }
    // The header caps its logo's height (default-funnel styles.ts): a typed height lifts the cap, as for answer pictures.
    if (el.sel === ".lg-frame-header img.lg-logo-img" && c.has("size.height") && c.get("size.height") !== "auto") decls = [...decls, ["max-height", "none"]];
    // An inner element stands inside another element of its role, which already carries the stored space around it and the move.
    if (def.id === "picture" && el.inner && c.has("size.aspect_ratio") && !c.has("size.height")) {
      decls = [...decls, ["height", "auto"], ["object-fit", "cover"]];
    }
    if (el.inner) decls = decls.filter(([p]) => !/^(translate|margin-(top|bottom|left|right))$/.test(p));
    if (def.id === "list_icon" && el.sel.endsWith("> svg")) decls = tickDrawing(decls);
    // Keep a fixed width against shrink. A share of a flex row also has to release its
    // growth and default basis to use an authored width, unless the author set a basis.
    if (el.sizedItem === "shrink" && c.has("size.width") && !c.has("place.bleed")) {
      decls = [...decls, ["flex-shrink", String(c.get("size.width")).endsWith("px") ? "0" : "1"]];
    } else if (el.sizedItem === "pair" && c.has("size.width") && c.get("size.basis") === undefined) {
      // Side by side on one row: each grows to the set width at most.
      const width = decls.find(([p]) => p === "width")![1];
      decls = [...decls, ["flex", "1 1 0"], ["max-width", width === "auto" ? "none" : width]];
    } else if (el.sizedItem && el.sizedItem !== "shrink" && c.get("size.basis") === undefined &&
        (c.has("size.width") || (c.has("place.bleed") && c.get("place.bleed") === true))) {
      decls = [...decls, ["flex", "none"]];
    }
    // Keep the element's own grid or flex flow. Visibility still owns hide and restore.
    if (def.id === "answer_list" && c.has("place.layout") && c.get("place.layout") === "row") {
      decls = [...decls, ["flex-wrap", "nowrap"], ["grid-template-columns", "none"]];
      out.push(rule(forms(scope, el, partScope).map(sel => sel + " > *"), [["flex", "1 1 0"], ["min-width", "0"]]));
    }
    if (def.id === "slot" && el.sel === ".lg-el" && (c.has("size.width") || c.has("place.bleed"))) {
      const row = forms(scope, el, partScope).map(sel => sel + ":is(.lg-el-row > .lg-el)");
      if (c.get("place.bleed") === true) {
        out.push(rule(row, [["margin-inline", "0"], ["width", "auto"], ["max-width", "100%"], ["min-width", "0"],
          ["flex", c.get("size.basis") === undefined ? "1 1 0" : "0 1 var(--lg-el-basis)"]]));
      } else if (c.get("size.basis") === undefined && c.has("size.width")) {
        out.push(rule(row, [["flex", "0 1 auto"], ["min-width", "0"]]));
      }
    }
    if (el.sel === ".lg-columns" && c.has("place.layout") && c.get("place.layout") !== "stack") {
      for (const [ratio, tracks] of Object.entries(COLUMN_TRACKS)) {
        out.push(rule(forms(scope, el, partScope, s => `${s}[data-ratio="${ratio}"]`), [["--lg-columns-ratio", tracks]]));
      }
      decls = [...decls.filter(([p]) => p !== "display" && p !== "flex-direction"),
        ["display", "grid"], ["grid-template-columns", "var(--lg-columns-ratio,1fr 1fr)"]];
    }
    if (el.sel.startsWith(".lg-stack") && c.phone && c.has("place.columns")) {
      const stack = c.get("place.columns") === 1;
      const groups = forms(scope, { ...el, sel: el.sel + '[data-direction="horizontal"]' }, partScope);
      out.push(rule(groups, [["flex-flow", stack ? "column nowrap" : "row nowrap"]]));
      // The phone look takes precedence over the older data-mobile setting for both flow and width.
      out.push(rule(groups.map(s => s + '[style*="--lg-first-column"] > :first-child'),
        [["width", stack ? "100%" : "var(--lg-first-column)"]]));
    }
    if (el.ownLayout && c.get("place.layout") !== undefined) {
      decls = decls.filter(([p, v]) => p !== "flex-direction" && p !== "flex-wrap" && (p !== "display" || v === "none"));
      if (c.has("box.visible") && c.get("box.visible") === true) decls.push(["display", "revert"]);
    }
    if (!partScope && el.sel.endsWith("[data-l9-badge]") && c.has("text.colour")) {
      decls = decls.map(([prop, value]) => [prop, prop === "color" ? `var(--lg-own-badge-text,${value})` : value] as const);
    }
    if (def.id === "picture" && el.sel === ".lg-image-block" && c.has("box.fill.colour")) {
      const fill = String(c.get("box.fill.colour"));
      const ink = ownColourInk(fill.replace(/^#/, "own_")) ??
        (isFunnelColour(fill) ? `var(--lg-dyn-ink-on-${fill})` : undefined);
      if (ink) out.push(rule(forms(scope, { ...el, sel: el.sel + ".lg-image-block-logo > .lg-logo" }, partScope), [["color", ink]]));
    }
    // A plan badge's words follow its colour: black or white on an own one, on a theme colour the ink the theme works out
    // for it (theme-dyn.ts themeInks; the ribbon's is the one for the accent), or the button's words where it has none.
    if (partScope && !c.badgeText && el.sel.endsWith("[data-l9-badge]") && c.has("box.fill.colour")) {
      const badge = String(c.get("box.fill.colour"));
      const ink = ownColourInk(badge.replace(/^#/, "own_")) ?? (isFunnelColour(badge) ?
        `var(--lg-dyn-ink-${badge === "accent" ? "checkout-ribbon" : `on-${badge}`},${funnelColourCss("button_primary_text")})` : undefined);
      if (ink) decls = [...decls, ["--lg-dyn-ink-checkout-badge", ink]];
    }
    // The add-on's button is a block when its width is set (l9/plan-css.ts addonActionStyles): only a block stands in the middle.
    if (partScope && el.sel === ".lg-btn[data-l9-add]" && (c.has("size.width") || c.has("size.max_width"))) decls = [...decls, ["display", "block"]];
    const edge = el.fixedEdge;
    if (edge && (c.has("place.above") || c.has("place.below"))) {
      // A fixed element measures from its viewport edge, with no flow margin on either side.
      decls = decls.flatMap(([p, v]): Decl[] => {
        if (p !== "margin-top" && p !== "margin-bottom") return [[p, v]];
        if (p !== `margin-${edge}` || v.startsWith("-") || v.startsWith("calc(-")) return [];
        return [[edge, `max(${v},env(safe-area-inset-${edge}))`]];
      });
    }
    if (def.colourMarksPicked && def.states?.picked) {
      const isColour = ([p]: Decl) => p === "color" || p.startsWith("background"), colours = decls.filter(isColour);
      // :where, so a set colour keeps the weight every other value has.
      const others = `:where(:not(${def.states.picked.replaceAll("&", "")}))`;
      if (colours.length) out.push(rule(forms(scope, { ...el, sel: el.sel + others }, partScope), colours));
      decls = decls.filter(d => !isColour(d));
    }
    // The "Other" answer is no [data-lg-choice], and has the card colour of the answers beside it.
    if (partScope && def.id === "answer_card" && (el.listItem ?? el.sel).endsWith("[data-lg-choice]") && c.has("box.fill.colour")) {
      out.push(rule(forms(scope, { sel: el.sel.replace("[data-lg-choice]", "[data-lg-other-trigger]"), pseudo: "" }, partScope),
        decls.filter(([p]) => p.startsWith("background"))));
    }
    // Plans side by side are equal columns, each heading above its plan (l9/client/style.ts installPlanCardStyle).
    if (partScope && el.sel === PLANS && c.has("place.layout") && c.get("place.layout") === "row") {
      const start = out.length;
      const flow = ([p, v]: Decl) => p === "flex-direction" || p === "flex-wrap" || (p === "display" && v !== "none");
      const list = decls.filter(flow), cards = `${PLANS}:where(.l9-cards)`;
      decls = decls.filter(d => !flow(d));
      const inside = (sel: string, own: Decl[]) => out.push(rule(forms(scope, { sel, pseudo: "" }, partScope), own));
      // The plain list keeps its row: equal columns are too narrow for its lines.
      if (list.length) inside(`${PLANS}:where(:not(.l9-cards))`, list);
      inside(cards, [["display", "grid"], ["grid-template-columns", "none"], ["grid-auto-flow", "column"], ["grid-auto-columns", "minmax(0,1fr)"]]);
      inside(`${cards} > [data-l9-heading]`, [["grid-row", "1"], ["grid-column", "auto"]]);
      inside(`${cards}:where(:has(> [data-l9-heading])) > [data-l9-plan]`, [["grid-row", "2"]]);
      inside(`${cards} .l9-row`, [["grid-template-columns", "minmax(0,1fr)"]]);
      inside(`${cards} [data-l9-popular]`, [["max-width", "100%"], ["box-sizing", "border-box"], ["overflow-wrap", "anywhere"]]);
      // On a computer only, unless the phone has a value of its own.
      if (!c.phone) out.push(`@media (min-width: ${(c.design ?? getFunnelDesign()).breakpoints.desktopMin}){${out.splice(start).join("")}}`);
    }
    if (!decls.length) continue;
    // The classic icon row shares the marker size between its disc, glyph and end padding.
    if (trackHeight !== undefined && trackHeight !== "auto" && el.sel === ".lg-progress-track" && el.container) {
      const row = { sel: `:where(${el.container}).lg-frame-progress--icon_on_track`, pseudo: "" };
      const marker = `calc(${trackHeight} + var(--lg-progress-overhang) * 2)`;
      out.push(rule(forms(scope, row, partScope), [["--lg-progress-marker", marker]]));
    }
    const above = el.list === undefined ? undefined : decls.find(([p]) => p === "margin-top");
    if (!above) { out.push(rule(forms(scope, el, partScope), decls)); continue; }
    // R-k: place.above on a listed element is its container's margin-top (above the first row) and row-gap (between
    // rows); the item keeps none, so an after value drawn on the container replaces it instead of adding to it.
    out.push(rule(forms(scope, el, partScope), decls.map(([p, v]) => [p, p === "margin-top" ? "0" : v] as const)));
    // Pull-up overlaps the preceding part, never the rows of the list (gaps cannot be negative).
    const gap = above[1].startsWith("calc(-") ? "0" : above[1];
    out.push(rule(forms(scope, asList(el), partScope), [above, ["row-gap", gap]]));
  }
  if (partScope && def.id === "input" && c.get("place.bleed") === undefined && els.some(el => el.sel === FIELD)) {
    fieldBoxRules(out, scope, partScope, baseDecls);
  }
  // One role selector can cover several theme rules. Keep their specificity equal so an exact size
  // in a later pass or on a part can still replace the scaled size.
  if (scaled) {
    const variants: Record<string, string[]> = {
      progress_label: ["[data-lg-progress-label]", ".lg-frame-progress-label,.lg-frame-progress--percent *", "[data-lg-dyn-progress] *"],
      field_label: [".lg-label", ":has(+ .lg-input,+ .lg-field-box > .lg-input,+ .lg-field-boxed > .lg-dropdown)"],
      back_button: [".lg-frame-back .lg-back", ".lg-frame-back--round_icon *"],
      input: [".lg-input", "[data-l2-look=big],[data-l2-look=big] *"],
    };
    const [selector, ...matches] = variants[def.id] ?? [];
    const element = els.find(el => el.sel === selector);
    if (element) for (const variant of matches) {
      const sel = `${element.sel}:where(${variant})`;
      const fontSize = scaled(sel);
      if (fontSize[1] !== scaled(element.sel)[1]) out.push(rule(forms(scope, { ...element, sel }, partScope), [fontSize]));
    }
  }
  if (lowest.length) out.push(rule(els.flatMap(el => forms(scope, { ...el, sel: el.sel + ':is([data-p03-look="underline"] *)' }, partScope)), lowest));
  // A nested panel can take a full line. Let a card row break between
  // children when their combined widths exceed its inner width.
  if (def.id === "info_card" && c.has("place.layout") && c.get("place.layout") === "row") {
    const rows = els.flatMap(el => forms(scope, el, partScope, s => `${s}:where(:has(> ${el.sel}))`));
    out.push(rule(rows, [["flex-wrap", "wrap"]]));
    out.push(rule(rows.map(s => `${s} > *`), [["min-width", "0"]]));
  }
  // A saved label width is the preferred width in a shared row. The
  // drawer's inline flex:none would otherwise reserve it for every label.
  if (def.id === "chart_label" && c.has("size.width")) {
    const labels = els.flatMap(el => el.list ? forms(scope, el, partScope) : []);
    if (labels.length) out.push(rule(labels, [["flex-shrink", "1"], ["min-width", "0"], ["overflow-wrap", "anywhere"]]));
  }
  for (const before of LOOK_ROLES) {
    const key = AFTER + before;
    const s = c.has(key) ? afterScope(before, registry, false, def) : null;
    if (!s) continue;
    const decls = AFTER_ENTRY.write({ ...c, get: () => c.get(key) });
    const targets = afterTargets(els, before, def.id).flatMap(el => inScope(scope, el, partScope));
    if (targets.length) out.push(`${s.at}{${rule(targets, decls)}}`);
    // R-k: between two items of one row-based container the gap is the container's row-gap (rows, or a one-column
    // list's items), never a margin on an item (which would push the later items of a row down). In an @scope like
    // every X32 rule (`:scope` outranks place.above's row-gap, and a browser without @scope keeps the gap it has).
    if (before === def.id) {
      const lists = els.filter(el => !el.inner && el.list !== undefined).flatMap(el => inScope(scope, asList(el), partScope));
      if (lists.length) out.push(`@scope (:root){${rule(lists, decls.map(([p, v]) => [p === "margin-top" ? "row-gap" : p, v] as const))}}`);
    }
  }
  for (const name of STATE_NAMES) {
    const parts = splitSelectorList(def.states?.[name] ?? "");
    if (!parts.length) continue;
    const decls = STATE_ENTRIES.flatMap(([value, write]) => {
      if (def.id === "progress_label" && name === "upcoming" && value !== "text_weight") return [];
      const key = `state.${name}.${value}`;
      return c.has(key) ? write(c.get(key)!) : [];
    });
    outlineInk(decls);
    if (name === "stuck" && def.stuckNow && decls.length) {
      const held = els.flatMap(el => parts.flatMap(p => stateForms(scope, el, p + def.stuckNow, partScope)));
      if (held.length) out.push(rule(held, decls.splice(0)));
    }
    decls.push(...writeStates(c, name));
    // A browser paints a native tick in its accent colour, never in its background (r6-p02/binary-css.ts).
    if (partScope && def.id === "answer_tick" && name === "picked") {
      decls.push(...decls.filter(([p]) => p === "background-color").map(([, v]) => ["accent-color", v] as const));
    }
    const selectors = els.flatMap(el => parts.flatMap(p => stateForms(scope, el, p, partScope)));
    if (name === "stuck" && def.id === "pinned_bar" &&
        (c.has("state.stuck.left") || c.has("state.stuck.right") || c.has("state.stuck.max_width"))) {
      // Fixed bars own their insets. A sticky footer paints the fade across the whole row.
      const size = ([key]: Decl) => ["left", "right", "width", "max-width", "margin-inline"].includes(key);
      out.push(rule(selectors.map(s => s + ":where(:not([data-lg-pin-footer] > *))"), decls.filter(size)));
      const other = decls.filter(d => !size(d));
      decls.length = 0;
      decls.push(...other);
      const pin = { sel: '.lg-continue[data-lg-pin="bottom"]', pseudo: "" };
      const footers = forms(scope, pin, partScope, s => `[data-lg-pin-footer]:has(> ${s}[data-lg-stick-now])`);
      out.push(rule(footers, [["width", "100%"]]));
      const buttons = footers.map(s => s + " > " + pin.sel);
      const canvas = forms(scope, pin, partScope, s => s + ":is(#lg-studio-canvas-render *)");
      const dims: Decl[] = [];
      for (const edge of ["left", "right", "max_width"] as const) {
        const key = `state.stuck.${edge}` as const;
        if (c.has(key)) dims.push([`--lg-stuck-${edge}`, `${c.get(key)}px`]);
      }
      // An unspecified edge keeps its centred resting position, including the pin's cap.
      out.push(rule([...buttons, ...canvas], [
        ...dims,
        ["--lg-rest-edge", "max(var(--lg-pin-inset,0px),(var(--lg-pin-space,100%) - var(--lg-pin-max,100%))/2)"],
        ["--lg-room", "max(0px,var(--lg-pin-space,100%) - var(--lg-stuck-left,var(--lg-rest-edge)) - var(--lg-stuck-right,var(--lg-rest-edge)))"],
        ["--lg-span", "min(var(--lg-room),var(--lg-stuck-max_width,100%))"],
        ["width", "var(--lg-span)"], ["max-width", "100%"],
        ["margin-left", "calc(var(--lg-stuck-left,var(--lg-rest-edge)) + (var(--lg-room) - var(--lg-span))/2)"],
        ["margin-right", "auto"],
      ]));
      out.push(rule(canvas, [["left", "var(--lg-pin-start,0px)"], ["right", "auto"]]));
    }
    if (decls.length && selectors.length) out.push(rule(selectors, decls));
    const effect = `state.${name}.effect`;
    if (selectors.length && c.has(effect)) {
      const value = c.get(effect);
      const animation = value === "none" ? "none" : `lg-look-state-${value} 360ms ease-out 1`;
      out.push(`@media (prefers-reduced-motion:no-preference){${rule(selectors, [["animation", animation]])}}`);
    }
    const spinner = `state.${name}.spinner`;
    if (c.has(spinner)) {
      const rings = els.flatMap(el => el.pseudo ? [] : parts.flatMap(p => stateForms(scope, el, p, partScope)));
      if (rings.length) out.push(rule(rings.map(s => s + "::after"), spinnerRing(c.get(spinner) === "show")));
    }
    if (name !== "picked" && def.id !== "answer_card") continue;
    const tick = c.has(`state.${name}.tick`) ? TICK[String(c.get(`state.${name}.tick`))] : undefined;
    const labels = tick ? els.flatMap(el => el.tick ? parts.flatMap(p => stateForms(scope, el, p, partScope)).map(s => s + el.tick) : []) : [];
    if (tick && labels.length) out.push(rule(labels.map(s => s + "::before"), tick.before) + rule(labels.map(s => s + "::after"), tick.after));
  }
  const motion = PHASES.flatMap(phase => {
    const decls = MOTION_ENTRIES.flatMap(([value, css]): Decl[] => {
      const key = `motion.${phase}.${value}`;
      return c.has(key) ? [[`--lg-look-play-${phase}-${value}`, css(c.get(key)!)]] : [];
    });
    decls.push(...writeMotion(c, phase));
    return decls;
  });
  if (motion.length) out.push(rule(els.flatMap(el => forms(scope, el, partScope)), motion));
  // An explicit exit schedule on a single-answer list runs while the
  // selected choice is held. Navigation and reduced motion remain independent.
  if (partScope && def.id === "answer_card" && c.get("motion.out.type") === "fade" &&
      c.has("motion.out.delay_ms") && c.has("motion.out.duration_ms")) {
    const lists = forms(scope, { sel: ':is(.lg-answer-group,.lg-card-grid)', pseudo: "" }, partScope)
      .map(s => s + ':has(> [data-lg-choice][aria-checked="true"])');
    const fade = `lg-answer-exit ${Number(c.get("motion.out.duration_ms"))}ms linear ${Number(c.get("motion.out.delay_ms"))}ms`;
    out.push("@media (prefers-reduced-motion:no-preference){@keyframes lg-answer-exit{to{opacity:0}}" +
      rule(lists, [["animation", fade]]) + "}");
  }
  if (c.has("motion.loop.repeat")) {
    // Only the active loop repeats: not the Continue button's turn-on effect after it in the list, nor a pinned bar's arrival and exit. Shine runs on its pseudo-element (l5/theme-motion.ts).
    const loops = els.flatMap(el => el.pseudo ? [] : forms(scope, el, partScope))
      .flatMap(s => [`${s}[data-lg-loop]:not([data-lg-loop=shine],[data-lg-stick-motion],[data-lg-stick-arriving])`, `${s}[data-lg-loop=shine]::after`]);
    if (loops.length) out.push(rule(loops, [["animation-iteration-count", c.get("motion.loop.repeat") === "once" ? "1" : "infinite,1"]]));
  }
}

// Shown: not hidden, and not an empty element (an empty subheadline paragraph draws nothing; a picture is never empty).
const SHOWN = ":not([hidden],[type=hidden],script,style,template,:empty:not(img,input))";
// Out of the flow between two neighbours: hidden, empty, or a question label (visually hidden over a choice group).
// ponytail: named X30 residual (S0). A CSS selector cannot tell a shown label from a hidden one, so past a SHOWN
// question label the zero also reaches the element before the label (its one far margin). Choice questions hide the
// label (choice_look label:hidden); input and yes/no questions may show it.
// Upgrade path: skip only the hidden label (choice-look-css's :has(+[data-l2-label=hidden]) forms) once S3 fills
// field_label. Test: dyn-look-l1-css "X30 residual".
const SKIP = ":is([hidden],[type=hidden],script,style,template,.lg-label,:empty:not(img,input))";
/** The element before (after) `x` as drawn: right before it, or past one skipped element. `x` of before() is a
 *  relative selector tail (it goes inside :has, which cannot hold another :has). */
const before = (x: string) => [`*:has(+ ${x})`, `*:has(+ ${SKIP} + ${x})`];
const after = (x: string) => [`${x} + *`, `${x} + ${SKIP} + *`];
const FIRST = `:nth-child(1 of ${SHOWN})`;
// Not shown (X32: one such element may sit between the element drawn above and the next block).
// The design's question card, whose side margins cancel its .lg-content's side padding (X41).
const BLEED = ".lg-question-card";
const EMPTY_TITLE = `${BLEED} > :is(h1.lg-headline,p.lg-subheadline):empty`;
const HIDDEN = ":is([hidden],[type=hidden],script,style,template,:empty:not(img,input))";
// X41: a question label its answer group hides (choice look label "hidden": l2/shared/choice-look-css.ts draws it 1 px
// and out of flow) is not drawn either; X32 skips it right before the block that hides it (a :has cannot go in HIDDEN,
// which is used inside :has).
const LABEL = ".lg-label";
/** A field's box right after its label (a dropdown): the card's gap stands between the two, whichever role spaces the question. */
const LABELLED_BOX = `${LABEL} + ${BOXED},${LABEL} + style + ${BOXED}`;
const HIDES_LABEL = "[data-l2-label=hidden]";
/** What X32 skips between the element drawn above and the next block: [the skipped elements, what that block then is]. */
const SKIPS: readonly (readonly [string, string])[] =
  [["", ""], [`${HIDDEN} + `, ""], [`${LABEL} + `, HIDES_LABEL], [`${HIDDEN} + ${LABEL} + `, HIDES_LABEL]];
const LAST = `:nth-last-child(1 of ${SHOWN})`;
/** Wrappers between an element and the scope root (card → section → content area → slot region). */
const CLIMB = 4;
// ponytail: X32 looks this many levels into the block above for the element that ends it (every check 7 place: 0;
// each level adds about 0.5 KB per stored above_after value). Upgrade path: raise it when a design nests deeper.
const DOWN = 2;
/** Keys that make an element draw a box (fill, border, shadow): its inner space is then visible, never zeroed. */
const DRAW_KEYS = ["box.fill.type", "box.fill.colour", "box.border.width", "box.border.colour", "box.shadow.colour",
  "box.shadow.blur", "box.shadow.spread", "box.shadow.step"];
// These roles can have padding on the element itself, even with no stored fill, border or shadow.
const BOX_ROLES: readonly RoleId[] = [
  "column", "header_row", "progress_row", "pinned_bar", "popup", "footer_row", "back_button",
  "headline", "body_text", "helper_text", "legal_text", "big_number", "field_label", "chart_label",
  "answer_card", "answer_text", "answer_picture", "answer_tick", "chip", "button", "input", "unit_switch",
  "info_card", "info_card_text", "group_box", "review_card",
];
// X30 (a): a transparent column's padding counts as part of a gap it sets. The design's card is checked in sideRules.
// Every box role stays protected as a descendant. Only the column leaves this list: footer and progress rows can be painted by default.
const DRAWN_BOX_ROLES = BOX_ROLES.filter(id => id !== "column");
/** X32 stops at an answer card's own compound. For padding resets inside a wrapper keep the full selectors:
 *  a bare last compound could be any button or span, and these selectors can themselves contain :has(). */
function boxesOf(registry: ReadonlyMap<string, RoleDef>, padding = false): { box: string; open: string } {
  const roles = padding ? BOX_ROLES : ["answer_card"];
  const boxes = [...new Set(roles.flatMap(r => {
    const def = registry.get(r);
    return def ? drawnElements(def, registry, undefined) : [];
  }).filter(e => !e.pseudo && !e.only).map(e => {
    const sel = e.listItem ?? self(e);
    return padding ? sel : sel.slice(lastCompoundStart(sel));
  }))];
  return boxes.length ? { box: `:is(${boxes.join(",")})`, open: `:not(${boxes.join(",")})` } : { box: "", open: "" };
}

/** lookSideCss for one role and pass, appended to `out`. */
function sideRules(out: string[], scope: string, def: RoleDef, registry: ReadonlyMap<string, RoleDef>,
  partScope: string | undefined, elements: El[], c: Ctx): void {
  const above = c.has("place.above"), below = c.has("place.below");
  const afterRoles = LOOK_ROLES.filter(r => c.has(AFTER + r));
  const afterRole = afterRoles.length > 0;
  const pads = def.id === "column" ? (["top", "right", "bottom", "left"] as const).filter(s => c.has(`box.pad.${s}`)) : [];
  const fills = def.id === "column" && (c.has("box.fill.colour") || c.has("box.fill.type"));
  if (!above && !below && !afterRole && !pads.length && !fills) return;
  const els = elements.filter(el => !el.pseudo && !(el.fixedEdge && (above || below)))
    .map(el => el.listItem ? { ...el, sel: el.listItem } : el);
  if (!els.length) return;
  // The element without the scope (every rule below is already scoped, and the element sits inside the wrapper).
  const me = `:is(${[...new Set(els.flatMap(el => forms("", el, partScope)))].join(",")})`;
  // The space above and below a question goes around all of it (questionEdges): its field, or the box of its fields, is
  // the first thing after a label and the last one before a help line or an error text.
  const question = def.id === "input" && els.some(el => el.sel === FIELD);
  const block = question ? `:is(${[`${FIELD}:where(:not(${FIELD_BOXES} *))`, FIELD_BOXES].flatMap(sel => forms("", { sel, pseudo: "" }, partScope)).join(",")})` : me;
  const first = question ? FIRST.replace(SHOWN, `${SHOWN}:not(${LABEL})`) : FIRST;
  const last = question ? LAST.replace(SHOWN, `${SHOWN}:not(${HELP},.lg-error)`) : LAST;
  const previous = (x: string) => question ? before(x).map(sel => sel.replace("*", `*:not(${LABEL})`)) : before(x);
  const next = (x: string) => question ? [...after(x).map(sel => `${sel}:not(${HELP})`), `${x} + ${HELP} + *`] : after(x);
  const { open } = boxesOf(registry);
  // `within`: the rule only for the elements of an @scope (X32), still with no specificity past the scope.
  let within = "";
  // X30 (b): keep every column gap reset, including neighbours and skipped titles, outside painted cards.
  const paintedCard = def.id === "column" ? `${BLEED}:not(.lg-frame-slot--bare *)` : "";
  let outsideCard = paintedCard ? `:not(${paintedCard} *)` : "";
  const zero = (sels: string[], props: string[]) => {
    out.push(rule(sels.map(sel => `${scope ? `${scope} ` : ""}:where(${sel}${outsideCard})${within}`), props.map(p => [p, "0"] as const)));
  };
  // The rules `draw` writes, inside `at` (an @scope block), `inside` naming the elements of the scope.
  const inBlock = (at: string, inside: string, draw: () => void) => {
    const start = out.length;
    within = inside;
    draw();
    within = "";
    const body = out.splice(start).join("");
    if (body) out.push(`${at}{${body}}`);
  };
  // From wrapper k levels up down to the element, each step the first (last) shown child, never through a box.
  const path = (k: number, edge: string, target = me) => `> ${`*${edge}${open} > `.repeat(k - 1)}${target}${edge}`;
  const levels = Array.from({ length: CLIMB }, (_, i) => i + 1);
  // An empty title's margins collapse into the gap. Follow the same first shown path from the card (above)
  // or the block after the preceding role (above_after), and only clear titles before the card's first shown child.
  const resetLeadingTitle = (from: string, target = me, edge = FIRST) => {
    const paths = levels.map(k => `${path(k, edge, target)}:is(${BLEED} *)`);
    zero([`${from}:has(${paths.join(",")}) :is(${EMPTY_TITLE}):has(~ ${FIRST})`], ["margin-top", "margin-bottom"]);
  };
  // A slot or column can reach a padded part through several wrappers. Exclude the part and everything inside it
  // from the padding reset, without changing the path that finds the preceding role.
  const innerPadding = (from: string, wrappers: string[], side: string, filter = "") => {
    const { box, open } = boxesOf(registry, true);
    const outside = box ? `${open}:not(${from} ${box} *)` : "";
    zero([`:is(${wrappers.join(",")})${outside}${filter}:has(> *)`], [`padding-${side}`]);
  };
  const inside = (from: string, side: "top" | "bottom", withPadding: boolean, filter = "") => {
    const edge = side === "top" ? FIRST : LAST;
    // Like l3/client/place.ts, clear the slot and the layout's outer margin, then stop at the layout.
    // A leaf can share this slot look, so keep walking through its wrappers.
    const stop = withPadding && els.some(el => el.layoutBox === "slot")
      ? ":not(.lg-stack,.lg-grid-container,.lg-columns,.lg-card-panel)" : "";
    const down = (k: number) => `${from} > ${`*${edge}${open}${stop} > `.repeat(k - 1)}*${edge}`;
    zero(levels.map(down), [`margin-${side}`]);
    if (withPadding) innerPadding(from, levels.map(down), side, filter);
  };
  // X30 (b): a column gap stops at the painted question card, whether it is the column itself or inside the slot.
  // Bare cards count as wrappers. Stored column padding (X41) still replaces the design inset.
  const gapPadding = (target: string, side: "top" | "bottom") => {
    const unpainted = paintedCard ? `:not(${paintedCard})` : "";
    zero([`${target}${open}${unpainted}:has(> *)`], [`padding-${side}`]);
    inside(`${target}${open}`, side, true, unpainted);
  };
  // mediaCss and hiddenMediaCss hide native media when a replacement is inserted.
  // It can still be the first child, so guard both paths to its immediate wrapper.
  const picture = def.id === "answer_picture";
  const visible = picture ? ":not([data-p02-media-hidden],:has(> .lg-l2-media))" : "";
  // A decoration may trigger above_after but takes no space at the parent's edge.
  // Ignore it only when finding the first in-flow child for the padding reset.
  const flow = [...new Set(els.flatMap(el => el.outOfFlowBefore ? forms("", el, partScope)
    .map(sel => `${sel}:nth-child(1 of ${SHOWN}:not(${el.outOfFlowBefore}))`) : []))];
  const firstInFlow = flow.length ? `:is(${flow.join(",")})` : "";
  // A row shares its card's edges in either direction, regardless of insertion order.
  // Keep the usual first/last path for stacks. Only the button loses built-in padding.
  const answerEdge = (side: "top" | "bottom", child = `:has(> ${me}${SHOWN})`) => {
    if (!picture && def.id !== "answer_text") return;
    const group = ":is(.lg-answer-group,.lg-card-grid):not([data-r6-answer-look])";
    const sides = ":is([data-l2-place=left],[data-l2-place=right])";
    const media = ":is(.lg-l2-media,.lg-card-icon:not(:empty),.lg-card-img)";
    // Only real photos stack in a tiled group. An icon can still sit beside its title.
    const tile = "[data-l2-tile] > :is(:has(> [data-l2-media=picture]),:has(> .lg-card-img):not(:has(> .lg-l2-media)))";
    const rows = [
      `${sides} > [data-lg-choice]:has(> ${media})`,
      ":is([data-l2-look=picture_right],[data-l2-look=list_circles],[data-l2-look=list_ticks]) > [data-lg-choice]",
      "[data-multi-buttons]:not([data-l2-place=top],[data-l2-place=background]) > .lg-card-multi",
    ];
    if (!picture) rows.push(".lg-tscard[data-lg-other-trigger]",
      ":is([data-l2-look=list_circles],[data-l2-look=picture_right],[data-lg-vlogos]) > [data-lg-other-trigger]");
    // A wrapped subtitle owns the bottom edge. In the two side grids the media
    // spans both rows (mediaCss / choiceLookCss), so it still reaches the bottom.
    const wraps = picture ? `${sides}:not([data-component-type=IconCardAnswerGrid],[data-l2-look=picture_right])`
      : `:is(${sides},[data-l2-look=picture_right])`;
    const subtitles = ":not([data-r6-hide-subtitles],[data-multi-subtitles=hide])";
    const second = ":is(.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub)";
    const edge = side === "top" ? "" : `:not(${wraps}${subtitles} > :has(> ${second}${SHOWN}))`;
    zero([`${group} > button:is(${rows.join(",")}):not(${tile})${edge}${visible}${child}`], [`padding-${side}`]);
  };
  // An element that draws nothing at this level (no fill, border or shadow stored): its own inner space on a side it
  // sets is part of the gap too, unless stored (its look rule wins).
  const draws = DRAWN_BOX_ROLES.includes(def.id) || DRAW_KEYS.some(k => c.get(k) !== undefined);
  if (above || below) zero([`*:has(> ${block}${question ? `,> :is(${BOXED},${CHOSEN}) ${block}` : ""})${visible}`], ["row-gap"]);
  if (above) {
    if (firstInFlow) zero([`*:has(> ${firstInFlow})${visible}`], ["padding-top"]);
    resetLeadingTitle(BLEED, block, first);
    zero(previous(block), ["margin-bottom"]);
    for (const x of previous(block)) inside(`${x}${open}`, "bottom", false);
  }
  // X32: place.above_after.<role> draws where that role's element is drawn right above (afterScope), so it zeroes only
  // there: the margin of the element (or of the wrapper ending with it) before the block and the margins its last shown
  // descendants close it with; the gap between the two; the margin and padding of every wrapper the block opens down
  // to this element; this element's own inner space when it draws nothing.
  // Wrapper paths inside :has need the flow elements themselves, before asList adds its own :has.
  const outer = afterRole && els.some(el => el.inner)
    ? `:is(${els.flatMap(el => el.inner ? [] : forms("", el, partScope)).join(",")})` : me;
  for (const r of afterRoles) {
    const s = afterScope(r, registry, !above);
    // R-k: listed elements as their container (after another role) or not at all (after their own role).
    const targets = afterTargets(els, r, def.id);
    if (!s || !targets.length) continue;
    const me = `:is(${[...new Set(targets.flatMap(el => forms("", el, partScope)))].join(",")})`;
    // Inside :has, "+ list > item" makes the same test as "+ list:has(> item)" without nesting.
    const adjacent = r !== def.id && els.some(el => el.list)
      ? [...new Set(els.filter(el => !el.inner).map(el => {
        const root = el.list ? { sel: el.list, pseudo: "" } : el;
        const selector = `:is(${forms("", root, partScope).join(",")})`;
        return el.list ? `${selector} > ${el.sel.slice(lastCompoundStart(el.sel))}` : selector;
      }))] : [me];
    const chain = (skips: typeof SKIPS) => skips.flatMap(([skip, then]) => [
      ...(then ? [] : adjacent.map(sel => `+ ${skip}${sel}`)),
      ...levels.map(u => `+ ${skip}*${open}${then} ${path(u, FIRST, outer)}`),
    ]);
    const toMe = chain(SKIPS);
    inBlock(`@scope (${s.prev}:has(${toMe.join(",")}))`, "", () => {
      zero([":scope"], ["margin-bottom"]);
      inside(`:scope${open}`, "bottom", false);
    });
    // ponytail: the gap of a flex or grid box only right between the role's element and this element, as place.above
    // zeroes it (X30); one level up, or after a wrapper ending with it, it stays (2 to 6 KB more per value; after a
    // wrapper it needs a :has inside a :has). Upgrade path: the wider rule when check 7 finds such a gap.
    // In an @scope as well (the page root), like every X32 rule: a browser without @scope then draws none of them.
    inBlock("@scope (:root)", ":where(:scope *)", () => {
      // This match is inside :has, so exclude the hidden-label pair from the field side.
      const shown = r === "field_label" ? `:not(${LABEL} + ${HIDES_LABEL})` : "";
      const pair = (targets: string[]) => `:has(${targets.map(sel => `> ${s.r} + ${shown}${sel},> ${s.r} + ${HIDDEN} + ${sel}`).join(",")})`;
      const match = pair(adjacent);
      zero([`*${match}${visible}`], ["row-gap"]);
      if (!above) {
        answerEdge("top", match);
        if (firstInFlow) zero([`*${pair([firstInFlow])}${visible}`], ["padding-top"]);
      }
      // X41: a skipped element that draws nothing keeps no margin there (an empty one's collapses into the gap).
      zero([`${s.prev} + ${HIDDEN}:has(${chain(SKIPS.filter(([skip]) => !skip.startsWith(HIDDEN))).join(",")})`], ["margin-top", "margin-bottom"]);
    });
    inBlock(s.at, ":where(:scope,:scope *)", () => {
      if (!above) resetLeadingTitle(":scope", outer);
      zero(levels.map(k => `*:has(${path(k, FIRST, outer)})`), ["padding-top", "margin-top"]);
      if (!draws && !above) gapPadding(me, "top");
    });
  }
  if (below) {
    zero(next(block), ["margin-top"]);
    for (const x of next(block)) inside(`${x}${open}`, "top", false);
  }
  for (const [on, edge, near, far] of [[above, first, "top", "bottom"], [below, last, "bottom", "top"]] as const) {
    if (!on) continue;
    answerEdge(near);
    zero(levels.map(k => `*:has(${path(k, edge, block)})${k === 1 ? visible : ""}`), [`padding-${near}`]);
    const labelled = question && near === "top" ? `:not(${LABELLED_BOX})` : "";
    zero(levels.map(k => `*${open}${labelled}:has(${path(k, edge, block)})`), [`margin-${near}`]);
    zero(levels.flatMap(k => near === "top" ? previous(`*${open} ${path(k, edge, block)}`)
      : next(`*${open}:has(${path(k, edge, block)})`)), [`margin-${far}`]);
    if (!draws) gapPadding(me, near);
  }
  outsideCard = ""; // X41: stored column padding still replaces the design inset.
  for (const side of pads) {
    if (side === "left" || side === "right") {
      innerPadding(me, levels.map(k => `${me} > ${`*${open} > `.repeat(k - 1)}*`), side);
      // X41: the question card's side margins only cancel .lg-content's side padding (default-funnel styles.ts, "the
      // padding-cancellation"); that padding is zeroed above, so the card would stick out past the column by as much.
      zero([`${me} ${BLEED}`], [`margin-${side}`]);
      continue;
    }
    inside(me, side, true);
  }
  // X41: show the column through the default card. A part's own panel has its own selector.
  if (fills && !c.hasCardBackground) out.push(rule([`${scope ? `${scope} ` : ""}:where(${me} ${BLEED})`], [["background", "none"]]));
}

// --- part tag --------------------------------------------------------------------------------------------------------

/** Canonical JSON: object keys sorted, arrays in order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = (1n << 64n) - 1n;
/** FNV-1a 64 over the UTF-8 bytes; the high 48 bits (the best mixed) as 12 hex. Synchronous, same in every place. */
function lookId(look: unknown): string {
  let h = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(canonical(look))) h = ((h ^ BigInt(byte)) * FNV_PRIME) & MASK_64;
  return (h >> 16n).toString(16).padStart(12, "0");
}
const partScopeOf = (id: string) => `[data-lg-look="${id}"]`;
// A part with only a phone or desktop override still needs its scope tag.
const PROBE_BREAKPOINTS: LookBreakpoints = getFunnelDesign().breakpoints;

const hasBadgeText = ({ props }: Record<string, unknown>) =>
  isObj(props) && isObj(props.plan_cards_look) && isFunnelColour(props.plan_cards_look.badge_text_colour);

/** The part-scope tag of a section component node: {} when it has no look or nothing in it is drawable (bytes
 *  unchanged); else { "data-lg-look": <12-hex hash of node.look's canonical JSON> } — the same look gives the same id in
 *  every place, so two parts with the same look share rules safely. */
export function lookAttrs(node: { look?: Looks }, opts: Pick<LookCssOptions, "roles"> = {}): Record<string, string> {
  const look = isObj(node) ? node.look : undefined;
  if (!isObj(look)) return {};
  // A badge draws differently beside an older text colour, so the same look then has an id of its own.
  const id = lookId(isObj(look.chip) && hasBadgeText(node as Record<string, unknown>) ? { ...look, badgeText: true } : look);
  // Probe before choosing a design. A conditional alignment alone can require the part tag.
  const probe = { partScope: partScopeOf(id), roles: opts.roles };
  return drawLooks("", look, PROBE_BREAKPOINTS, probe, roleRules, true) ? { "data-lg-look": id } : {};
}

// --- what the places wire ------------------------------------------------------------------------------------------

/** The funnel's own looks from its theme_json (string or parsed object): `theme_json.looks`, beside theme_id or inside
 *  an inline theme; undefined when there is none. */
export function funnelLooksOf(themeJson: unknown): Looks | undefined {
  let theme = themeJson;
  if (typeof theme === "string") {
    try { theme = JSON.parse(theme); } catch { return undefined; }
  }
  return isObj(theme) && isObj(theme.looks) ? theme.looks as Looks : undefined;
}

export function hasStoredLooks({ saved, funnel }: { saved?: Looks; funnel?: Looks }): boolean {
  return [saved, funnel].some(level => level && Object.entries<unknown>(level).some(([role, values]) =>
    role === CUSTOM_STYLING ? typeof values === "string" && values.length > 0 : isObj(values) && Object.keys(values).length > 0));
}

/** Changing progress thickness alone must not introduce padding around the questions. */
export function hasPhoneInsetLooks({ saved, funnel }: { saved?: Looks; funnel?: Looks }): boolean {
  const track = funnel?.progress_track;
  if (!track || !Object.hasOwn(track, "size.height")) return hasStoredLooks({ saved, funnel });
  const { ["size.height"]: height, ...rest } = track;
  return hasStoredLooks({ saved, funnel: { ...funnel, progress_track: rest } });
}

/** The saved theme's looks overlaid by the funnel's own, per role and key: the funnel's value wins (owner ruling D9),
 *  custom_styling included; a null takes the value below it away (precedence.ts, never stored). Inputs are not changed. */
export function mergeThemeLooks(saved?: Looks, funnel?: Looks): Looks {
  const out: Record<string, unknown> = {};
  for (const level of [saved, funnel]) {
    if (!isObj(level)) continue;
    for (const [role, values] of Object.entries(level)) {
      if (role === "__proto__") continue;
      if (role === CUSTOM_STYLING) { if (typeof values === "string") out[role] = values; continue; }
      if (!isObj(values)) continue;
      const inherited = out[role];
      if (isObj(inherited)) {
        for (const key of Object.keys(values)) {
          const partners = exclusivePartners(key);
          if (!partners.some(other => Object.hasOwn(inherited, other))) continue;
          if (validateLook({ [role]: { [key]: values[key] } }, "funnel").length) continue;
          for (const other of partners) delete inherited[other];
        }
      }
      out[role] = Object.fromEntries(Object.entries({ ...(isObj(inherited) ? inherited : {}), ...values }).filter(([, v]) => v !== null));
    }
  }
  return out as Looks;
}

// Motion and visibility readers need the element's own values. Register each emitted
// name once per sheet, outside responsive blocks. With "*" and no initial value an
// unset property still reads as "" and var() keeps its fallback.
function withLocalProperties(css: string): string {
  const names = css.match(/(?<=[{;])--lg-look-(?:play-[\w-]+|tap-filter|tap-ms|effect|spinner|off)(?=:)/g);
  if (!names) return css;
  return [...new Set(names)].map(name => `@property ${name}{syntax:"*";inherits:false}`).join("") + css;
}

/** The theme look sheet of a place: the saved theme's looks overlaid by the funnel's own (mergeThemeLooks), drawn. */
export function themeLookSheet(scope: string, looks: LookLevels | undefined,
  breakpoints: LookBreakpoints, opts: Pick<LookCssOptions, "roles" | "design" | "place" | "reduce"> = {}): string {
  const merged = mergeThemeLooks(looks?.saved, looks?.funnel);
  const own = looks?.funnelTheme;
  const hasCardBackground = isFunnelColour(looks?.theme?.card_defaults?.background_role)
    || (isObj(own) && isObj(own.card_defaults) && isFunnelColour(own.card_defaults.background_role));
  const theme = { ...opts, hasCardBackground };
  const shape = merged?.popup?.["place.variant"];
  const popup = shape === "side_drawer"
    ? `:root{--lg-dyn-popups-shape:${shape}!important}` : "";
  return popup + withLocalProperties(lookCss(scope, merged, breakpoints, theme)) + lookSideCss(scope, merged, breakpoints, theme);
}

export type LookLevels = { saved?: Looks; funnel?: Looks; theme?: ThemeRecord | null; funnelTheme?: unknown };

/** A stored look competes only in its own pass. A mapped default applies at every width
 *  until a stored height choice replaces it. The design's built-in size never competes. */
function hasHeightPartner({ saved, funnel, theme, funnelTheme }: LookLevels, role: RoleId,
  own: string, partner: string, suffix: string): boolean {
  const page = effectiveLook(role, { savedTheme: saved, funnelTheme: funnel, rows: rowsForKey(role, partner),
    old: { theme: { theme }, funnel: { theme: funnelTheme } } });
  if (suffix && page[partner + suffix] !== undefined) return true;
  const base = page[partner];
  if (base === undefined) return false;
  if (base === saved?.[role]?.[partner] || base === funnel?.[role]?.[partner]) return !suffix;
  return page[own] === undefined && page[own + suffix] === undefined;
}

/** A slot's own space puts a dropdown's label and box in one wrapper, out of reach of the card's gap (styles.ts "> * + *"). */
function labelledBoxGap(scope: string, partScope: string, look: Looks, design: EffectiveFunnelDesign): string {
  if (!Object.keys(look.slot ?? {}).some(key => /^place\.(?:above|below)(?:@|$)/.test(key))) return "";
  const boxes = `${LABELLED_BOX},${LABELLED_BOX.replaceAll(BOXED, ".lg-vehicle-dropdown")}`;
  const gap = (size: string) => rule([scoped(scope, `${partScope} > :where(${boxes})`)], [["margin-top", size]]);
  return `${gap(design.spacing.stack)}@media (max-width: ${design.breakpoints.mobileMax}){${gap(design.spacing.stackMobile)}}`;
}

/** A car question drawn as a drop-down has no answer list: its list's or its field's own space is that of a box around
 *  fields, and the field in it has none. A slot's own space already goes around the whole question. */
function carDropdownCss(scope: string, partScope: string, look: Looks, breakpoints: LookBreakpoints, part: { design: EffectiveFunnelDesign } & LookCssOptions & { layoutPart?: boolean }): string {
  const space = (role: "slot" | "answer_list" | "input") =>
    Object.entries(look[role] ?? {}).filter(([key]) => /^place\.(?:above|below)(?:@|$)/.test(key));
  // A car shown as a list carries the answer width on its dropdown wrapper.
  const widths = Object.entries(look.answer_list ?? {}).filter(([key]) => /^size\.(?:width|max_width)(?:@|$)/.test(key));
  const list = widths.length && (part.roles ?? ROLES).find(r => r.id === "answer_list");
  const widthCss = list ? drawLooks(scope, { answer_list: Object.fromEntries(widths) }, breakpoints, {
    ...part, roles: [{ ...list, elements: [{ part: "part-car", selector: ".lg-vehicle-dropdown" }] }],
  }, roleRules) : "";
  const slot = space("slot").map(([key]) => key.split("@")[0]);
  const own = [...space("input"), ...space("answer_list")].filter(([key]) => !slot.includes(key.split("@")[0]));
  const box = { input: Object.fromEntries(own) } as Looks;
  const field = [`.lg-vehicle-dropdown${partScope} > ${FIELD}${FIELD}`, `${partScope} .lg-vehicle-dropdown > ${FIELD}${FIELD}`];
  // The field's own rules take the card's gap away between the label and the box: it stands there again.
  const { stack, stackMobile } = part.design.spacing;
  const gap = (size: string) => rule([scoped(scope, `${LABEL} + .lg-vehicle-dropdown${partScope}`)], [["margin-top", size]]);
  return widthCss + (space("input").length ? rule(field.map(sel => scoped(scope, sel)), [["margin-top", "0"], ["margin-bottom", "0"]]) +
    `${gap(stack)}@media (max-width: ${part.design.breakpoints.mobileMax}){${gap(stackMobile)}}` : "") +
    (own.length ? drawLooks(scope, box, breakpoints, part, roleRules) + lookSideCss(scope, box, breakpoints, part) : "")
      .replaceAll(FIELD_BOXES, ":is(.lg-vehicle-dropdown)");
}

/** The part look sheet of a place: for every component node (children walked too) whose look is drawable, its rules
 *  under its [data-lg-look] tag, each id once, in document order. `nodes` = a node list (or one node). */
export function partLookSheet(scope: string, nodes: unknown, breakpoints: LookBreakpoints,
  opts: Pick<LookCssOptions, "roles" | "design" | "place" | "reduce"> & { levels?: LookLevels } = {}): string {
  // A leaf and a layout can share a slot look. Keep first-use order, but restrict the
  // shared box selectors whenever any instance is a layout, even if the leaf came first.
  const parts = new Map<string, { node: Record<string, unknown>; layoutPart: boolean }>();
  const dropdowns = new Set<string>();
  const dates = new Set<string>();
  let firstColumn = false, stackedColumn = false;
  const stack: unknown[] = Array.isArray(nodes) ? [...nodes].reverse() : [nodes];
  while (stack.length) {
    const node = stack.pop();
    if (!isObj(node)) continue;
    // First column is a Stack property, so the group may have no look id.
    if (node.type === "Stack" && isObj(node.props) && node.props.direction === "horizontal") {
      const first = node.props.first_column_px;
      if (typeof first === "number" && Number.isInteger(first) && first > 0 && first <= 1200) {
        firstColumn = true;
        if (node.props.mobile !== "keep") stackedColumn = true;
      }
    }
    const id = lookAttrs(node as { look?: Looks }, opts)["data-lg-look"];
    if (id !== undefined) {
      const layoutPart = L3_CONTAINER_TYPES.some(type => type === node.type);
      if (node.type === "DropdownQuestion") dropdowns.add(id);
      if (node.type === "DateQuestion") dates.add(id);
      if (layoutPart || !parts.has(id)) parts.set(id, { node, layoutPart });
    }
    if (Array.isArray(node.children)) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  let css = "";
  if (firstColumn) {
    const group = scoped(scope, '.lg-stack[style*="--lg-first-column"]');
    css += `${group}{flex-wrap:nowrap}` +
      `${group} > :first-child{width:var(--lg-first-column);max-width:100%;flex-shrink:0}` +
      `${group} > :not(:first-child){min-width:0}`;
    if (stackedColumn && breakpoints.mobileMax && DESKTOP_MIN.test(breakpoints.mobileMax)) {
      css += `@media (max-width: ${breakpoints.mobileMax}){${group}:not([data-mobile="keep"]) > :first-child{width:100%}}`;
    }
  }
  for (const [id, { node, layoutPart }] of parts) {
    const part = { partScope: partScopeOf(id), roles: opts.roles, place: opts.place, reduce: opts.reduce,
      design: opts.design ?? getFunnelDesign(), layoutPart, badgeText: hasBadgeText(node) };
    const levels = typeof node.type === "string" ? opts.levels : undefined;
    css += drawLooks(scope, node.look as Looks, breakpoints, part, roleRules, true, levels) +
      lookSideCss(scope, node.look as Looks, breakpoints, part);
    // Clear wraps the field in a block. The ordinary margin yields to either authored side.
    if (dates.has(id) && Object.keys((node.look as Looks).input ?? {}).some(k => /^size[.]width(@|$)/.test(k))) {
      const box = ".l1-date-box > .lg-input";
      css += scoped(scope, box + part.partScope) + "," + scoped(scope, part.partScope + " " + box) + "{margin-inline:auto}";
    }
    if (dropdowns.has(id)) css += carDropdownCss(scope, part.partScope, node.look as Looks, breakpoints, part);
    if (dropdowns.has(id)) css += labelledBoxGap(scope, part.partScope, node.look as Looks, part.design);
  }
  return withLocalProperties(css);
}
