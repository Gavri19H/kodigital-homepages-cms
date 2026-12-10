// Dynamic lane "r6-m08" of full-editor slice M08. Register its components, option groups and option-group type
// extensions here (lane: "r6-m08"). Visitor packs go in ./client/pack[-name].ts (discovered by folder, no list).
import { registerDynSectionField } from "../registry";
import { FINISH_KEY, projectFinish, validateFinish } from "./model";

export function register(): void {
  // KR6-M08-01: section dyn.finish_then (the part's "When it finishes" destination). The "r6-m08" pack loads only on
  // screens that store it (registry.ts packsFor: a section field's packs follow its stored key).
  registerDynSectionField({
    lane: "r6-m08", key: FINISH_KEY, packs: ["r6-m08"],
    validate: validateFinish,
    project: projectFinish,
  });
}
