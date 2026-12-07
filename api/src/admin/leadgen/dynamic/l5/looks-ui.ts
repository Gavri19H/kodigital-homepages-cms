import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import {
  NUMBER_LOOK_DEFAULTS, NUMBER_LOOK_OPTIONS, TOAST_DEFAULTS, TOAST_OPTIONS,
} from "../../../../public/leadgen/dynamic/l5/looks";
import type { DynThemeShapesOption, DynThemeTabSection } from "../slots";
import { segmentedControl } from "./segmented-control";

const labels = {
  soft: "Soft", solid: "Solid", outline: "Outline",
  rounded: "Rounded", pill: "Pill", square: "Square",
  inline: "Under the answers", top: "Top of the screen", bottom: "Bottom of the screen",
  field: "Field", big: "Big number",
};

const toastFields = [["style", "Style"], ["corner", "Corners"], ["place", "Position"]] as const;

export const toastThemeSection: DynThemeTabSection = {
  lane: "l5",
  tab: "popups",
  key: "toast",
  title: "Short messages",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const toast = theme.dyn?.toast;
    const groups = toastFields.map(([name, legend]) => {
      const options = TOAST_OPTIONS[name];
      const selected = options.find(option => option === toast?.[name]) ?? TOAST_DEFAULTS[name];
      return segmentedControl(name, legend, options, labels, selected);
    });
    return `<p>Used for messages after an answer</p>${groups.join("")}`;
  },
};

export const numberLookShapesOption: DynThemeShapesOption = {
  lane: "l5",
  key: "number_look",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const options = NUMBER_LOOK_OPTIONS.look;
    const selected = options.find(option => option === theme.dyn?.number_look?.look) ?? NUMBER_LOOK_DEFAULTS.look;
    return segmentedControl("look", "Number answers", options, labels, selected);
  },
};
