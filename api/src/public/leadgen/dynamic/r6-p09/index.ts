// Dynamic lane "r6-p09" of full-editor slice P09: the pop-up section's own settings (section dyn_json.popup_part).
// The visitor pack (./client/pack.ts) loads only when a section stores popup_part.
import { registerDynSectionField } from "../registry";
import { POPUP_PART_KEY, projectPopupPart, validatePopupPart } from "./model";

export function register(): void {
  registerDynSectionField({
    lane: "r6-p09",
    key: POPUP_PART_KEY,
    packs: ["r6-p09"],
    validate: validatePopupPart,
    project: projectPopupPart,
  });
}
