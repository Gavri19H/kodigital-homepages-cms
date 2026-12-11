import { CATALOGUE } from "../../catalogue.generated";
import type { CatalogueControl } from "../../types";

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

function findCatalogueControl(controls: readonly CatalogueControl[], id: string): CatalogueControl | undefined {
  for (const control of controls) {
    if (control.id === id) return control;
    const inner = control.items && findCatalogueControl(control.items, id);
    if (inner) return inner;
  }
}
export const PICTURE_LOOK_VALUES: Record<string, string> = {
  "Photo with label bar": "photo_band", "Round photo rising above": "round_pop", "Label on the photo": "label_over",
  "Label under the photo": "label_under", "Small icon": "small_icon", "Picture on the right": "picture_right",
};

// X9 (ruling C-33, with C-31): no catalogue look draws today's plain tile (FIX-X1 c29 shots), so a part with no look
// stored shows no Look pressed. A NEW picture-answers part is created with the catalogue default look written
// (engine seedNewPart); picking it on an existing part writes it.
export const PICTURE_LOOK_NEW_PART: Readonly<{ look: string }> = (() => {
  const drawn = CATALOGUE.map(entry => findCatalogueControl(entry.controls, "part-picture-answers/style/look")).find(Boolean)?.drawn;
  if (typeof drawn !== "string" || !Object.hasOwn(PICTURE_LOOK_VALUES, drawn)) throw new Error("P01: picture look default is not a look");
  return { look: PICTURE_LOOK_VALUES[drawn]! };
})();
