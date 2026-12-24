// S6 "different here" (CONTRACT F2): "Selecting a part shows the same tabs filled with the theme look in grey; a changed
// value gets a dot; one click resets to theme". The pure view of one part (its own values, the theme's values in grey,
// the dotted keys) and its save plan. The mapping is never read here. Pure and Worker-safe: no I/O.
import { saveLooks } from "../../../public/leadgen/look/save";
import {
  effectiveLook, lookSources,
  type LookChanges, type LookSaveRequest, type LookValue, type Looks, type OldFieldSource, type RoleId, type StoredLooks,
} from "../../../public/leadgen/look/index";
import { MAP_ROWS } from "../../../public/leadgen/look/map/index";
import { rowFor } from "../../../public/leadgen/look/project";
import { locatePart } from "./save-plan";

/** One part of one section, with the theme looks it sits under. */
export interface HereTarget {
  role: RoleId;
  /** The section API record (public_id, revision, content_json). */
  section: unknown;
  part: { partType: string; partIndex: number };
  savedTheme?: Looks;
  funnelTheme?: Looks;
  /** The funnel's and the saved theme's old-field records. */
  old?: { funnel?: OldFieldSource; theme?: OldFieldSource };
}

/** values = the part's own values (dotted); grey = what the part draws without them (the theme look). */
export interface HereView {
  values: Record<string, LookValue>;
  grey: Record<string, LookValue>;
  dots: string[];
}

function located(t: HereTarget): NonNullable<ReturnType<typeof locatePart>> {
  const at = locatePart(t.section, t.part.partType, t.part.partIndex);
  if (!at) {
    const id = (t.section as { public_id?: unknown } | null)?.public_id;
    throw new Error(`This section${id === undefined ? "" : ` (${String(id)})`} has no ${t.part.partType} number ${t.part.partIndex + 1}.`);
  }
  return at;
}

/** The part's view: its own keys (new key or old field at part level) with their values, and the theme's values. */
export function hereView(t: HereTarget): HereView {
  const { node } = located(t);
  const theme: StoredLooks = {
    savedTheme: t.savedTheme, funnelTheme: t.funnelTheme, old: { funnel: t.old?.funnel, theme: t.old?.theme }, rows: MAP_ROWS,
  };
  const here: StoredLooks = { ...theme, node: node.look as Looks | undefined, old: { ...theme.old, part: { node, section: t.section } } };
  const all = effectiveLook(t.role, here);
  const sources = lookSources(t.role, here);
  const values: Record<string, LookValue> = {};
  for (const key of Object.keys(sources).sort()) {
    const s = sources[key]!;
    if (s.from === "part" || (s.from === "old" && s.level === "part")) values[key] = all[key]!;
  }
  return { values, grey: effectiveLook(t.role, theme), dots: Object.keys(values) };
}

/** The requests that save `changes` (null = reset to theme) on the part: S2's one part-scope save plan. */
export function herePlan(t: HereTarget, changes: LookChanges): LookSaveRequest[] {
  const id = (t.section as { public_id?: unknown } | null)?.public_id;
  const at = located(t), current = { section: t.section, ...at };
  const { requests, refused } = saveLooks([{ scope: "part", targetId: String(id), part: t.part, role: t.role, changes }],
    { scope: "part", current, rows: MAP_ROWS.map(r => rowFor(r, at.node)), dryRun: true });
  if (refused.length) throw new Error(refused.map(({ key, reason }) => `${key}: ${reason}`).join("\n"));
  return requests;
}
