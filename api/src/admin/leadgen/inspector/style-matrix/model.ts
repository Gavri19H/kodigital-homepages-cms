import { styleControls, styleMembers } from "../spec/exact-style";
import { presetId } from "../spec/exact-style/groups";
import { STYLE_FIELDS } from "../../../../public/leadgen/dynamic/exact-style/fields";
import { styleOwner, stylePath, targetsFor, type Surface } from "../../../../public/leadgen/dynamic/exact-style/targets";

export type Family = "buttons" | "text" | "answers-fields" | "screen-theme" | "dynamic-charts";
export const STYLE_COLUMNS = STYLE_FIELDS.map(f => f.key);
// id identifies the visible control. The exact widget persists the draft
// on its behalf when the native binding cannot express the value.
type Control = { id: string; path: string; native?: true; bindingId?: string };
export type StyleCell = { reason: string } | { before: Control | "HOLE"; after: Control | "HOLE" };
type Inventory = Partial<Record<Surface, string>>;
type Previous = Record<string, Control>;

// The old controls below already carry a precise value on all three
// surfaces. A new target takes precedence, without erasing the audit.
export function native(parts: string, role: string, key: string, control: string, path: string): Previous {
  return Object.fromEntries(parts.split(" ").map(part => [
    ["part-" + part, role, key].join("/"), { id: "part-" + part + "/style/" + control, path, native: true },
  ]));
}
export function alignment(parts: string, name = "alignment") {
  return native(parts, "root", "align", name, "layout.align");
}

// This is the audit inventory, independent of picker groups, labels and the
// compiler. New columns are required by default. Only an explicitly listed
// physical limitation can exclude a column. The DOM guard verifies the shape.
const pictures = new Set(["fit", "ratio", "place"]);
// As in the role inventories, these are column names within an exact style.
// SVG glyphs share the text columns except for multi-line layout.
const glyphLetters = "colour size weight spacing capitals".split(" ");
const letters = new Set([...glyphLetters, "lineHeight"]);
const shared = ["opacity", "motion", "duration", "delay", "distance", "easing"];
const stroke = [...shared, "border", "borderStyle", "borderWidth"];
const svg: Partial<Record<Surface, string[]>> = {
  line: stroke, progress: stroke, area: [...stroke, "background"],
  rect: [...stroke, "background", "corners"], point: [...stroke, "background", "width", "widthDesktop"],
  glyph: [...shared, "align", ...glyphLetters],
};

function exclusion(surface: Surface, key: string) {
  if (pictures.has(key) && !["picture", "illustration"].includes(surface)) return "No image plane";
  const geometry = svg[surface];
  if (geometry) {
    if (geometry.includes(key)) return;
    if (surface === "glyph") return "Single SVG baseline without a layout box";
    if (key === "corners") return "No rectangular SVG corners";
    if (key === "background") return "Open stroke with no interior";
    return "Plot geometry has no independent CSS box or text";
  }
  if (letters.has(key)) {
    if (surface === "icon" && key !== "colour") return "Vector paths have ink, without letters";
    if (["box", "container", "picture"].includes(surface)) return "No text run";
  }
  if (key === "gap" && !["container", "group"].includes(surface)) return "No repeated items to space";
}

// Keep nonexistent roles in the audit. Never infer absence from a failed
// query or a missing registration. These have negative render probes too.
function missingFeature(entry: string, role: string): string | undefined {
  if (["part-headline", "part-subheadline"].includes(entry) && role === "link") return "Heading copy has no link or clamp action";
  if (entry === "part-multi-select" && ["other", "otherList"].includes(role)) return "Multiple choice has no Other list";
  if (entry === "part-car" && ["secondary", "badge"].includes(role)) return "Vehicle names have no subtitle or badge";
  if (["part-car", "part-dropdown"].includes(entry) && role === "icon") return "No leading icon node on a select";
  if (["part-car", "part-dropdown", "part-number", "part-date", "part-address"].includes(entry) && role === "valid") return "Field has no valid tick";
  if (entry === "part-table" && role === "picture") return "Table cells accept text and variable spans only";
  if (entry === "part-addon-offer" && ["summary", "item", "itemLabel", "discount", "amount", "secure", "guarantee"].includes(role)) {
    return "One-tap renders plan cards and actions without the buy summary or its assurances";
  }
}

// Independent of registration. Deleting a selector or control must open a
// hole, not delete the element or turn an applicable property into NA.
export function rows(family: Family, inventory: Record<string, Inventory>, previous: Previous = {}) {
  return Object.entries(inventory).flatMap(([entry, surfaces]) => {
    const spec = styleControls[entry];
    const owner = styleOwner(entry);
    return Object.entries(surfaces).flatMap(([name, roles]) => roles.split(" ").map(role => {
      const surface = name as Surface;
      const target = targetsFor(entry)[role];
      const groups = spec?.targets.find(item => item.role === role)?.groups;
      const fields = new Set(groups?.flatMap(group => group.keys));
      const rows = new Map<string, string>();
      for (const group of groups ?? []) {
        for (const [name, prop] of Object.entries(group.links)) {
          const id = presetId(entry, name);
          const keys = prop === "dimensions" ? ["width", "height"] : [prop];
          if (styleMembers[id]?.minHeight) keys.push("minHeight");
          for (const key of keys) {
            if (rows.has(key)) throw Error("Two style rows for " + [entry, role, key].join("/"));
            rows.set(key, id);
          }
        }
      }
      const cells: Record<string, StyleCell> = {};
      const absent = missingFeature(entry, role);
      for (const field of STYLE_FIELDS) {
        const key = field.key;
        const reason = absent ?? exclusion(surface, key);
        const before = previous[[entry, role, key].join("/")] ?? "HOLE";
        const path = [stylePath(entry), entry, role, key].join(".");
        const linked = spec && target && fields.has(key.replace(/Desktop$/, ""));
        const fallback = before !== "HOLE" && before.native ? before : "HOLE";
        // The contact stack's native choices already include Stretch. This
        // complete preset writes props.align, even with the exact editor open.
        const complete = entry === "part-contact" && role === "root" && key === "align";
        const after = linked && !complete ? { id: rows.get(key.replace(/Desktop$/, "")) ?? spec.row.id, bindingId: spec.row.id, path } : fallback;
        cells[key] = reason ? { reason } : { before, after };
      }
      return { family, entry, owner, role, surface, target, cells, absent };
    }));
  });
}
export type StyleRow = ReturnType<typeof rows>[number];
export function counts(list: readonly StyleRow[]) {
  const cells = list.flatMap(row => Object.values(row.cells));
  const applicable = cells.filter(cell => "after" in cell);
  const holes = applicable.filter(cell => cell.after === "HOLE").length;
  return { rows: list.length, cells: cells.length, covered: applicable.length - holes, holes,
    na: cells.length - applicable.length, holesBefore: applicable.filter(cell => cell.before === "HOLE").length };
}
