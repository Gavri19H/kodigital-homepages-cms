import { L2_CHOICE_TYPES } from "../../../../../public/leadgen/dynamic/l2/shared/types";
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

export function answerCardSettings(id: (name: string) => string): Record<string, ScalarBinding> {
  const forTypes = [...L2_CHOICE_TYPES, "TwoButtonYesNo"];
  return {
    [id("exact-card-width")]: { ...pixelSetting("choice_look.card_width", 8, 640), key: "KR7-PART-01", forTypes },
    [id("exact-card-height")]: { ...pixelSetting("choice_look.card_height", 8, 640), key: "KR7-PART-02", forTypes },
    [id("card-colour")]: questionSetting("choice_look.card_colour", {
      colour: "theme-role", absentOption: "Theme card", key: "KR7-PART-03", forTypes,
    }),
  };
}

export function numberSettings(id: (name: string) => string): Record<string, ScalarBinding> {
  return {
    [id("number-size")]: { ...pixelSetting("field_appearance.number_size", 16, 160), key: "KR7-PART-04" },
    [id("number-colour")]: { ...colourSetting("number_colour"), key: "KR7-PART-05" },
  };
}

// The classic border enum has no "None". Keep its three colours at their original path.
export function answerEdges(id: (name: string) => string, circles: boolean): Record<string, ScalarBinding> {
  const key = "existing:props.dyn.choice_look (dynamic/l2/choice-look.ts)";
  const bindings: Record<string, ScalarBinding> = {
    ...answerCardSettings(id),
    [id("minimum-answer-height")]: pixelSetting("choice_look.min_height", 24, 320),
    [id("side-picture-width")]: pixelSetting("choice_look.picture_width", 8, 320),
    [id("side-picture-height")]: pixelSetting("choice_look.picture_height", 8, 320),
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

function questionSetting(field: string, options: Partial<ScalarBinding>): ScalarBinding {
  const path = "props.dyn." + field;
  return { kind: "scalar", owner: "part", path, pruneEmpty: true, key: "existing:" + path + " (dynamic/l2, r6-p03)", ...options };
}

function pixelSetting(field: string, min: number, max: number): ScalarBinding {
  return questionSetting(field, { absentOption: "", number: { min, max, step: 1 } });
}

function colourSetting(field: string): ScalarBinding {
  return questionSetting("field_appearance." + field, { colour: "theme-role", absentOption: "Theme" });
}

function weightSetting(field: string): ScalarBinding {
  return questionSetting("field_appearance." + field, { absentOption: "Theme", valueMap: [
    { option: "Regular", stored: 400 }, { option: "Medium", stored: 500 },
    { option: "Semi-bold", stored: 600 }, { option: "Bold", stored: 700 },
  ] });
}

export function boxSettings(id: (name: string) => string): Record<string, ScalarBinding> {
  return {
    [id("box-fill")]: colourSetting("box_fill"),
    [id("exact-box-height")]: pixelSetting("field_appearance.box_height", 32, 320),
    [id("box-corner-radius")]: pixelSetting("field_appearance.box_radius", 0, 64),
    [id("border-width")]: pixelSetting("field_appearance.border_width", 0, 12),
    [id("border-opacity")]: pixelSetting("field_appearance.border_opacity", 0, 100),
    [id("border-colour")]: colourSetting("border_colour"),
    [id("label-colour")]: colourSetting("label_colour"),
    [id("label-size")]: pixelSetting("field_appearance.label_size", 8, 48),
    [id("label-weight")]: weightSetting("label_weight"),
  };
}

export function switchSettings(id: (name: string) => string): Record<string, ScalarBinding> {
  return {
    [id("height-in-the-second-unit")]: questionSetting("units.height_input", {
      absentOption: "Feet and inches", valueMap: [{ option: "Inches only", stored: "inches" }],
    }),
    [id("second-unit-switch-label")]: questionSetting("units.switch_label_b", { absentOption: "" }),
    [id("switch-order")]: questionSetting("units.switch_order", {
      absentOption: "First unit on the left", valueMap: [{ option: "Second unit on the left", stored: "ba" }],
    }),
    [id("switch-background")]: colourSetting("switch_fill"),
    [id("selected-unit-background")]: colourSetting("switch_active"),
    [id("switch-text-size")]: pixelSetting("field_appearance.switch_size", 8, 48),
    [id("switch-text-weight")]: weightSetting("switch_weight"),
  };
}
