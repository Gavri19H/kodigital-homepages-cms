export const IDS: readonly string[] = ["r6-p01", "r6-p01-2", "r6-p01-3"];

export const CHOICE_UNITS_PATH = "props.dyn.choice_units";
export const CHOICE_UNIT_BLOCKS = {
  "custom-pair-first-unit-saved-second-unit": "custom",
  "follow-the-unit-picked-on": "follow-row",
  "start-in": "start-row",
  "countries-that-start-in-the-second-unit": "countries",
} as const;
export const CHOICE_UNIT_OPTIONS = {
  "start-in": { field: "start", labels: { "First unit": "a", "Second unit": "b", "By the visitor’s country": "country" } },
  "unit-switch-on-the-page": { field: "switch_look", labels: { Hidden: "hidden", Segmented: "segmented", "Text links": "text_links" } },
  "switch-sits": { field: "switch_place", labels: { "Above the answers": "above_answers", "Under the headline": "under_headline" } },
} as const;

export function choiceUnitsBinding(entry: string) {
  const prefix = entry + "/content/units-for-these-answers/";
  const names = [...new Set(["units", ...Object.keys(CHOICE_UNIT_BLOCKS), ...Object.keys(CHOICE_UNIT_OPTIONS)])];
  // l2/units.ts rejects a country list unless start is "country". The shared collector clears it
  // on that transition and restores the original list if the operator returns to the loaded state.
  const countries = [CHOICE_UNITS_PATH + ".b_countries"];
  return {
    kind: "widget" as const, widget: IDS[2]!, owns: [CHOICE_UNITS_PATH], covers: names.map(name => prefix + name),
    config: { clears: { [prefix + "start-in"]: { "First unit": countries, "Second unit": countries } } },
  };
}

// Picked answer looks: Filled / Tick mark are the node-level props.selected_marker (content-schema.ts:2896);
// Outline is props.dyn.answer_style.picked (KR6-P01-07, r6-p01 lane); Funnel default = neither.
export function pickedAnswerLookBinding(id: string) {
  return {
    kind: "widget" as const, widget: IDS[0]!, covers: [id], owns: ["props.selected_marker", "props.dyn.answer_style"],
    config: { use: "picked-look" },
  };
}
