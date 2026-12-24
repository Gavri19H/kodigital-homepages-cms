// The role registry (draw-api v1 §4 declareElements, §5). Owner: "the sections are, in the CMS logic, a designless
// card, and the theme define the design language" — a role is a designless element (answer card, headline…); its file
// only says where the element is drawn (one selector per part type) and how its states are reached. The look values
// themselves live in the shape (shape.ts). One file per role: look/roles/<role>.ts, listed in look/roles/index.ts.
// Element model v1 (draw-api §5, CR-S4-1, CR-S4-2, CR-S5-2): an element names its own place — a part type, "frame"
// or "page" (theme scope only) — so one role may mix them; it may be drawn on a ::before / ::after (written last) and
// only inside a container role (`within`). A state pattern part either uses "&" or is a complete ancestor-state
// selector ending with the element's own selector. Pure: no I/O; runs in the Worker and in tests.
import { ROLE_FILES } from "./roles/index";
import { LOOK_ROLES, STATE_NAMES, type RoleId, type StateName } from "./shape";

export type RoleOwner = "S2" | "S3" | "S4" | "S5";

/** Element places that belong to no part: a frame region, or a page-level surface (pop-up host, answer toast). Theme
 *  scope only: never written with [data-lg-look] (lookCss skips them in part scope). declareElements("frame" | "page")
 *  returns them, as the frame hook (S5, S9) reads them. */
export const THEME_ONLY_PARTS: ReadonlySet<string> = new Set(["frame", "page"]);

export interface RoleElement {
  /** Catalogue entry id of the part type that draws the element (e.g. "part-choice"), or "frame" (a frame region), or
   *  "page" (a page-level surface of no part and no frame region). "frame" / "page" elements are theme scope only. */
  part: string;
  /** One CSS selector (not a comma list, no pseudo-element: add one element per selector). Theme scope prefixes it
   *  with the place's scope root, part scope with [data-lg-look="<id>"]. */
  selector: string;
  /** Drawn on this pseudo-element, written LAST: <selector><state suffix><pseudo>. */
  pseudo?: "::before" | "::after";
  /** Only inside this container role's elements: written `:where(<container element>) <selector>` (the container
   *  adds no specificity). A shape role other than the role itself. */
  within?: RoleId;
  /** X56: where a stored state.<state>.tick draws: this relative selector, written right after the element in that
   *  state, names the element whose ::after shows the tick (its ::before is a Pill label's left end). */
  tick?: string;
  /** R-k (fix1e): the row-based container (grid, or flex in any direction or wrap) whose direct children are this
   *  element. place.above_after.<this role> is then drawn as that container's row-gap, and place.above_after.<another
   *  role> on the container, never on one item: items of a row keep one top. Absent: drawn on the element (block flow). */
  list?: string;
  /** Draw only these look keys on this element. Omit for the full role. */
  only?: string[];
  sizedItem?: "shrink" | "share" | "pair";
  /** Sibling selector for decorations preceding the first in-flow child. Used only for its parent's top padding. */
  outOfFlowBefore?: string;
  inner?: boolean;
  ownLayout?: boolean;
  fixedEdge?: "bottom" | "top";
}

export interface RoleDef {
  id: RoleId;
  /** Plain-English name the editor shows ("Answer card"). */
  label: string;
  owner: RoleOwner;
  elements: RoleElement[];
  /** Elements only a part's own look draws on (PART_ROLES). A theme's or a funnel's look leaves them as they are: pages that
   *  store one were made without them. */
  partElements?: RoleElement[];
  /** Selector per state, a comma list; each part either uses "&" (= the element selector, e.g.
   *  '&.lg-selected, &[aria-checked="true"]') or is a complete ancestor-state selector that ends with the element's
   *  own selector (e.g. ".lg-card.lg-selected .lg-check-badge"). */
  states?: Partial<Record<StateName, string>>;
  /** Fill and text colour are the picked element's only mark: a set colour draws on the others, and the picked one keeps
   *  its usual look until its own state is set (S0 3281). Answer cards need none: their border and bold text stay. */
  colourMarksPicked?: boolean;
}

/** One element a part type draws, with its state selectors resolved ("&" replaced by the element selector; an
 *  ancestor-state part kept for the element it ends with). */
export interface DeclaredElement {
  role: RoleId;
  selector: string;
  states?: Partial<Record<StateName, string>>;
  pseudo?: RoleElement["pseudo"];
  within?: RoleId;
}

/** @internal `list` split at top-level commas (outside (), [] and quotes), trimmed, empty parts dropped. */
export function splitSelectorList(list: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", from = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i]!;
    if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = ""; continue; }
    if (ch === "\\") i++;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) { out.push(list.slice(from, i)); from = i + 1; }
  }
  out.push(list.slice(from));
  return out.map(part => part.trim()).filter(Boolean);
}

/** @internal An ancestor-state pattern part (no "&") styles `selector` when it ends with it as its last complex part
 *  (the selector itself, or after a space or combinator). */
export function endsWithSelector(pattern: string, selector: string): boolean {
  if (!selector || !pattern.endsWith(selector)) return false;
  const before = pattern.length - selector.length - 1;
  return before < 0 || /[\s>+~]/.test(pattern[before]!);
}

