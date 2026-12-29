// Look role "unit_switch" (draw-api v1 §5): one unit button of the kg / lbs (cm / ft) switch. Selectors verified at
// 537a7f60: the buttons are the direct children of the switch `[data-l2-units]` in every place — server preview
// dynamic/l2/units.ts:150 / :153 (`button[data-l2-unit]`), visitor page and Play dynamic/l2/client/units.ts:128-145,
// the edit canvas's own drawing dynamic/r6-p03/canvas.ts:85-87 (plain `button`, no data-l2-unit), so the element is
// `[data-l2-units] > button`. Drawn on number questions (units.ts:174 forTypes NumberInputQuestion → part-number) and,
// through choice_units, on choice questions (units.ts:212 forTypes L2_CHOICE_TYPES, dynamic/l2/shared/types.ts:3:
// ButtonAnswerGroup / IconCardAnswerGrid → part-choice, ImageCardAnswerGrid → part-picture-answers,
// MultiChoiceCardGroup → part-multi-select; client/units.ts:349-384). `[data-l2-units]` is an inline-flex row
// (dynamic/l2/shared/number-appearance.ts:35), so it is the `list`. The unit text after the digits
// (`.l2-unit-label`, units.ts:157) is not the switch. Picked: aria-pressed (units.ts:150, client/units.ts:153,
// canvas.ts:87; drawn by number-appearance.ts:37).
import type { RoleDef } from "../roles";

const UNIT = "[data-l2-units] > button";
const UNIT_LIST = "[data-l2-units]";

export const role: RoleDef = {
  id: "unit_switch", label: "Unit switch", owner: "S4",
  elements: [
    { part: "part-number", selector: UNIT, tick: ":where(button)", list: UNIT_LIST },
    { part: "part-choice", selector: UNIT, tick: ":where(button)", list: UNIT_LIST },
    { part: "part-picture-answers", selector: UNIT, tick: ":where(button)", list: UNIT_LIST },
    { part: "part-multi-select", selector: UNIT, tick: ":where(button)", list: UNIT_LIST },
  ],
  states: {
    picked: '&[aria-pressed="true"]',
  },
  colourMarksPicked: true,
};
