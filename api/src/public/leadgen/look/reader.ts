import { isRowMembership } from "./binding-fields";
import type { MapRow } from "./map/index";
import { bindingHomes, lookSpecOf, oldFieldOf, replacedBy, rowLookKey } from "./project";
import { frameDrawn, validateLook, type Looks } from "./shape";
import { controls, holdsField, inverseField, same, shownField } from "./write-through";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

function isMarkup(role: string, key: string): boolean {
  if (frameDrawn(role, key)) return true;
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

/** A counting look writes into a part that counts already: on a headline that does not, the look must not start it. Its time stays
 *  inside what the count-up field takes (dynamic/l3/options.ts), or the whole field would be dropped. */
function counting(record: Obj, path: string, stored: unknown): { stored: unknown } | undefined {
  if (!path.startsWith("props.dyn.count_up.")) return { stored };
  const props = record.props, dyn = isObj(props) ? props.dyn : undefined;
  if (!isObj(dyn) || !isObj(dyn.count_up)) return;
  return { stored: path.endsWith(".seconds") && typeof stored === "number" ? Math.min(10, Math.max(0.3, stored)) : stored };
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
        if (!source?.fields.some(f => isMarkup(f.role, f.key))) continue;
        const field = inverseField(row, record, looks, source, true);
        if (field && !holdsField(copy ?? record, field)) setField(copy ??= structuredClone(record), field.path, field.stored);
      }
      continue;
    }
    if (!Object.hasOwn(looks, row.role)) continue;
    // Editor read-back defers to an existing field. Here the direct look wins, so
    // give the same inverse only the type needed to select the binding's path.
    const field = shownField(row, { type: record.type }, looks);
    if (!field || !Object.keys(field.look).some(key => isMarkup(row.role, key)) || validateLook({ [row.role]: field.look }, "part").length) continue;
    const { path } = field, kept = counting(record, path, field.stored);
    if (!kept) continue;
    const { stored } = kept;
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