export interface RoleRegistry {
  roles: readonly RoleDef[];
  roleById(id: string): RoleDef | undefined;
  declareElements(partType: string): DeclaredElement[];
  roleSelectors(id: string): string[];
}

/** @internal The registry over given role files, checked against the given role list (the shape's by default):
 *  ids unique, every file's id a shape role, every shape role a file, state names known, no pseudo-element inside a
 *  selector (use `pseudo`), `within` a shape role other than the role itself, and every ancestor-state part (no "&")
 *  ending with one of the role's element selectors. Throws a plain-English error naming the problem. The shipped registry below uses roles/index.ts; the L1 test builds bad ones to prove the checks. */
export function roleRegistry(defs: readonly RoleDef[], shapeRoles: readonly RoleId[] = LOOK_ROLES): RoleRegistry {
  const byId = new Map<string, RoleDef>();
  const known = new Set(shapeRoles);
  const states: ReadonlySet<string> = new Set(STATE_NAMES);
  for (const def of defs) {
    if (byId.has(def.id)) throw new Error(`Look roles: "${def.id}" is defined twice; each role has exactly one file.`);
    if (!known.has(def.id)) {
      throw new Error(`Look roles: "${def.id}" is not a role of the look shape (shape.v1.json roles); add it there first.`);
    }
    const unknownState = Object.keys(def.states ?? {}).find(s => !states.has(s));
    if (unknownState !== undefined) {
      throw new Error(`Look roles: "${def.id}" has a state "${unknownState}"; states are ${STATE_NAMES.join(", ")}.`);
    }
    for (const el of def.elements) {
      if (el.selector.includes("::")) {
        throw new Error(`Look roles: "${def.id}" has the element "${el.selector}" with a pseudo-element in its selector; write the selector without it and set pseudo: "::before" or "::after".`);
      }
      if (el.within !== undefined && (el.within === def.id || !known.has(el.within))) {
        throw new Error(el.within === def.id
          ? `Look roles: "${def.id}" has an element inside itself (within "${def.id}"); within must name another role.`
          : `Look roles: "${def.id}" has an element within "${el.within}", which is not a role of the look shape.`);
      }
    }
    for (const [name, pattern] of Object.entries(def.states ?? {})) {
      for (const part of splitSelectorList(pattern ?? "")) {
        if (part.includes("&") || def.elements.some(el => endsWithSelector(part, el.selector))) continue;
        throw new Error(`Look roles: "${def.id}" state "${name}" has the part "${part}" without "&" that does not end with one of the role's element selectors; an ancestor state must end with the element it styles.`);
      }
    }
    byId.set(def.id, def);
  }
  const missing = shapeRoles.filter(id => !byId.has(id));
  if (missing.length) {
    throw new Error(`Look roles: no role file for ${missing.map(id => `"${id}"`).join(", ")}; add look/roles/<role>.ts and list it in look/roles/index.ts.`);
  }

  const resolveStates = (selector: string, raw: RoleDef["states"]): DeclaredElement["states"] => {
    if (!raw) return undefined;
    const out: Partial<Record<StateName, string>> = {};
    for (const [name, pattern] of Object.entries(raw) as [StateName, string][]) {
      const parts = splitSelectorList(pattern).flatMap(p => p.includes("&") ? [p.replaceAll("&", selector)]
        : endsWithSelector(p, selector) ? [p] : []);
      if (parts.length) out[name] = parts.join(", ");
    }
    return Object.keys(out).length ? out : undefined;
  };

  return {
    roles: defs,
    roleById: id => byId.get(id),
    declareElements(partType) {
      const out: DeclaredElement[] = [];
      for (const def of defs) {
        for (const el of def.elements) {
          if (el.part !== partType) continue;
          const states = resolveStates(el.selector, def.states);
          out.push({ role: def.id, selector: el.selector, ...(states && { states }),
            ...(el.pseudo && { pseudo: el.pseudo }), ...(el.within && { within: el.within }) });
        }
      }
      return out;
    },
    roleSelectors: id => byId.get(id)?.elements.map(el => el.selector) ?? [],
  };
}

const SHIPPED = roleRegistry(ROLE_FILES);

/** Every role, in look-shape order (container roles before their child roles). */
export const ROLES: readonly RoleDef[] = SHIPPED.roles;
/** The roles as a part's own look draws them (css.ts partLookSheet). */
export const PART_ROLES: readonly RoleDef[] = ROLES.map(role => role.partElements ? { ...role, elements: [...role.elements, ...role.partElements] } : role);
/** The role with this id; undefined for an unknown id. */
export const roleById = (id: string): RoleDef | undefined => SHIPPED.roleById(id);
/** Every element the part type draws, in role order, states resolved; "frame" / "page" elements never (theme only). */
export const declareElements = (partType: string): DeclaredElement[] => SHIPPED.declareElements(partType);
/** The element selectors of a role (every part type that draws it); [] for an unknown id. */
export const roleSelectors = (id: string): string[] => SHIPPED.roleSelectors(id);
