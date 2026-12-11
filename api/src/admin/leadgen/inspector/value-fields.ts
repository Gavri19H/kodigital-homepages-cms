import { CATALOGUE } from "./catalogue.generated";
import type { Binding, CatalogueControl, CatalogueEntry, ControlId } from "./types";

// X7 / ruling C-30 (catalogue 50-funnel.js:292, fn-values-picker): "“+ Value” beside every text box puts an
// answer, calculation or timer into the text. It shows as a chip, never as code." This file is the one field
// classification that decides which text boxes of the new editor carry "+ Value" and "Format of a value…".
// A text box gets the pair when visitors see its words; internal fields (ids, report names, saved-as keys,
// addresses, patterns, picture prompts) never do.

export type TextFieldClass =
  | { kind: "value" }
  | { kind: "internal"; reason: string }
  // Words a visitor may see, on a screen that edits a funnel, offer or theme record. Values from answers are
  // stored on a part or section (props.dyn.vars / dyn.vars_section), so these screens have no value store.
  | { kind: "screen"; reason: string }
  // Words a visitor gets from an attribute (placeholder, picture or screen-reader description). The visitor runtime
  // fills values only in drawn text (dynamic/l1/client/pack.ts decorateText), so a value there would show as code.
  | { kind: "attribute"; reason: string };

// Internal fields on parts, by catalogue label. Each reason says why a value never belongs in the box.
const INTERNAL_LABELS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Part id$/, "id of the part"],
  [/^Name in reports$/, "name used only in reports"],
  [/^Save the answer as$/, "key the answer is saved under"],
  [/^Saved as$/, "key the answer is saved under"],
  [/^(Android|iPhone|Other devices) link$/, "web address"],
  [/^Link (elsewhere|on Android|on iPhone)\b/, "web address"],
  [/^Or a web address$/, "web address"],
  [/^Custom (pattern|rule)$/, "checking pattern"],
  [/^Custom pair: /, "unit codes"],
  [/^Describe the (picture|set)$/, "instruction for the picture service"],
  [/^One picture per answer, changing only$/, "instruction for the picture service"],
  [/^Look up a make$/, "try-it search box"],
  [/^Icon /, "icon or symbol"],
  [/^Score$/, "number that draws the stars"],
  [/^Pauses while open$/, "list of timers"],
];

const ATTRIBUTE_LABELS: readonly RegExp[] = [/^Placeholder$/, /screen.?reader/i, /^Picture description$/, /read aloud/];

export function classifyTextControl(entry: Pick<CatalogueEntry, "id" | "kind">, control: Pick<CatalogueControl, "label" | "t">): TextFieldClass {
  if (entry.kind !== "part") return { kind: "screen", reason: "edits a funnel, offer or theme record" };
  if (ATTRIBUTE_LABELS.some(pattern => pattern.test(control.label))) return { kind: "attribute", reason: "placeholder or screen-reader text" };
  for (const [pattern, reason] of INTERNAL_LABELS) {
    if (pattern.test(control.label)) return { kind: "internal", reason };
  }
  return { kind: "value" };
}

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? [control, ...flatten(control.items)] : [control]);
}

export interface ClassifiedTextRow { entry: string; control: ControlId; label: string; class: TextFieldClass }

export function classifiedTextRows(catalogue: readonly CatalogueEntry[] = CATALOGUE): ClassifiedTextRow[] {
  return catalogue.flatMap(entry => flatten(entry.controls)
    .filter(control => control.t === "text" || control.t === "area")
    .map(control => ({ entry: entry.id, control: control.id, label: control.label, class: classifyTextControl(entry, control) })));
}

// The record a value text box writes: a part's own props or the section (bound headline / subheadline).
export type ValueOwner = "part" | "section";

export function valueOwner(controlId: ControlId, bindings: Readonly<Record<ControlId, Binding>>, coveredBy?: ControlId): ValueOwner | null {
  const binding = bindings[controlId] ?? (coveredBy ? bindings[coveredBy] : undefined);
  // An unbound (pending) row edits nothing, so it has no record to hold a value.
  if (!binding) return null;
  const owner = "owner" in binding && binding.owner ? binding.owner : "part";
  return owner === "part" || owner === "section" ? owner : null;
}

let valueRows: Map<ControlId, ClassifiedTextRow> | undefined;
export function valueTextRow(controlId: ControlId): ClassifiedTextRow | undefined {
  valueRows ??= new Map(classifiedTextRows().filter(row => row.class.kind === "value").map(row => [row.control, row]));
  return valueRows.get(controlId);
}

// Parts whose panel has no binding that stores props.dyn.vars get one hidden "values" slot, so the shared
// value decorator (dynamic/l1/studio-vars.ts) can store the spans the "+ Value" picker inserts.
export const VALUE_ANCHOR_SUFFIX = "/values-beside-text-boxes";

export function valueAnchorBindings(bindings: Readonly<Record<ControlId, Binding>>, catalogue: readonly CatalogueEntry[] = CATALOGUE): Record<ControlId, Binding> {
  const stores = new Set<string>();
  for (const [id, binding] of Object.entries(bindings)) {
    if (binding.kind === "widget" && binding.owns.includes("props.dyn.vars")) stores.add(id.slice(0, id.indexOf("/")));
  }
  const anchors: Record<ControlId, Binding> = Object.create(null);
  for (const entry of catalogue) {
    if (entry.kind !== "part" || stores.has(entry.id)) continue;
    const partText = flatten(entry.controls).some(control => valueTextRow(control.id) && valueOwner(control.id, bindings) === "part");
    if (!partText) continue;
    const id = entry.id + VALUE_ANCHOR_SUFFIX;
    anchors[id] = { kind: "widget", owner: "part", widget: "values", covers: [id], owns: ["props.dyn.vars"] };
  }
  return anchors;
}
