// FULL-FD (ruling C-18 + step 16): two parts are a whole SECTION, not a component node — the pop-up (its section's
// dyn.popup_part) and the create-account form (its section's dyn.create_account). Their "Saved looks" and "Look for
// the whole funnel" use the same two stores as every other part: the named looks in the component-presets list
// (M01, KV lg-component-presets, component_type = the catalogue entry) and the funnel look in the quote area
// part_looks (M02, { "<entry>": { "dyn.<field>.<key>": value } }). This module says, for those two kinds, which keys
// make up the look, how a look is checked, and which section a funnel look reaches. Leaf module (no worker imports).
import { POPUP_LOOK_FIELDS, validatePopupPart } from "../r6-p09/model";
import { registrationParts, type AccountPart } from "../r6-p14/form";
import { LOOK_KEYS as ACCOUNT_LOOK_KEYS, validateAccountLook } from "../r6-p14/settings";

type Issue = { path: string; code: string; message: string };
type SectionRow = { display_mode?: unknown; content_json?: unknown };

export interface SectionLookKind {
  entry: string;
  /** The section dyn field that holds the part's settings. */
  field: string;
  /** The keys of that field that make up its look. */
  keys: readonly string[];
  /** Issues of a look ({ key: value }, look keys only, at least one). */
  validate(look: unknown): Issue[];
  /** Whether a funnel look of this kind reaches this section. */
  applies(section: SectionRow): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function onlyKeys(entry: string, keys: readonly string[], look: unknown): Issue[] {
  if (!isRecord(look) || !Object.keys(look).length) {
    return [{ path: "", code: "invalid_section_look", message: "Choose a look with at least one setting." }];
  }
  const extra = Object.keys(look).find(key => !keys.includes(key));
  return extra ? [{ path: extra, code: "invalid_section_look", message: `"${extra}" is not part of the ${entry} look.` }] : [];
}

function components(section: SectionRow): AccountPart[] {
  if (typeof section.content_json !== "string") return [];
  try {
    const content: unknown = JSON.parse(section.content_json);
    return isRecord(content) && Array.isArray(content.components) ? content.components as AccountPart[] : [];
  } catch { return []; }
}

export const SECTION_LOOK_KINDS: readonly SectionLookKind[] = [
  {
    entry: "part-create-account", field: "create_account", keys: ACCOUNT_LOOK_KEYS,
    validate: look => validateAccountLook(look),
    applies: section => section.display_mode !== "popup" && registrationParts(components(section)) !== undefined,
  },
  {
    entry: "part-popup", field: "popup_part", keys: POPUP_LOOK_FIELDS,
    validate: look => {
      const shape = onlyKeys("pop-up", POPUP_LOOK_FIELDS, look);
      return shape.length ? shape : validatePopupPart(look);
    },
    applies: section => section.display_mode === "popup",
  },
];

export function sectionLookKind(entry: string): SectionLookKind | undefined {
  return SECTION_LOOK_KINDS.find(kind => kind.entry === entry);
}

/** The stored path of one look key in part_looks: "dyn.<field>.<key>". */
export function sectionLookPath(kind: SectionLookKind, key: string): string {
  return "dyn." + kind.field + "." + key;
}

/** { "dyn.<field>.<key>": value } → { key: value }; null when a path is not a look key of the kind. */
export function sectionLookFromPaths(kind: SectionLookKind, look: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
  const prefix = "dyn." + kind.field + ".";
  const out: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(look)) {
    const key = path.startsWith(prefix) ? path.slice(prefix.length) : "";
    if (!kind.keys.includes(key)) return null;
    out[key] = value;
  }
  return out;
}

/** Issues of a part_looks entry of a section kind ({ "dyn.<field>.<key>": value }). */
export function sectionLookIssues(kind: SectionLookKind, look: unknown): Issue[] {
  if (!isRecord(look) || !Object.keys(look).length) {
    return [{ path: kind.entry, code: "invalid_part_look", message: "Save at least one look setting for this kind of part." }];
  }
  const keyed = sectionLookFromPaths(kind, look);
  if (!keyed) return [{ path: kind.entry, code: "not_a_look_setting", message: "This setting is not part of this part's look." }];
  return kind.validate(keyed).map(issue => ({ ...issue, path: kind.entry + (issue.path ? "." + issue.path : "") }));
}

/**
 * A stored section row with the funnel looks of the section kinds drawn into its dyn_json: each look key the section
 * does not set itself takes the funnel's value (a section's own key wins, as for every part). Returns the same string
 * (or undefined) when nothing applies, so funnels without such a look keep their bytes.
 */
export function applySectionLooks(
  section: SectionRow & { dyn_json?: unknown }, looks: Readonly<Record<string, unknown>>,
): string | null | undefined {
  const original = section.dyn_json as string | null | undefined;
  let dyn: Record<string, unknown> | undefined;
  for (const kind of SECTION_LOOK_KINDS) {
    const stored = looks[kind.entry];
    if (!isRecord(stored) || !kind.applies(section)) continue;
    const look = sectionLookFromPaths(kind, stored);
    if (!look || kind.validate(look).length) continue;
    if (!dyn) {
      let parsed: unknown = {};
      if (typeof original === "string") { try { parsed = JSON.parse(original); } catch { return original; } }
      if (!isRecord(parsed)) return original;
      dyn = parsed;
    }
    const own = isRecord(dyn[kind.field]) ? dyn[kind.field] as Record<string, unknown> : {};
    const next = { ...own };
    for (const [key, value] of Object.entries(look)) if (!Object.hasOwn(own, key)) next[key] = structuredClone(value);
    if (Object.keys(next).length !== Object.keys(own).length) dyn[kind.field] = next;
  }
  if (!dyn) return original;
  const json = JSON.stringify(dyn);
  if (typeof original === "string") {
    try { if (JSON.stringify(JSON.parse(original)) === json) return original; } catch { /* rewritten below */ }
  } else if (json === "{}") return original;
  return json;
}
