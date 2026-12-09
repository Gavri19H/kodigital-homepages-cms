import type { Binding, ControlId, ScalarBinding, WidgetBinding } from "../../types";

export interface EntrySpecPart {
  entry: string;
  bindings: Record<ControlId, Binding>;
  pendingReasons: Record<ControlId, string>;
  typeMap: Record<string, string>;
}

// The visitor reads these fields in public/leadgen/components/presets.ts:3590 and :3937–3938.
export function drawnLabel(path: string): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: `existing:${path}`, seed: "drawn" };
}

export function vehicleSource(entry: string): WidgetBinding {
  return {
    kind: "widget",
    widget: "vehicle",
    config: { use: "vehicle" },
    covers: [`${entry}/content/answers-come-from`],
    // setChoiceSource parks/restores this whole group (ui-section-studio.ts:11689).
    owns: [
      "props.choice_source", "props.vehicle_asks", "props.vehicle_make_field", "props.vehicle_year_field",
      "props.vehicle_featured_makes", "props.vehicle_year_cards", "props.vehicle_other_label",
    ],
  };
}
