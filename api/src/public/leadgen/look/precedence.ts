// S2-B2 (spec-fix1 R-a; draw-api §3 "part > funnel's own > saved theme"): an existing control's OLD field still draws
// through today's code, under the look sheet. Where another level stores a NEW key for the same role and key, that
// level's sheet would win over the old field. So, in memory only (never stored), the old field's value is read into its
// own level's look for exactly those keys: a part's old field into node.look, the funnel's (frame config, theme_json
// dyn) into the funnel's own looks; the look sheet then draws it at its level's precedence. Read through the one walk
// (project.ts lookSources / effectiveLook: rows in order, a later control wins, invalid values skipped). Nothing is
// added when no other level stores the key: the same object back, bytes unchanged. Pure.
import { MAP_ROWS, type MapRow } from "./map/index";
import { effectiveLook, lookSources, rowRoles, type StoredLooks } from "./project";
import type { Looks, LookScope, LookValues } from "./shape";
import { mergeThemeLooks } from "./css";
import { partLookRows, shownField } from "./write-through";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const stores = (looks: Looks | undefined, role: string, key: string) => isObj(looks?.[role]) && looks![role]![key] !== undefined;

/** `own` (a level's stored looks) with every key whose effective value comes from an old field at `level` and that one
 *  of `others` stores; the same object when there is none. */
function liftOldFields(own: Looks | undefined, level: LookScope, others: readonly (Looks | undefined)[],
  src: Omit<StoredLooks, "rows">, rows: readonly MapRow[]): Looks | undefined {
  let out = own;
  for (const role of new Set(rows.flatMap(rowRoles))) {
    if (!others.some(o => isObj(o?.[role]))) continue;
    const full: StoredLooks = { ...src, rows };
    const sources = lookSources(role, full);
    const lifted = Object.keys(sources).filter(k => sources[k]!.from === "old" && sources[k]!.level === level
      && others.some(o => stores(o, role, k)));
    if (!lifted.length) continue;
    const values = effectiveLook(role, full);
    out = { ...out, [role]: { ...(isObj(out?.[role]) ? out![role] : {}),
      ...Object.fromEntries(lifted.map(k => [k, values[k]])) } as LookValues };
  }
  return out;
}

/** Part level: the component nodes (children walked) with their old fields drawn at part precedence where the saved
 *  theme or the funnel's own looks store the same key; the same array when nothing applies. */
export function nodesWithOldLooks<T>(nodes: readonly T[], levels: { saved?: Looks; funnel?: Looks }): T[] {
  const list = nodes as T[];
  if (!levels.saved && !levels.funnel) return list;
  let changed = false;
  const next = list.map(node => {
    if (!isObj(node)) return node;
    const children = Array.isArray(node.children) ? nodesWithOldLooks(node.children, levels) : node.children;
    const own = isObj(node.look) ? node.look as Looks : undefined;
    const look = liftOldFields(own, "part", [levels.saved, levels.funnel],
      { savedTheme: levels.saved, funnelTheme: levels.funnel, node: own, old: { part: { node } } }, partLookRows(node));
    if (look === own && children === node.children) return node;
    changed = true;
    return { ...node, ...(look !== own && { look }), ...(children !== node.children && { children }) } as T;
  });
  return changed ? next : list;
}

/** A stored section content_json with nodesWithOldLooks applied; the same string when nothing applies. */
export function contentJsonWithOldLooks(contentJson: unknown, levels: { saved?: Looks; funnel?: Looks }): unknown {
  if (typeof contentJson !== "string" || (!levels.saved && !levels.funnel)) return contentJson;
  let content: unknown;
  try { content = JSON.parse(contentJson); } catch { return contentJson; }
  if (!isObj(content) || !Array.isArray(content.components)) return contentJson;
  const next = nodesWithOldLooks(content.components, levels);
  return next === content.components ? contentJson : JSON.stringify({ ...content, components: next });
}

/** Funnel level: the funnel's own looks with its old fields (frame config, theme_json dyn) drawn at funnel precedence
 *  where the saved theme stores the same key; the same object when nothing applies. */
export function funnelLooksWithOldFields(funnel: Looks | undefined, saved: Looks | undefined, themeJson: unknown,
  frameConfig: unknown, rows: readonly MapRow[] = MAP_ROWS): Looks | undefined {
  if (!saved) return funnel;
  const parse = (v: unknown) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return undefined; } };
  const funnelRows = rows.filter(r => r.kind === "look" && r.role !== "" && ["frame", "theme", "funnel-theme"].includes(r.binding?.owner));
  return liftOldFields(funnel, "funnel", [saved], { savedTheme: saved, funnelTheme: funnel,
    old: { funnel: { theme: parse(themeJson) ?? undefined, frame: parse(frameConfig) ?? undefined } } }, funnelRows);
}

/** A served bundle's sections and pop-ups (rows with content_json) with nodesWithOldLooks applied, in memory; the same
 *  bundle when nothing applies. */
export function sectionsWithOldLooks<S extends { section: { content_json?: unknown } }, T extends { sections: S[]; popups?: S[] }>(
  resolved: T, levels: { saved?: Looks; funnel?: Looks }): T {
  const rows = (list: S[] | undefined) => {
    let changed = false;
    const next = list?.map(row => {
      const content_json = contentJsonWithOldLooks(row.section.content_json, levels);
      if (content_json === row.section.content_json) return row;
      changed = true;
      return { ...row, section: { ...row.section, content_json } };
    });
    return changed ? next : list;
  };
  const sections = rows(resolved.sections)!, popups = rows(resolved.popups);
  return sections === resolved.sections && popups === resolved.popups ? resolved : { ...resolved, sections, popups };
}

/** S2 item 5: the stored frame config with each frame look control's old field filled, in memory only, from the
 *  stored looks (saved theme overlaid by the funnel's own) where the frame holds none of its old fields: the read-back
 *  of the frame editor (write-through.ts shownField), so every drawer that still reads the old field (e.g. the
 *  "dyn_sections" progress labels) draws the stored value. Only into a container the frame already has (a frame or a
 *  progress group is never created). The same value when nothing applies. */
export function frameConfigWithLooks(frameConfig: unknown, levels: { saved?: Looks; funnel?: Looks },
  rows: readonly MapRow[] = MAP_ROWS): unknown {
  if (!levels.saved && !levels.funnel) return frameConfig;
  let frame: unknown;
  try { frame = typeof frameConfig === "string" ? JSON.parse(frameConfig) : frameConfig; } catch { return frameConfig; }
  if (!isObj(frame)) return frameConfig;
  const looks = mergeThemeLooks(levels.saved, levels.funnel);
  let out: Obj | undefined;
  for (const row of rows) {
    // Only the progress labels: the l6 client colours them from the old fields alone. The bar's fill and thickness are
    // drawn by the look sheet; filling their old fields would draw them a second time (check 7 X34: "no fill").
    if (row.kind !== "look" || row.role !== "progress_label" || row.binding?.owner !== "frame") continue;
    const shown = shownField(row, out ?? frame, looks);
    const segs = shown?.path.split(".") ?? [];
    let parent: unknown = out ?? frame;
    for (const k of segs.slice(0, -1)) parent = isObj(parent) ? parent[k] : undefined;
    if (!shown || !isObj(parent)) continue;
    out ??= structuredClone(frame);
    let at: Obj = out;
    for (const k of segs.slice(0, -1)) at = at[k] as Obj;
    at[segs.at(-1)!] = shown.stored;
  }
  return out === undefined ? frameConfig : typeof frameConfig === "string" ? JSON.stringify(out) : out;
}
