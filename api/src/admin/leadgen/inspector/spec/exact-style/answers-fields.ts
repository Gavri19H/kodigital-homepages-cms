import type { Presets } from "./groups";

const area = { "more-style/alignment": "align" };
const icon = { text: { "more-style/icon-colour": "colour" } };

function choices(kind: "choice" | "tiles" | "multi" | "car"): Presets[string] {
  const car = kind === "car", tiles = kind === "tiles";
  return {
    root: { size: { ...area, "gap-between-answers": "gap" } },
    answer: {
      size: { "answer-height": "dimensions" },
      box: {
        "card-colour": "background", corners: "corners", border: "border",
        ...(!car && { "card-shadow": "shadow" }),
      },
    },
    picked: { box: { "picked-answer-colour": "background" } },
    answerLabel: {
      text: { "answer-text-size": "size", "answer-text-weight": "weight", "more-style/answer-text-colour": "colour" },
      size: { "answer-text": "align" },
      ...(tiles && { box: { "label-band-colour": "background" } }),
    },
    answerIcon: icon,
    ...(!car && { answerImage: {
      size: { [tiles ? "tile-size" : "pictures-and-icons-on-the-answers/size"]: "dimensions" },
      ...(kind !== "multi" && { picture: { [tiles ? "picture-fit" : "pictures-and-icons-on-the-answers/picture-fit"]: "fit" } }),
    } }),
  };
}

const inputPresets = {
  size: { "box-height": "dimensions", "text-in-the-box": "align" },
  box: { corners: "corners", border: "border" },
};
const inputs = { root: { size: area }, field: inputPresets, icon };
const typed = {
  ...inputs,
  field: {
    size: inputPresets.size,
    box: { ...inputPresets.box, "box-fill": "background", "border-width": "borderWidth" },
  },
  label: { text: { "label-colour": "colour", "label-size": "size", "label-weight": "weight" } },
};
const number = { text: { "number-size": "size", "number-colour": "colour" } };

export const presets: Presets = {
  "part-choice": choices("choice"),
  "part-picture-answers": choices("tiles"),
  "part-multi-select": choices("multi"),
  "part-car": choices("car"),
  "part-dropdown": {
    ...inputs,
    field: { ...inputPresets, box: { ...inputPresets.box, "box-fill": "background" }, text: { "box-text-size": "size", "box-text-weight": "weight" } },
  },
  "part-number": {
    ...inputs, number,
    field: { ...inputPresets, box: { corners: "corners", "underline-weight": "borderWidth", "underline-colour": "border" } },
    suffix: { text: { "unit-label-size": "size", "unit-label-colour": "colour" } },
    units: { box: { "switch-background": "background" } },
    unit: { text: { "switch-text-size": "size", "switch-text-weight": "weight" } },
    pickedUnit: { box: { "selected-unit-background": "background" } },
    live: {
      text: { "live-value-size": "size", "live-value-colour": "colour" },
      size: { "space-above-live-value": "above", "space-below-live-value": "below" },
    },
  },
  "part-amount": { ...inputs, number },
  "part-slider": {
    root: { size: { alignment: "align" } },
    number, track: { size: { "track-thickness": "height" } },
    fill: { box: { "filled-part-of-the-track": "background" } },
    handle: { box: { "handle-and-icon-colour": "background" } },
  },
  "part-date": inputs,
  "part-email": typed,
  "part-free-text": typed,
  "part-phone": inputs,
  "part-name": inputs,
  "part-address": inputs,
  "part-zip": inputs,
  "part-tick-box": {
    root: { size: { alignment: "align" } },
    tick: { size: { "box-size": "dimensions" } },
    copy: { text: { "text-size": "size" } },
    link: { text: { "linked-words-colour": "colour" } },
  },
  "part-question-group": { root: { size: { "space-between-questions": "gap" } } },
  "part-contact": { root: { size: { "space-between-boxes": "gap", alignment: "align" } } },
  "part-answer-toast": {
    toast: {
      size: { "width-in-its-row": "width", "more-placement/height": "height", position: "position" },
      box: { "bar-colour": "background", corners: "corners" },
    },
    toastIcon: { text: { "icon-colour": "colour" } },
    toastText: { text: { "text-size": "size" } },
  },
};
