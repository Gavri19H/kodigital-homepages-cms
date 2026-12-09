import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import {
  NUMBER_LOOK_DEFAULTS, NUMBER_LOOK_OPTIONS, TOAST_DEFAULTS, TOAST_OPTIONS, TOAST_STYLES,
} from "../../../../public/leadgen/dynamic/l5/looks";
import type { DynThemeShapesOption, DynThemeTabSection } from "../slots";
import { segmentedControl } from "./segmented-control";

function toastLook(stored: keyof typeof TOAST_STYLES, option: string) {
  const { bg, border, shadow } = TOAST_STYLES[stored];
  const html = `<span aria-hidden="true" style="display:block;width:80%;height:12px;border-radius:999px;background:${bg};border:${border};box-shadow:${shadow}"></span>`;
  return { stored, option, html };
}

export const TOAST_LOOKS = [
  toastLook("soft", "Soft"),
  toastLook("solid", "Solid"),
  toastLook("outline", "Outline"),
] as const;

const labels: Record<string, string> = {
  ...Object.fromEntries(TOAST_LOOKS.map(({ stored, option }) => [stored, option])),
  rounded: "Rounded", pill: "Pill", square: "Square",
  inline: "Under the answers", top: "Top of the screen", bottom: "Bottom of the screen",
  field: "Field", big: "Big number",
};

const toastFields = [
  ["style", "Style", TOAST_LOOKS.map(look => look.stored)],
  ["corner", "Corners", TOAST_OPTIONS.corner],
  ["place", "Position", TOAST_OPTIONS.place],
] as const;

export const toastThemeSection: DynThemeTabSection = {
  lane: "l5",
  tab: "popups",
  key: "toast",
  title: "Short messages",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const toast = theme.dyn?.toast;
    const groups = toastFields.map(([name, legend, options]) => {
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
