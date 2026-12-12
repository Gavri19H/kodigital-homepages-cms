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

// The classic border enum has no "None". Keep its three colours at their original path.
export function answerEdges(id: (name: string) => string, circles: boolean): Record<string, ScalarBinding> {
  const key = "existing:props.dyn.choice_look (dynamic/l2/choice-look.ts)";
  const bindings: Record<string, ScalarBinding> = {
    [id("style/border")]: {
      kind: "scalar", owner: "part", path: "design_overrides.border_color", key, absentOption: "Theme",
      valueMap: [
        { option: "Neutral", stored: "neutral" }, { option: "Brand", stored: "brand" }, { option: "Accent", stored: "accent" },
        { option: "None", stored: true, path: "props.dyn.choice_look.no_border" },
      ],
    },
    [id("card-shadow")]: {
      kind: "scalar", owner: "part", path: "props.dyn.choice_look.shadow", key, absentOption: "Funnel default",
      valueMap: [{ option: "None", stored: "none" }, { option: "Soft", stored: "soft" }],
    },
    [id("corner-radius")]: {
      kind: "scalar", owner: "part", path: "props.dyn.choice_look.corner_radius", key, absentOption: "",
      number: { min: 0, max: 48, step: 1 },
    },
  };
  if (circles) bindings[id("circle-size")] = {
    kind: "scalar", owner: "part", path: "props.dyn.choice_look.circle_size", key, absentOption: "",
    number: { min: 12, max: 48, step: 1 }, showIf: { control: id("style/look"), equals: ["List with circles"] },
  };
  return bindings;
}
