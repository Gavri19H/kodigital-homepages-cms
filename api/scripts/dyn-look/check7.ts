// Check 7 — "every control draws what it saves" (CONTRACT §9 check 7; S2 slice 3.7), measured in a real browser.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language" — a look is
// saved on the theme for a role (a designless element), and every drawing place must show it on that role's elements.
// One browser page per role × place × width; the caller opens it and supplies `draw` (save through the real admin
// handler + redraw the place; test/dyn-look-check7.test.ts). In that page: the place drawn WITHOUT the look is loaded
// and measured first (the baseline); per key a sample is chosen that validateLook accepts and that differs from the
// baseline. Samples that can show together are saved together. After each save the place is redrawn, loaded into the
// same page and every element of the role is measured. Each key is compared with the INDEPENDENT expectations
// table below (key → computed properties → the value the sample must show), written by hand from the shape's meaning
// and NEVER derived from look/css.ts, so a writer bug cannot agree with itself. Element model: draw-api §5 (part,
// selector, pseudo?, within?; a state pattern part is "&…" or a complete ancestor-state selector), read from
// look/roles.ts. :hover and :active use the mouse. Other declared states use the role's pattern to change classes or
// attributes on the element or its ancestor. The selector must still match after transitions settle. Pure Node + Playwright; no
// network (the caller routes every request to 404).
import type { Page } from "playwright";
import type { LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import { isPictureRadius, L3_CONTAINER_TYPES } from "../../src/public/leadgen/dynamic/l3/options";
import {
  lookKeyOffered, parseLookKey,
  LOOK_SCOPE, LOOK_SHAPE, ROLES, STATE_NAMES, roleById, validateLook,
  type LookValue, type LookValues, type RoleDef, type StateName,
} from "../../src/public/leadgen/look/index";
import { lookAfterOrder } from "../../src/public/leadgen/look/css";
import { frameDrawn, frameMarkup } from "../../src/public/leadgen/look/shape";
import { bindingFields, indexedField, isRowMembership } from "../../src/public/leadgen/look/binding-fields";
import { MAP_ROWS, type MapRow } from "../../src/public/leadgen/look/map/index";
import { bindingHomes, itemMembers } from "../../src/public/leadgen/look/project";
import { endsWithSelector, splitSelectorList } from "../../src/public/leadgen/look/roles";
import { DYN_PATH, runtimeScript } from "../../test/helpers/dyn-look-check7-charts";
import { prepareSurface } from "../../test/helpers/dyn-look-check7-surfaces";
import { visibleGapSource, type FixedEdge } from "./visible-gap";

// --- phase -----------------------------------------------------------------------------------------------------------

/** Ordinary groups in shape.values. States and motion expand separately from the shape's names and phases. */
export const PHASE_GROUPS: readonly string[] = ["box", "text", "size", "place"];
export const PHASE_STATES: readonly StateName[] = STATE_NAMES;
export const WIDTHS = [390, 1280] as const;
export type Width = (typeof WIDTHS)[number];
export const VIEWPORTS: Readonly<Record<Width, { width: number; height: number }>> = {
  390: { width: 390, height: 844 }, 1280: { width: 1280, height: 900 },
};

/** The shape's one key per preceding role (stored as place.above_after.<role id>). */
export const AFTER_KEY = "place.above_after.<role>";
/** Keys other stored keys of the same look hide completely: saved alone, in a second save of the same page. */
// X29/X30: place.below meets the next element's place.above (that one wins), so it is saved alone.
const LATER = new Set(["box.corners.all", "place.below"]);
// X29/X30 scope (S0): the roles with elements at G1 measure their spacing as visible gaps; S3–S5 add theirs here with
// their roles (the drawing rule, lookSideCss, already covers every role).
// X34: not the bar and its labels (progress_track, progress_fill, progress_label): their spacing is measured as the
// stored property, because as visible gaps it measures the row's box, not the look: on the classic bar the margins at
// the row's edges fold out of the row (the bar's space above and the label's space below measure 0 inside it) and the
// fixed-height track clips its fill (the fill's space below measures 0).
const GAP_ROLES = new Set(["headline", "column", "progress_row", "answer_card", "answer_text", "answer_picture"]);

/** X56: the roles that draw a tick (an element names its tick label, RoleElement.tick); state.<state>.tick of any
 *  other role draws nothing anywhere, so it is no test there (printed once as skipped by design). */
const drawsTick = (role: RoleDef) => role.elements.some(e => typeof e.tick === "string" && e.tick !== "");
const tickSkipsPrinted = new Set<string>();

/** The four places check 7 draws (test/helpers/dyn-look-check7-pages.ts PLACES) and the two where the roles inside
 *  the progress row are measured once more on the named steps (dyn-look-check7.test.ts STEPS_PLACES). */
const TICK_SKIP_PLACES = ["page", "canvas", "preview", "play"] as const;
const TICK_SKIP_STEPS = ["canvas", "preview"] as const;
/** S0: one line per skipped tick cell (role, key, place, width), named as the test would be. */
function tickSkipLines(role: RoleDef, states: readonly StateName[]): string[] {
  const steps = role.elements.some(e => e.within === "progress_row");
  return states.flatMap(name => {
    const key = `state.${name}.tick`;
    const why = lookKeyOffered(role.id, key) ? "X56: this role has no tick selector"
      : "G2: tick draws nothing on this role (X21 not_on, S0 handoff)";
    return [
      ...TICK_SKIP_PLACES.flatMap(place => WIDTHS.map(width => `${role.id} ${place} ${width} ${key}`)),
      ...(steps ? TICK_SKIP_STEPS.flatMap(place => WIDTHS.map(width => `${role.id} ${place} ${width} ${key} (named steps)`)) : []),
    ].map(cell => `check7 skipped by design: ${cell}: ${why}`);
  });
}

/** Every offered ordinary key (AFTER_KEY once), declared state value and motion pair. Only undeclared states
 *  are skipped. Missing expectations and missing drawing rules must surface as failures in checkLoad. */
export function phaseKeys(role: RoleDef): { keys: string[]; skipped: StateName[] } {
  // A value not offered on this role (shape `not_on`, X17) is no look-shape value of it: the panel hides it.
  const base = Object.keys(LOOK_SHAPE.values).filter(key => PHASE_GROUPS.includes(key.split(".")[0]!) &&
    lookKeyOffered(role.id, key === AFTER_KEY ? "place.above_after.headline" : key));
  const states = PHASE_STATES.filter(name => role.states?.[name] !== undefined);
  const values = Object.keys(LOOK_SHAPE.states.values).filter(value => value !== "tick" || drawsTick(role));
  const stateKeys = states.flatMap(name => values.map(value => `state.${name}.${value}`))
    .filter(key => lookKeyOffered(role.id, key));
  const motionValues = Object.keys(LOOK_SHAPE.motion.values);
  const motionKeys = LOOK_SHAPE.motion.phases.flatMap(phase => motionValues.map(value => `motion.${phase}.${value}`))
    .filter(key => lookKeyOffered(role.id, key));
  const skippedTicks = states.filter(name => !stateKeys.includes(`state.${name}.tick`));
  if (skippedTicks.length && !tickSkipsPrinted.has(role.id)) {
    tickSkipsPrinted.add(role.id);
    for (const line of tickSkipLines(role, skippedTicks)) console.log(line);
  }
  return { keys: [...base, ...stateKeys, ...motionKeys], skipped: PHASE_STATES.filter(name => !states.includes(name)) };
}

// --- expectations (independent of look/css.ts) -----------------------------------------------------------------------

type Css = Readonly<Record<string, string>>;
/** One drawn element of the role, as measured in the page. */
export interface Measured {
  /** Check 7 measures the same property on different kinds of elements (e.g. a button or a card). */
  role?: string;
  /** The role element selector it was found by, + its pseudo-element. */
  sel: string;
  /** Keys this particular element of the role draws, if restricted by its declaration. */
  only?: readonly string[];
  /** The role marks this element as standing inside another element of the role: whether one is drawn around it here. */
  inside?: boolean;
  /** The element's number in this page (data-check7). */
  n: number;
  /** Authored row, independent of the order of the frame's slots. */
  item?: number;
  pseudo: string;
  picked?: boolean;
  visible: boolean;
  /** Hidden by its own `hidden` attribute or an inline display:none (stays hidden whatever its look, by design). */
  selfHidden: boolean;
  /** The visitor must scroll past the first part before this pin can draw its layout. */
  delayedPin?: boolean;
  /** Nearest component's section and question, never an enclosing component's look. */
  part?: string;
  /** The same pair for a part without looks of its own. */
  node?: string;
  /** Only inline declarations matched to the stored option on their own part. */
  important?: Record<string, { part: string; writer: string }>;
  /** The look roles of the element drawn right above it (X32, as look/css.ts afterScope finds it; an element can be
   *  two roles' element), [] when none. */
  after: string[];
  /** The look role of the element right before it in the page, drawn or not (X32: an undrawn one never counts). */
  sib: string | null;
  /** Safe area resolved independently of the element's drawn inset. */
  inset?: { edge: FixedEdge; safeArea: number };
  css: Css;
  /** Theme colour role → its colour as rgb(), from the page's --lg-dyn-role-<role> variable ("" = not defined). */
  roles: Readonly<Record<string, string>>;
}
interface Context {
  look: Readonly<Record<string, LookValue>>;
  afterRole: string | null;
  /** X32: place.above_after saved after a role whose element sits right before one here without being drawn: those
   *  elements keep what they draw without it (the look's place.above, else their own gap, `base`). */
  unseen?: string | null;
  base?: ReadonlyMap<string, Css>;
}
interface Check {
  /** Computed properties or named observations made by measureInPage. */
  props: readonly string[];
  /** A change of markup can move or replace the target. Save it alone. */
  markup?: true;
  /** The actual item drawn by a frame control, including roles with no CSS element. */
  frameItem?: string;
  /** Fixed inputs for this check's own round. Only the dependent key is scored and compared. */
  needs?: Readonly<Record<string, LookValue>>;
  /** Candidate samples, in order; the first valid one that differs from the baseline is saved. */
  samples: readonly LookValue[];
  /** What the element shows for the key; default: the props' values joined by a space. */
  drawn?(css: Css, el?: Measured, v?: LookValue): string;
  /** What the element must show for the saved sample (with the look's other samples), or undefined when the key
   *  cannot show on this element (e.g. place.above on an element that follows the place.above_after role). */
  want(v: LookValue, el: Measured, c: Context): string | undefined;
}

const HEX6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(00|ff)?$/i;
/** A stored colour as Chrome computes it: #RRGGBB (or alpha FF) → rgb(r, g, b), alpha 00 → rgba(r, g, b, 0) (X34: it
 *  draws nothing); a theme colour role → the page's own colour for it. */
function colourRgb(v: LookValue | undefined, el: Measured): string {
  const hex = typeof v === "string" ? HEX6.exec(v) : null;
  if (hex?.[4] === "00") return `rgba(${[hex[1], hex[2], hex[3]].map(h => parseInt(h!, 16)).join(", ")}, 0)`;
  if (hex) return `rgb(${[hex[1], hex[2], hex[3]].map(h => parseInt(h!, 16)).join(", ")})`;
  if (typeof v === "string" && Object.hasOwn(el.roles, v)) return el.roles[v] || `theme colour "${v}" (the place defines none)`;
  return `the colour ${JSON.stringify(v)}`;
}
const px = (v: LookValue | undefined) => `${Number(v ?? 0)}px`;
/** X56: the ::after content of the element's tick label ("" = the element has no tick label here). */
const TICK_PROP = "--check7-tick";
const SIDES = ["top", "right", "bottom", "left"] as const;
const border = (part: string) => SIDES.map(side => `border-${side}-${part}`);
const four = (value: string) => [value, value, value, value].join(" ");
const CORNERS: readonly (readonly [key: string, prop: string])[] = [
  ["box.corners.tl", "border-top-left-radius"], ["box.corners.tr", "border-top-right-radius"],
  ["box.corners.br", "border-bottom-right-radius"], ["box.corners.bl", "border-bottom-left-radius"],
];
const noBorder = (c: Context) => c.look["box.border.style"] === "none";
const gradient: Check["want"] = (_v, el, c) => c.look["box.fill.type"] !== "gradient" ? undefined
  : `linear-gradient(${Number(c.look["box.fill.angle"] ?? 180)}deg, ${colourRgb(c.look["box.fill.colour"], el)}, ${colourRgb(c.look["box.fill.colour2"], el)})`;
const shadow: Check["want"] = (_v, el, c) =>
  `${colourRgb(c.look["box.shadow.colour"], el)} ${["x", "y", "blur", "spread"].map(p => px(c.look[`box.shadow.${p}`])).join(" ")}`;
const SHADOW_STEPS = ["sm", "md", "lg", "xl"];
const firstFamily = (css: Css) => (css["font-family"] ?? "").split(",")[0]!.trim().replace(/^["']|["']$/g, "");
/** Number of column tracks: "repeat(3, …)" (not laid out) or one length per track (laid out). */
const columnCount = (css: Css) => {
  const value = css["grid-template-columns"] ?? "none";
  const repeat = /^repeat\((\d+),/.exec(value);
  const tracks = repeat ? Number(repeat[1]) : value === "none" ? 0
    : value.replace(/\[[^\]]*\]/g, " ").replace(/\([^)]*\)/g, "()").trim().split(/\s+/).filter(Boolean).length;
  return `${tracks} columns`;
};
const one = (prop: string, samples: readonly LookValue[], want: Check["want"]): Check => ({ props: [prop], samples, want });
const pxOf = (prop: string, samples: readonly number[]) => one(prop, samples, v => px(v));
const TICK_SVG = (el?: Measured) => el?.sel === ".lg-text-list > .lg-text-li > svg";
const iconSize = (css: Css, el?: Measured) => (TICK_SVG(el) ? css["width"] : css["font-size"]) ?? "";
const msOf = (prop: string, samples: readonly number[]) => one(prop, samples, v => `${v}ms`);
const motionCurve = (v: LookValue) => Array.isArray(v) ? `cubic-bezier(${v.join(",")})` : String(v);
const baseline = (el: Measured, c: Context) => c.base?.get(`${el.n}${el.pseudo}`);
const pixels = (value: string | undefined) => value && /^-?\d+(?:\.\d+)?px$/.test(value) ? parseFloat(value) : undefined;

// A fixed element uses only its own edge. On the other side its flow margin must stay unchanged.
const spacing = (edge: FixedEdge, prop: string, samples: number[]) => one(prop, samples, (v, el, c) => {
  if (el.inset?.edge === edge) return px(Math.max(Number(v), el.inset.safeArea));
  if (edge === "top" && c.afterRole !== null && el.after.includes(c.afterRole)) return undefined;
  return el.inset ? baseline(el, c)?.[prop] ?? "unchanged flow margin" : px(typeof v === "string" ? ({ xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as Record<string, number>)[v] ?? v : v);
});

// A side selection needs a visible border even on an unbordered element. These are inputs to that save only.
const SIDE_BORDER = { "box.border.width": 3, "box.border.style": "solid", "box.border.colour": "#276591" };
const visibility: Check = {
  props: ["display"], samples: [false, true],
  drawn: (css, el) => {
    if (!css.display) return "";
    const shown = css.display !== "none";
    if (el && el.visible !== shown) return `${css.display} ${el.visible ? "with" : "without"} a layout box`;
    return shown ? "visible" : "none";
  },
  want: (v, el) => el.selfHidden ? undefined : v ? "visible" : "none",
};
// Both offsets are saved together. Score and check each coordinate separately so a change on one axis cannot
// hide a dropped value on the other. CSSOM omits a trailing zero.
const offset = (axis: 0 | 1, samples: number[]): Check => ({
  props: ["translate"], samples, want: v => px(v),
  drawn: css => {
    const pair = css.translate?.split(/\s+/);
    if (!pair || pair.length > 2 || !pair[0] || pair[0] === "none") return css.translate ?? "";
    return pair[axis] ?? "0px";
  },
});
const layered = (v: LookValue | undefined) => v === "above" || v === "behind";

// Old-field drawings, independent of markupRecord. The binding only tells us which samples can be
// requested. The observation on the other side of the comparison comes from the redrawn document.
const markup = (prop: string, drawings: Record<string, string>, frameItem?: string): Check => ({
  markup: true, props: [prop], samples: Object.keys(drawings), frameItem,
  want: (v, el, c) => {
    if (typeof v !== "object" || !("items" in v)) return drawings[String(v)];
    if (el.item === undefined) return "missing item index";
    const value = (v.items as LookValues)[el.item];
    // An edit to one list or picture must leave its siblings as they were.
    if (value === undefined) return baseline(el, c)?.[prop] ?? "missing original item";
    if (prop === "picture dimensions" && el.role === "brand_strip") {
      return ({ s: "24px", m: "32px", l: "48px" })[String(value)];
    }
    if (prop === "frame alignment" && el.role === "body_text") return String(value);
    return drawings[String(value)] ?? "unknown item drawing";
  },
});
const variantSpec = LOOK_SHAPE.values["place.variant"];
const variants = typeof variantSpec === "object" ? variantSpec.enum_per_role ?? {} : {};
const variantDrawings: Record<string, string> = {
  brand_gradient: "brand gradient", flat: "flat background",
  icon_text: "arrow and label", text: "label only",
  list: "circle list", cards: "tall centred card", picture_right: "right-hand picture", icon_cards: "card with icon",
  pills: "rounded pill", buttons: "plain answer button",
  no_label: "hidden step label", label: "visible step label",
  row: "wrapping logo row", grid: "four-column logo grid",
  continuous: "continuous bars", segments: "segmented bars",
  smooth: "smooth scale gradient", blocks: "scale blocks", one_colour: "solid scale track",
};

// Q11(b): keep the host checks below. In the count save, measure these lengths again on the cells.
const CELL_EXPECT: Readonly<Record<string, Check>> = {
  "place.gap": { ...pxOf("cell gap", [7, 4]), markup: true },
  "box.corners.all": { ...pxOf("cell radius", [6, 3]), markup: true },
};
const BAR_PART = "part-bars-chart", SCALE_PART = "part-scale";
// Two different item colours make both a broadcast and a swapped pair observable.
const barColour: Check = {
  markup: true, props: ["bar fills"],
  samples: [{ items: { 0: "#276591", 1: "#B5179E" } }, { items: { 0: "#A53860", 1: "#2D6A4F" } }],
  want: (v, el, c) => {
    // On the unsorted bars fixture each unselected row must retain its fill.
    const fills = baseline(el, c)?.["bar fills"]?.split(" | ") ?? [];
    const items = (v as { items: Record<string, string> }).items;
    for (const [index, colour] of Object.entries(items)) {
      if (+index >= fills.length) return `${colourRgb(colour, el)} on missing bar ${+index + 1}`;
      fills[+index] = colourRgb(colour, el);
    }
    return fills.join(" | ");
  },
};

/** A direct value, a preset (keyed by the old stored value), or an option with its own path.
 *  An empty action row, a desktop twin or a choice outside the binding cannot prove a base key. */
function bindsMarkup(row: MapRow, key: string, value: LookValue): boolean {
  const b = row.binding;
  if (!row.look_kind || row.desktop || !b || (b.owner !== "part" && b.owner !== "frame")) return false;
  // A slot action needs both run leaves. A truncated action must not pass as a single home.
  const homes = bindingHomes(row);
  const run = row.role === "slot" && key === "place.row" && b.kind === "action";
  if (run && (!isRowMembership(b) || homes.length !== 2 || !row.look.includes(key) || !lookKeyOffered(row.role, key))) return false;
  // The bar widget has two independent destinations. Only the field for this key can prove its binding.
  const home = b.fields ? bindingFields(row).some(s => s.fields.some(f => f.role === row.role && f.key === key))
    : run || homes.length === 1 || Object.values(b.typePaths ?? {}).some(Boolean);
  const options = Object.entries(row.options).filter(([, values]) => values[key] === value);
  if (options.length) return options.some(([name]) => {
    const entries = b.valueMap.filter(e => (typeof e.stored === "string" ? e.stored : JSON.stringify(e.stored)) === name);
    return entries.length ? entries.some(e => e.stored != null && (e.path || home)) : home;
  });
  return row.look_kind !== "preset" && row.look.includes(key) && !Object.hasOwn(row.options, String(value)) &&
    (b.valueMap.length ? b.valueMap.some(e => e.stored === value && (e.path || home)) : home);
}

/** Base keys and motion pairs → what the element shows. Samples are distinct across keys that share a property. */
export const EXPECT: Readonly<Record<string, Check>> = {
  "box.bar_colour_mode": markup("bar fill pattern", {
    one: "one fill across bars", position: "fills blended by position", per_bar: "individual bar fills",
  }),
  "box.bar_colour": barColour,
  "box.fill.type": one("background-image", ["gradient"], gradient),
  "box.fill.colour": one("background-color", ["#13579B", "#2D6A4F"], (v, el) => colourRgb(v, el)),
  "box.fill.colour2": one("background-image", ["#6E2C91", "#8A5A00"], gradient),
  "box.fill.angle": one("background-image", [37, 113], gradient),
  "box.fit": one("object-fit", ["contain", "cover"], String),
  "box.backdrop_blur": one("backdrop-filter", [9, 17], v => `blur(${px(v)})`),
  // Geometry belongs to the generated fade. Its first stop is transparent and its default end colour is white.
  "box.overlay.height": pxOf("height", [147, 173]),
  "box.overlay.stop": one("background-image", [51, 63], (v, el, c) =>
    `linear-gradient(rgba(0, 0, 0, 0), ${colourRgb(c.look["box.overlay.colour"] ?? "#FFFFFF", el)} ${px(v)})`),
  "box.overlay.colour": { props: ["--lg-look-overlay-colour"], samples: ["#2B5D8A", "#5D2B8A"],
    drawn: css => (css["--lg-look-overlay-colour"] ?? "").toLowerCase(), want: v => String(v).toLowerCase() },
  "box.overlay.direction": one("--lg-look-overlay-direction", ["left", "right"], v => String(v)),
  "box.border.width": { props: border("width"), samples: [2, 4], want: (v, _el, c) => four(noBorder(c) ? "0px" : px(v)) },
  "box.border.colour": { props: border("color"), samples: ["#B5179E", "#0B7A75"], want: (v, el) => four(colourRgb(v, el)) },
  "box.border.style": { props: border("style"), samples: ["dashed", "dotted"], want: v => four(String(v)) },
  "box.border.sides": {
    props: [...border("width"), ...border("style"), ...border("color")], samples: ["top", "bottom"],
    drawn: css => SIDES.map(side => {
      const width = css[`border-${side}-width`];
      return width === "0px" ? width : `${width} ${css[`border-${side}-style`]} ${css[`border-${side}-color`]}`;
    }).join(" "),
    want: (v, el, c) => {
      const b = { ...SIDE_BORDER, ...c.look };
      const line = `${px(b["box.border.width"])} ${b["box.border.style"]} ${colourRgb(b["box.border.colour"], el)}`;
      return SIDES.map(side => v === "all" || side === v ? line : "0px").join(" ");
    },
  },
  "box.visible": visibility,
  // A corner stored beside it wins on that corner.
  "box.corners.all": { props: CORNERS.map(([, prop]) => prop), samples: [11, 23],
    want: (v, _el, c) => CORNERS.map(([key]) => px(c.look[key] ?? v)).join(" ") },
  "box.corners.tl": pxOf("border-top-left-radius", [7, 8]),
  "box.corners.tr": pxOf("border-top-right-radius", [9, 10]),
  "box.corners.br": pxOf("border-bottom-right-radius", [13, 14]),
  "box.corners.bl": pxOf("border-bottom-left-radius", [15, 16]),
  // One shadow from its five parts (Chrome writes the colour first).
  "box.shadow.x": one("box-shadow", [4, -3], shadow),
  "box.shadow.y": one("box-shadow", [6, 8], shadow),
  "box.shadow.blur": one("box-shadow", [10, 14], shadow),
  "box.shadow.spread": one("box-shadow", [2, 1], shadow),
  "box.shadow.colour": one("box-shadow", ["#264653", "#6D597A"], shadow),
  "box.shadow.step": one("box-shadow", SHADOW_STEPS, (v, el) =>
    el.css[`--lg-shadow-${v}`] || `a defined theme shadow --lg-shadow-${v}`),
  // X29/X30: on a column element the padding is the measured inset of its content; elsewhere the padding itself.
  "box.pad.top": pxOf("--x29-pad-top", [5, 8]),
  "box.pad.right": pxOf("--x29-pad-right", [7, 10]),
  "box.pad.bottom": pxOf("--x29-pad-bottom", [9, 12]),
  "box.pad.left": pxOf("--x29-pad-left", [11, 3]),
  "text.font": { props: ["font-family"], samples: ["Fraunces", "Roboto Mono", "Lexend"], drawn: firstFamily, want: v => String(v) },
  "text.size": { props: ["font-size", "width"], samples: [19.5, 27], drawn: iconSize, want: v => px(v) },
  "text.scale": { props: ["font-size", "width"], samples: [1.25, 0.8], drawn: iconSize, want: (v, el, c) => {
    const size = pixels(baseline(el, c)?.["font-size"]);
    return size === undefined ? undefined : px(Number((size * Number(v)).toPrecision(6)));
  } },
  "text.weight": one("font-weight", [300, 500], v => String(v)),
  // The one key saved as a theme colour role (expected: the role's colour as the page defines it).
  "text.colour": { props: ["color", "stroke"], samples: ["accent", "brand_secondary", "success", "error"],
    drawn: (css, el) => (TICK_SVG(el) ? css["stroke"] : css["color"]) ?? "", want: (v, el) => colourRgb(v, el) },
  "text.letter_spacing": pxOf("letter-spacing", [1.3, 2.7]),
  // Samples in px only: Chrome reports a unitless line height in px of the font size.
  "text.line_height": one("line-height", ["29px", "33px"], v => String(v)),
  "text.case": one("text-transform", ["upper", "lower"], v => ({ none: "none", upper: "uppercase", lower: "lowercase", title: "capitalize" })[String(v)] ?? String(v)),
  "text.italic": one("font-style", [true, false], v => v === true ? "italic" : "normal"),
  "text.decoration": one("text-decoration-line", ["underline", "strike"], v => ({ none: "none", underline: "underline", strike: "line-through" })[String(v)] ?? String(v)),
  "text.align": one("text-align", ["right", "center"], v => String(v)),
  "box.corner_preset": markup("banner radius", { square: "0px", rounded: "24px" }),
  "size.picture_step": markup("picture dimensions", { s: "96x96", m: "160x160", l: "240x240" },
    ".lg-frame-image[data-image-id]"),
  "text.list_style": markup("footer list markers", {
    unordered: "bullets", ordered: "numbers", check: "check marks",
  }, ".lg-frame-region.lg-frame-footer > .lg-frame-footer2-list"),
  // R7: Chromium reports the smoothing it draws with ("auto" unless a look says "antialiased"; inherited from page).
  "text.smoothing": one("-webkit-font-smoothing", ["antialiased", "auto"], v => String(v)),
  "text.balance": one("text-wrap-style", [true, false], v => v === true ? "balance" : "auto"),
  // Small sizes, so the element fits its narrowest slot (a squeezed row item would draw less than it saved).
  "size.width": one("width", ["96px", "88px"], v => String(v)),
  "size.height": { props: ["height", "min-height"], samples: ["97px", "83px"],
    drawn: (css, el) => (/^\.lg-stack\[(?!data-lg-stick)|^\.lg-qgrid\[|^\[data-lg-fold-body/.test(el?.sel ?? "") ? css["min-height"] : css["height"]) ?? "",
    want: (v, el, c) => el.visible && el.sel === "div.lg-dyn-visual--ring" && c.look["size.min_height"] === undefined
      ? px(Math.max(parseFloat(String(v)), pixels(baseline(el, c)?.["min-height"]) ?? 0)) : String(v) },
  "size.min_height": pxOf("min-height", [47, 53]),
  "size.aspect_ratio": one("aspect-ratio", ["4:3", "16:9"], v => String(v).split(":").join(" / ")),
  "size.max_width": pxOf("max-width", [613, 587]),
  "size.box_sizing": one("box-sizing", ["content", "border"], v => `${v}-box`),
  "size.basis": pxOf("flex-basis", [73, 61]),
  // X29/X30: a stored space is the measured visible gap (visible-gap.ts), not the margin that draws it: lookSideCss
  // zeroes our built-in spacing on that side, so the gap is the stored value.
  "place.above": spacing("top", "--x29-above", [17, 29]),
  "place.below": spacing("bottom", "--x29-below", [15, 31]),
  "place.left": pxOf("margin-left", [4, 2]),
  "place.right": pxOf("margin-right", [6, 3]),
  "place.align": one("align-items", ["end", "center"], v => String(v)),
  "place.offset_x": offset(0, [14, -9]),
  "place.offset_y": offset(1, [-11, 7]),
  "place.self": { props: ["justify-self", "align-self"], samples: ["end", "center"], want: v => `${v} ${v}` },
  "place.row": markup("part row", {
    with_next: "slot followed by another slot", own: "standalone part", with_next_keep: "slots kept side by side",
  }),
  "place.region": markup("position in frame or answer", {
    top_bar: "disclosure above header", header: "disclosure in header", footer: "disclosure in footer", modal: "disclosure modal",
    in_card: "inside card", top: "above header or answer", under_header: "directly below header", above_unit: "above section",
  }),
  "place.frame_align": markup("frame alignment", {
    left: "left-aligned images", center: "centred images", right: "right-aligned images",
  }, ".lg-frame-freetext[data-free-text-id]"),
  "place.brand_slot": markup("position in frame or answer", {
    above_section: "logos between header and section", below_section: "logos between section and footer",
    above_header: "logos above header", below_footer: "logos below footer",
  }),
  // The shape owns the choices. A "segments" chart and a "segments" progress part draw different things.
  "place.variant": {
    markup: true, props: ["drawing kind"], samples: [...new Set(Object.values(variants).flat())],
    want: (v, el) => el.role === "progress_track" ? String(v) : variantDrawings[String(v)],
  },
  // The frame's own code draws these two; the extras strip below the logo keeps its own height.
  "size.row_height": { props: ["min-height"], samples: [48, 64], want: (v, el) => /extras/.test(el.sel) ? undefined : px(v) },
  "size.row_width": { props: ["max-width"], samples: ["content", "full"],
    drawn: css => css["max-width"] === "100%" ? "full" : pixels(css["max-width"]) ? "content" : css["max-width"] ?? "", want: String },
  "place.segment_count": { markup: true, props: ["cells per track"], samples: [5, 7], want: String },
  "place.content_align": {
    props: ["justify-content", "align-items", "text-align", "flex-direction"], samples: ["right", "left", "center"],
    drawn: (css, el) => {
      if (el?.role === "header_row") return css["justify-content"] ?? "";
      const card = el?.role ? el.role.endsWith("_card") && !el.sel.includes(".lg-btn") : css["flex-direction"]?.startsWith("column");
      return `${css[card ? "align-items" : "justify-content"]} ${css["text-align"]}`;
    },
    // The header's frame moves the logo in its own box, not the text.
    want: (v, el) => (v === "left" ? "flex-start" : v === "right" ? "flex-end" : "center") + (el.role === "header_row" ? "" : ` ${v}`),
  },
  "place.bleed": {
    props: ["width", "padding-left", "padding-right", "margin-left", "margin-right", "min-width"],
    samples: [true, false],
    drawn: (css, el, v) => {
      const margins = `${css["margin-left"]} ${css["margin-right"]}`;
      if (v === false) return margins;
      return el?.role === "answer_picture" ? `${margins} ${css["min-width"]}`
        : `${css.width} ${css["padding-left"]} ${css["padding-right"]}`;
    },
    want: (v, el, c) => {
      if (v === false) return "0px 0px";
      const base = baseline(el, c);
      if (el.role === "answer_picture") {
        const inset = pixels(base?.["--check7-media-inset"]);
        return inset === undefined ? undefined : `${px(-inset)} ${px(-inset)} calc(100% + ${px(2 * inset)})`;
      }
      const width = pixels(el.css["--check7-inline-size"] ?? base?.["--check7-inline-size"]);
      return width ? `${px(width)} 0px 0px` : "a resolved, positive inline size in pixels";
    },
  },
  "place.order": {
    props: ["order", "position", "z-index"], samples: ["before", "after", "behind", "above"],
    drawn: (css, _el, v) => layered(v) ? `${css.position} ${css["z-index"]}` : css.order ?? "",
    want: v => `${layered(v) ? "relative " : ""}${v === "before" || v === "behind" ? -1 : 1}`,
  },
  "place.gap": { props: ["row-gap", "column-gap"], samples: [13, 19], want: v => `${px(v)} ${px(v)}` },
  "place.layout": { props: ["display", "flex-direction"], samples: ["grid", "row", "stack"],
    drawn: css => /flex$/.test(css.display ?? "") ? `flex ${css["flex-direction"]}` : css.display ?? "",
    want: (v, el) => el.selfHidden ? undefined : v === "grid" ? "grid" : v === "row" ? "flex row" : "flex column" },
  "place.columns": { props: ["grid-template-columns"], samples: [3, 2], drawn: columnCount,
    needs: { "place.layout": "grid" },
    want: (v, el, c) => el.selfHidden || c.look["place.layout"] !== "grid" ? undefined : `${Number(v)} columns` },
  // Saved as place.above_after.<the role found right before this role's elements in the place>.
  [AFTER_KEY]: one("--x29-above", [21, 25], (v, el, c) => c.afterRole !== null && el.after.includes(c.afterRole) ? px(v)
    : c.unseen && el.sib === c.unseen ? c.look["place.above"] !== undefined ? px(c.look["place.above"]) : c.base?.get(`${el.n}${el.pseudo}`)?.["--x29-above"]
    : undefined),
  // Motion clients read the custom property verbatim, including ms and the original curve tokens. Keep the
  // samples for a repeated name distinct across phases so a swapped declaration fails the comparison.
  "motion.in.type": one("--lg-look-play-in-type", ["fade_up", "slide"], String),
  "motion.in.distance": pxOf("--lg-look-play-in-distance", [-16, 0]),
  "motion.in.duration_ms": msOf("--lg-look-play-in-duration_ms", [210, 180]),
  "motion.in.delay_ms": msOf("--lg-look-play-in-delay_ms", [0, 45]),
  "motion.in.curve": one("--lg-look-play-in-curve", [[0.2, 0, 0.4, 1], "ease-out"], motionCurve),
  "motion.in.start": one("--lg-look-play-in-start", ["after_prev", "scroll"], String),
  "motion.in.stagger_ms": msOf("--lg-look-play-in-stagger_ms", [35, 0]),
  "motion.out.type": one("--lg-look-play-out-type", ["fade_down", "pop"], String),
  "motion.out.distance": pxOf("--lg-look-play-out-distance", [19, 23]),
  "motion.out.duration_ms": msOf("--lg-look-play-out-duration_ms", [145, 0]),
  "motion.out.delay_ms": msOf("--lg-look-play-out-delay_ms", [55, 75]),
  "motion.out.curve": one("--lg-look-play-out-curve", ["ease-in", [0.3, -0.1, 0.8, 1]], motionCurve),
  "motion.in.direction": one("--lg-look-play-in-direction", ["left", "up_right"], String),
  "motion.in.scale_from": one("--lg-look-play-in-scale_from", [0.8, 0.65], String),
  "motion.in.bounce": one("--lg-look-play-in-bounce", [0.04, 0.12], String),
  "motion.out.direction": one("--lg-look-play-out-direction", ["down", "up_left"], String),
  "motion.out.scale_from": one("--lg-look-play-out-scale_from", [0.7, 0.55], String),
  "motion.out.bounce": one("--lg-look-play-out-bounce", [0.06, 0.15], String),
  "motion.out.start": one("--lg-look-play-out-start", ["after", "leave"], String),
  "motion.loop.in_turn": one("--lg-look-play-loop-in_turn", [true, false], String),
  "motion.count.carry_on": one("--lg-look-play-count-carry_on", [true, false], String),
  "motion.loop.duration_ms": msOf("--lg-look-play-loop-duration_ms", [850, 940]),
  "motion.loop.effect": one("--lg-look-play-loop-effect", ["pulse", "float"], String),
  "motion.loop.repeat": one("--lg-look-play-loop-repeat", ["until_touch", "once", "forever"], String),
  "motion.count.duration_ms": msOf("--lg-look-play-count-duration_ms", [420, 570]),
  "motion.count.curve": one("--lg-look-play-count-curve", ["linear", [0.1, 0.3, 0.7, 0.9]], motionCurve),
  "motion.count.from": one("--lg-look-play-count-from", [0, -2.5], String),
  "motion.count.in_turn": one("--lg-look-play-count-in_turn", [false, true], String),
};

/** State values (shape `states.values`) → what the element shows in that state. samplesOf rotates the candidates
 *  by state to help detect values written under the wrong state. */
export const STATE_EXPECT: Readonly<Record<string, Check>> = {
  marker: markup("picked marker", { tick: "visible check", outline: "outlined selection", fill: "filled selection" }),
  fill: one("background-color", ["#7B3F61", "#3F617B"], (v, el) => colourRgb(v, el)),
  border_colour: { props: border("color"), samples: ["#9C6644", "#44669C"], want: (v, el) => four(colourRgb(v, el)) },
  border_width: { props: border("width"), samples: [5, 6], want: (v, _el, c) => four(noBorder(c) ? "0px" : px(v)) },
  shadow: one("box-shadow", [{ x: 3, y: 5, blur: 9, spread: 1, colour: "#5C4D7D" }, { x: 2, y: 4, blur: 7, spread: 0, colour: "#7D5C4D" }, "none"], (v, el) => {
    if (v === "none" || v === null || typeof v !== "object" || Array.isArray(v)) return "none";
    const o = v as Record<string, LookValue>;
    return `${colourRgb(o.colour, el)} ${px(o.x)} ${px(o.y)} ${px(o.blur)} ${px(o.spread)}`;
  }),
  text_colour: one("color", ["#1D3557", "#57351D"], (v, el) => colourRgb(v, el)),
  // Neither sample is a weight the steps script sets itself (700, 600, 500).
  text_weight: one("font-weight", [300, 800], v => String(v)),
  opacity: one("opacity", [0.83, 0.67], v => String(v)),
  scale: one("transform", [1.07, 0.93], v => `matrix(${Number(v)}, 0, 0, ${Number(v)}, 0, 0)`),
  // X56: the tick as drawn — the ::after content of the element's tick label (TICK_PROP, read in the page), never the
  // custom property the sheet also writes. "none" leaves it to the theme field (no expectation of its own).
  tick: { props: [TICK_PROP], samples: ["show", "hide", "none"],
    drawn: css => css[TICK_PROP]?.includes("\u2713") ? "✓ drawn" : "no tick",
    want: (v, el) => !el.css[TICK_PROP] ? undefined : v === "show" ? "✓ drawn" : v === "hide" ? "no tick" : undefined },
  time_ms: one("transition-duration", [120, 160], v => `${Number(v) / 1000}s`),
  curve: one("transition-timing-function", ["ease-in", "linear"], v => Array.isArray(v) ? `cubic-bezier(${v.join(", ")})` : String(v)),
  above: pxOf("margin-top", [23, 37]),
  left: pxOf("left", [11, 19]),
  right: pxOf("right", [13, 17]),
  below: one("bottom", [21, 25], (v, el) => px(Number(v) + (pixels(el.css["--lg-stick-offset"]) ?? 0) +
    (pixels(el.css["--check7-safe-bottom"]) ?? 0))),
  max_width: pxOf("max-width", [313, 327]),
  min_height: { props: ["min-height", "align-content", "box-sizing"], samples: [67, 79],
    want: v => `${px(v)} center border-box` },
  pad_y: { props: ["padding-top", "padding-bottom"], samples: [12, 16], want: v => `${px(v)} ${px(v)}` },
  visible: visibility,
  effect: one("--lg-look-effect", ["pop", "shake"], String),
  spinner: one("--lg-look-spinner", ["show", "hide"], String),
};

const STATE_KEY = /^state\.([a-z_]+)\.([a-z_]+)$/;
/** The expectation of a phase key; undefined when the table has none (the key's test then fails and says so). */
export function checkOf(key: string): Check | undefined {
  const state = STATE_KEY.exec(key);
  if (!state) return EXPECT[key];
  return parseLookKey(key) ? STATE_EXPECT[state[2]!] : undefined;
}
/** The candidate samples of a phase key in order: a state key's list rotated by the state's place in PHASE_STATES. */
function samplesOf(key: string, check: Check): readonly LookValue[] {
  const state = PHASE_STATES.indexOf(STATE_KEY.exec(key)?.[1] as StateName);
  const at = state > 0 ? state % check.samples.length : 0;
  return [...check.samples.slice(at), ...check.samples.slice(0, at)];
}
export const drawnOf = (check: Check, el: Measured, v: LookValue) =>
  check.drawn ? check.drawn(el.css, el, v) : check.props.map(p => el.css[p] ?? "").join(" ");

// scaleCssLength rounds to 0.001 of the source unit before px conversion. Use the same tolerance
// when choosing a sample and checking its drawing, so rounding alone cannot prove a change.
function differs(check: Check, drawn: string, want: string): boolean {
  if (check !== EXPECT["text.scale"]) return drawn !== want;
  const actual = pixels(drawn), expected = pixels(want);
  return actual === undefined || expected === undefined || actual < expected - 0.01 || actual > expected + 0.01;
}

// --- the page (code that runs in the browser; the api tsconfig has no DOM types, so the few used are named here) -------

interface DomEl {
  matches(selector: string): boolean;
  closest(selector: string): DomEl | null;
  querySelector(selector: string): DomEl | null;
  contains(other: DomEl): boolean;
  readonly textContent: string | null;
  readonly nextElementSibling: DomEl | null;
  readonly previousElementSibling: DomEl | null;
  readonly children: ArrayLike<DomEl>;
  readonly parentElement: DomEl | null;
  hidden: boolean;
  readonly style: ArrayLike<string> & { display: string; color: string; width: string; getPropertyPriority(name: string): string;
    getPropertyValue(name: string): string; setProperty(name: string, value: string): void };
  readonly classList: { add(name: string): void; remove(name: string): void; contains(name: string): boolean };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getClientRects(): { length: number };
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  scrollIntoView(options?: unknown): void;
  appendChild(child: DomEl): void;
  remove(): void;
}
interface DomWindow {
  innerWidth: number;
  document: {
    body: DomEl;
    documentElement: DomEl;
    querySelectorAll(selector: string): Iterable<DomEl> & { length: number };
    querySelector(selector: string): DomEl | null;
    createElement(tag: string): DomEl;
    elementFromPoint(x: number, y: number): DomEl | null;
    getAnimations(): { finished: Promise<unknown>; effect: { getComputedTiming(): { endTime?: number | string; delay?: number; localTime?: number | string | null } } | null }[];
  };
  getComputedStyle(el: DomEl, pseudo?: string | null): { getPropertyValue(name: string): string };
  setTimeout(run: () => void, ms: number): unknown;
  __check7Revert?: () => void;
  __check7Screen?: () => void;
}

interface MeasureArg {
  role: string;
  picked?: Record<string, string[]>;
  scope: string;
  elements: { part: string; selector: string; pseudo: string; container?: string; list?: string; fixedEdge?: FixedEdge;
    only?: readonly string[]; props?: string[]; items?: { index: number; id: unknown }[]; inner?: boolean }[];
  roles: { role: string; selectors: string[] }[];
  props: string[];
  inline?: Record<string, { type: string; writer: string; name: string; value: string; target: "root" | "space" | "media" | "image" }[]>;
  colourRoles: string[];
  /** X30: whether this role's spacing keys are measured as visible gaps (GAP_ROLES), else as the property itself. */
  gaps: boolean;
  /** The column role's element selectors (X29: their padding is measured as the content's inset). */
  columns: string[];
  /** State reading: only this element, while it matches a declared selector. */
  only?: { n: number; pseudo: string; parts: string[] };
  /** X56: the role's tick labels (RoleElement.tick), each relative to the element it is written right after. */
  ticks: string[];
  /** X32: how the element drawn right above is found (lookAfterOrder). */
  order: ReturnType<typeof lookAfterOrder>;
}

/** In the page: every element of the role inside the scope root (each numbered data-check7 once), measured. */
export function measureInPage(arg: MeasureArg): Measured[] {
  const w = globalThis as unknown as DomWindow;
  const doc = w.document;
  const probe = doc.createElement("span");
  doc.body.appendChild(probe);
  const rgb = new Map<string, string>();
  const shadows = new Map<string, string>();
  const toRgb = (value: string) => {
    if (!value) return "";
    if (!rgb.has(value)) {
      probe.style.color = "";
      probe.style.color = value;
      rgb.set(value, probe.style.color ? w.getComputedStyle(probe).getPropertyValue("color") : "");
    }
    return rgb.get(value)!;
  };
  // Bleed spans the nearest inline-size container's content box (the viewport if there isn't one).
  const inlineSize = (el: DomEl) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const style = w.getComputedStyle(p);
      if (!/\bsize\b/.test(style.getPropertyValue("container-type"))) continue;
      const width = style.getPropertyValue("width");
      if (style.getPropertyValue("box-sizing") !== "border-box" || !width.endsWith("px")) return width;
      const edges = ["padding-left", "padding-right", "border-left-width", "border-right-width"];
      const inset = edges.reduce((sum, prop) => sum + parseFloat(style.getPropertyValue(prop)), 0);
      return `${Number((parseFloat(width) - inset).toPrecision(6))}px`;
    }
    return `${w.innerWidth}px`;
  };
  // X32 (look/css.ts afterScope, mirrored): the block `el` opens (itself, or the wrapper it is the first shown
  // descendant of, CLIMB levels at most, never inside a box), the shown element right before that block (past one
  // hidden element, and past a label the block hides, X41), and the role whose element that is or ends it (its last shown descendant, DOWN levels at most,
  // never inside a box). Every role whose element that is (an element can be two roles').
  const o = arg.order;
  const isBox = (e: DomEl) => !!o.box && e.matches(o.box);
  const lastShown = (e: DomEl) => Array.from(e.children).filter(k => k.matches(o.shown)).pop() ?? null;
  const ends = (p: DomEl, sels: string[]) => {
    for (let q: DomEl | null = p, d = 0; q && d <= o.down; q = lastShown(q), d++) {
      if (sels.some(s => q!.matches(s))) return true;
      if (isBox(q)) return false;
    }
    return false;
  };
  // R-k (look/css.ts, RoleElement.list): an item of a row-based container sharing its row (one top) with the items
  // before it is drawn below what the row's first item is drawn below; its gap is the container's.
  const lists = arg.elements.flatMap(e => e.list ? [e.list] : []).join(",");
  const listed = (e: DomEl) => !!lists && !!e.parentElement?.matches(lists);
  const drawnAbove = (a: DomEl): string[] => {
    for (let u = 0; a.matches(`:nth-child(1 of ${o.shown})`); u++) {
      const w = a.parentElement;
      if (!w || u >= o.climb || isBox(w)) return [];
      a = w;
    }
    const p1 = a.previousElementSibling;
    const p2 = p1 && p1.matches(o.label) && a.matches(o.hidesLabel) ? p1.previousElementSibling : p1;
    const p = p2 && p2.matches(o.hidden) ? p2.previousElementSibling : p2;
    if (!p || !p.matches(o.shown)) return [];
    return arg.roles.filter(r => ends(p, r.selectors)).map(r => r.role);
  };
  let count = doc.querySelectorAll("[data-check7]").length;
  const out: Measured[] = [];
  // X29/X30 props: the visible gaps of every element of the role, measured once (visible-gap.ts).
  const gapped = new Map<DomEl, Record<string, number | null>>();
  const fixedEdges = new Map<DomEl, FixedEdge>();
  if ((arg.gaps || arg.elements.some(e => e.fixedEdge)) && arg.props.some(p => p.startsWith("--x29-"))) {
    const els: DomEl[] = [];
    for (const e of arg.elements) {
      if (e.pseudo || (!arg.gaps && !e.fixedEdge) || (e.props && !e.props.some(p => p.startsWith("--x29-")))) continue;
      for (const el of doc.querySelectorAll(e.container ? `${e.container} ${e.selector}` : e.selector)) {
        els.push(el);
        if (e.fixedEdge) fixedEdges.set(el, e.fixedEdge);
      }
    }
    const gw = w as unknown as { __lgVisibleGaps?: (...a: unknown[]) => void };
    gw.__lgVisibleGaps?.(doc, els, (r: { el: DomEl; kind: string; got: number | null }) => {
      let rec = gapped.get(r.el);
      if (!rec) gapped.set(r.el, rec = {});
      rec[r.kind] = r.got;
    }, arg.roles.filter(r => r.role === "answer_card").flatMap(r => r.selectors).join(","), fixedEdges);
  }
  const X29: Record<string, string> = { "--x29-above": "margin-top", "--x29-below": "margin-bottom", "--x29-pad-top": "padding-top",
    "--x29-pad-right": "padding-right", "--x29-pad-bottom": "padding-bottom", "--x29-pad-left": "padding-left" };
  const style = (el: DomEl, prop: string, pseudo?: string) => w.getComputedStyle(el, pseudo).getPropertyValue(prop).trim();
  const shown = (el: DomEl | null): el is DomEl => !!el && el.getClientRects().length > 0 &&
    style(el, "visibility") !== "hidden" && style(el, "opacity") !== "0";
  // renderPlacedSiblings: a row can stack on phones. Its slots still have to contain two parts,
  // with the measured one BEFORE the neighbour. A lone part need not have a wrapper at all.
  const partRow = (el: DomEl) => {
    const slot = el.closest?.(".lg-el");
    if (!slot?.parentElement?.matches(".lg-el-row")) {
      return el.parentElement && !el.closest?.(".lg-el-row") ? "standalone part" : "";
    }
    const row = slot.parentElement, next = slot.nextElementSibling;
    if (!slot.children.length || !next?.matches(".lg-el") || !next.children.length) return "end of shared row";
    if (!shown(row) || !shown(slot) || !shown(next) || !Array.from(slot.children).some(shown) ||
      !Array.from(next.children).some(shown)) return "hidden row member";
    if (row.getAttribute("data-mobile") !== "keep") return "slot followed by another slot";
    // The keep marker alone survives a dropped mobile rule. Verify the actual flex line and boxes.
    const a = slot.getBoundingClientRect(), b = next.getBoundingClientRect();
    const ordered = style(row, "direction") === "rtl" ? b.left + b.width <= a.left : a.left + a.width <= b.left;
    const overlap = Math.max(a.top, b.top) < Math.min(a.top + a.height, b.top + b.height);
    return style(row, "display") === "flex" && style(row, "flex-direction") === "row" && style(row, "flex-wrap") === "nowrap"
      && a.width > 0 && b.width > 0 && ordered && overlap ? "slots kept side by side" : "kept slots do not share an ordered flex line";
  };
  const mediaOf = (choice: DomEl) => choice.querySelector(".lg-l2-media") ??
    choice.querySelector(".lg-card-img,.lg-card-img-placeholder,.lg-card-icon");
  const frameAlign = (el: DomEl) => {
    if (arg.role === "body_text") {
      const blocks = Array.from(el.children).filter(shown);
      const align = blocks.length && style(blocks[0]!, "text-align");
      return align && blocks.every(block => style(block, "text-align") === align) ? align : "";
    }
    // The outer region's text-align can change without moving the picture or the flex/grid logos.
    const strip = arg.role === "brand_strip" ? el.querySelector(".lg-logo-strip") : null;
    if (!shown(el) || (arg.role === "brand_strip" && !shown(strip))) return "";
    const images = strip ? Array.from(strip.children).filter(e => e.matches(".lg-logo-strip-img") && shown(e))
      : [el.querySelector(".lg-frame-image-img")].filter(shown);
    const boxes = images.map(e => e.getBoundingClientRect());
    if (!boxes.length || boxes.some(b => !b.width || !b.height)) return "";
    // Allow subpixel rounding, but a picture filling the available width proves no alignment.
    const alignment = (left: number, right: number) => {
      if (left < -0.5 || right < -0.5 || left + right < 1) return "";
      return left < 0.5 ? "left-aligned images" : right < 0.5 ? "right-aligned images"
        : Math.abs(left - right) < 1 ? "centred images" : "";
    };
    if (strip && style(strip, "display") === "grid") {
      // Grid aligns each logo inside its own track, even on a partly filled last line.
      const tracks = style(strip, "grid-template-columns").split(/\s+/).map(parseFloat);
      if (!tracks.every(width => width > 0)) return "";
      const grid = strip.getBoundingClientRect(), gap = parseFloat(style(strip, "column-gap")) || 0;
      const rtl = style(strip, "direction") === "rtl";
      const kinds = boxes.map((box, i) => {
        const column = i % tracks.length, width = tracks[column]!;
        const offset = tracks.slice(0, column).reduce((sum, w) => sum + w + gap, 0);
        const left = grid.left + (rtl ? grid.width - offset - width : offset);
        return alignment(box.left - left, left + width - box.left - box.width);
      });
      return kinds.every(k => k === kinds[0]) ? kinds[0]! : "mixed logo alignments";
    }
    const frame = el.getBoundingClientRect();
    const inset = (side: string) => (parseFloat(style(el, `padding-${side}`)) || 0) +
      (parseFloat(style(el, `border-${side}-width`)) || 0);
    return alignment(Math.min(...boxes.map(b => b.left)) - frame.left - inset("left"),
      frame.left + frame.width - inset("right") - Math.max(...boxes.map(b => b.left + b.width)));
  };
  const footerList = (list: DomEl) => {
    if (!shown(list.parentElement) || !shown(list)) return "";
    const items = Array.from(list.children).filter(e => e.matches("li"));
    const markers = items.map(item => {
      if (!shown(item)) return "";
      const type = style(item, "list-style-type");
      const marker = style(item, "content", "::marker"), image = style(item, "list-style-image");
      if ((marker && marker !== "normal" && marker !== "none") || (image && image !== "none")) return "";
      const check = style(item, "content", "::before") === '"✓"' && style(item, "display", "::before") !== "none" &&
        style(item, "visibility", "::before") !== "hidden" && style(item, "opacity", "::before") !== "0";
      if (check) return type === "none" && list.matches("ul") ? "check marks" : "check marks with list markers";
      if (style(item, "display") !== "list-item" || marker === "none" ||
        style(item, "visibility", "::marker") === "hidden") return "";
      return type === "disc" && list.matches("ul") ? "bullets" : type === "decimal" && list.matches("ol") ? "numbers" : "";
    });
    return markers.every(m => m === markers[0]) ? markers[0] ?? "" : "mixed footer markers";
  };
  const region = (el: DomEl) => {
    if (arg.role === "legal_text") {
      if (!shown(el) || !el.textContent?.trim()) return "";
      if (el.closest(".lg-frame-footer")) return "disclosure in footer";
      if (el.closest(".lg-frame-header")) return "disclosure in header";
      if (el.matches(".lg-frame-disclosure--modal")) return "disclosure modal";
      const header = el.parentElement?.querySelector(".lg-frame-header");
      const box = el.getBoundingClientRect();
      return header && shown(header) && box.top + box.height <= header.getBoundingClientRect().top ? "disclosure above header" : "";
    }
    // answer_media.place: a picture above the words, or a background behind the answer.
    const choice = el.closest?.("[data-lg-choice]");
    if (choice) {
      const media = mediaOf(choice);
      if (!shown(media)) return "";
      if (style(media, "position") === "absolute" && Number(style(media, "z-index")) < 0) return "inside card";
      return style(choice, "display").endsWith("flex") && style(choice, "flex-direction") === "column" &&
        style(media, "order") === "-1" ? "above header or answer" : "";
    }
    // frame.ts puts progress before the header, below it, after the intervening back/trust
    // regions, or inside the slot. Measure visual order (a phone can reorder the regions).
    if (el.closest?.(".lg-frame-slot") && !el.matches(".lg-frame-slot")) return "inside card";
    const row = el.closest?.(".lg-frame-region");
    if (!shown(row) || !row.parentElement) return "";
    const siblings = Array.from(row.parentElement.children).filter(shown);
    const header = siblings.find(s => s.matches(".lg-frame-header"));
    const slot = siblings.find(s => s.matches(".lg-frame-slot"));
    const top = (e: DomEl) => e.getBoundingClientRect().top;
    if (arg.role === "brand_strip") {
      const strip = row.querySelector(".lg-logo-strip");
      if (!slot || !shown(strip) || !Array.from(strip.children).some(e => e.matches(".lg-logo-strip-img") && shown(e))) return "";
      const footer = siblings.find(s => s.matches(".lg-frame-footer"));
      const above = (a: DomEl, b: DomEl) => {
        const first = a.getBoundingClientRect(), second = b.getBoundingClientRect();
        return first.height > 0 && second.height > 0 && first.top + first.height <= second.top;
      };
      if (header && above(header, slot) && above(row, slot)) {
        return above(row, header) ? "logos above header" : above(header, row) ? "logos between header and section" : "";
      }
      if (footer && above(slot, footer) && above(slot, row)) {
        return above(footer, row) ? "logos below footer" : above(row, footer) ? "logos between section and footer" : "";
      }
      return "";
    }
    if (!header || !slot || top(row) >= top(slot) || top(row) === top(header)) return "";
    if (top(row) < top(header)) return "above header or answer";
    const between = siblings.filter(s => s.matches(".lg-frame-back,.lg-frame-trust,.lg-frame-cta") &&
      top(s) > top(header) && top(s) < top(slot));
    if (!between.length) return "between header and section with no separating region";
    if (between.every(s => top(row) < top(s))) return "directly below header";
    return between.every(s => top(row) > top(s)) ? "above section" : "";
  };
  // l6 draws the fill as the track's first child. A label, value or tick can be
  // on either side of the track, and behind-label bars can have an extra wrapper.
  const hasArea = (e: DomEl | null): e is DomEl => {
    if (!shown(e)) return false;
    const box = e.getBoundingClientRect();
    return box.width > 0 && box.height > 0;
  };
  const solid = (e: DomEl) => {
    const image = style(e, "background-image"), colour = style(e, "background-color");
    return (image && image !== "none") || colour === "transparent" || /^rgba\(.*,\s*0\)$/.test(colour) ? "" : colour;
  };
  const painted = (e: DomEl) => hasArea(e) && (!!solid(e) || style(e, "background-image").startsWith("linear-gradient("));
  const barFill = (row: DomEl) => {
    const children = Array.from(row.children);
    for (const track of [...children, ...children.flatMap(child => Array.from(child.children))]) {
      const fill = track.children[0];
      if (!fill || !hasArea(track) || !["flex", "grid"].includes(style(track, "display"))) continue;
      if (fill.children[0]?.matches("[data-lg-dyn-bar-seg]") || (!fill.children.length && painted(fill))) return fill;
    }
    return null;
  };
  const uniform = (values: string[]) => values.every(v => v === values[0]) ? values[0] ?? "" : "mixed: " + [...new Set(values)].join(", ");
  const barPattern = (el: DomEl, fills: string[]) => {
    if (fills.length < 2) return "a single bar cannot show a colour pattern";
    if (fills.some(f => !f)) return "missing or mixed bar fill";
    if (fills.every(f => f === fills[0])) return "one fill across bars";
    const ink = (role: string) => toRgb(style(el, `--lg-dyn-role-${role}`));
    // Distinct witnesses for the two indexed items in the per-bar save.
    if (fills[0] === ink("accent") && fills[1] === ink("error")) return "individual bar fills";
    // Default position endpoints. Chromium can report the intermediate sRGB mix as color(srgb …).
    const other = `unexpected fills (${fills.join(", ")})`;
    if (fills[0] !== ink("brand_primary") || fills.at(-1) !== ink("success")) return other;
    const channels = (colour: string) => {
      const scale = colour.startsWith("color(srgb ") ? 255 : 1;
      return (colour.match(/[\d.]+/g) ?? []).map(v => Number(v) * scale);
    };
    const start = channels(fills[0]!), end = channels(fills.at(-1)!);
    const blended = fills.every((f, i) => {
      const actual = channels(f);
      return actual.length === 3 && actual.every((v, k) =>
        Math.abs(v - (start[k]! + (end[k]! - start[k]!) * i / (fills.length - 1))) <= 0.5);
    });
    return blended ? "fills blended by position" : other;
  };
  const chartDrawing = (el: DomEl): Record<string, string> => {
    if (!shown(el)) return {};
    const scale = el.querySelector("[data-lg-dyn-scale-bar]"), bars = el.querySelector("[data-lg-dyn-bars]");
    const tracks: DomEl[] = [];
    if (hasArea(scale)) tracks.push(scale);
    else if (shown(bars)) {
      for (const row of Array.from(bars.children)) {
        const fill = barFill(row);
        if (!shown(row) || !hasArea(fill)) return {};
        tracks.push(fill);
      }
    }
    if (!tracks.length) return {};
    const groups = tracks.map(track => Array.from(track.children).filter(c =>
      c.matches(scale ? "[data-lg-dyn-scale-block]" : "[data-lg-dyn-bar-seg]")));
    const cells = groups.flat();
    const out: Record<string, string> = {};
    if (cells.length) {
      if (!cells.every(painted) || groups.some(g => g.length < 2)) return {};
      out["cells per track"] = uniform(groups.map(g => String(g.length)));
      if (groups.every(g => g.length === groups[0]!.length)) out["drawing kind"] = scale ? "scale blocks" : "segmented bars";
      out["cell radius"] = uniform(cells.map(cell => style(cell, "border-radius")));
      // Measure edge to edge, including reversed columns and RTL. l6 can reduce a declared gap with negative margins.
      out["cell gap"] = uniform(groups.flatMap(group => group.slice(1).map((cell, i) => {
        const a = group[i]!.getBoundingClientRect(), b = cell.getBoundingClientRect();
        const across = Math.max(a.left - b.left - b.width, b.left - a.left - a.width);
        const down = Math.max(a.top - b.top - b.height, b.top - a.top - a.height);
        if (across >= 0 && down >= 0) return "cells on different lines";
        return `${Number(Math.max(across, down).toFixed(3))}px`;
      })));
    } else if (scale) {
      if (style(scale, "background-image").startsWith("linear-gradient(")) out["drawing kind"] = "smooth scale gradient";
      else if (solid(scale)) out["drawing kind"] = "solid scale track";
    } else if (tracks.every(painted)) out["drawing kind"] = "continuous bars";
    if (!scale) {
      const fills = tracks.map((track, i) => {
        if (!cells.length) return solid(track);
        const filled = groups[i]!.filter(c => c.matches("[data-lg-dyn-filled]")).map(solid);
        return filled.every(f => f === filled[0]) ? filled[0] ?? "" : "";
      });
      if (fills.every(Boolean)) out["bar fills"] = fills.join(" | ");
      out["bar fill pattern"] = barPattern(el, fills);
    }
    return out;
  };
  const variant = (el: DomEl) => {
    if (arg.role === "frame_background") {
      const image = style(el, "background-image");
      return !hasArea(el) ? "" : image.startsWith("linear-gradient(160deg,") ? "brand gradient" : image === "none" ? "flat background" : image;
    }
    if (arg.role === "back_button") {
      const arrow = el.querySelector('span[aria-hidden="true"]');
      const label = el.getAttribute("aria-label");
      if (!shown(el) || !label || !el.textContent?.includes(label) || arrow?.textContent !== "←") return "";
      return shown(arrow) ? "arrow and label" : "label only";
    }
    if (el.matches("[data-lg-inpage-progress]")) {
      // The server placeholder already carries the option. Require the client's actual step drawing too.
      const list = el.querySelector("ol");
      if (!hasArea(el) || !hasArea(list) || el.getAttribute("aria-hidden") === "true") return "missing or hidden progress list";
      const items = Array.from(list.children);
      if (items.length < 2 || !items.every(hasArea)) return "missing or hidden progress steps";
      const fill = el.querySelector("[data-lg-inpage-fill]");
      const markers = items.map(item => item.querySelector("[data-lg-inpage-marker]"));
      const vertical = style(list, "flex-direction") === "column";
      let kind = "";
      if (fill && painted(fill) && !vertical && markers.every(m => !m)) kind = "bar";
      if (!fill && markers.every(hasArea)) {
        const circles = markers.every(m => style(m, "border-top-left-radius") === "50%");
        if (markers.every(m => !m.textContent && painted(m)) && !vertical) {
          if (circles) kind = "dots";
          else if (markers.every(m => m.getBoundingClientRect().width > m.getBoundingClientRect().height)) kind = "segments";
        } else if (circles && markers.every((m, i) => m.textContent === String(i + 1) || m.textContent === "✓")) {
          const filled = markers.every(m => solid(m) === style(m, "border-top-color"));
          kind = vertical ? "down_page" : filled ? "filled_circles" : "numbered";
        }
      }
      const option = el.getAttribute("data-lg-inpage-progress");
      return kind && option === kind ? kind : `progress option ${option} draws ${kind || "no recognisable steps"}`;
    }
    if (arg.role === "brand_strip") {
      const strip = el.querySelector(".lg-logo-strip");
      if (!shown(el) || !shown(strip) || !Array.from(strip.children).some(shown)) return "";
      const display = style(strip, "display");
      // A laid-out grid exposes its used track widths. Both choices become the same grid on phones.
      if (display === "grid") {
        const tracks = style(strip, "grid-template-columns").split(/\s+/);
        if (!tracks.every(t => t.endsWith("px") && parseFloat(t) > 0)) return "";
        if (w.innerWidth <= 480) return tracks.length === 2 ? "two columns on phones (row and grid are indistinguishable)"
          : `${tracks.length} phone columns instead of two`;
        return tracks.length === 4 ? "four-column logo grid" : `${tracks.length} logo columns`;
      }
      return w.innerWidth > 480 && display === "flex" && style(strip, "flex-direction") === "row" &&
        style(strip, "flex-wrap") === "wrap" ? "wrapping logo row" : "";
    }
    if (arg.role === "progress_label") {
      if (!shown(el.closest?.(".lg-frame-progress"))) return "";
      if (el.matches(".lg-progress-track") && shown(el)) return "hidden step label";
      if (style(el, "display") === "none" && !el.getClientRects().length) return "hidden step label";
      return shown(el) && el.textContent?.trim() ? "visible step label" : "";
    }
    if (arg.role === "progress_row" && shown(el)) {
      if (el.matches(".lg-frame-slot")) return "frame without progress";
      if (!el.matches(".lg-frame-progress")) return "";
      const step = el.querySelector(".lg-steps > .lg-step");
      if (shown(step)) return /^\d+$/.test(step.textContent ?? "") ? "numbered steps"
        : !step.textContent ? "empty step circles" : "";
      if (shown(el.querySelector("[data-lg-dyn-seg] [data-lg-progress-label]")) &&
        shown(el.querySelector("[data-lg-dyn-seg] [data-lg-progress-track]"))) return "labelled segments";
      if (shown(el.querySelector("[data-lg-dyn-counter]")) && shown(el.querySelector("[data-lg-progress-track]"))) return "counter with bar";
      const fill = el.querySelector(".lg-progress-track > .lg-progress-fill");
      if (!shown(fill)) return "";
      if (style(fill, "background-image", "::after").includes("repeating-linear-gradient")) return "striped progress bar";
      return style(fill, "border-radius", "::after") === "50%" && style(fill, "content", "::after") === '""'
        ? "progress bar with thumb" : "plain progress bar";
    }
    // Choice look widget: list_circles paints a ring, tall_cards centres a column,
    // picture_right lays out the picture in its own column, pills round all four corners.
    if (arg.role !== "answer_card" || !el.matches("[data-lg-choice]")) return "";
    const display = style(el, "display");
    if (display === "flex" && style(el, "flex-direction") === "row" &&
      style(el, "content", "::before") === '""' && style(el, "border-radius", "::before") === "50%" &&
      style(el, "border-top-style", "::before") === "solid") return "circle list";
    if (display === "flex" && style(el, "flex-direction") === "column" && style(el, "align-items") === "center" &&
      style(el, "justify-content") === "center" &&
      Math.abs(parseFloat(style(el, "min-height")) - 8.75 * parseFloat(style(doc.documentElement, "font-size"))) < 0.01) return "tall centred card";
    const media = mediaOf(el);
    if (display === "grid" && shown(media) && style(media, "justify-self") === "right" &&
      media.getBoundingClientRect().left > el.getBoundingClientRect().left) return "right-hand picture";
    if (style(el, "border-radius") === "999px") return "rounded pill";
    if (el.matches(".lg-card") && el.querySelector(".lg-card-icon") && el.querySelector(".lg-card-title")) return "card with icon";
    return el.matches(".lg-btn-answer") && /flex/.test(display) ? "plain answer button" : "";
  };
  const pickedMarker = (el: DomEl) => {
    // Only the reading inside the matched picked state counts, including an answer title's parent.
    if (!arg.only) return "";
    const choice = el.closest?.("[data-lg-choice]") ?? el.closest?.("[data-lg-progress-label]");
    if (!shown(choice)) return "";
    const badge = choice.querySelector(".lg-check-badge,.lg-card-check");
    if (shown(badge) && (badge.textContent?.includes("✓") || shown(badge.querySelector("svg path")))) return "visible check";
    const fill = style(choice, "background-color"), border = style(choice, "border-top-color");
    if (!border || border === "rgba(0, 0, 0, 0)" || !fill) return "";
    if (border === fill && style(choice, "color") === "rgb(255, 255, 255)") return "filled selection";
    return border !== fill && style(choice, "border-top-width") === "2px" && style(choice, "border-top-style") === "solid"
      ? "outlined selection" : "";
  };
  const chartProps = ["drawing kind", "cells per track", "cell gap", "cell radius", "bar fills", "bar fill pattern"];
  const read = (el: DomEl, sel: string, pseudo: string, only?: readonly string[], props?: string[], item?: number) => {
    if (el.getAttribute("data-check7") === null) el.setAttribute("data-check7", String(count++));
    const n = Number(el.getAttribute("data-check7"));
    if (arg.only && (arg.only.n !== n || arg.only.pseudo !== pseudo || !arg.only.parts.some(p => el.matches(p)))) return;
    const cs = w.getComputedStyle(el, pseudo || null);
    const own = w.getComputedStyle(el);
    const css: Record<string, string> = {};
    const edge = !pseudo && fixedEdges.get(el);
    let inset: Measured["inset"];
    if (edge && gapped.get(el)?.[`margin-${edge}`] != null) {
      probe.style.setProperty(`padding-${edge}`, `env(safe-area-inset-${edge}, 0px)`);
      inset = { edge, safeArea: parseFloat(style(probe, `padding-${edge}`)) };
    }
    let rowStart = el;
    if (listed(el) && el.getClientRects().length) {
      const top = el.getBoundingClientRect().top;
      for (let q = el.previousElementSibling; q && q.getClientRects().length && Math.abs(q.getBoundingClientRect().top - top) < 1;
        q = q.previousElementSibling) rowStart = q;
    }
    let chart: Record<string, string> | undefined;
    for (const p of arg.props) {
      if (props && !props.includes(p)) continue;
      if (p.startsWith("--lg-shadow-")) {
        // CSSOM serialises the colour first and expands omitted lengths. Resolve the independent
        // theme token on the existing probe in this document, including multi-layer shadows.
        const token = cs.getPropertyValue(p).trim();
        if (token && !shadows.has(token)) {
          probe.style.setProperty("box-shadow", "");
          probe.style.setProperty("box-shadow", token);
          shadows.set(token, probe.style.getPropertyValue("box-shadow") ? style(probe, "box-shadow") : "");
        }
        css[p] = shadows.get(token) ?? "";
        continue;
      }
      if (p === "object-fit" && (pseudo || !el.matches("img,video"))) continue;
      if (arg.role === "chart_drawing" && chartProps.includes(p)) {
        chart ??= chartDrawing(el);
        css[p] = chart[p] ?? "";
        continue;
      }
      if (p === "part row") { css[p] = partRow(el); continue; }
      if (p === "position in frame or answer") { css[p] = region(el); continue; }
      if (p === "frame alignment") { css[p] = frameAlign(el); continue; }
      if (p === "picture dimensions" && arg.role === "brand_strip") { css[p] = hasArea(el) ? style(el, "max-height") : ""; continue; }
      if (p === "picture dimensions") {
        const img = el.querySelector(".lg-frame-image-img");
        const box = hasArea(img) && img.getBoundingClientRect();
        css[p] = box ? box.width + "x" + box.height : "";
        continue;
      }
      if (p === "banner radius") { css[p] = hasArea(el) ? style(el, "border-radius") : ""; continue; }
      if (p === "footer list markers") { css[p] = footerList(el); continue; }
      if (p === "drawing kind") { css[p] = variant(el); continue; }
      if (p === "picked marker") { css[p] = pickedMarker(el); continue; }
      if (p === "--check7-inline-size") {
        css[p] = inlineSize(el);
        continue;
      }
      if (p === "--check7-box-width") {
        css[p] = !pseudo && shown(el) ? `${Number(el.getBoundingClientRect().width.toPrecision(6))}px` : "";
        continue;
      }
      if (p === "--check7-safe-bottom") {
        probe.style.setProperty("padding-bottom", "env(safe-area-inset-bottom, 0px)");
        css[p] = style(probe, "padding-bottom");
        continue;
      }
      if (p === "--check7-media-inset") {
        // Media exposes its side padding in px. Resolve the theme fallback (often rem) in the same document.
        const inset = cs.getPropertyValue("--lg-l2-side-pad").trim() || cs.getPropertyValue("--lg-space-md").trim();
        probe.style.display = "block";
        probe.style.width = inset;
        css[p] = inset ? w.getComputedStyle(probe).getPropertyValue("width") : "";
        continue;
      }
      if (p === "--check7-tick") {
        const label = arg.ticks.map(t => doc.querySelector(`[data-check7="${n}"]${t}`)).find(l => l !== null) ?? null;
        css[p] = label ? w.getComputedStyle(label, "::after").getPropertyValue("content").trim() || "none" : "";
        continue;
      }
      const real = X29[p];
      if (!real) { css[p] = cs.getPropertyValue(p).trim(); continue; }
      // No drawn neighbour (or not a column for padding): the stored value is the property itself.
      const isPad = real.startsWith("padding-");
      const got = pseudo || (isPad && !arg.columns.some(s => el.matches(s))) ? null : gapped.get(el)?.[real] ?? null;
      if (edge && real === `margin-${edge}`) {
        css[p] = got === null ? "no fixed box" : `${got}px`;
        continue;
      }
      // R-k: the container's margin-top applies to the entire first row. Only later rows use row-gap.
      const box = got === null && real === "margin-top" && !pseudo && listed(el) ? w.getComputedStyle(el.parentElement!) : null;
      css[p] = got !== null ? `${Math.round(got) || 0}px`
        : box ? box.getPropertyValue(rowStart.matches(`:nth-child(1 of ${o.shown})`) ? "margin-top" : "row-gap").trim() : cs.getPropertyValue(real).trim();
      // Ruling: the space above/below of a question with a field stands around the whole question (label, field, help),
      // no longer on the field (css.ts questionEdges). Read it there; compare() takes it for the two space keys only.
      if (arg.role === "input" && !pseudo && (real === "margin-top" || real === "margin-bottom")) {
        const whole = el.closest?.(".lg-field-boxed") ?? el.closest?.(".lg-currency,.lg-address,.lg-name-group") ?? el;
        const side = real === "margin-top" ? "previousElementSibling" : "nextElementSibling";
        let next = whole[side];
        while (next?.matches("style")) next = next[side];
        next ??= whole.parentElement?.[side] ?? null;
        const edgeOf = next?.matches(real === "margin-top" ? ".lg-label" : ".lg-field-help") ? next : whole;
        css[p.replace("--x29-", "--x29-question-")] = w.getComputedStyle(edgeOf).getPropertyValue(real).trim();
      }
    }
    const roles: Record<string, string> = {};
    for (const r of arg.colourRoles) roles[r] = toRgb(own.getPropertyValue(`--lg-dyn-role-${r}`).trim());
    const after = drawnAbove(rowStart);
    const prev = el.previousElementSibling;
    const sib = prev ? arg.roles.find(r => r.selectors.some(s => prev.matches(s)))?.role ?? null : null;
    const root = el.closest?.("[data-component-type],[data-lg-dyn]");
    const section = root?.closest("[data-lg-section-id]")?.getAttribute("data-lg-section-id");
    const question = root?.getAttribute("data-lg-look") && root.getAttribute("data-question-id");
    const important: NonNullable<Measured["important"]> = {};
    if (!pseudo && arg.inline && el.style.length) {
      // The placement client moves the authored edge to the outer slot, caption or helper.
      // Its other writes (resets on children and neighbours, restored gutters) have no part value.
      const wrappers = ".lg-el,.lg-qgrid-q,.lg-field-box,.lg-field-boxed,.lg-continue-slot,[data-selection-wrap]";
      const owner = el === root ? root : el.matches(wrappers) ? el.querySelector("[data-lg-part-space]")
        : el.matches(".lg-label") ? el.nextElementSibling : el.matches(".lg-field-help") ? el.previousElementSibling : root;
      const sectionId = owner?.closest("[data-lg-section-id]")?.getAttribute("data-lg-section-id");
      const id = owner?.getAttribute("data-question-id") || owner?.getAttribute("data-lg-dyn-id");
      const part = sectionId && id && `${sectionId}/${id}`;
      const image = el.matches("img.lg-image-block-img") && owner?.querySelector("img.lg-image-block-img") === el;
      if (owner && part) for (const { type, writer, name, value, target } of arg.inline[part] ?? []) {
        if (type !== (owner.getAttribute("data-component-type") || owner.getAttribute("data-lg-dyn")) ||
          el.style.getPropertyPriority(name) !== "important") continue;
        if (target === "root" && el !== owner) continue;
        if (target === "image" && !image) continue;
        if (target === "media" && !image && !(el === owner && el.matches(".lg-image-block-placeholder"))) continue;
        if (target === "space") {
          if (owner.getAttribute("data-lg-part-space") !== value) continue;
          let edge = owner;
          if (name !== "margin-block") {
            if (name === "margin-top" && edge.previousElementSibling?.matches(".lg-label")) edge = edge.previousElementSibling;
            if (name === "margin-bottom" && edge.nextElementSibling?.matches(".lg-field-help")) edge = edge.nextElementSibling;
            while (edge.parentElement?.matches(wrappers)) edge = edge.parentElement;
          }
          if (edge !== el) continue;
        }
        // Compare the actual declaration in the browser's own serialization (e.g. box-shadow).
        const expected = doc.createElement("span").style;
        expected.setProperty(name, value);
        if (el.style.getPropertyValue(name) !== expected.getPropertyValue(name)) continue;
        const evidence = { part, writer };
        if (name === "margin-block-start" || name === "margin-block") {
          if (el.style.getPropertyPriority("margin-top") !== "important") important["margin-top"] = evidence;
          if (name === "margin-block" && el.style.getPropertyPriority("margin-bottom") !== "important") important["margin-bottom"] = evidence;
        } else if (name === "margin-top" || name === "margin-bottom") {
          if (el.style.getPropertyPriority(name === "margin-top" ? "margin-block-start" : "margin-block-end") !== "important") important[name] = evidence;
        } else important[name] = evidence;
      }
    }
    const layer = only?.includes("box.backdrop_blur") || (pseudo && only?.includes("box.overlay.stop"));
    const visible = layer ? shown(el) && cs.getPropertyValue("visibility") !== "hidden" && cs.getPropertyValue("opacity") !== "0" &&
      (!pseudo || !["none", "normal"].includes(cs.getPropertyValue("content"))) : el.getClientRects().length > 0;
    out.push({ role: arg.role, sel: sel + pseudo, n, pseudo, ...(only && { only }), ...(item !== undefined && { item }),
      picked: arg.picked?.[sel]?.some(pattern => el.matches(pattern)),
      delayedPin: el.getAttribute("data-lg-pin") === "bottom_after_first",
      part: section && question ? `${section}/${question}` : undefined,
      node: section && root ? `${section}/${root.getAttribute("data-question-id")}` : undefined,
      ...(Object.keys(important).length && { important }),
      ...(inset && { inset }),
      visible: visible && (!pseudo || cs.getPropertyValue("display") !== "none"),
      selfHidden: el.hidden || el.style.display === "none", after, sib, css, roles });
  };
  const media = new Set<DomEl>();
  const around = arg.elements.filter(e => !e.inner && !e.pseudo && !e.only).map(e => e.container ? `${e.container} ${e.selector}` : e.selector).join(",");
  for (const e of arg.elements) {
    if (e.props && !e.props.some(p => arg.props.includes(p))) continue;
    let ordinal = 0;
    for (const el of doc.querySelectorAll(e.container ? `${e.container} ${e.selector}` : e.selector)) {
      if (!el.matches(arg.scope) && !el.closest(arg.scope)) continue;
      // Lists keep block order, including gaps in the stored indices. Pictures can move between slots.
      const id = e.items && (el.getAttribute("data-image-id") ?? el.getAttribute("data-free-text-id"));
      const item = e.items && (id == null ? e.items[ordinal++] : e.items.find(m => m.id === id));
      const found = out.length;
      read(el, e.selector, e.pseudo, e.only, e.props, e.items && (item?.index ?? -1));
      if (e.inner && out[found]) out[found]!.inside = !!around && !!el.parentElement?.closest(around);
      // A wrapper can own a direct image or video. Never use object-fit on a placeholder or a nested part.
      if (!e.pseudo && arg.props.includes("object-fit") && (!e.only || e.only.includes("box.fit"))) {
        for (const child of Array.from(el.children)) if (child.matches("img,video")) media.add(child);
      }
    }
  }
  for (const el of media) if (!out.some(m => String(m.n) === el.getAttribute("data-check7") && m.css["object-fit"])) {
    read(el, "img,video", "", ["box.fit"], ["object-fit"]);
  }
  // Hidden progress removes the row. Percent without a label removes the label. Only the
  // isolated variant redraw can use the surviving frame or bar as evidence of that absence.
  if (!out.length && arg.props.length === 1 && arg.props[0] === "drawing kind") {
    const frame = doc.querySelector(`${arg.scope} .lg-frame-slot`);
    const progress = doc.querySelector(`${arg.scope} .lg-frame-progress`);
    if (arg.role === "progress_row" && frame && !progress) read(frame, ".lg-frame-slot", "");
    if (arg.role === "progress_label" && progress && !progress.querySelector(".lg-progress-label,[data-lg-progress-label]")) {
      const track = progress.querySelector(".lg-progress-track");
      if (track) read(track, ".lg-progress-track", "");
    }
  }
  probe.remove();
  return out;
}

/** In the page: waits until every finite animation and transition has finished (at most `ms`). */
export function settleInPage(ms: number): Promise<void> {
  const w = globalThis as unknown as DomWindow;
  const running = w.document.getAnimations().filter(a => {
    const time = a.effect?.getComputedTiming();
    // One that starts only after the limit (the page's 10 s failsafe) can't change anything we measure: don't wait for it.
    if (Number(time?.delay ?? 0) - Number(time?.localTime ?? 0) >= ms) return false;
    return typeof time?.endTime === "number" && Number.isFinite(time.endTime);
  });
  return Promise.race([
    Promise.all(running.map(a => a.finished.catch(() => undefined))).then(() => undefined),
    new Promise<void>(resolve => w.setTimeout(resolve, ms)),
  ]);
}

/** In the page: puts element `n` in the state `parts` describes (a comma-list part each: the element's own selector
 *  with state classes / attributes, or an ancestor-state selector ending with it) by changing those classes and
 *  attributes to the element or one of its ancestors; null when done (undo with __check7Revert), else why not. */
function enterStateInPage(arg: { n: number; parts: string[] }): string | null {
  const w = globalThis as unknown as DomWindow;
  const el = w.document.querySelector(`[data-check7="${arg.n}"]`);
  if (!el) return "the element is gone";
  const undo: (() => void)[] = [];
  const revert = () => { while (undo.length) undo.pop()!(); };
  // An upcoming step requires the absence of an attribute. Treat a simple :not() as one token so its
  // contents are never added as a positive selector. A native :disabled uses the disabled attribute.
  const tokens = (compound: string) => compound.match(/:not\([^()]+\)|:disabled\b|\.[\w-]+|\[[^\]]+\]/g) ?? [];
  const apply = (target: DomEl, token: string) => {
    const remove = token.startsWith(":not(");
    if (remove) token = token.slice(5, -1);
    if (token === ":disabled") token = "[disabled]";
    if (token.startsWith(".")) {
      const name = token.slice(1);
      if (target.classList.contains(name) !== remove) return;
      if (remove) target.classList.remove(name);
      else target.classList.add(name);
      undo.push(() => remove ? target.classList.add(name) : target.classList.remove(name));
      return;
    }
    const attr = /^\[\s*([\w-]+)\s*(?:[~|^$*]?=\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?\s*\]$/.exec(token);
    if (!attr) return;
    const [, name, a, b, c] = attr;
    const value = a ?? b ?? c;
    const old = target.getAttribute(name!);
    if (remove) {
      if (old === null || (value !== undefined && !target.matches(token))) return;
      target.removeAttribute(name!);
    } else {
      if (old !== null && (value === undefined || value === old)) return;
      target.setAttribute(name!, value ?? "");
    }
    undo.push(() => old === null ? target.removeAttribute(name!) : target.setAttribute(name!, old));
  };
  const compounds = (selector: string) => selector.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  for (const part of arg.parts) {
    if (el.matches(part)) return null;
    const list = compounds(part);
    // The element's own state (its last compound), then an ancestor's: those that already carry one of the compound's
    // classes or attributes first, then any.
    for (const t of tokens(list[list.length - 1] ?? "")) apply(el, t);
    if (el.matches(part)) { w.__check7Revert = revert; return null; }
    revert();
    for (const strict of [true, false]) {
      for (let a = el.parentElement; a; a = a.parentElement) {
        for (const compound of list.slice(0, -1)) {
          const own = tokens(compound);
          if (strict && !own.some(t => !t.startsWith(":") && a!.matches(t))) continue;
          for (const t of own) apply(a, t);
          if (el.matches(part)) { w.__check7Revert = revert; return null; }
          revert();
        }
      }
    }
  }
  return `no class or attribute reaches "${arg.parts.join(", ")}"`;
}

/** In the page: whether one of the elements (data-check7 number) already matches one of its state selectors as drawn. */
function inStateInPage(arg: { n: number; parts: string[] }[]): boolean {
  const w = globalThis as unknown as DomWindow;
  return arg.some(({ n, parts }) => {
    const el = w.document.querySelector(`[data-check7="${n}"]`);
    return !!el && parts.some(p => el.matches(p));
  });
}

/** In the page: the centre of element `n` when a pointer there reaches it (scrolled into view), else null. */
function pointInPage(n: number): { x: number; y: number } | null {
  const w = globalThis as unknown as DomWindow;
  const el = w.document.querySelector(`[data-check7="${n}"]`);
  if (!el || el.getClientRects().length === 0) return null;
  el.scrollIntoView({ block: "center", inline: "center" });
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = w.document.elementFromPoint(x, y);
  return hit && (hit === el || el.contains(hit)) ? { x, y } : null;
}

// --- the runner ------------------------------------------------------------------------------------------------------

export interface KeyResult { ok: boolean; message: string; partLevel?: Record<string, string> }
export interface LoadResult {
  /** Phase key → result (AFTER_KEY under its pattern name). */
  results: Map<string, KeyResult>;
  /** Elements of the role measured in the place. */
  elements: number;
}
export interface LoadInput {
  page: Page;
  role: RoleDef;
  /** Request a specific predecessor for a spacing proof. It must also occur in the drawing. */
  predecessor?: string;
  /** Additional concrete storage keys, separate from the full ordinary phase run. */
  exact?: { keys: string[]; suffix: string; inactive: boolean };
  /** Part-only values by section/question, matched to the measured DOM root. */
  partLooks?: ReadonlyMap<string, LookValues>;
  /** Inline writers also read unmapped options on parts without a look marker. */
  partNodes?: ReadonlyMap<string, LeadgenComponentNode>;
  /** `section/question` of a part → its editor entry, for a layout only some parts of a role have. */
  partEntries?: ReadonlyMap<string, string | null>;
  /** The frame before the save supplies item identities, never expected drawings. */
  frame?: unknown;
  /** The place's document: without a look (null), or after saving `look` for the role through the real handler.
   *  Use the requested position or interactive target on both drawings.
   *  Indexed values use the scope declared by the shape. A refused save throws its reason. */
  draw(look: Record<string, LookValue> | null, position?: FixedEdge | "inline" | "own" | "foldout" | "fade" | "backdrop" | "inpage" | "choice"): Promise<string>;
  /** Samples tried before the table's own, per key (X34: a fill colour with alpha 0); the table's `want` still says
   *  what they must draw. */
  first?: Readonly<Record<string, readonly LookValue[]>>;
}

const SETTLE_MS = 3_000;
const show = (v: LookValue | undefined) => JSON.stringify(v);

/** The role's elements as the page queries them: element selector, pseudo-element, and one entry per container
 *  element for a `within` element (draw-api §5). */
function roleElements(role: RoleDef): MeasureArg["elements"] {
  return role.elements.flatMap(({ selector, pseudo = "", within, list, ...flags }): MeasureArg["elements"] => {
    const el = { selector, pseudo, ...flags };
    if (within === undefined) return [{ ...el, ...(list && !pseudo && { list }) }];
    return (roleById(within)?.elements ?? []).filter(c => !c.pseudo && !("only" in c && c.only))
      .map(c => ({ ...el, container: c.selector }));
  });
}

/** Shared by check 7 and the editor-save test so both measure the same gaps and markup. */
export function measureArgs(role: RoleDef, props: string[]): MeasureArg {
  const elements = roleElements(role);
  for (const e of elements) if (e.only) {
    e.props = e.only.flatMap(k => checkOf(k)?.props ?? []);
    if (e.only.includes("box.shadow.step")) e.props.push(...SHADOW_STEPS.map(step => `--lg-shadow-${step}`));
    if (e.only.includes("place.bleed")) e.props.push("--check7-box-width", "--check7-inline-size", "--check7-media-inset");
  }
  if (props.includes("box-shadow")) props = [...props, ...SHADOW_STEPS.map(step => `--lg-shadow-${step}`)];
  return {
    role: role.id, scope: LOOK_SCOPE, elements,
    picked: role.colourMarksPicked ? Object.fromEntries(statePatterns(role, "picked")) : undefined,
    roles: ROLES.filter(r => r.elements.length).map(r => ({ role: r.id, selectors: r.elements
      .filter(e => !e.pseudo && !("only" in e && e.only) && !("inner" in e && e.inner)).map(e => e.selector) })),
    props,
    colourRoles: [...LOOK_SHAPE.colour_roles],
    columns: (roleById("column")?.elements ?? []).filter(e => !e.pseudo).map(e => e.selector),
    gaps: GAP_ROLES.has(role.id),
    order: lookAfterOrder(),
    ticks: [...new Set(role.elements.flatMap(e => typeof e.tick === "string" && e.tick ? [e.tick] : []))],
  };
}

/** Order 211: where a role has `stuckNow`, these draw only while the bar really is held (stick.ts marks it then).
 *  Every other pinned value holds from the start, so it is still measured without that mark. */
const HELD_KEY = /^state\.stuck\.(?:fill|border_colour|border_width|shadow|text_colour|text_weight|opacity|scale|time_ms|curve)$/;

/** Per element selector, the parts of the role's `state` pattern that reach it ("&" = the element selector; an
 *  ancestor-state part only for the element it ends with), as look/roles.ts resolves them. */
function statePatterns(role: RoleDef, state: StateName, now = false): Map<string, string[]> {
  const parts = splitSelectorList(role.states?.[state] ?? "").map(p => now ? p + role.stuckNow : p);
  return new Map(role.elements.map(e => [e.selector, parts.flatMap(p => p.includes("&") ? [p.replaceAll("&", e.selector)]
    : endsWithSelector(p, e.selector) ? [p] : [])]));
}

/** Runs an in-page function on `arg`, sent as text with a no-op `__name` in scope (bundlers that keep function names,
 *  such as tsx, wrap inner functions in __name(…), which the page does not have). */
function inPage<A, R>(page: Page, fn: (arg: A) => R, arg: A): Promise<Awaited<R>> {
  return page.evaluate(`((__name) => (${fn.toString()})(${JSON.stringify(arg) ?? "undefined"}))((f) => f)`) as Promise<Awaited<R>>;
}
/** X56: in the page, the screen (section) holding element `n` shown and its sibling screens hidden, as the visitor sees
 *  it on reaching that screen; false when the element is on no hidden screen. Undone by screenBackInPage. */
export function showScreenInPage(n: number): boolean {
  const w = globalThis as unknown as DomWindow;
  const screen = w.document.querySelector(`[data-check7="${n}"]`)?.closest("[data-lg-section]") ?? null;
  if (!screen || !screen.hidden) return false;
  const undo: (() => void)[] = [];
  for (const s of w.document.querySelectorAll("[data-lg-section]")) {
    if (s.parentElement !== screen.parentElement) continue;
    const was = s.hidden;
    s.hidden = s !== screen;
    undo.push(() => { s.hidden = was; });
  }
  w.__check7Screen = () => { while (undo.length) undo.pop()!(); };
  return true;
}
export const screenBackInPage = () => {
  const w = globalThis as unknown as DomWindow;
  w.__check7Screen?.();
  delete w.__check7Screen;
};
const revertInPage = () => {
  const w = globalThis as unknown as DomWindow;
  w.__check7Revert?.();
  delete w.__check7Revert;
};

export const GAP_DEFINE = visibleGapSource();
const ORIGIN = "https://lg-check7.invalid";
const documents = new WeakMap<Page, string>();
export async function load(page: Page, html: string, role: string, hidden = false): Promise<void> {
  if (!documents.has(page)) {
    // Registered after run's catch-all. Unknown files still go to its 404 handler.
    await page.route(url => url.href === ORIGIN + "/" || url.href.startsWith(ORIGIN + DYN_PATH), route => {
      const url = route.request().url();
      if (url === ORIGIN + "/") return route.fulfill({ contentType: "text/html", body: documents.get(page)! });
      const js = runtimeScript(url.slice(ORIGIN.length));
      return js === undefined ? route.fallback() : route.fulfill({ contentType: "text/javascript", body: js });
    });
  }
  documents.set(page, html);
  await page.mouse.move(0, 0);
  await page.goto(ORIGIN + "/", { waitUntil: "load" });
  await page.evaluate(GAP_DEFINE);
  await prepareSurface(page, role, hidden);
  await inPage(page, settleInPage, SETTLE_MS);
}

type Measures = { all: Measured[]; state: Map<StateName, Measured | string>; held?: Measured | string; layout?: Measured[] | string };
/** Every element of the role in the page, and per phase state the one element measured in that state (or why none). */
async function measure(page: Page, role: RoleDef, arg: MeasureArg, states: readonly StateName[], layout: boolean): Promise<Measures> {
  const all = await inPage(page, measureInPage, arg);
  // A hidden screen can leave its query container at "100%". Resolve both boxes in layout,
  // then restore the screen before measuring another target. Never interpret a percent as pixels.
  if (arg.props.includes("--check7-box-width")) for (const [i, el] of all.entries()) {
    if (el.visible || !await inPage(page, showScreenInPage, el.n)) continue;
    try {
      const only = { n: el.n, pseudo: el.pseudo, parts: [el.sel] };
      const [shown] = await inPage(page, measureInPage, { ...arg, only });
      if (shown) all[i] = shown;
    } finally { await inPage(page, screenBackInPage, undefined); }
  }
  const state = new Map<StateName, Measured | string>();
  let heldNow: Measured | string | undefined;
  const readings = states.flatMap(name => name === "stuck" && role.stuckNow ? [{ name, now: false }, { name, now: true }] : [{ name, now: false }]);
  for (const { name, now } of readings) {
    const patterns = statePatterns(role, name, now);
    let found: Measured | string = `no visible ${role.id} element can be put in the ${name} state here`;
    // Keep X56's tick-label priority. Within each group try the current screen before later screens.
    const ticked = (m: Measured) => m.css[TICK_PROP] ? 0 : 1;
    const candidates = all.filter(el => !el.only || el.only.some(k => k.startsWith(`state.${name}.`))).sort((a, b) =>
      (name === "stuck" && Number(!!b.delayedPin) - Number(!!a.delayedPin)) ||
      ticked(a) - ticked(b) || Number(b.visible) - Number(a.visible));
    // A page already in no_step can lose its only row to the very setting being checked. Use the reading
    // before state entry only if that hidden row actually matches the declared selector.
    if (name === "no_step" && !candidates.some(m => m.visible)) {
      for (const el of candidates) {
        const parts = patterns.get(el.sel.slice(0, el.sel.length - el.pseudo.length)) ?? [];
        if (!el.selfHidden && parts.length && await inPage(page, inStateInPage, [{ n: el.n, parts }])) {
          found = el;
          break;
        }
      }
    }
    for (const el of candidates) {
      if (typeof found !== "string") break;
      const parts = patterns.get(el.sel.slice(0, el.sel.length - el.pseudo.length)) ?? [];
      if (!parts.length) continue;
      if (name === "stuck" && parts.some(p => p.includes("[data-lg-stick-active]"))) {
        found = await measurePin(page, arg, el, parts);
        if (typeof found !== "string") break;
        continue;
      }
      const fold = parts.some(p => p.includes("[data-lg-fold-toggle]"));
      const screen = !el.visible && await inPage(page, showScreenInPage, el.n);
      if (!el.visible && !screen && !fold) continue;
      // Follow the selector, including an ancestor's :active or :hover. Keep the button down through the
      // reading, then move off the target before releasing so the press does not click the answer.
      const press = parts.some(p => /:active\b/.test(p));
      const pointer = press || parts.some(p => /:hover\b/.test(p));
      let held = false;
      try {
        if (fold) {
          // The toggle is a sibling. Only its click removes hidden/inert and opens the body.
          const body = page.locator(`[data-lg-fold-toggle][aria-expanded="false"] + [data-check7="${el.n}"]`);
          const toggle = body.locator("xpath=preceding-sibling::*[1]");
          await toggle.click({ timeout: SETTLE_MS });
        } else if (pointer) {
          const point = await inPage(page, pointInPage, el.n);
          if (!point) continue;
          await page.mouse.move(point.x, point.y);
          if (press) { await page.mouse.down(); held = true; }
        } else {
          const why = await inPage(page, enterStateInPage, { n: el.n, parts });
          if (why) {
            found = `the ${name} state of ${el.sel}: ${why}`;
            continue;
          }
        }
        await inPage(page, settleInPage, SETTLE_MS);
        const [reading] = await inPage(page, measureInPage, { ...arg, only: { n: el.n, pseudo: el.pseudo, parts } });
        if (reading && (fold ? reading.visible && !reading.selfHidden : !screen || reading.visible)) { found = reading; break; }
        found = `the ${name} state of ${el.sel} did not match "${parts.join(", ")}" at measurement`;
      } catch (error) {
        if (!fold) throw error;
        found = `could not open ${el.sel}: ${(error as Error).message}`;
      } finally {
        if (pointer) await page.mouse.move(0, 0);
        else await inPage(page, revertInPage, undefined);
        if (held) await page.mouse.up();
        if (screen) await inPage(page, screenBackInPage, undefined);
        await inPage(page, settleInPage, SETTLE_MS);
      }
    }
    if (now) heldNow = found;
    else state.set(name, found);
  }
  if (!layout || !all.some(el => el.delayedPin)) return { all, state, held: heldNow };
  const active = [...all];
  for (const [i, el] of all.entries()) {
    if (!el.delayedPin) continue;
    const pinned = await measurePin(page, arg, el);
    if (typeof pinned === "string") return { all, state, held: heldNow, layout: pinned };
    active[i] = pinned;
  }
  return { all, state, held: heldNow, layout: active };
}

// Both delayed layout and stuck state must reach the visitor's actual pin. Changing attributes
// or showing the section alone never runs the pin's screenEnter hook.
async function measurePin(page: Page, arg: MeasureArg, el: Measured, parts?: string[]): Promise<Measured | string> {
  const selector = `[data-check7="${el.n}"]`;
  try {
    await page.evaluate(`(() => {
      const screen = document.querySelector('${selector}').closest("[data-lg-section]");
      let engine;
      window.__LG_DYN__?.register("check7", { boot(api) { engine = api; } });
      if (${!!el.delayedPin} && (!engine || !screen)) throw new Error("missing pin screen or visitor client");
      const previous = engine?.current(), y = scrollY;
      window.__check7Screen = () => {
        if (engine?.current() !== previous) engine.back();
        scrollTo({ top: y, behavior: "instant" });
      };
      if (screen?.hidden) engine.goTo(Number(screen.dataset.lgIndex));
      if (screen?.hidden) throw new Error("pin screen did not open");
      scrollTo({ top: 0, behavior: "instant" });
    })()`);
    await inPage(page, settleInPage, SETTLE_MS);
    const only = { n: el.n, pseudo: el.pseudo, parts: ["[data-lg-stick-wait]:not([data-lg-stick-fixed])"] };
    if (el.delayedPin) {
      const [waiting] = await inPage(page, measureInPage, { ...arg, only });
      if (!waiting || waiting.visible || waiting.css.display !== "none") return `${el.sel} must be hidden before pin activation`;
    }
    await page.evaluate('scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })');
    const fixed = '[data-lg-stick-active="bottom"][data-lg-stick-fixed="bottom"]:not([data-lg-stick-wait])';
    const match = parts ?? [fixed];
    await page.locator(`${selector}:is(${match.join(",")})`).waitFor({ state: "visible", timeout: SETTLE_MS });
    await inPage(page, settleInPage, SETTLE_MS);
    const props = [...arg.props, "position", "--lg-stick-offset", "--check7-safe-bottom"];
    const [pinned] = await inPage(page, measureInPage, { ...arg, props, only: { ...only, parts: match } });
    // A sticky class is present before the row gets to the top. Require the actual clamp.
    const sticky = parts && pinned?.css.position === "sticky" && await page.evaluate<boolean>(`(() => {
      const el = document.querySelector('${selector}'), rect = el.getBoundingClientRect();
      const top = rect.top + (rect.height - el.offsetHeight) / 2;
      return scrollY > 0 && Math.abs(top - parseFloat(getComputedStyle(el).top)) < 1;
    })()`);
    return pinned?.visible && !pinned.selfHidden && (pinned.css.position === "fixed" || sticky)
      ? pinned : `${el.sel} did not stay pinned after scrolling`;
  } catch (e) {
    return `could not activate the pin on ${el.sel}: ${(e as Error).message}`;
  } finally {
    await inPage(page, screenBackInPage, undefined);
  }
}

/** Space around and the move: an element inside another element of its role draws none of its own, for the element around
 *  it carries them (card 009). Drawn on both, they count twice. */
const AROUND = /^place\.(?:above|below|left|right|offset_x|offset_y)(?:@|$)/;

/** Compares one key on the elements it can show on: ok, or expected vs drawn in plain words. */
export function compare(role: string, key: string, check: Check, v: LookValue, els: readonly Measured[], c: Context,
  before: readonly Measured[], partLooks: LoadInput["partLooks"]): KeyResult {
  const saved = `${key} = ${show(v)}`;
  const what = check.props.join(" / ");
  if (!key.startsWith("state.") && (check.props[0] === "color" || what.startsWith("background")) && roleById(role)?.colourMarksPicked) {
    const picked = els.filter(el => el.picked);
    if (picked.length && picked.length === els.length)
      return { ok: false, message: `saved ${saved}, but all ${role} elements are picked` };
    if (!picked.length)
      return { ok: false, message: `saved ${saved}, but no ${role} element is picked after the save. This case needs at least one picked element.` };
    for (const el of picked) {
      const old = before.find(m => m.n === el.n && m.pseudo === el.pseudo);
      if (!old) return { ok: false, message: `The picked ${role} element has no before reading for ${what}.` };
      const want = drawnOf(check, old, v), drawn = drawnOf(check, el, v);
      if (drawn !== want) return { ok: false, message: `The picked ${role} element should keep ${what} "${want}", but draws "${drawn}" after saving ${saved}.` };
    }
    els = els.filter(el => !el.picked);
  }
  const prop = what === "--x29-above" ? "margin-top" : what === "--x29-below" ? "margin-bottom"
    : !check.markup && key.startsWith("box.corners.") ? "border-radius" : what;
  const partLevel: Record<string, string> = {};
  const inner = AROUND.test(key) ? els.filter(el => el.inside !== undefined) : [];
  if (inner.length) {
    const alone = inner.filter(el => !el.inside).length;
    if (alone) return { ok: false, message: `saved ${saved}, but ${alone} of ${inner.length} inner ${role} element(s) have no ${role} element around them, so the value is lost there` };
    // The visitor page holds pictures of later screens only: there none is visible without the look either.
    if (before.some(el => el.visible) && !els.some(el => !inner.includes(el) && el.visible)) return { ok: false, message: `saved ${saved}, but no ${role} element around the inner ones is visible` };
  }
  const rows = els.flatMap(el => {
    if (inner.includes(el)) return [{ el, want: prop === "translate" ? "none" : "0px", drawn: drawnOf(check, el, v) }];
    let want = check.want(v, el, c);
    if (want === undefined) return [];
    const id = `${el.n}${el.pseudo}`;
    const own = el.part ? partLooks?.get(el.part) : undefined;
    const inline = el.important?.[prop];
    const original = inline && before.find(m => m.n === el.n && m.pseudo === el.pseudo &&
      m.important?.[prop]?.part === inline.part && m.important[prop]?.writer === inline.writer);
    // A priority flag alone proves nothing. Recheck the same part's authored drawing across the save.
    let value = v;
    if (inline && original) {
      want = drawnOf(check, original, v);
      partLevel[id] = `inline ${inline.writer}`;
    } else if (own?.[key] !== undefined) {
      value = own[key];
      want = check.want(value, el, { ...c, look: { ...c.look, ...own } }) ?? want;
      partLevel[id] = `own part stores ${key} = ${show(value)}`;
    }
    return [{ el, want, drawn: drawnOf(check, el, value) }];
  });
  if (!rows.length) return { ok: false, message: `saved ${saved}, but no ${role} element here can show it` };
  const bad = rows.filter(r => differs(check, r.drawn, r.want));
  if (Object.keys(partLevel).length && !bad.length) {
    return { ok: true, message: `saved ${saved}: ${what} checked on ${rows.length} ${role} element(s) including part-level values`, partLevel };
  }
  if (!bad.length && rows[0]!.el.item !== undefined) {
    const items = rows.map(({ el, drawn }) => `[${el.item}] "${drawn}"`).join(", ");
    return { ok: true, message: `saved ${saved}: ${what} ${items}` };
  }
  if (!bad.length) return { ok: true, message: `saved ${saved}: ${what} is "${rows[0]!.drawn}" on ${rows.length} ${role} element(s)` };
  const first = bad.find(r => r.el.visible) ?? bad[0]!;
  return { ok: false, ...(Object.keys(partLevel).length && { partLevel }), message: `saved ${saved}, so ${what} should be "${first.want}", but the place draws ` +
    `${first.drawn.trim() ? `"${first.drawn}"` : "nothing"} on ${bad.length} of ${rows.length} ${role} element(s) ` +
    `(e.g. ${first.el.sel}${first.el.item === undefined ? "" : " item " + first.el.item}${first.el.visible ? "" : ", not on screen"})` };
}

/** Measure every declared target for the key, or for a state key the element put in that state. */
function elementsFor(key: string, m: Measures): Measured[] | string {
  const state = STATE_KEY.exec(key)?.[1] as StateName | undefined;
  if (state) {
    const el = (m.held !== undefined && HELD_KEY.test(key) ? m.held : m.state.get(state)) ?? "not measured";
    return typeof el === "string" ? el : !el.only || el.only.includes(key) ? [el] : [];
  }
  const targets = key === "place.layout" && m.layout ? m.layout : m.all;
  if (typeof targets === "string") return targets;
  return targets.filter(el => {
    if (el.only && !el.only.includes(key)) return false;
    if (key === "place.content_align" && el.role && frameDrawn(el.role, key)) return !!el.only;
    if (el.role && frameMarkup(el.role, key) && (el.role === "legal_text" || el.role === "info_card")) return !!el.only;
    if (el.role && indexedField(el.role, key)?.scope === "funnel") return el.item !== undefined;
    if (key === "box.fit") return Object.hasOwn(el.css, "object-fit");
    if (key === "box.overlay.height" || key === "box.overlay.stop") return !!el.only && el.pseudo === "::before";
    if (key === "box.backdrop_blur") return !!el.only;
    return true;
  });
}

/**
 * One load: baseline, sample choice, save + redraw + measure (once per save round: the spacing keys apart, roundOf). Every phase
 * key of the role gets a result; a refused save or a failed draw fails the keys of that save with its reason.
 */
export async function checkLoad({ page, role, draw, first, predecessor, partLooks, partNodes, partEntries, frame, exact }: LoadInput): Promise<LoadResult> {
  const { keys: phase, skipped } = phaseKeys(role);
  const keys = exact?.keys ?? phase;
  const markupKeys = keys.filter(key => checkOf(key)?.markup);
  const markupProps = markupKeys.flatMap(key => checkOf(key)!.props);
  const chart = role.id === "chart_drawing";
  if (chart) markupProps.push(...Object.values(CELL_EXPECT).flatMap(check => check.props));
  const rows = MAP_ROWS.filter(row => row.role === role.id && row.kind === "look");
  const bound = (key: string, v: LookValue, part?: string) =>
    rows.some(row => (!part || row.entry === part) && bindsMarkup(row, key, v));
  const states = PHASE_STATES.filter(name => !skipped.includes(name));
  const results = new Map<string, KeyResult>();
  const fail = (key: string, message: string) => {
    const previous = key === "place.variant" ? results.get(key) : undefined;
    results.set(key, { ok: false, message: previous?.ok === false ? previous.message + " / " + message : message });
  };
  const arg = measureArgs(role, [...new Set(keys.flatMap(key => checkOf(key)?.props ?? []))].filter(p => !markupProps.includes(p)));
  if (frameDrawn(role.id, "place.content_align")) {
    arg.elements.push({ part: "frame", selector: ".lg-frame-header .lg-header-inner", pseudo: "", only: ["place.content_align"], props: ["justify-content"] });
  }
  const variantPart = arg.elements.find(e => e.only?.includes("place.variant"))?.part;
  for (const key of markupKeys) {
    const field = indexedField(role.id, key), check = checkOf(key)!;
    if (frameMarkup(role.id, key) && (role.id === "legal_text" || role.id === "info_card")) {
      const selector = role.id === "legal_text" ? ".lg-frame-disclosure,.lg-frame-header-disclosure,.lg-frame-footer-disclosure"
        : ".lg-rd--banner[data-lg-rd-live] .lg-rd-box";
      arg.elements.push({ part: "frame", selector, pseudo: "", only: [key], props: [...check.props] });
    }
    if (field?.scope !== "funnel" || !check.frameItem) continue;
    const selector = key === "size.picture_step" && role.id === "brand_strip"
      ? ".lg-frame-brand-logos .lg-logo-strip-img" : check.frameItem;
    const items = [...itemMembers(frame, field.path)].map(({ index, item }) => ({ index, id: item.id }));
    arg.elements.push({ part: "frame", selector, pseudo: "", only: [key], props: [...check.props], items });
  }
  const frameItems = (key: string) => arg.elements.find(e => e.items && e.only?.includes(key))?.items;

  // H6. Only these writers put a stored part option inline with !important. Send just the
  // authored declarations to the page. An option such as pull_up alone has no data-lg-look.
  const spaces = new Map([["none", "0px"], ["xs", "var(--lg-space-xs)"], ["s", "var(--lg-space-sm)"],
    ["m", "var(--lg-space-md)"], ["l", "var(--lg-space-lg)"], ["xl", "var(--lg-space-xl)"]]);
  for (const [part, node] of partNodes ?? []) {
    const dyn = node.props?.dyn as { pull_up?: { step?: string }; spacing?: { space_above_below?: string };
      button_style?: { shadow?: string }; picture_radius_px?: number } | undefined;
    const step = dyn?.pull_up?.step, shadow = dyn?.button_style?.shadow;
    const space = spaces.get(dyn?.spacing?.space_above_below ?? "");
    const picture = node.type === "ImageBlock", radius = dyn?.picture_radius_px, fit = node.props?.image_fit;
    const media = picture && node.props?.source !== "auto_logo";
    const corners = node.design_overrides?.corners;
    if (!step && !space && !shadow && !picture) continue;
    const INLINE_PART_WRITERS = [
      ["dynamic/l3/options.ts:707 props.dyn.pull_up.step", "margin-block-start", "root",
        L3_CONTAINER_TYPES.some(t => t === node.type) && (step === "sm" || step === "md" || step === "lg") && `calc(-1 * var(--lg-space-${step}))`],
      ["dynamic/l3/options.ts:739 props.dyn.spacing.space_above_below", "margin-block", "space", space],
      // Only the length taken from data-lg-part-space (:139), never a neighbour reset or gutter adjustment.
      ["dynamic/l3/client/place.ts:185 props.dyn.spacing.space_above_below", "margin-top", "space", space],
      ["dynamic/l3/client/place.ts:185 props.dyn.spacing.space_above_below", "margin-bottom", "space", space],
      ["dynamic/r6-p04/index.ts:128 props.dyn.button_style.shadow", "box-shadow", "root",
        node.type === "ContinueButton" && (shadow === "soft" ? "0 3px 12px rgb(0 0 0 / 18%)" : shadow === "none" && "none")],
      ["components/presets.ts:5464 props.dyn.picture_radius_px", "border-radius", "media",
        media && isPictureRadius(radius) && px(radius)],
      ["components/presets.ts:5485 props.image_fit", "object-fit", "image", media && (fit === "cover" || fit === "contain") && fit],
      ["dynamic/r6-p05/picture-display.ts:42 design_overrides.corners", "border-radius", "root",
        picture && typeof radius !== "number" && (corners === "sharp" ? "0px" : corners === "rounded" ? "8px" : corners === "pill" && "20px")],
    ] as const;
    for (const [writer, name, target, value] of INLINE_PART_WRITERS) {
      if (value) ((arg.inline ??= {})[part] ??= []).push({ type: node.type, writer, name, target, value });
    }
  }

  await load(page, await draw(null), role.id);
  const bleedReference = role.id === "answer_picture" ? "--check7-media-inset" : "--check7-inline-size";
  const base = await measure(page, role, { ...arg, props: [...arg.props, bleedReference, ...markupProps] }, states, keys.includes("place.layout"));
  if (!base.all.length) {
    for (const key of keys) fail(key, `${key}: no ${role.id} element is drawn in this place`);
    return { results, elements: 0 };
  }
  // X34: an element the place draws in a phase state (a named step already on) shows that state's values over the base
  // ones, so there the state keys get a save of their own (as the keys LATER hides). Check the declared selectors
  // with the pointer at rest before switching to another drawing.
  const drawnInState = await inPage(page, inStateInPage, states.flatMap(name => {
    const patterns = statePatterns(role, name);
    return base.all.filter(m => !m.only || m.only.some(k => k.startsWith(`state.${name}.`)))
      .map(m => ({ n: m.n, parts: patterns.get(m.sel.slice(0, m.sel.length - m.pseudo.length)) ?? [] }));
  }));
  // Only the inline toast follows the answer group. Keep the fixed drawing for the other probes.
  const inline = keys.includes(AFTER_KEY) && arg.elements.some(e => e.selector.startsWith("[data-l2-toast"));
  let flow = base;
  if (inline) {
    await load(page, await draw(null, "inline"), role.id);
    flow = await measure(page, role, arg, [], false);
  }
  // Prefer pairs on the shown screen, keeping shape order. A requested predecessor must occur in the drawing.
  const neighbours = flow.all.filter(m => !m.only || m.only.includes(AFTER_KEY));
  const pairs = neighbours.filter(m => m.visible && m.after.length);
  const afterRole = ROLES.find(r => (predecessor === undefined || r.id === predecessor) &&
    (pairs.length ? pairs : neighbours).some(m => m.after.includes(r.id)))?.id ?? null;
  // X32: nothing drawn above any element here is a role's element: the value is saved after the role whose element
  // sits right before one without being drawn (an empty header region), and must change nothing.
  const unseen = afterRole === null && predecessor === undefined && !inline ? ROLES.find(r => neighbours.some(m => m.sib === r.id))?.id ?? null : null;
  const stored = (key: string) => (key === AFTER_KEY ? `place.above_after.${afterRole ?? unseen}` : key) + (exact?.suffix ?? "");
  const valid = (key: string, v: LookValue) => {
    const field = indexedField(role.id, key);
    if (field && !(typeof v === "object" && "items" in v)) return false;
    const scope = field?.scope ?? (frameMarkup(role.id, key) ? "funnel"
      : key === "box.bar_colour_mode" || (variantPart && key === "place.variant") ? "part" : "theme");
    return validateLook({ [role.id]: { [stored(key)]: v } }, scope).length === 0;
  };
  const candidates = (key: string, check: Check, part?: string, option?: string) => {
    if (option !== undefined) return valid(key, option) ? [option] : [];
    let choices = key === "place.variant" ? variants[role.id] ?? [] : samplesOf(key, check);
    if (key === "place.variant" && role.id === "frame_background") choices = ["brand_gradient", "flat"];
    if (key === "place.variant" && role.id === "back_button") choices = ["icon_text", "text"];
    const members = frameItems(key);
    if (members) {
      const target = members[1] ?? members[0], spec = LOOK_SHAPE.values[key];
      const values = typeof spec === "object" && (spec.enum_per_role?.[role.id] ?? spec.enum);
      choices = target && values ? values.map(value => ({ items: { [target.index]: value } })) : [];
    }
    const samples = [...(first?.[key] ?? []), ...choices].filter(v => valid(key, v));
    if (!check.markup) return samples;
    const mapped = samples.filter(v => bound(key, v, part));
    // Keep the save and the measurement even for a role with no binding. Report that gap below.
    return mapped.length ? mapped : samples;
  };

  // Samples, per save: every key's first valid sample, then per key the valid sample that differs from the baseline on
  // the most elements it can show on (the first such). A key whose every sample equals the baseline proves nothing.
  // place.above can never show beside place.above_after when every element of the role follows the same role (the
  // after value wins by design), so it gets the later save, where place.above_after is not set.
  // X29/X30: a gap is measured on the page as drawn, so the spacing keys get saves of their own, apart from sizes and
  // layout (which move what is around them) and from each other: place.above (+ above_after), place.below (it meets
  // the next element's place.above), the paddings (an element that draws nothing shows its padding in its gaps).
  // A top inset needs its own save too. An above_after margin would move that same edge.
  const separateAbove = arg.elements.some(e => e.fixedEdge === "top") ||
    (afterRole !== null && neighbours.every(m => m.after.includes(afterRole)));
  // Size beats scale, flex basis can resize a box, and the content alignment owns both a flex axis and text-align.
  // Keep them away from the ordinary sizes, layout, alignment and full borders. Bleed changes width and insets,
  // pinned spacing includes box sizing, and either visibility value can remove the whole box.
  const separate = [
    // A theme step replaces the explicit shadow, and an aspect ratio needs an unconstrained axis.
    ["box.shadow.step", "size.aspect_ratio", "box.border.sides", "text.scale", "size.box_sizing", "size.basis", "place.offset_x", "place.offset_y",
      "place.self", "place.content_align", "place.order"],
    ["box.overlay.height", "box.overlay.stop"],
    ["box.backdrop_blur"],
    // A row, margins and borders can shrink a nested width (including a generated grid child).
    ["size.width"],
    ...(["group_box", "info_card", "info_card_text", "chart_label"].includes(role.id) ? [["size.min_height"]] : []),
    ...(role.id === "list_icon" ? [["text.scale"]] : []),
    ["place.bleed"],
    ["state.stuck.above", "state.stuck.min_height", "state.stuck.pad_y", "state.stuck.left", "state.stuck.right",
      "state.stuck.below", "state.stuck.max_width"],
    ["box.visible"],
    // The frame writes these on the properties of size.min_height and size.max_width.
    ["size.row_height", "size.row_width"],
    ["state.no_step.visible"],
    ...markupKeys.map(key => [key]),
    ...keys.filter(key => checkOf(key)?.needs).map(key => [key]),
  ];
  const roundOf = (k: string): number => {
    const extra = separate.map(round => round.includes(k)).lastIndexOf(true);
    if (extra >= 0) return 6 + extra;
    return k === "place.above" && separateAbove ? 4 : k === "place.above" || k === AFTER_KEY ? 1
      : k === "place.below" ? 2 : k.startsWith("box.pad.") || LATER.has(k) ? 3
      : k.startsWith("state.open.") || k.startsWith("state.stuck.") || (drawnInState && k.startsWith("state.")) ? 5 : 0;
  };
  const rounds = Array.from({ length: 6 + separate.length }, (_, i) => keys.filter(k => roundOf(k) === i));
  // A state's border shows only on a border that is drawn: the state save keeps the border style (measured again there).
  if (rounds[5]!.some(k => STATE_KEY.exec(k)?.[2]?.startsWith("border_")) && keys.includes("box.border.style")) rounds[5]!.push("box.border.style");
  // The two chart kinds share a role, but their markup choices are disjoint. Measure each present
  // kind in its own save. Without a suitable chart the comparison must still run and fail.
  const onPart = (el: Measured, part: string) => role.elements.some(e => e.part === part && e.selector === el.sel);
  const parts = chart ? [BAR_PART, SCALE_PART].filter(part => base.all.some(el => onPart(el, part))) : [];
  const saves = rounds.flatMap((round): { round: string[]; part?: string; option?: string }[] => {
    // Exercise every in-page drawing. Finish with the default so it too must change a different drawing.
    if (variantPart && round.includes("place.variant")) {
      return [...(variants[role.id] ?? [])].reverse().map(option => ({ round, part: variantPart, option }));
    }
    if (!chart) return [{ round }];
    if (round.some(k => indexedField(role.id, k)?.scope === "part") || round.includes("box.bar_colour_mode")) return [{ round, part: BAR_PART }];
    if (!round.includes("place.variant") && !round.includes("place.segment_count")) return [{ round }];
    if (round.includes("place.segment_count")) round = [...round, ...Object.keys(CELL_EXPECT)];
    return (parts.length ? parts : [BAR_PART]).map(part => ({ round, part }));
  });
  let previousVariant: Measures | undefined;
  for (const { round, part, option } of saves) {
    const checkFor = (key: string) => (part ? CELL_EXPECT[key] : undefined) ?? checkOf(key);
    // Only Choice's panel has these layouts: Picture cards, Multi-select, Yes / No and Car have their own Look, with no "place.variant" row.
    const ownLayout = !!partEntries && role.id === "answer_card" && round.includes("place.variant");
    const hasLayout = (el: Measured) => !el.node || !partEntries!.has(el.node) ||
      rows.some(row => row.entry === partEntries!.get(el.node!) && row.look.includes("place.variant"));
    const targets = (m: Measures) => part ? { ...m, all: m.all.filter(el => onPart(el, part)) }
      : ownLayout ? { ...m, all: m.all.filter(hasLayout) } : m;
    const inFlow = inline && round.includes(AFTER_KEY);
    let original = targets(inFlow ? flow : base);
    const blind = new Map<string, string>();
    const look: Record<string, LookValue> = {};
    for (const key of round) {
      const check = checkFor(key);
      if (!check) { fail(key, "check7.ts has no expectation for this key"); continue; }
      if (key === AFTER_KEY && afterRole === null && unseen === null) { fail(key, `no element of a look role sits right before a ${role.id} element here, so it cannot show`); continue; }
      if (frameItems(key)?.length === 0) { fail(key, `no ${role.id} item for ${key} in the frame`); continue; }
      const samples = candidates(key, check, part, option);
      if (!samples.length) { fail(key, `validateLook refuses every sample (${option ?? check.samples.map(show).join(", ")})`); continue; }
      look[key] = samples[0]!;
    }
    // Keep fixed inputs in the look for scoring, saving and comparison, outside the observations.
    const observed = Object.keys(look);
    if (!observed.length) continue;
    // The two edges can be mutually exclusive. The sample and the redraw need the same visible target.
    const side = "place.above" in look ? "top" : "place.below" in look ? "bottom" : undefined;
    const edge = side && arg.elements.some(e => e.fixedEdge === side) ? side : undefined;
    // The row editor splits joined neighbours before sizing a slot. Compare the very same
    // standalone part on both drawings, retaining the count check and the separate row probe.
    const bleed = "place.bleed" in look && bleedReference === "--check7-inline-size";
    const ownRow = bleed && phase.includes("place.row");
    const unresolved = bleed && original.all.some(el => (!el.only || el.only.includes("place.bleed")) && pixels(el.css[bleedReference]) === undefined);
    const fold = observed.some(k => k.startsWith("state.open.")) && arg.elements.some(e => e.selector === "[data-lg-fold-body]");
    const special = option !== undefined ? "inpage" : "box.backdrop_blur" in look ? "backdrop"
      : "box.overlay.height" in look || "box.overlay.stop" in look ? "fade" : undefined;
    const activate = special ?? (ownLayout ? "choice" : fold ? "foldout" : ownRow ? "own"
      : edge && !original.all.some(el => el.inset?.edge === edge && el.visible) ? edge : undefined);
    const surface = special ?? role.id;
    const surfaceProps = special && observed.flatMap(key => checkFor(key)!.props);
    if (option !== undefined && previousVariant) original = previousVariant;
    else if (activate || unresolved) {
      try {
        await load(page, await draw(null, activate), surface);
        const baseline = surfaceProps ? { ...arg, props: surfaceProps }
          : bleed ? { ...arg, props: [...arg.props, bleedReference, "--check7-box-width"] } : arg;
        original = targets(await measure(page, role, baseline, fold ? states : [], false));
      } catch (e) {
        for (const key of observed) fail(key, `could not measure the ${key} baseline${option ? " for " + option : ""}: ${(e as Error).message}`);
        continue;
      }
    }
    const baseCss = new Map(original.all.map(m => [`${m.n}${m.pseudo}`, m.css]));
    for (const key of observed) {
      const check = checkFor(key)!;
      if (check.needs) Object.assign(look, check.needs);
      const els = elementsFor(key, original);
      if (typeof els === "string") continue;
      const score = (v: LookValue) => els.filter(el => {
        const want = check.want(v, el, { look: { ...look, [key]: v }, afterRole: AFTER_KEY in look ? afterRole : null, unseen, base: baseCss });
        return want !== undefined && differs(check, drawnOf(check, el, v), want);
      }).length;
      const samples = candidates(key, check, part, option);
      // A large safe area can clamp every ordinary sample to the default. Require a real change there too.
      if (edge) {
        const safe = Math.max(...els.map(el => el.inset?.edge === edge ? el.inset.safeArea : 0));
        const clear = Math.floor(safe) + 1;
        if (samples.every(v => Number(v) <= safe) && valid(key, clear)) samples.push(clear);
      }
      const scored = samples.map(v => ({ v, n: score(v) }));
      const best = scored.reduce((a, b) => b.n > a.n ? b : a);
      look[key] = best.v;
      if (best.n === 0 && els.length) blind.set(key, drawnOf(check, els[0]!, best.v));
    }
    const toSave = Object.fromEntries(Object.entries(look).map(([key, v]) => [stored(key), v]));
    if (chart && part) {
      // A segmented bar needs both mode and count. These companions are inputs, never observations.
      if ("place.segment_count" in look) toSave["place.variant"] = part === BAR_PART ? "segments" : "blocks";
      if (look["place.variant"] === "segments" || look["place.variant"] === "blocks") toSave["place.segment_count"] = 5;
      if ("box.bar_colour" in look) toSave["box.bar_colour_mode"] = "per_bar";
      if (look["box.bar_colour_mode"] === "per_bar") toSave["box.bar_colour"] = { items: { 0: "accent", 1: "error" } };
    }
    if ("box.border.sides" in look) Object.assign(toSave, SIDE_BORDER);
    // Base offsets deliberately reset at the phone breakpoint. Exercise the same coordinates at either width.
    for (const key of ["place.offset_x", "place.offset_y"]) if (key in look) toSave[key + LOOK_SHAPE.phone.suffix] = look[key]!;
    const verifyBox = bleed && look["place.bleed"] === true && (ownRow || unresolved || blind.has("place.bleed"));
    let drawn: Measures | string;
    try {
      await load(page, await draw(toSave, inFlow ? "inline" : activate), surface, toSave["box.visible"] === false);
      const savedStates = states.filter(name => observed.some(key => key.startsWith(`state.${name}.`)));
      const markupKey = markupKeys.find(key => observed.includes(key));
      const props = surfaceProps ?? (markupKey ? round.flatMap(k => checkFor(k)!.props)
        : verifyBox ? [...arg.props, bleedReference, "--check7-box-width"] : arg.props);
      // Keep measure's choice of picked element the same as on the baseline (X56).
      if (markupKey && savedStates.length && arg.props.includes(TICK_PROP)) props.push(TICK_PROP);
      drawn = targets(await measure(page, role, { ...arg, props }, savedStates, observed.includes("place.layout")));
      if (option !== undefined) previousVariant = drawn;
    } catch (e) { drawn = (e as Error).message; }
    const c: Context = { look, afterRole: AFTER_KEY in look ? afterRole : null, unseen, base: baseCss };
    for (const key of observed) {
      const v = look[key]!;
      const what = `${stored(key)} = ${show(v)}`;
      const els = typeof drawn === "string" ? drawn : elementsFor(key, drawn);
      const check = checkFor(key)!;
      const missing = check.markup && !bound(key, v, part) ? `no markup binding for ${role.id} ${what}. ` : "";
      if (typeof els === "string") { fail(key, `${missing}saved ${what}, but ${els}`); continue; }
      // A successful redraw cannot prove a change if the state was unreachable on the original page.
      const before = elementsFor(key, original);
      if (typeof before === "string") { fail(key, `${missing}saved ${what}, but on the baseline ${before}`); continue; }
      if (key === "box.visible" && v === false && frameDrawn(role.id, key) && !els.length) { // the frame leaves the element out
        if (before.some(el => el.visible)) results.set(key, { ok: true, message: `${what}: ${before.length} element(s) gone from the page` });
        else fail(key, `${what}: not visible without the look either, so the check proves nothing`);
        continue;
      }
      const members = frameItems(key);
      if (members && (before.length !== members.length || !members.every(m => before.some(el => el.item === m.index)) ||
        before.some((el, i) => el.item !== els[i]?.item || !drawnOf(check, el, v) || !drawnOf(check, els[i]!, v)))) {
        fail(key, `${missing}${what}: missing, moved or hidden ${role.id} item on the baseline or redraw`);
        continue;
      }
      if (key === "place.layout" && before.some(pin => pin.delayedPin && !els.some(el => el.delayedPin && el.n === pin.n && el.sel === pin.sel))) {
        fail(key, `saved ${what}, but a delayed pin is missing from the redraw`);
        continue;
      }
      const previous = inFlow ? afterRole : exact && predecessor;
      if (previous) {
        const follows = (el: Measured) => el.visible && el.after.includes(previous);
        if (!before.some(follows) || !els.some(follows)) {
          fail(key, `${what}: no visible ${role.id} after ${previous} on both drawings`);
          continue;
        }
      }
      if (edge && !before.some(old => old.visible && old.inset?.edge === edge &&
        els.some(el => el.visible && el.inset?.edge === edge && el.n === old.n && el.sel === old.sel))) {
        fail(key, `${what}: no visible fixed ${edge} element on both drawings`);
        continue;
      }
      if (special && (!before.length || !els.length || [...before, ...els].some(el => !el.visible))) {
        const target = part ?? (special === "fade" ? "fade ::before" : "popup backdrop");
        fail(key, `${missing}${what}: missing or hidden ${target} on the baseline or redraw`);
        continue;
      }
      if (exact?.inactive) {
        // A desktop-only save must leave the phone drawing alone, and conversely.
        const same = els.length === before.length && before.some(el => check.want(v, el, c) !== undefined) &&
          els.every((el, i) => {
            const old = before[i]!;
            return el.n === old.n && el.sel === old.sel && el.visible === old.visible &&
              !differs(check, drawnOf(check, el, v), drawnOf(check, old, v));
          });
        if (missing || !same || blind.has(key)) fail(key, `${missing}${what}: changed, missing or inconclusive outside the breakpoint`);
        else results.set(key, { ok: true, message: `${what}: unchanged outside the breakpoint on ${els.length} element(s)` });
        continue;
      }
      const asked = (list: typeof els) => role.id !== "input" || (key !== "place.above" && key !== "place.below") ? list
        : list.map(el => ({ ...el, css: Object.fromEntries(Object.entries(el.css)
          .map(([p, value]) => [p, el.css[p.replace("--x29-", "--x29-question-")] ?? value])) }));
      const result = compare(role.id, stored(key), check, v, asked(els), c, asked(before), option === undefined ? partLooks : undefined);
      if (missing) { fail(key, missing + result.message); continue; }
      if (option !== undefined && !result.ok) { fail(key, result.message); continue; }
      // A second option, chart kind or state drawing cannot erase an earlier failure on this key.
      if (results.get(key)?.ok === false) continue;
      // A missing target cannot be a successful bleed, even when the others span the full width.
      const compareBefore = members || part || special || key === "place.bleed" || key === "box.fit";
      if (compareBefore && els.length !== before.length) {
        fail(key, `saved ${what}, but the place draws ${els.length} ${part ?? role.id} element(s) instead of ${before.length}`);
        continue;
      }
      if (verifyBox && key === "place.bleed") {
        // A naturally full-width box can already have zero padding. Require its own visible
        // rectangle to span the independently measured content box (or viewport) in both cases.
        const bad = els.find((el, i) => {
          const ref = pixels(before[i]!.css[bleedReference]);
          return !ref || ref <= 0 || el.n !== before[i]!.n || el.sel !== before[i]!.sel ||
            pixels(el.css[bleedReference]) !== ref || pixels(el.css["--check7-box-width"]) !== ref;
        });
        if (bad) fail(key, `${what}: ${bad.sel} box is ${bad.css["--check7-box-width"] || "missing"}, expected ${bad.css[bleedReference]}`);
        else results.set(key, result);
        continue;
      }
      if (compareBefore && els.length && els.every((el, i) => drawnOf(check, el, v) === drawnOf(check, before[i]!, v))) {
        fail(key, result.message + ". Unchanged from the drawing without the look, so the check proves nothing");
        continue;
      }
      const same = blind.get(key);
      results.set(key, result.ok && same !== undefined
        ? { ...result, ok: false, message: `saved ${what}, but every sample equals what the place draws without the look ("${same}"), so the check proves nothing` }
        : result);
    }
  }
  for (const key of keys) if (!results.has(key)) fail(key, "not measured");
  return { results, elements: base.all.length };
}
