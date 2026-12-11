import type { DynIssue, DynLane, DynOptionGroupDef } from "../registry";

// props.dyn.field_appearance is ONE stored option group shared by two full-editor slices: P03 draws the typed
// questions (Email, Phone, Free text, Number, Slider) and P04 the field questions (Name, Address, ZIP, Amount,
// dropdowns, car cards). Each slice keeps its own validation, projection and drawing for its own part types;
// this group picks the slice by the part's type and serves only that slice's visitor pack.
export interface FieldAppearancePart {
  lane: DynLane;
  types: readonly string[];
  packs: readonly string[];
  validate(value: unknown, node: Record<string, unknown>): DynIssue[];
  project(value: unknown, node: Record<string, unknown>): unknown;
  serverAttrs?(value: unknown, node: Record<string, unknown>): Record<string, string>;
  previewMarkup?(value: unknown, node: Record<string, unknown>, html: string): string;
}

export function fieldAppearanceGroup(lane: DynLane, parts: readonly FieldAppearancePart[]): DynOptionGroupDef {
  const owner = new Map<string, FieldAppearancePart>();
  for (const part of parts) {
    for (const type of part.types) {
      if (owner.has(type)) throw new Error(`field_appearance: part type "${type}" claimed by ${owner.get(type)!.lane} and ${part.lane}`);
      owner.set(type, part);
    }
  }
  const partFor = (node: Record<string, unknown> | undefined) => (node ? owner.get(String(node.type)) : undefined);
  return {
    lane, key: "field_appearance", forTypes: [...owner.keys()], packs: [],
    valuePacks: (_value, node) => partFor(node)?.packs ?? [],
    validate(value, node) {
      const part = partFor(node);
      return part ? part.validate(value, node)
        : [{ path: "", code: "invalid_field_appearance", message: "Choose a setting available on this question." }];
    },
    project: (value, node) => partFor(node)?.project(value, node),
    serverAttrs: (value, node) => partFor(node)?.serverAttrs?.(value, node) ?? {},
    previewMarkup(value, node, html) {
      const part = partFor(node);
      return part?.previewMarkup ? part.previewMarkup(value, node, html) : html;
    },
  };
}
