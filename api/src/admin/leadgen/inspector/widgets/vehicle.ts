import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "vehicle";

const vehicleEditor = {
  roots: ["[data-vehicle-source-wrap]", "[data-vehicle-choices-wrap]"],
  populate: "populateVehicleSource",
  collect: "",
  direct: true,
} as const;

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: [
    "props.choice_source",
    "props.vehicle_asks",
    "props.vehicle_make_field",
    "props.vehicle_year_field",
    "props.vehicle_featured_makes",
    "props.vehicle_year_cards",
    "props.vehicle_other_label",
  ],
  source: {
    kind: "legacy-dom",
    selector: vehicleEditor.roots[0],
    populate: vehicleEditor.populate,
    collect: vehicleEditor.collect,
    // The binding selects config.use = "vehicle" to move both roots and capture Studio's edits.
    uses: { vehicle: vehicleEditor },
  },
});
