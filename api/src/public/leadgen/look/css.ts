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
// scope); a `pseudo` is written last (<selector><state suffix><pseudo>, also in sibling, state and desktop rules); a
// `within` element is written `:where(<container element>) <selector>` once per container element, so at the same
// level it beats a plain role on the same element by shape order alone, and any part rule beats it; an ancestor-state
// part (no "&") is written as given, the part tag on its first compound or in front. Every value is checked with
// validateLook first; a failing value is skipped, nothing throws.
// Choices the interface leaves open: box.fill.type "solid" writes nothing of its own (no background-image:none, so a
// design's built-in background images such as the dropdown chevron stay); a gradient's missing colour is
// transparent and its missing angle 180deg; box.overlay.* has no CSS without new markup, so it is written as the custom
// properties --lg-look-overlay-colour / --lg-look-overlay-direction (no runtime yet); state time_ms / curve are the
// transition-duration / transition-timing-function longhands (the built-in transition property list stays);
// text.decoration is text-decoration-line; place.align is align-items; motion values are custom properties with
// their CSS unit (px, ms). Pure: no I/O; runs in the Worker, the editor and tests.
import { funnelColourCss, isFunnelColour } from "../designs/colour";
import { THEME_RECORD_FONT_STACKS, isThemeRecordFontName } from "../designs/theme";
import { ROLES, THEME_ONLY_PARTS, endsWithSelector, splitSelectorList, type RoleDef } from "./roles";
import {
  CUSTOM_STYLING, LOOK_ROLES, LOOK_SHAPE, STATE_NAMES, parseLookKey, validateLook,
  type LookValue, type Looks, type RoleId,
} from "./shape";

export interface LookCssOptions {
  /** `[data-lg-look="<id>"]` (lookAttrs): the rules apply only inside / on that part. Absent = theme scope. */
  partScope?: string;
  /** The role registry; default the shipped one (look/roles/index.ts). Tests pass synthetic roles. */
  roles?: readonly RoleDef[];
}
export interface LookBreakpoints { desktopMin: string }

export type LookCssDecl = readonly [property: string, value: string];
type Decl = LookCssDecl;
export interface LookCssContext {
  role: RoleId;
  /** The key is stored in this pass (base keys, or the @desktop twins without their suffix). */
  has(key: string): boolean;
  /** The key's value in this pass; in the desktop pass a key without a twin falls back to its base value (so a
   *  desktop rule that rewrites a whole property — gradient, shadow, corners — keeps the parts set for mobile). */
  get(key: string): LookValue | undefined;
}
type Ctx = LookCssContext;
/** One writer: called when any of its keys is stored in the pass. */
export interface LookCssEntry { keys: readonly string[]; write(c: LookCssContext): LookCssDecl[] }
type Entry = LookCssEntry;

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const DESKTOP_MIN = /^\d+(?:\.\d+)?(?:px|em|rem)$/;
const AFTER = "place.above_after.";
const AFTER_KEY = "place.above_after.<role>";

const px = (v: LookValue | undefined) => `${Number(v ?? 0)}px`;
/** Colour: a theme colour role → var(--lg-dyn-role-<role>) and an own_RRGGBB pick → #RRGGBB (designs/colour.ts
 *  funnelColourCss), a hex colour as given. */
const colour = (v: LookValue | undefined, missing = "currentColor") =>
  typeof v !== "string" ? missing : isFunnelColour(v) ? funnelColourCss(v) : v;
const curve = (v: LookValue) => Array.isArray(v) ? `cubic-bezier(${v.join(",")})` : String(v);
const font = (v: LookValue) => isThemeRecordFontName(v) ? THEME_RECORD_FONT_STACKS[v] : "inherit";
const one = (key: string, property: string, css: (v: LookValue) => string): Entry =>
  ({ keys: [key], write: c => [[property, css(c.get(key)!)]] });
