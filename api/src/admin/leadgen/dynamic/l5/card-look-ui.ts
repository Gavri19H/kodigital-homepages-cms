import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { CARD_LOOK_DEFAULTS, CARD_LOOK_OPTIONS } from "../../../../public/leadgen/dynamic/l5/card-look";
import type { DynThemeShapesOption } from "../slots";
import { segmentedControl } from "./segmented-control";

const fields = [["picture", "Picture shape"], ["label", "Label style"]] as const;
const labels = {
  square: "Square", rounded: "Rounded", round: "Round", round_pop: "Round, picture rises above",
  plain: "Plain", pill: "Pill",
};

export const cardLookShapesOption: DynThemeShapesOption = {
  lane: "l5",
  key: "card_look",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const settings = theme.dyn?.card_look;
    const controls = fields.map(([name, legend]) => {
      const options = CARD_LOOK_OPTIONS[name];
      const current = options.find(option => option === settings?.[name]) ?? CARD_LOOK_DEFAULTS[name];
      return segmentedControl(name, legend, options, labels, current);
    });
    return `<fieldset class="lg-l5-section"><legend class="form-label">Card look</legend><p>For answer cards with photos</p>${controls.join("")}</fieldset>`;
  },
};
