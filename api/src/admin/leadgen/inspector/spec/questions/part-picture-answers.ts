import { vehicleSource, type EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-picture-answers",
  bindings: {
    "part-picture-answers/content/answers-come-from": vehicleSource("part-picture-answers"),
  },
  pendingReasons: {},
  typeMap: {},
};