const pick = (table: Readonly<Record<string, string>>) => (v: LookValue) => table[String(v)] ?? String(v);
/** A custom property only for these roles (CR-S3-1: chart colours as --lg-dyn-visuals-*, in the same rule). */
const visual = (c: Ctx, role: RoleId, name: string, value: string): Decl[] => c.role === role ? [[name, value]] : [];

const CORNERS = [
  ["box.corners.tl", "border-top-left-radius"], ["box.corners.tr", "border-top-right-radius"],
  ["box.corners.br", "border-bottom-right-radius"], ["box.corners.bl", "border-bottom-left-radius"],
] as const;
const SHADOW = ["box.shadow.x", "box.shadow.y", "box.shadow.blur", "box.shadow.spread", "box.shadow.colour"] as const;

/** @internal THE value → CSS table, in shape order. `values` covers every shape `values` key (place.above_after.<role>
 *  is drawn as its own sibling rule), `states` every state value (key state.<name>.<value>), `motion` every motion
 *  value (custom property --lg-look-motion-<phase>-<value>). The L1 test enumerates the shape against it. */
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
          const fill = colour(c.get("box.fill.colour"));
          out.push(["background-color", fill], ...visual(c, "chart_drawing", "--lg-dyn-visuals-fill", fill));
        }
        if (c.get("box.fill.type") === "gradient") {
          out.push(["background-image", `linear-gradient(${Number(c.get("box.fill.angle") ?? 180)}deg, `
            + `${colour(c.get("box.fill.colour"), "transparent")}, ${colour(c.get("box.fill.colour2"), "transparent")})`]);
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
        const line = colour(c.get("box.border.colour"));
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
        const out: Decl[] = all ? [["border-radius", px(c.get("box.corners.all"))]] : [];
        for (const [key, property] of CORNERS) {
          if (c.has(key) || (all && c.get(key) !== undefined)) out.push([property, px(c.get(key))]);
        }
        return out;
      },
    },
    {
      // One box-shadow; a missing part is 0 (offsets, blur, spread) or currentColor (colour).
      keys: SHADOW,
      write: c => [["box-shadow", `${SHADOW.slice(0, 4).map(k => px(c.get(k))).join(" ")} ${colour(c.get("box.shadow.colour"))}`]],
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
        const ink = colour(c.get("text.colour"));
        return [["color", ink], ...visual(c, "chart_label", "--lg-dyn-visuals-labels", ink)];
      },
    },
    one("text.letter_spacing", "letter-spacing", px),
    // "<n>px" as given, "<n>x" (times the text size) → unitless <n>
    one("text.line_height", "line-height", v => String(v).replace(/^(-?[\d.]+)x$/, "$1")),
    one("text.case", "text-transform", pick({ none: "none", upper: "uppercase", lower: "lowercase", title: "capitalize" })),
    one("text.italic", "font-style", v => v === true ? "italic" : "normal"),
    one("text.decoration", "text-decoration-line", pick({ none: "none", underline: "underline", strike: "line-through" })),
    one("text.align", "text-align", String),
    one("size.width", "width", v => v === "fill" ? "100%" : String(v)),
    {
      // A max-height beats any height: the design caps the answer picture (default-funnel `.lg-card-img`
      // max-height:32px), so a saved px height lifts the cap there ("auto" keeps the design's cap).
      keys: ["size.height"],
      write: c => {
        const height = String(c.get("size.height"));
        return [["height", height], ...(c.role === "answer_picture" && height !== "auto" ? [["max-height", "none"] as const] : [])];
      },
    },
    one("size.min_height", "min-height", px),
    one("size.max_width", "max-width", px),
    one("place.above", "margin-top", px),
    one("place.below", "margin-bottom", px),
    one("place.left", "margin-left", px),
    one("place.right", "margin-right", px),
    one("place.align", "align-items", String),
    one("place.gap", "gap", px),
    {
      keys: ["place.layout"],
      write: c => {
        const layout = c.get("place.layout");
        return layout === "grid" ? [["display", "grid"]] : [["display", "flex"], ["flex-direction", layout === "row" ? "row" : "column"]];
      },
    },
    one("place.columns", "grid-template-columns", v => `repeat(${Number(v)},minmax(0,1fr))`),
    // Drawn as `<scope> <element of r> + <element>{margin-top}` (sibling rule), never in the element's own rule.
    one(AFTER_KEY, "margin-top", px),
  ],
  states: {
    fill: v => [["background-color", colour(v)]],
    border_colour: v => [["border-color", colour(v)]],
    border_width: v => [["border-width", px(v)]],
    shadow: v => [["box-shadow", isObj(v)
      ? `${px(v.x as number)} ${px(v.y as number)} ${px(v.blur as number)} ${px(v.spread as number)} ${colour(v.colour as LookValue)}`
      : "none"]],
    text_colour: v => [["color", colour(v)]],
    opacity: v => [["opacity", String(v)]],
    scale: v => [["transform", `scale(${Number(v)})`]],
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
interface El { sel: string; pseudo: string; container?: string }

/** The role's elements drawn at this scope: "frame" / "page" elements only without a part scope; a `within` element
 *  once per element of its container role (none when the container has none; a pseudo-element holds nothing). */
function drawnElements(def: RoleDef, registry: ReadonlyMap<string, RoleDef>, partScope: string | undefined): El[] {
  return (def.elements ?? []).flatMap((e): El[] => {
    if (partScope && THEME_ONLY_PARTS.has(e.part)) return [];
    const pseudo = e.pseudo === "::before" || e.pseudo === "::after" ? e.pseudo : "";
    if (e.within === undefined) return [{ sel: e.selector, pseudo }];
    return (registry.get(e.within)?.elements ?? []).filter(c => !c.pseudo)
      .map(c => ({ sel: e.selector, pseudo, container: c.selector }));
  });
}
/** The element itself, `tag` on its part root: the container when there is one (`:where(<container>)<tag> <sel>`), else
 *  the element's first compound. */
function self(el: El, tag = ""): string {
  if (el.container !== undefined) return `:where(${el.container})${tag} ${el.sel}`;
  const end = firstCompoundEnd(el.sel);
  return el.sel.slice(0, end) + tag + el.sel.slice(end);
}
/** The selectors of `el`, each starting with the scope and ending with its pseudo-element; `wrap` puts the element in
 *  context (a state pattern part with "&"). Theme scope: one selector; part scope: two — the tagged part root is the
 *  element's own root compound, or the tagged root is an ancestor. */
function forms(scope: string, el: El, partScope: string | undefined, wrap = (s: string) => s): string[] {
  const out = partScope ? [wrap(self(el, partScope)), `${partScope} ${wrap(self(el))}`] : [wrap(self(el))];
  return out.map(sel => scoped(scope, sel) + el.pseudo);
}
/** `el` right after an element `prev` (place.above_after), written on the element itself (`<el>:is(<prev> + *)`): a
 *  `<prev> + <el>` join never matches when either selector names its parent (`.lg-card-grid > .lg-card`). */
const sibling = (scope: string, el: El, prev: string, partScope: string | undefined): string[] =>
  forms(scope, { ...el, sel: `${el.sel}:is(${prev} + *)` }, partScope);
/** One part of a state pattern for `el`: with "&" the element in its place; without "&" a complete ancestor-state
 *  selector for the element it ends with (the tag on its first compound, or in front); [] for another element. */
const stateForms = (scope: string, el: El, part: string, partScope: string | undefined): string[] =>
  part.includes("&") ? forms(scope, el, partScope, s => part.replaceAll("&", s))
    : endsWithSelector(part, el.sel) ? forms(scope, { sel: part, pseudo: el.pseudo }, partScope) : [];

// `display` (place.layout) is the one declaration without !important, on elements that are not [hidden]: the hidden
// attribute and a script's inline display:none must keep hiding a laid-out element (~72 such places in public/leadgen).
// :not([hidden]) goes before a trailing pseudo-element (nothing is ever written after one). Repeated selectors once.
const PSEUDO_END = /(::before|::after)?$/;
const rule = (list: readonly string[], decls: readonly Decl[]) => {
  const selectors = [...new Set(list)];
  const rest = decls.filter(([p]) => p !== "display");
  const display = decls.find(([p]) => p === "display");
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
 * place.above_after sibling rules, one rule per state (each part of the role's state pattern: "&" = each element
 * selector, or a complete ancestor-state selector), the
 * motion custom properties; every @desktop key the same way inside ONE trailing `@container lg-page (min-width:
 * <desktopMin>){…}` block after `body:has(<scope>){container:lg-page / inline-size}`. Every declaration is !important. "" when
 * nothing is drawable (empty, only custom_styling, roles without elements, every value
 * invalid). Never throws.
 */
export function lookCss(scope: string, looks: Looks, breakpoints: LookBreakpoints, opts: LookCssOptions = {}): string {
  if (!isObj(looks)) return "";
  const registry = new Map((opts.roles ?? ROLES).map(def => [def.id, def]));
  const where = opts.partScope ? "part" : "theme";
  const mobile: string[] = [];
  const desktop: string[] = [];
  for (const role of LOOK_ROLES) {
    const values = Object.hasOwn(looks, role) ? looks[role] : undefined;
    const def = registry.get(role);
    if (!isObj(values) || !def?.elements?.length) continue;
    const bad = new Set(validateLook({ [role]: values }, where).map(issue => issue.path));
    const base = new Map<string, LookValue>();
    const twins = new Map<string, LookValue>();
    for (const [key, value] of Object.entries(values)) {
      const info = bad.has(`${role}.${key}`) ? null : parseLookKey(key);
      if (info) (info.desktop ? twins : base).set(info.base, value);
    }
    roleRules(mobile, scope, def, registry, opts.partScope, { role, has: k => base.has(k), get: k => base.get(k) });
    roleRules(desktop, scope, def, registry, opts.partScope,
      { role, has: k => twins.has(k), get: k => twins.has(k) ? twins.get(k) : base.get(k) });
  }
  const min = breakpoints?.desktopMin;
  if (!desktop.length || typeof min !== "string" || !DESKTOP_MIN.test(min)) return mobile.join("");
  // The desktop block needs an lg-page container: the body around the scope root becomes one (only when a desktop key
  // is drawn), so the root itself (the page role) can answer the query too. Checked in Chromium 147: a container keeps
  // position:fixed (pinned bars, pop-ups) on the viewport and is no containing block for absolute children.
  const container = scope ? rule([`body:has(${scope})`], [["container", "lg-page / inline-size"]]) : "";
  return `${mobile.join("")}${container}@container lg-page (min-width: ${min}){${desktop.join("")}}`;
}

/** One role's rules for one pass (base or desktop), appended to `out`. */
function roleRules(out: string[], scope: string, def: RoleDef, registry: ReadonlyMap<string, RoleDef>,
  partScope: string | undefined, c: Ctx): void {
  const els = drawnElements(def, registry, partScope);
  if (!els.length) return;
  const baseDecls = BASE_ENTRIES.flatMap(e => e.keys.some(k => c.has(k)) ? e.write(c) : []);
  if (baseDecls.length) for (const el of els) out.push(rule(forms(scope, el, partScope), baseDecls));
  for (const before of LOOK_ROLES) {
    const key = AFTER + before;
    if (!c.has(key)) continue;
    const decls = AFTER_ENTRY.write({ ...c, get: () => c.get(key) });
    const prevs = (registry.get(before)?.elements ?? []).filter(p => !p.pseudo);
    for (const el of els) for (const prev of prevs) out.push(rule(sibling(scope, el, prev.selector, partScope), decls));
  }
  for (const name of STATE_NAMES) {
    const parts = splitSelectorList(def.states?.[name] ?? "");
    const decls = parts.length ? STATE_ENTRIES.flatMap(([value, write]) => {
      const key = `state.${name}.${value}`;
      return c.has(key) ? write(c.get(key)!) : [];
    }) : [];
    const selectors = els.flatMap(el => parts.flatMap(p => stateForms(scope, el, p, partScope)));
    if (decls.length && selectors.length) out.push(rule(selectors, decls));
  }
  const motion = PHASES.flatMap(phase => MOTION_ENTRIES.flatMap(([value, css]): Decl[] => {
    const key = `motion.${phase}.${value}`;
    return c.has(key) ? [[`--lg-look-motion-${phase}-${value}`, css(c.get(key)!)]] : [];
  }));
  if (motion.length) out.push(rule(els.flatMap(el => forms(scope, el, partScope)), motion));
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
const PROBE_BREAKPOINTS: LookBreakpoints = { desktopMin: "1px" };

/** The part-scope tag of a section component node: {} when it has no look or nothing in it is drawable (bytes
 *  unchanged); else { "data-lg-look": <12-hex hash of node.look's canonical JSON> } — the same look gives the same id in
 *  every place, so two parts with the same look share rules safely. */
export function lookAttrs(node: { look?: Looks }, opts: Pick<LookCssOptions, "roles"> = {}): Record<string, string> {
  const look = isObj(node) ? node.look : undefined;
  if (!isObj(look)) return {};
  const id = lookId(look);
  return lookCss("", look, PROBE_BREAKPOINTS, { partScope: partScopeOf(id), roles: opts.roles }) ? { "data-lg-look": id } : {};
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

/** The saved theme's looks overlaid by the funnel's own, per role and key: the funnel's value wins (owner ruling D9),
 *  custom_styling included. Inputs are not changed. */
export function mergeThemeLooks(saved?: Looks, funnel?: Looks): Looks {
  const out: Record<string, unknown> = {};
  for (const level of [saved, funnel]) {
    if (!isObj(level)) continue;
    for (const [role, values] of Object.entries(level)) {
      if (role === "__proto__") continue;
      if (role === CUSTOM_STYLING) { if (typeof values === "string") out[role] = values; continue; }
      if (isObj(values)) out[role] = { ...(isObj(out[role]) ? out[role] : {}), ...values };
    }
  }
  return out as Looks;
}

/** The theme look sheet of a place: the saved theme's looks overlaid by the funnel's own (mergeThemeLooks), drawn. */
export function themeLookSheet(scope: string, looks: { saved?: Looks; funnel?: Looks } | undefined,
  breakpoints: LookBreakpoints, opts: Pick<LookCssOptions, "roles"> = {}): string {
  return lookCss(scope, mergeThemeLooks(looks?.saved, looks?.funnel), breakpoints, { roles: opts.roles });
}

/** The part look sheet of a place: for every component node (children walked too) whose look is drawable, its rules
 *  under its [data-lg-look] tag, each id once, in document order. `nodes` = a node list (or one node). */
export function partLookSheet(scope: string, nodes: unknown, breakpoints: LookBreakpoints,
  opts: Pick<LookCssOptions, "roles"> = {}): string {
  const seen = new Set<string>();
  let css = "";
  const stack: unknown[] = Array.isArray(nodes) ? [...nodes].reverse() : [nodes];
  while (stack.length) {
    const node = stack.pop();
    if (!isObj(node)) continue;
    const id = lookAttrs(node as { look?: Looks }, opts)["data-lg-look"];
    if (id !== undefined && !seen.has(id)) {
      seen.add(id);
      css += lookCss(scope, node.look as Looks, breakpoints, { partScope: partScopeOf(id), roles: opts.roles });
    }
    if (Array.isArray(node.children)) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return css;
}
