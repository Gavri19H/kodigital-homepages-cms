import { readVehicleSource, VEHICLE_CARD_TYPES } from "../../../leadgen/vehicles/props";
import { isPartSpacing, isRowMembership } from "./binding-fields";
import type { MapRow } from "./map/index";
import { bindingHomes, lookSpecOf, oldFieldOf, replacedBy, rowLookKey } from "./project";
import { frameDrawn, validateLook, type Looks } from "./shape";
import { controls, countValue, holdsField, inverseField, same, shownField } from "./write-through";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

function isMarkup(role: string, key: string, values?: object): boolean {
  if (frameDrawn(role, key, values)) return true;
  // The counting players read the part's own count_up (highlight/client/pack.ts, l3/client/count-up.ts), no style value.
  if (key.startsWith("motion.count.")) return true;
  const spec = lookSpecOf(key);
  return typeof spec === "object" && spec.reader === "markup";
}

/** Set a leaf on the render copy, or remove a competing choice. An option path belongs
 *  to the row only while it holds that option's exact value (as in oldFieldOf). */
export function setField(copy: Obj, path: string, value: unknown, expected?: unknown): void {
  const keys = path.split(".");
  const leaf = keys.pop()!;
  let at = copy;
  for (const key of keys) {
    if (!Object.hasOwn(at, key) || (!isObj(at[key]) && !Array.isArray(at[key]))) {
      if (value === undefined) return;
      at[key] = {};
    }
    at = at[key] as Obj;
  }
  if (value !== undefined) at[leaf] = structuredClone(value);
  else if (expected === undefined || same(at[leaf], expected)) delete at[leaf];
}

/** null in the frame for every value whose place a look takes (project.ts replacedBy): it also covers the page
 *  template's value, which merges under this record. The same record when there is none. */
export function withoutReplaced<T>(record: T, looks: Looks | undefined, rows: readonly MapRow[]): T {
  if (!looks || !isObj(record)) return record;
  let copy: Obj | undefined;
  for (const row of rows) {
    const held = row.kind === "look" && row.binding.owner === "frame" ? looks[row.role] : undefined;
    if (!held || !row.look.some(key => replacedBy(rowLookKey(row, key)).some(other => held[other] != null))) continue;
    for (const home of bindingHomes(row, record)) setField(copy ??= structuredClone(record), home, null);
  }
  return (copy ?? record) as T;
}

/** A counting look writes into a part that counts already: on a headline that does not, the look must not start it. */
function counting(record: Obj, path: string, stored: unknown): { stored: unknown } | undefined {
  if (!path.startsWith("props.dyn.count_up.")) return { stored };
  const props = record.props, dyn = isObj(props) ? props.dyn : undefined;
  if (!isObj(dyn) || !isObj(dyn.count_up)) return;
  return { stored: countValue(path, stored) };
}
/** Release 1 stored and drew "Space above and below" of these parts as margins of the part itself. The old setting also
 *  closed the neighbour's gap; that waits until the page script leaves a neighbour's own typed edge alone. */
export const MARGIN_SPACING = new Set(["address", "amount", "button", "car", "card", "checkout", "contact", "date", "dropdown", "email",
  "free-text", "get-app", "headline", "multi-select", "name", "number", "phone", "picture-answers", "question-group", "slider",
  "text", "yes-no", "zip"].map(part => "part-" + part));

/** A part's own look on a setting that only the older place can draw: the renderer or the page's player reads it there.
 *  The steps of an answer's height are the box heights of a card; a car question drawn as a list has a field's.
 *  Plans that come in one after another are played from the part's own setting (l9/client/style.ts installPlanOverrideStyle). */
function readFromField(row: MapRow, record: Obj): boolean {
  return row.control === "part-plan-cards/animation/plans-come-in" || (row.control === "part-car/style/answer-height" && isCarList(record));
}

/** A car question drawn as a list (presets.ts renderVehicleDropdown): every Model, and a Make or Year that is no buttons or cards. */
const isCarList = ({ type, props }: Obj): boolean =>
  typeof type === "string" && (!VEHICLE_CARD_TYPES.has(type) || readVehicleSource(type, props)?.asks === "model");

/** The width of a car list from the part's own look. Small, Medium and Large are the widths of a field there, not those of a group
 *  of answers, and only the older place draws them. A width that is no step is one that was dragged. */
