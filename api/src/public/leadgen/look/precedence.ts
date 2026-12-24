// S2-B2 (spec-fix1 R-a; draw-api §3 "part > funnel's own > saved theme"): an existing control's OLD field still draws
// through today's code, under the look sheet. Where another level stores the same key or a partner on that role, that
// level's sheet would win over the old field. So, in memory only (never stored), the old field's value is read into its
// own level's look for exactly those keys: a part's old field into node.look, the funnel's (frame config, theme_json
// dyn) into the funnel's own looks; the look sheet then draws it at its level's precedence. Read through the one walk
// (project.ts lookSources / effectiveLook: rows in order, a later control wins, invalid values skipped). Nothing is
// added when no other level stores the key: the same object back, bytes unchanged. Pure.
import { isTextSizePx } from "../components/typography";
import { isFrameBrandLogoLayout } from "../designs/frames";
import { lookEntryOf, PART_LOOK_TYPES } from "../dynamic/r6-m02/looks";
import { picturePixels, pictureWidths } from "../dynamic/r6-p05/picture-size";
import { columnReadRow, MAP_ROWS, rowsForRole, type MapRow } from "./map/index";
import { effectiveLook, exclusivePartners, lookSources, oldFieldOf, replacedBy, rowRoles, type StoredLooks } from "./project";
import type { LookClear } from "./save";
import { validateLook, type Looks, type LookScope, type LookValues } from "./shape";
import { funnelLooksOf, mergeThemeLooks } from "./css";
import { looklessChoice, partLookRows, shownField } from "./write-through";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const stores = (looks: Looks | undefined, role: string, key: string) => isObj(looks?.[role]) && looks![role]![key] !== undefined;

/** `own` (a level's stored looks) with every key whose effective value comes from an old field at `level` and that one
 *  of `others` stores or excludes; the same object when there is none. */
