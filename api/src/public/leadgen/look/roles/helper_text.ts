// Look role "helper_text" (draw-api v1 §5): the small help line of a Text part set to "Helper". Selector verified in
// today's code (components/presets.ts): renderTextBlockHelper `p.lg-helper` :5252 (TextBlock role "helper", catalogue
// part-text). The legacy HelperText part draws the same `p.lg-helper` (renderHelperText :5061) but has no catalogue
// entry of its own (no typeMap row; the editor's catch-all opens it as part-older, the look save finds no entry), so it
// takes this role's theme look only. The tag keeps out the input field's zip-town line `div.lg-helper.lg-field-help`
// (dynamic/l1/client/inputs.ts:532); field help under inputs (`div.lg-field-help`, fieldHelperLine) is not this role.
import type { RoleDef } from "../roles";

export const role: RoleDef = {
  id: "helper_text", label: "Helper text", owner: "S3",
  elements: [
    { part: "part-text", selector: "p.lg-helper" },
    // Highlight: the small label of each tile (dynamic/highlight/render.ts:35).
    { part: "part-highlight", selector: "[data-hl-tile-label]" },
  ],
};