function carListWidth(row: MapRow, record: Obj): unknown {
  if (row.control !== "part-car/style/width" || !isCarList(record)) return;
  const own = isObj(record.look) && record.look[row.role], width = isObj(own) ? own["size.width"] : undefined;
  if (width == null) return;
  const px = /^(\d+(?:\.\d+)?)px$/.exec(String(width));
  return Object.keys(row.options).find(step => same(row.options[step]!["size.width"], width)) ?? (px ? { custom_px: Number(px[1]) } : undefined);
}

/** T-d2: pass the resolved looks and this record's rows after the engine decision.
 *  Only the renderer receives the result. Keep the original for decisions and saves. */
export function markupRecord<T>(record: T, looks: Looks | undefined, rows: readonly MapRow[]): T {
  record = withoutReplaced(record, looks, rows);
  if (!looks || !isObj(record)) return record;
  let copy: Obj | undefined;
  for (const row of rows) {
    // Placement is drawn from the slot joins themselves. An id only exists in Studio's sibling list.
    if (row.kind !== "look" || !row.role || isRowMembership(row.binding)) continue;
    if (row.binding.fields) {
      // Explicit leaves are independent. A markup choice never clears a sibling or restores a CSS-only source.
      for (const { source } of controls([row], record)) {
        if (!source?.fields.some(f => isMarkup(f.role, f.key, looks[f.role]))) continue;
        const field = inverseField(row, record, looks, source, true);
        if (field && !holdsField(copy ?? record, field)) setField(copy ??= structuredClone(record), field.path, field.stored);
      }
      continue;
    }
    if (!Object.hasOwn(looks, row.role)) continue;
    const listWidth = carListWidth(row, record);
    if (listWidth !== undefined) {
      setField(copy ??= structuredClone(record), "design_overrides.size.width", listWidth);
      continue;
    }
    // A whole part spacing preset owns the visible edges, including labels and row
    // neighbours. Only invert an exact pair on this part. Independent edges and
    // responsive overrides keep their ordinary look drawing.
    // Parts whose chip was a look from the start keep plain margins: their stored pairs never took a neighbour's edge.
    if (isPartSpacing(row)) {
      if (MARGIN_SPACING.has(row.entry)) continue;
      const own = isObj(record.look) && record.look[row.role];
      if (!isObj(own) || row.look.some(k => own[k] == null || own[k + "@phone"] != null || own[k + "@desktop"] != null)) continue;
      const field = shownField(row, { type: record.type }, record.look);
      if (!field) continue;
      copy ??= structuredClone(record);
      setField(copy, field.path, field.stored);
      const local = copy.look as Looks;
      // The placement client owns both edges. With only markup choices left,
      // no scope tag is needed. Other styles still need the stored scope hash.
      if (Object.entries(local).every(([role, values]) => isObj(values) && Object.keys(values).every(k =>
        (role === row.role && Object.hasOwn(field.look, k)) || isMarkup(role, k)))) {
        for (const key of row.look) delete local[row.role]![key];
        if (!Object.keys(local[row.role]!).length) delete local[row.role];
        if (!Object.keys(local).length) delete copy.look;
      }
      continue;
    }
    // Editor read-back defers to an existing field. Here the direct look wins, so
    // give the same inverse only the type needed to select the binding's path.
    const own = isObj(record.look) && isObj(record.look[row.role]) && readFromField(row, record) ? record.look as Looks : undefined;
    const field = shownField(row, { type: record.type }, own ?? looks);
    if (!field || !own && !Object.keys(field.look).some(key => isMarkup(row.role, key, looks[row.role])) || validateLook({ [row.role]: field.look }, "part").length) continue;
    const { path } = field, kept = counting(record, path, field.stored);
    if (!kept) continue;
    const { stored } = kept;
    // A header the funnel switched off stays off, whatever a look says.
    if (row.role === "header_row" && stored === true && oldFieldOf(row, record)?.stored === false) continue;
    const { valueMap } = row.binding;
    // Explicit options can use the default path. For a direct value, an enumerated
    // binding (e.g. a phone override) may offer only some of the shape's choices.
    const option = typeof stored === "string" ? stored : JSON.stringify(stored);
    if (valueMap.length && !Object.hasOwn(row.options, option)
      && !valueMap.some(e => same(e.stored, stored) && (!e.path || e.path === path))) continue;
    if (same(oldFieldOf(row, copy ?? record)?.stored, stored)) continue;

    copy ??= structuredClone(record);
    for (const home of bindingHomes(row, record)) {
      if (home !== path) setField(copy, home, undefined);
    }
    for (const e of valueMap) {
      if (e.path && e.path !== path && e.stored != null) setField(copy, e.path, undefined, e.stored);
    }
    setField(copy, path, stored);
  }
  return (copy ?? record) as T;
}
