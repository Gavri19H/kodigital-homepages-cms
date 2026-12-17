// The role registry (draw-api v1 §4 declareElements, §5). Owner: "the sections are, in the CMS logic, a designless
// card, and the theme define the design language" — a role is a designless element (answer card, headline…); its file
// only says where the element is drawn (one selector per part type) and how its states are reached. The look values
// themselves live in the shape (shape.ts). One file per role: look/roles/<role>.ts, listed in look/roles/index.ts.
// Pure: no I/O; runs in the Worker and in tests.
import { ROLE_FILES } from "./roles/index";
import { LOOK_ROLES, STATE_NAMES, type RoleId, type StateName } from "./shape";

export type RoleOwner = "S2" | "S3" | "S4" | "S5";

export interface RoleElement {
  /** Catalogue entry id of the part type that draws the element (e.g. "part-choice"); "frame" for frame elements. */
  part: string;
  /** One CSS selector (not a comma list: add one element per selector). Theme scope prefixes it with the place's
   *  scope root, part scope with [data-lg-look="<id>"]. */
  selector: string;
}

export interface RoleDef {
  id: RoleId;
  /** Plain-English name the editor shows ("Answer card"). */
  label: string;
  owner: RoleOwner;
  /** An element of the frame (page, column, progress row, header row, footer row), not of a part. */
  frame?: true;
  elements: RoleElement[];
  /** Selector per state; "&" = the element selector (e.g. picked: '&.lg-selected, &[aria-checked="true"]'). */
  states?: Partial<Record<StateName, string>>;
}

/** One element a part type draws, with its state selectors resolved ("&" replaced by the element selector). */
export interface DeclaredElement {
  role: RoleId;
  selector: string;
  states?: Partial<Record<StateName, string>>;
}

export interface RoleRegistry {
  roles: readonly RoleDef[];
  roleById(id: string): RoleDef | undefined;
  declareElements(partType: string): DeclaredElement[];
  roleSelectors(id: string): string[];
}

/** @internal The registry over given role files, checked against the given role list (the shape's by default):
 *  ids unique, every file's id a shape role, every shape role a file, state names known. Throws a plain-English error
 *  naming the problem. The shipped registry below uses roles/index.ts; the L1 test builds bad ones to prove the checks. */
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
    byId.set(def.id, def);
  }
  const missing = shapeRoles.filter(id => !byId.has(id));
  if (missing.length) {
    throw new Error(`Look roles: no role file for ${missing.map(id => `"${id}"`).join(", ")}; add look/roles/<role>.ts and list it in look/roles/index.ts.`);
  }

  const resolveStates = (selector: string, raw: RoleDef["states"]): DeclaredElement["states"] => {
    if (!raw) return undefined;
    const out: Partial<Record<StateName, string>> = {};
    for (const [name, sel] of Object.entries(raw) as [StateName, string][]) out[name] = sel.replaceAll("&", selector);
    return out;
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
          out.push(states ? { role: def.id, selector: el.selector, states } : { role: def.id, selector: el.selector });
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
/** The role with this id; undefined for an unknown id. */
export const roleById = (id: string): RoleDef | undefined => SHIPPED.roleById(id);
/** Every element the part type draws ("frame" for the frame), in role order, states resolved. */
export const declareElements = (partType: string): DeclaredElement[] => SHIPPED.declareElements(partType);
/** The element selectors of a role (every part type that draws it); [] for an unknown id. */
export const roleSelectors = (id: string): string[] => SHIPPED.roleSelectors(id);
