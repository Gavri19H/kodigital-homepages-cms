import { VEHICLE_SOURCE_TYPES } from "../../../../../leadgen/vehicles/props";
import { vehicleSource, type EntrySpecPart } from "./shared";

const vehiclePendingReason = "Set in the car database editor under “Answers come from” until covered rows can drive a Studio editor (lane 1).";

export const part: EntrySpecPart = {
  entry: "part-car",
  bindings: {
    "part-car/content/answers-come-from": vehicleSource("part-car"),
  },
  pendingReasons: {
    "part-car/action/name-in-reports": "Bound with the car part once conformance can build a valid car sample without the live copy (Vehicle database needs “This question asks for”; lane 1 conformance).",
    "part-car/content/this-question-asks-for": vehiclePendingReason,
    "part-car/content/the-make-comes-from": vehiclePendingReason,
    "part-car/content/the-year-comes-from": vehiclePendingReason,
    "part-car/content/featured-makes-shown-first-required": vehiclePendingReason,
    "part-car/content/show-the-newest-years-as-cards": vehiclePendingReason,
    "part-car/content/other-card-label": vehiclePendingReason,
    "part-car/content/try-it/look-up-a-make": vehiclePendingReason,
    "part-car/content/try-it/year": vehiclePendingReason,
  },
  typeMap: Object.fromEntries(Array.from(VEHICLE_SOURCE_TYPES, type => [`${type}?props.choice_source=vehicle`, "part-car"])),
};
