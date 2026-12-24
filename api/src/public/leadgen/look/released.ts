// Choices release 1 stored as looks, on settings that are kept another way since: the look drew nothing, or more than the setting says.
// Until such a part is saved again its record and its page stay as they are. The editor is shown the choice in the setting's own field
// (write-through.ts partReadBack), and the next save of the section keeps it there.
import { lookEntryOf } from "../dynamic/r6-m02/looks";
import { PART_ENTRIES } from "./save";

type Obj = Record<string, unknown>;
interface Released { entry: string; role: string; path: string; key: string; field(value: unknown): unknown }

const oneOf = (choices: Record<string, string>) => (value: unknown): unknown => typeof value === "string" && Object.hasOwn(choices, value) ? choices[value] : undefined;
const RELEASE_1: readonly Released[] = [
  { entry: "part-columns", role: "group_box", key: "place.layout@phone", path: "props.mobile", field: oneOf({ stack: "stack", row: "keep" }) },
  { entry: "part-columns", role: "group_box", key: "place.align", path: "props.align", field: oneOf({ start: "start", center: "center", end: "end", stretch: "stretch" }) },
  { entry: "part-line-chart", role: "chart_label", key: "text.size", path: "props.dyn.chart.running_px",
    field: value => typeof value === "number" && Number.isInteger(value) && value >= 8 && value <= 128 ? value : undefined },
  { entry: "part-plan-cards", role: "answer_list", key: "motion.in.stagger_ms", path: "props.plan_cards_look.plans_in",
    field: value => value === 0 ? "together" : value === 120 ? "one_by_one" : undefined },
  { entry: "part-plan-cards", role: "answer_list", key: "place.layout@desktop", path: "props.plan_cards_look.columns_desktop", field: oneOf({ stack: "one_under_another", row: "side_side" }) },
];
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** The part with release 1's looks in the settings' own fields; the same object when it stores none. A field that is stored already wins. */
export function releasedInFields(node: Obj): Obj {
  if (!isObj(node.look)) return node;
  const entry = lookEntryOf(PART_ENTRIES, node);
  let out = node;
  for (const { entry: of, role, key, path, field } of RELEASE_1) {
    const values = of === entry && node.look[role], value = isObj(values) ? field(values[key]) : undefined;
    // The columns of today's form are two keys: that one is no leftover.
    if (value === undefined || (key === "place.layout@desktop" && (values as Obj)["place.layout"] !== undefined)) continue;
    if (out === node) out = structuredClone(node);
    const look = out.look as Record<string, Obj>, segs = path.split("."), leaf = segs.pop()!;
    delete look[role]![key];
    if (!Object.keys(look[role]!).length) delete look[role];
    if (!Object.keys(look).length) delete out.look;
    const home = segs.reduce<Obj>((o, k) => (isObj(o[k]) ? o[k] : o[k] = {}) as Obj, out);
    if (home[leaf] === undefined) home[leaf] = value;
  }
  return out;
}
