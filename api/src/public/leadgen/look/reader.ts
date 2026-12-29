import { isFunnelColour } from "../designs/colour";
import { readVehicleSource, VEHICLE_CARD_TYPES } from "../../../leadgen/vehicles/props";
import { isPartSpacing, isRowMembership } from "./binding-fields";
import { rowsFor, type MapRow } from "./map/index";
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

/** Car lists use field widths. partLookRows omits the width widget for dropdowns,
 *  so read its steps from the catalogue only when drawing the part's own width. */
function carListWidth(record: Obj, rows: readonly MapRow[]) {
  const own = isObj(record.look) && record.look.answer_list;
  const width = isObj(own) ? own["size.width"] : undefined;
  if (typeof width !== "string" || typeof record.type !== "string" || !rows.some(row => row.entry === "part-car")) return;
  // Model always draws a list, even on a button or card node.
  if (VEHICLE_CARD_TYPES.has(record.type) && readVehicleSource(record.type, record.props)?.asks !== "model") return;
  const row = rowsFor("part-car").find(r => r.control === "part-car/style/width");
  if (!row) return;
  const px = /^(\d+(?:\.\d+)?)px$/.exec(width);
  return Object.keys(row.options).find(step => same(row.options[step]!["size.width"], width)) ?? (px ? { custom_px: Number(px[1]) } : undefined);
}

// Some local text settings also control markup, including keyboard focus styles.
// Restore an exact scalar on the render copy only. Responsive and inherited values
// still use the sheet, as do choices the old field cannot express.
function localStyle(row: MapRow, record: Obj, looks: Looks, field: { stored: unknown }) {
  if (row.binding.owner !== "part" || row.look.length !== 1 || !isObj(record.look)) return;
  const role = row.role, key = row.look[0]!, own = record.look[role], applied = looks[role];
  if (!isObj(own) || !applied || own[key] == null || own[key] !== applied[key] ||
      applied[key + "@phone"] != null || applied[key + "@desktop"] != null) return;
  if (key === "text.font" && field.stored === "system_sans") return key;
  if (role === "link" && key === "text.decoration" && field.stored === "none") return key;
  if (role === "link" && key === "text.colour" && isFunnelColour(field.stored)) return key;
}

/** T-d2: pass the resolved looks and this record's rows after the engine decision.
 *  Only the renderer receives the result. Keep the original for decisions and saves. */
export function markupRecord<T>(record: T, looks: Looks | undefined, rows: readonly MapRow[]): T {
  record = withoutReplaced(record, looks, rows);
  if (!looks || !isObj(record)) return record;
  let copy: Obj | undefined;
  const width = Object.hasOwn(looks, "answer_list") ? carListWidth(record, rows) : undefined;
  if (width !== undefined) setField(copy = structuredClone(record), "design_overrides.size.width", width);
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
    // The grid planner clamps columns to the number of answers and centres a partial row.
    // Invert local presets before it runs. A CSS repeat() would overwrite those tracks.
    if (row.role === "answer_list" && row.binding.path === "design_overrides.columns" &&
        ["part-choice", "part-picture-answers", "part-multi-select"].includes(row.entry) && isObj(record.look)) {
      const list = record.look.answer_list;
      if (isObj(list) && typeof list["place.columns"] === "number" &&
          list["place.columns@phone"] == null && list["place.columns@desktop"] == null) {
        const field = shownField(row, { type: record.type }, record.look as Looks);
        if (field) {
          copy ??= structuredClone(record);
          setField(copy, field.path, field.stored);
          const local = copy.look as Looks;
          delete local.answer_list!["place.columns"];
          if (!Object.keys(local.answer_list!).length) delete local.answer_list;
          if (!Object.keys(local).length) delete copy.look;
          continue;
        }
      }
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
    const field = shownField(row, { type: record.type }, looks);
    // Free text draws both its input and textarea from field_appearance.
    const fieldBox = row.entry === "part-free-text" && row.role === "input" &&
      (row.binding.path.endsWith(".box_fill") || row.binding.path.endsWith(".box_radius"));
    const local = field && localStyle(row, record, looks, field);
    if (!field || (!local && !fieldBox && !Object.keys(field.look).some(key => isMarkup(row.role, key, looks[row.role])))
      || validateLook({ [row.role]: field.look }, row.binding.owner === "frame" ? "funnel" : "part").length) continue;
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
    if (path === "progress.show_label" && isObj(record.progress) && record.progress.style === "dyn_sections") {
      setField(copy ??= structuredClone(record), "progress.show_step_names", stored);
    }
    if (local) {
      copy ??= structuredClone(record);
      const own = copy.look as Looks;
      if (own?.[row.role]) {
        delete own[row.role]![local];
        if (!Object.keys(own[row.role]!).length) delete own[row.role];
        if (!Object.keys(own).length) delete copy.look;
      }
    }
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