function liftOldFields(own: Looks | undefined, level: LookScope, others: readonly (Looks | undefined)[],
  src: Omit<StoredLooks, "rows">, rows: readonly MapRow[]): Looks | undefined {
  let out = own;
  const competes = (role: string, key: string) => {
    // Only the frame holds a number that a width look replaces. A part's two widths live side by side.
    const keys = [key, ...exclusivePartners(key), ...(level === "funnel" ? replacedBy(key) : [])];
    return !keys.some(k => stores(own, role, k) && !validateLook({ [role]: { [k]: own![role]![k] } }, level).length)
      && others.some(o => keys.some(k => stores(o, role, k)));
  };
  // Exact size stays in text_look on save. Only lift it for the role renderTextBlock draws
  // when a shared size would override the inline style. Other TextBlock entries have their own bindings.
  const node = src.old?.part?.node;
  if (isObj(node) && node.type === "TextBlock" && isObj(node.props)) {
    const { role: kind, dyn } = node.props;
    const size = isObj(dyn) && isObj(dyn.text_look) ? dyn.text_look.size_px : undefined;
    const role = kind === "body" ? "body_text" : kind === "helper" ? "helper_text"
      : kind === "category_label" ? "chip" : "headline";
    if (isTextSizePx(size) && competes(role, "text.size")
      && lookEntryOf(PART_LOOK_TYPES, node) === "part-text") {
      const current = isObj(own?.[role]) ? own[role] : undefined;
      if (!validateLook({ [role]: { "text.size": size } }, level).length) {
        out = { ...own, [role]: { ...current, "text.size": size } };
      }
    }
  }
  // A picture's own Width keeps its old field too (a step, an exact number or Full). A width that the funnel or its theme sets for
  // every picture must not cover it, on any screen. Edge to edge and Column width have no value to give: css.ts leaves those boxes alone.
  if (isObj(node) && node.type === "ImageBlock" && isObj(node.design_overrides) && isObj(node.design_overrides.size)) {
    const { width } = node.design_overrides.size, set = isObj(node.props) && isObj(node.props.dyn) ? node.props.dyn.picture : undefined;
    const column = isObj(set) && (set.edge_to_edge === true || set.column_width === "edge" || set.column_width === "content");
    const px = picturePixels(width, pictureWidths), value = column || stores(own, "picture", "size.width") ? undefined
      : px ? `${Math.min(px, 2000)}px` : width === "full" ? "100%" : undefined;
    for (const key of ["size.width", "size.width@desktop", "size.width@phone"]) {
      if (value === undefined || !competes("picture", key) || validateLook({ picture: { [key]: value } }, level).length) continue;
      out = { ...out, picture: { ...(isObj(out?.picture) ? out!.picture : {}), [key]: value } as LookValues };
    }
  }
  for (const role of new Set(rows.flatMap(rowRoles))) {
    if (!others.some(o => isObj(o?.[role]))) continue;
    const full: StoredLooks = { ...src, rows };
    const sources = lookSources(role, full);
    // Where this level draws a whole choice of its own (the Cards shadow), the others' step and their values for one width go.
    const whole = rows.filter(row => row.replaces && rowRoles(row).includes(role)
      && (own?.[role]?.[row.replaces] === "own" || Object.values(sources).some(s => s.from === "old" && s.control === row.control)));
    const gone = whole.flatMap(row => others.flatMap(o => Object.keys(o?.[role] ?? {})).filter(key => !stores(own, role, key)
      && (key === row.replaces || (key.includes("@") && [row.replaces, ...row.look].includes(key.split("@")[0]!)))));
    const lifted = Object.keys(sources).filter(k => { const s = sources[k]!; return s.from === "old" && s.level === level
      && (competes(role, k) || whole.some(row => row.control === s.control)); });
    if (!lifted.length && !gone.length) continue;
    const values = effectiveLook(role, full);
    out = { ...out, [role]: { ...(isObj(out?.[role]) ? out![role] : {}),
      ...Object.fromEntries(lifted.map(k => [k, values[k]])),
      ...Object.fromEntries(gone.map(key => [key, null])) } as LookValues };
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

/** A shadow is drawn as a whole. Where the funnel or its saved theme stores any part of a Column shadow, the funnel's own Cards
 *  shadow gives all five numbers, as release 1 did by copying them on save; "None" gives no shadow. The funnel's own step needs none.
 *  The five as a level that asks for them. */
const SHADOW = ["x", "y", "blur", "spread", "colour"].map(part => `box.shadow.${part}`);
const ownStep = (own: Looks | undefined) => (own?.column?.["box.shadow.step"] ?? "own") !== "own";
function restOfShadow(saved: Looks | undefined, own: Looks | undefined, theme: unknown): Looks | undefined {
  const cards = isObj(theme) && isObj(theme.card_defaults) ? theme.card_defaults.shadow : undefined;
  if (typeof cards !== "string" || ownStep(own)) return undefined;
  if (![saved, own].some(looks => Object.keys(looks?.column ?? {}).some(key => key.startsWith("box.shadow.")))) return undefined;
  return { column: Object.fromEntries(SHADOW.map(key => [key, 0])) } as Looks;
}

/** The sheet and the panel read Cards only where a saved Column would cover a funnel setting, or for the rest of a
 *  shadow the funnel stores in part. Keep catalogue order (exact radius after the preset) and leave the save rows untouched. */
export function funnelReadRows(saved: Looks | undefined, rows: readonly MapRow[] = MAP_ROWS, own?: Looks, theme?: unknown): readonly MapRow[] {
  const levels = [saved, restOfShadow(saved, own, theme)].filter(looks => isObj(looks?.column));
  if (!levels.length) return rows;
  const competes = (key: string) => [key, ...exclusivePartners(key)].some(k => levels.some(looks => stores(looks, "column", k)));
  return rows.map(row => {
    const read = columnReadRow(row);
    if (!read || (read.replaces && ownStep(own))) return row;
    const look = read.look.filter(key => competes(key) || (!!read.replaces && stores(saved, "column", read.replaces)));
    if (!look.length) return row;
    if (look.length === read.look.length) return read;
    const options = Object.fromEntries(Object.entries(read.options).map(([name, values]) =>
      [name, Object.fromEntries(Object.entries(values).filter(([key]) => look.includes(key)))]));
    return { ...read, look, options };
  });
}

/** The Cards settings behind the Column values the funnel reads through funnelReadRows: look key -> every setting that
 *  supplies it (corners can be stored in two forms). A reset clears them (save.ts), so the value does not come back. */
export function cardsBehind(role: string, src: StoredLooks): Record<string, LookClear[]> {
  const read = src.rows.filter(row => row.role === role && !MAP_ROWS.includes(row));
  const out: Record<string, LookClear[]> = {};
  if (!read.length) return out;
  for (const [key, source] of Object.entries(lookSources(role, src))) {
    if (source.from !== "old" || source.level !== "funnel" || !read.some(row => row.control === source.control)) continue;
    out[key] = read.filter(row => row.look.includes(key)).map(({ control, binding }) => ({ control, owner: binding.owner, path: binding.path }));
  }
  return out;
}

/** Funnel level: the funnel's own looks with its old fields (frame config, theme_json dyn) drawn at funnel precedence
 *  where the saved theme stores the same key; the same object when nothing applies. */
export function funnelLooksWithOldFields(funnel: Looks | undefined, saved: Looks | undefined, themeJson: unknown,
  frameConfig: unknown, rows: readonly MapRow[] = MAP_ROWS): Looks | undefined {
  const layout = stores(funnel, "brand_strip", "place.variant");
  if (!funnel && !saved) return funnel;
  const parse = (v: unknown) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return undefined; } };
  const theme = parse(themeJson), shadow = restOfShadow(saved, funnel, theme);
  if (!saved && !layout && !shadow) return funnel;
  const frame = parse(frameConfig);
  // Without a strip the markup reader would create a group containing only layout and invalidate the entire frame.
  if (layout && !isObj(frame?.brand_logos)) {
    const strip = { ...funnel?.brand_strip };
    delete strip["place.variant"];
    funnel = { ...funnel, brand_strip: strip };
  }
  if (!saved && !shadow) return funnel;
  const funnelRows = funnelReadRows(saved, rows, funnel, theme).filter(r => r.kind === "look" && r.role !== ""
    && ["frame", "theme", "funnel-theme"].includes(r.binding?.owner));
  let out = liftOldFields(funnel, "funnel", [saved, shadow], { savedTheme: saved, funnelTheme: funnel,
    old: { funnel: { theme: theme ?? undefined, frame: frame ?? undefined } } }, funnelRows);
  // A choice without a look value ("Medium", "Centre") takes the saved theme's value away: null, see mergeThemeLooks.
  for (const row of funnelRows) {
    if (row.binding.owner !== "frame" || !looklessChoice(row, oldFieldOf(row, frame)?.stored)) continue;
    const under = row.look.filter(key => stores(saved, row.role, key) && !stores(out, row.role, key));
    if (under.length) out = { ...out, [row.role]: { ...out?.[row.role], ...Object.fromEntries(under.map(key => [key, null])) } } as Looks;
  }
  return out;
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

/** The funnel may store its required layout solely in looks. Copy only the strip so validateFrameConfig
 *  still sanitizes the free text that PUT serializes. A present leaf, including null, must pass on its own. */
function withBrandLayout(frame: Obj, looks: Looks | undefined, rows: readonly MapRow[]): Obj {
  const group = frame.brand_logos;
  if (!looks?.brand_strip || !isObj(group) || Object.hasOwn(group, "layout")) return frame;
  for (const row of rows) {
    if (row.kind !== "look" || row.role !== "brand_strip" || row.binding?.owner !== "frame") continue;
    const field = shownField(row, frame, looks);
    if (field?.path === "brand_logos.layout" && isFrameBrandLogoLayout(field.stored)) {
      return { ...frame, brand_logos: { ...group, layout: field.stored } };
    }
  }
  return frame;
}

/** Only the funnel's own mapped layout participates in validation, before defaults or overrides merge. */
export function frameForValidation(frame: Obj, themeJson: unknown): Obj {
  if (!isObj(frame.brand_logos)) return frame;
  return withBrandLayout(frame, funnelLooksOf(themeJson), rowsForRole("brand_strip"));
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
    // The l6 client colours progress labels from the old fields alone. The bar's fill and thickness are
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
  const view = withBrandLayout(out ?? frame, looks, rows);
  return view === frame ? frameConfig : typeof frameConfig === "string" ? JSON.stringify(view) : view;
}
